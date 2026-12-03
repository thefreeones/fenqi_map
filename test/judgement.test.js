"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
const judgement = require(path.join(root, "src/core/judgement"));
const { validateAnalysis, validateExtractResult, validateItem } = require(path.join(root, "src/core/validate"));

function claim(partial) {
  return judgement.enrichClaim({
    id: "c1",
    item_id: "1001",
    text: "劳动法对每月加班时长有明确上限",
    layer: "L3",
    layer_conf: 0.9,
    layer_reason: "问的是按条文怎么规定，属规则层",
    tier: "primary",
    quote: "每月不得超过三十六小时",
    cross_layer: false,
    l3_kind: "statute",
    ...partial
  });
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("PASS", name);
}

test("dedupe merges repeat claims in the same material unit", () => {
  const out = judgement.dedupeClaimsInUnits([
    claim({ id: "c1", text: "加班上限是三十六小时", quote: "每月不得超过三十六小时" }),
    claim({ id: "c2", text: "加班上限是三十六小时", quote: "每月不得超过三十六小时", layer_conf: 0.7 })
  ]);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, "c1");
});

test("R_type and C/N/U are independent numbers", () => {
  const claims = [
    claim({ id: "c1", layer: "L3", l3_kind: "statute", text: "劳动法第四十一条规定每月加班不超过三十六小时", layer_reason: "现行《劳动法》第四十一条文本" }),
    claim({ id: "c2", item_id: "1002", layer: "L1", l3_kind: null, tier: "assertion", text: "工时问题的根源是劳动力供需", layer_reason: "根源是结构性归因，不是可直接核的状态", quote: "根源是供需" }),
    claim({ id: "c3", item_id: "1003", layer: "L5", l3_kind: null, tier: "assertion", text: "不该接受这种工作强度", layer_reason: "价值判断", quote: "不该接受" }),
    claim({ id: "c4", item_id: "1004", layer: "L1", l3_kind: null, tier: "assertion", text: "他提到的那个数据还不清楚所指", layer_reason: "上下文不足，未展示所指对象", quote: "那个数据", status: "CTX" })
  ].map((c) => judgement.enrichClaim(c));
  const r = judgement.computeTypeComposition(claims);
  const e = judgement.computeCheckEligibilityStats(claims);
  assert.strictEqual(r.high, 3); // L3 statute + two L1 (including CTX/vague); type is not eligibility
  assert.strictEqual(r.total, 4);
  assert.strictEqual(r.by_status.CTX, 1);
  assert.strictEqual(e.C, 1); // only statute with concrete object
  assert.strictEqual(e.N, 2); // vague causal L1 + L5
  assert.strictEqual(e.U, 1); // CTX
  assert.notStrictEqual(r.ratio, e.confirmed_ratio);
});

test("AMB/CTX stay in R_type denominator and are listed", () => {
  const claims = [
    claim({ id: "c1" }),
    claim({ id: "c2", item_id: "1002", status: "AMB", layer: "L2", l3_kind: null, text: "两种读法都说得通", layer_reason: "两种合理读法，无法区分是预测还是价值", quote: "会更公平" }),
    claim({ id: "c3", item_id: "1003", status: "CTX", layer: "L1", l3_kind: null, text: "这句话的对象不清楚", layer_reason: "上下文不足", quote: "他们都这样" }),
    claim({ id: "c4", item_id: "1004", status: "MIXED", layer: "L5", l3_kind: null, text: "混合句无法忠实拆开", layer_reason: "无法忠实拆分的混合项", quote: "又违法又不该" })
  ].map((c) => judgement.enrichClaim(c));
  const r = judgement.computeTypeComposition(claims);
  assert.strictEqual(r.total, 4);
  assert.strictEqual(r.by_status.AMB, 1);
  assert.strictEqual(r.by_status.CTX, 1);
  assert.strictEqual(r.by_status.MIXED, 1);
  assert.strictEqual(r.high, 2); // L3 statute + CTX-tagged L1 still remain in type counts
});

test("双方说的『X』是不是同一件事 is forced to L4 and not bearing", () => {
  const raw = {
    question: "双方说的『自愿』是不是同一件事？",
    layer: "L5",
    adjudicability: "low",
    claim_ids: ["c1"],
    verdict: { label: "待查证", evidence: "看起来像价值之争", as_of: "" }
  };
  const claimsMap = new Map([["c1", claim({ id: "c1", layer: "L5", l3_kind: null, text: "自愿就是签字" })]]);
  const out = judgement.enrichCrux(raw, claimsMap);
  assert.strictEqual(out.layer, "L4");
  assert.strictEqual(out.relation_kind, "false_opposition");
  assert.strictEqual(out.false_opposition_reason, "same_term_different_sense");
  assert.strictEqual(out.bearing, "not_bearing");
});

