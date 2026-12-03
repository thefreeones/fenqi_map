"use strict";

/**
 * 不经 LLM、不依赖任何密钥的挂载闸门 Fixture 与快照验收测试
 * 覆盖：
 * 1. public/data/questions.json 中 996（c0、c2、verdict_bar）与彩礼（c1、verdict_bar）快照断言
 * 2. assembleMergeAnalysis 真实装配链路回放：模拟模型选错（996 c2 -> P006、P019；远程办公 -> P009）
 *    与选对/部分命中（996 c0 -> P018；彩礼 c1 -> P011）时的机械拦截与挂载表现
 * 3. 对题库 10 题全部 38 条分歧执行候选召回 + 四信号门审计并打印完整计数表
 * 4. 真路径：先用题目标题做第一次召回，再按分歧问句二次召回；
 *    并回放「模型只看见题目级候选而错选」时 assembleMergeAnalysis 的纠正挂载
 */

const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const { assertFactMatch } = require(path.join(root, "src/core/fact-match"));
const {
  loadFactCandidates,
  collectPassedClaims,
  buildSourcesMap,
  assembleMergeAnalysis
} = require(path.join(root, "src/core/merge"));

const questionsPath = path.join(root, "public/data/questions.json");
const appJsPath = path.join(root, "public/app.js");
const questionsData = JSON.parse(fs.readFileSync(questionsPath, "utf8"));
const appJsSource = fs.readFileSync(appJsPath, "utf8");
const { factsMap } = loadFactCandidates([], "");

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

function extractClaimsAndSourcesFromPreset(preset) {
  const claims = [];
  const sources = {};
  for (const pos of preset.positions || []) {
    for (const c of pos.claims || []) {
      claims.push(c);
      if (c.item_id && c.source && !sources[c.item_id]) {
        sources[c.item_id] = c.source;
      }
    }
  }
  return { claims, sources };
}

// 1. 快照与模拟拦截断言：996 c2
test("996 c2：快照 verdict_ref 为 null；模拟模型仍选 P006 时闸门必拒且记 match_rejected", () => {
  const q996 = questionsData["996 工作制合理吗"];
  assert.ok(q996, "缺少 996 预置题");
  const c2 = q996.cruxes.find((c) => c.question.includes("不定时工作制批文"));
  assert.ok(c2, "缺少 996 c2");
  assert.equal(c2.verdict_ref, null);
  assert.equal(c2.verdict.label, "暂未核查");
  assert.equal(c2.verdict.basis_text, undefined);
  assert.ok(c2.match_rejected, "快照 c2 应保留 match_rejected 供调试");
  assert.equal(c2.match_rejected.fact_id, "P006");
  assert.equal(c2.match_rejected.stage, "S2");

  // 走真实 assembleMergeAnalysis 模拟「模型仍选了 P006」
  const { claims, sources } = extractClaimsAndSourcesFromPreset(q996);
  const { passedClaims, passedClaimsMap } = collectPassedClaims([{ claims }]);
  const sourcesMap = buildSourcesMap(sources);

  const simulatedLlmData = {
    topic_type: "social",
    topic_status: "contested",
    consensus: q996.consensus,
    positions: q996.positions.map((p) => ({
      id: p.id,
      label: p.label,
      steelman: p.steelman,
      claim_ids: p.claims.map((c) => c.id)
    })),
    cruxes: [
      {
        question: "996是否因支付加班费或劳动者自愿而合法？",
        claim_ids: ["c26", "c28", "c20", "c21"],
        layer_source_claim_id: "c26",
        dispute_lines: c2.dispute_lines,
        verdict_ref: "P018",
        verdict_label: "待查证",
        verdict_evidence: "需核实支付加班费或自愿能否豁免"
      },
      {
        question: "不定时工作制批文能否覆盖996的加班时长？",
        claim_ids: ["c34"],
        layer_source_claim_id: "c34",
        dispute_lines: c2.dispute_lines,
        verdict_ref: "P006",
        verdict_label: "属实",
        verdict_evidence: "节假日加班300%"
      }
    ]
  };

  const assembled = assembleMergeAnalysis({
    llmData: simulatedLlmData,
    question: "996 工作制合理吗",
    passedClaims,
    passedClaimsMap,
    sourcesMap,
    factsMap,
    partsCount: 3
  });

  const outC2 = assembled.cruxes.find((c) => c.question.includes("不定时工作制批文"));
  assert.ok(outC2);
  assert.equal(outC2.verdict_ref, null);
  assert.equal(outC2.verdict.label, "暂未核查");
  assert.equal(outC2.verdict.basis_text, undefined);
  assert.ok(outC2.match_rejected, "被拒后必须记录 match_rejected");
  assert.equal(outC2.match_rejected.fact_id, "P006");
  assert.equal(outC2.match_rejected.stage, "S2");

  // 同时模拟「模型选了召回相近项 P019（含关键词『批文』）」：S3 必须因 scope_note 明确不核不定时工作制而拒
  const gateP019 = assertFactMatch(outC2.question, factsMap.get("P019"));
  assert.equal(gateP019.ok, false);
  assert.equal(gateP019.stage, "S3");
});

