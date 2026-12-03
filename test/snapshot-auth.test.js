"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");

process.env.MOCK = "1";
process.env.TICKET_SECRET = "test-ticket-secret-do-not-use-in-prod";

const ticket = require(path.join(root, "src/core/session-ticket"));
const snapshots = require(path.join(root, "src/core/result-snapshot"));
const { handler } = require(path.join(root, "handler"));
const { validateAnalysis } = require(path.join(root, "src/core/validate"));

ticket.setTicketSecretForTests(process.env.TICKET_SECRET);

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(() => {
      ticket.resetTicketsForTests();
      ticket.setTicketSecretForTests(process.env.TICKET_SECRET);
      snapshots.resetSnapshotsForTests();
    })
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    });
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

function sampleItems(ids) {
  return ids.map((id) => ({
    id: String(id),
    title: "t" + id,
    text: "正文正文正文正文正文正文正文正文正文",
    url: "https://www.zhihu.com/question/mock-" + id,
    author: "a",
    voteup: 1,
    comments: 0,
    badge: "",
    authority: "0",
    edit_time: 0
  }));
}

function fakeAnalysis(query, extra) {
  return validateAnalysis({
    topic: { query, type: "social", senses: [] },
    topic_status: "contested",
    positions: [],
    cruxes: [],
    consensus: [],
    sources: [],
    ...(extra || {})
  });
}

function analysisText(analysis) {
  return JSON.stringify(analysis || {});
}

async function search996() {
  const res = await callHandler({
    method: "GET",
    pathName: "/api/search",
    query: { q: "996 工作制合理吗", depth: "fast" }
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body && res.body.error));
  assert.strictEqual(res.body.ok, true);
  return res;
}

