"use strict";

const { getEnv, getPrompt, callLlmJson, parseLlmJson } = require("./env");

const KINDS = new Set(["near", "support", "new"]);
const LAYERS = new Set(["L1", "L2", "L3", "L4", "L5", "L6"]);
const FILLER_HEAD = /^(嗯+|额+|啊+|哦+|那个|就是说|其实吧|其实呢|我觉得吧|我感觉吧|老实说|跟你说|我想想|怎么说呢|随便说说|我也不知道对不对|大概就是|好像是)[，,、。\s]*/g;
const FILLER_TAIL = /[，,、。\s]*(随便说说|就这样吧|我也不知道对不对|仅供参考|哈哈+|吧)[。！!？?]*$/g;

function errorResponse(status, code, message) {
  return { status, body: { ok: false, error: { code, message } } };
}

function textOf(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
}

function compactMap(input) {
  const positions = Array.isArray(input && input.positions) ? input.positions : [];
  const cruxes = Array.isArray(input && input.cruxes) ? input.cruxes : [];
  const selected = Array.isArray(input && input.selected_evidence) ? input.selected_evidence : [];
  return {
    question: textOf(input && (input.question || input.query)),
    stance: textOf(input && input.stance),
    evidence: textOf(input && input.evidence),
    skipEvidence: Boolean(input && input.skip_evidence),
    needsCheck: input && input.needs_evidence_check !== false && input && input.skip_evidence !== true && !(selected && selected.length),
    selected: selected.map((c) => ({
      id: textOf(c && c.id),
      text: textOf(c && c.text),
      layer: LAYERS.has(c && c.layer) ? c.layer : "",
      position_id: textOf(c && c.position_id)
    })).filter((c) => c.text),
    positions: positions.map((p) => ({
      id: textOf(p && p.id),
      label: textOf(p && p.label),
      steelman: textOf(p && p.steelman),
      claims: (Array.isArray(p && p.claims) ? p.claims : []).slice(0, 10).map((c) => ({
        id: textOf(c && c.id),
        text: textOf(c && c.text),
        layer: LAYERS.has(c && c.layer) ? c.layer : ""
      })).filter((c) => c.text)
    })).filter((p) => p.id),
    cruxes: cruxes.slice(0, 12).map((c) => ({
      question: textOf(c && c.question),
      layer: LAYERS.has(c && c.layer) ? c.layer : "",
      claim_ids: Array.isArray(c && c.claim_ids) ? c.claim_ids.map((id) => textOf(id)).filter(Boolean).slice(0, 12) : []
    }))
  };
}

function tokenize(s) {
  return textOf(s)
    .toLowerCase()
    .split(/[^0-9a-zA-Z\u4e00-\u9fff]+/)
    .filter((w) => w.length >= 2);
}

function overlapScore(a, b) {
  const ca = textOf(a);
  const cb = textOf(b);
  if (!ca || !cb) return 0;
  const ta = new Set(tokenize(ca));
  const tb = tokenize(cb);
  let hit = 0;
  tb.forEach((w) => { if (ta.has(w) || ca.indexOf(w) >= 0) hit += 1; });
  for (let i = 0; i < cb.length - 1; i++) {
    const g = cb.slice(i, i + 2);
    if (/[一-鿿]{2}/.test(g) && ca.indexOf(g) >= 0) hit += 0.5;
  }
  return hit / Math.max((tb.length || 0) + 4, 6);
}

function positionCorpus(p) {
  const claims = (p.claims || []).map((c) => c.text).join(" ");
  return [p.label, p.steelman, claims].join(" ");
}

function bestPosition(positions, text) {
  let best = null;
  let score = 0;
  positions.forEach((p) => {
    const s = overlapScore(positionCorpus(p), text);
    if (s > score) {
      score = s;
      best = p;
    }
  });
  return { position: best, score };
}

function stripFiller(s) {
  let t = textOf(s);
  for (let i = 0; i < 4; i++) t = t.replace(FILLER_HEAD, "");
  t = t.replace(FILLER_TAIL, "");
  return textOf(t);
}

