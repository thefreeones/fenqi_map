"use strict";

/**
 * 分歧参与方与交锋句的对账：参与方只从 claim_ids → 立场归属派生，
 * 交锋句的 side 必须落在该归属内。供校验门、迁移脚本、前端与测试共用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof root === "object" && root) {
    root.CruxConsistency = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {

  const KNOWN_VERDICT_STATUS = new Set(["属实", "错误", "条件成立", "部分核实", "待查证", "暂未核查"]);

  function isNonEmptyString(val) {
    return typeof val === "string" && val.trim().length > 0;
  }

  function positionIdOf(p) {
    return p && isNonEmptyString(p.id) ? p.id.trim() : "";
  }

  /**
   * claim_id → 立场 id。一条主张若出现在多个簇，以先遇到的为准（题库约束是互斥的）。
   */
  function buildPositionsByClaimId(positions) {
    const map = new Map();
    for (const p of Array.isArray(positions) ? positions : []) {
      const pid = positionIdOf(p);
      if (!pid) continue;
      const list = Array.isArray(p.claims) ? p.claims : [];
      for (const c of list) {
        if (c && isNonEmptyString(c.id) && !map.has(c.id.trim())) {
          map.set(c.id.trim(), pid);
        }
      }
    }
    return map;
  }

  function positionOrder(positions) {
    const order = [];
    const index = new Map();
    (Array.isArray(positions) ? positions : []).forEach((p, i) => {
      const pid = positionIdOf(p);
      if (!pid || index.has(pid)) return;
      index.set(pid, i);
      order.push(pid);
    });
    return { order, index };
  }

  /**
   * 把模型写的 side（A、立场 B、簇 label 等）解析成立场 id。解析不到则返回空串。
   */
  function resolveSide(side, positions) {
    const raw = String(side || "").trim();
    if (!raw) return "";
    const list = Array.isArray(positions) ? positions : [];
    const stripped = raw.replace(/^立场\s*/i, "").replace(/[派方侧]$/u, "").trim();
    for (const p of list) {
      const pid = positionIdOf(p);
      if (!pid) continue;
      if (raw === pid || stripped === pid) return pid;
      if (isNonEmptyString(p.label) && (raw === p.label.trim() || stripped === p.label.trim())) return pid;
    }
    const m = raw.match(/^(?:立场\s*)?([A-Za-z])(?:派|方|侧)?$/);
    if (m) {
      const letter = m[1].toUpperCase();
      for (const p of list) {
        const pid = positionIdOf(p);
        if (pid && pid.toUpperCase() === letter) return pid;
      }
    }
    return "";
  }

  function cruxClaimIds(crux) {
    if (!crux || !Array.isArray(crux.claim_ids)) return [];
    const out = [];
    const seen = new Set();
    for (const raw of crux.claim_ids) {
      if (typeof raw !== "string") continue;
      const id = raw.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  /**
   * 从 claim_ids 与立场归属派生参与方。未归入任何立场簇的 claim 记入 unassigned。
   */
  function deriveParticipants(crux, positions, positionsByClaimId) {
    const map = positionsByClaimId instanceof Map ? positionsByClaimId : buildPositionsByClaimId(positions);
    const { index } = positionOrder(positions);
    const ids = cruxClaimIds(crux);
    const partSet = new Set();
    const unassigned = [];
    const assigned = [];
    for (const id of ids) {
      const pid = map.get(id);
      if (pid) {
        assigned.push(id);
        partSet.add(pid);
      } else {
        unassigned.push(id);
      }
    }
    const participants = [...partSet].sort((a, b) => {
      const ia = index.has(a) ? index.get(a) : 999;
      const ib = index.has(b) ? index.get(b) : 999;
      if (ia !== ib) return ia - ib;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    return { participants, unassigned, assigned, claim_ids: ids };
  }

  /**
   * 读取已对账的 participants；缺失时用同一套派生函数回退。
   */
  function participantsOf(crux, positions, positionsByClaimId) {
    if (crux && Array.isArray(crux.participants) && crux.participants.length > 0) {
      const { index } = positionOrder(positions);
      const seen = new Set();
      const out = [];
      for (const raw of crux.participants) {
        const resolved = resolveSide(raw, positions) || (isNonEmptyString(raw) ? raw.trim() : "");
        if (!resolved || seen.has(resolved)) continue;
        seen.add(resolved);
        out.push(resolved);
      }
      out.sort((a, b) => {
        const ia = index.has(a) ? index.get(a) : 999;
        const ib = index.has(b) ? index.get(b) : 999;
        if (ia !== ib) return ia - ib;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      if (out.length) return out;
    }
    return deriveParticipants(crux, positions, positionsByClaimId).participants;
  }

  /**
   * 只保留 side 落在参与方内的交锋句，不改句子文本。可解析的 side 规范成立场 id。
   * 空 side 且仅有一个参与方时，归给该方。
   */
  function filterDisputeLines(lines, positions, participants, options) {
    const allowed = new Set(participants || []);
    const raw = Array.isArray(lines) ? lines : [];
    const kept = [];
    const dropped = [];
    const oneSided = Boolean(options && options.oneSided);
    const max = oneSided ? 1 : 2;
    for (const line of raw) {
      if (!line || typeof line !== "object") continue;
      const text = String(line.text || "").trim();
      if (!text) continue;
      const resolved = resolveSide(line.side, positions);
      if (resolved && allowed.has(resolved)) {
        if (kept.length >= max) {
          dropped.push({ side: resolved, text, reason: oneSided ? "one_sided_cap" : "over_two" });
          continue;
        }
        kept.push({ side: resolved, text });
        continue;
      }
      if (!resolved && allowed.size === 1) {
        const only = [...allowed][0];
        if (kept.length >= max) {
          dropped.push({ side: only, text, reason: oneSided ? "one_sided_cap" : "over_two" });
          continue;
        }
        kept.push({ side: only, text });
        continue;
      }
      dropped.push({
        side: resolved || String((line && line.side) || "").trim(),
        text,
        reason: "side_not_in_participants"
      });
    }
    return { kept, dropped };
  }

  function degradationNote(kind) {
    if (kind === "unassigned_two_sided") {
      return "这条分歧的部分主张未归入任何立场簇；关系已按已归属的双方主张判定，未归属部分不改变对撞类型。其他有出处的判断不因此失效。";
    }
    if (kind === "unassigned_one_sided") {
      return "这条分歧引用的部分主张未归入任何立场簇；根据已归属主张，目前只看到一方提出这一点。";
    }
    if (kind === "no_participants") {
      return "这条分歧引用的主张未归入任何立场簇，暂不判断其关系；其他有出处的判断不因此失效。";
    }
    return "";
  }

  /**
   * 对单条分歧做对账：派生 participants、过滤交锋句、按少卡规则处理假对撞 / 数据缺口。
   * 不改句子文本，不自动重跑 merge。
   */

  const COLLISION_KINDS = new Set(["same_layer_opposition", "cross_layer_collision", "false_opposition"]);

  function loadJudgement() {
    if (typeof require !== "function") return null;
    try {
      const path = require("path");
      return require(path.join(__dirname, "../src/core/judgement.js"));
    } catch (err) {
      try {
        return require("./judgement.js");
      } catch (err2) {
        return null;
      }
    }
  }

  function buildClaimsMapFromPositions(positions) {
    const map = new Map();
    for (const p of Array.isArray(positions) ? positions : []) {
      for (const c of Array.isArray(p.claims) ? p.claims : []) {
        if (c && isNonEmptyString(c.id) && !map.has(c.id.trim())) map.set(c.id.trim(), c);
      }
    }
    return map;
  }

  /**
   * 按已归属主张派生对撞类型（忽略未归属 / noise claim）。
   * 已有双方时，结果只可能是同层对立 / 跨层对撞 / 假对立，不会是 one_sided 或 unresolved。
   */
  function deriveCollisionKind(src, positions, derived, positionsByClaimId, options) {
    const judgement = (options && options.judgement) || loadJudgement();
    if (judgement && typeof judgement.enrichCrux === "function") {
      const claimsMap =
        options && options.claimsMap instanceof Map
          ? options.claimsMap
          : buildClaimsMapFromPositions(positions);
      const inferred = judgement.enrichCrux(
        {
          ...src,
          claim_ids: derived.assigned.slice(),
          relation_kind: null
        },
        claimsMap,
        { positionsByClaimId }
      );
      if (inferred && COLLISION_KINDS.has(inferred.relation_kind)) {
        return {
          relation_kind: inferred.relation_kind,
          bearing: inferred.bearing || (inferred.relation_kind === "false_opposition" ? "not_bearing" : "core"),
          false_opposition_reason: inferred.false_opposition_reason || ""
        };
      }
    }
    if (COLLISION_KINDS.has(src && src.relation_kind)) {
      return {
        relation_kind: src.relation_kind,
        bearing: src.bearing || (src.relation_kind === "false_opposition" ? "not_bearing" : "core"),
        false_opposition_reason: src.false_opposition_reason || ""
      };
    }
    return { relation_kind: "same_layer_opposition", bearing: "core", false_opposition_reason: "" };
  }

  function reconcileCrux(crux, positions, options) {
    const src = crux && typeof crux === "object" ? { ...crux } : {};
    if (src.verdict && typeof src.verdict === "object") src.verdict = { ...src.verdict };
    const map = options && options.positionsByClaimId instanceof Map
      ? options.positionsByClaimId
      : buildPositionsByClaimId(positions);
    const derived = deriveParticipants(src, positions, map);
    const participants = derived.participants;
    const unassigned = derived.unassigned;
    const before = {
      relation_kind: src.relation_kind || "",
      dispute_lines: Array.isArray(src.dispute_lines)
        ? src.dispute_lines.map((l) => ({ side: l && l.side, text: l && l.text }))
        : [],
      participants: Array.isArray(src.participants) ? src.participants.slice() : [],
      local_degradation: Boolean(src.local_degradation)
    };

    let relation_kind = src.relation_kind || "";
    let degraded = false;
    let degradeKind = "";
    let inferredMeta = null;

    if (participants.length === 0) {
      // 全部 claim 未归属：才降为 unresolved
      relation_kind = "unresolved";
      if (unassigned.length > 0) {
        degraded = true;
        degradeKind = "no_participants";
      }
    } else if (participants.length === 1) {
      relation_kind = "one_sided";
      if (unassigned.length > 0) {
        degraded = true;
        degradeKind = "unassigned_one_sided";
      }
    } else {
      // 已派出双方：绝对不要 one_sided，也不要因夹了未归属主张改成 unresolved。
      // 对撞类型 = 去掉未归属主张后、按同一套派生规则会得到的那种。
      if (unassigned.length > 0) {
        degraded = true;
        degradeKind = "unassigned_two_sided";
      }
      inferredMeta = deriveCollisionKind(src, positions, derived, map, options);
      relation_kind = inferredMeta.relation_kind;
    }

    const oneSided = relation_kind === "one_sided" || participants.length <= 1;
    const { kept, dropped } = filterDisputeLines(src.dispute_lines, positions, participants, {
      oneSided
    });

    const next = { ...src };
    next.participants = participants;
    next.unassigned_claim_ids = unassigned;
    next.dispute_lines = kept;
    next.relation_kind = relation_kind;
    if (inferredMeta) {
      if (inferredMeta.bearing) next.bearing = inferredMeta.bearing;
      if (Object.prototype.hasOwnProperty.call(inferredMeta, "false_opposition_reason")) {
        next.false_opposition_reason = inferredMeta.false_opposition_reason || "";
      }
      if (relation_kind !== "one_sided") next.one_sided_note = "";
    }
    if (relation_kind === "one_sided" || relation_kind === "unresolved" || relation_kind === "false_opposition") {
      next.bearing = "not_bearing";
    } else if (inferredMeta && inferredMeta.bearing) {
      next.bearing = inferredMeta.bearing;
    }
    if (degraded) {
      next.local_degradation = true;
      const note = degradationNote(degradeKind);
      // 双方已对上的数据缺口：若旧注还写「暂不判断」，必须换成现在的口径
      if (
        !isNonEmptyString(next.local_degradation_note) ||
        (degradeKind === "unassigned_two_sided" && String(next.local_degradation_note).includes("暂不判断"))
      ) {
        next.local_degradation_note = note;
      }
    } else if (next.local_degradation == null) {
      next.local_degradation = false;
    }

    const changed =
      JSON.stringify(before.dispute_lines) !== JSON.stringify(kept) ||
      before.relation_kind !== relation_kind ||
      JSON.stringify(before.participants) !== JSON.stringify(participants) ||
      Boolean(before.local_degradation) !== Boolean(next.local_degradation);

    return {
      crux: next,
      changed,
      report: {
        participants,
        unassigned_claim_ids: unassigned,
        relation_kind_before: before.relation_kind,
        relation_kind_after: relation_kind,
        dropped_lines: dropped,
        degraded,
        degrade_kind: degradeKind,
        before,
        after: {
          relation_kind,
          dispute_lines: kept,
          participants,
          local_degradation: Boolean(next.local_degradation)
        }
      }
    };
  }

  function reconcileCruxes(cruxes, positions, options) {
    const map = options && options.positionsByClaimId instanceof Map
      ? options.positionsByClaimId
      : buildPositionsByClaimId(positions);
    const out = [];
    const reports = [];
    let droppedCount = 0;
    let degradedCount = 0;
    for (const cx of Array.isArray(cruxes) ? cruxes : []) {
      const rec = reconcileCrux(cx, positions, { ...options, positionsByClaimId: map });
      out.push(rec.crux);
      reports.push(rec.report);
      droppedCount += rec.report.dropped_lines.length;
      if (rec.report.degraded) degradedCount += 1;
      if (options && options.log && (rec.report.dropped_lines.length || rec.report.degraded)) {
        const q = (cx && cx.question) || "";
        console.log(
          `[consistency] 「${q}」参与方=${rec.report.participants.join("/") || "无"} 删句=${rec.report.dropped_lines.length}` +
            (rec.report.degraded ? ` 降级=${rec.report.degrade_kind}` : "")
        );
      }
    }
    return {
      cruxes: out,
      reports,
      droppedCount,
      degradedCount
    };
  }

  /**
   * 档案 / 地图共用的「某分歧卷入了哪些立场」：只读 participants（或同源派生），
   * hits 取该立场下 id 落在 claim_ids 里的主张。在归属内的立场一律不是「次要牵连」。
   */
  function cruxPositionLinks(crux, positions, positionsByClaimId) {
    const parts = participantsOf(crux, positions, positionsByClaimId);
    const claimIds = new Set(cruxClaimIds(crux));
    const list = Array.isArray(positions) ? positions : [];
    const byId = new Map();
    for (const p of list) {
      const pid = positionIdOf(p);
      if (pid) byId.set(pid, p);
    }
    const links = [];
    for (const pid of parts) {
      const pos = byId.get(pid);
      if (!pos) continue;
      const hits = (Array.isArray(pos.claims) ? pos.claims : []).filter(
        (c) => c && isNonEmptyString(c.id) && claimIds.has(c.id.trim())
      );
      links.push({ pos, hits, major: true });
    }
    return links;
  }

  function sidesOfLines(lines) {
    const set = new Set();
    for (const l of Array.isArray(lines) ? lines : []) {
      const s = l && isNonEmptyString(l.side) ? l.side.trim() : "";
      if (s) set.add(s);
    }
    return [...set];
  }

  /**
   * 全库一致性检查（供测试与迁移验收）。对象可以是题库里的一道题。
   */
  function inspectQuestion(analysis) {
    const S = analysis && typeof analysis === "object" ? analysis : {};
    const positions = Array.isArray(S.positions) ? S.positions : [];
    const cruxes = Array.isArray(S.cruxes) ? S.cruxes : [];
    const map = buildPositionsByClaimId(positions);
    const issues = [];
    cruxes.forEach((cx, i) => {
      const derived = deriveParticipants(cx, positions, map);
      const parts = participantsOf(cx, positions, map);
      const links = cruxPositionLinks(cx, positions, map);
      const linkIds = links.map((l) => positionIdOf(l.pos));
      const sides = sidesOfLines(cx.dispute_lines);
      if (cx.relation_kind === "one_sided" && sides.length >= 2) {
        issues.push({ index: i, kind: "one_sided_multi_side", question: cx.question, sides, participants: parts });
      }
      for (const s of sides) {
        const resolved = resolveSide(s, positions) || s;
        if (!parts.includes(resolved) && !parts.includes(s)) {
          issues.push({ index: i, kind: "side_not_in_participants", question: cx.question, side: s, participants: parts });
        }
      }
      if (derived.unassigned.length && !cx.local_degradation) {
        issues.push({
          index: i,
          kind: "unassigned_without_degradation",
          question: cx.question,
          unassigned: derived.unassigned
        });
      }
      if (parts.length >= 2 && cx.relation_kind === "unresolved") {
        issues.push({
          index: i,
          kind: "two_sided_unresolved",
          question: cx.question,
          participants: parts
        });
      }
      if (parts.length >= 2 && cx.relation_kind === "one_sided") {
        issues.push({
          index: i,
          kind: "two_sided_one_sided",
          question: cx.question,
          participants: parts
        });
      }
      const a = parts.join("\u0001");
      const b = linkIds.join("\u0001");
      if (a !== b) {
        issues.push({
          index: i,
          kind: "map_dossier_mismatch",
          question: cx.question,
          map: linkIds,
          dossier: parts
        });
      }
    });
    const bars = Array.isArray(S.verdict_bar) ? S.verdict_bar : [];
    bars.forEach((b, i) => {
      const hasStatus =
        (b && isNonEmptyString(b.label) && KNOWN_VERDICT_STATUS.has(b.label.trim())) ||
        (b && (b.coverage === "full" || b.coverage === "partial" || b.coverage === "none"));
      if (!hasStatus) {
        issues.push({ index: i, kind: "verdict_bar_no_status", checked: b && b.checked });
      }
    });
    return { issues, cruxCount: cruxes.length, barCount: bars.length };
  }

  function backfillVerdictBarStatus(analysis) {
    const S = analysis && typeof analysis === "object" ? analysis : {};
    const bars = Array.isArray(S.verdict_bar) ? S.verdict_bar.map((b) => (b && typeof b === "object" ? { ...b } : b)) : [];
    const cruxes = Array.isArray(S.cruxes) ? S.cruxes : [];
    let changed = 0;
    bars.forEach((b) => {
      if (!b || typeof b !== "object") return;
      const hasStatus =
        (isNonEmptyString(b.label) && KNOWN_VERDICT_STATUS.has(b.label.trim())) ||
        b.coverage === "full" ||
        b.coverage === "partial" ||
        b.coverage === "none";
      if (hasStatus) return;
      const hit = cruxes.find((cx) => {
        if (!cx || !cx.verdict) return false;
        const v = cx.verdict;
        return (
          (isNonEmptyString(b.checked) && (v.basis_text === b.checked || v.evidence === b.checked)) ||
          (isNonEmptyString(b.basis) && (v.basis_title === b.basis || v.evidence === b.basis))
        );
      });
      if (hit && hit.verdict && isNonEmptyString(hit.verdict.label)) {
        b.label = hit.verdict.label.trim();
        if (!b.coverage && (hit.verdict.coverage === "full" || hit.verdict.coverage === "partial" || hit.verdict.coverage === "none")) {
          b.coverage = hit.verdict.coverage;
        } else if (!b.coverage && b.label === "部分核实") {
          b.coverage = "partial";
        } else if (!b.coverage && b.label === "属实") {
          b.coverage = "full";
        }
        changed += 1;
      }
    });
    return { verdict_bar: bars, changed };
  }

  return {
    KNOWN_VERDICT_STATUS,
    buildPositionsByClaimId,
    resolveSide,
    deriveParticipants,
    participantsOf,
    filterDisputeLines,
    reconcileCrux,
    reconcileCruxes,
    cruxPositionLinks,
    inspectQuestion,
    backfillVerdictBarStatus,
    sidesOfLines
  };
});