async function run() {
  await test("P0-1 CSS: #legacy-root is not display:none; child hide and #report-panel rules remain", () => {
    const css = fs.readFileSync(path.join(root, "public/u-line.css"), "utf8");
    assert.ok(
      !/\.u-line\s+#legacy-root\s*\{[^}]*display\s*:\s*none/s.test(css),
      "parent #legacy-root must not be display:none"
    );
    assert.ok(css.includes(".u-line #legacy-root > :not(#report-panel):not(#report-status)"));
    assert.ok(css.includes(".u-line #report-panel:not([hidden])"));
    assert.ok(css.includes(".u-line #report-panel[hidden]"));
  });

  await test("P0-2 MOCK search for AI question returns that topic's analysis, not 996 fixtures", async () => {
    const res = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "AI 会取代程序员吗", depth: "normal" }
    });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body && res.body.error));
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.demo_preset, true);
    assert.ok(res.body.analysis && res.body.analysis.topic);
    const query = String(res.body.analysis.topic.query || "");
    assert.ok(query.includes("AI") || query.includes("程序员"), query);
    const blob = analysisText(res.body.analysis);
    assert.ok(!blob.includes("这是违法，不该接受"), "must not leak 996 stance");
    assert.ok(!blob.includes("996是违法剥削"), "must not leak 996 positions");
    const labels = (res.body.analysis.positions || []).map((p) => String(p.label || "")).join(" ");
    assert.ok(/替代|程序员|岗位/.test(labels), "expected AI-topic stance labels, got: " + labels);
    assert.ok(!res.body.session_token, "demo_preset search should not issue a ticket");
  });

  await test("P0-2 punctuation-normalized AI query still matches the preset, not 996", async () => {
    const res = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "AI会取代程序员吗？", depth: "fast" }
    });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body && res.body.error));
    assert.strictEqual(res.body.demo_preset, true);
    const blob = analysisText(res.body.analysis);
    assert.ok(!blob.includes("996是违法剥削"));
    assert.ok(String(res.body.analysis.topic.query || "").includes("程序员"));
  });

  await test("P0-2 unsupported MOCK query is 409 and does not return 996 analysis", async () => {
    const res = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "水的沸点是多少度", depth: "normal" }
    });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.ok, false);
    assert.strictEqual(res.body.error.code, "DEMO_UNSUPPORTED_QUERY");
    assert.ok(!res.body.analysis);
    assert.ok(!analysisText(res.body).includes("996是违法剥削"));
  });

  await test("P0-2 996 MOCK search still uses fixtures and issues a ticket (no demo_preset)", async () => {
    const res = await search996();
    assert.ok(!res.body.demo_preset);
    assert.ok(Array.isArray(res.body.items) && res.body.items.length >= 7);
    assert.ok(res.body.session_token);
  });

  await test("F1: POST /api/snapshot without token is 403 TOKEN_REQUIRED and writes nothing", async () => {
    const res = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items: [{ id: "1001" }] },
        analysis: fakeAnalysis("996 工作制合理吗")
      }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.error.code, "TOKEN_REQUIRED");
    assert.strictEqual(snapshots.hasKeyForTests("996 工作制合理吗", "fast"), false);
  });

  await test("F1: forged / invalid token is 403 TOKEN_EXPIRED and writes nothing", async () => {
    const searchRes = await search996();
    const tampered = searchRes.body.session_token.slice(0, -2) + (searchRes.body.session_token.endsWith("aa") ? "bb" : "aa");
    const res = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items: (searchRes.body.items || []).slice(0, 1) },
        analysis: fakeAnalysis("996 工作制合理吗"),
        token: tampered
      }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.error.code, "TOKEN_EXPIRED");
    assert.strictEqual(snapshots.hasKeyForTests("996 工作制合理吗", "fast"), false);
  });

  await test("F1: foreign items are 403 ITEMS_MISMATCH, no write, no quota consumed", async () => {
    const searchRes = await search996();
    const token = searchRes.body.session_token;
    const before = ticket.inspectSession(token);
    assert.ok(before);
    const extractLeft = before.extractLeft;
    const mergeLeft = before.mergeLeft;
    const res = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items: sampleItems(["not-from-this-search"]) },
        analysis: fakeAnalysis("996 工作制合理吗"),
        token
      }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.error.code, "ITEMS_MISMATCH");
    assert.strictEqual(snapshots.hasKeyForTests("996 工作制合理吗", "fast"), false);
    const after = ticket.inspectSession(token);
    assert.strictEqual(after.extractLeft, extractLeft);
    assert.strictEqual(after.mergeLeft, mergeLeft);
  });

  await test("F1: ticket for 996 cannot write a snapshot keyed as 房价还会涨吗", async () => {
    const searchRes = await search996();
    const token = searchRes.body.session_token;
    const items = (searchRes.body.items || []).slice(0, 2);
    const res = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "房价还会涨吗",
        depth: "fast",
        search: { items },
        analysis: fakeAnalysis("房价还会涨吗", {
          positions: [{ id: "A", label: "伪造的房价立场", steelman: "这是一条伪造分析。", claims: [] }]
        }),
        token
      }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.error.code, "TICKET_MISMATCH");
    assert.strictEqual(snapshots.hasKeyForTests("房价还会涨吗", "fast"), false);
    assert.strictEqual(snapshots.hasKeyForTests("996 工作制合理吗", "fast"), false);
  });

  await test("F1: valid token + matching items + same question writes; later search hits it", async () => {
    const searchRes = await search996();
    const token = searchRes.body.session_token;
    const items = (searchRes.body.items || []).slice(0, 2);
    const before = ticket.inspectSession(token);
    const analysis = fakeAnalysis("996 工作制合理吗", { topic_status: "contested" });
    const saved = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items, groups: searchRes.body.groups || [] },
        analysis,
        token
      }
    });
    assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
    assert.strictEqual(saved.body.ok, true);
    assert.ok(saved.body.snapshot.id);
    const after = ticket.inspectSession(token);
    assert.strictEqual(after.extractLeft, before.extractLeft, "snapshot write must not consume extract quota");
    assert.strictEqual(after.mergeLeft, before.mergeLeft, "snapshot write must not consume merge quota");

    const hit = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(hit.status, 200);
    assert.ok(hit.body.snapshot);
    assert.strictEqual(hit.body.snapshot.id, saved.body.snapshot.id);
  });

  await test("F1: verifyForSnapshot still works after merge quota is spent", () => {
    const items = sampleItems(["a", "b"]);
    const token = ticket.issue(items, { question: "测试问题", depth: "normal" });
    assert.strictEqual(ticket.consumeMerge(token).ok, true);
    assert.strictEqual(ticket.consumeMerge(token).ok, true);
    const third = ticket.consumeMerge(token);
    assert.strictEqual(third.code, "MERGE_QUOTA_EXCEEDED");
    const gate = ticket.verifyForSnapshot(token, {
      items: items.slice(0, 1),
      question: "测试问题",
      depth: "normal"
    });
    assert.strictEqual(gate.ok, true);
    assert.strictEqual(ticket.inspectSession(token).mergeLeft, 0);
  });

  await test("F3: snapshot hit returns snapshot and no session_token; refresh=1 issues a new ticket", async () => {
    const searchRes = await search996();
    const token = searchRes.body.session_token;
    const items = (searchRes.body.items || []).slice(0, 1);
    const saved = await callHandler({
      method: "POST",
      pathName: "/api/snapshot",
      body: {
        question: "996 工作制合理吗",
        depth: "fast",
        search: { items },
        analysis: fakeAnalysis("996 工作制合理吗", { topic_status: "thin" }),
        token
      }
    });
    assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));

    const hit = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(hit.status, 200);
    assert.ok(hit.body.snapshot, "expected snapshot field");
    assert.strictEqual(hit.body.snapshot.id, saved.body.snapshot.id);
    assert.ok(!hit.body.session_token, "snapshot hit must not issue session_token");

    const refreshed = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast", refresh: "1" }
    });
    assert.strictEqual(refreshed.status, 200);
    assert.strictEqual(refreshed.body.snapshot, undefined);
    assert.ok(refreshed.body.session_token, "refresh=1 should issue a new ticket");
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
