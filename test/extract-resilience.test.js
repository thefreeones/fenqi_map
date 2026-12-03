"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
const {
  EXTRACT_RETRY_MAX,
  isRetryableExtractFailure,
  withOneRetry,
  withExtractRetries,
  summarizeExtractCoverage,
  formatUnextractedSentence,
  normalizeDisputeLines,
  deriveDisputeLines
} = require(path.join(root, "src/core/extract-resilience"));
const { validateAnalysis } = require(path.join(root, "src/core/validate"));

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    });
}

async function run() {
  await test("502 / timeout are retryable, 4xx are not", () => {
    assert.strictEqual(isRetryableExtractFailure({ status: 502, message: "HTTP 502" }), true);
    assert.strictEqual(isRetryableExtractFailure({ status: 504 }), true);
    assert.strictEqual(isRetryableExtractFailure({ timeout: true, message: "请求超时" }), true);
    assert.strictEqual(isRetryableExtractFailure(new Error("HTTP 502 Bad Gateway")), true);
    assert.strictEqual(isRetryableExtractFailure({ name: "AbortError", message: "The operation was aborted" }), true);
    assert.strictEqual(isRetryableExtractFailure({ status: 400, message: "INVALID_INPUT" }), false);
    assert.strictEqual(isRetryableExtractFailure({ status: 422, message: "SCHEMA_INVALID" }), false);
    assert.strictEqual(isRetryableExtractFailure({ status: 501, message: "NO_KEY" }), false);
  });

  await test("withOneRetry retries twice on 502 then succeeds (3 attempts, no API key)", async () => {
    assert.strictEqual(EXTRACT_RETRY_MAX, 2);
    let calls = 0;
    const result = await withOneRetry(async () => {
      calls += 1;
      if (calls <= 2) {
        const err = new Error("HTTP 502");
        err.status = 502;
        throw err;
      }
      return { ok: true, claims: [] };
    });
    assert.strictEqual(calls, 3);
    assert.strictEqual(result.ok, true);
  });

  await test("withOneRetry does not retry 422 and retries 502 twice before giving up", async () => {
    let calls422 = 0;
    let caught422 = null;
    try {
      await withOneRetry(async () => {
        calls422 += 1;
        const err = new Error("SCHEMA_INVALID");
        err.status = 422;
        throw err;
      });
    } catch (err) {
      caught422 = err;
    }
    assert.strictEqual(calls422, 1);
    assert.ok(caught422);

    let calls502 = 0;
    let caught502 = null;
    try {
      await withOneRetry(async () => {
        calls502 += 1;
        const err = new Error("HTTP 502");
        err.status = 502;
        throw err;
      });
    } catch (err) {
      caught502 = err;
    }
    assert.strictEqual(calls502, 3);
    assert.ok(caught502);
  });

  await test("withExtractRetries can still be set to a single retry", async () => {
    let calls = 0;
    let caught = null;
    try {
      await withExtractRetries(async () => {
        calls += 1;
        const err = new Error("HTTP 502");
        err.status = 502;
        throw err;
      }, 1);
    } catch (err) {
      caught = err;
    }
    assert.strictEqual(calls, 2);
    assert.ok(caught);
  });

  await test("coverage splits failed-unparsed vs parsed-no-claim", () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `i${n}` }));
    // 成功解析 i1-i4；其中 i1、i2 抽出主张；i5、i6 所在分片 502
    const cov = summarizeExtractCoverage({
      items,
      parsedItemIds: ["i1", "i2", "i3", "i4"],
      claims: [
        { id: "c1", item_id: "i1" },
        { id: "c2", item_id: "i1" },
        { id: "c3", item_id: "i2" }
      ]
    });
    assert.strictEqual(cov.total, 6);
    assert.strictEqual(cov.extracted_items, 2);
    assert.strictEqual(cov.parsed_no_claim, 2);
    assert.strictEqual(cov.failed_unparsed, 2);
    assert.strictEqual(cov.unextracted_total, 4);
    assert.strictEqual(cov.extracted_items + cov.parsed_no_claim + cov.failed_unparsed, cov.total);
    // 2 条主张 + 2 条未解析 + 2 条无主张，不再把 4 条未抽出与 2 条主张加在一起对不上
    const sentence = formatUnextractedSentence(cov);
    assert.ok(sentence.includes("2 条因接口失败未解析"));
    assert.ok(sentence.includes("2 条解析后无有效主张"));
    assert.ok(!sentence.includes("4 条内容未能抽出有效主张"));
  });

  await test("identical dispute_lines are dropped; steelman copies are not used", () => {
    const same = normalizeDisputeLines([
      { side: "A", text: "用时间换钱是唯一选择" },
      { side: "B", text: "用时间换钱是唯一选择" }
    ]);
    assert.deepStrictEqual(same, []);

    const positions = [
      {
        id: "A",
        label: "这是违法，不该接受",
        steelman: "用人单位常年突破法定工时上限，用一种姿态把成本转给个人。",
        claims: [
          { id: "c1", item_id: "1001", layer: "L3", text: "每月加班不得超过三十六小时" }
        ]
      },
      {
        id: "B",
        label: "只要给够钱，我愿意",
        steelman: "在收入差距巨大的现实里，用时间换钱是很多人唯一能主动做的选择。",
        claims: [
          { id: "c2", item_id: "1002", layer: "L3", text: "付加班费后工时上限是否仍适用存在争议" },
          { id: "c2b", item_id: "1002b", layer: "L5", text: "自愿加班换收入不应被一律否定" }
        ]
      }
    ];

    const copied = deriveDisputeLines(
      {
        question: "现行法律对加班时长是怎么规定的？",
        layer: "L3",
        claim_ids: ["c1"],
        layer_source_claim_id: "c1",
        dispute_lines: [
          { side: "这是违法，不该接受", text: "用人单位常年突破法定工时上限" },
          { side: "只要给够钱，我愿意", text: "在收入差距巨大的现实里，用时间换钱是很多人唯一能主动做的选择" }
        ]
      },
      positions
    );
    assert.ok(copied.some((line) => line.includes("每月加班不得超过三十六小时")));
    assert.ok(!copied.every((line) => line.includes("用人单位常年突破法定工时上限")));
  });

  await test("two cruxes get claim-specific dispute lines, not the same steelman", () => {
    const positions = [
      {
        id: "A",
        label: "这是违法，不该接受",
        steelman: "用人单位常年突破法定工时上限，用一种姿态把成本转给个人。",
        claims: [
          { id: "c1", item_id: "1001", layer: "L3", text: "每月加班不得超过三十六小时" },
          { id: "c3", item_id: "1003", layer: "L5", text: "不该用自愿两个字抹掉法定保护" }
        ]
      },
      {
        id: "B",
        label: "只要给够钱，我愿意",
        steelman: "用人单位常年突破法定工时上限，用一种姿态把成本转给个人。",
        claims: [
          { id: "c2", item_id: "1002", layer: "L3", text: "付加班费后工时上限是否仍适用存在争议" },
          { id: "c4", item_id: "1004", layer: "L5", text: "用时间换钱是自己的选择" }
        ]
      }
    ];
    const law = deriveDisputeLines(
      { question: "加班费能否改变违法性？", layer: "L3", claim_ids: ["c1", "c2"], layer_source_claim_id: "c1" },
      positions
    );
    const value = deriveDisputeLines(
      { question: "为了收入熬坏身体值不值得？", layer: "L5", claim_ids: ["c3", "c4"], layer_source_claim_id: "c3" },
      positions
    );
    assert.ok(law.length >= 2);
    assert.ok(value.length >= 2);
    assert.notStrictEqual(law.join("\n"), value.join("\n"));
    assert.ok(law.some((line) => line.includes("三十六小时") || line.includes("加班费")));
    assert.ok(value.some((line) => line.includes("自愿") || line.includes("选择")));
  });

  await test("validateAnalysis keeps usable dispute_lines and drops identical ones", () => {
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
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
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
          },
          {
            question: "为了收入熬坏身体，值不值得？",
            layer: "L5",
            adjudicability: "low",
            claim_ids: ["c2"],
            layer_source_claim_id: "c2",
            dispute_lines: [
              { side: "A", text: "同一句话" },
              { side: "B", text: "同一句话" }
            ],
            verdict: { label: "待查证", evidence: "价值判断", as_of: "" }
          }
        ],
        consensus: [],
        sources: []
      },
      { claims, sourcesMap }
    );
    const law = analysis.cruxes.find((c) => c.question.includes("加班时长"));
    const value = analysis.cruxes.find((c) => c.question.includes("值不值得"));
    assert.ok(law && law.dispute_lines);
    // claim_ids 只有 A 侧，B 的交锋句应被校验门删除，关系为 one_sided
    assert.strictEqual(law.relation_kind, "one_sided");
    assert.strictEqual(law.dispute_lines.length, 1);
    assert.strictEqual(law.dispute_lines[0].text, "法定加班上限写得很清楚");
    assert.strictEqual(law.dispute_lines[0].side, "A");
    assert.deepStrictEqual(law.participants, ["A"]);
    assert.ok(value);
    assert.ok(Array.isArray(value.dispute_lines));
    assert.strictEqual(value.dispute_lines.length, 0);
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
