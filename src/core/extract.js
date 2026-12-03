"use strict";

const fs = require("fs");
const path = require("path");
const { getEnv, getPrompt, callLlmJson } = require("./env");
const { validateExtractResult } = require("./validate");

const FIXTURES_DIR = path.resolve(__dirname, "../../fixtures");
const TRUNCATION_SUFFIX = "…（以下截断）";
const MAX_ITEM_TEXT_LEN = 800;
const MIN_ITEM_TEXT_LEN = 20;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorResponse(status, code, message, detail) {
  const error = { code, message };
  if (detail) error.detail = detail;
  return {
    status,
    body: {
      ok: false,
      error
    }
  };
}

/**
 * 在 MOCK=1 模式下，根据传入 items 推断对应分片编号（1/2/3），不新增契约字段。
 */
function inferSliceNumber(items) {
  const firstItem = items[0];
  const firstId = firstItem && typeof firstItem.id === "string" ? firstItem.id.trim() : "";

  try {
    const searchRaw = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "search.json"), "utf8"));
    if (searchRaw && Array.isArray(searchRaw.items)) {
      for (const item of items) {
        const id = item && typeof item.id === "string" ? item.id.trim() : "";
        if (!id) continue;
        const idx = searchRaw.items.findIndex((it) => it && it.id === id);
        if (idx >= 0) {
          return Math.min(3, Math.max(1, Math.floor(idx / 10) + 1));
        }
      }
    }
  } catch {
    // 忽略读取错误，使用 ID 区间兜底推断
  }

  const numId = Number.parseInt(firstId, 10);
  if (Number.isFinite(numId)) {
    if (numId >= 1021) return 3;
    if (numId >= 1011) return 2;
  }
  return 1;
}

/**
 * 送 LLM 前的数据整形：过滤 < 20 字短文本，超过 800 字截断并追加「…（以下截断）」。
 */
function prepareExtractItems(items) {
  const validItems = [];
  let skippedShortCount = 0;
  const maxBodyLen = MAX_ITEM_TEXT_LEN - TRUNCATION_SUFFIX.length;

  for (const item of items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim()) {
      skippedShortCount += 1;
      continue;
    }
    const text = typeof item.text === "string" ? item.text : "";
    if (text.trim().length < MIN_ITEM_TEXT_LEN) {
      skippedShortCount += 1;
      continue;
    }
    const shapedText =
      text.length > MAX_ITEM_TEXT_LEN
        ? text.slice(0, maxBodyLen) + TRUNCATION_SUFFIX
        : text;
    validItems.push({
      ...item,
      shapedText
    });
  }

  return { validItems, skippedShortCount };
}

/**
 * 按 prompt抽取.md §3.3 构造 P1 user 消息。
 */
function buildExtractUserPrompt(preparedItems, question = "") {
  const blocks = preparedItems.map((it, idx) => {
    const author = typeof it.author === "string" && it.author ? it.author : "匿名用户";
    const voteup = typeof it.voteup === "number" && Number.isFinite(it.voteup) ? it.voteup : 0;
    const badgePart = typeof it.badge === "string" && it.badge.trim() ? ` 认证=${it.badge.trim()}` : "";
    const title = typeof it.title === "string" ? it.title : "";
    const bodyText = typeof it.shapedText === "string" ? it.shapedText : it.text || "";
    return `[${idx + 1}] id=${it.id} 作者=${author} 赞同=${voteup}${badgePart}\n标题：${title}\n正文：${bodyText}`;
  });

  const qPrefix =
    typeof question === "string" && question.trim() ? `【问题】${question.trim()}\n\n` : "";
  return `${qPrefix}【内容】\n${blocks.join("\n\n")}`;
}

/**
 * 将最多 10 条内容抽成结构化主张。
 * MOCK=1：读取 fixtures/extract-1/2/3.json 并执行引用回溯与契约校验。
 * MOCK=0：调 P1 LLM 抽取主张，过 validateExtractResult。
 */
