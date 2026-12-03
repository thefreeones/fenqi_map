"use strict";

const judgement = require("./judgement");
const { normalizeDisputeLines } = require("./extract-resilience");
const cruxConsistency = require("./crux-consistency");

const VALID_LAYERS = new Set(["L1", "L2", "L3", "L4", "L5", "L6"]);
const VALID_TIERS = new Set(["primary", "experience", "assertion"]);
const VALID_ADJUDICABILITY = new Set(["high", "low"]);
const VALID_TOPIC_TYPES = new Set(["tech", "social"]);
const VALID_TOPIC_STATUS = new Set(["contested", "factual", "incoherent", "thin"]);
const VALID_L3_KINDS = new Set(["statute", "case"]);

/**
 * 元立场完整短语表（v2 收紧：只做整串短语匹配，不做单字匹配）。
 * 「取决于」「两面」「立场」「观点」「看法」这类泛词/单字一律不匹配，
 * 以免误伤「是否合理取决于是否给足加班费」这类有明确判据的条件性立场。
 */
const META_STANCE_PHRASES = Object.freeze([
  "取决于位置",
  "取决于立场",
  "取决于你怎么看",
  "看情况",
  "视情况",
  "两面都有道理",
  "两方面都有道理"
]);

/**
 * 判断一簇是否命中元立场短语。
 * 这里只回答「label 里有没有元立场短语」，是否真的丢弃还要结合 claims 数（见 isMetaStanceCluster）。
 */
function matchesMetaStancePhrase(label) {
  if (!isNonEmptyString(label)) return false;
  const text = stripSpaces(label);
  return META_STANCE_PHRASES.some((phrase) => text.includes(phrase));
}

/**
 * 双条件才算元立场：① label 命中完整短语；② 该簇 claims.length <= 1。
 * 元立场的本质是「自己没有主张」，所以有 ≥2 条主张的簇一律保留。
 */
function isMetaStanceCluster(label, claimCount) {
  if (!matchesMetaStancePhrase(label)) return false;
  return !(Number(claimCount) > 1);
}

/**
 * 打印被过滤簇的原文，供人工复核。
 */
function logFilteredMetaStance(position, removedClaims) {
  const firstClaim = removedClaims && removedClaims[0];
  const firstText = firstClaim && isNonEmptyString(firstClaim.text) ? firstClaim.text : "";
  console.log(
    `[stance] 过滤元立场 label="${position.label}" claims=${removedClaims.length} 首条="${firstText}"`
  );
}


function stripSpaces(str) {
  return String(str).replace(/\s+/g, "");
}

function isNonEmptyString(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function isString(val) {
  return typeof val === "string";
}

function isFiniteNumber(val) {
  return typeof val === "number" && Number.isFinite(val);
}

/**
 * 规范化 l3_kind：非 L3 强制置 null；L3 且不在 statute|case 内也置 null（不丢弃整条）。
 */
function normalizeL3Kind(layer, rawL3Kind) {
  if (layer !== "L3") return null;
  if (VALID_L3_KINDS.has(rawL3Kind)) return rawL3Kind;
  return null;
}

/**
 * 判定单条 Claim 是否计入类型构成 R_type 的分子（L1 经验事实，或 L3 制度文本 statute）。
 * 这只是类型标签，不等于已经核实，也不等于争论可解决。L3 个案适用不计入分子。
 */
function isClaimHighAdjudicability(claim) {
  return Boolean(claim && (claim.layer === "L1" || (claim.layer === "L3" && claim.l3_kind === "statute")));
}

/**
 * 从有效抽取主张计算类型构成 R_type，并另报材料单元数与未抽出条数。
 * R_type = (L1 + L3-statute) / 全部有效抽取主张；单位为主张，不得与条目级占比混用。
 * 个案适用、其余层计入分母；未抽到的材料不进该分母，记入 noiseCount。
 * @param {Array} claims
 * @param {number|null} sampleCount 来自 body.sources 的材料单元数；缺失时退化为 claims 去重 item_id 数
 */
function computeAdjudicabilityFromClaims(claims, sampleCount = null) {
  const distinctItems = new Set();
  let claimTotal = 0;
  let typeHigh = 0;
  let l3Case = 0;
  let l3Unspecified = 0;
  if (Array.isArray(claims)) {
    for (const c of claims) {
      if (!c) continue;
      claimTotal += 1;
      if (isNonEmptyString(c.item_id)) {
        distinctItems.add(c.item_id.trim());
      }
      if (isClaimHighAdjudicability(c)) {
        typeHigh += 1;
      } else if (c.layer === "L3" && c.l3_kind === "case") {
        l3Case += 1;
      } else if (c.layer === "L3") {
        l3Unspecified += 1;
      }
    }
  }
  const itemCount = distinctItems.size;
  const materialTotal =
    isFiniteNumber(sampleCount) && sampleCount > 0
      ? Math.max(Math.floor(sampleCount), itemCount)
      : itemCount;
  const noiseCount = Math.max(0, materialTotal - itemCount);
  const ratio = claimTotal > 0 ? Number((typeHigh / claimTotal).toFixed(2)) : 0;
  return {
    high: typeHigh,
    total: claimTotal,
    ratio,
    unit: "claim",
    l3_case: l3Case,
    l3_unspecified: l3Unspecified,
    itemCount,
    materialTotal,
    noiseCount
  };
}

/**
 * 规范化 Claim.source 对象，缺失或类型不符时返回安全空值。
 */
function normalizeSourceEntry(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { author: "", url: "", voteup: 0 };
  }
  return {
    author: isString(raw.author) ? raw.author : "",
    url: isString(raw.url) ? raw.url : "",
    voteup: isFiniteNumber(raw.voteup) ? raw.voteup : 0
  };
}

