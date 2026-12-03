"use strict";

const fs = require("fs");
const path = require("path");

const PROMPT_PATHS = {
  p0: path.resolve(__dirname, "../prompts/p0_query.txt"),
  p0_multi: path.resolve(__dirname, "../prompts/p0_query_multi.txt"),
  p1: path.resolve(__dirname, "../prompts/p1_extract.txt"),
  p2: path.resolve(__dirname, "../prompts/p2_merge.txt"),
  place_view: path.resolve(__dirname, "../prompts/p_place_view.txt")
};

const PROMPT_CACHE = {};
const PROMPT_WARNINGS = [];

function loadPrompts() {
  PROMPT_WARNINGS.length = 0;
  for (const [key, filePath] of Object.entries(PROMPT_PATHS)) {
    try {
      const content = fs.readFileSync(filePath, "utf8");
      if (!content || !content.trim()) {
        PROMPT_CACHE[key] = "";
        PROMPT_WARNINGS.push(path.basename(filePath));
      } else {
        PROMPT_CACHE[key] = content;
      }
    } catch {
      PROMPT_CACHE[key] = "";
      PROMPT_WARNINGS.push(path.basename(filePath));
    }
  }
  for (const name of PROMPT_WARNINGS) {
    console.warn(`[prompt] 缺少或无法读取 prompt 文件: ${name}`);
  }
}

loadPrompts();

function getPrompt(key) {
  return PROMPT_CACHE[key] || "";
}

function renderPrompt(key, replacements = {}) {
  let text = getPrompt(key);
  if (!text) return "";
  for (const [token, value] of Object.entries(replacements)) {
    text = text.split(token).join(String(value === undefined || value === null ? "" : value));
  }
  return text;
}

/**
 * 读取并规范化服务端环境变量。
 * 绝不在此模块中打印任何密钥值。
 */
function getEnv() {
  const rawPort = Number.parseInt(process.env.PORT || "8080", 10);
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 8080;

  return {
    port,
    zhihuAccessSecret: (process.env.ZHIHU_ACCESS_SECRET || "").trim(),
    llmBaseUrl: (process.env.LLM_BASE_URL || "https://api.deepseek.com/v1").trim().replace(/\/+$/, ""),
    llmApiKey: (process.env.LLM_API_KEY || "").trim(),
    llmModel: (process.env.LLM_MODEL || "deepseek-chat").trim(),
    isMock: process.env.MOCK === "1"
  };
}

/**
 * 服务启动时检查必填环境变量与 prompt 文件并输出明确日志（不打印任何密钥值）。
 */
function logEnvStartup() {
  const env = getEnv();
  const missing = [];
  if (!env.zhihuAccessSecret) missing.push("ZHIHU_ACCESS_SECRET");
  if (!env.llmApiKey) missing.push("LLM_API_KEY");

  if (missing.length > 0) {
    console.warn(`[env] 缺少必填环境变量: ${missing.join(", ")}（非 MOCK 模式下相关接口将返回 501 NO_KEY）`);
  }
  if (PROMPT_WARNINGS.length > 0) {
    console.warn(`[prompt] 缺少或无法读取 prompt 文件: ${PROMPT_WARNINGS.join(", ")}`);
  }
  console.log(`[env] 启动配置: PORT=${env.port}, MOCK=${env.isMock ? "1" : "0"}, LLM_MODEL=${env.llmModel}`);
}

/**
 * 解析 LLM 输出为 JSON 对象，支持剥离首尾代码围栏。
 */
function parseLlmJson(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    const obj = JSON.parse(trimmed);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch {
    // 尝试剥离代码围栏后再解析一次
  }

  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      const obj = JSON.parse(fenceMatch[1].trim());
      if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
    } catch {
      return null;
    }
  }
  return null;
}

const LLM_MAX_ATTEMPTS = 3;
const LLM_RETRY_TEMPERATURE_CEIL = 0.1;
const LLM_RETRY_MAX_TOKENS_FLOOR = 4800;
const LLM_RETRY_MAX_TOKENS_CEIL = 8000;

const RETRY_NOTE_JSON = "上次输出不是合法 JSON。只输出一个 JSON 对象，不要代码围栏，不要任何解释。";
const RETRY_NOTE_TRUNCATED =
  "上次输出被长度截断。请压缩每一条的说明文字，保留全部字段与全部条目。";
const RETRY_NOTE_SCHEMA = "上次输出解析失败。请严格按 schema 输出，不要省略任何必填字段。";

/**
 * 按「3 次递进」规则给出第 n 次尝试的参数与追加提示。
 * #1 原样；#2 降温 + 只输出 JSON；#3 视上一次是否被长度截断决定是否放大 max_tokens。
 */
