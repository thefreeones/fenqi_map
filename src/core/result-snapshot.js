"use strict";

/**
 * 分析结果快照（进程内内存）。
 *
 * key = sha256(question.trim() + "|" + depth)，不含检索结果哈希：
 * 同一问题在 TTL 内重复打开应命中，而不是因为知乎结果微调而永远不命中。
 *
 * 此实现依赖单实例：多副本各自一份内存，无法互认。
 * 上限 50 条 LRU；TTL 60 分钟。过期条目在读取/写入/定时清理时删除。
 */

const crypto = require("crypto");
const { normalizeDepth } = require("./search");
const { validateAnalysis } = require("./validate");
const { finalizeLiveMergeAnalysis, mayWriteQuestionsFile } = require("./preset-lock");

const SNAPSHOT_TTL_MS = 60 * 60 * 1000;
const SNAPSHOT_MAX = 50;
const JANITOR_INTERVAL_MS = 5 * 60 * 1000;

let nowFn = () => Date.now();
const store = new Map();
let janitorTimer = null;

function currentMs() {
  return nowFn();
}

function makeKey(question, depth) {
  const q = String(question || "").trim();
  const d = normalizeDepth(depth);
  return crypto.createHash("sha256").update(`${q}|${d}`, "utf8").digest("hex");
}

function makeId() {
  return "s_" + crypto.randomBytes(3).toString("hex");
}

function isExpired(rec, now = currentMs()) {
  return !rec || typeof rec.createdAt !== "number" || now - rec.createdAt > SNAPSHOT_TTL_MS;
}

function cleanupExpired(now = currentMs()) {
  for (const [key, rec] of store.entries()) {
    if (isExpired(rec, now)) store.delete(key);
  }
}

function touch(key, rec) {
  store.delete(key);
  store.set(key, rec);
}

function evictWhileFull() {
  cleanupExpired();
  while (store.size >= SNAPSHOT_MAX) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

function get(question, depth) {
  const key = makeKey(question, depth);
  const rec = store.get(key);
  if (!rec) return null;
  if (isExpired(rec)) {
    store.delete(key);
    return null;
  }
  touch(key, rec);
  return rec;
}

function put({ question, depth, search, analysis }) {
  const q = String(question || "").trim();
  if (!q) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "缺少 question" };
  }
  if (!analysis || typeof analysis !== "object" || Array.isArray(analysis)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "缺少 analysis" };
  }
  const d = normalizeDepth(depth);
  // 内存快照：锁定预置题先锁回已核挂载。任何情况下都不得把结果写回 questions.json。
  const cleanAnalysis = finalizeLiveMergeAnalysis(validateAnalysis(analysis), q);
  const searchObj = search && typeof search === "object" && !Array.isArray(search) ? search : {};
  const rec = {
    id: makeId(),
    question: q,
    depth: d,
    createdAt: currentMs(),
    search: {
      items: Array.isArray(searchObj.items) ? searchObj.items : [],
      groups: Array.isArray(searchObj.groups) ? searchObj.groups : [],
      sources: searchObj.sources && typeof searchObj.sources === "object" ? searchObj.sources : {}
    },
    analysis: cleanAnalysis,
    persistToFile: false
  };
  const key = makeKey(q, d);
  if (store.has(key)) store.delete(key);
  evictWhileFull();
  store.set(key, rec);
  const allowFile = mayWriteQuestionsFile(q);
  if (allowFile) {
    return { ok: false, status: 500, code: "PRESET_FILE_READONLY", message: "预置快照文件不得被写入" };
  }
  return { ok: true, rec, persistedToQuestionsFile: false };
}

function remove(question, depth) {
  const key = makeKey(question, depth);
  const existed = store.has(key);
  store.delete(key);
  return existed;
}

function toClientField(rec) {
  if (!rec) return null;
  return {
    id: rec.id,
    created_at: new Date(rec.createdAt).toISOString(),
    analysis: rec.analysis
  };
}

function startSnapshotJanitor() {
  if (janitorTimer) return janitorTimer;
  janitorTimer = setInterval(() => {
    cleanupExpired();
  }, JANITOR_INTERVAL_MS);
  if (typeof janitorTimer.unref === "function") janitorTimer.unref();
  return janitorTimer;
}

function stopSnapshotJanitor() {
  if (janitorTimer) {
    clearInterval(janitorTimer);
    janitorTimer = null;
  }
}

function resetSnapshotsForTests() {
  store.clear();
  nowFn = () => Date.now();
}

function setNowForTests(ms) {
  nowFn = typeof ms === "function" ? ms : () => ms;
}

function sizeForTests() {
  return store.size;
}

function hasKeyForTests(question, depth) {
  return store.has(makeKey(question, depth));
}

module.exports = {
  SNAPSHOT_TTL_MS,
  SNAPSHOT_MAX,
  makeKey,
  get,
  put,
  remove,
  toClientField,
  cleanupExpired,
  startSnapshotJanitor,
  stopSnapshotJanitor,
  resetSnapshotsForTests,
  setNowForTests,
  sizeForTests,
  hasKeyForTests
};
