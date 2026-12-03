"use strict";

/**
 * 维稳：锁住 996 / 彩礼预置已核挂载，并给话题层附上对口依据库。
 *
 * 锁的是挂载与快照写回，不改写预置文本，不放宽分歧句闸门。
 * 仅 996、彩礼两题；父母题即使已有预置已核，本轮不纳入锁死。
 * snapshots.put 只写进程内内存，永远不得把 live merge 写回 questions.json。
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { validateAnalysis } = require("./validate");
const factMatch = require("./fact-match");

const FACTS_PATH = path.resolve(__dirname, "../../data/facts.json");

function loadLibraryFactsFromDisk() {
  try {
    const parsed = JSON.parse(fs.readFileSync(FACTS_PATH, "utf8"));
    const rawList = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.facts) ? parsed.facts : [];
    return rawList.filter((item) => item && typeof item === "object" && typeof item.id === "string");
  } catch {
    return [];
  }
}

function listTopicLibraryFacts(question, factsList) {
  const list = Array.isArray(factsList) && factsList.length ? factsList : loadLibraryFactsFromDisk();
  return factMatch.listTopicLibraryFacts(question, list);
}

const QUESTIONS_PATH = path.resolve(__dirname, "../../public/data/questions.json");

const LOCKED_PRESETS = Object.freeze([
  Object.freeze({ query: "996 工作制合理吗", factId: "P018", label: "部分核实" }),
  Object.freeze({ query: "彩礼该不该给", factId: "P011", label: "属实" })
]);

function normalizeTopicKey(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[？?！!。\s]+/g, "");
}

function getLockedPresetSpec(question) {
  const n = normalizeTopicKey(question);
  if (!n) return null;
  return LOCKED_PRESETS.find((item) => normalizeTopicKey(item.query) === n) || null;
}

function isLockedPresetQuestion(question) {
  return Boolean(getLockedPresetSpec(question));
}

function mayWriteQuestionsFile(question) {
  // 任何 live 结果都不得写回预置快照文件；锁定题更是硬拒绝。
  void question;
  return false;
}

function loadQuestionsEntries() {
  const entries = [];
  try {
    const raw = JSON.parse(fs.readFileSync(QUESTIONS_PATH, "utf8"));
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const query = item && item.topic && typeof item.topic.query === "string" ? item.topic.query.trim() : "";
        if (query && item && typeof item === "object") entries.push({ query, analysis: item });
      }
    } else if (raw && typeof raw === "object") {
      for (const key of Object.keys(raw)) {
        const item = raw[key];
        const fromTopic =
          item && item.topic && typeof item.topic.query === "string" ? item.topic.query.trim() : "";
        const query = fromTopic || String(key || "").trim();
        if (query && item && typeof item === "object") entries.push({ query, analysis: item });
      }
    }
  } catch {
    return [];
  }
  return entries;
}

function loadLockedPresetAnalysis(question) {
  const spec = getLockedPresetSpec(question);
  if (!spec) return null;
  const want = normalizeTopicKey(spec.query);
  const alt = normalizeTopicKey(question);
  for (const entry of loadQuestionsEntries()) {
    const n = normalizeTopicKey(entry.query);
    if (n === want || n === alt) return entry.analysis;
  }
  return null;
}

function questionsFileDigest() {
  const buf = fs.readFileSync(QUESTIONS_PATH);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function collectClaimsFromAnalysis(analysis) {
  const claims = [];
  const seen = new Set();
  const positions = analysis && Array.isArray(analysis.positions) ? analysis.positions : [];
  for (const pos of positions) {
    const list = pos && Array.isArray(pos.claims) ? pos.claims : [];
    for (const claim of list) {
      if (!claim || typeof claim !== "object") continue;
      const id = typeof claim.id === "string" ? claim.id : "";
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      claims.push(claim);
    }
  }
  return claims;
}

function pendingVerdict() {
  return {
    label: "暂未核查",
    evidence: "暂未核查",
    as_of: new Date().toISOString().slice(0, 10)
  };
}

function isMountedCrux(crux) {
  if (!crux || typeof crux !== "object") return false;
  if (typeof crux.verdict_ref === "string" && crux.verdict_ref.trim()) return true;
  const verdict = crux.verdict && typeof crux.verdict === "object" ? crux.verdict : null;
  if (!verdict) return false;
  if (typeof verdict.basis_text === "string" && verdict.basis_text.trim()) return true;
  const label = typeof verdict.label === "string" ? verdict.label.trim() : "";
  return Boolean(label) && label !== "暂未核查";
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function restoreCruxMount(liveCrux, presetCrux) {
  const next = { ...liveCrux };
  next.question = presetCrux.question;
  next.verdict_ref = presetCrux.verdict_ref;
  next.verdict = cloneJson(presetCrux.verdict);
  if (presetCrux.layer) next.layer = presetCrux.layer;
  if (presetCrux.adjudicability) next.adjudicability = presetCrux.adjudicability;
  return next;
}

function unmountCrux(crux) {
  const next = { ...crux };
  next.verdict_ref = null;
  next.verdict = pendingVerdict();
  return next;
}

function copyLockedCrux(presetCrux) {
  const next = {
    question: presetCrux.question,
    layer: presetCrux.layer || "L3",
    adjudicability: presetCrux.adjudicability || "high",
    claim_ids: [],
    verdict_ref: presetCrux.verdict_ref,
    verdict: cloneJson(presetCrux.verdict),
    related_count: 0,
    related_sources: [],
    dispute_lines: Array.isArray(presetCrux.dispute_lines) ? cloneJson(presetCrux.dispute_lines) : []
  };
  return next;
}

/**
 * 将 live merge 的已核挂载锁回预置那一挂。
 * 不改立场/共识正文；错挂卸下；若预置已核分歧句缺失则补回，避免改挂或挂空。
 */
