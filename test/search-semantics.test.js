"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
const { validateSearchResult, validateAnalysis } = require(path.join(root, "src/core/validate"));
const { mergeGroupResults, fetchZhihuGroupSafe, search, QUERY_MAX_LEN } = require(path.join(root, "src/core/search"));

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
  await test("validateSearchResult keeps failed/error_code and does not drop got:null groups", () => {
    const out = validateSearchResult({
      items: [],
      groups: [
        { query: "996", got: 10, failed: false, error_code: null },
        { query: "对立面", got: 0, failed: false, error_code: null },
        { query: "换角度", got: null, failed: true, error_code: "RATE_LIMIT" }
      ]
    });
    assert.strictEqual(out.groups.length, 3);
    assert.deepStrictEqual(out.groups[0], {
      query: "996",
      got: 10,
      failed: false,
      error_code: null
    });
    assert.deepStrictEqual(out.groups[1], {
      query: "对立面",
      got: 0,
      failed: false,
      error_code: null
    });
    assert.deepStrictEqual(out.groups[2], {
      query: "换角度",
      got: null,
      failed: true,
      error_code: "RATE_LIMIT"
    });
  });

  await test("validateSearchResult preserves legacy payload semantics without failed field", () => {
    const out = validateSearchResult({
      items: [],
      groups: [
        { query: "996 工作制合理吗", got: 10 },
        { query: "996 工作制合理吗 争议", got: 0 },
        { query: 123, got: 5 }
      ]
    });
    assert.strictEqual(out.groups.length, 2);
    assert.deepStrictEqual(out.groups[0], {
      query: "996 工作制合理吗",
      got: 10,
      failed: false,
      error_code: null
    });
    assert.deepStrictEqual(out.groups[1], {
      query: "996 工作制合理吗 争议",
      got: 0,
      failed: false,
      error_code: null
    });
  });

  await test("mergeGroupResults separates true 0-result group from rate-limit/timeout/upstream failures", () => {
    const res = mergeGroupResults([
      {
        ok: true,
        query: "996",
        rawItems: [
          {
            ContentID: "id_1",
            Title: "标题一",
            ContentText: "正文一",
            Url: "https://www.zhihu.com/question/1/answer/1",
            AuthorName: "答主甲",
            VoteUpCount: 12,
            CommentCount: 3,
            AuthorityLevel: "0",
            EditTime: 1700000000,
            AuthorBadgeText: ""
          }
        ]
      },
      { ok: true, query: "对立面", rawItems: [] },
      { ok: false, query: "换角度", status: 30001, error: "rate limit" },
      { ok: false, query: "超时词", timeout: true, error: "timeout" },
      { ok: false, query: "上游错", status: 502, error: "HTTP 502" }
    ]);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.groups.length, 5);
    assert.deepStrictEqual(res.body.groups[0], {
      query: "996",
      got: 1,
      failed: false,
      error_code: null
    });
    assert.deepStrictEqual(res.body.groups[1], {
      query: "对立面",
      got: 0,
      failed: false,
      error_code: null
    });
    assert.deepStrictEqual(res.body.groups[2], {
      query: "换角度",
      got: null,
      failed: true,
      error_code: "RATE_LIMIT"
    });
    assert.deepStrictEqual(res.body.groups[3], {
      query: "超时词",
      got: null,
      failed: true,
      error_code: "TIMEOUT"
    });
    assert.deepStrictEqual(res.body.groups[4], {
      query: "上游错",
      got: null,
      failed: true,
      error_code: "UPSTREAM_ERROR"
    });
  });

  await test("fetchZhihuGroupSafe retries twice on consecutive 30001 then succeeds on attempt 3", async () => {
    const origFetch = global.fetch;
    const origWarn = console.warn;
    const logs = [];
    let fetchCalls = 0;

    console.warn = (...args) => {
      logs.push(args.join(" "));
    };
    global.fetch = async () => {
      fetchCalls += 1;
      if (fetchCalls <= 2) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: 30001, message: "rate limit exceeded" })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ Data: { Items: [{ ContentID: "c1", Title: "t", ContentText: "x" }] } })
      };
    };

    try {
      const secret = "TEST_DO_NOT_LOG_SECRET_999";
      const t0 = Date.now();
      const out = await fetchZhihuGroupSafe("996加班", secret);
      const elapsed = Date.now() - t0;

      assert.strictEqual(fetchCalls, 3);
      assert.strictEqual(out.ok, true);
      assert.strictEqual(out.retried, true);
      assert.strictEqual(out.attempts, 3);
      assert.ok(elapsed >= 4200, `expected backoff >= 4200ms, got ${elapsed}ms`);
      assert.ok(logs.some((l) => l.includes("[search] 30001 重试 1/2 query=996加班")));
      assert.ok(logs.some((l) => l.includes("[search] 30001 重试 2/2 query=996加班")));
      assert.ok(logs.every((l) => !l.includes(secret)));
    } finally {
      global.fetch = origFetch;
      console.warn = origWarn;
    }
  });

  await test("fetchZhihuGroupSafe does not retry 20001 auth error and logs group failure without secret", async () => {
    const origFetch = global.fetch;
    const origWarn = console.warn;
    const logs = [];
    let fetchCalls = 0;

    console.warn = (...args) => {
      logs.push(args.join(" "));
    };
    global.fetch = async () => {
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 20001, message: "invalid secret" })
      };
    };

    try {
      const secret = "SECRET_NEVER_LEAK";
      const out = await fetchZhihuGroupSafe("测试词", secret);
      assert.strictEqual(fetchCalls, 1);
      assert.strictEqual(out.ok, false);
      assert.strictEqual(out.attempts, 1);
      assert.ok(logs.some((l) => l.includes("[search] 组失败 query=测试词 code=UPSTREAM_ERROR attempts=1")));
      assert.ok(logs.every((l) => !l.includes(secret)));
    } finally {
      global.fetch = origFetch;
      console.warn = origWarn;
    }
  });

  await test("validateAnalysis default sample_meta.note no longer contains group count placeholder", () => {
    const out = validateAnalysis({
      topic: { query: "测试问题", type: "social", senses: [] },
      positions: [],
      cruxes: [],
      consensus: [],
      verdict_bar: [],
      sources: []
    });
    assert.strictEqual(
      out.sample_meta.note,
      "知乎站内检索结果，按相关度排序，非随机抽样；本次分析仅针对这些选取材料"
    );
    assert.ok(!out.sample_meta.note.includes("组关键词"));
  });

  await test("empty query still returns 400 INVALID_QUERY", async () => {
    const prev = process.env.MOCK;
    process.env.MOCK = "1";
    try {
      const res = await search({ q: "   " });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body && res.body.error && res.body.error.code, "INVALID_QUERY");
    } finally {
      process.env.MOCK = prev;
    }
  });

  await test("over-long query returns 400 INVALID_QUERY without calling upstream", async () => {
    assert.strictEqual(QUERY_MAX_LEN, 300);
    const prev = process.env.MOCK;
    process.env.MOCK = "1";
    try {
      const res = await search({ q: "问".repeat(QUERY_MAX_LEN + 1) });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.body && res.body.error && res.body.error.code, "INVALID_QUERY");
      assert.ok(String(res.body.error.message).includes("过长"));
      const ok = await search({ q: "996 工作制合理吗" });
      assert.strictEqual(ok.status, 200);
    } finally {
      process.env.MOCK = prev;
    }
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
