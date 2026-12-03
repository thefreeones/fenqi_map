#!/usr/bin/env node
"use strict";

/**
 * 按新规则重跑 public/data/questions.json 里的预置题。
 *
 * 依赖环境变量（真链路，禁止在 MOCK=1 或缺少密钥时覆盖题库）：
 *   ZHIHU_ACCESS_SECRET
 *   LLM_API_KEY
 *   LLM_BASE_URL     （可选，默认 https://api.deepseek.com/v1）
 *   LLM_MODEL        （可选，默认 deepseek-chat）
 *   DEPTH            （可选，默认 normal；也可 --depth=）
 *
 * 用法：
 *   node scripts/rerun-questions.js              # 只检查环境并列出题目，不请求、不写盘
 *   node scripts/rerun-questions.js --run        # 真跑，把结果打印到 stdout，不写盘
 *   node scripts/rerun-questions.js --run --write
 *   node scripts/rerun-questions.js --run --only=996 --write
 *
 * 没有密钥时请不要加 --run。本脚本在缺密钥或 MOCK=1 时会拒绝 --run / --write。
 */

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const QUESTIONS_PATH = path.join(root, "public/data/questions.json");

function parseArgs(argv) {
  const out = { run: false, write: false, only: "", depth: "" };
  for (const a of argv.slice(2)) {
    if (a === "--run") out.run = true;
    else if (a === "--write") out.write = true;
    else if (a.startsWith("--only=")) out.only = a.slice("--only=".length).trim();
    else if (a.startsWith("--depth=")) out.depth = a.slice("--depth=".length).trim();
  }
  return out;
}

function hasKeys() {
  return Boolean(
    String(process.env.ZHIHU_ACCESS_SECRET || "").trim() &&
      String(process.env.LLM_API_KEY || "").trim()
  );
}

function loadQuestions() {
  const raw = JSON.parse(fs.readFileSync(QUESTIONS_PATH, "utf8"));
  if (Array.isArray(raw)) {
    const map = {};
    for (const item of raw) {
      const q = item && item.topic && item.topic.query;
      if (q) map[q] = item;
    }
    return map;
  }
  if (raw && typeof raw === "object") return raw;
  throw new Error("questions.json 结构无法识别");
}

