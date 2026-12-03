"use strict";

const fs = require("fs");
const path = require("path");
const { getEnv, getPrompt, renderPrompt, callLlmJson } = require("./env");
const { validateClaim, validateAnalysis, normalizeSourceEntry } = require("./validate");
const { assertFactMatch, buildPartialScopeNote, checkPredicateMatch } = require("./fact-match");
const { finalizeLiveMergeAnalysis } = require("./preset-lock");
const { applyClaimStanceConsistency } = require("./claim-stance-consistency");

const FIXTURES_DIR = path.resolve(__dirname, "../../fixtures");
const FACTS_PATH = path.resolve(__dirname, "../../data/facts.json");
const LAYER_RANK = { L1: 1, L2: 2, L3: 3, L4: 4, L5: 5, L6: 6 };
const VALID_FACT_VERDICTS = new Set(["属实", "错误", "条件成立"]);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorResponse(status, code, message) {
  return {
    status,
    body: {
      ok: false,
      error: { code, message }
    }
  };
}

/**
 * 从请求体 body.sources 构建 Map<item_id, {title?, author, url, voteup}>。
 * 缺失、为 null 或非对象时返回空 Map，不报错。
 */
function buildSourcesMap(rawSources) {
  const map = new Map();
  if (!rawSources || typeof rawSources !== "object" || Array.isArray(rawSources)) {
    return map;
  }
  for (const [key, val] of Object.entries(rawSources)) {
    const id = typeof key === "string" ? key.trim() : "";
    if (!id) continue;
    const entry = normalizeSourceEntry(val);
    if (val && typeof val === "object" && !Array.isArray(val) && typeof val.title === "string") {
      entry.title = val.title;
    }
    map.set(id, entry);
  }
  return map;
}

/**
 * 收集并校验入参 parts 传入的全部 claims（保留 l3_kind，若有跨片重名 ID 自动顺延避免撞车）。
 */
function collectPassedClaims(parts) {
  const passedClaims = [];
  const passedClaimsMap = new Map();
  let autoSeq = 1;

  for (const part of parts) {
    if (!part || !Array.isArray(part.claims)) continue;
    for (const candidate of part.claims) {
      const res = validateClaim(candidate, null, { allowSource: false });
      if (!res.ok) continue;
      let finalId = res.claim.id;
      if (passedClaimsMap.has(finalId)) {
        while (passedClaimsMap.has(`c${autoSeq}`)) autoSeq += 1;
        finalId = `c${autoSeq}`;
      }
      const normalized = finalId === res.claim.id ? res.claim : { ...res.claim, id: finalId };
      passedClaimsMap.set(finalId, normalized);
      passedClaims.push(normalized);
    }
  }
  return { passedClaims, passedClaimsMap };
}

/**
 * 加载条文命题库（若不存在则静默返回空候选）并粗筛 top-3 候选命题。
 * factsSource 支持传入文件路径（首次从磁盘加载并构建 factsMap）或已加载的 Map（P2 后按每条 cx.question 二次召回复用同一套打分）。
 */
