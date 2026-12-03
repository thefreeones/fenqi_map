"use strict";

/**
 * 题库对账：派生 participants、删除 side 不在归属内的交锋句、按少卡规则标记降级。
 * 默认 dry-run；加 --write 才备份并写回。不改句子文本，不覆盖预置快照的核对结论。
 *
 *   node scripts/reconcile-questions.js
 *   node scripts/reconcile-questions.js --write
 */

const fs = require("fs");
const path = require("path");
const cruxConsistency = require("../src/core/crux-consistency");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "public/data/questions.json");
const WRITE = process.argv.includes("--write");

function shanghaiStamp(date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(date || new Date())) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}`;
}

function stringifyQuestions(data) {
  return JSON.stringify(data, null, 2).replace(/\n/g, "\r\n") + "\r\n";
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function reconcileDataset(data) {
  const out = {};
  const summary = {
    questions: 0,
    cruxes: 0,
    dropped_lines: 0,
    degraded: 0,
    bar_backfill: 0,
    changed_questions: []
  };
  const diffs = [];

  for (const [query, analysis] of Object.entries(data)) {
    summary.questions += 1;
    const next = clone(analysis);
    const positions = Array.isArray(next.positions) ? next.positions : [];
    const cruxes = Array.isArray(next.cruxes) ? next.cruxes : [];
    const rec = cruxConsistency.reconcileCruxes(cruxes, positions);
    summary.cruxes += rec.cruxes.length;
    summary.dropped_lines += rec.droppedCount;
    summary.degraded += rec.degradedCount;
    next.cruxes = rec.cruxes;

    const bar = cruxConsistency.backfillVerdictBarStatus(next);
    next.verdict_bar = bar.verdict_bar;
    summary.bar_backfill += bar.changed;

    const qDiffs = [];
    rec.reports.forEach((r, i) => {
      const before = r.before;
      const after = r.after;
      const meaningful =
        r.dropped_lines.length > 0 ||
        before.relation_kind !== after.relation_kind ||
        JSON.stringify(before.participants || []) !== JSON.stringify(after.participants || []) ||
        JSON.stringify(before.dispute_lines || []) !== JSON.stringify(after.dispute_lines || []) ||
        Boolean(before.local_degradation) !== Boolean(after.local_degradation);
      if (!meaningful) return;
      qDiffs.push({
        index: i,
        question: cruxes[i] && cruxes[i].question,
        before: {
          relation_kind: before.relation_kind,
          participants: before.participants,
          dispute_lines: before.dispute_lines,
          local_degradation: before.local_degradation
        },
        after: {
          relation_kind: after.relation_kind,
          participants: after.participants,
          dispute_lines: after.dispute_lines,
          local_degradation: after.local_degradation,
          unassigned_claim_ids: r.unassigned_claim_ids,
          degrade_kind: r.degrade_kind || ""
        },
        dropped_lines: r.dropped_lines
      });
    });
    if (bar.changed) {
      qDiffs.push({
        index: "verdict_bar",
        question: "verdict_bar 状态回填",
        before: (analysis.verdict_bar || []).map((b) => ({ label: b && b.label, coverage: b && b.coverage, checked: b && b.checked })),
        after: (next.verdict_bar || []).map((b) => ({ label: b && b.label, coverage: b && b.coverage, checked: b && b.checked })),
        dropped_lines: []
      });
    }
    out[query] = next;
    if (qDiffs.length) {
      summary.changed_questions.push(query);
      diffs.push({ query, diffs: qDiffs });
    }
  }
  return { data: out, summary, diffs };
}

function printReport(result) {
  const { summary, diffs } = result;
  console.log("=== 题库对账 %s ===", WRITE ? "WRITE" : "DRY-RUN");
  console.log(
    "题目 %d · 分歧 %d · 删除交锋句 %d · 降级标记 %d · 状态回填 %d · 有改动的题 %d",
    summary.questions,
    summary.cruxes,
    summary.dropped_lines,
    summary.degraded,
    summary.bar_backfill,
    summary.changed_questions.length
  );
  for (const q of diffs) {
    console.log("\n## %s", q.query);
    for (const d of q.diffs) {
      console.log("  -- c%s %s", d.index, d.question || "");
      console.log("     before: kind=%s participants=%j lines=%s deg=%s",
        d.before.relation_kind,
        d.before.participants,
        (d.before.dispute_lines || []).map((l) => `${l.side}:${l.text}`).join(" | ") || "(none)",
        d.before.local_degradation
      );
      console.log("     after:  kind=%s participants=%j lines=%s deg=%s unassigned=%j %s",
        d.after.relation_kind,
        d.after.participants,
        (d.after.dispute_lines || []).map((l) => `${l.side}:${l.text}`).join(" | ") || "(none)",
        d.after.local_degradation,
        d.after.unassigned_claim_ids || [],
        d.after.degrade_kind || ""
      );
      for (const drop of d.dropped_lines || []) {
        console.log("     DROP [%s] %s: %s", drop.reason, drop.side, drop.text);
      }
    }
  }
}

function equalData(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function main() {
  const raw = fs.readFileSync(DATA, "utf8");
  const data = JSON.parse(raw);
  const result = reconcileDataset(data);

  printReport(result);

  const reportDir = path.join(ROOT, "02_规划");
  const reportName = WRITE ? "迁移diff_数据自洽_20261202.json" : "迁移diff_数据自洽_20261202.dryrun.json";
  const reportPath = path.join(reportDir, reportName);
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ mode: WRITE ? "write" : "dry-run", generated_at: new Date().toISOString(), summary: result.summary, diffs: result.diffs }, null, 2) + "\n"
  );
  console.log("\n已写入对照报告 %s", reportPath);

  if (!WRITE) {
    console.log("dry-run 完成，未改写 questions.json。加 --write 才会备份并写回。");
    return;
  }

  const stamp = shanghaiStamp(new Date());
  const backup = path.join(path.dirname(DATA), `questions.json.bak-${stamp}`);
  fs.copyFileSync(DATA, backup);
  console.log("备份 → %s", backup);

  const nextRaw = stringifyQuestions(result.data);
  fs.writeFileSync(DATA, nextRaw);
  console.log("已写回 %s", DATA);

  // 幂等自检：再跑一次应无句子级变化
  const again = reconcileDataset(JSON.parse(fs.readFileSync(DATA, "utf8")));
  if (!equalData(result.data, again.data)) {
    console.error("幂等失败：第二次对账结果与第一次不同");
    process.exit(1);
  }
  console.log("幂等自检通过：再跑一次结果一致。");
}

main();
