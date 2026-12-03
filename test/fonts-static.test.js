"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
process.env.MOCK = "1";
const { handler } = require(path.join(root, "handler"));

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log("ok  " + name);
  } catch (err) {
    failed += 1;
    console.error("not ok  " + name);
    console.error(err && err.stack ? err.stack : err);
  }
}

function woff2Ok(buf, label) {
  assert.ok(Buffer.isBuffer(buf) && buf.length > 100, label + " 不是有效二进制");
  assert.equal(buf.slice(0, 4).toString("ascii"), "wOF2", label + " 签名不是 wOF2");
  const declared = buf.readUInt32BE(8);
  assert.equal(declared, buf.length, label + " 文件头声明长度与实际大小不符: " + declared + " vs " + buf.length);
}

const latinSans = "public/fonts/noto-sans-sc/k3kXo84MPvpLmixcA63oeALRLoKI.woff2";
const latinSerif = "public/fonts/noto-serif-sc/H4chBXePl9DZ0Xe7gG9cyOj7kqGWbg.woff2";

check("官方分片字体可解析，头长度一致", () => {
  const dirSans = path.join(root, "public/fonts/noto-sans-sc");
  const dirSerif = path.join(root, "public/fonts/noto-serif-sc");
  const sans = fs.readdirSync(dirSans).filter((n) => n.endsWith(".woff2"));
  const serif = fs.readdirSync(dirSerif).filter((n) => n.endsWith(".woff2"));
  assert.equal(sans.length, 101);
  assert.equal(serif.length, 101);
  let massFffd = 0;
  for (const rel of [latinSans, latinSerif]) {
    woff2Ok(fs.readFileSync(path.join(root, rel)), rel);
  }
  const all = sans.map((n) => path.join(dirSans, n)).concat(serif.map((n) => path.join(dirSerif, n)));
  for (const fp of all) {
    const buf = fs.readFileSync(fp);
    woff2Ok(buf, path.basename(fp));
    let n = 0;
    for (let i = 0; i < buf.length - 2; i++) {
      if (buf[i] === 0xef && buf[i + 1] === 0xbf && buf[i + 2] === 0xbd) n += 1;
    }
    // Official brotli streams may contain incidental EF BF BD; UTF-8
    // round-trip corruption injects many. Only mass replacements fail.
    if (n >= 20) massFffd += 1;
  }
  assert.equal(massFffd, 0, "有文件出现大量 EF BF BD，可能被当文本做了 UTF-8 往返");
});

check("file(1) 识别为 woff2", () => {
  const fileOut = spawnSync("file", [
    path.join(root, latinSans),
    path.join(root, latinSerif)
  ], { encoding: "utf8" });
  assert.equal(fileOut.status, 0);
  assert.ok(/Web Open Font Format \(Version 2\)/.test(fileOut.stdout));
  console.log(fileOut.stdout.trim());
});

async function main() {
  try {
    const rel = "/fonts/noto-sans-sc/k3kXo84MPvpLmixcA63oeALRLoKI.woff2";
    const result = await handler({
      httpMethod: "GET",
      path: rel,
      queryStringParameters: {},
      headers: {},
      body: "",
      isBase64Encoded: false
    }, {});
    assert.equal(result.statusCode, 200);
    const ct = String((result.headers && result.headers["Content-Type"]) || "");
    assert.equal(ct, "font/woff2");
    assert.equal(result.isBase64Encoded, true);
    // 字体已经是压缩格式，不得再套 Content-Encoding: gzip
    assert.equal(result.headers && result.headers["Content-Encoding"], undefined, "woff2 不得 gzip");
    assert.equal(result.headers && result.headers["Cache-Control"], "public, max-age=2592000");
    const disk = fs.readFileSync(path.join(root, "public" + rel));
    const served = Buffer.from(result.body, "base64");
    assert.ok(served.equals(disk), "响应体与磁盘字体不一致（可能被当 utf8 读坏）");
    woff2Ok(served, "served " + rel);
    console.log("ok  handler 以 font/woff2 二进制输出，不再按 UTF-8 文本读取");
  } catch (err) {
    failed += 1;
    console.error("not ok  handler 以 font/woff2 二进制输出，不再按 UTF-8 文本读取");
    console.error(err && err.stack ? err.stack : err);
  }
  if (failed) process.exit(1);
  console.log("fonts-static: all passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