function loadFactCandidates(passedClaims, question = "", factsSource = FACTS_PATH) {
  let factsMap;
  let validFacts;

  if (factsSource instanceof Map) {
    factsMap = factsSource;
    validFacts = [...factsSource.values()].filter((f) => f && typeof f === "object" && typeof f.id === "string");
  } else {
    factsMap = new Map();
    if (!factsSource || !fs.existsSync(factsSource)) {
      return { candidatesText: "", factsMap, candidates: [] };
    }

    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(factsSource, "utf8"));
    } catch {
      return { candidatesText: "", factsMap, candidates: [] };
    }

    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.facts)
        ? parsed.facts
        : [];

    validFacts = [];
    for (const item of rawList) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      if (typeof item.id !== "string" || !item.id.trim()) continue;
      if (factsMap.has(item.id.trim())) continue;
      if (!VALID_FACT_VERDICTS.has(item.verdict)) continue;
      if (item.verdict === "错误" && (typeof item.correction !== "string" || !item.correction.trim())) continue;
      if (typeof item.basis_url !== "string" || !item.basis_url.startsWith("http")) continue;
      if (typeof item.basis_text !== "string" || item.basis_text.trim().length < 20) continue;
      if (typeof item.as_of !== "string" || !item.as_of.trim()) continue;
      if (typeof item.claim !== "string" || !item.claim.trim()) continue;

      const cleanFact = {
        id: item.id.trim(),
        claim: item.claim.trim(),
        keywords: Array.isArray(item.keywords) ? item.keywords.filter((k) => typeof k === "string" && k.trim()) : [],
        verdict: item.verdict,
        correction: typeof item.correction === "string" ? item.correction : "",
        basis_title: typeof item.basis_title === "string" ? item.basis_title : "",
        basis_text: item.basis_text.trim(),
        basis_url: item.basis_url,
        as_of: item.as_of.trim(),
        scope_note: typeof item.scope_note === "string" && item.scope_note ? item.scope_note : "只核了这一句，其余未核",
        predicate: typeof item.predicate === "string" ? item.predicate.trim() : "",
        subject: typeof item.subject === "string" ? item.subject.trim() : "",
        conditions: Array.isArray(item.conditions)
          ? item.conditions.filter((c) => typeof c === "string" && c.trim()).map((c) => c.trim())
          : []
      };
      factsMap.set(cleanFact.id, cleanFact);
      validFacts.push(cleanFact);
    }
  }

  if (validFacts.length === 0) {
    return { candidatesText: "", factsMap, candidates: [] };
  }

  const qText = String(question || "");
  const l3Texts = (passedClaims || [])
    .filter((c) => c && (c.layer === "L3" || c.layer === "L1"))
    .map((c) => `${c.text || ""} ${c.quote || ""}`)
    .join(" ");

  const scored = validFacts
    .map((f) => {
      let qHits = 0;
      let cHits = 0;
      for (const kw of f.keywords) {
        const trimmed = kw.trim();
        if (!trimmed) continue;
        // 避免泛词「加班」把「加班费 / 加班工资」误计为工时类命中
        const kwMatch = (text) =>
          trimmed === "加班" ? /加班(?!费|工资)/.test(text) : text.includes(trimmed);
        if (kwMatch(qText)) qHits += 1;
        if (kwMatch(l3Texts)) cHits += 1;
      }
      const score = qHits * 2 + cHits;
      const predAligned = Boolean(qText.trim() && checkPredicateMatch(qText, f).ok);
      return { fact: f, qHits, cHits, score, predAligned };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score || b.qHits - a.qHits);

  // 同域必进：在 question 上命中 >=1 的条目优先进入候选（当超过 3 条且问句有明确焦点谓词时，优先保留谓词对齐项，同组仍按排序键 qHits*2+cHits 取前 3）
  const questionMatched = scored
    .filter((x) => x.qHits >= 1)
    .sort((a, b) => Number(b.predAligned) - Number(a.predAligned) || b.score - a.score || b.qHits - a.qHits);
  let selected;
  if (questionMatched.length >= 3) {
    selected = questionMatched.slice(0, 3);
  } else {
    const restHigh = scored.filter((x) => x.qHits === 0 && x.cHits >= 2);
    const restLow = scored.filter((x) => x.qHits === 0 && x.cHits === 1);
    selected = [...questionMatched, ...restHigh, ...restLow].slice(0, 3);
  }

  const candidates = selected.map((x) => x.fact);
  const candidatesText = selected
    .map((x) => {
      const pred = x.fact.predicate || "未标";
      const obj =
        Array.isArray(x.fact.conditions) && x.fact.conditions.length > 0
          ? x.fact.conditions.join("·")
          : x.fact.subject || "一般情形";
      return `${x.fact.id} ${x.fact.claim}（${x.fact.verdict}）｜谓词=${pred} 客体=${obj}`;
    })
    .join("\n");

  return { candidatesText, factsMap, candidates };
}

/**
 * 按 prompt抽取.md §4.3 构造 P2 user 消息（L1->L6 排序，原话截 40 字）。
 */