/**
 * 校验并净化 §5 Item 结构（10 个字段）。
 */
function validateItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.text)) return null;
  if (
    !isString(raw.title) ||
    !isString(raw.url) ||
    !isString(raw.author) ||
    !isString(raw.authority_level) ||
    !isString(raw.badge)
  ) {
    return null;
  }
  if (
    !isFiniteNumber(raw.voteup) ||
    !isFiniteNumber(raw.comment_count) ||
    !isFiniteNumber(raw.edit_time)
  ) {
    return null;
  }

  return {
    id: raw.id.trim(),
    title: raw.title,
    text: raw.text,
    url: raw.url,
    author: raw.author,
    voteup: raw.voteup,
    comment_count: raw.comment_count,
    authority_level: raw.authority_level,
    edit_time: raw.edit_time,
    badge: raw.badge
  };
}

/**
 * 校验 search 结果，按 ContentID 去重并规范化输出契约。
 */
function validateSearchResult(raw) {
  if (!raw || typeof raw !== "object") {
    return { ok: true, items: [], groups: [], deduped: 0 };
  }

  const seen = new Set();
  const items = [];
  if (Array.isArray(raw.items)) {
    for (const candidate of raw.items) {
      const clean = validateItem(candidate);
      if (!clean) continue;
      if (seen.has(clean.id)) continue;
      seen.add(clean.id);
      items.push(clean);
    }
  }

  const groups = [];
  if (Array.isArray(raw.groups)) {
    for (const g of raw.groups) {
      if (!g || typeof g !== "object") continue;
      if (!isString(g.query)) continue;
      const okGot = isFiniteNumber(g.got) ? Math.max(0, Math.floor(g.got)) : null;
      const group = {
        query: g.query,
        got: okGot,
        failed: g.failed === true,
        error_code: isString(g.error_code) ? g.error_code : null
      };
      // skipped 是可选字段：仅在为 true 时保留，避免给既有组对象多出 skipped:false 而破坏既有断言。
      if (g.skipped === true) group.skipped = true;
      groups.push(group);
    }
  }

  return {
    ok: true,
    items,
    groups,
    deduped: items.length
  };
}

/**
 * 校验单条 Claim（契约字段 + 引用回溯 + 层合法性）。
 * 返回 { ok: true, claim } 或 { ok: false, reason }。
 */
