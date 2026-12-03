"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { search } = require("./src/core/search");
const { extract } = require("./src/core/extract");
const { merge } = require("./src/core/merge");
const { placeView } = require("./src/core/place-view");
const ticket = require("./src/core/session-ticket");
const snapshots = require("./src/core/result-snapshot");
const { attachTopicLibraryFacts, listTopicLibraryFacts } = require("./src/core/preset-lock");

const PUBLIC_DIR = path.resolve(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf"
};

/* ------------------------------------------------------------------
 * 静态资源响应头：gzip 与缓存
 *
 * 约束（不要随手改）：
 * 1. 只作用于 serveStatic 的成功响应（200/304），/api/* 的 JSON 一律不压。
 * 2. 已经是压缩格式的字体/图片不再 gzip，否则文件头会坏。
 * 3. 文件名没有内容哈希，所以文本资产一律 no-cache + ETag，允许 304；
 *    只有路径稳定的字体分片给 30 天缓存，且不加 immutable。
 * 4. gzip 结果按 绝对路径 + mtimeMs + size 缓存在内存里，不落盘、不加依赖。
 * ------------------------------------------------------------------ */

// 小于这个字节数不压：request/response 头与压缩开销不划算（如 /brand/mark.svg）
const GZIP_MIN_BYTES = 1024;
// 这些 MIME 基部名属于“可压缩文本”
const COMPRESSIBLE_MIME = new Set([
  "text/html",
  "text/css",
  "text/javascript",
  "application/javascript",
  "application/json",
  "image/svg+xml"
]);
// 已经是压缩/二进制格式，永不再压
const NEVER_COMPRESS_EXT = new Set([".woff", ".woff2", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".ico"]);
const FONT_EXT = new Set([".woff", ".woff2", ".ttf", ".otf"]);
// 路径稳定、很少原地替换的字体分片：30 天，不加 immutable
const FONT_CACHE_CONTROL = "public, max-age=2592000";
// 无内容哈希、随提交更新的入口与文本资产：每次用前再验证
const ASSET_CACHE_CONTROL = "no-cache";
const GZIP_CACHE_LIMIT = 64;

const gzipCache = new Map();

function headerValue(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== lower) continue;
    const value = headers[key];
    if (Array.isArray(value)) return value.join(",");
    return value == null ? "" : String(value);
  }
  return "";
}

/** 解析 Accept-Encoding，只看 gzip（含 `*` 通配），支持 q=0 拒绝。 */
function acceptsGzip(headers) {
  const raw = headerValue(headers, "accept-encoding").toLowerCase();
  if (!raw) return false;
  let gzipQ = -1;
  let starQ = -1;
  for (const part of raw.split(",")) {
    const segs = part.split(";").map((s) => s.trim());
    const token = segs[0];
    if (!token) continue;
    let q = 1;
    for (let i = 1; i < segs.length; i += 1) {
      const m = /^q\s*=\s*([0-9.]+)$/.exec(segs[i]);
      if (m) q = Number(m[1]);
    }
    if (token === "gzip") gzipQ = q;
    else if (token === "*") starQ = q;
  }
  if (gzipQ >= 0) return gzipQ > 0;
  return starQ > 0;
}

/** 强 ETag：由 mtime + size 派生，同一版本稳定，换文件即变。 */
function buildEtag(stat) {
  const digest = crypto
    .createHash("sha1")
    .update(`${Math.round(stat.mtimeMs)}:${stat.size}`)
    .digest("hex")
    .slice(0, 32);
  return `"${digest}"`;
}

function etagMatches(ifNoneMatch, etag) {
  const raw = String(ifNoneMatch || "").trim();
  if (!raw) return false;
  if (raw === "*") return true;
  return raw
    .split(",")
    .map((s) => s.trim().replace(/^W\//, ""))
    .some((s) => s === etag);
}

/** 只做缓存协商，不涉压缩：命中则 304，body 为空。 */
function isNotModified(reqHeaders, etag, mtimeMs) {
  const inm = headerValue(reqHeaders, "if-none-match");
  if (inm) return etagMatches(inm, etag);
  const ims = headerValue(reqHeaders, "if-modified-since");
  if (!ims) return false;
  const since = Date.parse(ims);
  if (!Number.isFinite(since)) return false;
  return Math.floor(mtimeMs / 1000) <= Math.floor(since / 1000);
}

/** 内存缓存 gzip 结果，按 绝对路径 + mtimeMs + size 命中；进程重启重建。 */
function gzipOnce(absolutePath, stat, raw) {
  const key = `${Math.round(stat.mtimeMs)}:${stat.size}`;
  const hit = gzipCache.get(absolutePath);
  if (hit && hit.key === key) return hit.buf;
  const buf = zlib.gzipSync(raw, { level: zlib.constants.Z_DEFAULT_COMPRESSION });
  gzipCache.set(absolutePath, { key, buf });
  if (gzipCache.size > GZIP_CACHE_LIMIT) {
    const oldest = gzipCache.keys().next();
    if (!oldest.done) gzipCache.delete(oldest.value);
  }
  return buf;
}

function staticCacheControl(ext) {
  if (FONT_EXT.has(ext)) return FONT_CACHE_CONTROL;
  return ASSET_CACHE_CONTROL;
}

function isCompressibleMime(contentType) {
  const base = String(contentType || "").split(";")[0].trim().toLowerCase();
  return COMPRESSIBLE_MIME.has(base);
}

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8"
    },
    isBase64Encoded: false,
    body: JSON.stringify(payload)
  };
}

