"use strict";

const path = require("path");
const http = require("http");
const assert = require("assert");
const root = path.join(__dirname, "..");

process.env.MOCK = "1";
process.env.TICKET_SECRET = "test-ticket-secret-do-not-use-in-prod";

const guard = require(path.join(root, "src/core/http-guard"));
const { createServer } = require(path.join(root, "server"));

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(() => {
      guard.resetGuardForTests();
    })
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(addr.port);
    });
    server.on("error", reject);
  });
}

function close(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

function request(port, { method = "GET", url = "/", headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: url,
        method,
        headers
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let parsed = raw;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            /* keep raw */
          }
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
        });
      }
    );
    req.on("error", reject);
    if (body != null) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

async function withServer(fn) {
  const server = createServer();
  const port = await listen(server);
  try {
    return await fn(port);
  } finally {
    await close(server);
  }
}

async function run() {
  await test("12/min sliding window: 13th request is rejected before the 13th is recorded", () => {
    const ip = "203.0.113.10";
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 12; i++) {
      guard.setNowForTests(t0 + i);
      const out = guard.checkSearchRate(ip);
      assert.strictEqual(out.ok, true, "request " + (i + 1) + " should pass");
    }
    guard.setNowForTests(t0 + 12);
    const blocked = guard.checkSearchRate(ip);
    assert.strictEqual(blocked.ok, false);
    assert.ok(blocked.retryAfterSec >= 1);
  });

  await test("hour window of 200 is enforced even when minute windows are spaced out", () => {
    const ip = "203.0.113.11";
    const t0 = 1_700_100_000_000;
    let allowed = 0;
    for (let batch = 0; batch < 20; batch++) {
      const base = t0 + batch * 60 * 1000;
      for (let i = 0; i < 12; i++) {
        guard.setNowForTests(base + i);
        const out = guard.checkSearchRate(ip);
        if (out.ok) allowed += 1;
        if (allowed >= 200 && !out.ok) {
          assert.ok(out.retryAfterSec >= 1);
          assert.strictEqual(allowed, 200);
          return;
        }
      }
    }
    assert.strictEqual(allowed, 200, "should allow exactly 200 per hour, got " + allowed);
  });

  await test("different IPs do not share the minute budget", () => {
    const t0 = 1_700_200_000_000;
    guard.setNowForTests(t0);
    for (let i = 0; i < 12; i++) {
      assert.strictEqual(guard.checkSearchRate("203.0.113.12").ok, true);
    }
    assert.strictEqual(guard.checkSearchRate("203.0.113.12").ok, false);
    assert.strictEqual(guard.checkSearchRate("203.0.113.13").ok, true);
  });

  await test("cleanupRateLimit drops stale IPs", () => {
    const t0 = 1_700_300_000_000;
    guard.setNowForTests(t0);
    assert.strictEqual(guard.checkSearchRate("203.0.113.14").ok, true);
    guard.setNowForTests(t0 + 60 * 60 * 1000 + 1);
    guard.cleanupRateLimit();
    // After cleanup the hour window is empty, a new request should be allowed
    assert.strictEqual(guard.checkSearchRate("203.0.113.14").ok, true);
  });

  await test("createLimiter queues overflow and times out with QUEUED_TIMEOUT", async () => {
    const limiter = guard.createLimiter(1, 40);
    const release1 = await limiter.acquire();
    let timedOut = false;
    try {
      await limiter.acquire();
    } catch (err) {
      timedOut = err && err.code === "QUEUED_TIMEOUT";
    }
    release1();
    assert.strictEqual(timedOut, true);
    const release2 = await limiter.acquire();
    release2();
  });

  await test("HTTP: 13th GET /api/search in one minute returns 429 with Retry-After", async () => {
    await withServer(async (port) => {
      let last;
      for (let i = 0; i < 13; i++) {
        last = await request(port, { url: "/api/search?q=" });
      }
      assert.strictEqual(last.status, 429);
      assert.strictEqual(last.body.ok, false);
      assert.strictEqual(last.body.error.code, "RATE_LIMITED");
      assert.ok(last.body.error.retry_after_sec >= 1);
      assert.ok(last.headers["retry-after"]);
      const n = Number.parseInt(last.headers["retry-after"], 10);
      assert.ok(Number.isFinite(n) && n >= 1);
    });
  });

  await test("HTTP: two different x-forwarded-for IPs do not affect each other", async () => {
    await withServer(async (port) => {
      for (let i = 0; i < 12; i++) {
        const res = await request(port, {
          url: "/api/search?q=",
          headers: { "x-forwarded-for": "198.51.100.1" }
        });
        // empty q is 400, but still counted
        assert.ok(res.status === 400 || res.status === 429, "unexpected " + res.status);
        if (i < 12) assert.notStrictEqual(res.status, 429);
      }
      const blocked = await request(port, {
        url: "/api/search?q=",
        headers: { "x-forwarded-for": "198.51.100.1" }
      });
      assert.strictEqual(blocked.status, 429);
      const other = await request(port, {
        url: "/api/search?q=",
        headers: { "x-forwarded-for": "198.51.100.2, 10.0.0.1" }
      });
      assert.strictEqual(other.status, 400);
      assert.notStrictEqual(other.body && other.body.error && other.body.error.code, "RATE_LIMITED");
    });
  });

  await test("HTTP: static resources are not rate limited, 20 reloads all 200", async () => {
    await withServer(async (port) => {
      for (let i = 0; i < 20; i++) {
        const home = await request(port, { url: "/" });
        assert.strictEqual(home.status, 200, "GET / #" + (i + 1));
        const js = await request(port, { url: "/app.js" });
        assert.strictEqual(js.status, 200, "GET /app.js #" + (i + 1));
        const data = await request(port, { url: "/data/questions.json" });
        assert.strictEqual(data.status, 200, "GET /data/questions.json #" + (i + 1));
      }
    });
  });

  await test("HTTP: MOCK=1 one full analysis (search + 4 extract slices + merge) is not interrupted", async () => {
    await withServer(async (port) => {
      const search = await request(port, {
        url: "/api/search?q=" + encodeURIComponent("996 工作制合理吗") + "&depth=fast"
      });
      assert.strictEqual(search.status, 200, JSON.stringify(search.body && search.body.error));
      assert.strictEqual(search.body.ok, true);
      assert.ok(search.body.session_token);
      const items = search.body.items;
      assert.ok(Array.isArray(items) && items.length >= 7);
      const token = search.body.session_token;
      const slices = [];
      for (let i = 0; i < items.length; i += 7) slices.push(items.slice(i, i + 7));
      assert.ok(slices.length >= 1 && slices.length <= 8);

      const extractResults = await Promise.all(
        slices.map((sliceItems) =>
          request(port, {
            method: "POST",
            url: "/api/extract",
            headers: { "Content-Type": "application/json" },
            body: { items: sliceItems, question: "996 工作制合理吗", token }
          })
        )
      );
      for (const res of extractResults) {
        assert.strictEqual(res.status, 200, JSON.stringify(res.body && res.body.error));
        assert.strictEqual(res.body.ok, true);
        assert.ok(Array.isArray(res.body.claims));
      }

      const parts = extractResults.map((res, idx) => ({
        claims: (res.body.claims || []).map((c, i) => ({ ...c, id: "c" + (idx * 20 + i + 1) }))
      }));
      const sources = {};
      for (const it of items) {
        sources[it.id] = { title: it.title, author: it.author, url: it.url, voteup: it.voteup };
      }
      const merge = await request(port, {
        method: "POST",
        url: "/api/merge",
        headers: { "Content-Type": "application/json" },
        body: { parts, question: "996 工作制合理吗", sources, token }
      });
      assert.strictEqual(merge.status, 200, JSON.stringify(merge.body && merge.body.error));
      assert.strictEqual(merge.body.ok, true);
      assert.ok(merge.body.analysis);
    });
  });

  await test("30/min snapshot window: 31st request is rejected before it is recorded", () => {
    const ip = "203.0.113.30";
    const t0 = 1_700_400_000_000;
    for (let i = 0; i < 30; i++) {
      guard.setNowForTests(t0 + i);
      const out = guard.checkSnapshotRate(ip);
      assert.strictEqual(out.ok, true, "snapshot request " + (i + 1) + " should pass");
    }
    guard.setNowForTests(t0 + 30);
    const blocked = guard.checkSnapshotRate(ip);
    assert.strictEqual(blocked.ok, false);
    assert.ok(blocked.retryAfterSec >= 1);
  });

  await test("snapshot rate limit does not consume the search 12/min budget", () => {
    const ip = "203.0.113.31";
    const t0 = 1_700_500_000_000;
    guard.setNowForTests(t0);
    for (let i = 0; i < 30; i++) {
      assert.strictEqual(guard.checkSnapshotRate(ip).ok, true);
    }
    assert.strictEqual(guard.checkSnapshotRate(ip).ok, false);
    for (let i = 0; i < 12; i++) {
      const out = guard.checkSearchRate(ip);
      assert.strictEqual(out.ok, true, "search " + (i + 1) + " should still pass after snapshot flood");
    }
    assert.strictEqual(guard.checkSearchRate(ip).ok, false);
  });

  await test("HTTP: 31st POST /api/snapshot in one minute returns 429 with Retry-After", async () => {
    await withServer(async (port) => {
      let last;
      for (let i = 0; i < 31; i++) {
        last = await request(port, {
          method: "POST",
          url: "/api/snapshot",
          headers: { "Content-Type": "application/json" },
          body: {}
        });
      }
      assert.strictEqual(last.status, 429);
      assert.strictEqual(last.body.ok, false);
      assert.strictEqual(last.body.error.code, "RATE_LIMITED");
      assert.ok(last.body.error.retry_after_sec >= 1);
      assert.ok(last.headers["retry-after"]);
      const n = Number.parseInt(last.headers["retry-after"], 10);
      assert.ok(Number.isFinite(n) && n >= 1);
    });
  });

  await test("HTTP: 30 snapshot POSTs do not rate-limit a subsequent /api/search", async () => {
    await withServer(async (port) => {
      for (let i = 0; i < 30; i++) {
        const res = await request(port, {
          method: "POST",
          url: "/api/snapshot",
          headers: { "Content-Type": "application/json" },
          body: {}
        });
        assert.notStrictEqual(res.status, 429, "snapshot #" + (i + 1) + " should not be rate limited");
      }
      const search = await request(port, {
        url: "/api/search?q=" + encodeURIComponent("996 工作制合理吗") + "&depth=fast"
      });
      assert.strictEqual(search.status, 200, JSON.stringify(search.body && search.body.error));
      assert.notStrictEqual(search.body && search.body.error && search.body.error.code, "RATE_LIMITED");
    });
  });

  await test("clientIp prefers the first x-forwarded-for hop, else socket address", () => {
    assert.strictEqual(
      guard.clientIp({ headers: { "x-forwarded-for": " 203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }),
      "203.0.113.9"
    );
    assert.strictEqual(
      guard.clientIp({ headers: {}, socket: { remoteAddress: "127.0.0.1" } }),
      "127.0.0.1"
    );
  });

  console.log("\nAll", passed, "tests passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
