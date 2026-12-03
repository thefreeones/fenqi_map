"use strict";

/**
 * 真链路验证：对新问题走 search + extract + merge，只写去敏摘要。
 * 不写回 questions.json，不打印环境变量或密钥。
 *
 * 用法：node scripts/live-prompt-check.js --base http://127.0.0.1:18080 --out summary.json
 */

const fs = require("fs");
const path = require("path");
const http = require("http");
const { URL } = require("url");

const BANNED = /sk-[A-Za-z0-9]|API_KEY|ZHIHU_ACCESS|LLM_API|Bearer\s+[A-Za-z0-9]/i;
const QUESTIONS = ["公务员值得考吗", "中小学该不该禁止手机"];
const PRESET = [
  "996 工作制合理吗",
  "AI 会取代程序员吗",
  "彩礼该不该给",
  "房价还会涨吗",
  "远程办公是好事吗",
  "35 岁程序员危机是真的吗",
  "计算机专业还有必要读研吗",
  "AI 写代码是不是在毁掉程序员",
  "父母要求上交工资合理吗",
  "年轻人该不该躺平"
];
const DEPTH = "normal";
const RUNS_EACH = 3;
const EXTRACT_TIMEOUT_MS = 90000;
const MERGE_TIMEOUT_MS = 180000;
const SEARCH_TIMEOUT_MS = 90000;

function parseArgs() {
  const out = { base: "http://127.0.0.1:18080", out: "" };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === "--base") out.base = process.argv[++i];
    else if (a === "--out") out.out = process.argv[++i];
  }
  return out;
}

function assertSafeText(s, label) {
  const text = typeof s === "string" ? s : JSON.stringify(s);
  if (BANNED.test(text)) {
    throw new Error("refusing to record " + label + ": looks like a secret");
  }
}

