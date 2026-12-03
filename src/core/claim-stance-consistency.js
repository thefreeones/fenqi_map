"use strict";

/**
 * 归类后的一致性核对：论据是否支持所在立场主张。
 * 不改 P2 合并主提示/判定规则，不发明新立场，不放宽事实闸门。
 * 已锁预置（996 / 彩礼）整段跳过；失败、超时或结果不合法时保留原归类。
 */

const fs = require("fs");
const path = require("path");
const { callLlmJson } = require("./env");
const { isLockedPresetQuestion } = require("./preset-lock");
const { validateAnalysis } = require("./validate");

const PROMPT_PATH = path.resolve(__dirname, "../prompts/p2_consistency.txt");
const CONSISTENCY_TEMPERATURE = 0.3;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadConsistencyPrompt() {
  try {
    const text = fs.readFileSync(PROMPT_PATH, "utf8");
    return text && text.trim() ? text : "";
  } catch {
    return "";
  }
}

function shouldSkipConsistencyCheck(question, analysis) {
  if (isLockedPresetQuestion(question)) return true;
  const topicQuery =
    analysis && analysis.topic && typeof analysis.topic.query === "string" ? analysis.topic.query : "";
  if (topicQuery && isLockedPresetQuestion(topicQuery)) return true;
  return false;
}

function collectClaimsFromAnalysis(analysis, extraClaims) {
  const map = new Map();
  const add = (claim) => {
    if (claim && typeof claim === "object" && typeof claim.id === "string" && claim.id.trim()) {
      map.set(claim.id, claim);
    }
  };
  const positions = analysis && Array.isArray(analysis.positions) ? analysis.positions : [];
  for (const pos of positions) {
    for (const claim of pos && Array.isArray(pos.claims) ? pos.claims : []) add(claim);
  }
  if (Array.isArray(extraClaims)) {
    for (const claim of extraClaims) add(claim);
  }
  return [...map.values()];
}

function buildConsistencyUserPrompt(question, analysis) {
  const positions = Array.isArray(analysis && analysis.positions) ? analysis.positions : [];
  const compact = positions.map((pos) => ({
    id: pos && pos.id,
    label: pos && pos.label,
    steelman: pos && pos.steelman,
    claims: Array.isArray(pos && pos.claims)
      ? pos.claims.map((claim) => ({
          id: claim && claim.id,
          text: claim && claim.text ? claim.text : "",
          quote: claim && claim.quote ? claim.quote : ""
        }))
      : []
  }));
  return `题目：${String(question || "").trim()}\n已归类的立场与论据：\n${JSON.stringify(compact, null, 2)}`;
}

function findClaimLocation(positions, claimId) {
  for (const pos of positions) {
    const list = pos && Array.isArray(pos.claims) ? pos.claims : [];
    const index = list.findIndex((claim) => claim && claim.id === claimId);
    if (index >= 0) return { pos, index };
  }
  return null;
}

/**
 * 解析模型输出。整体不合法时 ok=false，调用方必须保留原归类。
 */
function parseConsistencyMoves(data, analysis) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "not_object" };
  }
  if (!Array.isArray(data.moves)) {
    return { ok: false, reason: "moves_not_array" };
  }

  const positionIds = new Set();
  const positions = analysis && Array.isArray(analysis.positions) ? analysis.positions : [];
  for (const pos of positions) {
    if (pos && typeof pos.id === "string" && pos.id.trim()) positionIds.add(pos.id.trim());
  }

  const moves = [];
  for (const raw of data.moves) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, reason: "malformed_move" };
    }
    const claimId = typeof raw.claim_id === "string" ? raw.claim_id.trim() : "";
    const from = typeof raw.from === "string" ? raw.from.trim() : "";
    let to = raw.to;
    if (to === null || to === "" || to === "unassigned" || to === "未归入") {
      to = null;
    } else if (typeof to === "string") {
      to = to.trim();
      if (!to) to = null;
    } else {
      return { ok: false, reason: "malformed_to" };
    }
    if (!claimId || !from) {
      return { ok: false, reason: "malformed_move" };
    }
    if (!positionIds.has(from)) {
      return { ok: false, reason: "unknown_from" };
    }
    if (to !== null && !positionIds.has(to)) {
      return { ok: false, reason: "unknown_target" };
    }
    if (to === from) continue;
    moves.push({ claim_id: claimId, from, to });
  }
  return { ok: true, moves };
}

