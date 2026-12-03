"use strict";

/**
 * 检索会话票据（进程内内存）。
 *
 * 此实现依赖单实例部署：票据签发、签名密钥与额度计数都只在本进程内存中。
 * 多副本无法互认票据，也会各自重复消耗额度。
 *
 * 绑定策略（相对任务书字面「请求 items 的 ids 哈希 === 检索 itemsHash」的必要收口）：
 * 前端一次分析会把检索结果切成 5–7 片并发 POST /api/extract，每片只带子集。
 * 若要求整包哈希相等，正常链路会全部 403 ITEMS_MISMATCH。
 * 因此服务端保存完整 id 集合，校验时要求「请求中每个 id 都属于该次检索」，
 * 禁止拿这张票抽检索结果之外的文本。itemsHash 仍按整包计算并写入票据。
 */

const crypto = require("crypto");
const { normalizeDepth } = require("./search");

const TOKEN_TTL_SEC = 15 * 60;
const EXTRACT_QUOTA = 8;
const MERGE_QUOTA = 2;
const JANITOR_INTERVAL_MS = 5 * 60 * 1000;

let secret = "";
let secretFromEnv = false;
let warnedRandom = false;
let nowFn = () => Date.now();
const sessions = new Map();
let janitorTimer = null;

function currentMs() {
  return nowFn();
}

function currentSec() {
  return Math.floor(currentMs() / 1000);
}

function readEnvSecret() {
  return String(process.env.TICKET_SECRET || "").trim();
}

function getTicketSecret() {
  const fromEnv = readEnvSecret();
  if (fromEnv) {
    if (!secret || !secretFromEnv || secret !== fromEnv) {
      secret = fromEnv;
      secretFromEnv = true;
    }
    return secret;
  }
  if (secret && !secretFromEnv) return secret;
  secret = crypto.randomBytes(32).toString("hex");
  secretFromEnv = false;
  if (!warnedRandom) {
    console.warn("[ticket] 使用进程内随机密钥（重启后旧票据失效）");
    warnedRandom = true;
  }
  return secret;
}

/**
 * 启动时预先初始化密钥，保证随机密钥的提示出现在启动日志里，而不是第一次检索时。
 */
function initTicketSecret() {
  return getTicketSecret();
}

function base64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64url(text) {
  const padded = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, "base64");
}

function collectItemIds(items) {
  return (Array.isArray(items) ? items : []).map((it) =>
    it && it.id !== undefined && it.id !== null ? String(it.id) : ""
  );
}

function computeItemsHash(items) {
  const joined = collectItemIds(items)
    .slice()
    .sort()
    .join(",");
  return crypto.createHash("sha256").update(joined, "utf8").digest("hex");
}

function signPayloadB64(payloadB64, key) {
  return base64url(crypto.createHmac("sha256", key).update(payloadB64, "utf8").digest());
}

function timingSafeEqualText(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function fail(status, code, message) {
  return { ok: false, status, code, message };
}

function ok() {
  return { ok: true };
}

function parseToken(token) {
  if (token === undefined || token === null || String(token).trim() === "") {
    return { ok: false, reason: "required" };
  }
  const raw = String(token).trim();
  const dot = raw.indexOf(".");
  if (dot <= 0 || dot === raw.length - 1) {
    return { ok: false, reason: "invalid" };
  }
  const payloadB64 = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!payloadB64 || !sig) return { ok: false, reason: "invalid" };

  let payload;
  try {
    payload = JSON.parse(fromBase64url(payloadB64).toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "invalid" };
  }

  const expected = signPayloadB64(payloadB64, getTicketSecret());
  if (!timingSafeEqualText(sig, expected)) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, payload, payloadB64 };
}

function cleanupExpiredTickets(nowSec = currentSec()) {
  for (const [jti, rec] of sessions.entries()) {
    if (!rec || rec.exp <= nowSec) sessions.delete(jti);
  }
}

function startTicketJanitor() {
  if (janitorTimer) return janitorTimer;
  janitorTimer = setInterval(() => {
    cleanupExpiredTickets();
  }, JANITOR_INTERVAL_MS);
  if (typeof janitorTimer.unref === "function") janitorTimer.unref();
  return janitorTimer;
}

function stopTicketJanitor() {
  if (janitorTimer) {
    clearInterval(janitorTimer);
    janitorTimer = null;
  }
}

function normalizeBoundQuestion(q) {
  return String(q || "").trim().toLowerCase().replace(/[？?！!。\s]+/g, "");
}

function questionsAligned(a, b) {
  const na = normalizeBoundQuestion(a);
  const nb = normalizeBoundQuestion(b);
  return na !== "" && na === nb;
}

function issue(items, meta) {
  const ids = collectItemIds(items);
  const itemsHash = computeItemsHash(items);
  const iat = currentSec();
  const exp = iat + TOKEN_TTL_SEC;
  const jti = crypto.randomBytes(16).toString("hex");
  const payload = { h: itemsHash.slice(0, 16), iat, exp, jti };
  const payloadB64 = base64url(Buffer.from(JSON.stringify(payload), "utf8"));
  const token = `${payloadB64}.${signPayloadB64(payloadB64, getTicketSecret())}`;
  sessions.set(jti, {
    itemsHash,
    itemIds: new Set(ids.filter(Boolean)),
    extractLeft: EXTRACT_QUOTA,
    mergeLeft: MERGE_QUOTA,
    exp,
    question: String((meta && meta.question) || "").trim(),
    depth: normalizeDepth(meta && meta.depth)
  });
  return token;
}

