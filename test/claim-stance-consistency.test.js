"use strict";

/**
 * 归类后一致性核对：用本地假数据，不打真实 API，不读 .env，不改 questions.json。
 * 覆盖：支持则保留；明显反例改挂或卸下；已锁预置被跳过；服务失败时保持原样。
 */

const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const {
  shouldSkipConsistencyCheck,
  parseConsistencyMoves,
  applyClaimStanceMoves,
  applyClaimStanceConsistency,
  CONSISTENCY_TEMPERATURE,
  PROMPT_PATH
} = require(path.join(root, "src/core/claim-stance-consistency"));
const { isLockedPresetQuestion, mayWriteQuestionsFile } = require(path.join(root, "src/core/preset-lock"));

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    })
    .catch((err) => {
      console.error("FAIL", name);
      console.error(err && err.stack ? err.stack : err);
      process.exitCode = 1;
    });
}

function claim(id, text, quote) {
  return {
    id,
    item_id: `item-${id}`,
    text,
    layer: "L5",
    layer_conf: 0.8,
    layer_reason: "价值判断",
    tier: "assertion",
    quote: quote || text,
    cross_layer: false,
    l3_kind: null
  };
}

function sampleAnalysis() {
  return {
    topic: { query: "远程办公是好事吗", type: "social", senses: [] },
    topic_status: "contested",
    sample_meta: { n: 0, pages: 1, note: "测试用假数据" },
    consensus: [],
    positions: [
      {
        id: "A",
        label: "远程提升效率与自由",
        steelman: "远程办公提升效率，把时间还给员工。",
        claims: [
          claim("c44", "当前技术条件下没有不适合远程的公司", "没有不适合远程的公司"),
          claim("c10", "远程办公日均有效工作时间增加", "有效工作时间增加")
        ]
      },
      {
        id: "B",
        label: "远程损害协作与成长",
        steelman: "远程办公拉长沟通链条，损害协作与效率。",
        claims: [
          claim("c45", "「回办公室效率更高」的说法不成立", "回到线下办公室效率会更高其实都是扯淡"),
          claim("c20", "远程拉长沟通链条，隐性成本上升", "沟通链条被拉长")
        ]
      }
    ],
    cruxes: [
      {
        question: "远程是否必然损害效率？",
        layer: "L5",
        adjudicability: "low",
        claim_ids: ["c45", "c20"],
        layer_source_claim_id: "c20",
        dispute_lines: [{ side: "B", text: "远程损害效率" }],
        verdict_ref: null,
        verdict: { label: "暂未核查", evidence: "暂未核查", as_of: "2026-12-03" }
      }
    ],
    verdict_bar: [],
    noise: { count: 0, note: "纯情绪、贴标签、离题内容" },
    sources: []
  };
}

function lyingFlatAnalysis() {
  return {
    topic: { query: "年轻人该不该躺平", type: "social", senses: [] },
    topic_status: "contested",
    sample_meta: { n: 0, pages: 1, note: "测试用假数据" },
    consensus: [],
    positions: [
      {
        id: "A",
        label: "理性止损的躺平",
        steelman: "躺平是对成本收益的重新计算，是理性人的局部最优解。",
        claims: [
          claim("c4", "躺平是理性人对成本收益的重估", "成本收益的重新计算"),
          claim(
            "c25",
            "躺平不是主动自由选择，而是被社会环境训练出的被动生存方式",
            "不是一种主动的、自由的选择，而是一种被社会环境训练出来的被动生存方式"
          )
        ]
      },
      {
        id: "B",
        label: "柔性抗争的躺平",
        steelman: "躺平不是主动自由选择，而是被社会环境训练出的被动生存方式，是结构性挤压的结果。",
        claims: [claim("c28", "躺平是非暴力不合作的柔性抗争", "非暴力不合作")]
      }
    ],
    cruxes: [],
    verdict_bar: [],
    noise: { count: 0, note: "纯情绪、贴标签、离题内容" },
    sources: []
  };
}

function idsOf(analysis, positionId) {
  const pos = (analysis.positions || []).find((p) => p.id === positionId);
  return pos ? pos.claims.map((c) => c.id) : [];
}

function findClaim(analysis, claimId) {
  for (const pos of analysis.positions || []) {
    const hit = (pos.claims || []).find((c) => c.id === claimId);
    if (hit) return { positionId: pos.id, claim: hit };
  }
  return null;
}