function buildMergeUserPrompt(question, passedClaims) {
  const sorted = [...(passedClaims || [])].sort(
    (a, b) => (LAYER_RANK[a.layer] || 99) - (LAYER_RANK[b.layer] || 99)
  );
  const distinctItems = new Set(sorted.map((c) => c.item_id)).size;

  const lines = sorted.map((c) => {
    const l3Tag = c.layer === "L3" && c.l3_kind ? c.l3_kind : "-";
    const qStr = typeof c.quote === "string" ? c.quote : "";
    const shortQuote = qStr.length > 40 ? `${qStr.slice(0, 40)}…` : qStr;
    return `${c.id} [${c.layer}|${l3Tag}|${c.tier}] ${c.text}\n   原话：「${shortQuote}」`;
  });

  return `【问题】${String(question || "").trim()}\n\n【主张】共 ${sorted.length} 条，来自 ${distinctItems} 条知乎内容\n${lines.join("\n")}`;
}

/**
 * 按 crux 自身 claim_ids（缺失时回退到同层 claims）计算关联的站内原始回答（去重并按 voteup 降序，最多 5 条）。
 */
function computeRelatedSources(
  cruxLayer,
  layerSourceClaimId,
  passedClaims,
  passedClaimsMap,
  sourcesMap,
  claimIds = []
) {
  const itemIds = new Set();
  const validClaimIds = [];
  if (Array.isArray(claimIds) && passedClaimsMap instanceof Map) {
    for (const rawId of claimIds) {
      const cid = typeof rawId === "string" ? rawId.trim() : "";
      if (cid && passedClaimsMap.has(cid)) {
        validClaimIds.push(cid);
      }
    }
  }

  if (validClaimIds.length > 0) {
    for (const cid of validClaimIds) {
      const cl = passedClaimsMap.get(cid);
      if (cl && cl.item_id) itemIds.add(cl.item_id);
    }
    if (layerSourceClaimId && passedClaimsMap.has(layerSourceClaimId)) {
      const srcClaim = passedClaimsMap.get(layerSourceClaimId);
      if (srcClaim && srcClaim.item_id) itemIds.add(srcClaim.item_id);
    }
  } else {
    if (layerSourceClaimId && passedClaimsMap instanceof Map) {
      const srcClaim = passedClaimsMap.get(layerSourceClaimId);
      if (srcClaim && srcClaim.item_id) {
        itemIds.add(srcClaim.item_id);
      }
    }
    for (const c of passedClaims || []) {
      if (c && c.layer === cruxLayer && c.item_id) {
        itemIds.add(c.item_id);
      }
    }
  }

  const matched = [];
  if (sourcesMap instanceof Map) {
    for (const itemId of itemIds) {
      const s = sourcesMap.get(itemId);
      if (!s) continue;
      matched.push({
        id: itemId,
        title: s.title || (s.author ? `${s.author} 的知乎回答` : "知乎回答"),
        author: s.author || "",
        url: s.url || "",
        voteup: typeof s.voteup === "number" && Number.isFinite(s.voteup) ? s.voteup : 0
      });
    }
  }

  matched.sort((a, b) => (b.voteup || 0) - (a.voteup || 0));
  return {
    related_count: matched.length,
    related_sources: matched.slice(0, 5)
  };
}

/**
 * 排序关键分歧：有条文原文（basis_text）的优先，其次 high 可裁决，保持同类相对顺序。
 */
function sortCruxesByVerifiability(cruxes) {
  return [...(cruxes || [])]
    .map((cx, idx) => ({ cx, idx }))
    .sort((a, b) => {
      const aHasBasis = Boolean(a.cx && a.cx.verdict && a.cx.verdict.basis_text);
      const bHasBasis = Boolean(b.cx && b.cx.verdict && b.cx.verdict.basis_text);
      if (aHasBasis !== bHasBasis) return aHasBasis ? -1 : 1;
      const aHigh = a.cx && a.cx.adjudicability === "high";
      const bHigh = b.cx && b.cx.adjudicability === "high";
      if (aHigh !== bHigh) return aHigh ? -1 : 1;
      return a.idx - b.idx;
    })
    .map((x) => x.cx);
}

/**
 * 在二次召回的通过结果中按覆盖档位挑选挂载对象。
 * 先取 full，若无再取 partial；同一档内优先 covered 更长、再优先 uncovered 更短；
 * 若仍并列且模型所选在并列集合中则保留模型选择，否则按召回顺序取前一条。
 */