function distillClaim(stance, evidence) {
  const raw = stripFiller(stance || evidence);
  if (!raw) return "";
  // Prefer the most substantial clause, not the opening fragment.
  const parts = raw.split(/[。！？!?\n]+/).map((p) => textOf(p)).filter((p) => p.length >= 6);
  let core = parts.sort((a, b) => b.length - a.length)[0] || raw;
  core = stripFiller(core);
  if (/愿意主动|主动选择|自愿.*996|用加班换/.test(raw)) {
    return "愿意主动选择 996，以加班换取更快成长或期权回报";
  }
  if (/就是剥削|必须抵制|应该抵制/.test(raw)) {
    return "认为 996 是剥削，应当抵制";
  }
  if (/人社部|最高法|典型案例|定为违法|属于违法/.test(raw + " " + evidence)) {
    return "用官方典型案例说明 996 属于违法";
  }
  if (core.length > 40) core = core.slice(0, 40);
  return core;
}

function inferLayers(stance, evidence, selected) {
  const chunks = [];
  const push = (layer, text) => {
    const t = textOf(text);
    if (t) chunks.push({ layer, text: t.slice(0, 80) });
  };
  const classify = (t) => {
    if (/法|条文|条例|人社部|最高法|合法|违法|规定|适用/.test(t)) return "L3";
    if (/会|将会|如果|若|导致|造成|后果|不可持续|一旦/.test(t)) return "L2";
    if (/所谓|指的是|定义|到底是|算不算/.test(t)) return "L4";
    if (/应该|应当|不该|值不值得|抵制|反对|支持|愿意|选择/.test(t)) return "L5";
    if (/期权|回报|房贷|加班费|代价|得利|成长|晋升|我自己/.test(t)) return "L6";
    if (/是|有|已经|案例|数据|事实上/.test(t)) return "L1";
    return "L5";
  };
  (selected || []).forEach((c) => push(c.layer || classify(c.text), c.text));
  const ev = textOf(evidence);
  if (ev) ev.split(/[。；;\n]+/).forEach((part) => { if (textOf(part)) push(classify(part), part); });
  if (!chunks.length && stance) push(classify(stance), distillClaim(stance, evidence) || stance);
  const seen = new Set();
  return chunks.filter((c) => {
    const key = c.layer + ":" + c.text;
    if (seen.has(key)) return false;
    seen.add(key);
    return LAYERS.has(c.layer);
  }).slice(0, 6);
}

function defaultConflicts(positions, targetId) {
  return positions.filter((p) => p.id !== targetId).slice(0, 2).map((p) => ({
    id: p.id,
    why: `和「${p.label || p.id}」不是同一方向。`
  }));
}

function collectCandidates(map) {
  const focus = distillClaim(map.stance, map.evidence) || map.stance;
  const rows = [];
  (map.positions || []).forEach((p) => {
    (p.claims || []).forEach((c, idx) => {
      if (!c.text) return;
      const score = overlapScore(c.text + " " + p.label, focus);
      rows.push({
        id: c.id || (p.id + "-c" + idx),
        text: c.text,
        layer: c.layer || "",
        position_id: p.id,
        position_label: p.label || p.id,
        score
      });
    });
  });
  rows.sort((a, b) => b.score - a.score);
  let picked = rows.filter((r) => r.score >= 0.08).slice(0, 6);
  if (!picked.length) picked = rows.slice(0, 4);
  return picked.map((r) => ({
    id: r.id,
    text: r.text,
    layer: r.layer,
    position_id: r.position_id,
    position_label: r.position_label
  }));
}