function validateClaim(raw, itemsMap, { allowSource = false, sourcesMap = null } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "schema_invalid" };
  }
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.item_id) || !isNonEmptyString(raw.text)) {
    return { ok: false, reason: "schema_invalid" };
  }
  if (!VALID_LAYERS.has(raw.layer)) {
    return { ok: false, reason: "invalid_layer" };
  }
  if (!isFiniteNumber(raw.layer_conf) || raw.layer_conf < 0 || raw.layer_conf > 1) {
    return { ok: false, reason: "invalid_layer_conf" };
  }
  if (!isNonEmptyString(raw.layer_reason)) {
    return { ok: false, reason: "empty_layer_reason" };
  }
  if (!VALID_TIERS.has(raw.tier)) {
    return { ok: false, reason: "invalid_tier" };
  }
  if (!isNonEmptyString(raw.quote)) {
    return { ok: false, reason: "empty_quote" };
  }
  if (typeof raw.cross_layer !== "boolean") {
    return { ok: false, reason: "invalid_cross_layer" };
  }

  const itemId = raw.item_id.trim();
  const quote = raw.quote;

  if (itemsMap instanceof Map) {
    const sourceItem = itemsMap.get(itemId);
    if (!sourceItem || !isNonEmptyString(sourceItem.text)) {
      return { ok: false, reason: "item_not_found" };
    }
    const normText = stripSpaces(sourceItem.text);
    const normQuote = stripSpaces(quote);
    if (!normQuote || !normText.includes(normQuote)) {
      return { ok: false, reason: "quote_mismatch" };
    }
  }

  const clean = {
    id: raw.id.trim(),
    item_id: itemId,
    text: raw.text.trim(),
    layer: raw.layer,
    layer_conf: Number(raw.layer_conf.toFixed(2)),
    layer_reason: raw.layer_reason.trim(),
    tier: raw.tier,
    quote,
    cross_layer: raw.cross_layer,
    l3_kind: normalizeL3Kind(raw.layer, raw.l3_kind)
  };
  Object.assign(clean, (function () {
    const enriched = judgement.enrichClaim(clean);
    return {
      status: enriched.status,
      check_eligibility: enriched.check_eligibility,
      check_object: enriched.check_object,
      check_scope: enriched.check_scope
    };
  })());

  if (allowSource) {
    if (sourcesMap instanceof Map) {
      clean.source = sourcesMap.has(itemId)
        ? normalizeSourceEntry(sourcesMap.get(itemId))
        : { author: "", url: "", voteup: 0 };
    } else if (
      raw.source &&
      typeof raw.source === "object" &&
      !Array.isArray(raw.source) &&
      (isString(raw.source.author) || isString(raw.source.url) || isFiniteNumber(raw.source.voteup))
    ) {
      clean.source = normalizeSourceEntry(raw.source);
    } else if (itemsMap instanceof Map && itemsMap.has(itemId)) {
      clean.source = normalizeSourceEntry(itemsMap.get(itemId));
    } else {
      clean.source = { author: "", url: "", voteup: 0 };
    }
  }

  return { ok: true, claim: clean };
}

/**
 * 校验 extract 结果：针对入参 items 执行引用回溯与字段校验，如实记录被丢弃数目到 warnings。
 */
function validateExtractResult(rawClaims, items, baseWarnings = []) {
  const itemsMap = new Map();
  if (Array.isArray(items)) {
    for (const it of items) {
      const cleanItem = validateItem(it);
      if (cleanItem) itemsMap.set(cleanItem.id, cleanItem);
    }
  }

  const warnings = [];
  if (Array.isArray(baseWarnings)) {
    for (const w of baseWarnings) {
      if (isNonEmptyString(w) && !warnings.includes(w.trim())) {
        warnings.push(w.trim());
      }
    }
  }

  const claims = [];
  let droppedByQuote = 0;
  let droppedBySchema = 0;

  if (Array.isArray(rawClaims)) {
    for (const candidate of rawClaims) {
      const res = validateClaim(candidate, itemsMap, { allowSource: false });
      if (res.ok) {
        claims.push(res.claim);
      } else if (res.reason === "quote_mismatch" || res.reason === "item_not_found") {
        droppedByQuote += 1;
      } else {
        droppedBySchema += 1;
      }
    }
  }

  if (droppedByQuote > 0) {
    warnings.push(`${droppedByQuote} 条主张未能通过引用回溯校验（已丢弃）`);
  }
  if (droppedBySchema > 0) {
    warnings.push(`${droppedBySchema} 条主张字段或层校验未通过（已丢弃）`);
  }

  // 若未由上游填写未抽出条目提示，检查 items 中未贡献任何有效 claim 的条目数
  const claimedItemIds = new Set(claims.map((c) => c.item_id));
  let unextractedCount = 0;
  for (const id of itemsMap.keys()) {
    if (!claimedItemIds.has(id)) unextractedCount += 1;
  }
  if (unextractedCount > 0) {
    const hasEmptyWarning = warnings.some((w) => w.includes("未能抽出有效主张"));
    if (!hasEmptyWarning) {
      warnings.push(`${unextractedCount} 条内容未能抽出有效主张`);
    }
  }

  const deduped = judgement.dedupeClaimsInUnits(claims);
  if (deduped.length < claims.length) {
    warnings.push(`${claims.length - deduped.length} 条同一材料单元内的重复主张已合并`);
  }

  return {
    ok: true,
    claims: deduped,
    warnings
  };
}