function pickPassingFactByCoverage(passing, modelFactRef) {
  if (!Array.isArray(passing) || passing.length === 0) return null;
  const full = passing.filter((p) => p.gate && p.gate.coverage === "full");
  const pool = full.length > 0 ? full : passing.filter((p) => p.gate && p.gate.coverage === "partial");
  if (pool.length === 0) return null;

  const coveredLen = (item) => (Array.isArray(item.gate.covered) ? item.gate.covered.length : 0);
  const uncoveredLen = (item) => (Array.isArray(item.gate.uncovered) ? item.gate.uncovered.length : 0);

  let bestCovered = coveredLen(pool[0]);
  let bestUncovered = uncoveredLen(pool[0]);
  for (const item of pool) {
    const covered = coveredLen(item);
    const uncovered = uncoveredLen(item);
    if (covered > bestCovered || (covered === bestCovered && uncovered < bestUncovered)) {
      bestCovered = covered;
      bestUncovered = uncovered;
    }
  }

  const tied = pool.filter(
    (item) => coveredLen(item) === bestCovered && uncoveredLen(item) === bestUncovered
  );
  if (typeof modelFactRef === "string" && modelFactRef) {
    const modelPick = tied.find((item) => item.fact && item.fact.id === modelFactRef);
    if (modelPick) return modelPick;
  }
  return tied[0];
}

/**
 * P2 产出 cruxes 之后，按每条分歧问句二次召回（复用 loadFactCandidates 与四信号门），
 * 只在该次前 3 候选的通过结果里挑选挂载对象。
 * 模型给出的 verdict_ref 若不在这 3 条里，仍可对其跑闸门，但只用于记录 match_rejected，不能凭它挂载。
 * 二次召回候选全部不通过时，若模型所选被拒，则保留 match_rejected。
 */
function selectMountedFactFromSecondaryRecall({ question, modelFactRef, passedClaims, factsMap }) {
  const recallSource = factsMap instanceof Map ? factsMap : FACTS_PATH;
  const recalled = loadFactCandidates(passedClaims, question, recallSource);
  const lookup =
    recalled.factsMap instanceof Map && recalled.factsMap.size > 0
      ? recalled.factsMap
      : factsMap instanceof Map
        ? factsMap
        : new Map();
  const candidates = Array.isArray(recalled.candidates) ? recalled.candidates : [];
  const candidateIds = new Set(candidates.map((fact) => fact && fact.id).filter(Boolean));

  const passing = [];
  const gateById = new Map();
  for (const fact of candidates) {
    const gate = assertFactMatch(question, fact);
    gateById.set(fact.id, gate);
    if (gate && gate.ok) passing.push({ fact, gate });
  }

  let matchRejected = null;
  const modelFact =
    typeof modelFactRef === "string" && modelFactRef ? lookup.get(modelFactRef) : null;
  if (modelFact) {
    const modelGate = candidateIds.has(modelFact.id)
      ? gateById.get(modelFact.id) || assertFactMatch(question, modelFact)
      : assertFactMatch(question, modelFact);
    if (modelGate && !modelGate.ok) {
      matchRejected = {
        fact_id: modelFact.id,
        stage: modelGate.stage,
        reason: modelGate.reason
      };
    }
  }

  const selected = pickPassingFactByCoverage(passing, modelFactRef);
  if (!selected) {
    return { matchedFact: null, gate: null, matchRejected };
  }
  return { matchedFact: selected.fact, gate: selected.gate, matchRejected: null };
}

/**
 * 将 P2 模型输出的 JSON 回填完整 Claim、source、cruxes 与统计字段，并过 validateAnalysis。
 */