function seedDemo(map) {
  const text = `${map.stance} ${map.evidence}`;
  const extracted = distillClaim(map.stance, map.evidence);
  const q = map.question;
  if (!/996/.test(q) && !/躺平/.test(q)) return null;
  if (/996/.test(q)) {
    if (/补充一条|补充一下|补充事实|再补一条|人社部|最高法|典型案例/.test(text)) {
      return {
        needs_evidence: false,
        extracted: extracted || "用官方典型案例说明 996 属于违法",
        kind: "support",
        position_id: "A",
        reason: "你主要是在给已有立场「996是违法剥削，应抵制」补一条可核对的规则或事实依据，不必为此新造一条立场。",
        my_label: "",
        my_summary: "用官方典型案例，补强「996违法」这一侧。",
        layers: [{ layer: "L3", text: textOf(map.evidence || map.stance).slice(0, 80) || "人社部与最高法已认定 996 违法。" }],
        conflicts: [
          { id: "D", why: "「发展阶段与全球结构产物」这边，并不把 996 先当成应被禁止的违法行为。" },
          { id: "B", why: "「现实约束下的无奈选择」承认被迫加班，但不是从条文出发主张抵制。" }
        ]
      };
    }
    if (/愿意主动|主动选择|自愿|用加班换|成长和期权|我支持给愿意加班/.test(text)) {
      return {
        needs_evidence: false,
        extracted: "愿意主动选择 996，以加班换取更快成长或期权回报",
        kind: "new",
        position_id: "",
        reason: "抽出的主张是「愿意主动选择 996，以加班换成长或回报」。这和现有四条都不同：既不是抵制剥削，也不是无奈接受，更不是从效率或阶段解释。它构成一条新的本地立场。",
        my_label: "自愿用加班换成长",
        my_summary: "主动选择 996，以加班换更快成长或期权回报。",
        layers: (map.selected && map.selected.length)
          ? inferLayers(map.stance, map.evidence, map.selected)
          : [
            { layer: "L5", text: "愿意主动选择 996。" },
            { layer: "L6", text: "用加班换更快成长和期权。" }
          ],
        conflicts: [
          { id: "A", why: "「违法剥削、应抵制」反对把 996 当成可以自愿换取回报的安排。" },
          { id: "C", why: "「低效且不可持续」否定加班堆时长能换来更好产出。" }
        ]
      };
    }
    if (/我也认为|我也觉得|就是剥削|必须抵制|应该抵制/.test(text)) {
      return {
        needs_evidence: false,
        extracted: "认为 996 是剥削，应当抵制",
        kind: "near",
        position_id: "A",
        reason: "抽出的主张和已有立场「996是违法剥削，应抵制」方向相同，是站到这一边，而不是只补一条依据，也还不必另开一条新立场。",
        my_label: "996是违法剥削，应抵制",
        my_summary: "认为 996 是剥削，应当抵制。",
        layers: inferLayers(map.stance, map.evidence, map.selected),
        conflicts: [
          { id: "D", why: "「发展阶段与全球结构产物」不把 996 首先看成应被抵制的剥削。" },
          { id: "B", why: "「无奈选择」更强调被迫接受，而不是主张抵制。" }
        ]
      };
    }
  }
  return null;
}

function evidenceIsThin(map) {
  if (map.skipEvidence) return false;
  if (map.selected && map.selected.length) return false;
  if (textOf(map.evidence).length >= 8) return false;
  return Boolean(textOf(map.stance));
}

function mockPlaceView(map, asSuggest) {
  if (asSuggest && evidenceIsThin(map)) {
    const extracted = distillClaim(map.stance, map.evidence);
    const candidates = collectCandidates(map);
    return {
      needs_evidence: true,
      extracted,
      note: candidates.length
        ? "你只写了观点，依据还不够。下面这些都来自当前地图里已有的材料，请勾选你认为用得上的；没有的不能编造。"
        : "当前这张地图的材料里，没有找到和你观点直接相关的候选依据。没有材料就不会编。你可以改观点，或只用已写下的观点继续（依据会标明不足）。",
      candidates
    };
  }
  const seeded = seedDemo(map);
  if (seeded) return seeded;
  const extracted = distillClaim(map.stance, map.evidence);
  const text = `${extracted} ${map.evidence}`;
  const best = bestPosition(map.positions, text);
  const supportCue = /补充|依据|事实是|数据显示|调查|条文|案例/.test(text) || (!map.stance && map.evidence);
  const newCue = /不同的看法|另外一种|我有一个新|我不站在|都不同意/.test(text);
  let kind;
  let positionId = best.position ? best.position.id : "";
  if (newCue || best.score < 0.12 || !best.position) {
    kind = "new";
    if (best.score < 0.12) positionId = "";
  } else if (supportCue || (!map.stance && map.evidence)) {
    kind = "support";
  } else {
    kind = "near";
  }
  const target = map.positions.find((p) => p.id === positionId) || null;
  return {
    needs_evidence: false,
    extracted,
    kind,
    position_id: kind === "new" ? "" : positionId,
    reason: kind === "support"
      ? `你主要是在给已有立场「${(target && target.label) || "其中一条"}」补充依据，不必为此新造一条立场。`
      : kind === "near"
        ? `抽出的主张和已有立场「${(target && target.label) || "其中一条"}」方向接近，是站到这一边。`
        : "抽出的主张和现有各条都不够接近，更适合作为一条只留在本地的新立场。",
    my_label: kind === "new" ? (extracted || "我的立场").slice(0, 16) : (target && target.label) || "",
    my_summary: extracted || textOf(map.stance || map.evidence).slice(0, 48),
    layers: inferLayers(map.stance, map.evidence, map.selected),
    conflicts: defaultConflicts(map.positions, kind === "new" ? "" : positionId)
  };
}

