"use strict";

const fs = require("fs");
const path = require("path");
const { getEnv, getPrompt, renderPrompt, callLlmJson } = require("./env");
const { getCache, setCache } = require("./cache");
const { validateSearchResult } = require("./validate");

const FIXTURE_SEARCH_PATH = path.resolve(__dirname, "../../fixtures/search.json");
const ZHIHU_SEARCH_URL = "https://developer.zhihu.com/api/v1/content/zhihu_search";
const GROUP_TIMEOUT_MS = 3000;
const RATE_LIMIT_RETRY_DELAY_MS = 1500;
const RATE_LIMIT_RETRY_MAX = 2;
const QUERY_MAX_LEN = 300;
const SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;
const EXTRA_GROUPS_BY_DEPTH = {
  fast: 0,
  normal: 1,
  deep: 3
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSearchGapMs() {
  const raw = Number.parseInt(process.env.SEARCH_GAP_MS || "", 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 1100;
}

function errorResponse(status, code, message, extra) {
  const error = { code, message };
  if (extra && typeof extra === "object") {
    for (const key of Object.keys(extra)) error[key] = extra[key];
  }
  return {
    status,
    body: {
      ok: false,
      error
    }
  };
}

function getFixtureQuery() {
  try {
    const mergePath = path.resolve(__dirname, "../../fixtures/merge.json");
    const merge = JSON.parse(fs.readFileSync(mergePath, "utf8"));
    const q = merge && merge.analysis && merge.analysis.topic && merge.analysis.topic.query;
    if (typeof q === "string" && q.trim()) return q.trim();
  } catch {
    /* ignore */
  }
  return "996 工作制合理吗";
}

function loadPresetEntries() {
  const entries = [];
  try {
    const qPath = path.resolve(__dirname, "../../public/data/questions.json");
    const qj = JSON.parse(fs.readFileSync(qPath, "utf8"));
    if (Array.isArray(qj)) {
      for (const item of qj) {
        const query = item && item.topic && item.topic.query;
        if (typeof query === "string" && query.trim() && item && typeof item === "object") {
          entries.push({ query: query.trim(), analysis: item });
        }
      }
    } else if (qj && typeof qj === "object") {
      for (const key of Object.keys(qj)) {
        const item = qj[key];
        const fromTopic = item && item.topic && typeof item.topic.query === "string" ? item.topic.query.trim() : "";
        const query = fromTopic || String(key || "").trim();
        if (query && item && typeof item === "object") {
          entries.push({ query, analysis: item });
        }
      }
    }
  } catch {
    /* ignore */
  }
  return entries;
}

function findPresetAnalysis(q) {
  const n = normalizeTopic(q);
  if (!n) return null;
  for (const entry of loadPresetEntries()) {
    if (normalizeTopic(entry.query) === n) return entry.analysis;
  }
  return null;
}

function listMockSupportedTopics() {
  const topics = new Set();
  const fixtureQuery = getFixtureQuery();
  if (fixtureQuery) topics.add(fixtureQuery);
  for (const entry of loadPresetEntries()) {
    if (entry.query) topics.add(entry.query);
  }
  if (topics.size === 0) topics.add("996 工作制合理吗");
  return Array.from(topics);
}

function normalizeTopic(s) {
  return String(s || "").trim().toLowerCase().replace(/[？?！!。\s]+/g, "");
}

function isSupportedMockQuery(q, list) {
  const n = normalizeTopic(q);
  return (list || []).some((t) => normalizeTopic(t) === n);
}

/**
 * 规范化检索深度档位：fast | normal | deep，缺省或非法值按 normal 处理。
 */
function normalizeDepth(raw) {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (val === "fast" || val === "normal" || val === "deep") {
    return val;
  }
  return "normal";
}

/**
 * 去掉句末问号和语气词，便于把问句改成可检索的另一侧表述。
 */
function stripAskTail(s) {
  return String(s || "")
    .replace(/[？?！!。\.]+$/g, "")
    .replace(/(吗|呢|啊|呀)+$/g, "")
    .trim();
}

function compactNorm(s) {
  return String(s || "").trim().toLowerCase().replace(/[？?！!。、，,\s]+/g, "");
}

/**
 * q2 不得与 q1 相同（只差标点/空格也不行），不得是「原话 + 短后缀」。
 */
function isInvalidOpposite(q1, q2) {
  const a = String(q1 || "").trim();
  const b = String(q2 || "").trim();
  if (!b) return true;
  if (compactNorm(a) === compactNorm(b)) return true;
  const aCore = compactNorm(a);
  const bCore = compactNorm(b);
  if (aCore && bCore.startsWith(aCore) && bCore.length > aCore.length) {
    const rest = bCore.slice(aCore.length);
    if (/^(争议|反对|怎么看|质疑|看法|评价|辩论)$/.test(rest)) return true;
    if (rest.length <= 6) return true;
  }
  if (a && (b === a + " 争议" || b === a + " 反对" || b === a + "争议" || b === a + "反对")) {
    return true;
  }
  return false;
}

const A_NOT_A_PAIRS = [
  ["应不应该", "不应该"],
  ["应该不应该", "不应该"],
  ["值不值得", "不值得"],
  ["需不需要", "不需要"],
  ["可不可以", "不可以"],
  ["该不该", "不该"],
  ["要不要", "不要"],
  ["是不是", "不是"],
  ["能不能", "不能"],
  ["会不会", "不会"],
  ["有没有", "没有"],
  ["对不对", "不对"],
  ["好不好", "不好"],
  ["行不行", "不行"]
];

function hasANotA(s) {
  return A_NOT_A_PAIRS.some(([pair]) => s.indexOf(pair) >= 0);
}

/**
 * A 还是 B：互换两极。若一侧有「先」，两侧都带「先」，说出来更自然。
 */
function rewriteOrPoles(q) {
  const raw = String(q || "").trim();
  const s = raw.replace(/[？?！!。]+$/g, "").trim();
  const idx = s.lastIndexOf("还是");
  if (idx <= 0) return null;
  const left = s.slice(0, idx).trim();
  let right = s.slice(idx + 2).trim();
  if (!left || !right) return null;

  let trail = "";
  const trailMatch = right.match(/^(.*?)((?:吗|呢|啊|呀)+)$/);
  if (trailMatch) {
    right = trailMatch[1].trim();
    trail = "";
  }
  if (!right) return null;

  let prefix = "";
  let connector = "";
  let firstXian = false;
  let a = left;
  const withConn = left.match(/^(.*?)(是该|该是|是|该)(先)?(.+)$/);
  if (withConn && withConn[4].trim()) {
    prefix = withConn[1];
    connector = withConn[2];
    firstXian = Boolean(withConn[3]);
    a = withConn[4].trim();
  } else {
    const withXian = left.match(/^(.*)先(.+)$/);
    if (withXian && withXian[2].trim()) {
      prefix = withXian[1];
      firstXian = true;
      a = withXian[2].trim();
    }
  }

  let secondXian = false;
  let b = right;
  const rightConn = right.match(/^(是该|该是|是|该)?(先)?(.+)$/);
  if (rightConn && rightConn[3] && rightConn[3].trim() && (rightConn[1] || rightConn[2])) {
    secondXian = Boolean(rightConn[2]);
    b = rightConn[3].trim();
  }
  if (!a || !b || compactNorm(a) === compactNorm(b)) return null;
  // 无「是/该/先」标记时，只在两极都较短时互换，避免把整句主语误当成某一极。
  if (!connector && !firstXian && !secondXian && (a.length > 12 || b.length > 12)) return null;

  const xian = firstXian || secondXian ? "先" : "";
  const out = `${prefix}${connector}${xian}${b}还是${xian}${a}${trail}`.trim();
  return out || null;
}

/**
 * 已是否定问法：改写成对立的肯定表述，不再叠一层否定。
 */
function rewriteAlreadyNegative(q) {
  if (hasANotA(q)) return null;
  const s = stripAskTail(q);
  const rules = [
    [/不会再(.+)$/, "还会$1"],
    [/不会(.+)$/, "会$1"],
    [/不是好事$/, "是好事"],
    [/不是真的$/, "是真的"],
    [/不是(.+)$/, "是$1"],
    [/不合理$/, "合理"],
    [/不应该(.+)$/, "应该$1"],
    [/不该(.+)$/, "该$1"],
    [/不值得(.+)$/, "值得$1"],
    [/没有必要(.+)$/, "有必要$1"],
    [/没必要(.+)$/, "有必要$1"],
    [/不需要(.+)$/, "需要$1"],
    [/没有(.+)$/, "有$1"]
  ];
  for (const [re, rep] of rules) {
    if (re.test(s)) return s.replace(re, rep);
  }
  return null;
}

function rewriteANotA(q) {
  const s = stripAskTail(q);
  for (const [pair, neg] of A_NOT_A_PAIRS) {
    if (s.indexOf(pair) >= 0) return s.split(pair).join(neg);
  }
  return null;
}

/**
 * 评价 / 存在问句：合理吗、是好事吗、会…吗 等翻成否定陈述。
 */
function rewriteEvalQuestion(q) {
  const s = stripAskTail(q);

  let m = s.match(/^(.*)还有必要(.+)$/);
  if (m) return `${m[1]}没必要${m[2]}`.trim();
  m = s.match(/^(.*)还有必要$/);
  if (m) return `${m[1]}没必要`.trim();
  m = s.match(/^(.*)有必要(.+)$/);
  if (m) return `${m[1]}没必要${m[2]}`.trim();

  m = s.match(/^(.*)还会(.+)$/);
  if (m) return `${m[1]}不会再${m[2]}`.trim();

  m = s.match(/^(.*)会(.+)$/);
  if (m && m[2] && !/^[不没]/.test(m[2])) return `${m[1]}不会${m[2]}`.trim();

  if (/合理$/.test(s)) return s.replace(/合理$/, "不合理");
  if (/是好事$/.test(s)) return s.replace(/是好事$/, "不是好事");
  if (/是真的$/.test(s)) return s.replace(/是真的$/, "不是真的");

  m = s.match(/^(.*)还值得(.+)$/);
  if (m && m[2]) return `${m[1]}不值得${m[2]}`.trim();
  if (/还值得$/.test(s)) return s.replace(/还值得$/, "不值得");
  m = s.match(/^(.*)值得(.+)$/);
  if (m && m[2] && !/^不/.test(m[2])) return `${m[1]}不值得${m[2]}`.trim();
  if (/值得$/.test(s) && !/不值得$/.test(s)) return s.replace(/值得$/, "不值得");

  m = s.match(/^(.*)应该(.+)$/);
  if (m && m[2] && !/^不/.test(m[2])) return `${m[1]}不应该${m[2]}`.trim();
  m = s.match(/^(.*)该(.+)$/);
  if (m && m[2] && !/^不/.test(m[2])) return `${m[1]}不该${m[2]}`.trim();

  m = s.match(/^(.*)是(.+)$/);
  if (
    m &&
    m[2] &&
    m[2].indexOf("不") !== 0 &&
    !/^(多少|什么|谁|哪|几|怎|如何|为何)/.test(m[2])
  ) {
    return `${m[1]}不是${m[2]}`.trim();
  }

  return null;
}

/**
 * 操控不到典型句式时的退路：仍须是另一侧表述，禁止退回「原话 + 争议」。
 * 优先在内部改极性（有→没有、是→不是），否则在句首加「并非」，避免把原话当整段前缀接短后缀。
 */
function rewriteWhy(q) {
  const s = stripAskTail(q);
  let m;
  if ((m = s.match(/^为什么不要(.+)$/))) return "为什么要" + m[1];
  if ((m = s.match(/^为什么不应该(.+)$/))) return "为什么应该" + m[1];
  if ((m = s.match(/^为什么不该(.+)$/))) return "为什么该" + m[1];
  if ((m = s.match(/^为什么不(.+)$/))) return "为什么" + m[1];
  if ((m = s.match(/^为什么要(.+)$/))) return "为什么不要" + m[1];
  if ((m = s.match(/^为什么应该(.+)$/))) return "为什么不应该" + m[1];
  if ((m = s.match(/^为什么该(.+)$/))) return "为什么不该" + m[1];
  if ((m = s.match(/^为什么(.+)$/))) return "为什么不" + m[1];
  return null;
}

function rewriteHowToView(q) {
  const s = stripAskTail(q);
  let m = s.match(/^(?:如何看待|怎么看待|怎样看待|怎么看)(.+)$/);
  if (m && m[1].trim()) return "质疑" + m[1].trim();
  m = s.match(/^(.+?)(?:如何看待|怎么看待|怎样看待|怎么看)$/);
  if (m && m[1].trim()) return "质疑" + m[1].trim();
  return null;
}

function looksLikeFactQuestion(s) {
  return /(多少度|多少钱|是多少|什么时候|几点|怎么样|怎样|是什么|属于什么)/.test(s);
}

function rewriteFallbackOpposite(q) {
  const s = stripAskTail(q);
  if (!s) return null;
  if (looksLikeFactQuestion(s)) return null;
  if (/有效/.test(s) && !/无效/.test(s)) {
    return s.replace(/有效/, "无效");
  }
  if (/有/.test(s) && !/没有|没/.test(s)) {
    return s.replace(/有/, "没有");
  }
  if (/是/.test(s) && !/不是/.test(s) && !/是(多少|什么|谁|哪|几|怎|如何|为何)/.test(s)) {
    return s.replace(/是/, "不是");
  }
  if (!s.startsWith("并非") && !s.startsWith("并不")) {
    return "并非" + s;
  }
  return null;
}

function buildOppositeQuery(q1) {
  const raw = String(q1 || "").trim();
  if (!raw) return "";
  const steps = [rewriteOrPoles, rewriteAlreadyNegative, rewriteANotA, rewriteEvalQuestion, rewriteWhy, rewriteHowToView, rewriteFallbackOpposite];
  for (const step of steps) {
    const out = step(raw);
    if (out && !isInvalidOpposite(raw, out)) return out;
  }
  return "";
}

/**
 * 构造前两组固定检索词。
 * 第一组是用户原话；第二组是同一道题的真实反面/另一极问法，供检索另一侧材料。
 * 不用「原话 + 争议/反对」这类后缀，也不在这里调用 LLM。
 */
function buildQueries(q) {
  const q1 = String(q || "").trim();
  if (!q1) return ["", ""];
  const q2 = buildOppositeQuery(q1);
  return [q1, q2];
}

/**
 * 构造包含 depth 与完整 query 组合的检索缓存 key。
 */
function buildSearchCacheKey(depth, queries = []) {
  const d = normalizeDepth(depth);
  const parts = Array.isArray(queries) ? queries.map((item) => String(item || "").trim()) : [];
  return `search:v2:${d}:${parts.join("||")}`;
}

/**
 * 将知乎开放平台 Data.Items[] 单条映射为契约 §5 Item 结构。
 */
function mapZhihuItem(it) {
  if (!it || typeof it !== "object" || Array.isArray(it)) return null;
  if (it.ContentID === undefined || it.ContentID === null) return null;
  const id = String(it.ContentID).trim();
  if (!id) return null;

  return {
    id,
    title: typeof it.Title === "string" ? it.Title : String(it.Title || ""),
    text: typeof it.ContentText === "string" ? it.ContentText : String(it.ContentText || ""),
    url: typeof it.Url === "string" ? it.Url : String(it.Url || ""),
    author:
      (typeof it.AuthorName === "string" && it.AuthorName) ||
      (typeof it.AuthorSignature === "string" && it.AuthorSignature) ||
      "",
    voteup: Number(it.VoteUpCount) || 0,
    comment_count: Number(it.CommentCount) || 0,
    authority_level: String(it.AuthorityLevel || ""),
    edit_time: Number(it.EditTime) || 0,
    badge: typeof it.AuthorBadgeText === "string" ? it.AuthorBadgeText : String(it.AuthorBadgeText || "")
  };
}

/**
 * 单组请求知乎开放平台搜索接口，单组超时 3 秒。绝不在错误消息中携带密钥。
 */
async function fetchZhihuGroup(queryStr, accessSecret) {
  const url = `${ZHIHU_SEARCH_URL}?Query=${encodeURIComponent(queryStr)}&Count=10`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GROUP_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessSecret}`,
        "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
        "Content-Type": "application/json"
      },
      signal: controller.signal
    });

    if (!res.ok) {
      return {
        ok: false,
        query: queryStr,
        status: res.status,
        error: `HTTP ${res.status}`
      };
    }

    let json;
    try {
      json = await res.json();
    } catch {
      return {
        ok: false,
        query: queryStr,
        status: res.status,
        error: "上游返回非合法 JSON"
      };
    }

    const dataBlock = json && (json.Data || json.data);
    const itemsField =
      dataBlock && (dataBlock.Items !== undefined ? dataBlock.Items : dataBlock.items);

    if (Array.isArray(itemsField)) {
      return {
        ok: true,
        query: queryStr,
        rawItems: itemsField
      };
    }

    const bizCode =
      (typeof json?.status === "number" && json.status !== 0 && json.status) ||
      (typeof json?.code === "number" && json.code !== 0 && json.code) ||
      (typeof json?.Status === "number" && json.Status !== 0 && json.Status) ||
      (typeof json?.Code === "number" && json.Code !== 0 && json.Code) ||
      0;

    if (bizCode) {
      return {
        ok: false,
        query: queryStr,
        status: bizCode,
        error: json?.msg || json?.message || json?.Message || "上游返回异常"
      };
    }

    if (dataBlock && itemsField === null) {
      return {
        ok: true,
        query: queryStr,
        rawItems: []
      };
    }

    return {
      ok: false,
      query: queryStr,
      status: res.status,
      error: json?.msg || json?.message || json?.Message || "上游响应缺少 Data.Items"
    };
  } catch (err) {
    if (err && err.name === "AbortError") {
      return {
        ok: false,
        query: queryStr,
        timeout: true,
        error: "timeout"
      };
    }
    return {
      ok: false,
      query: queryStr,
      error: (err && err.message) || "network_error"
    };
  } finally {
    clearTimeout(timer);
  }
}

function resolveGroupErrorCode(g) {
  if (g && (g.status === 30001 || /30001|rate limit/i.test(String(g.error || "")))) {
    return "RATE_LIMIT";
  }
  if (g && g.timeout) {
    return "TIMEOUT";
  }
  return "UPSTREAM_ERROR";
}

function isRateLimitFailure(res) {
  return Boolean(
    res &&
      !res.ok &&
      (res.status === 30001 || /30001|rate limit/i.test(String(res.error || "")))
  );
}

/**
 * 单组安全抓取：仅对 30001 / rate limit 按 1.5s、3.0s 退避最多重试 2 次（总尝试最多 3 次），鉴权失败等不重试。
 */
async function fetchZhihuGroupSafe(query, secret) {
  if (!query) return { ok: false, query: "", error: "skipped", attempts: 0, skipped: true };
  let last = await fetchZhihuGroup(query, secret);
  let attempts = 1;
  if (last.ok) return { ...last, attempts };

  for (let i = 1; i <= RATE_LIMIT_RETRY_MAX; i++) {
    if (!isRateLimitFailure(last)) {
      break;
    }
    console.warn(`[search] 30001 重试 ${i}/${RATE_LIMIT_RETRY_MAX} query=${query}`);
    await delay(RATE_LIMIT_RETRY_DELAY_MS * i);
    last = await fetchZhihuGroup(query, secret);
    attempts += 1;
    if (last.ok) {
      return { ...last, retried: true, attempts };
    }
  }

  const code = resolveGroupErrorCode(last);
  console.warn(`[search] 组失败 query=${query} code=${code} attempts=${attempts}`);
  return { ...last, attempts };
}

/**
 * 串行抓取多组检索词，组间保持 gapMs 间隔（默认 350ms，避免触发知乎短窗口限流）。
 */
async function fetchGroupsSequentially(queries, secret, gapMs = getSearchGapMs()) {
  const out = [];
  let requestedCount = 0;
  for (let i = 0; i < queries.length; i++) {
    const qStr = queries[i];
    if (qStr && requestedCount > 0 && gapMs > 0) {
      await delay(gapMs);
    }
    if (qStr) requestedCount += 1;
    out.push(await fetchZhihuGroupSafe(qStr, secret));
  }
  return out;
}

/**
 * 清洗并去重 LLM 生成的额外检索词（≤20 字，且不与已有检索词重复）。
 */
function sanitizeExtraQueries(rawList, existingQueries = [], maxCount = 1) {
  const seen = new Set(
    (existingQueries || []).map((q) => String(q || "").trim()).filter(Boolean)
  );
  const picked = [];
  for (const raw of rawList || []) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 20) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    picked.push(trimmed);
    if (picked.length >= maxCount) break;
  }
  while (picked.length < maxCount) {
    picked.push("");
  }
  return picked;
}

/**
 * 按 depth 调用 P0 prompt 生成额外检索词列表（normal: 1 个，deep: 3 个）。
 * 失败仅记录原因警告（不含 prompt 与密钥），以空串占位返回。
 */
async function generateExtraQueries(question, existingQueries = [], depth = "normal") {
  const normDepth = normalizeDepth(depth);
  const targetCount = EXTRA_GROUPS_BY_DEPTH[normDepth] || 0;
  if (targetCount === 0) return [];

  const env = getEnv();
  const promptKey = normDepth === "deep" ? "p0_multi" : "p0";
  const emptyList = Array(targetCount).fill("");
  if (!env.llmApiKey || !getPrompt(promptKey)) {
    return emptyList;
  }

  const qText = String(question || "").trim();
  if (!qText) return emptyList;

  try {
    const systemPrompt = renderPrompt(promptKey, { "{{QUESTION}}": qText });
    const res = await callLlmJson({
      systemPrompt,
      userPrompt: qText,
      temperature: 0.2,
      maxTokens: normDepth === "deep" ? 180 : 100,
      timeoutMs: 8000
    });
    if (!res.ok || !res.data) {
      console.warn(
        `[search] P0 生成失败: kind=${(res && res.kind) || "unknown"}, message=${(res && res.message) || "empty_data"}`
      );
      return emptyList;
    }

    const rawCandidates =
      normDepth === "deep"
        ? Array.isArray(res.data.queries)
          ? res.data.queries
          : []
        : typeof res.data.query === "string"
          ? [res.data.query]
          : [];

    return sanitizeExtraQueries(rawCandidates, existingQueries, targetCount);
  } catch (err) {
    console.warn(`[search] P0 生成失败: ${(err && err.message) || "unknown"}`);
    return emptyList;
  }
}

/**
 * 兼容旧单组扩写调用。
 */
async function generateThirdQuery(question, existingQueries = []) {
  const list = await generateExtraQueries(question, existingQueries, "normal");
  return list[0] || "";
}

/**
 * 合并多组检索结果，按 ContentID 去重并保留按组顺序的先出现条目。
 * 第 1 组与第 2 组均失败才返回 500；仅第 1 组失败而第 2 组成立时返回 200 并附 warnings。
 */
function mergeGroupResults(firstArg, g2Arg = null, g3Arg = null) {
  const groupList = Array.isArray(firstArg)
    ? firstArg
    : [firstArg, g2Arg, ...(g3Arg !== null ? [g3Arg] : [])];

  const g1 = groupList[0];
  const g2 = groupList[1];
  const g1Ok = Boolean(g1 && g1.ok);
  const g2Ok = Boolean(g2 && g2.ok);

  if (!g1Ok && !g2Ok) {
    if (g1 && g1.timeout) {
      return errorResponse(500, "SEARCH_FAILED", "知乎搜索第 1 组请求超时 (timeout)");
    }
    if (g1 && g1.status) {
      const detail =
        g1.error && !String(g1.error).includes(String(g1.status)) ? ` (${g1.error})` : "";
      return errorResponse(500, "SEARCH_FAILED", `知乎搜索上游失败: 状态码 ${g1.status}${detail}`);
    }
    return errorResponse(
      500,
      "SEARCH_FAILED",
      `知乎搜索请求失败: ${(g1 && g1.error) || (g2 && g2.error) || "unknown"}`
    );
  }

  const groups = [];
  const mapped = [];
  const retriedFlags = [];

  groupList.forEach((g, idx) => {
    const queryStr = g && typeof g.query === "string" ? g.query : "";
    const isOk = Boolean(g && g.ok && (idx === 0 ? true : queryStr));
    const rawItems = isOk && Array.isArray(g.rawItems) ? g.rawItems : [];

    const skipped = Boolean(g && g.skipped);
    const group = {
      query: idx < 2 ? queryStr : queryStr || "",
      got: isOk ? rawItems.length : null,
      failed: !isOk && !skipped,
      error_code: skipped ? "SKIPPED" : isOk ? null : resolveGroupErrorCode(g)
    };
    if (skipped) group.skipped = true;
    groups.push(group);
    retriedFlags.push(Boolean(isOk && g && g.retried));

    for (const rawItem of rawItems) {
      const item = mapZhihuItem(rawItem);
      if (item) mapped.push(item);
    }
  });

  const validated = validateSearchResult({ items: mapped, groups });
  if (Array.isArray(validated.groups)) {
    validated.groups.forEach((g, idx) => {
      if (retriedFlags[idx]) {
        g.retried = true;
      }
    });
  }
  if (!g1Ok && g2Ok) {
    validated.warnings = ["原问题检索失败，已用备用问法"];
  }

  return {
    status: 200,
    body: validated
  };
}

/**
 * 检索并合并去重。
 * MOCK=1：命中 fixtures 对应题时读 fixtures/search.json；命中其他预置题时返回该题分析（demo_preset）；其余 409。
 * MOCK=0：按 depth 串行请求知乎搜索（组间间隔 gapMs，30001 自动等待 1.5s 重试 1 次）。
 */
async function search({ q, depth } = {}) {
  if (typeof q !== "string" || !q.trim()) {
    return errorResponse(400, "INVALID_QUERY", "缺少查询参数 q");
  }
  if (q.trim().length > QUERY_MAX_LEN) {
    return errorResponse(400, "INVALID_QUERY", "查询过长");
  }

  const normDepth = normalizeDepth(depth);
  const env = getEnv();

  if (env.isMock) {
    const supportedTopics = listMockSupportedTopics();
    if (!isSupportedMockQuery(q, supportedTopics)) {
      return errorResponse(
        409,
        "DEMO_UNSUPPORTED_QUERY",
        "演示版暂仅支持以下预设话题：" + supportedTopics.join("、"),
        { supported_topics: supportedTopics, demo: true }
      );
    }
    await delay(180);

    // 996 fixtures 只服务于 fixtures/merge.json 对应的那道题。
    // 其他预置题若也走同一套 fixtures，标题会对上、地图却是 996 立场。
    const fixtureQuery = getFixtureQuery();
    if (!isSupportedMockQuery(q, [fixtureQuery])) {
      const analysis = findPresetAnalysis(q);
      if (!analysis) {
        return errorResponse(
          409,
          "DEMO_UNSUPPORTED_QUERY",
          "演示版暂仅支持以下预设话题：" + supportedTopics.join("、"),
          { supported_topics: supportedTopics, demo: true }
        );
      }
      return {
        status: 200,
        body: {
          ok: true,
          demo_preset: true,
          analysis,
          items: [],
          groups: []
        }
      };
    }

    let raw;
    try {
      const content = fs.readFileSync(FIXTURE_SEARCH_PATH, "utf8");
      raw = JSON.parse(content);
    } catch (err) {
      return errorResponse(500, "SEARCH_FAILED", `读取模拟检索数据失败: ${err.message}`);
    }

    const validated = validateSearchResult(raw);
    if (!validated.items || validated.items.length === 0) {
      return errorResponse(500, "SEARCH_FAILED", "模拟检索结果为空或未通过契约校验");
    }

    return {
      status: 200,
      body: validated
    };
  }

  if (!env.zhihuAccessSecret) {
    return errorResponse(501, "NO_KEY", "未配置 ZHIHU_ACCESS_SECRET");
  }

  const [q1, q2] = buildQueries(q);
  const extraCount = EXTRA_GROUPS_BY_DEPTH[normDepth] || 0;
  const promptKey = normDepth === "deep" ? "p0_multi" : "p0";
  const canUseP0 = extraCount > 0 && Boolean(env.llmApiKey && getPrompt(promptKey));
  const p0CacheKey = `p0:${normDepth}:${q1}`;
  const gapMs = getSearchGapMs();

  let cachedExtraQueries = null;
  if (extraCount === 0) {
    cachedExtraQueries = [];
  } else if (!canUseP0) {
    cachedExtraQueries = Array(extraCount).fill("");
  } else {
    const cachedP0 = getCache(p0CacheKey, SEARCH_CACHE_TTL_MS);
    if (cachedP0 && Array.isArray(cachedP0.queries) && cachedP0.queries.length === extraCount) {
      cachedExtraQueries = cachedP0.queries;
    }
  }

  if (cachedExtraQueries !== null) {
    const fullCacheKey = buildSearchCacheKey(normDepth, [q1, q2, ...cachedExtraQueries]);
    const cached = getCache(fullCacheKey, SEARCH_CACHE_TTL_MS);
    if (cached && cached.ok === true && Array.isArray(cached.items) && Array.isArray(cached.groups)) {
      return {
        status: 200,
        body: cached
      };
    }
  }

  let allGroups;
  if (cachedExtraQueries !== null) {
    allGroups = await fetchGroupsSequentially([q1, q2, ...cachedExtraQueries], env.zhihuAccessSecret, gapMs);
  } else {
    // 固定前两组知乎串行抓取 与 P0 LLM 扩写并行执行，知乎通道始终保持单并发
    const basePromise = fetchGroupsSequentially([q1, q2], env.zhihuAccessSecret, gapMs);
    const p0Promise = generateExtraQueries(q1, [q1, q2], normDepth);
    const [baseGroups, extraQueries] = await Promise.all([basePromise, p0Promise]);

    if (extraQueries.some(Boolean)) {
      setCache(p0CacheKey, { queries: extraQueries });
    }
    if (extraQueries.some(Boolean) && gapMs > 0) {
      await delay(gapMs);
    }
    const extraGroups = await fetchGroupsSequentially(extraQueries, env.zhihuAccessSecret, gapMs);
    allGroups = [...baseGroups, ...extraGroups];
  }

  const result = mergeGroupResults(allGroups);
  if (result.status === 200) {
    const usedQueries = (result.body.groups || []).map((g) => g.query || "");
    const finalCacheKey = buildSearchCacheKey(normDepth, usedQueries);
    setCache(finalCacheKey, result.body);
  }
  return result;
}

module.exports = {
  search,
  QUERY_MAX_LEN,
  normalizeDepth,
  buildQueries,
  buildSearchCacheKey,
  sanitizeExtraQueries,
  mapZhihuItem,
  mergeGroupResults,
  fetchZhihuGroup,
  fetchZhihuGroupSafe,
  fetchGroupsSequentially,
  generateExtraQueries,
  generateThirdQuery
};
