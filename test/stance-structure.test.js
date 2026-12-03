"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");

process.env.MOCK = "1";
process.env.TICKET_SECRET = "test-ticket-secret-do-not-use-in-prod";

const { validateAnalysis, VALID_TOPIC_STATUS } = require(path.join(root, "src/core/validate"));
const snapshots = require(path.join(root, "src/core/result-snapshot"));
const { handler } = require(path.join(root, "handler"));
const ticket = require(path.join(root, "src/core/session-ticket"));

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(() => {
      snapshots.resetSnapshotsForTests();
      ticket.resetTicketsForTests();
      ticket.setTicketSecretForTests(process.env.TICKET_SECRET);
    })
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    });
}

function claim(id, itemId) {
  return {
    id,
    item_id: itemId || "1001",
    text: "劳动法对每月加班时长有明确上限 " + id,
    layer: "L3",
    layer_conf: 0.9,
    layer_reason: "问的是按条文怎么规定，属规则层",
    tier: "primary",
    quote: "每月不得超过三十六小时",
    cross_layer: false,
    l3_kind: "statute"
  };
}

function position(letter, c) {
  return {
    id: letter,
    label: "立场" + letter,
    steelman: "这是立场 " + letter + " 的重建表述，用于构造测试，不是原话。",
    claims: [c]
  };
}

async function callHandler({ method, pathName, query, body }) {
  const event = {
    httpMethod: method,
    path: pathName,
    queryStringParameters: query || {},
    headers: { "content-type": "application/json" },
    body: body === undefined || body === null ? "" : typeof body === "string" ? body : JSON.stringify(body),
    isBase64Encoded: false
  };
  const result = await handler(event, {});
  let parsed = null;
  try {
    parsed = JSON.parse(result.body || "null");
  } catch {
    parsed = result.body;
  }
  return { status: result.statusCode, body: parsed };
}