// 2. 996 c0 部分核实挂载与 verdict_bar 断言
test("996 c0：verdict_ref === 'P018'，coverage 为 partial，标签为「部分核实」，scope_note 写明边界，verdict_bar 长度为 1 且非 P006", () => {
  const q996 = questionsData["996 工作制合理吗"];
  const c0 = q996.cruxes.find((c) => c.question === "996是否因支付加班费或劳动者自愿而合法？");
  assert.ok(c0, "缺少 996 c0");
  assert.equal(c0.verdict_ref, "P018");
  assert.notEqual(c0.verdict_ref, "P010", "P010 本轮不得写入 c0.verdict_ref");
  assert.equal(c0.verdict.coverage, "partial");
  assert.equal(c0.verdict.label, "部分核实");
  assert.ok(
    c0.verdict.scope_note.includes("核了自愿放弃这一半，没核支付加班费能否使 996 合法"),
    `c0.verdict.scope_note 须含连续原话，实际为: ${c0.verdict.scope_note}`
  );

  assert.ok(Array.isArray(q996.verdict_bar));
  assert.equal(q996.verdict_bar.length, 1);
  assert.ok(!q996.verdict_bar[0].checked.includes("300%"), "verdict_bar 不得残留 P006");
  assert.ok(q996.verdict_bar[0].checked.includes("放弃加班费"), "verdict_bar 应为 P018");
  assert.equal(q996.verdict_bar[0].label, "部分核实");
  assert.ok(
    q996.verdict_bar[0].scope_note.includes("核了自愿放弃这一半，没核支付加班费能否使 996 合法"),
    `verdict_bar[0].scope_note 须含连续原话，实际为: ${q996.verdict_bar[0].scope_note}`
  );

  // 校验前端 VERDICT_TEXT 接线，确保「部分核实」不会掉标
  assert.match(appJsSource, /"部分核实"\s*:/);
});

// 3. 彩礼 c1 硬回归断言
test("彩礼 c1：verdict_ref === 'P011'，闸门与 assembleMergeAnalysis 均判为「对上」（full）", () => {
  const caili = questionsData["彩礼该不该给"];
  assert.ok(caili, "缺少彩礼预置题");
  const c1 = caili.cruxes.find((c) => c.question === "彩礼是自愿赠与还是借婚姻索取财物？");
  assert.ok(c1, "缺少彩礼 c1");
  assert.equal(c1.verdict_ref, "P011");
  assert.equal(c1.verdict.label, "属实");

  const gate = assertFactMatch(c1.question, factsMap.get("P011"));
  assert.equal(gate.ok, true);
  assert.equal(gate.coverage, "full");

  // 经 assembleMergeAnalysis 跑完整挂载链路，确认不被误拦、不降级为 partial
  const { claims, sources } = extractClaimsAndSourcesFromPreset(caili);
  const { passedClaims, passedClaimsMap } = collectPassedClaims([{ claims }]);
  const sourcesMap = buildSourcesMap(sources);

  const assembled = assembleMergeAnalysis({
    llmData: {
      topic_type: "social",
      topic_status: "contested",
      consensus: caili.consensus,
      positions: caili.positions.map((p) => ({
        id: p.id,
        label: p.label,
        steelman: p.steelman,
        claim_ids: p.claims.map((c) => c.id)
      })),
      cruxes: [
        {
          question: c1.question,
          claim_ids: ["c30", "c24", "c2"],
          layer_source_claim_id: "c30",
          dispute_lines: c1.dispute_lines,
          verdict_ref: "P011",
          verdict_label: "属实",
          verdict_evidence: c1.verdict.evidence
        }
      ]
    },
    question: "彩礼该不该给",
    passedClaims,
    passedClaimsMap,
    sourcesMap,
    factsMap,
    partsCount: 3
  });

  const outC1 = assembled.cruxes[0];
  assert.equal(outC1.verdict_ref, "P011");
  assert.equal(outC1.verdict.label, "属实");
  assert.equal(outC1.verdict.coverage, "full");
  assert.equal(outC1.match_rejected, undefined);
  assert.equal(assembled.verdict_bar.length, 1);
});

