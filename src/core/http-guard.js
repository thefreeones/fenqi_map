"use strict";

/**
 * HTTP 请求级限流与全局并发排队。
 *
 * 此实现依赖单实例部署：计数与排队都只在本进程内存中。
 * 多副本会各自放行，叠加后仍可能突破知乎侧约 1 QPS 的安全线。
 *
 * 请求级限流挂在 /api/search（12/分、200/时）和 POST /api/snapshot（30/分，独立计数）上。
 * 一次完整分析会打 7–9 次 API（search 1 + extract 5–7 + merge 1），对全部 /api/* 做 10 次/分会把正常链路打断。
 * extract / merge 的滥用靠会话票据约束，这里只做全局并发排队。
 * snapshot 限流不占用 search 额度，避免投毒尝试把正常检索锁死。
 */

const SEARCH_RATE_PER_MIN = 12;
const SEARCH_RATE_PER_HOUR = 200;
const SNAPSHOT_RATE_PER_MIN = 30;
const SEARCH_CONCURRENCY = 1;
const SEARCH_QUEUE_TIMEOUT_MS = 15 * 1000;
const EXTRACT_CONCURRENCY = 6;
const EXTRACT_QUEUE_TIMEOUT_MS = 20 * 1000;
const MERGE_CONCURRENCY = 3;
const MERGE_QUEUE_TIMEOUT_MS = 20 * 1000;
const JANITOR_INTERVAL_MS = 5 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

let nowFn = () => Date.now();

// ip -> number[]  最近一小时内 /api/search 的请求时间戳
const searchHits = new Map();
// ip -> number[]  最近一分钟内 POST /api/snapshot 的请求时间戳
const snapshotHits = new Map();

function currentMs() {
  return nowFn();
}

function clientIp(req) {
  const headers = (req && req.headers) || {};
  const xff = headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0 && String(xff[0]).trim()) {
    return String(xff[0]).split(",")[0].trim();
  }
  const addr = req && req.socket && req.socket.remoteAddress;
  return addr ? String(addr) : "unknown";
}

function pruneHits(arr, now) {
  const cutoff = now - HOUR_MS;
  let i = 0;
  while (i < arr.length && arr[i] <= cutoff) i += 1;
  return i > 0 ? arr.slice(i) : arr;
}

function checkSearchRate(ip, now = currentMs()) {
  const key = ip || "unknown";
  let arr = pruneHits(searchHits.get(key) || [], now);
  const minuteCutoff = now - MINUTE_MS;
  const minuteHits = arr.filter((t) => t > minuteCutoff);
  if (minuteHits.length >= SEARCH_RATE_PER_MIN) {
    const retryAfterSec = Math.max(1, Math.ceil((minuteHits[0] + MINUTE_MS - now) / 1000));
    searchHits.set(key, arr);
    return { ok: false, retryAfterSec };
  }
  if (arr.length >= SEARCH_RATE_PER_HOUR) {
    const retryAfterSec = Math.max(1, Math.ceil((arr[0] + HOUR_MS - now) / 1000));
    searchHits.set(key, arr);
    return { ok: false, retryAfterSec };
  }
  arr.push(now);
  searchHits.set(key, arr);
  return { ok: true };
}

function pruneMinuteHits(arr, now) {
  const cutoff = now - MINUTE_MS;
  let i = 0;
  while (i < arr.length && arr[i] <= cutoff) i += 1;
  return i > 0 ? arr.slice(i) : arr;
}

function checkSnapshotRate(ip, now = currentMs()) {
  const key = ip || "unknown";
  let arr = pruneMinuteHits(snapshotHits.get(key) || [], now);
  if (arr.length >= SNAPSHOT_RATE_PER_MIN) {
    const retryAfterSec = Math.max(1, Math.ceil((arr[0] + MINUTE_MS - now) / 1000));
    snapshotHits.set(key, arr);
    return { ok: false, retryAfterSec };
  }
  arr.push(now);
  snapshotHits.set(key, arr);
  return { ok: true };
}

function cleanupRateLimit(now = currentMs()) {
  for (const [ip, arr] of searchHits.entries()) {
    const next = pruneHits(arr || [], now);
    if (next.length === 0) searchHits.delete(ip);
    else searchHits.set(ip, next);
  }
  for (const [ip, arr] of snapshotHits.entries()) {
    const next = pruneMinuteHits(arr || [], now);
    if (next.length === 0) snapshotHits.delete(ip);
    else snapshotHits.set(ip, next);
  }
}

/**
 * 有上限的并发器：超出的请求排队，超时返回 QUEUED_TIMEOUT。
 */
