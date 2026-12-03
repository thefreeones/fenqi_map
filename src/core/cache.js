"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const CACHE_DIR = path.join(os.tmpdir(), "divergence-map-cache");

function getCachePath(key) {
  const hash = crypto.createHash("sha256").update(String(key)).digest("hex");
  return path.join(CACHE_DIR, `${hash}.json`);
}

/**
 * 读取 JSON 文件缓存。文件不存在、过期、损坏或磁盘不可读时安全返回 null，不抛异常。
 */
function getCache(key, ttlMs = 0) {
  try {
    const filePath = getCachePath(key);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("data" in parsed)) {
      return null;
    }
    if (ttlMs > 0 && typeof parsed.ts === "number" && Date.now() - parsed.ts > ttlMs) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * 写入 JSON 文件缓存。serverless 无持久盘或目录不可写时静默跳过，不抛异常。
 */
function setCache(key, data) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const filePath = getCachePath(key);
    const payload = JSON.stringify({ ts: Date.now(), data });
    fs.writeFileSync(filePath, payload, "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * 删除指定缓存文件。不存在或失败时安全跳过。
 */
function deleteCache(key) {
  try {
    const filePath = getCachePath(key);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  CACHE_DIR,
  getCache,
  setCache,
  deleteCache
};
