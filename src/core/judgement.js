"use strict";

const VALID_STATUSES = new Set(["CLEAR", "AMB", "MIXED", "CTX"]);
const VALID_ELIGIBILITY = new Set(["C", "N", "U"]);
const SAME_REFERENT_RE = /双方说的[『「“']([^』」”']+)[』」”']是不是同一件事/;

function isNonEmptyString(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function stripSpaces(str) {
  return String(str || "").replace(/\s+/g, "");
}

function blobOf(claim) {
  if (!claim || typeof claim !== "object") return "";
  return [claim.text, claim.layer_reason, claim.quote, claim.check_object, claim.check_scope]
    .filter(Boolean)
    .join("\n");
}

function inferStatus(claim) {
  const blob = blobOf(claim);
  if (/上下文不足|语境不足|未展示所指|指代不清|材料不足以判断|尚不能判断这里是否|必要语境缺失/.test(blob)) {
    return "CTX";
  }
  if (/无法忠实拆分|不可拆分的混合|混合项无法拆开/.test(blob)) {
    return "MIXED";
  }
  if (/两种读法|两种合理|无法区分是| Ambiguous|歧义未决/.test(blob)) {
    return "AMB";
  }
  const raw = String((claim && (claim.status || claim.clarity)) || "").trim().toUpperCase();
  if (VALID_STATUSES.has(raw)) return raw;
  return "CLEAR";
}

function normalizeStatus(claim) {
  const raw = String((claim && (claim.status || claim.clarity)) || "").trim().toUpperCase();
  if (VALID_STATUSES.has(raw)) return raw;
  return inferStatus(claim);
}

function isTypeHighClaim(claim) {
  return Boolean(
    claim && (claim.layer === "L1" || (claim.layer === "L3" && claim.l3_kind === "statute"))
  );
}

function hasConcreteCheckObject(claim) {
  if (isNonEmptyString(claim && claim.check_object) && isNonEmptyString(claim && claim.check_scope)) {
    return true;
  }
  const blob = blobOf(claim);
  return /第[一二三四五六七八九十百千0-9]+条|劳动法|劳动合同法|官方统计|白皮书|条文原文|现行条文|条例/.test(blob);
}

function isVagueCausalL1(claim) {
  const blob = blobOf(claim);
  return claim && claim.layer === "L1" && /根源是|本质是|真正的问题是|主要由.+推动/.test(blob);
}

function inferCheckEligibility(claim) {
  const status = normalizeStatus(claim);
  if (status === "CTX" || status === "AMB" || status === "MIXED") return "U";

  if (isNonEmptyString(claim.check_object) && isNonEmptyString(claim.check_scope)) return "C";

  // 不单凭层号：L1 复杂因果只适合证据评估；L3 个案不适用直接核对。
  if (claim.layer === "L3" && claim.l3_kind === "case") return "N";
  if (claim.layer === "L3" && claim.l3_kind === "statute" && hasConcreteCheckObject(claim)) return "C";
  if (claim.layer === "L3" && claim.l3_kind === "statute") return "U";

  if (claim.layer === "L1") {
    if (isVagueCausalL1(claim)) return "N";
    if (hasConcreteCheckObject(claim) || claim.tier === "primary") return "C";
    if (/[0-9]+/.test(blobOf(claim)) && /小时|比例|收入|人数|年|月|周/.test(blobOf(claim))) return "C";
    return "U";
  }

  // L2 的主断言是预测，但其中某项已发生依据可被点名时，只把该依据记为可核，主张本身仍是 N
  if (claim.layer === "L2" || claim.layer === "L4" || claim.layer === "L5" || claim.layer === "L6") {
    return "N";
  }
  return "U";
}

function inferCheckObject(claim) {
  if (isNonEmptyString(claim && claim.check_object)) return claim.check_object.trim();
  const blob = blobOf(claim);
  const law = blob.match(/《[^》]+》第[一二三四五六七八九十百千0-9]+条/) || blob.match(/劳动法[^，。；]{0,12}/);
  if (law) return law[0].replace(/\s+/g, "");
  if (claim && claim.layer === "L3" && claim.l3_kind === "statute") return "现行制度文本中被引用的条款";
  if (claim && claim.layer === "L1" && inferCheckEligibility(claim) === "C") {
    return claim.text || "待核的经验事实";
  }
  return "";
}

function inferCheckScope(claim) {
  if (isNonEmptyString(claim && claim.check_scope)) return claim.check_scope.trim();
  const elig = inferCheckEligibility(claim);
  if (elig !== "C") return "";
  if (claim.layer === "L3") return "只核现行制度文本的表述，不含个案适用或未来执法后果";
  if (claim.layer === "L1") return "核对该主张所断言的已发生或现存状态，不含由其推出的应然结论";
  return "需标明对象、时间与指标后再核";
}

function enrichClaim(claim) {
  if (!claim || typeof claim !== "object") return claim;
  const status = normalizeStatus(claim);
  const check_eligibility = inferCheckEligibility({ ...claim, status });
  return {
    ...claim,
    status,
    check_eligibility,
    check_object: inferCheckObject({ ...claim, status, check_eligibility }),
    check_scope: inferCheckScope({ ...claim, status, check_eligibility })
  };
}

function dedupeClaimsInUnits(claims) {
  if (!Array.isArray(claims)) return [];
  const groups = new Map();
  const order = [];
  for (const raw of claims) {
    if (!raw) continue;
    const itemId = isNonEmptyString(raw.item_id) ? raw.item_id.trim() : "";
    const keyText = stripSpaces(raw.text || "");
    const keyQuote = stripSpaces(raw.quote || "");
    const key = itemId + "::" + (keyText || keyQuote);
    if (!groups.has(key)) {
      groups.set(key, enrichClaim(raw));
      order.push(key);
    } else {
      const prev = groups.get(key);
      const prefer =
        (raw.layer_conf || 0) > (prev.layer_conf || 0) ? enrichClaim(raw) : prev;
      groups.set(key, prefer);
    }
  }
  return order.map((k) => groups.get(k));
}

function computeTypeComposition(claims) {
  const list = Array.isArray(claims) ? claims : [];
  let high = 0;
  let l3Case = 0;
  let l3Unspecified = 0;
  const byStatus = { CLEAR: 0, AMB: 0, MIXED: 0, CTX: 0 };
  for (const c of list) {
    const status = c.status || normalizeStatus(c);
    if (byStatus[status] !== undefined) byStatus[status] += 1;
    if (isTypeHighClaim(c)) high += 1;
    else if (c.layer === "L3" && c.l3_kind === "case") l3Case += 1;
    else if (c.layer === "L3") l3Unspecified += 1;
  }
  const total = list.length;
  return {
    high,
    total,
    ratio: total > 0 ? Number((high / total).toFixed(2)) : 0,
    unit: "claim",
    l3_case: l3Case,
    l3_unspecified: l3Unspecified,
    by_status: byStatus
  };
}

function computeCheckEligibilityStats(claims) {
  const list = Array.isArray(claims) ? claims : [];
  const counts = { C: 0, N: 0, U: 0 };
  for (const c of list) {
    const code = VALID_ELIGIBILITY.has(c.check_eligibility)
      ? c.check_eligibility
      : inferCheckEligibility(c);
    counts[code] += 1;
  }
  const total = list.length;
  const cRatio = total > 0 ? Number((counts.C / total).toFixed(2)) : 0;
  const cuRatio = total > 0 ? Number(((counts.C + counts.U) / total).toFixed(2)) : 0;
  return {
    C: counts.C,
    N: counts.N,
    U: counts.U,
    total,
    unit: "claim",
    confirmed_ratio: cRatio,
    confirmed_or_undecided_ratio: cuRatio,
    range: [cRatio, cuRatio],
    note: "C 表示能指明具体核对对象与必要范围，不单凭层号；范围为已确认及未决归属，不是总体置信区间"
  };
}

function computeVerifiedStats(analysis) {
  const src = analysis && typeof analysis === "object" ? analysis : {};
  const verdicts = Array.isArray(src.verdict_bar) ? src.verdict_bar.filter((v) => v && isNonEmptyString(v.basis)) : [];
  const cruxVerified = Array.isArray(src.cruxes)
    ? src.cruxes.filter((cx) => cx && cx.verdict && isNonEmptyString(cx.verdict.basis_text))
    : [];
  const covered = [];
  for (const v of verdicts) {
    covered.push([v.checked, v.basis].map((x) => normalizeMatchText(x)).filter(Boolean));
  }
  function alreadyCovered(parts) {
    return parts.some((p) => covered.some((group) => group.some((k) => k.includes(p) || p.includes(k) || overlapScore(k, p) >= 8)));
  }
  let extra = 0;
  for (const cx of cruxVerified) {
    const parts = [cx.verdict.basis_title, cx.verdict.basis_text, cx.verdict_ref, cx.question]
      .map((x) => normalizeMatchText(x))
      .filter(Boolean);
    if (alreadyCovered(parts)) continue;
    extra += 1;
    covered.push(parts);
  }
  return {
    count: verdicts.length + extra,
    verdict_bar: verdicts.length,
    cruxes_with_basis: cruxVerified.length,
    unit: "checked_item",
    note: "已经核实指本次已提供公开依据原文的条目，不等于类型构成，也不等于争论可解决"
  };
}

function buildResolvability() {
  return {
    status: "not_claimed",
    note: "不根据类型构成或核对资格推断这场争论能够解决；本次只做所选材料的结构分析"
  };
}

function buildContract({ materialUnits, validClaims, sampleNote }) {
  return {
    scope: "selected_materials",
    material_units: materialUnits || 0,
    valid_claims: validClaims || 0,
    claim: "structural_analysis_of_selected_materials",
    not_claimed: ["full_debate_coverage", "population_share", "debate_resolvable"],
    note: isNonEmptyString(sampleNote)
      ? sampleNote
      : "以下分析针对本次选取的材料，不推定覆盖整场讨论，也不据此估计人群支持率"
  };
}

function isSameReferentQuestion(question) {
  return SAME_REFERENT_RE.test(String(question || ""));
}

function extractSameReferentTerm(question) {
  const m = String(question || "").match(SAME_REFERENT_RE);
  return m ? m[1] : "";
}

function inferRelationKind(crux, claimsMap) {
  const question = (crux && crux.question) || "";
  if (isSameReferentQuestion(question) || /是不是同一件事|是不是同一个东西|定义是否相同/.test(question)) {
    return {
      relation_kind: "false_opposition",
      false_opposition_reason: "same_term_different_sense",
      bearing: "not_bearing",
      layer_override: "L4"
    };
  }
  if (/理由不同|结论相同|互补|并不排斥对方的理由/.test(question + " " + ((crux.verdict && crux.verdict.evidence) || ""))) {
    return {
      relation_kind: "false_opposition",
      false_opposition_reason: "same_conclusion_different_reason",
      bearing: "not_bearing"
    };
  }
  if (/不是同一对象|分析单位不同|范围不同|条件不同，可并存|时间尺度不同/.test(question + " " + ((crux.verdict && crux.verdict.evidence) || ""))) {
    return {
      relation_kind: "false_opposition",
      false_opposition_reason: "different_unit",
      bearing: "not_bearing"
    };
  }

  const claimIds = Array.isArray(crux && crux.claim_ids) ? crux.claim_ids : [];
  const claims = [];
  if (claimsMap instanceof Map) {
    for (const id of claimIds) {
      if (claimsMap.has(id)) claims.push(claimsMap.get(id));
    }
  }
  const layers = [...new Set(claims.map((c) => c.layer).filter(Boolean))];
  const statuses = claims.map((c) => c.status || normalizeStatus(c));
  if (statuses.includes("CTX") && layers.length <= 1 && !/不能同时|冲突|是否违法|该不该/.test(question)) {
    return {
      relation_kind: "unresolved",
      false_opposition_reason: "",
      bearing: "not_bearing",
      local_degradation: true
    };
  }

  const evidence = ((crux.verdict && crux.verdict.evidence) || "") + " " + question + " " + claims.map((c) => (c.layer_reason || "") + (c.text || "")).join(" ");
  const hasCrossFlag = claims.some((c) => c.cross_layer);
  if (layers.length >= 2 || hasCrossFlag) {
    const hasL1orL3 = layers.some((l) => l === "L1" || l === "L3") || hasCrossFlag;
    const hasL4 = layers.includes("L4");
    const hasValue = layers.includes("L5");          // 价值
    const hasPrediction = layers.includes("L2");     // 预测
    const hasNorm = hasValue || hasPrediction || hasCrossFlag; // 保留旧变量，供 core 分支使用
    const hasAttack = ((/所以|因此|由此推出|用.+推出|既然.+就/.test(evidence) && !/未见推出|没有推出|未用于推出|并不推出/.test(evidence)) || hasCrossFlag);
    if (hasL1orL3 && hasNorm && hasAttack) {
      return { relation_kind: "cross_layer_collision", false_opposition_reason: "", bearing: "core" };
    }
    // 只有「事实/规则 × 价值」这一种组合、且没有预测层参与时，才是事实与价值错配
    if (hasL1orL3 && hasValue && !hasPrediction && !hasAttack && !hasL4) {
      return {
        relation_kind: "false_opposition",
        false_opposition_reason: "cross_layer_misalignment",
        bearing: "not_bearing"
      };
    }
    return { relation_kind: "cross_layer_collision", false_opposition_reason: "", bearing: "supplement" };
  }

  if ((crux && crux.layer) === "L4" && /指什么|是不是同一|定义/.test(question)) {
    return {
      relation_kind: "false_opposition",
      false_opposition_reason: "same_term_different_sense",
      bearing: "not_bearing",
      layer_override: "L4"
    };
  }

  return { relation_kind: "same_layer_opposition", false_opposition_reason: "", bearing: "core" };
}

function inferBridgeState(crux, claimsMap) {
  const claimIds = Array.isArray(crux && crux.claim_ids) ? crux.claim_ids : [];
  const claims = [];
  if (claimsMap instanceof Map) {
    for (const id of claimIds) {
      if (claimsMap.has(id)) claims.push(claimsMap.get(id));
    }
  }
  if (crux && crux.layer_source_claim_id && claimsMap instanceof Map && claimsMap.has(crux.layer_source_claim_id)) {
    const src = claimsMap.get(crux.layer_source_claim_id);
    if (src && !claims.some((c) => c.id === src.id)) claims.push(src);
  }

  const statuses = claims.map((c) => c.status || normalizeStatus(c));
  if (statuses.includes("CTX")) return "insufficient_context";

  const blob = [crux && crux.question, crux && crux.verdict && crux.verdict.evidence]
    .concat(claims.map((c) => blobOf(c)))
    .join("\n");

  // 不得只因层号不同就判缺桥
  const layers = [...new Set(claims.map((c) => c.layer).filter(Boolean))];
  const layerDiffers = layers.length >= 2;

  if (/原文以.+作为连接|原文写明|明确以/.test(blob)) return "explicit";
  if (claims.some((c) => c.cross_layer) && /按一种与当前文本相容|可合理补足|上下文线索/.test(blob)) {
    return "supplemented";
  }
  if (claims.some((c) => c.cross_layer) && /未展示|没有给出连接|未见规范理由/.test(blob)) {
    return "not_shown";
  }
  if (claims.some((c) => c.cross_layer) && layerDiffers) return "not_shown";
  if (!layerDiffers && /缺少依据|没有给出理由|未见理由/.test(blob)) return "not_shown";
  if (crux && crux.relation_kind === "cross_layer_collision") return "not_shown";
  return claims.some((c) => c.cross_layer) ? "not_shown" : "explicit";
}

function bridgeStateSpeech(state) {
  switch (state) {
    case "explicit":
      return "原文以可见表述作为连接理由。";
    case "supplemented":
      return "按一种与当前文本相容的理解，这里依赖一条分析补足的连接理由；补足不等于作者已经认领。";
    case "not_shown":
      return "要让这条理由支持该结论，还需交代连接原则。当前材料未展示，不等于作者没想过。";
    case "insufficient_context":
      return "仅凭当前材料，尚不能判断这里是否存在这一推理。其他有出处的判断不因此失效。";
    default:
      return "";
  }
}

function enrichCrux(crux, claimsMap, options = {}) {
  if (!crux || typeof crux !== "object") return crux;
  const positionsByClaimId =
    options && options.positionsByClaimId instanceof Map ? options.positionsByClaimId : null;
  if (positionsByClaimId) {
    const claimIds = Array.isArray(crux.claim_ids) ? crux.claim_ids : [];
    const cruxPositions = new Set();
    for (const id of claimIds) {
      const pos = positionsByClaimId.get(id);
      if (pos) cruxPositions.add(pos);
    }
    if (cruxPositions.size <= 1) {
      const one_sided_note =
        cruxPositions.size === 0
          ? "这条分歧引用的主张未归入任何立场簇"
          : "只有一方提出了这一点，材料里没有看到另一方回应";
      const tmp = {
        ...crux,
        relation_kind: "one_sided",
        false_opposition_reason: "",
        bearing: "not_bearing",
        one_sided_note
      };
      const bridge_state = inferBridgeState(tmp, claimsMap);
      const degraded = bridge_state === "insufficient_context";
      return {
        ...tmp,
        bridge_state,
        bridge_speech: bridgeStateSpeech(bridge_state),
        local_degradation: Boolean(degraded),
        local_degradation_note: degraded
          ? "材料足以确认相关立场，但未展示充分条件或所指，所以暂不判断这条关系；其他有出处的判断不因此失效。"
          : ""
      };
    }
  }
  const inferred = inferRelationKind(crux, claimsMap);
  const layer = inferred.layer_override || crux.layer;
  const relation_kind = crux.relation_kind && "same_layer_opposition,cross_layer_collision,false_opposition,unresolved,one_sided".includes(crux.relation_kind)
    ? crux.relation_kind
    : inferred.relation_kind;
  // 模式强制：双方说的『X』必须归概念/指称层，且不得按价值层承重
  const forced = isSameReferentQuestion(crux.question);
  const finalKind = forced ? "false_opposition" : relation_kind;
  const finalLayer = forced ? "L4" : layer;
  const reason = forced
    ? "same_term_different_sense"
    : inferred.false_opposition_reason || crux.false_opposition_reason || "";
  const bearing = forced || finalKind === "false_opposition" || finalKind === "unresolved" || finalKind === "one_sided"
    ? "not_bearing"
    : inferred.bearing || "core";
  const tmp = {
    ...crux,
    layer: finalLayer,
    relation_kind: finalKind,
    false_opposition_reason: finalKind === "false_opposition" ? reason : "",
    bearing
  };
  const bridge_state = inferBridgeState(tmp, claimsMap);
  const degraded = inferred.local_degradation || bridge_state === "insufficient_context";
  return {
    ...tmp,
    bridge_state,
    bridge_speech: bridgeStateSpeech(bridge_state),
    local_degradation: Boolean(degraded),
    local_degradation_note: degraded
      ? "材料足以确认相关立场，但未展示充分条件或所指，所以暂不判断这条关系；其他有出处的判断不因此失效。"
      : ""
  };
}

function sortCruxesForPurpose(cruxes) {
  const rank = { core: 0, supplement: 1, not_bearing: 2 };
  return (cruxes || [])
    .map((cx, idx) => ({ cx, idx }))
    .sort((a, b) => {
      const ra = rank[a.cx && a.cx.bearing] !== undefined ? rank[a.cx.bearing] : 1;
      const rb = rank[b.cx && b.cx.bearing] !== undefined ? rank[b.cx.bearing] : 1;
      if (ra !== rb) return ra - rb;
      const aBasis = a.cx && a.cx.verdict && String(a.cx.verdict.basis_text || "").trim();
      const bBasis = b.cx && b.cx.verdict && String(b.cx.verdict.basis_text || "").trim();
      if (Boolean(aBasis) !== Boolean(bBasis)) return aBasis ? -1 : 1;
      return a.idx - b.idx;
    })
    .map((x) => x.cx);
}

function summarizeRelations(cruxes) {
  const counts = {
    same_layer_opposition: 0,
    cross_layer_collision: 0,
    false_opposition: 0,
    unresolved: 0,
    one_sided: 0,
    bearing: 0,
    local_degradation: 0
  };
  for (const cx of cruxes || []) {
    if (cx && counts[cx.relation_kind] !== undefined) counts[cx.relation_kind] += 1;
    if (cx && cx.bearing && cx.bearing !== "not_bearing") counts.bearing += 1;
    if (cx && cx.local_degradation) counts.local_degradation += 1;
  }
  return counts;
}

function buildPurposeSummary({ positions, consensus, cruxes, verified, eligibility, contract }) {
  const posN = Array.isArray(positions) ? positions.length : 0;
  const consN = Array.isArray(consensus) ? consensus.length : 0;
  const rel = summarizeRelations(cruxes);
  return {
    positions: posN,
    consensus: consN,
    disagreements_bearing: rel.bearing,
    false_opposition: rel.false_opposition,
    one_sided: rel.one_sided,
    local_degradation: rel.local_degradation,
    verified: verified && typeof verified.count === "number" ? verified.count : 0,
    checkable_C: eligibility ? eligibility.C : 0,
    eligibility_U: eligibility ? eligibility.U : 0,
    eligibility_N: eligibility ? eligibility.N : 0,
    scope: contract && contract.scope ? contract.scope : "selected_materials"
  };
}


function normalizeMatchText(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[「」『』“”"'《》？?。，、：:！!…\s]/g, "");
}

function overlapScore(a, b) {
  const na = normalizeMatchText(a);
  const nb = normalizeMatchText(b);
  if (!na || !nb) return 0;
  if (na.includes(nb) || nb.includes(na)) return 100 + Math.min(na.length, nb.length);
  let shared = 0;
  const len = 4;
  for (let i = 0; i <= na.length - len; i++) {
    if (nb.includes(na.slice(i, i + len))) shared += 1;
  }
  return shared;
}

/**
 * 把 verdict_bar 里已提供公开依据的条目挂到对应分歧卡上。
 * 05 已核实的主张，04 与顶部计数应能同步点亮；不把一条依据挂到多张卡上。
 */
function attachVerdictsToCruxes(cruxes, verdictBar) {
  const list = Array.isArray(cruxes)
    ? cruxes.map((cx) => {
        const copy = { ...cx };
        if (cx && cx.verdict && typeof cx.verdict === "object") copy.verdict = { ...cx.verdict };
        return copy;
      })
    : [];
  const used = new Set();
  list.forEach((cx, i) => {
    if (cx && cx.verdict && isNonEmptyString(cx.verdict.basis_text)) used.add(i);
  });
  const verdicts = Array.isArray(verdictBar) ? verdictBar : [];
  for (const v of verdicts) {
    if (!v || !isNonEmptyString(v.checked) || !isNonEmptyString(v.basis)) continue;
    const already = list.some((cx, i) => {
      if (!used.has(i) || !cx.verdict) return false;
      const title = String(cx.verdict.basis_title || "");
      const text = String(cx.verdict.basis_text || "");
      return title === v.basis || text === v.checked || text === v.basis;
    });
    if (already) continue;
    let best = -1;
    let bestScore = 0;
    list.forEach((cx, i) => {
      if (used.has(i) || !cx) return;
      const score = Math.max(overlapScore(v.checked, cx.question), overlapScore(v.basis, cx.question));
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0 || bestScore < 8) continue;
    const cx = list[best];
    const prev = cx.verdict && typeof cx.verdict === "object" ? cx.verdict : {};
    cx.verdict = {
      ...prev,
      label: prev.label || "consistent",
      evidence: prev.evidence || v.basis,
      as_of: v.as_of || prev.as_of || "",
      basis_title: v.basis,
      basis_text: v.checked,
      basis_url: typeof v.basis_url === "string" ? v.basis_url : "",
      scope_note: isNonEmptyString(v.scope_note) ? v.scope_note : "只核了这一句，其余未核"
    };
    if (!cx.verdict_ref) cx.verdict_ref = v.checked;
    used.add(best);
  }
  return list;
}

module.exports = {
  VALID_STATUSES,
  VALID_ELIGIBILITY,
  SAME_REFERENT_RE,
  normalizeStatus,
  inferStatus,
  inferCheckEligibility,
  enrichClaim,
  dedupeClaimsInUnits,
  computeTypeComposition,
  computeCheckEligibilityStats,
  computeVerifiedStats,
  buildResolvability,
  buildContract,
  isSameReferentQuestion,
  extractSameReferentTerm,
  inferRelationKind,
  inferBridgeState,
  enrichCrux,
  attachVerdictsToCruxes,
  sortCruxesForPurpose,
  summarizeRelations,
  buildPurposeSummary,
  isTypeHighClaim
};