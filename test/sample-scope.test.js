"use strict";

const path = require("path");
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const root = path.join(__dirname, "..");
const { validateSearchResult } = require(path.join(root, "src/core/validate"));
const { mergeGroupResults, fetchZhihuGroupSafe } = require(path.join(root, "src/core/search"));

const appSrc = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
const marked = appSrc.match(/\/\* G1_SAMPLE_SCOPE_START \*\/([\s\S]*?)\/\* G1_SAMPLE_SCOPE_END \*\//);
if (!marked) {
  throw new Error("public/app.js is missing G1_SAMPLE_SCOPE markers");
}

const sandbox = { module: { exports: {} } };
vm.runInNewContext(
  `${marked[1]}\nmodule.exports = { isSkippedGroup, describeSampleGroups, formatSampleScope, mapQueryGroup };`,
  sandbox
);
const wording = sandbox.module.exports;

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    });
}

function okGroup(query, got) {
  return { ok: true, query, rawItems: Array.from({ length: got }, (_, i) => ({ ContentID: query + "-" + i, Title: "t", ContentText: "x" })) };
}

async function run() {
  await test("formatSampleScope: no failure, no skip uses produced group count", () => {
    const groups = [
      { query: "q1", got: 10, failed: false },
      { query: "q2", got: 10, failed: false },
      { query: "q3", got: 10, failed: false }
    ];
    assert.strictEqual(
      wording.formatSampleScope(28, groups),
      "本次选取 28 条内容，来自 3 组关键词各前 10 条，去重后 28 条，按相关度排序，非随机抽样"
    );
  });

  await test("C-1: failed group, qmeta and decl share the same produced/failed counts", () => {
    const groups = [
      { query: "q1", got: 10, failed: false },
      { query: "q2", got: 10, failed: false },
      { query: "q3", got: null, failed: true, error_code: "RATE_LIMIT" }
    ];
    const text = wording.formatSampleScope(20, groups);
    assert.strictEqual(
      text,
      "本次选取 20 条内容，来自 2 组关键词各前 10 条（其中 1 组请求失败），去重后 20 条，按相关度排序，非随机抽样"
    );
    const meta = wording.describeSampleGroups(groups);
    assert.strictEqual(meta.produced, 2);
    assert.strictEqual(meta.failed, 1);
    assert.strictEqual(meta.skipped, 0);
    // 两个位置都调用 formatSampleScope，数字不可能再分叉
    assert.strictEqual(wording.formatSampleScope(20, groups), text);
  });

  await test("C-2: skipped empty query is labeled 系统扩写未给出 and is not a failure", () => {
    const groups = [
      { query: "q1", got: 10, failed: false },
      { query: "q2", got: 10, failed: false },
      { query: "", got: null, skipped: true, error_code: "SKIPPED" }
    ];
    const mapped = groups.map((g, i) => wording.mapQueryGroup(g, i));
    assert.strictEqual(mapped[2].skipped, true);
    assert.strictEqual(mapped[2].failed, false);
    const stats = wording.describeSampleGroups(mapped);
    assert.strictEqual(stats.failed, 0);
    assert.strictEqual(stats.skipped, 1);
    assert.strictEqual(stats.produced, 2);
    const text = wording.formatSampleScope(20, mapped);
    assert.ok(!text.includes("请求失败"), text);
    assert.strictEqual(
      text,
      "本次选取 20 条内容，来自 2 组关键词各前 10 条，去重后 20 条，按相关度排序，非随机抽样"
    );
  });

  await test("fetchZhihuGroupSafe empty query returns skipped:true and does not call fetch", async () => {
    const orig = global.fetch;
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      throw new Error("should not fetch");
    };
    try {
      const out = await fetchZhihuGroupSafe("", "secret");
      assert.strictEqual(out.ok, false);
      assert.strictEqual(out.skipped, true);
      assert.strictEqual(out.error, "skipped");
      assert.strictEqual(out.attempts, 0);
      assert.strictEqual(calls, 0);
    } finally {
      global.fetch = orig;
    }
  });

  await test("mergeGroupResults + validateSearchResult keep skipped and do not mark it failed", () => {
    const res = mergeGroupResults([
      okGroup("996", 2),
      okGroup("对立面", 2),
      { ok: false, query: "", error: "skipped", attempts: 0, skipped: true }
    ]);
    assert.strictEqual(res.status, 200);
    const g3 = res.body.groups[2];
    assert.strictEqual(g3.failed, false);
    assert.strictEqual(g3.skipped, true);
    assert.strictEqual(g3.error_code, "SKIPPED");
    assert.strictEqual(g3.got, null);

    const validated = validateSearchResult(res.body);
    assert.strictEqual(validated.groups[2].skipped, true);
    assert.strictEqual(validated.groups[2].failed, false);
    assert.strictEqual(validated.groups[2].error_code, "SKIPPED");
  });

  await test("validateSearchResult still omits skipped on ordinary groups (legacy deepEqual safety)", () => {
    const out = validateSearchResult({
      items: [],
      groups: [{ query: "996", got: 10, failed: false, error_code: null }]
    });
    assert.deepStrictEqual(out.groups[0], {
      query: "996",
      got: 10,
      failed: false,
      error_code: null
    });
    assert.strictEqual("skipped" in out.groups[0], false);
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