// 4. 全量 fixture 候选回检审计与计数表打印
test("全题库 38 条分歧 + 典型拟挂候选闸门回检统计表", () => {
  // 构造典型回检样本集：包含原快照/模型拟挂项 + 各题召回首候选贪婪试挂，检验闸门在全量 38 条分歧上的表现
  const auditCases = [];
  for (const [topicKey, preset] of Object.entries(questionsData)) {
    const { claims } = extractClaimsAndSourcesFromPreset(preset);
    for (let i = 0; i < (preset.cruxes || []).length; i++) {
      const cx = preset.cruxes[i];
      // 确定待测候选：
      // - 996 c0: P018（当前挂载）
      // - 996 c2: P006（原错配挂载，测拦截）
      // - 彩礼 c1: P011（原正确挂载，测保留）
      // - 其余分歧：取针对该分歧问句 + 该题主张的 loadFactCandidates 首条召回候选（若有），模拟模型贪婪选首条
      let candidateId = cx.verdict_ref || null;
      if (topicKey === "996 工作制合理吗" && i === 2) {
        // 同时检验历史错配 P006（S2 拒）与召回首条相近项 P019（S3 拒）
        auditCases.push({
          topic: topicKey,
          cruxIdx: `c${i}(旧错配)`,
          question: cx.question,
          candidateId: "P006"
        });
        candidateId = "P019";
      } else if (!candidateId) {
        const { candidatesText } = loadFactCandidates(claims, cx.question);
        const firstLine = candidatesText.split("\n").filter(Boolean)[0] || "";
        candidateId = firstLine ? firstLine.split(" ")[0] : null;
      }
      auditCases.push({
        topic: topicKey,
        cruxIdx: `c${i}`,
        question: cx.question,
        candidateId
      });
    }
  }

  let mountedTotal = 0;
  let fullCount = 0;
  let partialCount = 0;
  let rejectedTotal = 0;
  let noCandidateCount = 0;
  const rejectedByStage = { S1: 0, S2: 0, S3: 0 };
  const detailRows = [];

  for (const item of auditCases) {
    if (!item.candidateId) {
      noCandidateCount += 1;
      continue;
    }
    const fact = factsMap.get(item.candidateId);
    const gate = assertFactMatch(item.question, fact);
    if (gate.ok) {
      mountedTotal += 1;
      if (gate.coverage === "full") fullCount += 1;
      else if (gate.coverage === "partial") partialCount += 1;
    } else {
      rejectedTotal += 1;
      if (rejectedByStage[gate.stage] !== undefined) {
        rejectedByStage[gate.stage] += 1;
      }
    }
    detailRows.push({
      id: `${item.topic.slice(0, 6)}#${item.cruxIdx}`,
      fact: item.candidateId,
      result: gate.ok ? (gate.coverage === "full" ? "对上(full)" : "部分(partial)") : `拒(${gate.stage})`,
      question: item.question,
      reason: gate.reason
    });
  }

  console.log("\n--- [Gate Fixture Summary Table] ---");
  console.log(`题库分歧总数            : 38（含 996 c2 历史错配 P006 与新召回 P019 双重回检，共 ${auditCases.length} 组测试对）`);
  console.log(`进入闸门回检的候选组数  : ${auditCases.length - noCandidateCount}（另有 ${noCandidateCount} 条分歧无召回候选）`);
  console.log(`通过并挂载总数          : ${mountedTotal}`);
  console.log(`  ├─ 对上 (full)        : ${fullCount}`);
  console.log(`  └─ 部分核实 (partial) : ${partialCount}`);
  console.log(`闸门拦截拒绝总数        : ${rejectedTotal}`);
  console.log(`  ├─ S1 主体不一致拒    : ${rejectedByStage.S1}`);
  console.log(`  ├─ S2 焦点不一致拒    : ${rejectedByStage.S2}`);
  console.log(`  └─ S3 条件/范围不符拒 : ${rejectedByStage.S3}`);
  console.log("\n--- [Gate Candidate Audit Details] ---");
  for (const r of detailRows) {
    console.log(`  ${r.id.padEnd(11)} + ${r.fact} => ${r.result.padEnd(14)} | ${r.question} | ${r.reason}`);
  }
  console.log("------------------------------------\n");

  assert.equal(fullCount, 2, "彩礼 c1->P011 与父母 c3->P020 必须判为对上(full)");
  assert.equal(partialCount, 1, "996 c0->P018 必须判为部分核实(partial)");
  assert.ok(rejectedTotal >= 1 && rejectedByStage.S2 >= 1, "996 c2->P006 等错配必须被拦截");
});