async function extract(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.items)) {
    return errorResponse(400, "INVALID_INPUT", "请求体必须包含 items 数组");
  }
  if (body.items.length > 10) {
    return errorResponse(400, "TOO_MANY_ITEMS", "单次抽取最多支持 10 条内容");
  }
  if (body.items.length === 0) {
    return errorResponse(400, "INVALID_INPUT", "items 不能为空");
  }

  const env = getEnv();

  if (env.isMock) {
    const sliceNum = inferSliceNumber(body.items);
    // 错峰延迟，使并行请求时前端能依次呈现 1/3 -> 2/3 -> 3/3 进度
    await delay(sliceNum * 180);

    const fixturePath = path.join(FIXTURES_DIR, `extract-${sliceNum}.json`);
    let fileContent;
    try {
      fileContent = fs.readFileSync(fixturePath, "utf8");
    } catch (err) {
      return errorResponse(502, "LLM_FAILED", `模拟抽取分片 ${sliceNum} 失败: ${err.code || err.message}`);
    }

    let raw;
    try {
      raw = JSON.parse(fileContent);
    } catch {
      return errorResponse(422, "SCHEMA_INVALID", `模拟抽取分片 ${sliceNum} JSON 解析失败`);
    }

    if (!raw || !Array.isArray(raw.claims)) {
      return errorResponse(422, "SCHEMA_INVALID", `模拟抽取分片 ${sliceNum} 缺少 claims 数组`);
    }

    const validated = validateExtractResult(raw.claims, body.items, raw.warnings || []);
    if (validated.claims.length === 0) {
      return errorResponse(422, "SCHEMA_INVALID", `模拟抽取分片 ${sliceNum} 未能通过任何主张校验`);
    }

    return {
      status: 200,
      body: validated
    };
  }

  if (!env.llmApiKey) {
    return errorResponse(501, "NO_KEY", "未配置 LLM_API_KEY");
  }

  const systemPrompt = getPrompt("p1");
  if (!systemPrompt) {
    return errorResponse(500, "PROMPT_MISSING", "缺少 p1_extract.txt prompt 文件");
  }

  const { validItems } = prepareExtractItems(body.items);
  if (validItems.length === 0) {
    return errorResponse(422, "SCHEMA_INVALID", "所有输入条目正文均不足 20 字，未能抽出有效主张");
  }

  const userPrompt = buildExtractUserPrompt(
    validItems,
    typeof body.question === "string" ? body.question : ""
  );

  const llmRes = await callLlmJson({
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: Math.min(6000, 1600 + validItems.length * 220),
    timeoutMs: 20000
  });

  if (!llmRes.ok) {
    if (llmRes.kind === "schema_invalid") {
      const last = (llmRes.attempts && llmRes.attempts[llmRes.attempts.length - 1]) || {};
      const cause = last.finishReason === "length" ? "OUTPUT_TRUNCATED" : "SCHEMA_INVALID";
      return errorResponse(
        422,
        "SCHEMA_INVALID",
        `模型输出无法解析（${llmRes.attempts ? llmRes.attempts.length : 1} 次尝试，` +
          `最后一次 finish=${last.finishReason || "unknown"}，输出 ${last.outChars || 0} 字符）`,
        cause
      );
    }
    return errorResponse(502, "LLM_FAILED", llmRes.message);
  }

  if (!llmRes.data || !Array.isArray(llmRes.data.claims)) {
    return errorResponse(422, "SCHEMA_INVALID", "模型返回 JSON 缺少 claims 数组");
  }

  const rawClaims = llmRes.data.claims.map((c, idx) => {
    if (!c || typeof c !== "object" || Array.isArray(c)) return c;
    const rawQuote = typeof c.quote === "string" ? c.quote : "";
    const cleanQuote = rawQuote.endsWith(TRUNCATION_SUFFIX)
      ? rawQuote.slice(0, -TRUNCATION_SUFFIX.length)
      : rawQuote;
    return {
      ...c,
      id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : `c${idx + 1}`,
      item_id: c.item_id !== undefined && c.item_id !== null ? String(c.item_id).trim() : "",
      quote: cleanQuote
    };
  });

  const validated = validateExtractResult(rawClaims, body.items, []);
  if (validated.claims.length === 0) {
    return errorResponse(422, "SCHEMA_INVALID", "模型输出主张均未通过引用回溯或契约校验");
  }

  // 片内连续编号 c1..cK（跨片全局连续由前端在合并前重编）
  validated.claims = validated.claims.map((c, idx) => ({
    ...c,
    id: `c${idx + 1}`
  }));

  return {
    status: 200,
    body: validated
  };
}

module.exports = {
  TRUNCATION_SUFFIX,
  MAX_ITEM_TEXT_LEN,
  MIN_ITEM_TEXT_LEN,
  prepareExtractItems,
  buildExtractUserPrompt,
  extract
};