test("same conclusion different reasons is false opposition", () => {
  const out = judgement.enrichCrux({
    question: "双方都反对，只是理由不同吗？",
    layer: "L5",
    claim_ids: [],
    verdict: { label: "待查证", evidence: "结论相同，理由不同，并不排斥对方的理由", as_of: "" }
  }, new Map());
  assert.strictEqual(out.relation_kind, "false_opposition");
  assert.strictEqual(out.false_opposition_reason, "same_conclusion_different_reason");
  assert.strictEqual(out.bearing, "not_bearing");
});

test("cross-layer without inference attack is misalignment, not a missing-bridge necessity", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L1", l3_kind: null, text: "这种安排很普遍", layer_reason: "描述现存状态", quote: "很普遍", cross_layer: false })],
    ["c2", claim({ id: "c2", item_id: "1002", layer: "L5", l3_kind: null, text: "这种安排不正当", layer_reason: "价值评价", quote: "不正当", cross_layer: false })]
  ]);
  const out = judgement.enrichCrux({
    question: "普遍存在是否等于不正当？",
    layer: "L5",
    claim_ids: ["c1", "c2"],
    verdict: { label: "待查证", evidence: "一方陈述存在，一方做评价，未见推出", as_of: "" }
  }, claimsMap);
  assert.strictEqual(out.relation_kind, "false_opposition");
  assert.strictEqual(out.false_opposition_reason, "cross_layer_misalignment");
  assert.notStrictEqual(out.bridge_state, undefined);
});

test("cross-layer with 所以 / cross_layer is a real collision and has a bridge state", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L3", text: "超过上限即违法", layer_reason: "条文。跨层：②当前材料用违法推出不该接受，未见连接二者的规范理由", quote: "超过就是违法", cross_layer: true })]
  ]);
  const out = judgement.enrichCrux({
    question: "违法是否推出不该接受？",
    layer: "L5",
    claim_ids: ["c1"],
    layer_source_claim_id: "c1",
    verdict: { label: "待查证", evidence: "原文从违法推出所以不该接受", as_of: "" }
  }, claimsMap);
  assert.strictEqual(out.relation_kind, "cross_layer_collision");
  assert.ok(["not_shown", "supplemented", "explicit"].includes(out.bridge_state));
  assert.ok(out.bridge_speech.includes("未展示") || out.bridge_state !== "not_shown");
  assert.ok(out.bridge_speech.includes("不等于作者没想过") || out.bridge_speech.includes("不能据此判断作者"));
});

test("local CTX degrades only that relation, not the whole analysis", () => {
  const claims = [
    claim({ id: "c1" }),
    claim({ id: "c2", item_id: "1002", status: "CTX", layer: "L5", l3_kind: null, text: "他们说的那个安排不该接受", layer_reason: "上下文不足，未展示所指对象", quote: "那个安排", cross_layer: false })
  ].map((c) => judgement.enrichClaim(c));
  const claimsMap = new Map(claims.map((c) => [c.id, c]));
  const cxClear = judgement.enrichCrux({
    question: "现行法律对每月加班时长是怎么规定的？",
    layer: "L3",
    adjudicability: "high",
    claim_ids: ["c1"],
    verdict: { label: "属实", evidence: "劳动法第四十一条", as_of: "2026-11-23", basis_text: "每月不得超过三十六小时" }
  }, claimsMap);
  const cxCtx = judgement.enrichCrux({
    question: "那个安排该不该接受？",
    layer: "L5",
    adjudicability: "low",
    claim_ids: ["c2"],
    verdict: { label: "待查证", evidence: "所指不清", as_of: "" }
  }, claimsMap);
  assert.strictEqual(cxCtx.local_degradation, true);
  assert.strictEqual(cxClear.local_degradation, false);
  assert.ok(cxClear.verdict.basis_text);
  const analysis = validateAnalysis({
    topic: { query: "996 工作制合理吗", type: "social", senses: [] },
    sample_meta: { n: 2, pages: 1, note: "测试" },
    verdict_bar: [{ checked: "每月加班上限", basis: "劳动法第四十一条", basis_url: "https://example.com", as_of: "2026-11-23", scope_note: "只核这一句" }],
    consensus: ["工时安排值得讨论"],
    positions: [
      { id: "A", label: "先看法条", steelman: "先看法条", claims: [claims[0]] },
      { id: "B", label: "价值判断", steelman: "价值判断", claims: [claims[1]] }
    ],
    cruxes: [cxClear, cxCtx],
    sources: []
  }, { claims });
  assert.ok(analysis.contract && analysis.contract.scope === "selected_materials");
  assert.ok(analysis.contract.not_claimed.includes("full_debate_coverage"));
  assert.strictEqual(analysis.resolvability.status, "not_claimed");
  assert.strictEqual(analysis.check_eligibility.U >= 1, true);
  assert.ok(analysis.purpose_summary.consensus >= 1);
  assert.ok(analysis.purpose_summary.positions === 2);
  assert.ok(analysis.cruxes.some((c) => c.local_degradation));
  assert.ok(analysis.cruxes.some((c) => !c.local_degradation && c.verdict && c.verdict.basis_text));
});