async function run() {
  await test("脚本契约：merge.js 在 live 装配后、上锁前接入核对，MOCK 路径不跑", () => {
    const mergeSrc = fs.readFileSync(path.join(root, "src/core/merge.js"), "utf8");
    assert.ok(mergeSrc.includes('require("./claim-stance-consistency")'));
    const mockIdx = mergeSrc.indexOf("if (env.isMock)");
    const liveAssembleIdx = mergeSrc.indexOf("const assembled = assembleMergeAnalysis({");
    const liveCheckIdx = mergeSrc.indexOf("await applyClaimStanceConsistency(assembled, body.question)");
    const liveLockIdx = mergeSrc.indexOf("finalizeLiveMergeAnalysis(consistent, body.question)");
    assert.ok(mockIdx >= 0 && liveAssembleIdx > mockIdx, "核对应接在 MOCK 分支之后的 live 路径");
    assert.ok(liveCheckIdx > liveAssembleIdx, "核对应在 assemble 之后");
    assert.ok(liveLockIdx > liveCheckIdx, "核对应在 finalizeLiveMergeAnalysis 之前");
    const mockSlice = mergeSrc.slice(mockIdx, liveAssembleIdx);
    assert.ok(!mockSlice.includes("applyClaimStanceConsistency"), "MOCK 路径不得跑一致性核对");
    assert.ok(fs.existsSync(PROMPT_PATH), "缺少独立提示词文件");
    const prompt = fs.readFileSync(PROMPT_PATH, "utf8");
    assert.ok(prompt.includes("不得发明新立场"));
    assert.equal(CONSISTENCY_TEMPERATURE, 0.3);
    assert.equal(mayWriteQuestionsFile("远程办公是好事吗"), false);
    assert.equal(mayWriteQuestionsFile("996 工作制合理吗"), false);
  });

  await test("支持当前立场：模型返回空 moves，归类保持原样", async () => {
    const original = sampleAnalysis();
    const snapshot = JSON.stringify(original);
    let called = 0;
    const out = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => {
        called += 1;
        return { ok: true, data: { moves: [] } };
      }
    });
    assert.equal(called, 1);
    assert.equal(JSON.stringify(idsOf(out, "A")), JSON.stringify(["c44", "c10"]));
    assert.equal(JSON.stringify(idsOf(out, "B")), JSON.stringify(["c45", "c20"]));
    assert.equal(JSON.stringify(original), snapshot, "入参分析不得被原地改写");
  });

  await test("支持当前立场：from=to 的空操作不改挂", async () => {
    const original = sampleAnalysis();
    const out = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => ({
        ok: true,
        data: { moves: [{ claim_id: "c20", from: "B", to: "B" }] }
      })
    });
    assert.deepEqual(idsOf(out, "B"), ["c45", "c20"]);
    assert.equal(findClaim(out, "c20").claim.text, "远程拉长沟通链条，隐性成本上升");
  });

  await test("明显反例：不支持的论据改挂到匹配的已有立场，正文不变", async () => {
    const original = sampleAnalysis();
    const text = findClaim(original, "c45").claim.text;
    const out = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async (args) => {
        assert.ok(args.temperature <= 0.3);
        return {
          ok: true,
          data: { moves: [{ claim_id: "c45", from: "B", to: "A" }] }
        };
      }
    });
    assert.ok(!idsOf(out, "B").includes("c45"));
    assert.ok(idsOf(out, "A").includes("c45"));
    assert.ok(idsOf(out, "B").includes("c20"));
    assert.equal(findClaim(out, "c45").claim.text, text);
    assert.equal(out.positions.find((p) => p.id === "B").steelman, original.positions[1].steelman);
  });

  await test("明显反例：对所有已有立场都不支持则卸到未归入", async () => {
    const original = sampleAnalysis();
    const out = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => ({
        ok: true,
        data: { moves: [{ claim_id: "c45", from: "B", to: null }] }
      })
    });
    assert.equal(findClaim(out, "c45"), null);
    assert.ok(idsOf(out, "B").includes("c20"));
    const noiseIds = out.noise_claim_ids || (out.noise && out.noise.claim_ids) || [];
    assert.ok(noiseIds.includes("c45"), `未归入应含 c45，实际为 ${JSON.stringify(noiseIds)}`);
    const crux = (out.cruxes || [])[0];
    assert.ok(!crux.claim_ids.includes("c45"), "卸下后应同步移出分歧 claim_ids");
  });

  await test("躺平式反例也可改挂到已有立场", async () => {
    const original = lyingFlatAnalysis();
    const text = findClaim(original, "c25").claim.text;
    const out = await applyClaimStanceConsistency(original, "年轻人该不该躺平", {
      callLlmJson: async () => ({
        ok: true,
        data: { moves: [{ claim_id: "c25", from: "A", to: "B" }] }
      })
    });
    assert.ok(!idsOf(out, "A").includes("c25"));
    assert.ok(idsOf(out, "B").includes("c25"));
    assert.equal(findClaim(out, "c25").claim.text, text);
  });

  await test("已锁预置 996 与彩礼被跳过，不调用 LLM", async () => {
    assert.equal(isLockedPresetQuestion("996 工作制合理吗"), true);
    assert.equal(isLockedPresetQuestion("彩礼该不该给"), true);
    assert.equal(shouldSkipConsistencyCheck("996 工作制合理吗", sampleAnalysis()), true);
    assert.equal(shouldSkipConsistencyCheck("彩礼该不该给？", { topic: { query: "彩礼该不该给" } }), true);
    assert.equal(
      shouldSkipConsistencyCheck("自定义提问", { topic: { query: "996工作制合理吗" } }),
      true
    );

    const locked = sampleAnalysis();
    locked.topic.query = "996 工作制合理吗";
    let called = 0;
    const fakeLlm = async () => {
      called += 1;
      return { ok: true, data: { moves: [{ claim_id: "c45", from: "B", to: "A" }] } };
    };
    const out996 = await applyClaimStanceConsistency(locked, "996 工作制合理吗", { callLlmJson: fakeLlm });
    assert.equal(called, 0);
    assert.equal(out996, locked);
    assert.deepEqual(idsOf(out996, "B"), ["c45", "c20"]);

    const outCaili = await applyClaimStanceConsistency(sampleAnalysis(), "彩礼该不该给", {
      callLlmJson: fakeLlm
    });
    assert.equal(called, 0);
    assert.deepEqual(idsOf(outCaili, "B"), ["c45", "c20"]);
  });

  await test("非锁题会进入核对（父母题不在锁名单）", () => {
    assert.equal(isLockedPresetQuestion("父母要求上交工资合理吗"), false);
    assert.equal(shouldSkipConsistencyCheck("父母要求上交工资合理吗", { topic: { query: "父母要求上交工资合理吗" } }), false);
    assert.equal(shouldSkipConsistencyCheck("远程办公是好事吗", sampleAnalysis()), false);
  });

  await test("服务失败、超时或抛错时保持原归类", async () => {
    const original = sampleAnalysis();
    const snapshot = JSON.stringify(idsOf(original, "B"));

    const failed = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => ({ ok: false, kind: "llm_failed", message: "LLM 上游失败: HTTP 500" })
    });
    assert.equal(failed, original);
    assert.equal(JSON.stringify(idsOf(failed, "B")), snapshot);

    const timeout = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => ({ ok: false, kind: "llm_failed", timeout: true, message: "LLM 请求超时 (timeout)" })
    });
    assert.equal(timeout, original);

    const threw = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
      callLlmJson: async () => {
        throw new Error("network down");
      }
    });
    assert.equal(threw, original);
  });

  await test("结果不合法时保持原归类", async () => {
    const original = sampleAnalysis();
    const cases = [
      { ok: true, data: "not-an-object" },
      { ok: true, data: { moves: "nope" } },
      { ok: true, data: { moves: [{ claim_id: "c45", from: "B", to: "Z" }] } },
      { ok: true, data: { moves: [{ claim_id: "c999", from: "B", to: "A" }] } }
    ];
    for (const data of cases) {
      const out = await applyClaimStanceConsistency(original, "远程办公是好事吗", {
        callLlmJson: async () => data
      });
      assert.equal(out, original, `应保留原归类：${JSON.stringify(data)}`);
      assert.deepEqual(idsOf(out, "B"), ["c45", "c20"]);
    }

    const parsed = parseConsistencyMoves({ moves: [{ claim_id: "c45", from: "B", to: "Z" }] }, original);
    assert.equal(parsed.ok, false);
    assert.equal(applyClaimStanceMoves(original, [{ claim_id: "c45", from: "A", to: "B" }]), null);
  });

  const failed = process.exitCode === 1;
  if (!failed) {
    console.log("OK", passed, "tests passed");
  }
}

run();