function requestJson(method, urlStr, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), "utf8");
    const req = http.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers: payload
        ? { "Content-Type": "application/json; charset=utf-8", "Content-Length": payload.length }
        : {}
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let data = null;
        try { data = raw ? JSON.parse(raw) : null; } catch {
          const err = new Error("HTTP " + res.statusCode + " non-json");
          err.status = res.statusCode;
          return reject(err);
        }
        resolve({ status: res.statusCode, data });
      });
    });
    req.setTimeout(timeoutMs || 60000, () => {
      req.destroy();
      const err = new Error("timeout");
      err.timeout = true;
      reject(err);
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function summarizeAnalysis(analysis, meta) {
  const positions = Array.isArray(analysis.positions) ? analysis.positions : [];
  const cruxes = Array.isArray(analysis.cruxes) ? analysis.cruxes : [];
  const cruxSummaries = cruxes.map((c, i) => {
    const lines = Array.isArray(c.dispute_lines) ? c.dispute_lines : [];
    const parts = Array.isArray(c.participants) ? c.participants : [];
    const oneSidedTwo = c.relation_kind === "one_sided" && lines.length > 1;
    return {
      index: i,
      question: typeof c.question === "string" ? c.question.slice(0, 80) : "",
      relation_kind: c.relation_kind || "",
      participants: parts.slice(),
      dispute_lines: lines.length,
      one_sided_but_two_lines: oneSidedTwo,
      local_degradation: Boolean(c.local_degradation)
    };
  });
  return {
    used_live_merge: true,
    used_snapshot: false,
    positions: positions.length,
    stance_labels: positions.map((p) => String((p && p.id) || "") + ":" + String((p && p.label) || "").slice(0, 24)),
    cruxes: cruxes.length,
    crux_detail: cruxSummaries,
    one_sided_two_line_count: cruxSummaries.filter((x) => x.one_sided_but_two_lines).length,
    degraded_count: cruxSummaries.filter((x) => x.local_degradation).length,
    sample_n: analysis.sample_meta && analysis.sample_meta.n,
    from_preset: Boolean(meta && meta.from_preset)
  };
}

async function runOnce(base, query) {
  const started = Date.now();
  const rec = { question: query, depth: DEPTH, ok: false, elapsed_ms: 0 };
  try {
    if (PRESET.includes(query)) {
      throw new Error("refusing preset question: would hit snapshot");
    }
    const searchUrl = base + "/api/search?q=" + encodeURIComponent(query) + "&depth=" + encodeURIComponent(DEPTH) + "&refresh=1";
    const searched = await requestJson("GET", searchUrl, null, SEARCH_TIMEOUT_MS);
    if (searched.status !== 200 || !searched.data || searched.data.ok !== true) {
      const err = (searched.data && searched.data.error) || {};
      throw new Error("search failed: " + searched.status + " " + (err.code || "") + " " + (err.message || ""));
    }
    if (searched.data.demo_preset) {
      rec.used_live_merge = false;
      rec.used_snapshot = Boolean(searched.data.snapshot);
      rec.error = "demo_preset hit";
      rec.elapsed_ms = Date.now() - started;
      return rec;
    }
    if (searched.data.snapshot && searched.data.snapshot.id && !searched.data.session_token) {
      rec.used_live_merge = false;
      rec.used_snapshot = true;
      rec.error = "server snapshot short-circuit (no session_token)";
      rec.elapsed_ms = Date.now() - started;
      return rec;
    }
    const items = Array.isArray(searched.data.items) ? searched.data.items : [];
    const token = typeof searched.data.session_token === "string" ? searched.data.session_token : "";
    if (!token) throw new Error("search returned no session_token");
    if (items.length === 0) throw new Error("search returned no items");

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

    const parts = [];
    let seq = 1;
    for (const sliceItems of chunk(items, 7)) {
      const extracted = await requestJson("POST", base + "/api/extract", {
        token,
        items: sliceItems,
        question: query
      }, EXTRACT_TIMEOUT_MS);
      if (extracted.status !== 200 || !extracted.data || extracted.data.ok !== true) {
        const err = (extracted.data && extracted.data.error) || {};
        throw new Error("extract failed: " + extracted.status + " " + (err.code || "") + " " + (err.message || ""));
      }
      const claims = (extracted.data.claims || []).map((c) => ({ ...c, id: "c" + seq++ }));
      parts.push({ claims });
    }

    const merged = await requestJson("POST", base + "/api/merge", {
      token,
      parts,
      question: query,
      sources
    }, MERGE_TIMEOUT_MS);
    if (merged.status !== 200 || !merged.data || !merged.data.analysis) {
      const err = (merged.data && merged.data.error) || {};
      throw new Error("merge failed: " + merged.status + " " + (err.code || "") + " " + (err.message || ""));
    }
    const summary = summarizeAnalysis(merged.data.analysis, {});
    Object.assign(rec, summary);
    rec.ok = true;
    rec.search_items = items.length;
    rec.elapsed_ms = Date.now() - started;
    return rec;
  } catch (err) {
    rec.ok = false;
    rec.error = String(err && err.message ? err.message : err).slice(0, 200);
    rec.elapsed_ms = Date.now() - started;
    return rec;
  }
}

async function main() {
  const args = parseArgs();
  for (const q of QUESTIONS) {
    if (PRESET.includes(q)) throw new Error("test question overlaps preset: " + q);
  }
  const runs = [];
  for (const q of QUESTIONS) {
    for (let i = 1; i <= RUNS_EACH; i++) {
      process.stderr.write("[livecheck] " + q + " run " + i + "/" + RUNS_EACH + "\n");
      const rec = await runOnce(args.base, q);
      rec.run = i;
      assertSafeText(JSON.stringify(rec), "run record");
      runs.push(rec);
      process.stderr.write("[livecheck] done ok=" + rec.ok + " ms=" + rec.elapsed_ms + (rec.error ? " err=" + rec.error : "") + "\n");
      if (i < RUNS_EACH || q !== QUESTIONS[QUESTIONS.length - 1]) await sleep(1500);
    }
  }
  const byQ = {};
  for (const r of runs) {
    (byQ[r.question] = byQ[r.question] || []).push(r);
  }
  const stability = Object.keys(byQ).map((q) => {
    const group = byQ[q];
    const labels = group.map((r) => (r.stance_labels || []).join("|"));
    const counts = group.map((r) => String(r.positions) + "/" + String(r.cruxes));
    const uniqLabels = Array.from(new Set(labels));
    const uniqCounts = Array.from(new Set(counts));
    return {
      question: q,
      ok_runs: group.filter((r) => r.ok).length,
      live_merge_runs: group.filter((r) => r.used_live_merge).length,
      stance_count_variants: uniqCounts,
      stance_label_variants: uniqLabels.length,
      one_sided_two_line_total: group.reduce((s, r) => s + (r.one_sided_two_line_count || 0), 0)
    };
  });
  const report = {
    generated_at: new Date().toISOString(),
    base: args.base,
    depth: DEPTH,
    questions: QUESTIONS,
    runs,
    stability,
    note: "sanitized only: no tokens, no raw model output, no env"
  };
  assertSafeText(JSON.stringify(report), "report");
  const outPath = args.out || path.join(process.cwd(), "livecheck_summary.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
  process.stderr.write("[livecheck] wrote " + outPath + "\n");
}

main().catch((err) => {
  process.stderr.write(String(err && err.message ? err.message : err).slice(0, 200) + "\n");
  process.exit(1);
});