function candidateIds(result) {
  if (Array.isArray(result.candidates) && result.candidates.length) {
    return result.candidates.map((f) => f.id);
  }
  return String(result.candidatesText || "")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(" ")[0]);
}

// 5. 真路径候选：题目级一次召回 vs 按分歧问句二次召回
test("真路径候选：题目级一次召回可不含目标依据，按分歧问句二次召回必须含 P018 / P011", () => {
  const q996 = questionsData["996 工作制合理吗"];
  const caili = questionsData["彩礼该不该给"];
  const c0 = q996.cruxes.find((c) => c.question === "996是否因支付加班费或劳动者自愿而合法？");
  const c1 = caili.cruxes.find((c) => c.question === "彩礼是自愿赠与还是借婚姻索取财物？");
  assert.ok(c0 && c1, "缺少 996 c0 或彩礼 c1");

  const claims996 = collectPassedClaims([
    { claims: extractClaimsAndSourcesFromPreset(q996).claims }
  ]).passedClaims;
  const claimsCaili = collectPassedClaims([
    { claims: extractClaimsAndSourcesFromPreset(caili).claims }
  ]).passedClaims;

  const first996 = loadFactCandidates(claims996, "996 工作制合理吗");
  const first996Ids = candidateIds(first996);
  console.log("[true-path] 996 题目级一次召回:", first996Ids.join(" / "));
  assert.ok(!first996Ids.includes("P018"), `题目级召回不应为让 P018 进前 3 而放宽，实际为: ${first996Ids.join(" / ")}`);

  const secondC0 = loadFactCandidates(claims996, c0.question, first996.factsMap);
  const secondC0Ids = candidateIds(secondC0);
  console.log("[true-path] 996 c0 二次召回:", secondC0Ids.join(" / "));
  assert.ok(secondC0Ids.includes("P018"), `二次召回后 996 c0 候选必须含 P018，实际为: ${secondC0Ids.join(" / ")}`);

  const firstCaili = loadFactCandidates(claimsCaili, "彩礼该不该给");
  const firstCailiIds = candidateIds(firstCaili);
  console.log("[true-path] 彩礼 题目级一次召回:", firstCailiIds.join(" / "));
  assert.ok(!firstCailiIds.includes("P011"), `题目级召回不应为让 P011 进前 3 而放宽，实际为: ${firstCailiIds.join(" / ")}`);

  const secondC1 = loadFactCandidates(claimsCaili, c1.question, firstCaili.factsMap);
  const secondC1Ids = candidateIds(secondC1);
  console.log("[true-path] 彩礼 c1 二次召回:", secondC1Ids.join(" / "));
  assert.ok(secondC1Ids.includes("P011"), `二次召回后 彩礼 c1 候选必须含 P011，实际为: ${secondC1Ids.join(" / ")}`);
});