/**
 * 只读校验：供 POST /api/snapshot 使用，不消耗 extract/merge 额度。
 * 缺票 TOKEN_REQUIRED；过期或签名无效一律 TOKEN_EXPIRED；
 * items 必须是该票 itemIds 的子集，否则 ITEMS_MISMATCH（不扣额度）；
 * question + depth 必须与签发时绑定的值一致，否则 TICKET_MISMATCH。
 */
function verifyForSnapshot(token, { items, question, depth } = {}) {
  const loaded = loadValidSession(token);
  if (!loaded.ok) {
    if (loaded.code === "TOKEN_INVALID") {
      return fail(403, "TOKEN_EXPIRED", "检索票据已过期，请重新检索");
    }
    return loaded;
  }
  const q = String(question || "").trim();
  const d = normalizeDepth(depth);
  if (!questionsAligned(q, loaded.rec.question) || d !== loaded.rec.depth) {
    return fail(403, "TICKET_MISMATCH", "票据与本次写入的问题不匹配，请重新检索");
  }
  if (!Array.isArray(items) || items.length === 0) {
    return fail(403, "ITEMS_MISMATCH", "结果已失效，请重新检索");
  }
  const ids = collectItemIds(items);
  if (ids.some((id) => !id) || ids.some((id) => !loaded.rec.itemIds.has(id))) {
    return fail(403, "ITEMS_MISMATCH", "结果已失效，请重新检索");
  }
  return ok();
}

function inspectSession(token) {
  const parsed = parseToken(token);
  if (!parsed.ok) return null;
  return sessions.get(parsed.payload.jti) || null;
}

function loadValidSession(token) {
  const parsed = parseToken(token);
  if (!parsed.ok) {
    if (parsed.reason === "required") {
      return fail(403, "TOKEN_REQUIRED", "缺少检索票据，请重新检索");
    }
    return fail(403, "TOKEN_INVALID", "检索票据无效，请重新检索");
  }
  const { payload } = parsed;
  const now = currentSec();
  if (!payload.jti || typeof payload.exp !== "number" || payload.exp <= now) {
    return fail(403, "TOKEN_EXPIRED", "检索票据已过期，请重新检索");
  }
  const rec = sessions.get(payload.jti);
  if (!rec) {
    // 签名有效但内存中没有（进程重启或已被清理）：按过期处理，便于前端自动重跑一次。
    return fail(403, "TOKEN_EXPIRED", "检索票据已过期，请重新检索");
  }
  if (rec.exp <= now) {
    sessions.delete(payload.jti);
    return fail(403, "TOKEN_EXPIRED", "检索票据已过期，请重新检索");
  }
  return { ok: true, rec, jti: payload.jti, payload };
}

function consumeExtract(token, items) {
  const loaded = loadValidSession(token);
  if (!loaded.ok) return loaded;
  if (!Array.isArray(items) || items.length === 0) {
    return fail(403, "ITEMS_MISMATCH", "结果已失效，请重新检索");
  }
  const ids = collectItemIds(items);
  if (ids.some((id) => !id) || ids.some((id) => !loaded.rec.itemIds.has(id))) {
    return fail(403, "ITEMS_MISMATCH", "结果已失效，请重新检索");
  }
  if (loaded.rec.extractLeft <= 0) {
    return fail(429, "EXTRACT_QUOTA_EXCEEDED", "本次检索的解析次数已用完，请重新检索");
  }
  loaded.rec.extractLeft -= 1;
  return ok();
}

function consumeMerge(token) {
  const loaded = loadValidSession(token);
  if (!loaded.ok) return loaded;
  if (loaded.rec.mergeLeft <= 0) {
    return fail(429, "MERGE_QUOTA_EXCEEDED", "本次检索的合并次数已用完，请重新检索");
  }
  loaded.rec.mergeLeft -= 1;
  return ok();
}

function resetTicketsForTests() {
  sessions.clear();
  nowFn = () => Date.now();
}

function setNowForTests(ms) {
  nowFn = typeof ms === "function" ? ms : () => ms;
}

function setTicketSecretForTests(value) {
  secret = String(value || "");
  secretFromEnv = Boolean(secret);
  warnedRandom = true;
}

module.exports = {
  TOKEN_TTL_SEC,
  EXTRACT_QUOTA,
  MERGE_QUOTA,
  initTicketSecret,
  getTicketSecret,
  computeItemsHash,
  issue,
  verifyForSnapshot,
  consumeExtract,
  consumeMerge,
  inspectSession,
  cleanupExpiredTickets,
  startTicketJanitor,
  stopTicketJanitor,
  resetTicketsForTests,
  setNowForTests,
  setTicketSecretForTests
};