async function run() {
  await test("VALID_TOPIC_STATUS has the four allowed values", () => {
    assert.deepStrictEqual(
      [...VALID_TOPIC_STATUS].sort(),
      ["contested", "factual", "incoherent", "thin"].sort()
    );
  });

  await test("topic_status is in validateAnalysis return and defaults to contested", () => {
    const out = validateAnalysis({
      topic: { query: "测试问题", type: "social", senses: [] },
      positions: [],
      cruxes: [],
      consensus: [],
      verdict_bar: [],
      sources: []
    });
    assert.ok(Object.prototype.hasOwnProperty.call(out, "topic_status"));
    assert.strictEqual(out.topic_status, "contested");
  });

  await test("topic_status whitelist: valid values pass through, invalid falls back to contested", () => {
    for (const status of ["contested", "factual", "incoherent", "thin"]) {
      const out = validateAnalysis({
        topic: { query: "q", type: "social", senses: [] },
        topic_status: status,
        positions: [],
        cruxes: [],
        consensus: [],
        sources: []
      });
      assert.strictEqual(out.topic_status, status, status + " should pass through");
    }
    for (const bad of ["", "unknown", "CONTESTED", null, 1]) {
      const out = validateAnalysis({
        topic: { query: "q", type: "social", senses: [] },
        topic_status: bad,
        positions: [],
        cruxes: [],
        consensus: [],
        sources: []
      });
      assert.strictEqual(out.topic_status, "contested", JSON.stringify(bad) + " should fall back");
    }
  });

  await test("factual/thin may keep 0–1 or 0–2 positions; contested with 1 position is still cleared", () => {
    const c1 = claim("c1", "1001");
    const c2 = claim("c2", "1002");
    const factual = validateAnalysis(
      {
        topic: { query: "水的沸点是多少度", type: "social", senses: [] },
        topic_status: "factual",
        positions: [position("A", c1)],
        cruxes: [],
        consensus: ["标准气压下沸点是 100℃"],
        sources: []
      },
      { claims: [c1] }
    );
    assert.strictEqual(factual.topic_status, "factual");
    assert.strictEqual(factual.positions.length, 1);

    const thin = validateAnalysis(
      {
        topic: { query: "q", type: "social", senses: [] },
        topic_status: "thin",
        positions: [position("A", c1), position("B", c2)],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1, c2] }
    );
    assert.strictEqual(thin.topic_status, "thin");
    assert.strictEqual(thin.positions.length, 2);

    const contestedOne = validateAnalysis(
      {
        topic: { query: "q", type: "social", senses: [] },
        topic_status: "contested",
        positions: [position("A", c1)],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1] }
    );
    assert.strictEqual(contestedOne.positions.length, 0);
  });

  await test("12 positions are cut to 10, leftover claims go to noise, no 其他簇", () => {
    const letters = "ABCDEFGHIJKL".split("");
    const claims = letters.map((letter, i) => claim("c" + (i + 1), String(1001 + i)));
    const positions = letters.map((letter, i) => position(letter, claims[i]));
    const out = validateAnalysis(
      {
        topic: { query: "构造题", type: "social", senses: [] },
        topic_status: "contested",
        positions,
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims }
    );
    assert.strictEqual(out.positions.length, 10);
    assert.deepStrictEqual(
      out.positions.map((p) => p.id),
      "ABCDEFGHIJ".split("")
    );
    assert.ok(out.positions.every((p) => !String(p.label || "").includes("其他")));
    assert.ok(out.noise.unassigned > 0);
    assert.ok(out.noise_claim_ids.includes("c11"));
    assert.ok(out.noise_claim_ids.includes("c12"));
    assert.ok(!out.noise_claim_ids.includes("c1"));
  });

  await test("meta-stance cluster (phrase + 1 claim) is dropped, its claim goes to noise, coverage recomputed", () => {
    const labels = [
      "违法侵权应依法禁止",
      "市场选择收入匹配需求",
      "恶性竞争全输局面",
      "剥夺自由得不偿失",
      "制度激励监管缺位",
      "996是福报取决于位置"
    ];
    const claims = labels.map((_, i) => claim("c" + (i + 1), String(1001 + i)));
    const positions = labels.map((label, i) => ({
      id: String.fromCharCode(65 + i),
      label,
      steelman: "这是第 " + (i + 1) + " 簇的重建表述，用于构造测试，不是原话。",
      claims: [claims[i]]
    }));

    const out = validateAnalysis(
      {
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
        topic_status: "contested",
        positions,
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims }
    );

    assert.strictEqual(out.positions.length, 5, "meta-stance cluster must be dropped");
    assert.ok(
      !out.positions.some((p) => String(p.label).includes("取决于位置")),
      "filtered label must not survive in positions"
    );
    assert.deepStrictEqual(
      out.positions.map((p) => p.label),
      labels.slice(0, 5),
      "the other five clusters keep their order"
    );
    assert.ok(out.noise_claim_ids.includes("c6"), "filtered claim id must be merged into noise_claim_ids");
    assert.ok(out.noise.claim_ids.includes("c6"), "filtered claim id must appear in noise.claim_ids");
    assert.strictEqual(out.noise.unassigned, 1, "exactly one claim becomes unassigned");
    assert.deepStrictEqual(out.coverage, {
      claims_total: 6,
      assigned: 5,
      unassigned: 1,
      ratio: 0.83
    });
    assert.strictEqual(out.topic_status, "contested", "filtering must not rewrite topic_status");
  });

  await test("conditional stance with >=3 claims survives even when label contains a meta phrase", () => {
    const c1 = claim("c1", "1001");
    const c2 = claim("c2", "1002");
    const c3 = claim("c3", "1003");
    const c4 = claim("c4", "1004");

    // 条件性结论：有明确判据（是否给足加班费），是真实立场，不得过滤
    const conditional = validateAnalysis(
      {
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
        topic_status: "contested",
        positions: [
          {
            id: "A",
            label: "是否合理取决于是否给足加班费",
            steelman: "给足加班费且自愿，则该安排可以接受；否则不接受。",
            claims: [c1, c2, c3]
          },
          position("B", c4)
        ],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1, c2, c3, c4] }
    );
    assert.strictEqual(conditional.positions.length, 2, "conditional stance must be kept");
    assert.ok(
      conditional.positions.some((p) => p.label === "是否合理取决于是否给足加班费"),
      "conditional stance label must survive verbatim"
    );

    // 双条件：短语命中但 claims > 1，同样保留
    const phraseWithThreeClaims = validateAnalysis(
      {
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
        topic_status: "contested",
        positions: [
          {
            id: "A",
            label: "看情况，取决于加班费是否给足",
            steelman: "只要补偿到位且非强制，这种安排就有可接受的空间。",
            claims: [c1, c2, c3]
          },
          position("B", c4)
        ],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1, c2, c3, c4] }
    );
    assert.strictEqual(phraseWithThreeClaims.positions.length, 2);
    assert.strictEqual(phraseWithThreeClaims.noise.unassigned, 0);
  });

  await test("single words 取决于/两面 do not trigger the filter", () => {
    const c1 = claim("c1", "1001");
    const c2 = claim("c2", "1002");
    const out = validateAnalysis(
      {
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
        topic_status: "contested",
        positions: [
          {
            id: "A",
            label: "违法与否取决于合同约定是否明确",
            steelman: "合同明确约定并实际履行时，性质判断才有落点。",
            claims: [c1]
          },
          position("B", c2)
        ],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1, c2] }
    );
    assert.strictEqual(out.positions.length, 2, "bare 取决于 must not be treated as meta-stance");
    assert.strictEqual(out.noise.unassigned, 0);
  });

  await test("after filtering, contested with <2 positions clears positions", () => {
    const c1 = claim("c1", "1001");
    const c2 = claim("c2", "1002");
    const out = validateAnalysis(
      {
        topic: { query: "996 工作制合理吗", type: "social", senses: [] },
        topic_status: "contested",
        positions: [
          position("A", c1),
          {
            id: "B",
            label: "两面都有道理",
            steelman: "两种考虑都成立，要看具体处境。",
            claims: [c2]
          }
        ],
        cruxes: [],
        consensus: [],
        sources: []
      },
      { claims: [c1, c2] }
    );
    assert.strictEqual(out.positions.length, 0, "contested with 1 remaining stance must clear positions");
    assert.ok(out.noise_claim_ids.includes("c2"));
    assert.strictEqual(out.topic_status, "contested");
  });

  await test("snapshot key is sha256(question.trim() + '|' + depth) and ignores item hashes", () => {
    const a = snapshots.makeKey("  996 工作制合理吗  ", "NORMAL");
    const b = snapshots.makeKey("996 工作制合理吗", "normal");
    const c = snapshots.makeKey("996 工作制合理吗", "deep");
    assert.strictEqual(a, b);
    assert.notStrictEqual(a, c);
    assert.strictEqual(a.length, 64);
    const first = snapshots.put({
      question: "996 工作制合理吗",
      depth: "normal",
      search: { items: [{ id: "x" }], groups: [] },
      analysis: { topic: { query: "996 工作制合理吗" }, topic_status: "contested", positions: [], cruxes: [], consensus: [], sources: [] }
    });
    assert.strictEqual(first.ok, true);
    const second = snapshots.put({
      question: "996 工作制合理吗",
      depth: "normal",
      search: { items: [{ id: "y-different" }], groups: [] },
      analysis: { topic: { query: "996 工作制合理吗" }, topic_status: "contested", positions: [], cruxes: [], consensus: [], sources: [] }
    });
    assert.strictEqual(second.ok, true);
    assert.strictEqual(snapshots.sizeForTests(), 1);
    const hit = snapshots.get("996 工作制合理吗", "normal");
    assert.ok(hit);
    assert.strictEqual(hit.id, second.rec.id);
  });

  await test("snapshot miss on different question; TTL expires; LRU evicts oldest of 50", () => {
    const base = {
      topic_status: "contested",
      positions: [],
      cruxes: [],
      consensus: [],
      sources: []
    };
    const saved = snapshots.put({
      question: "问题一",
      depth: "fast",
      search: { items: [], groups: [] },
      analysis: { topic: { query: "问题一" }, ...base }
    });
    assert.ok(saved.ok);
    assert.strictEqual(snapshots.get("问题二", "fast"), null);

    const t0 = 1_800_000_000_000;
    snapshots.setNowForTests(t0);
    snapshots.put({
      question: "会过期",
      depth: "normal",
      search: { items: [], groups: [] },
      analysis: { topic: { query: "会过期" }, ...base }
    });
    snapshots.setNowForTests(t0 + snapshots.SNAPSHOT_TTL_MS + 1);
    assert.strictEqual(snapshots.get("会过期", "normal"), null);

    snapshots.resetSnapshotsForTests();
    snapshots.setNowForTests(t0);
    for (let i = 0; i < 50; i++) {
      const r = snapshots.put({
        question: "题" + i,
        depth: "normal",
        search: { items: [], groups: [] },
        analysis: { topic: { query: "题" + i }, ...base }
      });
      assert.ok(r.ok);
    }
    assert.strictEqual(snapshots.sizeForTests(), 50);
    assert.ok(snapshots.get("题0", "normal")); // bump LRU
    snapshots.put({
      question: "题50",
      depth: "normal",
      search: { items: [], groups: [] },
      analysis: { topic: { query: "题50" }, ...base }
    });
    assert.strictEqual(snapshots.sizeForTests(), 50);
    assert.ok(snapshots.get("题0", "normal"), "most recently used should remain");
    assert.ok(snapshots.get("题50", "normal"));
    assert.strictEqual(snapshots.get("题1", "normal"), null, "oldest unused should be evicted");
  });

  await test("handler: POST /api/snapshot then search hits; different query misses; refresh=1 bypasses", async () => {
    const searchRes = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(searchRes.status, 200);
    assert.ok(searchRes.body.session_token);
    const token = searchRes.body.session_token;
    const items = Array.isArray(searchRes.body.items) ? searchRes.body.items : [];
    assert.ok(items.length >= 1);

    const analysis = validateAnalysis({
      topic: { query: "996 工作制合理吗", type: "social", senses: [] },
      topic_status: "contested",
      positions: [
        position("A", claim("c1", "1001")),
        position("B", claim("c2", "1002"))
      ],
      cruxes: [],
      consensus: [],
      sources: []
    });
    const saved = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items: items.slice(0, 1), groups: [] },
        analysis,
        token
      }
    });
    assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
    assert.strictEqual(saved.body.ok, true);
    assert.ok(saved.body.snapshot.id);

    const hit = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(hit.status, 200);
    assert.ok(hit.body.snapshot, "expected snapshot on second search");
    assert.strictEqual(hit.body.snapshot.id, saved.body.snapshot.id);
    assert.strictEqual(hit.body.snapshot.analysis.topic_status, "contested");
    assert.strictEqual(hit.body.session_token, undefined, "snapshot hit must not issue a session_token");

    const miss = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "另一个问题", depth: "fast" }
    });
    // MOCK only supports preset topics; unsupported returns 409 without snapshot
    assert.ok(!miss.body || !miss.body.snapshot);

    const bypassed = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast", refresh: "1" }
    });
    assert.strictEqual(bypassed.status, 200);
    assert.strictEqual(bypassed.body.snapshot, undefined);
    assert.ok(bypassed.body.session_token, "refresh=1 should issue a new ticket");
    const after = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(after.body && after.body.snapshot, undefined, "refresh=1 should have cleared the snapshot");
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
