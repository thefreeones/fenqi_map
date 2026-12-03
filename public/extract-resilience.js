"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof root === "object" && root) {
    root.ExtractResilience = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {

/**
 * 抽取阶段的小范围容错与计数：单片 502/超时在首次失败后再重试 2 次
 *（共最多 3 次尝试，写法对齐 search 侧 RATE_LIMIT_RETRY_MAX），
 * 并区分「接口失败未解析」与「解析后无有效主张」。
 * 422 / 非法 JSON 不在此重试：服务端 callLlmJson 已对解析失败做递进重试。
 */
const EXTRACT_RETRY_MAX = 2;

function isRetryableExtractFailure(err) {
  if (!err) return false;
  if (err.timeout === true) return true;
  const name = String(err.name || "");
  if (name === "AbortError") return true;
  const status = Number(err.status || err.statusCode || 0);
  if (status === 502 || status === 503 || status === 504) return true;
  const msg = String(err.message || err);
  if (/HTTP\s*502|HTTP\s*503|HTTP\s*504/i.test(msg)) return true;
  if (/超时|timeout|AbortError|failed to fetch|network/i.test(msg)) return true;
  return false;
}

/**
 * 执行 fn；若判定为可重试失败，再试最多 maxRetries 次（默认 2）。
 * 不可重试的错误或次数耗尽时，原样抛出最后一次错误。
 */
async function withExtractRetries(fn, maxRetries = EXTRACT_RETRY_MAX, isRetryable = isRetryableExtractFailure) {
  const retries = Number.isFinite(maxRetries) ? Math.max(0, Math.floor(maxRetries)) : EXTRACT_RETRY_MAX;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || attempt === retries) throw err;
    }
  }
  throw lastErr;
}

/**
 * 兼容旧名：现在按 EXTRACT_RETRY_MAX（2 次）重试，不再是恰好 1 次。
 */
async function withOneRetry(fn, isRetryable = isRetryableExtractFailure) {
  return withExtractRetries(fn, EXTRACT_RETRY_MAX, isRetryable);
}

function collectItemIds(items) {
  const ids = [];
  const seen = new Set();
  for (const it of items || []) {
    const id = it && typeof it.id === "string" ? it.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * 统计抽取覆盖：材料条目拆成「抽出了主张 / 解析后无主张 / 接口失败未解析」。
 * parsedItemIds：成功返回的 extract 分片所含条目 id。
 */
function summarizeExtractCoverage({ items, parsedItemIds, claims } = {}) {
  const allIds = collectItemIds(items);
  const parsed = new Set();
  for (const raw of parsedItemIds || []) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (id) parsed.add(id);
  }
  const withClaims = new Set();
  for (const c of claims || []) {
    const id = c && typeof c.item_id === "string" ? c.item_id.trim() : "";
    if (id) withClaims.add(id);
  }

  let extractedItems = 0;
  let parsedNoClaim = 0;
  let failedUnparsed = 0;
  for (const id of allIds) {
    if (!parsed.has(id)) failedUnparsed += 1;
    else if (withClaims.has(id)) extractedItems += 1;
    else parsedNoClaim += 1;
  }

  return {
    total: allIds.length,
    extracted_items: extractedItems,
    parsed_no_claim: parsedNoClaim,
    failed_unparsed: failedUnparsed,
    unextracted_total: parsedNoClaim + failedUnparsed
  };
}

function formatUnextractedSentence(noise) {
  const src = noise && typeof noise === "object" ? noise : {};
  const failed = Number(src.failed_unparsed) || 0;
  const noClaim = Number(src.parsed_no_claim) || 0;
  const parts = [];
  if (failed > 0) parts.push(`${failed} 条因接口失败未解析`);
  if (noClaim > 0) parts.push(`${noClaim} 条解析后无有效主张`);
  if (parts.length === 0) {
    const n = Number(src.count) || 0;
    if (n > 0) parts.push(`${n} 条内容未能抽出有效主张`);
  }
  if (parts.length === 0) return "";
  return `另有 ${parts.join("，")}，不进入上述计数。`;
}

function firstSentence(text, maxLen) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const match = raw.match(/^[^。！？\n]+[。！？]?/);
  const sentence = (match ? match[0] : raw).replace(/[。！？]+$/, "").trim();
  if (!maxLen || sentence.length <= maxLen) return sentence;
  return `${sentence.slice(0, maxLen)}…`;
}

/**
 * 规范化模型给出的 dispute_lines。两边文案完全相同则丢弃（无区分度）。
 */
function normalizeDisputeLines(raw) {
  if (!Array.isArray(raw)) return [];
  const lines = [];
  for (const item of raw) {
    let side = "";
    let text = "";
    if (typeof item === "string") {
      text = item.trim();
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      side = String(item.side || item.label || item.position_id || item.id || "").trim();
      text = String(item.text || item.point || item.summary || "").trim();
    }
    if (!text) continue;
    lines.push({ side, text });
    if (lines.length >= 4) break;
  }
  if (lines.length >= 2) {
    const compact = lines.map((l) => l.text.replace(/\s+/g, ""));
    if (compact.every((t) => t === compact[0])) return [];
  }
  return lines;
}

function formatDisputeLines(lines, maxLen = 40) {
  return (lines || [])
    .map((line) => {
      const body = firstSentence(line && line.text, maxLen);
      if (!body) return "";
      const name = String((line && line.side) || "").trim();
      return name ? `· ${name}：${body}` : `· ${body}`;
    })
    .filter(Boolean);
}