function looksLikePrefixCopy(extracted, stance) {
  const a = textOf(extracted);
  const b = textOf(stance);
  if (!a || !b) return false;
  if (b.indexOf(a) === 0 && a.length >= 8 && a.length <= Math.min(24, b.length)) return true;
  return false;
}

function normalizePlacement(raw, map) {
  const extracted = textOf(raw && raw.extracted) || distillClaim(map.stance, map.evidence);
  const kind = KINDS.has(raw && raw.kind) ? raw.kind : "new";
  const ids = new Set(map.positions.map((p) => p.id));
  let positionId = textOf(raw && raw.position_id);
  if (positionId && !ids.has(positionId)) positionId = "";
  if ((kind === "near" || kind === "support") && !positionId && map.positions[0]) {
    positionId = map.positions[0].id;
  }
  const layers = Array.isArray(raw && raw.layers) ? raw.layers : [];
  const conflicts = Array.isArray(raw && raw.conflicts) ? raw.conflicts : [];
  let myLabel = textOf(raw && raw.my_label).slice(0, 16);
  if (kind === "new" && (!myLabel || looksLikePrefixCopy(myLabel, map.stance))) {
    myLabel = extracted.slice(0, 16);
  }
  return {
    needs_evidence: false,
    extracted: (looksLikePrefixCopy(extracted, map.stance) ? distillClaim(map.stance, map.evidence) : extracted).slice(0, 40),
    kind,
    position_id: kind === "new" ? (ids.has(positionId) ? positionId : "") : positionId,
    reason: textOf(raw && raw.reason).slice(0, 400) || "请确认系统对你这则看法的理解。",
    my_label: myLabel,
    my_summary: textOf(raw && raw.my_summary).slice(0, 80) || extracted,
    layers: layers.map((c) => ({
      layer: LAYERS.has(c && c.layer) ? c.layer : "",
      text: textOf(c && c.text).slice(0, 80)
    })).filter((c) => c.layer && c.text).slice(0, 6),
    conflicts: conflicts.map((c) => ({
      id: textOf(c && c.id),
      why: textOf(c && c.why).slice(0, 80)
    })).filter((c) => ids.has(c.id)).slice(0, 6)
  };
}

function normalizeSuggest(raw, map) {
  const extracted = textOf(raw && raw.extracted) || distillClaim(map.stance, map.evidence);
  const allowed = new Map();
  collectCandidates(map).concat(flattenClaims(map)).forEach((c) => {
    if (c.id) allowed.set(c.id, c);
    allowed.set(c.text, c);
  });
  const cands = Array.isArray(raw && raw.candidates) ? raw.candidates : [];
  const out = [];
  const seen = new Set();
  cands.forEach((c) => {
    const hit = allowed.get(textOf(c && c.id)) || allowed.get(textOf(c && c.text));
    if (!hit || seen.has(hit.id || hit.text)) return;
    seen.add(hit.id || hit.text);
    out.push({
      id: hit.id,
      text: hit.text,
      layer: hit.layer || "",
      position_id: hit.position_id,
      position_label: hit.position_label
    });
  });
  if (!out.length) {
    collectCandidates(map).forEach((c) => {
      if (out.length < 6) out.push(c);
    });
  }
  return {
    needs_evidence: true,
    extracted: extracted.slice(0, 40),
    note: textOf(raw && raw.note) || (out.length
      ? "你只写了观点，依据还不够。请从当前材料里勾选用得上的依据；没有的不会编造。"
      : "当前材料里没有找到可相关的候选依据。没有材料就不会编。你可以改观点，或只用已写下的观点继续。"),
    candidates: out.slice(0, 6)
  };
}

