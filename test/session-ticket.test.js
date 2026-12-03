"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");

process.env.MOCK = "1";
process.env.TICKET_SECRET = "test-ticket-secret-do-not-use-in-prod";

const ticket = require(path.join(root, "src/core/session-ticket"));
const { handler } = require(path.join(root, "handler"));

ticket.setTicketSecretForTests(process.env.TICKET_SECRET);

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(() => {
      ticket.resetTicketsForTests();
      ticket.setTicketSecretForTests(process.env.TICKET_SECRET);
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
  return { status: result.statusCode, body: parsed, headers: result.headers };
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

async function run() {
  await test("issue then consumeExtract accepts a slice of the same items", () => {
    const items = sampleItems(["a", "b", "c", "d"]);
    const token = ticket.issue(items);
    const slice = ticket.consumeExtract(token, items.slice(0, 2));
    assert.strictEqual(slice.ok, true);
    const rec = ticket.inspectSession(token);
    assert.strictEqual(rec.extractLeft, 7);
  });

  await test("missing token is TOKEN_REQUIRED", () => {
    const out = ticket.consumeExtract("", sampleItems(["a"]));
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 403);
    assert.strictEqual(out.code, "TOKEN_REQUIRED");
  });

  await test("forged signature is TOKEN_INVALID", () => {
    const token = ticket.issue(sampleItems(["a", "b"]));
    const tampered = token.slice(0, -2) + (token.endsWith("aa") ? "bb" : "aa");
    const out = ticket.consumeExtract(tampered, sampleItems(["a"]));
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 403);
    assert.strictEqual(out.code, "TOKEN_INVALID");
  });

  await test("expired token is TOKEN_EXPIRED", () => {
    const items = sampleItems(["a"]);
    const token = ticket.issue(items);
    ticket.setNowForTests(Date.now() + (ticket.TOKEN_TTL_SEC + 1) * 1000);
    const out = ticket.consumeExtract(token, items);
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 403);
    assert.strictEqual(out.code, "TOKEN_EXPIRED");
  });

  await test("foreign items are ITEMS_MISMATCH and do not consume quota", () => {
    const token = ticket.issue(sampleItems(["a", "b"]));
    const out = ticket.consumeExtract(token, sampleItems(["x"]));
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 403);
    assert.strictEqual(out.code, "ITEMS_MISMATCH");
    assert.strictEqual(ticket.inspectSession(token).extractLeft, 8);
  });

  await test("9th extract on the same ticket is EXTRACT_QUOTA_EXCEEDED after 8 successes", () => {
    const items = sampleItems(["a", "b", "c"]);
    const token = ticket.issue(items);
    for (let i = 0; i < 8; i++) {
      const out = ticket.consumeExtract(token, items.slice(0, 1));
      assert.strictEqual(out.ok, true, "expected extract " + (i + 1) + " to succeed");
    }
    const ninth = ticket.consumeExtract(token, items.slice(0, 1));
    assert.strictEqual(ninth.ok, false);
    assert.strictEqual(ninth.status, 429);
    assert.strictEqual(ninth.code, "EXTRACT_QUOTA_EXCEEDED");
  });

  await test("merge quota is 2 then MERGE_QUOTA_EXCEEDED; merge does not require items", () => {
    const token = ticket.issue(sampleItems(["a"]));
    assert.strictEqual(ticket.consumeMerge(token).ok, true);
    assert.strictEqual(ticket.consumeMerge(token).ok, true);
    const third = ticket.consumeMerge(token);
    assert.strictEqual(third.ok, false);
    assert.strictEqual(third.status, 429);
    assert.strictEqual(third.code, "MERGE_QUOTA_EXCEEDED");
  });

  await test("handler: POST /api/extract without token returns 403 TOKEN_REQUIRED", async () => {
    const res = await callHandler({
      method: "POST",
      pathName: "/api/extract",
      body: { items: sampleItems(["1001"]), question: "996 工作制合理吗" }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.ok, false);
    assert.strictEqual(res.body.error.code, "TOKEN_REQUIRED");
  });

  await test("handler: token from search A cannot extract another batch of items", async () => {
    const searchRes = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.body.ok, true);
    assert.ok(searchRes.body.session_token);
    const res = await callHandler({
      method: "POST",
      pathName: "/api/extract",
      body: {
        token: searchRes.body.session_token,
        items: sampleItems(["not-from-this-search"]),
        question: "996 工作制合理吗"
      }
    });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.error.code, "ITEMS_MISMATCH");
  });

  await test("handler: same token can extract a slice 8 times, 9th is 429", async () => {
    const searchRes = await callHandler({
      method: "GET",
      pathName: "/api/search",
      query: { q: "996 工作制合理吗", depth: "fast" }
    });
    assert.strictEqual(searchRes.status, 200);
    const token = searchRes.body.session_token;
    const slice = (searchRes.body.items || []).slice(0, 2);
    assert.ok(slice.length >= 1);
    for (let i = 0; i < 8; i++) {
      const res = await callHandler({
        method: "POST",
        pathName: "/api/extract",
        body: { token, items: slice, question: "996 工作制合理吗" }
      });
      assert.strictEqual(res.status, 200, "extract " + (i + 1) + " should be 200, got " + res.status + " " + JSON.stringify(res.body && res.body.error));
      assert.strictEqual(res.body.ok, true);
    }
    const ninth = await callHandler({
      method: "POST",
      pathName: "/api/extract",
      body: { token, items: slice, question: "996 工作制合理吗" }
    });
    assert.strictEqual(ninth.status, 429);
    assert.strictEqual(ninth.body.error.code, "EXTRACT_QUOTA_EXCEEDED");
  });

  await test("cleanupExpiredTickets drops expired sessions", () => {
    const token = ticket.issue(sampleItems(["a"]));
    assert.ok(ticket.inspectSession(token));
    ticket.setNowForTests(Date.now() + (ticket.TOKEN_TTL_SEC + 5) * 1000);
    ticket.cleanupExpiredTickets();
    assert.strictEqual(ticket.inspectSession(token), null);
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