function assembleWithOverride(preset, question, cruxQuestion, verdictRef) {
  const { claims, sources } = extractClaimsAndSourcesFromPreset(preset);
  const { passedClaims, passedClaimsMap } = collectPassedClaims([{ claims }]);
  const sourcesMap = buildSourcesMap(sources);
  const cx = (preset.cruxes || []).find((c) => c.question === cruxQuestion);
  assert.ok(cx, `缺少分歧：${cruxQuestion}`);
  const sourceClaimId =
    typeof cx.layer_source_claim_id === "string" && passedClaimsMap.has(cx.layer_source_claim_id)
      ? cx.layer_source_claim_id
      : (Array.isArray(cx.claim_ids) ? cx.claim_ids.find((id) => passedClaimsMap.has(id)) : "") || "";
  return assembleMergeAnalysis({
    llmData: {
      topic_type: "social",
      topic_status: "contested",
      consensus: preset.consensus,
      positions: (preset.positions || []).map((p) => ({
        id: p.id,
        label: p.label,
        steelman: p.steelman,
        claim_ids: (p.claims || []).map((c) => c.id)
      })),
      cruxes: [
        {
          question: cruxQuestion,
          claim_ids: Array.isArray(cx.claim_ids) ? cx.claim_ids : [],
          layer_source_claim_id: sourceClaimId,
          dispute_lines: cx.dispute_lines,
          verdict_ref: verdictRef,
          verdict_label: "属实",
          verdict_evidence: "题目级候选误选回放"
        }
      ]
    },
    question,
    passedClaims,
    passedClaimsMap,
    sourcesMap,
    factsMap,
    partsCount: 3
  });
}

// 6. 真路径挂载回放：模型只看见题目级候选而错选时，装配后按二次召回纠正
test("真路径挂载回放：996 c0 模型选 P010 或 P001 均纠正为 P018「部分核实」；彩礼 c1 模型选 P013 纠正为 P011「属实」", () => {
  const q996 = questionsData["996 工作制合理吗"];
  const caili = questionsData["彩礼该不该给"];
  const c0Question = "996是否因支付加班费或劳动者自愿而合法？";
  const c1Question = "彩礼是自愿赠与还是借婚姻索取财物？";
  const scopeSnippet = "核了自愿放弃这一半，没核支付加班费能否使 996 合法";

  for (const modelRef of ["P010", "P001"]) {
    const assembled = assembleWithOverride(q996, "996 工作制合理吗", c0Question, modelRef);
    const outC0 = assembled.cruxes.find((c) => c.question === c0Question);
    assert.ok(outC0, "装配结果缺少 996 c0");
    assert.equal(outC0.verdict_ref, "P018", `模型选 ${modelRef} 时 c0 应改挂 P018，实际为 ${outC0.verdict_ref}`);
    assert.notEqual(outC0.verdict_ref, "P010");
    assert.equal(outC0.verdict.label, "部分核实");
    assert.equal(outC0.verdict.coverage, "partial");
    assert.ok(
      String(outC0.verdict.scope_note || "").includes(scopeSnippet),
      `模型选 ${modelRef} 时 scope_note 须含连续原话，实际为: ${outC0.verdict.scope_note}`
    );
    console.log(`[true-path] 996 c0 模型选 ${modelRef} -> 装配后 ${outC0.verdict_ref} / ${outC0.verdict.label}`);
  }

  const assembledCaili = assembleWithOverride(caili, "彩礼该不该给", c1Question, "P013");
  const outC1 = assembledCaili.cruxes.find((c) => c.question === c1Question);
  assert.ok(outC1, "装配结果缺少彩礼 c1");
  assert.equal(outC1.verdict_ref, "P011");
  assert.equal(outC1.verdict.label, "属实");
  assert.equal(outC1.verdict.coverage, "full");
  assert.equal(outC1.match_rejected, undefined);
  console.log(`[true-path] 彩礼 c1 模型选 P013 -> 装配后 ${outC1.verdict_ref} / ${outC1.verdict.label} / ${outC1.verdict.coverage}`);
});

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log(`All ${passed} fixture gate tests passed`);