function parseQuery(event, rawPath) {
  if (event && event.queryStringParameters && typeof event.queryStringParameters === "object") {
    return event.queryStringParameters;
  }
  if (event && event.queryParameters && typeof event.queryParameters === "object") {
    return event.queryParameters;
  }
  if (event && typeof event.rawQueryString === "string" && event.rawQueryString) {
    return Object.fromEntries(new URLSearchParams(event.rawQueryString));
  }
  const qIdx = rawPath.indexOf("?");
  if (qIdx >= 0) {
    return Object.fromEntries(new URLSearchParams(rawPath.slice(qIdx + 1)));
  }
  return {};
}

function parseJsonBody(event) {
  if (!event || event.body === undefined || event.body === null || event.body === "") {
    return { ok: true, data: {} };
  }
  if (typeof event.body === "object" && !Buffer.isBuffer(event.body)) {
    return { ok: true, data: event.body };
  }
  try {
    let text;
    if (Buffer.isBuffer(event.body)) {
      text = event.body.toString("utf8");
    } else if (event.isBase64Encoded) {
      text = Buffer.from(String(event.body), "base64").toString("utf8");
    } else {
      text = String(event.body);
    }
    if (!text.trim()) return { ok: true, data: {} };
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, error: "请求体不是合法 JSON" };
  }
}

function normalizeRequest(event) {
  const method = String(
    (event && (event.httpMethod || (event.requestContext && event.requestContext.http && event.requestContext.http.method))) ||
      "GET"
  ).toUpperCase();

  const rawPath = String((event && (event.rawPath || event.path)) || "/");
  const pathOnly = rawPath.split("?")[0] || "/";
  const query = parseQuery(event, rawPath);

  return { method, pathOnly, query };
}

function serveStatic(urlPath, reqHeaders) {
  let reqPath = urlPath === "/" ? "/index.html" : urlPath;
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch {
    return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "非法路径编码" } });
  }

  const relativePath = reqPath.replace(/^\/+/, "");
  const resolved = path.resolve(PUBLIC_DIR, relativePath);
  const rel = path.relative(PUBLIC_DIR, resolved);

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return jsonResponse(403, { ok: false, error: { code: "FORBIDDEN", message: "禁止访问" } });
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return jsonResponse(404, { ok: false, error: { code: "NOT_FOUND", message: "资源不存在" } });
  }
  if (!stat.isFile()) {
    return jsonResponse(404, { ok: false, error: { code: "NOT_FOUND", message: "文件不存在" } });
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isBinary = ext === ".png" || ext === ".jpg" || ext === ".jpeg" || ext === ".ico"
    || ext === ".woff" || ext === ".woff2" || ext === ".ttf" || ext === ".otf";
  const compressible = isCompressibleMime(contentType) && !NEVER_COMPRESS_EXT.has(ext);

  const etag = buildEtag(stat);
  const lastModified = new Date(stat.mtimeMs).toUTCString();
  const cacheControl = staticCacheControl(ext);

  if (isNotModified(reqHeaders, etag, stat.mtimeMs)) {
    const h304 = {
      "Cache-Control": cacheControl,
      ETag: etag,
      "Last-Modified": lastModified
    };
    if (compressible) h304.Vary = "Accept-Encoding";
    return { statusCode: 304, headers: h304, isBase64Encoded: false, body: "" };
  }

  const headers = {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    ETag: etag,
    "Last-Modified": lastModified
  };
  if (compressible) headers.Vary = "Accept-Encoding";

  if (isBinary) {
    return {
      statusCode: 200,
      headers,
      isBase64Encoded: true,
      body: fs.readFileSync(resolved).toString("base64")
    };
  }

  const raw = fs.readFileSync(resolved);
  if (compressible && raw.length >= GZIP_MIN_BYTES && acceptsGzip(reqHeaders)) {
    const gz = gzipOnce(resolved, stat, raw);
    headers["Content-Encoding"] = "gzip";
    return {
      statusCode: 200,
      headers,
      isBase64Encoded: true,
      body: gz.toString("base64")
    };
  }

  return {
    statusCode: 200,
    headers,
    isBase64Encoded: false,
    body: raw.toString("utf8")
  };
}

/**
 * Serverless 与本地 HTTP 共用统一入口。
 */