function assembleMergeAnalysis({
  llmData,
  question,
  passedClaims,
  passedClaimsMap,
  sourcesMap,
  factsMap,
  partsCount
}) {
  const data = llmData && typeof llmData === "object" ? llmData : {};
  const todayIso = new Date().toISOString().slice(0, 10);

  const assignedClaimIds = new Set();
  const positions = [];
  if (Array.isArray(data.positions)) {
    data.positions.forEach((p, idx) => {
      if (!p || typeof p !== "object") return;
      const claimIds = Array.isArray(p.claim_ids) ? p.claim_ids : [];
      const claims = [];
      for (const rawId of claimIds) {
        const cid = typeof rawId === "string" ? rawId.trim() : "";
        if (!cid || assignedClaimIds.has(cid)) continue;
        const found = passedClaimsMap.get(cid);
        if (!found) continue;
        assignedClaimIds.add(cid);
        claims.push(found);
      }
      if (claims.length === 0) return;
      positions.push({
        id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : String.fromCharCode(65 + idx),
        label: typeof p.label === "string" ? p.label.trim() : "",
        steelman: typeof p.steelman === "string" ? p.steelman : "",
        claims
      });
    });
  }

  const verdict_bar = [];
  const seenVerdictFactIds = new Set();
  const cruxes = [];
  if (Array.isArray(data.cruxes)) {
    for (const cx of data.cruxes) {
      if (!cx || typeof cx !== "object" || typeof cx.question !== "string" || !cx.question.trim()) {
        continue;
      }
      const refFromField =
        typeof cx.layer_source_claim_id === "string" ? cx.layer_source_claim_id.trim() : "";
      const fallbackFromIds = Array.isArray(cx.claim_ids)
        ? cx.claim_ids.find((id) => typeof id === "string" && passedClaimsMap.has(id.trim())) || ""
        : "";
      const layerSourceId = passedClaimsMap.has(refFromField)
        ? refFromField
        : fallbackFromIds.trim();

      const sourceClaim = layerSourceId ? passedClaimsMap.get(layerSourceId) : null;
      const cruxLayer = sourceClaim ? sourceClaim.layer : cx.layer || "L5";
      const cruxAdj =
        sourceClaim && (sourceClaim.layer === "L1" || (sourceClaim.layer === "L3" && sourceClaim.l3_kind === "statute"))
          ? "high"
          : "low";

      const factRef = typeof cx.verdict_ref === "string" ? cx.verdict_ref.trim() : "";
      const selection = selectMountedFactFromSecondaryRecall({
        question: cx.question,
        modelFactRef: factRef,
        passedClaims,
        factsMap
      });
      const matchedFact = selection.matchedFact;
      const gate = selection.gate;

      let verdict;
      let finalVerdictRef = null;
      let matchRejected = null;
      if (matchedFact && gate && gate.ok) {
        if (gate.coverage === "partial") {
          finalVerdictRef = matchedFact.id;
          const partialScope = buildPartialScopeNote(cx.question, matchedFact, gate);
          verdict = {
            label: "部分核实",
            coverage: "partial",
            evidence: matchedFact.basis_title,
            as_of: matchedFact.as_of,
            basis_title: matchedFact.basis_title,
            basis_text: matchedFact.basis_text,
            basis_url: matchedFact.basis_url,
            scope_note: partialScope
          };
          if (
            matchedFact.verdict !== "待查证" &&
            !seenVerdictFactIds.has(matchedFact.id) &&
            verdict_bar.length < 3
          ) {
            seenVerdictFactIds.add(matchedFact.id);
            const checkedText =
              matchedFact.verdict === "错误" && matchedFact.correction
                ? `${matchedFact.claim}（与该条不一致：${matchedFact.correction}）`
                : matchedFact.claim;
            verdict_bar.push({
              checked: checkedText,
              basis: matchedFact.basis_title,
              basis_url: matchedFact.basis_url,
              as_of: matchedFact.as_of,
              scope_note: partialScope,
              coverage: "partial",
              label: "部分核实"
            });
          }
        } else {
          finalVerdictRef = matchedFact.id;
          verdict = {
            label: matchedFact.verdict,
            coverage: "full",
            evidence: matchedFact.basis_title,
            as_of: matchedFact.as_of,
            basis_title: matchedFact.basis_title,
            basis_text: matchedFact.basis_text,
            basis_url: matchedFact.basis_url,
            scope_note: matchedFact.scope_note
          };
          if (
            matchedFact.verdict !== "待查证" &&
            !seenVerdictFactIds.has(matchedFact.id) &&
            verdict_bar.length < 3
          ) {
            seenVerdictFactIds.add(matchedFact.id);
            const checkedText =
              matchedFact.verdict === "错误" && matchedFact.correction
                ? `${matchedFact.claim}（与该条不一致：${matchedFact.correction}）`
                : matchedFact.claim;
            verdict_bar.push({
              checked: checkedText,
              basis: matchedFact.basis_title,
              basis_url: matchedFact.basis_url,
              as_of: matchedFact.as_of,
              scope_note: matchedFact.scope_note
            });
          }
        }
      } else {
        matchRejected = selection.matchRejected;
        const ev =
          typeof cx.verdict_evidence === "string" && cx.verdict_evidence.trim()
            ? cx.verdict_evidence.trim()
            : "暂未核查";
        verdict = {
          label: "暂未核查",
          evidence: ev,
          as_of: todayIso
        };
      }

      const explicitClaimIds = [];
      if (Array.isArray(cx.claim_ids)) {
        const seen = new Set();
        for (const rawId of cx.claim_ids) {
          const cid = typeof rawId === "string" ? rawId.trim() : "";
          if (!cid || seen.has(cid) || !passedClaimsMap.has(cid)) continue;
          seen.add(cid);
          explicitClaimIds.push(cid);
        }
      }
      const normalizedClaimIds =
        layerSourceId && !explicitClaimIds.includes(layerSourceId)
          ? [layerSourceId, ...explicitClaimIds]
          : [...explicitClaimIds];

      const { related_count, related_sources } = computeRelatedSources(
        cruxLayer,
        layerSourceId,
        passedClaims,
        passedClaimsMap,
        sourcesMap,
        explicitClaimIds
      );

      const cruxEntry = {
        question: cx.question.trim(),
        layer_source_claim_id: layerSourceId,
        claim_ids: normalizedClaimIds,
        layer: cruxLayer,
        adjudicability: cruxAdj,
        verdict_ref: finalVerdictRef,
        verdict,
        related_count,
        related_sources,
        dispute_lines: Array.isArray(cx.dispute_lines) ? cx.dispute_lines : []
      };
      if (matchRejected) {
        cruxEntry.match_rejected = matchRejected;
      }
      cruxes.push(cruxEntry);
    }
  }

  const sources = [];
  if (sourcesMap instanceof Map) {
    const entries = [...sourcesMap.values()].sort((a, b) => (b.voteup || 0) - (a.voteup || 0));
    for (const s of entries.slice(0, 8)) {
      sources.push({
        title: s.title || (s.author ? `${s.author} 的知乎回答` : "知乎回答"),
        author: s.author || "",
        url: s.url || "",
        voteup: s.voteup || 0
      });
    }
  }

  const assembled = {
    topic: {
      query: String(question || "").trim(),
      type: data.topic_type === "tech" ? "tech" : "social",
      senses: Array.isArray(data.senses) ? data.senses : []
    },
    topic_status: data.topic_status,
    sample_meta: {
      n: 0,
      pages: partsCount || 1,
      note: "知乎站内检索结果，按相关度排序，非随机抽样；本次分析仅针对这些选取材料"
    },
    verdict_bar,
    consensus: Array.isArray(data.consensus) ? data.consensus : [],
    positions,
    cruxes: sortCruxesByVerifiability(cruxes),
    adjudicability: { high: 0, total: 0, ratio: 0 },
    noise: {
      count: 0,
      note:
        typeof data.noise_note === "string" && data.noise_note.trim()
          ? data.noise_note.trim()
          : "纯情绪、贴标签、离题内容"
    },
    sources
  };

  return validateAnalysis(assembled, {
    claims: passedClaims,
    sourcesMap
  });
}

