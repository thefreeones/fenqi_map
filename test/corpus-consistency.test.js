"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const { validateAnalysis } = require(path.join(root, "src/core/validate"));
const cruxConsistency = require(path.join(root, "src/core/crux-consistency"));

const questions = JSON.parse(
  fs.readFileSync(path.join(root, "public/data/questions.json"), "utf8")
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("PASS", name);
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

test("full corpus: one_sided 交锋不超过 1 侧，side ⊆ 归属，未归属必有降级，地图与档案参与方一致，verdict_bar 有状态", () => {
  let oneSidedMulti = 0;
  let sideNotIn = 0;
  let unassignedBare = 0;
  let mapMismatch = 0;
  let barNoStatus = 0;
  let twoSidedUnresolved = 0;
  let twoSidedOneSided = 0;
  const names = Object.keys(questions);
  assert.ok(names.length >= 10, "题库应有全部预置题");
  for (const [query, S] of Object.entries(questions)) {
    const r = cruxConsistency.inspectQuestion(S);
    for (const issue of r.issues) {
      if (issue.kind === "one_sided_multi_side") oneSidedMulti += 1;
      else if (issue.kind === "side_not_in_participants") sideNotIn += 1;
      else if (issue.kind === "unassigned_without_degradation") unassignedBare += 1;
      else if (issue.kind === "map_dossier_mismatch") mapMismatch += 1;
      else if (issue.kind === "verdict_bar_no_status") barNoStatus += 1;
      else if (issue.kind === "two_sided_unresolved") twoSidedUnresolved += 1;
      else if (issue.kind === "two_sided_one_sided") twoSidedOneSided += 1;
    }
    // 再用同一函数直接比对
    const positions = S.positions || [];
    for (const cx of S.cruxes || []) {
      const parts = cruxConsistency.participantsOf(cx, positions);
      const links = cruxConsistency.cruxPositionLinks(cx, positions).map((l) => l.pos && l.pos.id);
      assert.deepStrictEqual(links, parts, `${query} / ${cx.question} 地图与档案参与方不一致`);
    }
  }
  assert.strictEqual(oneSidedMulti, 0, "one_sided 且交锋 ≥2 侧应为 0");
  assert.strictEqual(sideNotIn, 0, "side 不在归属内应为 0");
  assert.strictEqual(unassignedBare, 0, "未归属 claim_ids 必须带降级标记");
  assert.strictEqual(mapMismatch, 0, "地图与档案参与方必须 0 差异");
  assert.strictEqual(barNoStatus, 0, "verdict_bar 条目必须有明确状态");
  assert.strictEqual(twoSidedUnresolved, 0, "双方已对上不得再标 unresolved");
  assert.strictEqual(twoSidedOneSided, 0, "双方已对上不得再标 one_sided");
});

test("996 c0 仍挂 P018 部分核实，scope_note 含连续原话，不写 P010", () => {
  const S = questions["996 工作制合理吗"];
  assert.ok(S, "缺少 996 预置题");
  const c0 = (S.cruxes || []).find((c) => c.question === "996是否因支付加班费或劳动者自愿而合法？");
  assert.ok(c0, "缺少 996 c0");
  assert.strictEqual(c0.verdict_ref, "P018");
  assert.notStrictEqual(c0.verdict_ref, "P010");
  assert.strictEqual(c0.verdict && c0.verdict.label, "部分核实");
  assert.ok(
    String(c0.verdict.scope_note || "").includes("核了自愿放弃这一半，没核支付加班费能否使 996 合法"),
    c0.verdict && c0.verdict.scope_note
  );
  assert.ok((c0.participants || []).includes("A") && (c0.participants || []).includes("B"));
});

test("彩礼 c1 仍挂 P011 属实", () => {
  const S = questions["彩礼该不该给"];
  assert.ok(S, "缺少彩礼预置题");
  const c1 = (S.cruxes || []).find((c) => c.question === "彩礼是自愿赠与还是借婚姻索取财物？");
  assert.ok(c1, "缺少彩礼 c1");
  assert.strictEqual(c1.verdict_ref, "P011");
  assert.strictEqual(c1.verdict && c1.verdict.label, "属实");
  assert.ok(Array.isArray(c1.dispute_lines));
  assert.ok(c1.dispute_lines.length <= 1, "one_sided / 假对撞清理后至多 1 条交锋");
});

test("996 c0/c1 仍是双方对撞，c2/c3 仍 one_sided；父母 c3 仍 unresolved 且交锋为空", () => {
  const S = questions["996 工作制合理吗"];
  const c0 = (S.cruxes || []).find((c) => c.question === "996是否因支付加班费或劳动者自愿而合法？");
  const c1 = (S.cruxes || []).find((c) => c.question === "996对劳动者整体是收入提升还是全输局面？");
  const c2 = (S.cruxes || []).find((c) => (c.question || "").includes("不定时工作制批文"));
  const c3 = (S.cruxes || []).find((c) => (c.question || "").includes("自愿选择还是缺乏退出"));
  assert.ok(c0 && c1 && c2 && c3);
  assert.notStrictEqual(c0.relation_kind, "unresolved");
  assert.notStrictEqual(c0.relation_kind, "one_sided");
  assert.ok((c0.participants || []).includes("A") && (c0.participants || []).includes("B"));
  assert.notStrictEqual(c1.relation_kind, "unresolved");
  assert.notStrictEqual(c1.relation_kind, "one_sided");
  assert.strictEqual(c2.relation_kind, "one_sided");
  assert.strictEqual(c3.relation_kind, "one_sided");

  const P = questions["父母要求上交工资合理吗"];
  const pc3 = (P.cruxes || []).find((c) => (c.question || "").includes("成年子女工资是否负有法定上交父母的义务"));
  assert.ok(pc3, "缺少父母 c3");
  assert.strictEqual(pc3.relation_kind, "unresolved");
  assert.strictEqual(pc3.local_degradation, true);
  assert.deepStrictEqual(pc3.participants || [], []);
  assert.strictEqual((pc3.dispute_lines || []).length, 0);
});


test("synthetic: 双方已对上 + 未归属 noise 保留对撞类型并打降级标记", () => {
  const positions = [
    { id: "A", label: "甲", steelman: "aa", claims: [{ id: "c1", text: "甲方主张", layer: "L1", item_id: "1", layer_conf: 0.9, layer_reason: "r", tier: "assertion", quote: "", cross_layer: false, l3_kind: null }] },
    { id: "B", label: "乙", steelman: "bb", claims: [{ id: "c2", text: "乙方主张", layer: "L1", item_id: "2", layer_conf: 0.9, layer_reason: "r", tier: "assertion", quote: "", cross_layer: false, l3_kind: null }] }
  ];
  const crux = {
    question: "这件事是不是已经发生？",
    layer: "L1",
    adjudicability: "low",
    relation_kind: "unresolved",
    claim_ids: ["c1", "c2", "cMissing"],
    dispute_lines: [
      { side: "A", text: "甲方这么说" },
      { side: "B", text: "乙方那么说" }
    ],
    verdict: { label: "待查证", evidence: "", as_of: "" }
  };
  const rec = cruxConsistency.reconcileCrux(crux, positions);
  assert.notStrictEqual(rec.crux.relation_kind, "unresolved");
  assert.notStrictEqual(rec.crux.relation_kind, "one_sided");
  assert.strictEqual(rec.crux.relation_kind, "same_layer_opposition");
  assert.strictEqual(rec.crux.local_degradation, true);
  assert.deepStrictEqual(rec.crux.participants, ["A", "B"]);
  assert.deepStrictEqual(rec.crux.unassigned_claim_ids, ["cMissing"]);
  assert.strictEqual(rec.crux.dispute_lines.length, 2);
  assert.strictEqual(rec.crux.dispute_lines[0].text, "甲方这么说");
  assert.strictEqual(rec.crux.dispute_lines[1].text, "乙方那么说");
  assert.ok(rec.report.degraded);
});

test("synthetic: 参与方一个都派不出才降为 unresolved", () => {
  const positions = [
    { id: "A", label: "甲", steelman: "aa", claims: [{ id: "c1", text: "甲方主张", layer: "L1", item_id: "1", layer_conf: 0.9, layer_reason: "r", tier: "assertion", quote: "", cross_layer: false, l3_kind: null }] }
  ];
  const crux = {
    question: "这条主张都没归簇？",
    layer: "L3",
    relation_kind: "one_sided",
    claim_ids: ["c25", "c6", "c26"],
    dispute_lines: [],
    verdict: { label: "待查证", evidence: "", as_of: "" }
  };
  const rec = cruxConsistency.reconcileCrux(crux, positions);
  assert.strictEqual(rec.crux.relation_kind, "unresolved");
  assert.strictEqual(rec.crux.local_degradation, true);
  assert.deepStrictEqual(rec.crux.participants, []);
  assert.deepStrictEqual(rec.crux.unassigned_claim_ids, ["c25", "c6", "c26"]);
  assert.strictEqual(rec.crux.dispute_lines.length, 0);
});

test("synthetic: 假对撞删除第二方，保留 one_sided，页面上仍应看得到这一卡", () => {
  const positions = [
    { id: "A", label: "甲", steelman: "aa", claims: [{ id: "c1", text: "只有甲方", layer: "L3", item_id: "1", layer_conf: 0.9, layer_reason: "r", tier: "assertion", quote: "", cross_layer: false, l3_kind: "statute" }] },
    { id: "B", label: "乙", steelman: "bb", claims: [{ id: "c2", text: "无关", layer: "L5", item_id: "2", layer_conf: 0.9, layer_reason: "r", tier: "assertion", quote: "", cross_layer: false, l3_kind: null }] }
  ];
  const crux = {
    question: "只有一方提出的点？",
    layer: "L3",
    relation_kind: "one_sided",
    claim_ids: ["c1"],
    dispute_lines: [
      { side: "A", text: "甲方有依据" },
      { side: "B", text: "硬凑的第二方" }
    ],
    verdict: { label: "待查证", evidence: "", as_of: "" }
  };
  const rec = cruxConsistency.reconcileCrux(crux, positions);
  assert.strictEqual(rec.crux.relation_kind, "one_sided");
  assert.strictEqual(rec.crux.dispute_lines.length, 1);
  assert.strictEqual(rec.crux.dispute_lines[0].side, "A");
  assert.strictEqual(rec.crux.dispute_lines[0].text, "甲方有依据");
  assert.deepStrictEqual(rec.crux.participants, ["A"]);
  assert.strictEqual(rec.report.dropped_lines.length, 1);
  assert.strictEqual(rec.report.dropped_lines[0].text, "硬凑的第二方");
});

test("injected inconsistency is detected (detector must go red)", () => {
  const good = questions["996 工作制合理吗"];
  assert.ok(good);
  const bad = clone(good);
  const target = (bad.cruxes || []).find((c) => c.relation_kind === "one_sided") || bad.cruxes[0];
  assert.ok(target);
  target.relation_kind = "one_sided";
  target.participants = ["A"];
  target.dispute_lines = [
    { side: "A", text: "甲方" },
    { side: "B", text: "不该出现的第二方" }
  ];
  const r = cruxConsistency.inspectQuestion(bad);
  const hit = r.issues.filter((i) => i.kind === "one_sided_multi_side" || i.kind === "side_not_in_participants");
  assert.ok(hit.length >= 1, "注入 one_sided 双交锋后检测器必须报错");
});

test("validateAnalysis 对 live 数据走同一道校验门", () => {
  const claims = [
    {
      id: "c1",
      item_id: "1001",
      text: "劳动法对每月加班时长有明确上限",
      layer: "L3",
      layer_conf: 0.9,
      layer_reason: "问的是按条文怎么规定，属规则层",
      tier: "primary",
      quote: "每月不得超过三十六小时",
      cross_layer: false,
      l3_kind: "statute"
    },
    {
      id: "c2",
      item_id: "1002",
      text: "不该接受这种工作强度",
      layer: "L5",
      layer_conf: 0.8,
      layer_reason: "价值判断",
      tier: "assertion",
      quote: "不该接受",
      cross_layer: false,
      l3_kind: null
    }
  ];
  const sourcesMap = new Map([
    ["1001", { author: "a", url: "https://x", voteup: 1, title: "t1" }],
    ["1002", { author: "b", url: "https://y", voteup: 1, title: "t2" }]
  ]);
  const analysis = validateAnalysis(
    {
      topic: { query: "校验门用例", type: "social", senses: [] },
      positions: [
        { id: "A", label: "A", steelman: "aa", claims: [claims[0]] },
        { id: "B", label: "B", steelman: "bb", claims: [claims[1]] }
      ],
      cruxes: [
        {
          question: "现行法律对每日、每月加班时长是怎么规定的？",
          layer: "L3",
          adjudicability: "high",
          claim_ids: ["c1"],
          layer_source_claim_id: "c1",
          dispute_lines: [
            { side: "A", text: "法定加班上限写得很清楚" },
            { side: "B", text: "付加班费后是否仍受上限约束有争议" }
          ],
          verdict: { label: "待查证", evidence: "核条文", as_of: "" }
        }
      ],
      consensus: [],
      sources: []
    },
    { claims, sourcesMap }
  );
  const law = analysis.cruxes.find((c) => c.question.includes("加班时长"));
  assert.ok(law);
  assert.strictEqual(law.relation_kind, "one_sided");
  assert.strictEqual(law.dispute_lines.length, 1);
  assert.strictEqual(law.dispute_lines[0].side, "A");
  assert.deepStrictEqual(law.participants, ["A"]);
  const inspect = cruxConsistency.inspectQuestion(analysis);
  assert.strictEqual(inspect.issues.length, 0, JSON.stringify(inspect.issues));
});

console.log("\nAll", passed, "tests passed");