function syncCruxClaimIds(cruxes, unassignedIds) {
  if (!Array.isArray(cruxes) || unassignedIds.size === 0) return cruxes;
  for (const crux of cruxes) {
    if (!crux || typeof crux !== "object") continue;
    if (Array.isArray(crux.claim_ids)) {
      crux.claim_ids = crux.claim_ids.filter((id) => !unassignedIds.has(id));
    }
    const sourceId = crux.layer_source_claim_id;
    if (typeof sourceId === "string" && unassignedIds.has(sourceId)) {
      crux.layer_source_claim_id =
        Array.isArray(crux.claim_ids) && crux.claim_ids.length > 0 ? crux.claim_ids[0] : "";
    }
  }
  return cruxes;
}

/**
 * 按核对结果改挂或卸下。若改完会把 contested 地图拆到不足两个立场，返回 null，调用方保留原归类。
 */
function applyClaimStanceMoves(analysis, moves) {
  if (!analysis || typeof analysis !== "object" || Array.isArray(analysis)) return null;
  if (!Array.isArray(moves) || moves.length === 0) return cloneJson(analysis);

  const next = cloneJson(analysis);
  const positions = Array.isArray(next.positions) ? next.positions : [];
  const unassigned = [];

  for (const move of moves) {
    const loc = findClaimLocation(positions, move.claim_id);
    if (!loc || loc.pos.id !== move.from) return null;
    const [claim] = loc.pos.claims.splice(loc.index, 1);
    if (move.to === null) {
      unassigned.push(claim);
    } else {
      const dest = positions.find((pos) => pos && pos.id === move.to);
      if (!dest || !Array.isArray(dest.claims)) return null;
      dest.claims.push(claim);
    }
  }

  const remaining = positions.filter((pos) => pos && Array.isArray(pos.claims) && pos.claims.length > 0);
  const status = next.topic_status || "contested";
  if (status === "contested" && remaining.length < 2) return null;

  const unassignedIds = new Set(unassigned.map((claim) => claim.id));
  next.cruxes = syncCruxClaimIds(Array.isArray(next.cruxes) ? next.cruxes : [], unassignedIds);

  const claims = collectClaimsFromAnalysis(analysis, unassigned);
  try {
    return validateAnalysis(next, { claims });
  } catch {
    return null;
  }
}

async function applyClaimStanceConsistency(analysis, question, options = {}) {
  if (!analysis || typeof analysis !== "object" || Array.isArray(analysis)) return analysis;
  if (shouldSkipConsistencyCheck(question, analysis)) return analysis;

  const positions = Array.isArray(analysis.positions) ? analysis.positions : [];
  if (positions.length === 0) return analysis;

  const prompt = options.promptText != null ? options.promptText : loadConsistencyPrompt();
  if (!prompt || !String(prompt).trim()) return analysis;

  const llm = typeof options.callLlmJson === "function" ? options.callLlmJson : callLlmJson;
  const temperature =
    typeof options.temperature === "number" && options.temperature <= CONSISTENCY_TEMPERATURE
      ? options.temperature
      : CONSISTENCY_TEMPERATURE;

  try {
    const llmRes = await llm({
      systemPrompt: prompt,
      userPrompt: buildConsistencyUserPrompt(question, analysis),
      temperature,
      maxTokens: options.maxTokens || 2000,
      timeoutMs: options.timeoutMs || 20000
    });
    if (!llmRes || !llmRes.ok || !llmRes.data) return analysis;
    const parsed = parseConsistencyMoves(llmRes.data, analysis);
    if (!parsed.ok) return analysis;
    if (parsed.moves.length === 0) return analysis;
    const next = applyClaimStanceMoves(analysis, parsed.moves);
    return next || analysis;
  } catch {
    return analysis;
  }
}

module.exports = {
  CONSISTENCY_TEMPERATURE,
  PROMPT_PATH,
  shouldSkipConsistencyCheck,
  loadConsistencyPrompt,
  buildConsistencyUserPrompt,
  parseConsistencyMoves,
  applyClaimStanceMoves,
  applyClaimStanceConsistency
};