function matchOnly(query, only) {
  if (!only) return true;
  return String(query).includes(only);
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function analyzeOne(query, depth, mods) {
  const { search } = mods.searchMod;
  const { extract } = mods.extractMod;
  const { merge } = mods.mergeMod;

  const searched = await search({ q: query, depth });
  if (!searched || searched.status !== 200 || !searched.body || searched.body.ok !== true) {
    const err = (searched && searched.body && searched.body.error) || {};
    throw new Error(`search failed: ${err.code || searched.status} ${err.message || ""}`.trim());
  }
  const items = Array.isArray(searched.body.items) ? searched.body.items : [];
  const groups = Array.isArray(searched.body.groups) ? searched.body.groups : [];
  if (items.length === 0) throw new Error("search returned no items");

  const slices = chunk(items, 7);
  const parts = [];
  const sources = {};
  for (const it of items) {
    if (it && it.id) {
      sources[it.id] = {
        title: it.title || "",
        author: it.author || "",
        url: it.url || "",
        voteup: typeof it.voteup === "number" ? it.voteup : 0
      };
    }
  }

  let seq = 1;
  for (const sliceItems of slices) {
    const extracted = await extract({ items: sliceItems, question: query });
    if (!extracted || extracted.status !== 200 || !extracted.body || extracted.body.ok !== true) {
      const err = (extracted && extracted.body && extracted.body.error) || {};
      throw new Error(`extract failed: ${err.code || extracted.status} ${err.message || ""}`.trim());
    }
    const claims = (extracted.body.claims || []).map((c) => ({ ...c, id: "c" + seq++ }));
    parts.push({ claims });
  }

  const merged = await merge({ parts, question: query, sources });
  if (!merged || merged.status !== 200 || !merged.body || !merged.body.analysis) {
    const err = (merged && merged.body && merged.body.error) || {};
    throw new Error(`merge failed: ${err.code || merged.status} ${err.message || ""}`.trim());
  }
  const analysis = merged.body.analysis;
  if (analysis.sample_meta && groups.length) {
    const success = groups.filter((g) => g && typeof g.got === "number" && g.got > 0).length;
    if (success > 0) analysis.sample_meta.pages = success;
    analysis.sample_meta.query_groups = groups.map((g, i) => ({
      query: g.query || "",
      got: typeof g.got === "number" ? g.got : null,
      failed: g.failed === true,
      skipped: g.skipped === true,
      error_code: g.error_code || null,
      source: i === 0 ? "user" : i === 1 ? "counterpart" : "expand"
    }));
  }
  return analysis;
}

async function main() {
  const args = parseArgs(process.argv);
  const depth = args.depth || process.env.DEPTH || "normal";
  const questions = loadQuestions();
  const keys = Object.keys(questions).filter((q) => matchOnly(q, args.only));

  console.log(`[rerun] 题库 ${path.relative(root, QUESTIONS_PATH)}，共 ${Object.keys(questions).length} 题，筛选后 ${keys.length} 题，depth=${depth}`);
  for (const q of keys) {
    const item = questions[q];
    const nPos = Array.isArray(item && item.positions) ? item.positions.length : 0;
    const status = item && item.topic_status;
    console.log(`  - ${q}  现有 positions=${nPos} topic_status=${status || "(无)"}`);
  }

  if (!args.run && !args.write) {
    console.log("[rerun] 默认只列出题目。真跑请加 --run；写回题库再加 --write。");
    console.log("[rerun] 需要环境变量 ZHIHU_ACCESS_SECRET 与 LLM_API_KEY，且不要设 MOCK=1。");
    return;
  }

  if (process.env.MOCK === "1") {
    console.error("[rerun] 拒绝在 MOCK=1 下重跑或覆盖题库（会写入夹具，不是新规则下的真结果）。");
    process.exit(2);
  }
  if (!hasKeys()) {
    console.error("[rerun] 缺少 ZHIHU_ACCESS_SECRET 或 LLM_API_KEY，拒绝 --run / --write。");
    process.exit(2);
  }

  const mods = {
    searchMod: require(path.join(root, "src/core/search")),
    extractMod: require(path.join(root, "src/core/extract")),
    mergeMod: require(path.join(root, "src/core/merge"))
  };

  const next = { ...questions };
  const summary = [];
  for (const q of keys) {
    console.log(`[rerun] 开始：${q}`);
    try {
      const analysis = await analyzeOne(q, depth, mods);
      next[q] = analysis;
      const row = {
        query: q,
        ok: true,
        topic_status: analysis.topic_status,
        positions: Array.isArray(analysis.positions) ? analysis.positions.length : 0,
        cruxes: Array.isArray(analysis.cruxes) ? analysis.cruxes.length : 0,
        n: analysis.sample_meta && analysis.sample_meta.n
      };
      summary.push(row);
      console.log("[rerun] 完成：", JSON.stringify(row));
    } catch (err) {
      summary.push({ query: q, ok: false, error: String((err && err.message) || err) });
      console.error(`[rerun] 失败：${q}  ${(err && err.message) || err}`);
    }
  }

  console.log("[rerun] 汇总：");
  console.log(JSON.stringify(summary, null, 2));

  if (args.write) {
    if (summary.some((r) => !r.ok)) {
      console.error("[rerun] 有题目失败，拒绝写回，以免用残缺结果覆盖题库。");
      process.exit(3);
    }
    const backup = QUESTIONS_PATH + ".bak-" + new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(QUESTIONS_PATH, backup);
    fs.writeFileSync(QUESTIONS_PATH, JSON.stringify(next, null, 2) + "\n", "utf8");
    console.log("[rerun] 已写回", QUESTIONS_PATH, "备份", backup);
  } else {
    console.log("[rerun] 未加 --write，题库未被修改。");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