function flattenClaims(map) {
  const rows = [];
  (map.positions || []).forEach((p) => {
    (p.claims || []).forEach((c, idx) => {
      rows.push({
        id: c.id || (p.id + "-c" + idx),
        text: c.text,
        layer: c.layer || "",
        position_id: p.id,
        position_label: p.label || p.id
      });
    });
  });
  return rows;
}

async function placeView(input) {
  const map = compactMap(input || {});
  if (!map.question) return errorResponse(400, "BAD_REQUEST", "缺少当前题目");
  if (!map.stance && !map.evidence && !(map.selected && map.selected.length)) {
    return errorResponse(400, "BAD_REQUEST", "请先写下观点或依据");
  }
  if (!map.positions.length) {
    return errorResponse(400, "BAD_REQUEST", "当前地图还没有立场，无法放入看法");
  }

  const asSuggest = evidenceIsThin(map) && map.needsCheck;
  const env = getEnv();
  if (env.isMock) {
    const raw = mockPlaceView(map, asSuggest);
    if (raw && raw.needs_evidence) {
      return { status: 200, body: { ok: true, mock: true, needs_evidence: true, suggest: normalizeSuggest(raw, map) } };
    }
    return { status: 200, body: { ok: true, mock: true, needs_evidence: false, placement: normalizePlacement(raw, map) } };
  }
  if (!env.llmApiKey) {
    return errorResponse(501, "NO_KEY", "未配置 LLM_API_KEY");
  }
  const systemPrompt = getPrompt("place_view");
  if (!systemPrompt) {
    return errorResponse(500, "NO_PROMPT", "缺少 place-view 提示词");
  }
  const userPrompt = [
    `题目：${map.question}`,
    `needs_evidence_check：${asSuggest ? "true" : "false"}`,
    `skip_evidence：${map.skipEvidence ? "true" : "false"}`,
    `用户观点原文：${map.stance || "（未写）"}`,
    `用户依据原文：${map.evidence || "（未写）"}`,
    `用户已勾选的依据：${map.selected.length ? JSON.stringify(map.selected, null, 2) : "（无）"}`,
    "已有材料主张（只可从这里勾选候选依据，禁止编造）：",
    JSON.stringify(flattenClaims(map), null, 2),
    "已有立场：",
    JSON.stringify(map.positions.map((p) => ({ id: p.id, label: p.label, steelman: p.steelman })), null, 2),
    "已有分歧：",
    JSON.stringify(map.cruxes, null, 2)
  ].join("\n");

  const llmRes = await callLlmJson({
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: 1800,
    timeoutMs: 25000
  });
  if (!llmRes || !llmRes.ok) {
    return errorResponse(502, "LLM_FAILED", (llmRes && llmRes.message) || "分类失败");
  }
  let parsed = llmRes.data;
  if (!parsed || typeof parsed !== "object") {
    try {
      const r = parseLlmJson(llmRes.content || "");
      parsed = r && r.data;
    } catch (err) {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return errorResponse(502, "LLM_PARSE", "模型返回无法解析");
  }
  if (asSuggest && parsed.needs_evidence !== false) {
    return { status: 200, body: { ok: true, mock: false, needs_evidence: true, suggest: normalizeSuggest(parsed, map) } };
  }
  return { status: 200, body: { ok: true, mock: false, needs_evidence: false, placement: normalizePlacement(parsed, map) } };
}

module.exports = { placeView, mockPlaceView, normalizePlacement, compactMap, distillClaim, collectCandidates };