/**
 * 合并多片主张为最终 Analysis。
 * MOCK=1：读取 fixtures/merge.json，并统一由传入 claims 与 body.sources 推导统计、cruxes 与回填 source。
 * MOCK=0：调 P2 LLM 聚类/钢人化/关键分歧，过 validateAnalysis。
 */
async function merge(body) {
  if (
    !body ||
    typeof body !== "object" ||
    !Array.isArray(body.parts) ||
    body.parts.length === 0 ||
    typeof body.question !== "string" ||
    !body.question.trim()
  ) {
    return errorResponse(400, "INVALID_INPUT", "请求体必须包含非空 parts 数组和 question 字符串");
  }

  const env = getEnv();
  const sourcesMap = buildSourcesMap(body.sources);
  const { passedClaims, passedClaimsMap } = collectPassedClaims(body.parts);

  if (env.isMock) {
    await delay(220);

    let raw;
    try {
      const content = fs.readFileSync(path.join(FIXTURES_DIR, "merge.json"), "utf8");
      raw = JSON.parse(content);
    } catch (err) {
      return errorResponse(502, "MERGE_FAILED", `模拟合并读取失败: ${err.message}`);
    }

    if (!raw || typeof raw !== "object" || !raw.analysis || typeof raw.analysis !== "object") {
      return errorResponse(502, "MERGE_FAILED", "模拟合并数据结构无效");
    }

    const analysis = JSON.parse(JSON.stringify(raw.analysis));
    analysis.topic = analysis.topic && typeof analysis.topic === "object" ? analysis.topic : {};
    analysis.topic.query = body.question.trim();

    analysis.sample_meta =
      analysis.sample_meta && typeof analysis.sample_meta === "object" ? analysis.sample_meta : {};
    analysis.sample_meta.pages = body.parts.length;

    // 兼容前端全局重编号 c1..cN 与直接 ID 匹配：按 item_id+text 优先匹配，其次同 item_id 下的 id
    const byItemAndText = new Map();
    for (const c of passedClaims) {
      byItemAndText.set(`${c.item_id}::${c.text}`, c);
    }
    const resolveFixtureClaim = (fc) => {
      if (!fc || typeof fc !== "object") return null;
      const byText = byItemAndText.get(`${fc.item_id}::${fc.text}`);
      if (byText) return byText;
      const byId = typeof fc.id === "string" ? passedClaimsMap.get(fc.id) : null;
      if (byId && byId.item_id === fc.item_id) return byId;
      return null;
    };

    let matchedCount = 0;
    if (Array.isArray(analysis.positions)) {
      for (const pos of analysis.positions) {
        if (!pos || !Array.isArray(pos.claims)) continue;
        for (const fc of pos.claims) {
          if (resolveFixtureClaim(fc)) matchedCount += 1;
        }
      }
    }

    if (matchedCount > 0 && Array.isArray(analysis.positions)) {
      analysis.positions = analysis.positions
        .map((pos) => ({
          ...pos,
          claims: Array.isArray(pos.claims)
            ? pos.claims.map(resolveFixtureClaim).filter(Boolean)
            : []
        }))
        .filter((pos) => pos.claims.length > 0);
    }

    // 同步更新 cruxes[].layer_source_claim_id 并推导 related_sources / related_count
    if (Array.isArray(analysis.cruxes)) {
      const origClaimById = new Map();
      for (const pos of raw.analysis.positions || []) {
        for (const fc of (pos && pos.claims) || []) {
          if (fc && fc.id) origClaimById.set(fc.id, fc);
        }
      }
      for (const cx of analysis.cruxes) {
        if (!cx || typeof cx !== "object") continue;
        if (cx.layer_source_claim_id) {
          const origFc = origClaimById.get(cx.layer_source_claim_id);
          const resolved = resolveFixtureClaim(origFc);
          if (resolved) {
            cx.layer_source_claim_id = resolved.id;
          }
        }
        const srcClaim = cx.layer_source_claim_id ? passedClaimsMap.get(cx.layer_source_claim_id) : null;
        const cxLayer = srcClaim ? srcClaim.layer : cx.layer;
        if (srcClaim) {
          cx.adjudicability =
            srcClaim.layer === "L1" || (srcClaim.layer === "L3" && srcClaim.l3_kind === "statute")
              ? "high"
              : "low";
        }
        const { related_count, related_sources } = computeRelatedSources(
          cxLayer,
          cx.layer_source_claim_id || "",
          passedClaims,
          passedClaimsMap,
          sourcesMap
        );
        cx.verdict_ref =
          cx.verdict && cx.verdict.basis_text && typeof cx.verdict_ref === "string"
            ? cx.verdict_ref
            : null;
        cx.related_count = related_count;
        cx.related_sources = related_sources;
      }
      analysis.cruxes = sortCruxesByVerifiability(analysis.cruxes);
    }

    const cleanAnalysis = validateAnalysis(analysis, {
      claims: passedClaims,
      sourcesMap
    });

    return {
      status: 200,
      body: {
        ok: true,
        analysis: cleanAnalysis
      }
    };
  }

  if (!env.llmApiKey) {
    return errorResponse(501, "NO_KEY", "未配置 LLM_API_KEY");
  }

  if (!getPrompt("p2")) {
    return errorResponse(500, "PROMPT_MISSING", "缺少 p2_merge.txt prompt 文件");
  }

  if (passedClaims.length === 0) {
    return errorResponse(502, "MERGE_FAILED", "没有可用于合并的有效主张");
  }

  // 题目级一次召回：把这次的 candidatesText 喂给 P2。真正挂载不信这次前 3，
  // 而在 assembleMergeAnalysis 里按每条 cx.question 二次召回后再过闸门挑选。
  const { candidatesText, factsMap } = loadFactCandidates(passedClaims, body.question);
  const systemPrompt = renderPrompt("p2", { "{{FACT_CANDIDATES}}": candidatesText });
  const userPrompt = buildMergeUserPrompt(body.question, passedClaims);

  const claimCount = passedClaims.length;
  const maxTokens = Math.min(8000, 1600 + claimCount * 45);

  console.log(
    `[merge] start claims=${claimCount} parts=${body.parts.length} question=${String(body.question || "").slice(0, 30)}`
  );

  const startedAt = Date.now();
  const llmRes = await callLlmJson({
    systemPrompt,
    userPrompt,
    temperature: 0.3,
    maxTokens,
    timeoutMs: 30000
  });
  const elapsed = Date.now() - startedAt;

  if (!llmRes.ok) {
    const attemptCount = Array.isArray(llmRes.attempts) ? llmRes.attempts.length : 0;
    console.error(
      `[merge] fail claims=${claimCount} elapsedMs=${elapsed} kind=${llmRes.kind} status=${llmRes.status || "-"} finish=${llmRes.finishReason || "-"} attempts=${attemptCount} maxTokens=${maxTokens} message=${String(llmRes.message || "").slice(0, 120)}`
    );
    return errorResponse(502, "MERGE_FAILED", llmRes.message);
  }

  // outChars 优先取 env.js 回传的本次成功尝试的原始输出字符数；拿不到时退回序列化长度。
  const okAttempt = Array.isArray(llmRes.attempts)
    ? llmRes.attempts[llmRes.attempts.length - 1]
    : null;
  const outChars =
    okAttempt && typeof okAttempt.outChars === "number"
      ? okAttempt.outChars
      : llmRes.data
        ? JSON.stringify(llmRes.data).length
        : 0;
  console.log(
    `[merge] ok claims=${claimCount} elapsedMs=${elapsed} outChars=${outChars} finish=${llmRes.finishReason || "unknown"} cruxes=${llmRes.data && Array.isArray(llmRes.data.cruxes) ? llmRes.data.cruxes.length : "n/a"} maxTokens=${maxTokens}`
  );

  const assembled = assembleMergeAnalysis({
    llmData: llmRes.data,
    question: body.question,
    passedClaims,
    passedClaimsMap,
    sourcesMap,
    factsMap,
    partsCount: body.parts.length
  });
  const consistent = await applyClaimStanceConsistency(assembled, body.question);
  const cleanAnalysis = finalizeLiveMergeAnalysis(consistent, body.question);

  return {
    status: 200,
    body: {
      ok: true,
      analysis: cleanAnalysis
    }
  };
}

module.exports = {
  merge,
  buildSourcesMap,
  collectPassedClaims,
  loadFactCandidates,
  computeRelatedSources,
  sortCruxesByVerifiability,
  buildMergeUserPrompt,
  assembleMergeAnalysis,
  selectMountedFactFromSecondaryRecall,
  pickPassingFactByCoverage
};
