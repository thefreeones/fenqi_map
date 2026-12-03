"use strict";

const path = require("path");
const fs = require("fs");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const {
  VALID_SUBJECTS,
  VALID_PREDICATES,
  assertFactMatch,
  buildPartialScopeNote
} = require(path.join(root, "src/core/fact-match"));
const { loadFactCandidates } = require(path.join(root, "src/core/merge"));

const { factsMap } = loadFactCandidates([], "");
const questionsJson = JSON.parse(
  fs.readFileSync(path.join(root, "public/data/questions.json"), "utf8")
);

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS", name);
  } catch (err) {
    console.error("FAIL", name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

test("facts.json 共 20 条均进入 factsMap，且保留 predicate/subject/conditions 结构化字段", () => {
  assert.equal(factsMap.size, 20);
  assert.ok(factsMap.has("P018"), "必须包含新增 P018");
  assert.ok(factsMap.has("P019"), "必须包含新增 P019");
  assert.ok(factsMap.has("P020"), "必须包含新增 P020");
  for (const [id, fact] of factsMap.entries()) {
    assert.ok(VALID_PREDICATES.has(fact.predicate), `${id} predicate 非法: ${fact.predicate}`);
    assert.ok(VALID_SUBJECTS.has(fact.subject), `${id} subject 非法: ${fact.subject}`);
    assert.ok(Array.isArray(fact.conditions) && fact.conditions.length >= 1, `${id} conditions 不能为空`);
  }
});

test("【必过用例 1】不定时工作制批文能否覆盖996的加班时长？ + P006 => 拒（S2 焦点不一致）", () => {
  const p006 = factsMap.get("P006");
  const gate = assertFactMatch("不定时工作制批文能否覆盖996的加班时长？", p006);
  assert.equal(gate.ok, false);
  assert.equal(gate.coverage, "none");
  assert.equal(gate.stage, "S2");
  assert.match(gate.reason, /焦点不一致/);
  assert.match(gate.reason, /报酬比例/);
});

test("【必过用例 2】996是否因支付加班费或劳动者自愿而合法？ + P018 => 部分（仍挂，非拒非对上）", () => {
  const p018 = factsMap.get("P018");
  const q = "996是否因支付加班费或劳动者自愿而合法？";
  const gate = assertFactMatch(q, p018);
  assert.equal(gate.ok, true);
  assert.equal(gate.coverage, "partial");
  assert.equal(gate.stage, "S3");
  const note = buildPartialScopeNote(q, p018, gate);
  assert.ok(
    note.includes("核了自愿放弃这一半，没核支付加班费能否使 996 合法"),
    `scope_note 须含连续原话，实际为: ${note}`
  );
});

test("【必过用例 3】彩礼是自愿赠与还是借婚姻索取财物？ + P011 => 对上（full）", () => {
  const p011 = factsMap.get("P011");
  const gate = assertFactMatch("彩礼是自愿赠与还是借婚姻索取财物？", p011);
  assert.equal(gate.ok, true);
  assert.equal(gate.coverage, "full");
});

test("【必过用例 4】996是否因支付加班费或劳动者自愿而合法？ + P010 => 部分（partial）", () => {
  const p010 = factsMap.get("P010");
  const gate = assertFactMatch("996是否因支付加班费或劳动者自愿而合法？", p010);
  assert.equal(gate.ok, true);
  assert.equal(gate.coverage, "partial");
  assert.equal(gate.stage, "S3");
});

test("【必过用例 5】远程办公下劳动监察如何认定加班？ + P009 => 拒（问认定，答处罚）", () => {
  const p009 = factsMap.get("P009");
  const gate = assertFactMatch("远程办公下劳动监察如何认定加班？", p009);
  assert.equal(gate.ok, false);
  assert.equal(gate.coverage, "none");
  assert.ok(gate.stage === "S1" || gate.stage === "S2", `期望 S1 或 S2，实际为 ${gate.stage}`);
});

test("【必过用例 6】任意问题 + fact.scope_note 与问句矛盾或明确排除 => 拒", () => {
  // 真实库内 P019：明确声明「不核不定时工作制批文能否豁免工时上限」
  const p019 = factsMap.get("P019");
  const g1 = assertFactMatch("不定时工作制批文能否覆盖996的加班时长？", p019);
  assert.equal(g1.ok, false);
  assert.equal(g1.coverage, "none");
  assert.equal(g1.stage, "S3");

  // 真实库内 P006：声明「不含调休凑假的普通休息日」
  const p006 = factsMap.get("P006");
  const g2 = assertFactMatch("调休凑假的普通休息日安排工作，加班工资是几倍？", p006);
  assert.equal(g2.ok, false);
  assert.equal(g2.coverage, "none");
  assert.equal(g2.stage, "S3");

  // 真实库内 P018：声明「不核加班费具体计算」
  const p018 = factsMap.get("P018");
  const g3 = assertFactMatch("放弃加班费协议无效后，加班费具体计算基数是否合法？", p018);
  assert.equal(g3.ok, false);
  assert.equal(g3.coverage, "none");
  assert.equal(g3.stage, "S3");

  // 通用合成依据：任意自定义 scope_note 与问句前提矛盾
  const customFact = {
    id: "T_SCOPE",
    claim: "劳动合同约定违约金条款须符合法定情形方为有效",
    predicate: "效力",
    subject: "双方",
    conditions: ["劳动合同违约金"],
    scope_note: "只核了正式劳动关系违约金规则，不适用于劳务派遣协议"
  };
  const g4 = assertFactMatch("用人单位在劳务派遣协议中约定劳动合同违约金是否有效？", customFact);
  assert.equal(g4.ok, false);
  assert.equal(g4.coverage, "none");
  assert.equal(g4.stage, "S3");
});

test("【必过用例 7 · 硬回归】彩礼 c1 的实际问句 + P011 => 对上（full），且快照仍挂载", () => {
  const caili = questionsJson["彩礼该不该给"];
  assert.ok(caili && Array.isArray(caili.cruxes), "questions.json 缺少彩礼题");
  const c1 = caili.cruxes[1];
  assert.ok(c1, "彩礼 c1 不存在");
  assert.equal(c1.verdict_ref, "P011");
  const p011 = factsMap.get("P011");
  const gate = assertFactMatch(c1.question, p011);
  assert.equal(gate.ok, true);
  assert.equal(gate.coverage, "full");
  assert.equal(c1.verdict.label, "属实");
});

test("S1 主体跨类失配拦截：家庭父母子女 vs 用人单位、劳资主体 vs 婚姻彩礼、劳资/彩礼 vs 父母子女", () => {
  const gParent = assertFactMatch("成年子女工资是否负有法定上交父母的义务？", factsMap.get("P004"));
  assert.equal(gParent.ok, false);
  assert.equal(gParent.stage, "S1");

  const gParentCaili = assertFactMatch("成年子女工资是否负有法定上交父母的义务？", factsMap.get("P011"));
  assert.equal(gParentCaili.ok, false);
  assert.equal(gParentCaili.stage, "S1");

  const gCross = assertFactMatch("996是否因支付加班费或劳动者自愿而合法？", factsMap.get("P011"));
  assert.equal(gCross.ok, false);
  assert.equal(gCross.stage, "S1");

  const gLaborVsFamily = assertFactMatch("996是否因支付加班费或劳动者自愿而合法？", factsMap.get("P020"));
  assert.equal(gLaborVsFamily.ok, false);
  assert.equal(gLaborVsFamily.stage, "S1");

  const gCailiVsFamily = assertFactMatch("彩礼是自愿赠与还是借婚姻索取财物？", factsMap.get("P020"));
  assert.equal(gCailiVsFamily.ok, false);
  assert.equal(gCailiVsFamily.stage, "S1");
});

test("父母题正向同域与价值层拦截：c3 + P020 判 full，c0/c1/c2 + P020 均被拒", () => {
  const parents = questionsJson["父母要求上交工资合理吗"];
  assert.ok(parents && Array.isArray(parents.cruxes), "questions.json 缺少父母题");
  const p020 = factsMap.get("P020");
  const c3 = parents.cruxes[3];
  assert.equal(c3.question, "成年子女工资是否负有法定上交父母的义务？");
  assert.equal(c3.verdict_ref, "P020");
  const g3 = assertFactMatch(c3.question, p020);
  assert.equal(g3.ok, true);
  assert.equal(g3.coverage, "full");
  for (const idx of [0, 1, 2]) {
    const g = assertFactMatch(parents.cruxes[idx].question, p020);
    assert.equal(g.ok, false, `L5 分歧 c${idx} 不得挂 P020`);
    assert.equal(g.stage, "S2");
  }
});

test("保守原则：空输入或缺少判定信号时一律判对不上", () => {
  const p001 = factsMap.get("P001");
  assert.equal(assertFactMatch("", p001).ok, false);
  assert.equal(assertFactMatch("这件事未来会如何演变？", p001).ok, false);
  assert.equal(assertFactMatch("每月加班时长上限是多少小时？", null).ok, false);
});

test("S2 独立「是否」触发：不含合法/有效/能否字样时，「是否」仍可触发效力/合法性/义务焦点", () => {
  const g1 = assertFactMatch(
    "用人单位与劳动者约定放弃加班费的协议是否免除用人单位责任？",
    factsMap.get("P018")
  );
  assert.equal(g1.ok, true);
  assert.equal(g1.coverage, "full");

  const g2 = assertFactMatch(
    "用人单位安排延长工作时间是否与工会和劳动者协商？",
    factsMap.get("P003")
  );
  assert.equal(g2.ok, true);
  assert.equal(g2.coverage, "full");

  const gMismatch = assertFactMatch(
    "用人单位与劳动者约定放弃加班费的协议是否免除用人单位责任？",
    factsMap.get("P006")
  );
  assert.equal(gMismatch.ok, false);
  assert.equal(gMismatch.stage, "S2");
});

test("C1 召回改造：问句权重翻倍、同域必进、996 c0 能召回 P018、candidatesText 含谓词与客体标签", () => {
  // P006 在问句「法定休假日加班工资怎么算」上直接命中，即使 claims 里堆满「加班/36小时/每日」，P006 必须进候选且排在前面
  const noisyClaims = [
    { layer: "L3", text: "每月加班不超过36小时，延长工作时间有上限", quote: "加班 36小时 三十六小时 每月 延长工作时间" },
    { layer: "L3", text: "每日加班不超过1小时或3小时", quote: "每日 一小时 1小时 三小时 3小时 延长工作时间" },
    { layer: "L3", text: "安排加班需与工会和劳动者协商同意", quote: "协商 工会 加班 同意 劳动者 延长工作时间" }
  ];
  const { candidatesText } = loadFactCandidates(noisyClaims, "法定休假日安排工作怎么发工资？");
  const lines = candidatesText.split("\n").filter(Boolean);
  assert.ok(lines.length >= 1 && lines.length <= 3);
  assert.ok(lines.some((l) => l.startsWith("P006 ")), `P006 同域必进未生效:\n${candidatesText}`);
  const p006Line = lines.find((l) => l.startsWith("P006 "));
  assert.match(p006Line, /｜谓词=报酬比例 客体=法定休假日$/);

  // 对 996 c0 问句 + 996 全量主张召回时，P018 问句命中 >=1 且进入前 3 候选
  const q996 = questionsJson["996 工作制合理吗"];
  const claims996 = q996.positions.flatMap((p) => p.claims);
  const c0Recall = loadFactCandidates(claims996, q996.cruxes[0].question);
  const c0Lines = c0Recall.candidatesText.split("\n").filter(Boolean);
  assert.ok(
    c0Lines.some((l) => l.startsWith("P018 ")),
    `996 c0 问句召回候选未包含 P018:\n${c0Recall.candidatesText}`
  );
});

test("C3 自洽核验：20 条依据各自面对标准对应问句时均可判为 full（无误伤正例）", () => {
  const canonicalQuestions = [
    ["P001", "标准工时制下每月加班时长上限是多少小时？"],
    ["P002", "劳动法规定每日延长工作时间上限是几小时？"],
    ["P003", "用人单位安排加班是否需要与工会和劳动者协商？"],
    ["P004", "工作日延长工作时间的加班工资比例不低于多少？"],
    ["P005", "休息日加班且不能安排补休的，加班费按工资几倍支付？"],
    ["P006", "法定节假日安排劳动者工作的，加班工资不低于几倍？"],
    ["P007", "国家现行标准工时制度每日、每周工作时间上限是多少小时？"],
    ["P008", "用人单位能否违反劳动法规定强迫延长劳动者工作时间？"],
    ["P009", "用人单位违法延长工作时间由哪个部门给予警告并处以罚款？"],
    ["P010", "公司规章制度规定早9晚9每周6天的996工作制是否合法有效？"],
    ["P011", "彩礼是自愿赠与还是借婚姻索取财物？"],
    ["P012", "恋爱期间节日生日送的小额礼物和日常消费属不属于彩礼？"],
    ["P013", "双方已办理结婚登记并共同生活，离婚时彩礼一般要不要返还？"],
    ["P014", "已登记结婚但共同生活时间较短且彩礼过高的，离婚时法院能否判返还彩礼？"],
    ["P015", "未办理结婚登记但已经共同生活的，彩礼退不退？"],
    ["P016", "法律对彩礼数额过高有没有规定固定金额标准？"],
    ["P017", "婚约财产彩礼纠纷中能否把对方父母列为共同被告？"],
    ["P018", "用人单位与劳动者签订自愿放弃加班费的协议有效吗？"],
    ["P019", "用人单位未履行加班审批手续，是否影响用人单位安排加班事实的认定？"],
    ["P020", "成年子女工资是否负有法定上交父母的义务？"]
  ];
  for (const [fid, q] of canonicalQuestions) {
    const res = assertFactMatch(q, factsMap.get(fid));
    assert.equal(res.ok, true, `${fid} 应通过但被拒: ${res.reason}`);
    assert.equal(res.coverage, "full", `${fid} 应判 full 但得到 ${res.coverage}: ${res.reason}`);
  }
});

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log(`\nAll ${passed} tests passed`);