function steelmanFirstSentences(positionsList, maxLen = 40) {
  const out = [];
  for (const p of positionsList || []) {
    if (!p || typeof p.steelman !== "string") continue;
    const s = firstSentence(p.steelman, maxLen);
    if (s) out.push(s.replace(/\s+/g, ""));
  }
  return out;
}

function looksLikeSteelmanCopy(lines, positionsList, maxLen = 40) {
  const steel = steelmanFirstSentences(positionsList, maxLen);
  if (!steel.length || !lines || lines.length === 0) return false;
  return lines.every((line) => {
    const body = firstSentence(line && line.text, maxLen).replace(/\s+/g, "");
    if (!body) return false;
    return steel.some((s) => s === body || s.includes(body) || body.includes(s));
  });
}

function getCruxConsistency() {
  if (typeof CruxConsistency !== "undefined") return CruxConsistency;
  if (typeof require === "function") {
    try { return require("./crux-consistency.js"); } catch (err) { return null; }
  }
  return null;
}

/**
 * 优先用模型按该分歧点写的交锋；若缺失或只是照搬立场总述，则改用该分歧点相关主张原文。
 * 参与方与 side 以 claim_ids 归属为准；只有一方时最多保留 1 条，不编造第二方。
 */
function deriveDisputeLines(crux, positionsList, maxLen = 40) {
  const helper = getCruxConsistency();
  const participants = helper && typeof helper.participantsOf === "function"
    ? helper.participantsOf(crux, positionsList)
    : [];
  const participantSet = new Set(participants);
  let provided = normalizeDisputeLines(crux && crux.dispute_lines);
  if (helper && typeof helper.filterDisputeLines === "function" && participants.length) {
    provided = helper.filterDisputeLines(provided, positionsList, participants, {
      oneSided: (crux && crux.relation_kind === "one_sided") || participants.length <= 1
    }).kept;
  } else if (participantSet.size) {
    provided = provided.filter((line) => {
      const side = String((line && line.side) || "").trim();
      if (!side) return participantSet.size === 1;
      return participantSet.has(side);
    });
  }
  const oneSided = (crux && crux.relation_kind === "one_sided") || (participants.length > 0 && participants.length <= 1);
  const maxLines = oneSided ? 1 : 2;
  const slice = provided.slice(0, maxLines);
  const providedUsable = slice.length >= (oneSided ? 1 : 2) && !looksLikeSteelmanCopy(slice, positionsList, maxLen);
  if (providedUsable) return formatDisputeLines(slice, maxLen);

  const withPos = (positionsList || []).filter((p) => p && Array.isArray(p.claims));
  const scopedPos = participantSet.size ? withPos.filter((p) => p && participantSet.has(String(p.id || "").trim())) : withPos;
  const cruxClaimIds = new Set(
    Array.isArray(crux && crux.claim_ids)
      ? crux.claim_ids.filter((id) => typeof id === "string" && id.trim())
      : []
  );
  const relatedItemIds = new Set(
    Array.isArray(crux && crux.related_sources)
      ? crux.related_sources.map((s) => s && s.id).filter(Boolean)
      : []
  );
  const layerSourceId =
    crux && typeof crux.layer_source_claim_id === "string" ? crux.layer_source_claim_id.trim() : "";

  const scored = scopedPos
    .map((p, idx) => {
      let score = 0;
      let best = null;
      let bestScore = 0;
      for (const cl of p.claims || []) {
        if (!cl) continue;
        let s = 0;
        if (typeof cl.id === "string" && cruxClaimIds.has(cl.id)) s += 20;
        if (layerSourceId && cl.id === layerSourceId) s += 10;
        if (cl.item_id && relatedItemIds.has(cl.item_id)) s += 3;
        if (crux && cl.layer && cl.layer === crux.layer) s += 6;
        if (s > 0) {
          score += s;
          if (s > bestScore) {
            bestScore = s;
            best = cl;
          }
        }
      }
      return { p, score, idx, best };
    })
    .filter((row) => row.score > 0);

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  const picked = scored
    .slice(0, maxLines)
    .map(({ p, best }) => {
      const text = (best && (best.text || best.quote)) || "";
      const side = String((p && (p.label || p.id)) || "立场").trim();
      return { side, text };
    })
    .filter((line) => line.text);

  const pickedNorm = normalizeDisputeLines(picked);
  if (pickedNorm.length >= (oneSided ? 1 : 2)) return formatDisputeLines(pickedNorm.slice(0, maxLines), maxLen);
  if (provided.length > 0 && !looksLikeSteelmanCopy(provided, positionsList, maxLen)) {
    return formatDisputeLines(provided.slice(0, maxLines), maxLen);
  }
  const fallback = pickedNorm.length ? pickedNorm : picked;
  return formatDisputeLines(fallback.slice(0, maxLines), maxLen);
}


  return {
    EXTRACT_RETRY_MAX,
    isRetryableExtractFailure,
    withExtractRetries,
    withOneRetry,
    collectItemIds,
    summarizeExtractCoverage,
    formatUnextractedSentence,
    firstSentence,
    normalizeDisputeLines,
    formatDisputeLines,
    looksLikeSteelmanCopy,
    deriveDisputeLines
  };
});
