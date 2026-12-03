"use strict";

const http = require("http");
const { handler } = require("./handler");
const { getEnv, logEnvStartup } = require("./src/core/env");
const { guardRequest, startGuardJanitor } = require("./src/core/http-guard");
const { initTicketSecret, startTicketJanitor } = require("./src/core/session-ticket");
const { startSnapshotJanitor } = require("./src/core/result-snapshot");

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("BODY_TOO_LARGE"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    let releaseGuard = null;
    try {
      const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      // 限流与并发排队放在 handler 之前：handler 也供 serverless 复用，
      // 进程级状态不应进入那条路径。静态资源不计数、不排队。
      const guard = await guardRequest(req, urlObj.pathname);
      if (guard.blocked) {
        res.writeHead(guard.status, guard.headers);
        res.end(JSON.stringify(guard.body));
        return;
      }
      releaseGuard = guard.release;

      const body = await readRequestBody(req);
      const event = {
        httpMethod: req.method,
        path: urlObj.pathname,
        queryStringParameters: Object.fromEntries(urlObj.searchParams.entries()),
        headers: req.headers,
        body,
        isBase64Encoded: false
      };

      const result = await handler(event, {});
      const headers = result.headers || { "Content-Type": "application/json; charset=utf-8" };
      res.writeHead(result.statusCode || 200, headers);

      if (result.isBase64Encoded && typeof result.body === "string") {
        res.end(Buffer.from(result.body, "base64"));
      } else {
        res.end(result.body || "");
      }
    } catch (err) {
      const isTooLarge = err && err.message === "BODY_TOO_LARGE";
      const status = isTooLarge ? 413 : 500;
      const code = isTooLarge ? "BODY_TOO_LARGE" : "INTERNAL_ERROR";
      const message = isTooLarge ? "请求体过大" : "服务端内部错误";
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: { code, message } }));
    } finally {
      if (typeof releaseGuard === "function") {
        releaseGuard();
      }
    }
  });
}

if (require.main === module) {
  logEnvStartup();
  initTicketSecret();
  startGuardJanitor();
  startTicketJanitor();
  startSnapshotJanitor();
  const { port } = getEnv();
  const server = createServer();
  // 函数计算（FC）等网关会复用长连接：Node 默认 keepAliveTimeout=5s 会让网关侧连接
  // 在空闲后被服务端单方面关闭，表现为偶发 502。按 FC 官方要求关闭空闲超时。
  server.keepAliveTimeout = 0;
  server.headersTimeout = 0;
  server.requestTimeout = 0;
  server.timeout = 0;
  // 不指定 host ⇒ 监听 0.0.0.0，FC 要求必须能从 0.0.0.0 访问
  server.listen(port, () => {
    console.log(`[server] 分歧地图服务已启动: http://0.0.0.0:${port} | node ${process.version} | fetch ${typeof fetch === "function" ? "有" : "缺失"}`);
  });
}

module.exports = {
  createServer
};