/**
 * 校验并净化 §5 Analysis 结构，强制执行立场数量边界、crux 与可裁决性计算。
 */
function validateAnalysis(rawAnalysis, { itemsMap = null, claims = null, sourcesMap = null } = {}) {
  const src = rawAnalysis && typeof rawAnalysis === "object" && !Array.isArray(rawAnalysis) ? rawAnalysis : {};

  // 1. topic
  const rawTopic = src.topic && typeof src.topic === "object" ? src.topic : {};
  const topic = {
    query: isString(rawTopic.query) ? rawTopic.query : "",
    type: VALID_TOPIC_TYPES.has(rawTopic.type) ? rawTopic.type : "social",
    senses: Array.isArray(rawTopic.senses) ? rawTopic.senses.filter(isNonEmptyString) : []
  };

  // 2. sample_meta（n 在计算 adjudicability 后统一覆盖为真实去重 item_id 数）
  const rawMeta = src.sample_meta && typeof src.sample_meta === "object" ? src.sample_meta : {};
  const sample_meta = {
    n: 0,
    pages: isFiniteNumber(rawMeta.pages) && rawMeta.pages >= 0 ? Math.floor(rawMeta.pages) : 0,
    note: isString(rawMeta.note)
      ? rawMeta.note
      : "知乎站内检索结果，按相关度排序，非随机抽样；本次分析仅针对这些选取材料"
  };

  // 3. verdict_bar
  const verdict_bar = [];
  if (Array.isArray(src.verdict_bar)) {
    for (const v of src.verdict_bar) {
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      if (
        !isNonEmptyString(v.checked) ||
        !isNonEmptyString(v.basis) ||
        !isString(v.basis_url) ||
        !isString(v.as_of) ||
        !isString(v.scope_note)
      ) {
        continue;
      }
      const cleanBarItem = {
        checked: v.checked,
        basis: v.basis,
        basis_url: v.basis_url,
        as_of: v.as_of,
        scope_note: v.scope_note
      };
      if (v.coverage === "partial" || v.coverage === "full") {
        cleanBarItem.coverage = v.coverage;
      }
      if (isNonEmptyString(v.label)) {
        cleanBarItem.label = v.label.trim();
      }
      verdict_bar.push(cleanBarItem);
    }
  }

  // 4. consensus
  const consensus = Array.isArray(src.consensus)
    ? src.consensus.filter(isNonEmptyString).map((s) => s.trim())
    : [];

  // 5. topic_status（白名单，缺省/非法则 contested）与 positions（<2 在 contested 下清空；>10 取前 10，其余主张并入 noise）
  const rawPositions = [];
  const validPositionClaims = [];
  const metaStanceFiltered = [];
  if (Array.isArray(src.positions)) {
    for (const p of src.positions) {
      if (!p || typeof p !== "object" || Array.isArray(p)) continue;
      if (!isNonEmptyString(p.id) || !isNonEmptyString(p.label) || !isString(p.steelman)) continue;
      if (!Array.isArray(p.claims)) continue;

      const validClaims = [];
      for (const c of p.claims) {
        const res = validateClaim(c, itemsMap, { allowSource: true, sourcesMap });
        if (res.ok) {
          validClaims.push(res.claim);
          validPositionClaims.push(res.claim);
        }
      }
      if (validClaims.length === 0) continue;

      const cleanPosition = {
        id: p.id.trim(),
        label: p.label.trim(),
        steelman: p.steelman,
        claims: validClaims
      };

      // 元立场兜底：完整短语命中 且 该簇主张数 <= 1，两条同时成立才丢弃。
      // 丢弃的是「作为立场的一簇」，其主张仍留在 validPositionClaims 里，
      // 由下面的覆盖率兜底统一并入 noise_claim_ids / noise.unassigned，不会凭空消失。
      if (isMetaStanceCluster(cleanPosition.label, cleanPosition.claims.length)) {
        logFilteredMetaStance(cleanPosition, cleanPosition.claims);
        metaStanceFiltered.push(cleanPosition);
        continue;
      }

      rawPositions.push(cleanPosition);
    }
  }

  const topic_status = VALID_TOPIC_STATUS.has(src.topic_status) ? src.topic_status : "contested";

  let positions;
  if (topic_status === "contested" && rawPositions.length < 2) {
    positions = [];
  } else if (rawPositions.length > 10) {
    // 超出上限：取前 10 个，其余主张交给后面的覆盖率兜底并入 noise_claim_ids，不再生成「其他分散观点」。
    positions = rawPositions.slice(0, 10);
  } else {
    positions = rawPositions;
  }

  // 构建 claimsMap 与参与可裁决性计算的 claims 集合
  const claimsMap = new Map();
  for (const c of validPositionClaims) {
    claimsMap.set(c.id, c);
  }
  const validatedPassedClaims = [];
  if (Array.isArray(claims)) {
    for (const c of claims) {
      const res = validateClaim(c, itemsMap, { allowSource: false });
      if (res.ok) {
        validatedPassedClaims.push(res.claim);
        claimsMap.set(res.claim.id, res.claim);
      }
    }
  }
  const sourceClaims = Array.isArray(claims) ? validatedPassedClaims : validPositionClaims;

  // 6. cruxes（若存在 layer_source_claim_id 且匹配到 claim，由代码派生 layer 与 adjudicability）
  const cruxes = [];
  if (Array.isArray(src.cruxes)) {
    for (const cx of src.cruxes) {
      if (!cx || typeof cx !== "object" || Array.isArray(cx)) continue;
      if (!isNonEmptyString(cx.question)) continue;
      const v = cx.verdict;
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      if (!isNonEmptyString(v.label) || !isString(v.evidence) || !isString(v.as_of)) continue;

      let layer = cx.layer;
      let adjudicability = cx.adjudicability;
      if (isNonEmptyString(cx.layer_source_claim_id)) {
        const refClaim = claimsMap.get(cx.layer_source_claim_id.trim());
        if (refClaim) {
          layer = refClaim.layer;
          adjudicability = isClaimHighAdjudicability(refClaim) ? "high" : "low";
        }
      }

      if (!VALID_LAYERS.has(layer)) continue;
      if (!VALID_ADJUDICABILITY.has(adjudicability)) {
        adjudicability = isClaimHighAdjudicability({ layer, l3_kind: null }) ? "high" : "low";
      }

      const cleanVerdict = {
        label: v.label.trim(),
        evidence: v.evidence,
        as_of: v.as_of
      };
      if (isNonEmptyString(v.basis_text)) {
        cleanVerdict.basis_title = isString(v.basis_title) ? v.basis_title : "";
        cleanVerdict.basis_text = v.basis_text;
        cleanVerdict.basis_url = isString(v.basis_url) ? v.basis_url : "";
        cleanVerdict.scope_note = isString(v.scope_note) ? v.scope_note : "";
      }
      if (v.coverage === "full" || v.coverage === "partial" || v.coverage === "none") {
        cleanVerdict.coverage = v.coverage;
      }

      const verdictRef = isNonEmptyString(cx.verdict_ref) ? cx.verdict_ref.trim() : null;
      const relatedCount =
        isFiniteNumber(cx.related_count) && cx.related_count >= 0
          ? Math.floor(cx.related_count)
          : 0;
      const relatedSources = [];
      if (Array.isArray(cx.related_sources)) {
        for (const rs of cx.related_sources) {
          if (!rs || typeof rs !== "object" || Array.isArray(rs)) continue;
          if (!isString(rs.id) || !isString(rs.url)) continue;
          const cleanRs = {
            id: rs.id.trim(),
            title: isString(rs.title) ? rs.title : "",
            author: isString(rs.author) ? rs.author : "",
            url: rs.url
          };
          if (isFiniteNumber(rs.voteup)) {
            cleanRs.voteup = rs.voteup;
          }
          relatedSources.push(cleanRs);
          if (relatedSources.length >= 5) break;
        }
      }

      const claimIds = [];
      if (Array.isArray(cx.claim_ids)) {
        const seenCid = new Set();
        for (const rawCid of cx.claim_ids) {
          if (typeof rawCid !== "string") continue;
          const cid = rawCid.trim();
          if (!cid || seenCid.has(cid)) continue;
          seenCid.add(cid);
          claimIds.push(cid);
        }
      }

      const cleanCrux = {
        question: cx.question.trim(),
        layer,
        adjudicability,
        claim_ids: claimIds,
        verdict_ref: verdictRef,
        verdict: cleanVerdict,
        related_count: relatedCount,
        related_sources: relatedSources,
        layer_source_claim_id: isNonEmptyString(cx.layer_source_claim_id) ? cx.layer_source_claim_id.trim() : "",
        dispute_lines: normalizeDisputeLines(cx.dispute_lines)
      };
      if (
        cx.match_rejected &&
        typeof cx.match_rejected === "object" &&
        !Array.isArray(cx.match_rejected) &&
        isNonEmptyString(cx.match_rejected.fact_id)
      ) {
        cleanCrux.match_rejected = {
          fact_id: cx.match_rejected.fact_id.trim(),
          stage: isString(cx.match_rejected.stage) ? cx.match_rejected.stage : "",
          reason: isString(cx.match_rejected.reason) ? cx.match_rejected.reason : ""
        };
      }
      cruxes.push(cleanCrux);
    }
  }

  // 7. 类型构成 R_type（主张级）、sample_meta.n（材料单元数）与 noise.count（始终由 claims 与 sources 推导）
  const sampleCount = sourcesMap instanceof Map && sourcesMap.size > 0 ? sourcesMap.size : null;
  const stats = computeAdjudicabilityFromClaims(sourceClaims, sampleCount);
  const adjudicability = {
    high: stats.high,
    total: stats.total,
    ratio: stats.ratio,
    unit: "claim",
    l3_case: stats.l3_case,
    l3_unspecified: stats.l3_unspecified
  };
  sample_meta.n = stats.materialTotal;

  const enrichedClaims = sourceClaims.map((c) => judgement.enrichClaim(c));
  const claimsMapForRel = new Map();
  for (const c of enrichedClaims) claimsMapForRel.set(c.id, c);
  const positionsByClaimId = new Map();
  for (const p of Array.isArray(positions) ? positions : []) {
    const pid = p && p.id;
    if (!pid) continue;
    const list = Array.isArray(p.claims) ? p.claims : [];
    for (const c of list) {
      if (c && typeof c.id === "string") positionsByClaimId.set(c.id, pid);
    }
  }
  const enrichedCruxes = cruxes.map((cx) => judgement.enrichCrux(cx, claimsMapForRel, { positionsByClaimId }));
  const reconciled = cruxConsistency.reconcileCruxes(enrichedCruxes, positions, {
    positionsByClaimId,
    log: true
  });
  const linkedCruxes = judgement.attachVerdictsToCruxes(reconciled.cruxes, verdict_bar);
  const sortedCruxes = judgement.sortCruxesForPurpose(linkedCruxes);
  const type_composition = judgement.computeTypeComposition(enrichedClaims);
  const check_eligibility = judgement.computeCheckEligibilityStats(enrichedClaims);
  const verified = judgement.computeVerifiedStats({ verdict_bar, cruxes: sortedCruxes });
  const resolvability = judgement.buildResolvability();
  const contract = judgement.buildContract({
    materialUnits: stats.materialTotal,
    validClaims: stats.total,
    sampleNote: sample_meta.note
  });
  const relation_summary = judgement.summarizeRelations(sortedCruxes);
  const purpose_summary = judgement.buildPurposeSummary({
    positions,
    consensus,
    cruxes: sortedCruxes,
    verified,
    eligibility: check_eligibility,
    contract
  });
  adjudicability.by_status = type_composition.by_status;

  // 8. noise（未抽出有效主张的材料单元数 = 材料单元数 - 有主张的条目数，不进入 R_type 分母）+ claim 覆盖率兜底
  const rawNoise = src.noise && typeof src.noise === "object" ? src.noise : {};
  const existingNoiseIds = new Set();
  for (const arr of [src.noise_claim_ids, rawNoise.claim_ids]) {
    if (!Array.isArray(arr)) continue;
    for (const rawId of arr) {
      if (isNonEmptyString(rawId)) existingNoiseIds.add(rawId.trim());
    }
  }
  const inputClaimIds = [];
  const seenInputIds = new Set();
  for (const c of sourceClaims) {
    if (c && isNonEmptyString(c.id) && !seenInputIds.has(c.id)) {
      seenInputIds.add(c.id);
      inputClaimIds.push(c.id);
    }
  }
  const assignedCount = inputClaimIds.filter((id) => positionsByClaimId.has(id)).length;
  const unassignedIds = inputClaimIds.filter(
    (id) => !positionsByClaimId.has(id) && !existingNoiseIds.has(id)
  );
  const mergedNoiseClaimIds = [...existingNoiseIds, ...unassignedIds];
  if (unassignedIds.length > 0) {
    console.log(
      `[merge] claim 覆盖率 ${assignedCount}/${inputClaimIds.length}，未归属 ${unassignedIds.length} 条已并入 noise`
    );
  }
  const noise = {
    count: stats.noiseCount,
    note: isString(rawNoise.note) && rawNoise.note ? rawNoise.note : "纯情绪、贴标签、离题内容",
    unassigned: unassignedIds.length,
    claim_ids: mergedNoiseClaimIds
  };
  const derivedCoverage = {
    claims_total: inputClaimIds.length,
    assigned: assignedCount,
    unassigned: unassignedIds.length,
    ratio:
      inputClaimIds.length > 0
        ? Math.round((assignedCount / inputClaimIds.length) * 100) / 100
        : 0
  };
  // 有簇被元立场兜底过滤时，上游给的 coverage 已失效，必须按过滤后的归属重算。
  const coverage =
    metaStanceFiltered.length === 0 &&
    src.coverage &&
    typeof src.coverage === "object" &&
    !Array.isArray(src.coverage)
      ? src.coverage
      : derivedCoverage;

  // 9. sources
  const sources = [];
  if (Array.isArray(src.sources)) {
    for (const s of src.sources) {
      if (!s || typeof s !== "object" || Array.isArray(s)) continue;
      if (
        !isNonEmptyString(s.title) ||
        !isString(s.author) ||
        !isString(s.url) ||
        !isFiniteNumber(s.voteup)
      ) {
        continue;
      }
      sources.push({
        title: s.title,
        author: s.author,
        url: s.url,
        voteup: s.voteup
      });
    }
  }

  return {
    topic,
    topic_status,
    sample_meta,
    verdict_bar,
    consensus,
    positions,
    cruxes: sortedCruxes,
    adjudicability,
    type_composition,
    check_eligibility,
    verified,
    resolvability,
    contract,
    relation_summary,
    purpose_summary,
    counts: {
      material_units: stats.materialTotal,
      valid_claims: stats.total,
      unextracted: stats.noiseCount
    },
    coverage,
    noise_claim_ids: mergedNoiseClaimIds,
    noise,
    sources
  };
}

module.exports = {
  VALID_LAYERS,
  VALID_TIERS,
  VALID_ADJUDICABILITY,
  VALID_TOPIC_TYPES,
  VALID_TOPIC_STATUS,
  VALID_L3_KINDS,
  META_STANCE_PHRASES,
  matchesMetaStancePhrase,
  isMetaStanceCluster,
  stripSpaces,
  normalizeL3Kind,
  isClaimHighAdjudicability,
  computeAdjudicabilityFromClaims,
  judgement,
  normalizeSourceEntry,
  validateItem,
  validateSearchResult,
  validateClaim,
  validateExtractResult,
  validateAnalysis,
  normalizeDisputeLines
};