async function handler(event, _context) {
  const { method, pathOnly, query } = normalizeRequest(event);

  if (pathOnly === "/api/search") {
    if (method !== "GET") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 GET" } });
    }
    const res = await search({ q: query.q || "", depth: query.depth });
    if (res.status === 200 && res.body && res.body.ok === true) {
      if (res.body.analysis && typeof res.body.analysis === "object") {
        res.body.analysis = attachTopicLibraryFacts(res.body.analysis, query.q || "");
      }
      const bypassSnapshot = query.refresh === "1" || query.bypass_snapshot === "1";
      if (bypassSnapshot) {
        snapshots.remove(query.q || "", query.depth);
      } else {
        const hit = snapshots.get(query.q || "", query.depth);
        if (hit) {
          res.body.snapshot = snapshots.toClientField(hit);
          // 快照命中后前端跳过 extract/merge，不再签发票据
          return jsonResponse(res.status, res.body);
        }
      }
      if (!res.body.demo_preset) {
        res.body.session_token = ticket.issue(res.body.items || [], {
          question: query.q || "",
          depth: query.depth
        });
      }
    }
    return jsonResponse(res.status, res.body);
  }

  if (pathOnly === "/api/extract") {
    if (method !== "POST") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 POST" } });
    }
    const parsed = parseJsonBody(event);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, error: { code: "INVALID_JSON", message: parsed.error } });
    }
    const gate = ticket.consumeExtract(parsed.data && parsed.data.token, parsed.data && parsed.data.items);
    if (!gate.ok) {
      return jsonResponse(gate.status, { ok: false, error: { code: gate.code, message: gate.message } });
    }
    const res = await extract(parsed.data);
    return jsonResponse(res.status, res.body);
  }

  if (pathOnly === "/api/merge") {
    if (method !== "POST") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 POST" } });
    }
    const parsed = parseJsonBody(event);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, error: { code: "INVALID_JSON", message: parsed.error } });
    }
    const gate = ticket.consumeMerge(parsed.data && parsed.data.token);
    if (!gate.ok) {
      return jsonResponse(gate.status, { ok: false, error: { code: gate.code, message: gate.message } });
    }
    try {
      const res = await merge(parsed.data);
      return jsonResponse(res.status, res.body);
    } catch (err) {
      console.error(
        `[merge] throw name=${(err && err.name) || "Error"} message=${String((err && err.message) || err).slice(0, 200)}`
      );
      return jsonResponse(500, { ok: false, error: { code: "MERGE_EXCEPTION", message: "合并阶段内部异常" } });
    }
  }

  if (pathOnly === "/api/place-view") {
    if (method !== "POST") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 POST" } });
    }
    const parsed = parseJsonBody(event);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, error: { code: "INVALID_JSON", message: parsed.error } });
    }
    try {
      const res = await placeView(parsed.data);
      return jsonResponse(res.status, res.body);
    } catch (err) {
      console.error(
        `[place-view] throw name=${(err && err.name) || "Error"} message=${String((err && err.message) || err).slice(0, 200)}`
      );
      return jsonResponse(500, { ok: false, error: { code: "PLACE_VIEW_EXCEPTION", message: "看法分类内部异常" } });
    }
  }

  if (pathOnly === "/api/snapshot") {
    if (method !== "POST") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 POST" } });
    }
    const parsed = parseJsonBody(event);
    if (!parsed.ok) {
      return jsonResponse(400, { ok: false, error: { code: "INVALID_JSON", message: parsed.error } });
    }
    const data = parsed.data || {};
    const searchObj = data.search && typeof data.search === "object" ? data.search : {};
    const gate = ticket.verifyForSnapshot(data.token, {
      items: searchObj.items,
      question: data.question,
      depth: data.depth
    });
    if (!gate.ok) {
      return jsonResponse(gate.status, { ok: false, error: { code: gate.code, message: gate.message } });
    }
    const saved = snapshots.put({
      question: data.question,
      depth: data.depth,
      search: data.search,
      analysis: data.analysis
    });
    if (!saved.ok) {
      return jsonResponse(saved.status, { ok: false, error: { code: saved.code, message: saved.message } });
    }
    return jsonResponse(200, {
      ok: true,
      snapshot: {
        id: saved.rec.id,
        created_at: new Date(saved.rec.createdAt).toISOString()
      }
    });
  }

  if (pathOnly === "/api/topic-library-facts") {
    if (method !== "GET") {
      return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 GET" } });
    }
    const q = String((query && query.q) || "");
    return jsonResponse(200, {
      ok: true,
      query: q,
      facts: listTopicLibraryFacts(q)
    });
  }

  if (pathOnly.startsWith("/api/")) {
    return jsonResponse(404, { ok: false, error: { code: "NOT_FOUND", message: "接口不存在" } });
  }

  if (method !== "GET" && method !== "HEAD") {
    return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "仅支持 GET" } });
  }

  const staticRes = serveStatic(pathOnly, event && event.headers);
  if (method === "HEAD") {
    return { ...staticRes, body: "" };
  }
  return staticRes;
}

module.exports = {
  handler
};
