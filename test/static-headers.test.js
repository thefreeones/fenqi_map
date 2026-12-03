"use strict";

/**
 * 任务书一：静态资源 gzip 与 Cache-Control 的契约测试。
 * 直接调用 handler（不启服务、不打任何真实接口），MOCK=1。
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
process.env.MOCK = "1";
const { handler } = require(path.join(root, "handler"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

let failed = 0;
function check(name, fn) {
  try {
    const out = fn();
    if (out && typeof out.then === "function") {
      return out.then(
        () => console.log("ok  " + name),
        (err) => {
          failed += 1;
          console.error("not ok  " + name);
          console.error(err && err.stack ? err.stack : err);
        }
      );
    }
    console.log("ok  " + name);
  } catch (err) {
    failed += 1;
    console.error("not ok  " + name);
    console.error(err && err.stack ? err.stack : err);
  }
  return null;
}

function call({ method = "GET", p, headers = {}, body = "" } = {}) {
  return handler(
    {
      httpMethod: method,
      path: p,
      queryStringParameters: {},
      headers,
      body,
      isBase64Encoded: false
    },
    {}
  );
}

function header(res, name) {
  const lower = name.toLowerCase();
  for (const key of Object.keys(res.headers || {})) {
    if (key.toLowerCase() === lower) return res.headers[key];
  }
  return undefined;
}

function wireBytes(res) {
  return res.isBase64Encoded ? Buffer.from(res.body || "", "base64") : Buffer.from(String(res.body || ""), "utf8");
}

function diskBytes(rel) {
  return fs.readFileSync(path.join(root, "public" + rel));
}

const TEXT_ASSETS = [
  { url: "/", file: "/index.html", mime: "text/html; charset=utf-8" },
  { url: "/index.html", file: "/index.html", mime: "text/html; charset=utf-8" },
  { url: "/app.js", file: "/app.js", mime: "application/javascript; charset=utf-8" },
  { url: "/u-line.css", file: "/u-line.css", mime: "text/css; charset=utf-8" },
  { url: "/fonts.css", file: "/fonts.css", mime: "text/css; charset=utf-8" },
  { url: "/ui-behavior.js", file: "/ui-behavior.js", mime: "application/javascript; charset=utf-8" },
  { url: "/crux-consistency.js", file: "/crux-consistency.js", mime: "application/javascript; charset=utf-8" },
  { url: "/extract-resilience.js", file: "/extract-resilience.js", mime: "application/javascript; charset=utf-8" },
  { url: "/data/questions.json", file: "/data/questions.json", mime: "application/json; charset=utf-8" }
];

const FONT_URL = "/fonts/noto-sans-sc/k3kXo84MPvpLmixcA63oeALRLoKI.woff2";

const tasks = [];

tasks.push(
  check("声明 gzip 时文本资产返回 gzip，MIME 不变，解压后与磁盘一致", async () => {
    for (const asset of TEXT_ASSETS) {
      const res = await call({ p: asset.url, headers: { "accept-encoding": "gzip, deflate, br" } });
      assert.equal(res.statusCode, 200, asset.url + " 状态");
      assert.equal(header(res, "Content-Type"), asset.mime, asset.url + " Content-Type");
      assert.equal(header(res, "Content-Encoding"), "gzip", asset.url + " 应有 Content-Encoding: gzip");
      assert.equal(res.isBase64Encoded, true, asset.url + " gzip 体应为 base64");
      const gunzipped = zlib.gunzipSync(Buffer.from(res.body, "base64"));
      assert.ok(gunzipped.equals(diskBytes(asset.file)), asset.url + " 解压后与磁盘不一致");
    }
  })
);

tasks.push(
  check("未声明 gzip 或 identity 时不压缩，正文与磁盘一致", async () => {
    for (const asset of TEXT_ASSETS) {
      for (const headers of [{ "accept-encoding": "identity" }, {}]) {
        const res = await call({ p: asset.url, headers });
        assert.equal(res.statusCode, 200, asset.url);
        assert.equal(header(res, "Content-Encoding"), undefined, asset.url + " 不该带 Content-Encoding");
        assert.equal(res.isBase64Encoded, false, asset.url + " 未压缩应为文本");
        assert.ok(
          Buffer.from(String(res.body), "utf8").equals(diskBytes(asset.file)),
          asset.url + " 正文与磁盘不一致"
        );
      }
    }
  })
);

tasks.push(
  check("gzip 后传输体积明显小于原文（文本合计 < 0.4MB，压缩比 > 4x）", async () => {
    let wire = 0;
    let plain = 0;
    for (const asset of TEXT_ASSETS) {
      const res = await call({ p: asset.url, headers: { "accept-encoding": "gzip" } });
      wire += wireBytes(res).length;
      plain += fs.statSync(path.join(root, "public" + asset.file)).size;
    }
    assert.ok(wire < 400 * 1024, "gzip 合计 " + wire + " 应 < 0.4MB");
    assert.ok(wire * 4 < plain, "压缩比应超过 4x：" + wire + " vs " + plain);
  })
);

tasks.push(
  check("文本与 HTML 使用 no-cache，且带 ETag / Last-Modified / Vary", async () => {
    for (const asset of TEXT_ASSETS) {
      const res = await call({ p: asset.url, headers: { "accept-encoding": "gzip" } });
      assert.equal(header(res, "Cache-Control"), "no-cache", asset.url + " Cache-Control");
      assert.ok(/^"[^"]+"$/.test(String(header(res, "ETag") || "")), asset.url + " ETag 应为强 ETag");
      assert.ok(!Number.isNaN(Date.parse(header(res, "Last-Modified"))), asset.url + " Last-Modified");
      assert.equal(header(res, "Vary"), "Accept-Encoding", asset.url + " Vary");
    }
  })
);

tasks.push(
  check("条件请求命中时返回 304 且无 body，头仍带 Cache-Control / ETag / Vary", async () => {
    const first = await call({ p: "/app.js", headers: { "accept-encoding": "gzip" } });
    const etag = header(first, "ETag");
    const res = await call({ p: "/app.js", headers: { "accept-encoding": "gzip", "if-none-match": etag } });
    assert.equal(res.statusCode, 304);
    assert.equal(res.body, "");
    assert.equal(header(res, "Cache-Control"), "no-cache");
    assert.equal(header(res, "ETag"), etag);
    assert.equal(header(res, "Vary"), "Accept-Encoding");

    const ims = await call({ p: "/app.js", headers: { "if-modified-since": header(first, "Last-Modified") } });
    assert.equal(ims.statusCode, 304, "If-Modified-Since 也应命中 304");

    const stale = await call({ p: "/app.js", headers: { "if-none-match": '"stale-etag"' } });
    assert.equal(stale.statusCode, 200, "ETag 不匹配应回 200");
  })
);

tasks.push(
  check("woff2 字体不压缩、二进制、30 天缓存、MIME 仍是 font/woff2", async () => {
    for (const headers of [{ "accept-encoding": "gzip" }, { "accept-encoding": "gzip, deflate, br" }]) {
      const res = await call({ p: FONT_URL, headers });
      assert.equal(res.statusCode, 200);
      assert.equal(header(res, "Content-Type"), "font/woff2");
      assert.equal(header(res, "Content-Encoding"), undefined, "字体不得 gzip");
      assert.equal(header(res, "Cache-Control"), "public, max-age=2592000");
      assert.equal(res.isBase64Encoded, true);
      const served = Buffer.from(res.body, "base64");
      assert.ok(served.equals(diskBytes(FONT_URL)), "字体字节与磁盘不一致");
      assert.equal(served.slice(0, 4).toString("ascii"), "wOF2", "字体签名必须完好");
    }
  })
);

tasks.push(
  check("小文件（<1KB）不压缩，但仍带 Vary 与 no-cache", async () => {
    const size = fs.statSync(path.join(root, "public/brand/mark.svg")).size;
    assert.ok(size < 1024, "mark.svg 应小于 1KB");
    const res = await call({ p: "/brand/mark.svg", headers: { "accept-encoding": "gzip" } });
    assert.equal(res.statusCode, 200);
    assert.equal(header(res, "Content-Type"), "image/svg+xml");
    assert.equal(header(res, "Content-Encoding"), undefined);
    assert.equal(header(res, "Vary"), "Accept-Encoding");
    assert.equal(header(res, "Cache-Control"), "no-cache");
  })
);

tasks.push(
  check("HEAD 与 GET 头一致（含 Content-Encoding），body 为空", async () => {
    const res = await call({ p: "/app.js", method: "HEAD", headers: { "accept-encoding": "gzip" } });
    assert.equal(res.statusCode, 200);
    assert.equal(header(res, "Content-Encoding"), "gzip");
    assert.equal(res.body, "");
    if (header(res, "Content-Length") !== undefined) {
      assert.equal(Number(header(res, "Content-Length")), 0, "HEAD 不得写未压缩长度");
    }
  })
);

tasks.push(
  check("API 与错误 JSON 一律不 gzip，保持可直接 JSON.parse", async () => {
    const api = await call({
      method: "POST",
      p: "/api/place-view",
      headers: { "accept-encoding": "gzip", "content-type": "application/json" },
      body: JSON.stringify({ question: "996 工作制合理吗", stance: "我支持严格执行工时上限", evidence: "" })
    });
    assert.ok(api.statusCode === 200 || api.statusCode === 400, "place-view 应可用（MOCK）");
    assert.equal(header(api, "Content-Encoding"), undefined, "API 不得 gzip");
    assert.equal(header(api, "Cache-Control"), undefined, "API 不新加 Cache-Control");
    JSON.parse(api.body);

    const notFound = await call({ p: "/api/nope", headers: { "accept-encoding": "gzip" } });
    assert.equal(notFound.statusCode, 404);
    assert.equal(header(notFound, "Content-Encoding"), undefined, "错误体不得 gzip");
    JSON.parse(notFound.body);
  })
);

tasks.push(
  check("gzip 结果按文件版本缓存，重复请求字节一致", async () => {
    const a = await call({ p: "/data/questions.json", headers: { "accept-encoding": "gzip" } });
    const b = await call({ p: "/data/questions.json", headers: { "accept-encoding": "gzip" } });
    const bufA = Buffer.from(a.body, "base64");
    const bufB = Buffer.from(b.body, "base64");
    assert.ok(bufA.equals(bufB), "同一版本两次 gzip 应完全一致");
    assert.ok(zlib.gunzipSync(bufA).equals(diskBytes("/data/questions.json")));
  })
);

tasks.push(
  check("依赖仍为空，且未在 server.js 二次压缩", () => {
    assert.deepEqual(pkg.dependencies, {}, "package.json dependencies 必须仍为 {}");
    const serverSrc = fs.readFileSync(path.join(root, "server.js"), "utf8");
    assert.ok(!/zlib/.test(serverSrc), "server.js 不应引入 zlib / 二次压缩");
    const handlerSrc = fs.readFileSync(path.join(root, "handler.js"), "utf8");
    assert.ok(/require\("zlib"\)/.test(handlerSrc), "gzip 应使用 Node 内置 zlib");
    assert.ok(!/Content-Encoding: gzip[\s\S]{0,40}jsonResponse/.test(handlerSrc));
  })
);

Promise.all(tasks.filter(Boolean)).then(() => {
  if (failed) process.exit(1);
  console.log("static-headers: all passed");
});