function createLimiter(limit, timeoutMs) {
  let active = 0;
  const queue = [];

  function pump() {
    while (active < limit && queue.length > 0) {
      const entry = queue.shift();
      if (!entry || entry.settled) continue;
      grant(entry);
    }
  }

  function grant(entry) {
    entry.settled = true;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    active += 1;
    let released = false;
    entry.resolve(function release() {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      pump();
    });
  }

  function acquire() {
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null, settled: false };
      if (active < limit && queue.length === 0) {
        grant(entry);
        return;
      }
      entry.timer = setTimeout(() => {
        if (entry.settled) return;
        entry.settled = true;
        const idx = queue.indexOf(entry);
        if (idx >= 0) queue.splice(idx, 1);
        const err = new Error("QUEUED_TIMEOUT");
        err.code = "QUEUED_TIMEOUT";
        reject(err);
      }, timeoutMs);
      queue.push(entry);
    });
  }

  function debug() {
    return { active, queued: queue.length, limit, timeoutMs };
  }

  return { acquire, debug };
}

const limiters = {
  search: createLimiter(SEARCH_CONCURRENCY, SEARCH_QUEUE_TIMEOUT_MS),
  extract: createLimiter(EXTRACT_CONCURRENCY, EXTRACT_QUEUE_TIMEOUT_MS),
  merge: createLimiter(MERGE_CONCURRENCY, MERGE_QUEUE_TIMEOUT_MS)
};

function routeKind(pathname) {
  if (pathname === "/api/search") return "search";
  if (pathname === "/api/extract") return "extract";
  if (pathname === "/api/merge") return "merge";
  return null;
}

function rateLimitedBody(retryAfterSec) {
  return {
    ok: false,
    error: {
      code: "RATE_LIMITED",
      message: "请求过于频繁，请稍后再试",
      retry_after_sec: retryAfterSec
    }
  };
}

function queuedTimeoutBody() {
  return {
    ok: false,
    error: {
      code: "QUEUED_TIMEOUT",
      message: "服务器繁忙，请稍后重试"
    }
  };
}

/**
 * 在调用 handler 之前执行。静态资源原样放行。
 * 返回 { blocked, status, headers, body, release }。
 * 若未阻塞，调用方必须在请求结束后调用 release()（若有）。
 */
async function guardRequest(req, pathname) {
  const method = String((req && req.method) || "GET").toUpperCase();
  if (pathname === "/api/snapshot" && method === "POST") {
    const decision = checkSnapshotRate(clientIp(req));
    if (!decision.ok) {
      return {
        blocked: true,
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Retry-After": String(decision.retryAfterSec)
        },
        body: rateLimitedBody(decision.retryAfterSec),
        release: null
      };
    }
    return { blocked: false, release: null };
  }

  const kind = routeKind(pathname);
  if (!kind) {
    return { blocked: false, release: null };
  }

  if (kind === "search") {
    const decision = checkSearchRate(clientIp(req));
    if (!decision.ok) {
      return {
        blocked: true,
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Retry-After": String(decision.retryAfterSec)
        },
        body: rateLimitedBody(decision.retryAfterSec),
        release: null
      };
    }
  }

  try {
    const release = await limiters[kind].acquire();
    return { blocked: false, release };
  } catch (err) {
    if (err && err.code === "QUEUED_TIMEOUT") {
      return {
        blocked: true,
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: queuedTimeoutBody(),
        release: null
      };
    }
    throw err;
  }
}

let janitorTimer = null;

function startGuardJanitor() {
  if (janitorTimer) return janitorTimer;
  janitorTimer = setInterval(() => {
    cleanupRateLimit();
  }, JANITOR_INTERVAL_MS);
  if (typeof janitorTimer.unref === "function") janitorTimer.unref();
  return janitorTimer;
}

function stopGuardJanitor() {
  if (janitorTimer) {
    clearInterval(janitorTimer);
    janitorTimer = null;
  }
}

function resetGuardForTests() {
  searchHits.clear();
  snapshotHits.clear();
  nowFn = () => Date.now();
  // 并发器里可能还有未释放的槽或排队项；测试应等请求结束后再 reset。
  // 重新创建 limiter，避免跨测试污染。未释放的旧 release 只会改到被丢弃的旧实例。
  limiters.search = createLimiter(SEARCH_CONCURRENCY, SEARCH_QUEUE_TIMEOUT_MS);
  limiters.extract = createLimiter(EXTRACT_CONCURRENCY, EXTRACT_QUEUE_TIMEOUT_MS);
  limiters.merge = createLimiter(MERGE_CONCURRENCY, MERGE_QUEUE_TIMEOUT_MS);
}

function setNowForTests(ms) {
  nowFn = typeof ms === "function" ? ms : () => ms;
}

module.exports = {
  SEARCH_RATE_PER_MIN,
  SEARCH_RATE_PER_HOUR,
  SNAPSHOT_RATE_PER_MIN,
  SEARCH_CONCURRENCY,
  SEARCH_QUEUE_TIMEOUT_MS,
  EXTRACT_CONCURRENCY,
  EXTRACT_QUEUE_TIMEOUT_MS,
  MERGE_CONCURRENCY,
  MERGE_QUEUE_TIMEOUT_MS,
  clientIp,
  checkSearchRate,
  checkSnapshotRate,
  cleanupRateLimit,
  createLimiter,
  guardRequest,
  startGuardJanitor,
  stopGuardJanitor,
  resetGuardForTests,
  setNowForTests,
  rateLimitedBody,
  queuedTimeoutBody,
  _limiters: limiters
};