function planLlmAttempt(n, { temperature, maxTokens, prevFinishReason }) {
  if (n <= 1) {
    return { temperature, maxTokens, note: "" };
  }

  const retryTemperature = Math.min(temperature, LLM_RETRY_TEMPERATURE_CEIL);
  if (n === 2) {
    return { temperature: retryTemperature, maxTokens, note: RETRY_NOTE_JSON };
  }

  if (prevFinishReason === "length") {
    const enlarged = Math.min(
      LLM_RETRY_MAX_TOKENS_CEIL,
      Math.max(Math.round(maxTokens * 1.5), LLM_RETRY_MAX_TOKENS_FLOOR)
    );
    return { temperature: retryTemperature, maxTokens: enlarged, note: RETRY_NOTE_TRUNCATED };
  }
  return { temperature: retryTemperature, maxTokens, note: RETRY_NOTE_SCHEMA };
}

/**
 * 调 OpenAI 兼容 /chat/completions 接口，强制 JSON 输出；
 * 解析失败按「3 次递进」重试（降温 → 长度截断时放大 max_tokens），每次尝试打一行 [llm] 日志。
 */
async function callLlmJson({
  systemPrompt,
  userPrompt,
  temperature = 0.2,
  maxTokens = 2000,
  timeoutMs = 20000
}) {
  const env = getEnv();
  const url = `${env.llmBaseUrl}/chat/completions`;
  const baseMessages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];

  async function sendOnce(messages, attemptTemperature, attemptMaxTokens) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.llmApiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: env.llmModel,
          messages,
          temperature: attemptTemperature,
          max_tokens: attemptMaxTokens,
          response_format: { type: "json_object" },
          stream: false
        }),
        signal: controller.signal
      });

      if (!res.ok) {
        return {
          ok: false,
          kind: "llm_failed",
          status: res.status,
          message: `LLM 上游失败: HTTP ${res.status}`
        };
      }

      let payload;
      try {
        payload = await res.json();
      } catch {
        return {
          ok: false,
          kind: "llm_failed",
          status: res.status,
          message: "LLM 上游响应非合法 JSON"
        };
      }

      const content =
        payload &&
        payload.choices &&
        payload.choices[0] &&
        payload.choices[0].message &&
        payload.choices[0].message.content;

      return {
        ok: true,
        content: typeof content === "string" ? content : "",
        finishReason:
          (payload.choices[0] && payload.choices[0].finish_reason) || ""
      };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return {
          ok: false,
          kind: "llm_failed",
          timeout: true,
          message: "LLM 请求超时 (timeout)"
        };
      }
      return {
        ok: false,
        kind: "llm_failed",
        message: `LLM 网络失败: ${(err && err.message) || "network_error"}`
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const attempts = [];
  let lastFinishReason = "";

  for (let n = 1; n <= LLM_MAX_ATTEMPTS; n += 1) {
    const plan = planLlmAttempt(n, {
      temperature,
      maxTokens,
      prevFinishReason: lastFinishReason
    });
    const messages = plan.note
      ? [...baseMessages, { role: "user", content: plan.note }]
      : baseMessages;

    const startedAt = Date.now();
    const res = await sendOnce(messages, plan.temperature, plan.maxTokens);
    const elapsedMs = Date.now() - startedAt;

    if (!res.ok) {
      // 上游失败（超时 / 5xx / 网络）不属于可递进重试的格式问题，直接上抛并留痕。
      attempts.push({
        n,
        ok: false,
        kind: res.kind || "llm_failed",
        finishReason: "",
        outChars: 0
      });
      console.log(
        `[llm] attempt=${n} ok=false finish= outChars=0 maxTokens=${plan.maxTokens} elapsedMs=${elapsedMs} kind=${res.kind || "llm_failed"}`
      );
      return { ...res, finishReason: "", attempts };
    }

    const finishReason = typeof res.finishReason === "string" ? res.finishReason : "";
    const outChars = typeof res.content === "string" ? res.content.length : 0;
    const parsed = parseLlmJson(res.content);
    lastFinishReason = finishReason;

    attempts.push({
      n,
      ok: Boolean(parsed),
      kind: parsed ? "ok" : "schema_invalid",
      finishReason,
      outChars
    });
    console.log(
      `[llm] attempt=${n} ok=${parsed ? "true" : "false"} finish=${finishReason} outChars=${outChars} maxTokens=${plan.maxTokens} elapsedMs=${elapsedMs}`
    );

    if (parsed) {
      return { ok: true, data: parsed, finishReason, attempts };
    }
  }

  const last = attempts[attempts.length - 1] || {};
  return {
    ok: false,
    kind: "schema_invalid",
    message:
      `模型连续 ${attempts.length} 次输出非合法 JSON` +
      `（最后一次 finish=${last.finishReason || "unknown"}，输出 ${last.outChars || 0} 字符）`,
    finishReason: last.finishReason || "",
    attempts
  };
}

module.exports = {
  PROMPT_PATHS,
  loadPrompts,
  getPrompt,
  renderPrompt,
  getEnv,
  logEnvStartup,
  parseLlmJson,
  planLlmAttempt,
  LLM_MAX_ATTEMPTS,
  callLlmJson
};