function applyLockedPresetMounts(analysis, question) {
  const spec = getLockedPresetSpec(question);
  if (!spec) return analysis;
  const preset = loadLockedPresetAnalysis(question);
  if (!preset || !Array.isArray(preset.cruxes)) return analysis;

  const lockedCruxes = preset.cruxes.filter(
    (c) => c && typeof c.question === "string" && c.verdict_ref === spec.factId
  );
  if (lockedCruxes.length === 0) return analysis;

  const lockedByQuestion = new Map();
  for (const crux of lockedCruxes) {
    lockedByQuestion.set(normalizeTopicKey(crux.question), crux);
  }

  const src = analysis && typeof analysis === "object" && !Array.isArray(analysis) ? { ...analysis } : {};
  const liveCruxes = Array.isArray(src.cruxes) ? src.cruxes : [];
  const seenLocked = new Set();
  const nextCruxes = [];

  for (const crux of liveCruxes) {
    if (!crux || typeof crux !== "object") continue;
    const key = normalizeTopicKey(crux.question);
    const presetCrux = lockedByQuestion.get(key);
    if (presetCrux) {
      nextCruxes.push(restoreCruxMount(crux, presetCrux));
      seenLocked.add(key);
      continue;
    }
    nextCruxes.push(isMountedCrux(crux) ? unmountCrux(crux) : crux);
  }

  const missing = [];
  for (const [key, presetCrux] of lockedByQuestion.entries()) {
    if (!seenLocked.has(key)) missing.push(copyLockedCrux(presetCrux));
  }
  src.cruxes = missing.concat(nextCruxes);
  src.verdict_bar = Array.isArray(preset.verdict_bar) ? cloneJson(preset.verdict_bar) : [];
  if (src.topic && typeof src.topic === "object") {
    src.topic = { ...src.topic, query: src.topic.query || spec.query };
  } else {
    src.topic = { query: spec.query, type: "social", senses: [] };
  }

  const claims = collectClaimsFromAnalysis(src);
  return validateAnalysis(src, { claims });
}

function attachTopicLibraryFacts(analysis, question) {
  if (!analysis || typeof analysis !== "object" || Array.isArray(analysis)) return analysis;
  const q =
    (analysis.topic && typeof analysis.topic.query === "string" && analysis.topic.query) ||
    question ||
    "";
  analysis.topic_library_facts = listTopicLibraryFacts(q);
  return analysis;
}

function finalizeLiveMergeAnalysis(analysis, question) {
  const locked = applyLockedPresetMounts(analysis, question);
  return attachTopicLibraryFacts(locked, question);
}

/**
 * 明确拒绝把分析写回 questions.json。供测试与未来写回路径共用。
 */
function refuseQuestionsFileWrite(question, _analysis) {
  return {
    ok: false,
    status: 409,
    code: isLockedPresetQuestion(question) ? "PRESET_LOCKED" : "PRESET_FILE_READONLY",
    message: "不得把实时合并结果写回预置快照文件 public/data/questions.json"
  };
}

module.exports = {
  QUESTIONS_PATH,
  LOCKED_PRESETS,
  normalizeTopicKey,
  getLockedPresetSpec,
  isLockedPresetQuestion,
  mayWriteQuestionsFile,
  loadLockedPresetAnalysis,
  questionsFileDigest,
  applyLockedPresetMounts,
  attachTopicLibraryFacts,
  finalizeLiveMergeAnalysis,
  refuseQuestionsFileWrite,
  listTopicLibraryFacts
};