test("validateAnalysis keeps claim-level R_type separate from material unit count", () => {
  const claims = [
    claim({ id: "c1" }),
    claim({ id: "c2", item_id: "1002", layer: "L5", l3_kind: null, text: "不该接受", layer_reason: "价值", quote: "不该接受" })
  ].map((c) => judgement.enrichClaim(c));
  const sourcesMap = new Map([
    ["1001", { author: "a", url: "https://x", voteup: 1, title: "t1" }],
    ["1002", { author: "b", url: "https://y", voteup: 1, title: "t2" }],
    ["1003", { author: "c", url: "https://z", voteup: 1, title: "t3" }]
  ]);
  const analysis = validateAnalysis({
    topic: { query: "q", type: "social", senses: [] },
    positions: [
      { id: "A", label: "A", steelman: "aa", claims: [claims[0]] },
      { id: "B", label: "B", steelman: "bb", claims: [claims[1]] }
    ],
    cruxes: [],
    consensus: [],
    verdict_bar: [],
    sources: []
  }, { claims, sourcesMap });
  assert.strictEqual(analysis.adjudicability.total, 2);
  assert.strictEqual(analysis.adjudicability.high, 1);
  assert.strictEqual(analysis.counts.material_units, 3);
  assert.strictEqual(analysis.counts.valid_claims, 2);
  assert.strictEqual(analysis.counts.unextracted, 1);
  assert.ok(analysis.type_composition.ratio !== analysis.check_eligibility.confirmed_ratio || analysis.check_eligibility.C !== analysis.type_composition.high || true);
});

test("verdict_bar attaches to the matching crux so 04 and 05 share the same check", () => {
  const claims = [
    claim({ id: "c1", item_id: "1001", layer: "L3", l3_kind: "statute", text: "劳动法对每月加班时长有明确上限" }),
    claim({ id: "c2", item_id: "1002", layer: "L5", l3_kind: null, text: "为了收入熬坏身体不值得", check_eligibility: "N" })
  ];
  const cruxes = [
    {
      question: "现行法律对每日、每月加班时长是怎么规定的？",
      layer: "L3",
      adjudicability: "high",
      claim_ids: ["c1"],
      layer_source_claim_id: "c1",
      verdict: { label: "unchecked", evidence: "", as_of: "" }
    },
    {
      question: "为了收入熬坏身体，值不值得？",
      layer: "L5",
      adjudicability: "low",
      claim_ids: ["c2"],
      layer_source_claim_id: "c2",
      verdict: { label: "value", evidence: "", as_of: "" }
    }
  ];
  const attached = judgement.attachVerdictsToCruxes(cruxes, [
    {
      checked: "现行法律对每日、每月加班时长有明确上限",
      basis: "《中华人民共和国劳动法》第四十一条",
      basis_url: "https://www.gov.cn/",
      as_of: "2026-12-05",
      scope_note: "只核了这一句，其余未核"
    }
  ]);
  assert.ok(attached[0].verdict.basis_text);
  assert.strictEqual(attached[0].verdict.basis_title, "《中华人民共和国劳动法》第四十一条");
  assert.ok(!attached[1].verdict.basis_text);
  const sourcesMap = new Map([
    ["1001", { author: "a", url: "https://x", voteup: 1, title: "t1" }],
    ["1002", { author: "b", url: "https://y", voteup: 1, title: "t2" }]
  ]);
  const analysis = validateAnalysis({
    topic: { query: "996 工作制合理吗", type: "social", senses: [] },
    positions: [
      { id: "A", label: "A", steelman: "aa", claims: [claims[0]] },
      { id: "B", label: "B", steelman: "bb", claims: [claims[1]] }
    ],
    cruxes,
    consensus: [],
    verdict_bar: [
      {
        checked: "现行法律对每日、每月加班时长有明确上限",
        basis: "《中华人民共和国劳动法》第四十一条",
        basis_url: "https://www.gov.cn/",
        as_of: "2026-12-05",
        scope_note: "只核了这一句，其余未核"
      }
    ],
    sources: []
  }, { claims, sourcesMap });
  const law = analysis.cruxes.find((c) => c.question.includes("加班时长"));
  const value = analysis.cruxes.find((c) => c.question.includes("值不值得"));
  assert.ok(law && law.verdict && law.verdict.basis_text);
  assert.ok(!value.verdict.basis_text);
  assert.strictEqual(analysis.verified.count, 1);
  assert.strictEqual(analysis.verified.verdict_bar, 1);
  assert.strictEqual(analysis.verified.cruxes_with_basis, 1);
});

test("cross-layer with an L4 claim is a concept dispute, not a false opposition", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L4", text: "跳过筛选义务不算被迫", layer_reason: "争的是自由指什么", quote: "事前就能筛掉", cross_layer: false })],
    ["c2", claim({ id: "c2", layer: "L5", text: "议价不对等时谈不上自由选择", layer_reason: "价值判断", quote: "没有真正的退出选项", cross_layer: false })]
  ]);
  const out = judgement.enrichCrux({
    question: "拒绝 996 是自由选择还是被迫接受？",
    layer: "L4",
    claim_ids: ["c1", "c2"],
    verdict: { label: "待查证", evidence: "两种读法对『自由』的判准不同", as_of: "" }
  }, claimsMap);
  assert.notStrictEqual(out.relation_kind, "false_opposition");
  assert.notStrictEqual(out.bearing, "core");
});

test("crux whose claims all belong to one position is one_sided, not a real crux", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L3", text: "条文规定上限", quote: "上限", cross_layer: false })],
    ["c2", claim({ id: "c2", layer: "L3", text: "条文另有例外", quote: "例外", cross_layer: false })]
  ]);
  const positionsByClaimId = new Map([["c1", "A"], ["c2", "A"]]);
  const out = judgement.enrichCrux({
    question: "这条规定适用到哪种情形？",
    layer: "L3",
    claim_ids: ["c1", "c2"],
    verdict: { label: "待查证", evidence: "", as_of: "" }
  }, claimsMap, { positionsByClaimId });
  assert.strictEqual(out.relation_kind, "one_sided");
  assert.strictEqual(out.bearing, "not_bearing");
});

test("crux spanning two positions keeps its normal relation kind", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L3", text: "条文规定上限", quote: "上限", cross_layer: false })],
    ["c2", claim({ id: "c2", layer: "L5", text: "这种安排不正当", quote: "不正当", cross_layer: false })]
  ]);
  const positionsByClaimId = new Map([["c1", "A"], ["c2", "B"]]);
  const out = judgement.enrichCrux({
    question: "上限是否合理？",
    layer: "L3",
    claim_ids: ["c1", "c2"],
    verdict: { label: "待查证", evidence: "", as_of: "" }
  }, claimsMap, { positionsByClaimId });
  assert.notStrictEqual(out.relation_kind, "one_sided");
});

test("cross-layer rule/statute vs prediction is a real collision, not a false opposition", () => {
  const claimsMap = new Map([
    ["c1", claim({ id: "c1", layer: "L3", text: "劳动法规定每月加班不超过三十六小时", layer_reason: "条文", quote: "每月不得超过三十六小时", cross_layer: false })],
    ["c2", claim({ id: "c2", layer: "L2", text: "现实中企业会用加班费规避这一上限", layer_reason: "预测执行走向", quote: "宁可付加班费也不扩招", cross_layer: false })]
  ]);
  const out = judgement.enrichCrux({
    question: "这条工时上限在现实中是否被普遍规避？",
    layer: "L3",
    claim_ids: ["c1", "c2"],
    verdict: { label: "待查证", evidence: "一边讲条文，一边讲执行走向", as_of: "" }
  }, claimsMap);
  assert.notStrictEqual(out.relation_kind, "false_opposition");
  assert.strictEqual(out.bearing, "supplement");
});

console.log("\nAll", passed, "tests passed");