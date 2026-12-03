(function () {
  "use strict";

  const LAYER_META = {
    L1: { name: "事实", short: "经验事实", title: "事实层", desc: "主要断言现实或历史上的状态、关系或机制。", check: "这是类型标签，不等于已经核实。" },
    L2: { name: "预测", short: "看依据", title: "预测层", desc: "主要断言尚未发生，或\"如果…就会…\"的结果。", check: "可以讨论依据与条件，不当作已发生事实。" },
    L3: { name: "规则", short: "问条文", title: "规则层", desc: "问的是\"按现行条文怎么规定\"或如何适用。", check: "制度文本可查；个案适用与未来执法后果不自动算作可直接核对。" },
    L4: { name: "定义", short: "对口径", title: "定义层", desc: "争的是\"这个词到底指什么\"。", check: "先对齐指称再比较；说清不等于争论已解决。" },
    L5: { name: "价值", short: "问该不该", title: "价值层", desc: "问的是\"应不应该、值不值得\"。", check: "可以检视其事实前提与理由，但没有统一对错可直接判定。" },
    L6: { name: "利益", short: "谁得利", title: "利益层", desc: "立场跟说话人的收益或代价位置有关。", check: "有助于理解立场来源，不是对错已核。" }
  };
  const LAYER = Object.fromEntries(Object.entries(LAYER_META).map(([k, v]) => [k, v.name]));
  const LAYER_SHORT = Object.fromEntries(Object.entries(LAYER_META).map(([k, v]) => [k, v.short]));
  const LAYER_FACE = { L1: "看事实", L2: "看预测", L3: "查规则", L4: "对词义", L5: "看取舍" };
  const LAYER_FACE_CLASS = { L1: "fact", L2: "pred", L3: "rule", L4: "word", L5: "value" };
  function layerFace(code) {
    return LAYER_FACE[code] || "";
  }
  function layerFaceLabel(code) {
    return layerFace(code) || (LAYER_META[code] && LAYER_META[code].name) || "";
  }
  const LAYER_TIP = {
    L1: "看事实：两边争的是这件事是不是这样。",
    L2: "看预测：两边争的是接下来会怎样，或如果这样就会怎样。",
    L3: "查规则：两边争的是按现在的规定怎么算。",
    L4: "对词义：两边争的是这个词到底指什么。",
    L5: "看取舍：两边争的是该不该、值不值得，不是能不能核对出对错。"
  };
  function layerTipHtml(code, extraClass, opts) {
    const face = layerFace(code);
    const tip = LAYER_TIP[code];
    if (!face || !tip) return esc(face || (code && LAYER[code]) || "");
    const classes = ["u-face-tip"];
    if (extraClass) classes.push(extraClass);
    else {
      classes.push("u-kind");
      if (LAYER_FACE_CLASS[code]) classes.push(LAYER_FACE_CLASS[code]);
    }
    const tab = opts && opts.nested ? "" : ' tabindex="0"';
    return `<span class="${classes.join(" ")}"${tab} data-layer-tip="${esc(tip)}">${esc(face)}</span>`;
  }
  let layerTipPop = null;
  let layerTipAnchor = null;
  let layerTipHideTimer = 0;
  function ensureLayerTipPop() {
    if (layerTipPop) return layerTipPop;
    layerTipPop = document.createElement("div");
    layerTipPop.id = "u-face-tip-pop";
    layerTipPop.className = "u-face-tip-pop";
    layerTipPop.setAttribute("role", "tooltip");
    layerTipPop.hidden = true;
    document.body.appendChild(layerTipPop);
    return layerTipPop;
  }
  function positionLayerTip(anchor) {
    const el = ensureLayerTipPop();
    const r = anchor.getBoundingClientRect();
    const tw = el.offsetWidth;
    const th = el.offsetHeight;
    const gap = 8;
    const panel = anchor.closest && (anchor.closest("#map-panel") || anchor.closest("#u-view-sheet"));
    let left = r.left + (r.width - tw) / 2;
    let top = r.top - th - gap;
    if (panel) {
      const pr = panel.getBoundingClientRect();
      const clampPanel = function () {
        left = Math.max(pr.left + 8, Math.min(pr.right - tw - 8, left));
        top = Math.max(pr.top + 8, Math.min(pr.bottom - th - 8, top));
      };
      if (top < pr.top + 8) {
        if (r.right + gap + tw <= pr.right - 8) {
          left = r.right + gap;
          top = r.top;
        } else if (r.left - gap - tw >= pr.left + 8) {
          left = r.left - gap - tw;
          top = r.top;
        } else {
          top = r.bottom + gap;
        }
      }
      clampPanel();
      const body = panel.querySelector("#mp-body, .mp-body, #u-view-body, .u-view-body, .mp-tri");
      if (body) {
        const br = body.getBoundingClientRect();
        const overlaps = left < br.right && left + tw > br.left && top < br.bottom && top + th > br.top;
        if (overlaps) {
          const above = br.top - th - gap;
          if (above >= pr.top + 8) top = above;
          else if (r.right + gap + tw <= pr.right - 8) {
            left = r.right + gap;
            top = Math.max(pr.top + 8, r.top);
          } else if (r.left - gap - tw >= pr.left + 8) {
            left = r.left - gap - tw;
            top = Math.max(pr.top + 8, r.top);
          } else {
            top = Math.max(pr.top + 8, Math.min(br.top - th - 2, r.top - th - gap));
          }
          clampPanel();
        }
      }
      const title = panel.querySelector("#mp-title, #u-view-title");
      if (title) {
        const tr = title.getBoundingClientRect();
        const overlapsTitle = left < tr.right && left + tw > tr.left && top < tr.bottom && top + th > tr.top;
        if (overlapsTitle) {
          const aboveTitle = tr.top - th - gap;
          if (aboveTitle >= 8) top = aboveTitle;
          else if (r.right + gap + tw <= window.innerWidth - 8) {
            left = r.right + gap;
            top = Math.max(8, Math.min(tr.top, r.top));
          } else if (r.left - gap - tw >= 8) {
            left = r.left - gap - tw;
            top = Math.max(8, Math.min(tr.top, r.top));
          } else {
            top = Math.min(window.innerHeight - th - 8, tr.bottom + gap);
          }
          clampPanel();
        }
      }
    } else {
      left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
      top = r.bottom + gap;
      if (top + th + 8 > window.innerHeight) top = r.top - th - gap;
      if (top < 8) top = 8;
    }
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
  }
  function showLayerTip(anchor) {
    if (!anchor) return;
    const text = anchor.getAttribute("data-layer-tip");
    if (!text) return;
    if (layerTipHideTimer) {
      clearTimeout(layerTipHideTimer);
      layerTipHideTimer = 0;
    }
    const el = ensureLayerTipPop();
    el.textContent = text;
    el.hidden = false;
    if (layerTipAnchor && layerTipAnchor !== anchor) {
      layerTipAnchor.removeAttribute("aria-describedby");
      layerTipAnchor.classList.remove("is-on");
    }
    layerTipAnchor = anchor;
    anchor.setAttribute("aria-describedby", "u-face-tip-pop");
    anchor.classList.add("is-on");
    positionLayerTip(anchor);
    if (typeof mapHideHint === "function") mapHideHint();
  }
  function hideLayerTip() {
    if (layerTipHideTimer) {
      clearTimeout(layerTipHideTimer);
      layerTipHideTimer = 0;
    }
    if (layerTipPop) layerTipPop.hidden = true;
    if (layerTipAnchor) {
      layerTipAnchor.removeAttribute("aria-describedby");
      layerTipAnchor.classList.remove("is-on");
    }
    layerTipAnchor = null;
  }
  function scheduleHideLayerTip() {
    if (layerTipHideTimer) clearTimeout(layerTipHideTimer);
    layerTipHideTimer = setTimeout(hideLayerTip, 80);
  }
  function tipTriggerFrom(target) {
    if (!target || !target.closest) return null;
    return target.closest(".u-face-tip");
  }
  function bindLayerTips() {
    document.addEventListener("mouseover", function (ev) {
      const tip = tipTriggerFrom(ev.target);
      if (tip) showLayerTip(tip);
    });
    document.addEventListener("mouseout", function (ev) {
      const tip = tipTriggerFrom(ev.target);
      if (!tip) return;
      const rel = ev.relatedTarget;
      if (rel && tip.contains(rel)) return;
      scheduleHideLayerTip();
    });
    // 只有鼠标悬停，或键盘焦点真正落在层标签（.u-face-tip）本身时才显示说明。
    // 整张 button.m-node 获焦（例如点击分歧卡后焦点留在卡上）不再弹说明。
    document.addEventListener("focusin", function (ev) {
      const tip = tipTriggerFrom(ev.target);
      if (tip) showLayerTip(tip);
    });
    document.addEventListener("focusout", function (ev) {
      const tip = tipTriggerFrom(ev.target);
      if (!tip) return;
      const rel = ev.relatedTarget;
      if (rel && tip.contains(rel)) return;
      scheduleHideLayerTip();
    });
    // 捕获阶段：说明已显示时，点到层标签与气泡之外立刻收掉，
    // 覆盖「点卡片/蓝标后焦点留在卡上、鼠标移开也不 focusout」的情况。
    document.addEventListener("pointerdown", function (ev) {
      if (!layerTipPop || layerTipPop.hidden) return;
      if (tipTriggerFrom(ev.target)) return;
      if (layerTipPop.contains && layerTipPop.contains(ev.target)) return;
      hideLayerTip();
    }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && layerTipPop && !layerTipPop.hidden) hideLayerTip();
    });
    window.addEventListener("scroll", function () {
      if (!layerTipAnchor || !layerTipPop || layerTipPop.hidden) return;
      const r = layerTipAnchor.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
        hideLayerTip();
        return;
      }
      positionLayerTip(layerTipAnchor);
    }, true);
    window.addEventListener("resize", function () {
      if (layerTipAnchor && layerTipPop && !layerTipPop.hidden) positionLayerTip(layerTipAnchor);
    });
  }
  const LAYER_EXPLAIN = Object.fromEntries(
    Object.entries(LAYER_META).map(([k, v]) => [k, `${v.title}：${v.desc}${v.check}`])
  );
  const UNVERIFIABLE = {
    L2: "这是对尚未发生情况的判断，需要先交代条件与依据，不能当作已发生事实来核",
    L4: "双方说的可能不是同一个东西，先把指称对齐才好比",
    L5: "这是价值排序；可以检视其前提与理由，但没有统一的对错标准可直接判定",
    L6: "这跟说话人的位置有关——当前材料展示的是处境差异，不是已核事实之争"
  };
  const VERDICT_TEXT = {
    "属实": "与该条一致",
    "错误": "与该条不一致",
    "条件成立": "在下列条件下成立",
    "部分核实": "部分核实（仅覆盖问句部分前提）"
  };
  const TIER = { primary: "有一手来源", experience: "个人经验", assertion: "纯主张" };
  const LAYER_ORDER = ["L1", "L2", "L3", "L4", "L5", "L6"];
  const DEPTH_ETA = { fast: "约 20–40 秒", normal: "约 30–60 秒", deep: "约 40–80 秒" };
  const DEPTH_STORAGE_KEY = "dm_depth";
  const EXAMPLE_TOPICS = ["996 工作制合理吗", "彩礼该不该给", "父母要求上交工资合理吗"];
  const REPORT_CONTENT_IDS = ["purpose", "consensus", "pos-compare", "positions", "pos-stage", "crux", "verdict", "adj", "src", "decl", "bottom-discuss", "fullHero", "fullBody"];

  const bannerEl = document.getElementById("banner");
  const searchInput = document.querySelector(".search input");
  const searchButton = document.querySelector(".search button");
  const depthOptions = Array.from(document.querySelectorAll(".depth-opt"));
  const depthEtaEl = document.getElementById("depth-eta");
  const qEl = document.getElementById("q");
  const qmetaEl = document.getElementById("qmeta");
  const qintroEl = document.getElementById("qintro");
  const overviewEl = document.getElementById("overview");
  const verdictEl = document.getElementById("verdict");
  const consensusEl = document.getElementById("consensus");
  const wrapEl = document.querySelector(".wrap");
  const posCompareEl = document.getElementById("pos-compare");
  const positionsEl = document.getElementById("positions");
  const posStageEl = document.getElementById("pos-stage");
  const cruxEl = document.getElementById("crux");
  const adjEl = document.getElementById("adj");
  const purposeEl = document.getElementById("purpose");
  const srcEl = document.getElementById("src");
  const declEl = document.getElementById("decl");
  const bottomDiscussEl = document.getElementById("bottom-discuss");
  const reportStatusEl = document.getElementById("report-status");
  const reportPanelEl = document.getElementById("report-panel");
  const fullHeroEl = document.getElementById("fullHero");
  const fullBodyEl = document.getElementById("fullBody");

  let activeRunId = 0;
  let liveRemoveTimer = null;
  let lastSourcesAll = [];
  let sourcesExpanded = false;
  let openLayerNoteEl = null;
  let openLayerHelpEl = null;
  let openPosIdx = -1;
  let lastPositions = [];
  let currentDepth = readStoredDepth();

  const layerGuideTbody = document.querySelector("#layer-guide tbody");
  if (layerGuideTbody) {
    layerGuideTbody.innerHTML = ["L1", "L2", "L3", "L4", "L5", "L6"]
      .map((k) => {
        const m = LAYER_META[k];
        return `<tr><td>${esc(layerFaceLabel(k))}</td><td>${m.desc}</td><td>${m.check}</td></tr>`;
      })
      .join("");
  }

  function setReportLoading(loading, statusText) {
    if (wrapEl) wrapEl.classList.toggle("is-loading", Boolean(loading));
    if (loading) {
      hideIntroAndOverview();
      closePositionStage();
      resetVisibleAnalysisChrome("loading");
      sourcesExpanded = false;
      lastSourcesAll = [];
      for (const id of REPORT_CONTENT_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.innerHTML = "";
        if (id === "pos-compare" || id === "bottom-discuss") el.style.display = "none";
      }
      if (reportPanelEl) reportPanelEl.hidden = true;
      if (reportStatusEl) {
        reportStatusEl.hidden = false;
        reportStatusEl.className = "report-status";
        reportStatusEl.textContent = statusText || "正在根据这次选取的材料生成结构…";
      }
    } else if (reportStatusEl && reportStatusEl.className.indexOf("is-notice") === -1) {
      reportStatusEl.hidden = true;
    }
  }

  function stripCrossLayerResidue(text) {
    return String(text || "").replace(/[。.]?跨层：[①②12].*$/g, "").trim();
  }

  function closeOpenLayerNote() {
    if (openLayerNoteEl) {
      openLayerNoteEl.classList.remove("open");
      openLayerNoteEl = null;
    }
    if (openLayerHelpEl) {
      openLayerHelpEl.classList.remove("active");
      openLayerHelpEl = null;
    }
  }

  function updateCardFooters(activeIdx) {
    if (!positionsEl) return;
    const cards = positionsEl.querySelectorAll(".pc[data-pos]");
    cards.forEach((el) => {
      const i = Number.parseInt(el.getAttribute("data-pos") || "-1", 10);
      const cntEl = el.querySelector(".cnt");
      const pos = i >= 0 ? lastPositions[i] : null;
      const count = pos && Array.isArray(pos.claims) ? pos.claims.length : 0;
      const isActive = i === activeIdx;
      el.classList.toggle("active", isActive);
      if (cntEl) {
        cntEl.textContent = isActive ? `展开中（${count} 条论据）· 点击收起` : `${count} 条论据 · 点击查看`;
      }
    });
  }

  function closePositionStage() {
    closeOpenLayerNote();
    openPosIdx = -1;
    updateCardFooters(-1);
    if (posStageEl) {
      posStageEl.classList.remove("open");
      posStageEl.innerHTML = "";
    }
  }

  function renderClaimItems(claims) {
    return (claims || [])
      .map((c) => {
        const src = c && c.source ? c.source : {};
        const layerName = layerFaceLabel(c.layer);
        const explainText = LAYER_EXPLAIN[c.layer] || "";
        const tierName = TIER[c.tier] || c.tier || "";
        const srcAuthor = typeof src.author === "string" ? src.author.trim() : "";
        const srcBits = [];
        if (srcAuthor) srcBits.push(esc(srcAuthor));
        if (isClickableUrl(src.url)) {
          srcBits.push(`<a class="orig-link" href="${safeUrl(src.url)}" target="_blank" rel="noopener">原文</a>`);
        }
        const srcHtml = srcBits.length ? `　${srcBits.join(" · ")}` : "";
        return `
        <div class="claim">
          <div class="tx">${esc(c.text)}</div>
          <div class="qt">「${esc(c.quote)}」${srcHtml}</div>
          <div class="tags">
            <span class="tag t${esc(c.layer)}">${esc(layerName)}</span><span class="layer-help" data-layer="${esc(c.layer)}">?</span>
            <span class="tag tier">${esc(tierName)}</span>
            ${c.cross_layer ? '<span class="tag cross" title="这是分析标注：原文把不同性质的判断连在一起。只说明当前材料如何连接，不是指责作者偷换、谬误或没想过前提。">跨层推理（分析标注）</span>' : ""}
          </div>
          ${explainText ? `<div class="layer-note">${esc(explainText)}</div>` : ""}
          <div class="why">归类依据：${esc(stripCrossLayerResidue(c.layer_reason))}</div>
        </div>`;
      })
      .join("");
  }

  function openPositionCard(idx, { toggle = true } = {}) {
    if (!posStageEl) return;
    const positions = lastPositions;
    closeOpenLayerNote();

    if (toggle && openPosIdx === idx) {
      closePositionStage();
      return;
    }

    const p = positions[idx];
    if (!p) return;

    openPosIdx = idx;
    updateCardFooters(idx);
    posStageEl.className = "pos-stage open";
    posStageEl.innerHTML = `
    <div class="ps-head">
      <span class="ps-id">${esc(p.id)}</span>
      <span class="ps-lb">${esc(p.label)}</span>
      <span class="ps-meta">这 ${(p.claims || []).length} 条论据都来自知乎原帖，点「原文」可回看</span>
      <button type="button" class="ps-close">收起 ✕</button>
    </div>
    ${p.steelman ? `<div class="sm-note">按材料重建的立场表述，不是原话</div><div class="sm" style="margin-top:8px">${esc(p.steelman)}</div>` : ""}
    ${renderOriginLine(collectPositionOrigins(p))}
    ${(p.claims || []).length
      ? `<div class="ps-body">${renderClaimItems(p.claims)}</div>`
      : '<div class="ps-empty">这一派暂无逐条论据</div>'}`;

    bindLayerHelpEvents(posStageEl);
    const closeBtn = posStageEl.querySelector(".ps-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        closePositionStage();
      });
    }
    posStageEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  if (positionsEl) {
    positionsEl.addEventListener("click", function (e) {
      const target = e.target;
      if (!target || !target.closest) return;
      if (target.closest(".layer-help") || target.closest("a") || target.closest(".layer-note")) return;
      const card = target.closest(".pc");
      if (!card) return;
      const idx = Number.parseInt(card.getAttribute("data-pos") || "-1", 10);
      if (idx >= 0) openPositionCard(idx, { toggle: true });
    });
  }

  function normalizeDepth(raw) {
    return raw === "fast" || raw === "normal" || raw === "deep" ? raw : "normal";
  }

  function readStoredDepth() {
    try {
      return normalizeDepth(window.localStorage.getItem(DEPTH_STORAGE_KEY));
    } catch {
      return "normal";
    }
  }

  function saveStoredDepth(depth) {
    try {
      window.localStorage.setItem(DEPTH_STORAGE_KEY, depth);
    } catch {
      // 隐私模式或禁用存储时静默忽略
    }
  }

  function applyDepthUI(depth) {
    currentDepth = normalizeDepth(depth);
    for (const el of depthOptions) {
      const on = el.getAttribute("data-depth") === currentDepth;
      el.classList.toggle("active", on);
      if (el.hasAttribute("aria-pressed")) el.setAttribute("aria-pressed", on ? "true" : "false");
    }
    if (depthEtaEl) {
      depthEtaEl.textContent = DEPTH_ETA[currentDepth] || DEPTH_ETA.normal;
    }
  }

  applyDepthUI(currentDepth);

  for (const el of depthOptions) {
    el.addEventListener("click", function () {
      const next = normalizeDepth(el.getAttribute("data-depth"));
      applyDepthUI(next);
      saveStoredDepth(next);
    });
  }

  document.addEventListener("click", function (e) {
    const target = e.target;
    if (target && target.closest && target.closest(".layer-help, .layer-note")) {
      return;
    }
    closeOpenLayerNote();
  });

  function esc(val) {
    return String(val === undefined || val === null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(raw) {
    const str = String(raw || "").trim();
    if (!str || str === "#") return "#";
    if (/^https?:\/\//i.test(str) || str.startsWith("/")) return esc(str);
    return "#";
  }

  function isClickableUrl(raw) {
    const str = String(raw || "").trim();
    if (!str || str === "#") return false;
    return /^https?:\/\//i.test(str) || (str.startsWith("/") && str !== "/");
  }

  const ORIGIN_CAP = 3;

  function pushOriginSource(list, seen, src, itemId) {
    if (!src || typeof src !== "object") return;
    const author = typeof src.author === "string" ? src.author.trim() : "";
    const rawUrl = typeof src.url === "string" ? src.url.trim() : "";
    const url = isClickableUrl(rawUrl) ? rawUrl : "";
    if (!author && !url) return;
    const key = url || (itemId ? String(itemId).trim() : "") || `author:${author}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ author, url, item_id: itemId ? String(itemId).trim() : "" });
  }

  function collectPositionOrigins(position) {
    const list = [];
    const seen = new Set();
    for (const claim of (position && position.claims) || []) {
      pushOriginSource(list, seen, claim && claim.source, claim && claim.item_id);
    }
    return list;
  }

  function collectCruxOrigins(crux, positionsList) {
    const list = [];
    const seen = new Set();
    const claimIds = new Set(
      Array.isArray(crux && crux.claim_ids)
        ? crux.claim_ids.filter((id) => typeof id === "string" && id.trim())
        : []
    );
    const relatedIds = new Set(
      Array.isArray(crux && crux.related_sources)
        ? crux.related_sources.map((s) => s && s.id).filter(Boolean)
        : []
    );
    const layerSource =
      crux && typeof crux.layer_source_claim_id === "string" ? crux.layer_source_claim_id.trim() : "";

    for (const pos of positionsList || []) {
      for (const claim of (pos && pos.claims) || []) {
        if (!claim) continue;
        const hit =
          (claim.id && claimIds.has(claim.id)) ||
          (layerSource && claim.id === layerSource) ||
          (claim.item_id && relatedIds.has(claim.item_id));
        if (hit) pushOriginSource(list, seen, claim.source, claim.item_id);
      }
    }

    const leftovers = Array.isArray(crux && crux.related_sources)
      ? crux.related_sources.slice().sort((a, b) => String((a && a.id) || "").localeCompare(String((b && b.id) || "")))
      : [];
    for (const src of leftovers) {
      pushOriginSource(list, seen, src, src && src.id);
    }
    return list;
  }

  function renderOriginLine(origins, moreHref, options) {
    if (!origins || origins.length === 0) return "";
    const opts = options || {};
    const href = moreHref || "#f-sources";
    const shown = origins.slice(0, ORIGIN_CAP);
    const rest = origins.length - shown.length;
    const parts = shown
      .map((item) => {
        const bits = [];
        if (item.author) bits.push(esc(displayAuthorName(item.author)));
        if (item.url) {
          bits.push(
            `<a class="orig-link" href="${safeUrl(item.url)}" target="_blank" rel="noopener">原文</a>`
          );
        }
        return bits.length ? `<span class="origin-item">${bits.join(" · ")}</span>` : "";
      })
      .filter(Boolean);
    if (rest > 0) {
      parts.push(`<a class="origin-more" href="${esc(href)}">以及另 ${rest} 条原文</a>`);
    }
    if (parts.length === 0) return "";
    const noLabel = Boolean(opts.hideLabel);
    return `<div class="origin-line">${noLabel ? "" : '<span class="origin-k">来源：</span>'}${parts.join("；")}</div>`;
  }

  function truncateStr(text, maxLen) {
    const str = String(text || "").trim();
    if (!str) return "";
    return str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
  }

  function uiApi() {
    return (typeof UIBehavior !== "undefined" && UIBehavior) ? UIBehavior : null;
  }
  function displayAuthorName(raw) {
    const api = uiApi();
    if (api && typeof api.displayAuthorName === "function") return api.displayAuthorName(raw);
    return String(raw || "").trim();
  }
  function copyText(key, fallback) {
    const api = uiApi();
    if (api && typeof api[key] === "string" && api[key]) return api[key];
    return fallback;
  }
  function noBasisLabel() {
    return copyText("NO_BASIS_LABEL", "暂无权威依据");
  }
  function noBasisDetail() {
    return copyText("NO_BASIS_DETAIL", "还缺一条能对上这一问的可核对出处。");
  }
  function partialVerdictHint() {
    return copyText("PARTIAL_VERDICT_HINT", "这条依据只覆盖了问题的一部分，点开看核了哪半");
  }
  function partialVerdictHintOpen() {
    return copyText("PARTIAL_VERDICT_HINT_OPEN", "这条依据只覆盖了问题的一部分");
  }
  function stripInternalIds(text) {
    const api = uiApi();
    if (api && typeof api.stripInternalIds === "function") return api.stripInternalIds(text);
    return String(text == null ? "" : text).replace(/\b[cC]\d{1,4}\b/g, "").replace(/\s{2,}/g, " ").trim();
  }
  function formatStanceName(pos) {
    const api = uiApi();
    if (api && typeof api.formatStanceName === "function") return api.formatStanceName(pos);
    if (!pos) return "";
    if (pos.isMine || pos.letter === "我") return "我的立场";
    const letter = pos.letter || pos.id || "";
    return letter ? ("立场 " + letter) : "立场";
  }
  function joinChineseList(items) {
    const api = uiApi();
    if (api && typeof api.joinChineseList === "function") return api.joinChineseList(items);
    const list = (items || []).map(function (s) { return String(s || "").trim(); }).filter(Boolean);
    if (!list.length) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + "和" + list[1];
    return list.slice(0, -1).join("、") + "和" + list[list.length - 1];
  }
  function joinHtmlList(htmlItems) {
    const list = (htmlItems || []).filter(Boolean);
    if (!list.length) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + "和" + list[1];
    return list.slice(0, -1).join("、") + "和" + list[list.length - 1];
  }
  function sourcesCitedNote(shownCount, sampleN) {
    const api = uiApi();
    if (api && typeof api.sourcesCitedNote === "function") return api.sourcesCitedNote(shownCount, sampleN);
    const shown = Number(shownCount);
    const sample = Number(sampleN);
    if (Number.isFinite(shown) && shown > 0 && Number.isFinite(sample) && sample > shown) {
      return "以下展示赞同最高的 " + shown + " 条（共选取 " + sample + " 条内容）";
    }
    return "";
  }
  function dossierDegradeNote(crux) {
    const api = uiApi();
    if (api && typeof api.dossierDegradeNote === "function") return api.dossierDegradeNote(crux);
    if (!crux || !crux.local_degradation) return "";
    const note = String(crux.local_degradation_note || "").trim();
    return note || "这条关系因语境不足只局部降级，其他有出处的判断仍然成立。";
  }
  function claimVoteupText(claim) {
    const api = uiApi();
    if (api && typeof api.claimVoteupText === "function") return api.claimVoteupText(claim);
    const s = claim && claim.source ? claim.source : {};
    if (s.voteup === undefined || s.voteup === null || s.voteup === "") return "—";
    return s.voteup;
  }

  function isSearchOnlyUrl(raw) {
    try {
      const u = new URL(String(raw || ""));
      if (!/^https?:$/.test(u.protocol)) return true;
      const bare = u.pathname === "" || u.pathname === "/";
      return bare && !u.search;
    } catch {
      return true;
    }
  }

  function splitBasisTitle(title) {
    const s = String(title || "").trim();
    const m = s.match(/《(.+?)》\s*(.*)$/);
    if (!m) return { law: s, article: "" };
    return { law: m[1].trim(), article: m[2].trim() };
  }

  function formatBasisHint(title) {
    const { law, article } = splitBasisTitle(title);
    if (!law) return "这份材料需要在官库检索";
    const art = article.length > 20 ? `${article.slice(0, 20)}…` : article;
    return art ? `在官库搜「${law}」→ ${art}` : `在官库搜「${law}」`;
  }

  function hideBanner() {
    bannerEl.textContent = "";
    bannerEl.innerHTML = "";
    bannerEl.hidden = true;
    bannerEl.style.display = "none";
  }

  function showBanner(text, onRetry) {
    bannerEl.hidden = false;
    bannerEl.removeAttribute("hidden");
    bannerEl.style.display = "";
    bannerEl.innerHTML = "";
    const msgSpan = document.createElement("span");
    msgSpan.textContent = text;
    bannerEl.appendChild(msgSpan);
    if (typeof onRetry === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "banner-retry";
      btn.textContent = "重试";
      btn.addEventListener("click", onRetry);
      bannerEl.appendChild(btn);
    }
  }

  function showRetryBanner(stepLabel, detail, onRetry) {
    const text = `本次未能解析这个问题，请换个问法（失败步骤：${stepLabel}${detail ? " - " + detail : ""}）`;
    showBanner(text, onRetry);
  }

  function hideIntroAndOverview() {
    if (qintroEl) {
      qintroEl.innerHTML = "";
      qintroEl.style.display = "none";
    }
    if (overviewEl) {
      overviewEl.innerHTML = "";
      overviewEl.style.display = "none";
    }
  }

  function renderIntro(N, M, R, H) {
    if (!qintroEl) return;
    qintroEl.style.display = "";
    if (N < 2) {
      qintroEl.innerHTML = '<p class="intro">在本次选取的材料中，没有看到明显对立的两派，下面是内容分布。</p>';
      return;
    }
    if (M === 0) {
      qintroEl.innerHTML = `<p class="intro">在本次选取的材料中整理出 <b>${N}</b> 种立场，暂未提炼出分歧。</p>`;
      return;
    }
    const tail =
      H === 0
        ? "若某处分歧仍缺公开依据，已标出还需要什么材料。"
        : "已提供依据的部分可以点开自行核对。";
    const cruxClause =
      R === 0
        ? `<b>${M}</b> 处分歧，本次材料里没有两方对撞的分歧。`
        : `分歧有 <b>${M}</b> 处，其中 <b>${R}</b> 处是两方对撞。`;
    qintroEl.innerHTML =
      `<p class="intro">以下分析针对本次选取的材料，从中整理出 <b>${N}</b> 种立场，${cruxClause}` +
      `已提供公开依据供核对的有 <b>${H}</b> 处，<b>${Math.max(0, M - H)}</b> 处属于预测、价值等类型，或当前材料尚未给出可直接核对的依据。这不等于那些问题不能讨论，也不推定材料已覆盖整场讨论。${tail}</p>`;
  }

  function relationLabel(kind) {
    if (kind === "one_sided") return "只有一方提出";
    if (kind === "false_opposition") return "需先对齐，不是直接对打";
    if (kind === "cross_layer_collision") return "跨层对撞";
    if (kind === "unresolved") return "关系未明，暂不判断";
    if (kind === "same_layer_opposition") return "同层对立";
    return "";
  }

  function renderPurpose(S, extras) {
    if (!purposeEl) return;
    extras = extras || {};
    const p = (S && S.purpose_summary) || {};
    const elig = (S && S.check_eligibility) || {};
    const verified = (S && S.verified) || {};
    const contract = (S && S.contract) || {};
    const posN = typeof p.positions === "number" ? p.positions : extras.posN || 0;
    const consN = typeof p.consensus === "number" ? p.consensus : extras.consN || 0;
    const bearing = typeof p.disagreements_bearing === "number" ? p.disagreements_bearing : extras.bearing || 0;
    const falseOpp = typeof p.false_opposition === "number" ? p.false_opposition : extras.falseOpp || 0;
    const oneSided = typeof p.one_sided === "number" ? p.one_sided : extras.oneSided || 0;
    const degraded = typeof p.local_degradation === "number" ? p.local_degradation : extras.degraded || 0;
    const verifiedN = typeof verified.count === "number" ? verified.count : extras.verifiedN || 0;
    const cN = typeof elig.C === "number" ? elig.C : 0;
    const uN = typeof elig.U === "number" ? elig.U : 0;
    const nN = typeof elig.N === "number" ? elig.N : 0;
    const lead = extras.unavailable
      ? "这次没能完成分析。下面保留提问入口，不把空结果写成这场争论无法讨论。"
      : "这次分析只针对本次选取的材料，整理其中的共识、立场和分歧位置。系统不替你选边，也不估计人群支持率。";
    const bearingText = bearing > 0 ? bearing + " 处承重" : "这次材料里没有承重分歧";
    purposeEl.innerHTML =
      '<div class="ph">' + lead + '</div>' +
      '<div class="pg">' +
      '<a href="#sec-consensus"><div class="pl">共识</div><div class="pv">' + consN + ' 条</div><div class="ps">材料里各立场都接受的说法</div></a>' +
      '<a href="#sec-positions"><div class="pl">立场</div><div class="pv">' + posN + ' 个</div><div class="ps">按理由分开，而不是只看支持或反对</div></a>' +
      '<a href="#sec-crux"><div class="pl">分歧位置</div><div class="pv">' + bearingText + '</div>' + (function () {
        const bits = [];
        if (falseOpp > 0) bits.push(falseOpp + " 处需先对齐");
        if (oneSided > 0) bits.push(oneSided + " 处只有单方提出");
        if (degraded > 0) bits.push(degraded + " 处只局部降级");
        return bits.length ? '<div class="ps">另有 ' + bits.join("，") + '</div>' : '';
      })() + '</a>' +
      '<a href="#sec-verdict"><div class="pl">可核对范围</div><div class="pv">已核 ' + verifiedN + '</div><div class="ps">' + cN + ' 条能指明要核对的对象和范围 · ' + uN + ' 条还不能确定 · ' + nN + ' 条不宜直接核</div></a>' +
      '</div>' +
      '<div class="pf">' + (contract.note || "不声称覆盖整场讨论，也不把类型构成说成争论能解决多少。") + '</div>' +
      '<div id="purpose-topic-lib"' + (Array.isArray(S && S.topic_library_facts) && S.topic_library_facts.length ? '' : ' hidden') + '>' + (Array.isArray(S && S.topic_library_facts) && S.topic_library_facts.length ? ('<div class="tl-h">本题依据库中的对口已核命题</div>' + topicLibraryFactsMarkup(S.topic_library_facts).replace(/^<summary>[\s\S]*?<\/summary>/, '')) : '') + '</div>';
    if (Array.isArray(S && S.topic_library_facts)) renderTopicLibraryFacts(S.topic_library_facts);
  }

  function renderArgumentChain(N, M, H, totalN) {
    if (!overviewEl) return;
    overviewEl.style.display = "";
    const secondNode =
      M === 0
        ? '<a href="#sec-crux" class="chain-node chain-muted">暂无关键分歧</a>'
        : `<a href="#sec-crux" class="chain-node"><b>${M}</b> 处分歧</a>`;
    const thirdNode =
      H === 0
        ? '<a href="#sec-crux" class="chain-node chain-muted"><b>0</b> 处（当前事实库尚未收录依据）</a>'
        : `<a href="#sec-crux" class="chain-node"><b>${H}</b> 处已提供可核对依据</a>`;
    overviewEl.innerHTML =
      `<a href="#sec-positions" class="chain-node"><b>${N}</b> 种立场</a>` +
      '<span class="chain-arrow" aria-hidden="true"></span>' +
      secondNode +
      '<span class="chain-arrow" aria-hidden="true"></span>' +
      thirdNode +
      '<span class="chain-arrow chain-break" aria-hidden="true"></span>' +
      `<a href="#sec-crux" class="chain-node"><b>${Math.max(0, M - H)}</b> 处尚无直接核对依据</a>` +
      '<span class="chain-arrow" aria-hidden="true"></span>' +
      `<a href="#sec-sources" class="chain-node"><b>${totalN}</b> 条原始内容</a>`;
  }

  function ensureLiveEl() {
    let el = document.getElementById("live");
    if (!el) {
      el = document.createElement("div");
      el.id = "live";
      el.className = "live";
      el.style.display = "none";
      if (overviewEl && overviewEl.parentNode) {
        overviewEl.parentNode.insertBefore(el, overviewEl.nextSibling);
      } else if (qmetaEl && qmetaEl.parentNode) {
        qmetaEl.parentNode.insertBefore(el, qmetaEl.nextSibling);
      }
    }
    return el;
  }

  function resetLiveEl() {
    if (liveRemoveTimer) {
      clearTimeout(liveRemoveTimer);
      liveRemoveTimer = null;
    }
    const el = document.getElementById("live");
    if (el) {
      el.classList.remove("live-fade-out");
      el.innerHTML = "";
      el.style.display = "none";
    }
  }

  /* G1_SAMPLE_SCOPE_START */
  function isSkippedGroup(g) {
    return Boolean(g && (g.skipped === true || g.error_code === "SKIPPED"));
  }

  function describeSampleGroups(groups) {
    const list = Array.isArray(groups) ? groups : [];
    const failed = list.filter((g) => g && g.failed === true && !isSkippedGroup(g)).length;
    const skipped = list.filter((g) => isSkippedGroup(g)).length;
    const produced = Math.max(0, list.length - failed - skipped);
    return { produced, failed, skipped, planned: list.length };
  }

  function formatSampleScope(n, groups) {
    const safeN = typeof n === "number" && Number.isFinite(n) ? n : 0;
    if (!Array.isArray(groups) || groups.length === 0) {
      return `本次选取 ${safeN} 条内容，按相关度排序，非随机抽样`;
    }
    const { produced, failed } = describeSampleGroups(groups);
    const failText = failed > 0 ? `（其中 ${failed} 组请求失败）` : "";
    return `本次选取 ${safeN} 条内容，来自 ${produced} 组关键词各前 10 条${failText}，去重后 ${safeN} 条，按相关度排序，非随机抽样`;
  }

  function mapQueryGroup(g, i) {
    const skipped = isSkippedGroup(g);
    return {
      query: g && typeof g.query === "string" ? g.query : "",
      got: g && typeof g.got === "number" && Number.isFinite(g.got) ? g.got : null,
      failed: Boolean(g && g.failed === true && !skipped),
      skipped,
      error_code: g && typeof g.error_code === "string" ? g.error_code : null,
      source: i === 0 ? "user" : i === 1 ? "counterpart" : "expand"
    };
  }
  /* G1_SAMPLE_SCOPE_END */

  function renderLiveSearch(items, groups, deduped) {
    if (liveRemoveTimer) {
      clearTimeout(liveRemoveTimer);
      liveRemoveTimer = null;
    }
    const liveEl = ensureLiveEl();
    liveEl.classList.remove("live-fade-out");
    liveEl.style.display = "";

    const isMockItems =
      items.length > 0 &&
      items.every((it) => String((it && it.url) || "").includes("/question/mock-"));

    const groupTexts = [];
    if (Array.isArray(groups)) {
      groups.forEach((g, idx) => {
        if (isSkippedGroup(g)) {
          groupTexts.push(`第 ${idx + 1} 组（系统扩写未给出）`);
          return;
        }
        if (g && typeof g.query === "string" && g.query.trim()) {
          const statusText = g.failed === true
            ? (g.error_code === "RATE_LIMIT"
                ? "请求失败（限流）"
                : g.error_code === "TIMEOUT"
                  ? "请求失败（超时）"
                  : "请求失败")
            : `${typeof g.got === "number" && Number.isFinite(g.got) ? g.got : 0} 条`;
          groupTexts.push(`第 ${idx + 1} 组「${esc(g.query.trim())}」${statusText}`);
        }
      });
    }

    const showGroups = !isMockItems && groupTexts.length > 0;
    const dedupNum = typeof deduped === "number" ? deduped : items.length;
    const groupsHtml = showGroups
      ? `${groupTexts.join(" · ")}（去重后 ${dedupNum}）`
      : "";

    const shownItems = items.slice(0, 30);
    const itemsHtml =
      shownItems
        .map((it) => {
          const fallbackTitle = it && typeof it.text === "string" ? it.text.slice(0, 40) : "";
          const label = (it && typeof it.title === "string" && it.title.trim()) || fallbackTitle || (it && it.id) || "";
          return `<li>${esc(label)}</li>`;
        })
        .join("") +
      (items.length > 30 ? `<li class="live-more">还有 ${items.length - 30} 条</li>` : "");

    liveEl.innerHTML = `
  <div class="live-head">已捕获 <b>${items.length}</b> 条知乎回答</div>
  <div class="live-groups"${showGroups ? "" : ' style="display:none"'}>${groupsHtml}</div>
  <ol class="live-items">${itemsHtml}</ol>
  <div class="live-layers" style="display:none"></div>`;
  }

  function updateLiveLayers(claims) {
    const liveEl = document.getElementById("live");
    if (!liveEl) return;
    const layersEl = liveEl.querySelector(".live-layers");
    if (!layersEl) return;

    const counts = {};
    for (const c of claims || []) {
      if (c && c.layer) {
        counts[c.layer] = (counts[c.layer] || 0) + 1;
      }
    }

    const parts = [];
    for (const layer of LAYER_ORDER) {
      if (counts[layer] > 0) {
        parts.push(`${layerFaceLabel(layer)} ×${counts[layer]}`);
      }
    }

    layersEl.style.display = "";
    layersEl.innerHTML = `已拆出 <b>${(claims || []).length}</b> 条主张${parts.length > 0 ? "：" + esc(parts.join(" · ")) : ""}`;
  }

  function finishLiveOnMerge(runId, { failedCount = 0, mergeFailed = false, totalClaims = 0 } = {}) {
    const liveEl = document.getElementById("live");
    if (!liveEl) return;
    const layersEl = liveEl.querySelector(".live-layers");

    if (mergeFailed) {
      if (layersEl) {
        layersEl.style.display = "";
        layersEl.innerHTML = `已拆出 <b>${totalClaims}</b> 条 · 未能合并，按层分组显示`;
      }
      return;
    }

    if (failedCount > 0) {
      if (layersEl) {
        layersEl.style.display = "";
        const suffix = `（${failedCount} 片失败）`;
        if (!layersEl.textContent.endsWith(suffix)) {
          layersEl.appendChild(document.createTextNode(suffix));
        }
      }
      return;
    }

    liveEl.classList.add("live-fade-out");
    liveRemoveTimer = setTimeout(function () {
      liveRemoveTimer = null;
      if (runId !== activeRunId) return;
      const cur = document.getElementById("live");
      if (cur && cur.parentNode) {
        cur.parentNode.removeChild(cur);
      }
    }, 250);
  }

  function bindLayerHelpEvents(rootEl) {
    if (!rootEl) return;
    const helpEls = rootEl.querySelectorAll(".layer-help");
    for (const helpEl of helpEls) {
      helpEl.addEventListener("click", function (e) {
        e.stopPropagation();
        const claimEl = helpEl.closest(".claim");
        const noteEl = claimEl ? claimEl.querySelector(".layer-note") : null;
        if (!noteEl) return;
        const willOpen = !noteEl.classList.contains("open");
        closeOpenLayerNote();
        if (willOpen) {
          noteEl.classList.add("open");
          helpEl.classList.add("active");
          openLayerNoteEl = noteEl;
          openLayerHelpEl = helpEl;
        }
      });
    }
  }

  function sortCruxesForDisplay(cruxesList) {
    return [...(cruxesList || [])]
      .map((cx, idx) => ({ cx, idx }))
      .sort((a, b) => {
        const rank = { core: 0, supplement: 1, not_bearing: 2 };
        const ra = a.cx && rank[a.cx.bearing] !== undefined ? rank[a.cx.bearing] : 1;
        const rb = b.cx && rank[b.cx.bearing] !== undefined ? rank[b.cx.bearing] : 1;
        if (ra !== rb) return ra - rb;
        const aHasBasis = Boolean(a.cx && a.cx.verdict && a.cx.verdict.basis_text);
        const bHasBasis = Boolean(b.cx && b.cx.verdict && b.cx.verdict.basis_text);
        if (aHasBasis !== bHasBasis) return aHasBasis ? -1 : 1;
        const aHigh = a.cx && a.cx.adjudicability === "high";
        const bHigh = b.cx && b.cx.adjudicability === "high";
        if (aHigh !== bHigh) return aHigh ? -1 : 1;
        return a.idx - b.idx;
      })
      .map((item) => item.cx);
  }

  function formatMatrixCellDots(count) {
    if (!count || count <= 0) return '<span class="m-zero">·</span>';
    const dots = count <= 5 ? "●".repeat(count) : "●●●●●…";
    return `<span class="dot">${dots} ${count}</span>`;
  }

  function renderPositionCompare(positionsList) {
    if (!posCompareEl) return;
    if (!Array.isArray(positionsList) || positionsList.length === 0) {
      posCompareEl.innerHTML = "";
      posCompareEl.style.display = "none";
      return;
    }

    const headCols = LAYER_ORDER.map((layer) => {
      const isVerifiable = layer === "L1" || layer === "L3";
      const cls = [isVerifiable ? "c-ver" : "c-val", layer === "L3" ? "col-ver-end" : ""]
        .filter(Boolean)
        .join(" ");
      return `<th class="${cls}">${esc(layerFaceLabel(layer))}</th>`;
    }).join("");

    const rowsHtml = positionsList
      .map((p, idx) => {
        const claims = Array.isArray(p && p.claims) ? p.claims : [];
        const counts = {};
        for (const c of claims) {
          if (c && c.layer) {
            counts[c.layer] = (counts[c.layer] || 0) + 1;
          }
        }
        const layerCells = LAYER_ORDER.map((layer) => {
          const n = counts[layer] || 0;
          const isVerifiable = layer === "L1" || layer === "L3";
          const cls = [
            isVerifiable ? "c-ver" : "c-val",
            layer === "L3" ? "col-ver-end" : "",
            n > 0 ? "m-clickable" : ""
          ]
            .filter(Boolean)
            .join(" ");
          const dataAttr = n > 0 ? ` data-pos-idx="${idx}"` : "";
          return `<td class="${cls}"${dataAttr}>${formatMatrixCellDots(n)}</td>`;
        }).join("");

        return `
      <tr>
        <td class="col-pos m-clickable" data-pos-idx="${idx}">${p.id ? `<b>${esc(p.id)}</b> ` : ""}${esc(p.label || "")}</td>
        ${layerCells}
        <td class="col-count">${claims.length}</td>
      </tr>`;
      })
      .join("");

    posCompareEl.style.display = "";
    posCompareEl.innerHTML = `
  <div class="pos-matrix-wrap">
    <table class="pos-matrix">
      <thead>
        <tr>
          <th class="col-pos">立场</th>
          ${headCols}
          <th class="col-count">论据</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;

    const clickableEls = posCompareEl.querySelectorAll("[data-pos-idx]");
    for (const el of clickableEls) {
      el.addEventListener("click", function () {
        const idx = Number.parseInt(el.getAttribute("data-pos-idx") || "-1", 10);
        if (idx >= 0) {
          openPositionCard(idx, { toggle: false });
        }
      });
    }
  }

  function formatNoiseClause(noise) {
    const helper = typeof ExtractResilience !== "undefined" ? ExtractResilience : null;
    const sentence = helper && typeof helper.formatUnextractedSentence === "function"
      ? helper.formatUnextractedSentence(noise)
      : "";
    return sentence ? `${sentence}` : "";
  }

  function extractDisputeLines(crux, positionsList) {
    const helper = typeof ExtractResilience !== "undefined" ? ExtractResilience : null;
    if (helper && typeof helper.deriveDisputeLines === "function") {
      return helper.deriveDisputeLines(crux, positionsList, 40);
    }
    return [];
  }

  function cruxTypeNote(crux, mode) {
    const layer = crux && crux.layer;
    const isStatute = layer === "L3" && crux && crux.adjudicability === "high";
    const isCase = layer === "L3" && !isStatute;
    if (mode === "no-basis") {
      if (layer === "L1") return "这件事是不是这样，还缺一条能对上这一问的可核对出处。";
      if (layer === "L2") return "接下来会怎样，还缺可核对的条件与依据，不能当成已发生的事实。";
      if (isStatute) return "按现行规定怎么算，还缺一条能对上这一问的制度文本出处。";
      if (isCase) return "这一问涉及个案适用，还缺对得上的出处；适用结果也取决于具体证据与裁量。";
      if (layer === "L3") return "按现行规定怎么算，还缺一条能对上这一问的制度文本出处。";
      if (layer === "L4") return "两边可能不是在说同一个意思，先对齐指称；当前还没有可直接核对的出处。";
      if (layer === "L5") return "这是该不该、值不值得的取舍，没有统一对错可直接判定。";
      return noBasisDetail();
    }
    if (layer === "L1") {
      return "已核的是能对上的那句事实或出处；其余执行情况与个体处境，没有口径统一的公开数据。";
    }
    if (isStatute) {
      return "已核的是对得上的那句制度文本；条文之外的实际执行情况，没有口径统一的公开数据。";
    }
    if (isCase || layer === "L3") {
      return "条文之外的个案适用取决于具体证据与裁量，不能仅凭类型标签直接判定。";
    }
    if (layer && UNVERIFIABLE[layer]) return UNVERIFIABLE[layer];
    return noBasisDetail();
  }

  function getUnverifiableText(crux) {
    return cruxTypeNote(crux, "remainder");
  }

  function renderCruxesAndBottomDiscuss(sortedCruxes, positionsList, totalSampleN) {
    if (!cruxEl) return;
    if (sortedCruxes.length === 0) {
      cruxEl.innerHTML =
        '<div class="cx lo"><div class="qq">暂无分歧提炼</div><div class="cx-unverifiable">未完成合并聚类，已按已有主张直接分组展示</div></div>';
      if (bottomDiscussEl) {
        bottomDiscussEl.innerHTML = "";
        bottomDiscussEl.style.display = "none";
      }
      return;
    }

    cruxEl.innerHTML = sortedCruxes
      .map((c, idx) => {
        const v = c && c.verdict ? c.verdict : {};
        const hasBasis = typeof v.basis_text === "string" && v.basis_text.trim().length > 0;
        const isHigh = hasBasis || c.adjudicability === "high";
        const layerLabel = layerFaceLabel(c.layer);
        const relKind = c.relation_kind || "";
        const relText = relationLabel(relKind);
        const relClass = relKind === "false_opposition" || relKind === "unresolved" || c.bearing === "not_bearing" ? "soft" : c.local_degradation ? "drop" : "bear";
        const relHtml = relText
          ? `<div class="cx-sec"><span class="cx-flag ${relClass}">${esc(relText)}</span>${c.bearing === "not_bearing" ? '<span class="cx-flag drop">不作为核心承重分歧</span>' : ""}</div>`
          : "";
        const bridgeHtml = c.bridge_speech ? `<div class="cx-bridge">${esc(c.bridge_speech)}</div>` : "";
        const degradeNote = dossierDegradeNote(c);
        const degradeHtml = degradeNote
          ? `<div class="cx-degrade">${esc(degradeNote)}</div>`
          : "";
        const disputeLines = extractDisputeLines(c, positionsList);
        const disputeHtml =
          disputeLines.length > 0
            ? `<div class="cx-sec cx-dispute"><div class="cx-sec-title">争的是什么</div>${disputeLines
                .map((line) => `<div class="cx-dispute-line">${esc(line)}</div>`)
                .join("")}</div>`
            : "";

        let checkHtml = "";
        if (hasBasis) {
          const isPartial = v.label === "部分核实" || v.coverage === "partial";
          const stmt = VERDICT_TEXT[v.label] || "与该条有关";
          const checkSecTitle = isPartial ? "部分核实（仅覆盖部分前提）" : "已提供核对依据的部分";
          const partialHintHtml = isPartial
            ? `<div class="cx-scope">${esc(partialVerdictHintOpen())}</div>`
            : "";
          const rawUrl = String(v.basis_url || "").trim();
          let linkHtml = "";
          if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
            if (isSearchOnlyUrl(rawUrl)) {
              const hintText = formatBasisHint(v.basis_title || v.evidence || "");
              linkHtml = `<div class="cx-link"><a href="${safeUrl(rawUrl)}" target="_blank" rel="noopener">→ 去官库核对</a><span class="basis-hint" style="font-size:12px;color:#6b6b6b">　·　${esc(hintText)}</span></div>`;
            } else {
              linkHtml = `<div class="cx-link"><a href="${safeUrl(rawUrl)}" target="_blank" rel="noopener">→ 官方原文</a></div>`;
            }
          }
          checkHtml = `
    <div class="cx-sec cx-check">
      <div class="cx-sec-title">${esc(checkSecTitle)}</div>
      ${partialHintHtml}
      <div class="cx-basis-title">${esc(v.basis_title || v.evidence || "")}</div>
      <div class="cx-quote">「${esc(v.basis_text.trim())}」</div>
      <div class="cx-meta">${esc(stmt)}${v.as_of ? " · 核对于 " + esc(v.as_of) : ""}</div>
      ${linkHtml}
      <div class="cx-scope">※ ${esc(v.scope_note || "只核了这一句，其余未核")}</div>
    </div>`;
        }

        const unverifiableHtml = hasBasis
          ? `
    <div class="cx-sec cx-unverifiable">
      <div class="cx-sec-title">当前材料未直接核对的部分</div>
      <div>${esc(getUnverifiableText(c))}</div>
    </div>`
          : `
    <div class="cx-sec cx-unverifiable">
      <div class="cx-sec-title">${esc(noBasisLabel())}</div>
      <div>${esc(cruxTypeNote(c, "no-basis"))}</div>
    </div>`;

        const originSources = collectCruxOrigins(c, positionsList);
        const originHtml = renderOriginLine(originSources);
        const relSources = Array.isArray(c.related_sources) ? c.related_sources.slice(0, 5) : [];
        const relCount = typeof c.related_count === "number" ? c.related_count : relSources.length;
        const zhihuSearchUrl = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(c.question || "")}`;
        const relListHtml =
          relSources.length > 0
            ? relSources
                .map((s) => {
                  const titleText = (s && s.title) || "知乎回答";
                  const authorText = displayAuthorName(typeof (s && s.author) === "string" ? s.author : "");
                  const titlePart = isClickableUrl(s && s.url)
                    ? `<a href="${safeUrl(s.url)}" target="_blank" rel="noopener">${esc(titleText)}　↗</a>`
                    : esc(titleText);
                  const authorPart = authorText ? `<span class="cx-src-meta">${esc(authorText)}</span>` : "";
                  return `<div class="cx-src-item">· ${titlePart}${authorPart}</div>`;
                })
                .join("")
            : '<div class="cx-src-item">暂无匹配的知乎原帖记录</div>';

        return `
  <div class="cx ${isHigh ? "hi" : "lo"}" data-crux-card="${idx}">
    <div class="cx-head">
      <div class="qq">${esc(c.question)}</div>
      <span class="tag t${esc(c.layer)}">${esc(layerLabel)}</span>
    </div>
    ${relHtml}${bridgeHtml}${degradeHtml}
    ${disputeHtml}
    ${originHtml}
    ${checkHtml}
    ${unverifiableHtml}
    <div class="cx-entry">
      <a href="#" class="cx-more" data-crux="${idx}"><span class="cx-caret">▾</span> 这个话题在知乎上有 <b>${totalSampleN}</b> 条内容（其中 ${relCount} 条在争这一点）</a>
      <div class="cx-sources" id="crux-sources-${idx}">${relListHtml}</div>
      <a href="${esc(zhihuSearchUrl)}" target="_blank" rel="noopener">去知乎搜这个问题 ↗</a>
    </div>
  </div>`;
      })
      .join("");

    const syncCarets = () => {
      cruxEl.querySelectorAll(".cx-more").forEach((lnk) => {
        const i = lnk.getAttribute("data-crux");
        const bx = document.getElementById(`crux-sources-${i}`);
        const caret = lnk.querySelector(".cx-caret");
        if (caret) {
          caret.textContent = bx && bx.classList.contains("open") ? "▴" : "▾";
        }
      });
    };

    const openCruxSources = (idx, { toggle = true } = {}) => {
      const box = document.getElementById(`crux-sources-${idx}`);
      if (!box) return;
      const wasOpen = box.classList.contains("open");
      cruxEl.querySelectorAll(".cx-sources.open").forEach((el) => el.classList.remove("open"));
      if (!toggle || !wasOpen) {
        box.classList.add("open");
      }
      syncCarets();
    };

    const moreLinks = cruxEl.querySelectorAll(".cx-more");
    for (const link of moreLinks) {
      link.addEventListener("click", function (e) {
        e.preventDefault();
        openCruxSources(link.getAttribute("data-crux"), { toggle: true });
      });
    }

    if (bottomDiscussEl) {
      bottomDiscussEl.style.display = "";
      bottomDiscussEl.innerHTML = `
  <div class="bd-title">这 ${sortedCruxes.length} 处分歧，想先看哪处的知乎原帖？</div>
  <div class="bd-btns">
    ${sortedCruxes
      .map((c, idx) => `<button type="button" class="bd-btn" data-crux="${idx}">${esc(c.question)}</button>`)
      .join("")}
  </div>`;

      const bdBtns = bottomDiscussEl.querySelectorAll(".bd-btn");
      for (const btn of bdBtns) {
        btn.addEventListener("click", function () {
          const idx = Number.parseInt(btn.getAttribute("data-crux") || "-1", 10);
          const cards = cruxEl.querySelectorAll(".cx");
          const card = idx >= 0 ? cards[idx] : null;
          if (card) {
            card.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          openCruxSources(String(idx), { toggle: false });
        });
      }
    }
  }

  function isTypeHighClaim(claim) {
    return Boolean(claim && (claim.layer === "L1" || (claim.layer === "L3" && claim.l3_kind === "statute")));
  }

  function collectPositionClaims(positionsList) {
    const out = [];
    const seen = new Set();
    for (const p of positionsList || []) {
      for (const c of (p && p.claims) || []) {
        if (!c) continue;
        const key = c.id || [c.item_id, c.text].join("::");
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(c);
      }
    }
    return out;
  }

  function computeTypeRatioFromClaims(claims) {
    const list = claims || [];
    let high = 0;
    let l3Case = 0;
    let l3Unspecified = 0;
    for (const c of list) {
      if (isTypeHighClaim(c)) high += 1;
      else if (c && c.layer === "L3" && c.l3_kind === "case") l3Case += 1;
      else if (c && c.layer === "L3") l3Unspecified += 1;
    }
    const total = list.length;
    return {
      high,
      total,
      ratio: total > 0 ? Number((high / total).toFixed(2)) : 0,
      unit: "claim",
      l3_case: l3Case,
      l3_unspecified: l3Unspecified
    };
  }

  function resolveAdjudicability(S) {
    const raw = S && S.adjudicability ? S.adjudicability : { high: 0, total: 0, ratio: 0 };
    if (raw.unit === "claim" && typeof raw.total === "number" && raw.total >= 0) {
      return {
        high: raw.high || 0,
        total: raw.total || 0,
        ratio: typeof raw.ratio === "number" && Number.isFinite(raw.ratio) ? raw.ratio : 0,
        unit: "claim",
        l3_case: typeof raw.l3_case === "number" ? raw.l3_case : 0,
        l3_unspecified: typeof raw.l3_unspecified === "number" ? raw.l3_unspecified : 0
      };
    }
    const claims = collectPositionClaims(S && S.positions);
    if (claims.length > 0) return computeTypeRatioFromClaims(claims);
    return {
      high: raw.high || 0,
      total: raw.total || 0,
      ratio: typeof raw.ratio === "number" && Number.isFinite(raw.ratio) ? raw.ratio : 0,
      unit: "claim",
      l3_case: typeof raw.l3_case === "number" ? raw.l3_case : 0,
      l3_unspecified: 0
    };
  }

  function computeUnverifiableSummary(positionsList) {
    const counts = { L5: 0, L2: 0, L4: 0, L6: 0, L3_case: 0 };
    const labels = {
      L5: "价值选择",
      L2: "未来预测",
      L4: "定义分歧",
      L6: "利益立场",
      L3_case: "个案裁量"
    };
    for (const p of positionsList || []) {
      for (const c of (p && p.claims) || []) {
        if (!c || !c.layer) continue;
        if (c.layer === "L3" && c.l3_kind !== "statute") {
          counts.L3_case += 1;
        } else if (counts[c.layer] !== undefined) {
          counts[c.layer] += 1;
        }
      }
    }
    const topNames = Object.entries(counts)
      .filter(([, cnt]) => cnt > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([k]) => labels[k]);
    return topNames.length > 0 ? topNames.join("与") : "价值或预测判断";
  }

  function renderSources(allSources, sampleN) {
    if (!srcEl) return;
    lastSourcesAll = Array.isArray(allSources) ? allSources : [];
    const total = lastSourcesAll.length;
    const cap = 8;
    const shownCount = sourcesExpanded || total <= cap ? total : cap;
    const list = lastSourcesAll.slice(0, shownCount);
    const totalHint = sampleN && sampleN > total ? sampleN : total;
    let note = "";
    if (total > cap) {
      const action = sourcesExpanded
        ? '<button type="button" class="src-expand" data-src-action="collapse">收起为前 ' + cap + ' 条</button>'
        : '<button type="button" class="src-expand" data-src-action="expand">展开剩余 ' + (total - cap) + ' 条</button>';
      const cited = sourcesCitedNote(shownCount, totalHint);
      note = '<div class="src-note">' + (cited || ("以下展示赞同最高的 " + shownCount + " 条（共选取 " + totalHint + " 条内容）")) + " " + action + "</div>";
    } else {
      const cited = sourcesCitedNote(total, totalHint);
      if (cited) note = '<div class="src-note">' + cited + '</div>';
    }
    if (list.length === 0) {
      srcEl.innerHTML = "<ul><li>暂无来源记录</li></ul>";
      return;
    }
    srcEl.innerHTML = note + "<ul>" + list.map(function (s) {
      return "<li>· <a href=\"" + safeUrl(s.url) + "\" target=\"_blank\">" + esc(s.title) + "</a>　—　" + esc(displayAuthorName(s.author)) + "　·　" + esc(s.voteup) + " 赞</li>";
    }).join("") + "</ul>";
  }
  function renderDeclHtml(meta, totalSampleN) {
    const prefix = "以下分析针对本次选取的材料，标出其中的主张、理由与分歧；不推定这些材料覆盖整场讨论，也不据此估计人群支持率。这些材料可以用于结构分析与类型发现，但不足以推断指定人群或内容总体的观点比例；这里保留材料内计数，不作总体外推。";
    const safeSampleN = typeof totalSampleN === "number" && Number.isFinite(totalSampleN) ? totalSampleN : 0;
    const rawGroups = meta && Array.isArray(meta.query_groups) ? meta.query_groups : null;
    if (!rawGroups || rawGroups.length === 0) {
      const rawNote = meta && typeof meta.note === "string" && meta.note.trim()
        ? meta.note.trim()
        : "来源未记录";
      return `<p class="decl-main">${prefix}选取方式：知乎站内 ${safeSampleN} 条内容（${esc(rawNote)}）。</p>`;
    }

    const groups = rawGroups.map((g, i) => mapQueryGroup(g, i));
    const selectClause = formatSampleScope(safeSampleN, groups) + "。";

    const rowsHtml = groups
      .map((g, idx) => {
        const qHtml = (g.query === "" || isSkippedGroup(g))
          ? '<span class="dg-q dg-empty">（系统扩写未给出）</span>'
          : `<span class="dg-q">${esc(g.query)}</span>`;
        const tagHtml = g.source === "user"
          ? '<span class="dg-tag dg-user">你的原话</span>'
          : g.source === "counterpart"
            ? '<span class="dg-tag dg-counter">系统补的对立面问法</span>'
            : '<span class="dg-tag dg-expand">系统换角度</span>';
        let nHtml;
        if (isSkippedGroup(g)) {
          nHtml = '<span class="dg-n dg-na">未检索</span>';
        } else if (g.failed === true) {
          const failLabel = g.error_code === "RATE_LIMIT"
            ? "请求失败（限流）"
            : g.error_code === "TIMEOUT"
              ? "请求失败（超时）"
              : "请求失败";
          nHtml = `<span class="dg-n dg-fail">${failLabel}</span>`;
        } else if (g.got === null) {
          nHtml = '<span class="dg-n dg-na">条数未记录</span>';
        } else {
          nHtml = `<span class="dg-n">${g.got} 条</span>`;
        }
        return `<div class="dg-row"><span class="dg-i">${idx + 1}</span>${qHtml}${tagHtml}${nHtml}</div>`;
      })
      .join("");

    const hasExpand = groups.some((g) => g.source === "expand");
    const explainText = hasExpand
      ? "第一组是你的原话，第二组是系统改写的对立面问法，用来多搜到另一侧材料。从第 3 组起由系统换角度补充。换角度会改变能搜到什么，这里如实列出。"
      : "第一组是你的原话，第二组是系统改写的对立面问法，用来多搜到另一侧材料。";

    return `<p class="decl-main">${prefix}${selectClause}</p><div class="decl-groups">${rowsHtml}</div><p class="decl-explain">${explainText}</p>`;
  }

  /* ========== 任务 G：完整视图按原型重做 ==========
     模板逐段对应 tmp_ui_review/node-map-v1.html 的 buildFull()（:913-975）
     与辅助函数 claimHTML / checkBoxHTML（:813-829）。
     数据字段差异（已实测，见交付说明 §2）：
       - 原型 p.letter      → 产品 position.id（"A"/"B"/"C"）
       - 原型 crux.no       → 按显示顺序派生 i+1
       - 原型 crux.links    → 产品无此字段，按原型 :496-504 同口径现场派生（同层主张即卷入）
       - 原型 crux.checkable→ 按 VERDICT_TEXT 是否含 verdict.label 派生（原型 :490 同法）
       - 原型 A.sources_all → 产品 analysis 无该字段，用 analysis.sources 兜底（原型 :964 已有同样兜底） */
  function dossierClaimHTML(c) {
    if (!c || typeof c !== "object") return "";
    const s = c.source || {};
    const url = isClickableUrl(s.url) ? s.url : "";
    const layerName = layerFaceLabel(c.layer);
    const lyHtml = LAYER_TIP[c.layer] ? layerTipHtml(c.layer, "ly") : (layerName ? `<span class="ly">${esc(layerName)}</span>` : "");
    return `<div class="claim">
    <div class="ct">${lyHtml}${esc(c.text)}</div>
    ${c.quote ? `<blockquote>「${esc(c.quote)}」</blockquote>` : ""}
    <div class="cm"><span>${esc(displayAuthorName(s.author || ""))}</span><span>赞同 ${esc(claimVoteupText(c))}</span><span>${esc(TIER[c.tier] || "")}</span>${url ? `<a href="${safeUrl(url)}" target="_blank" rel="noopener">原文 ↗</a>` : ""}</div>
  </div>`;
  }

  function dossierCheckBoxHTML(cx, bar) {
    const v = (cx && cx.verdict) || {};
    const checkable = Object.prototype.hasOwnProperty.call(VERDICT_TEXT, v.label || "");
    if (checkable) {
      const b = bar || {};
      const isPartial = v.label === "部分核实" || v.coverage === "partial" || b.coverage === "partial";
      const headLabel = isPartial ? "部分核实 · 仅覆盖部分前提" : `可直接核对 · ${esc(VERDICT_TEXT[v.label] || v.label)}`;
      const url = isClickableUrl(b.basis_url || v.basis_url) ? b.basis_url || v.basis_url : "";
      return `<div class="check-box"><div class="t" ${isPartial ? `title="${esc(partialVerdictHintOpen())}"` : ""}>${headLabel}</div>
      ${isPartial ? `<div class="s">${esc(partialVerdictHintOpen())}</div>` : ""}
      <div class="c">依据：${esc(b.basis || v.evidence || v.basis_title || "")}${b.checked ? `<br>核的是：${esc(b.checked)}` : ""}</div>
      <div class="s">核对于 ${esc(b.as_of || v.as_of || "—")} · ※ ${esc(v.scope_note || b.scope_note || "只核了这一句，其余未核")}${url ? ` · <a href="${safeUrl(url)}" target="_blank" rel="noopener">官方原文 ↗</a>` : ""}</div></div>`;
    }
    return `<div class="nocheck"><span class="t">${esc(noBasisLabel())}</span>${esc(cruxTypeNote(cx, "no-basis"))}</div>`;
  }

  function consistencyApi() {
    if (typeof CruxConsistency !== "undefined") return CruxConsistency;
    return null;
  }

  // 与地图、校验门同一套派生：只读 participants（缺失则由 claim_ids 归属回退）。不再用「同层即卷入」。
  function dossierCruxLinks(crux, positionsList) {
    const api = consistencyApi();
    if (api && typeof api.cruxPositionLinks === "function") {
      return api.cruxPositionLinks(crux, positionsList);
    }
    const links = [];
    const claimIds = new Set(
      Array.isArray(crux && crux.claim_ids) ? crux.claim_ids.filter((id) => typeof id === "string" && id.trim()) : []
    );
    const parts = Array.isArray(crux && crux.participants) ? crux.participants : [];
    for (const p of positionsList || []) {
      if (!p || typeof p !== "object") continue;
      const pid = String(p.id || "").trim();
      if (parts.length && !parts.includes(pid)) continue;
      const hits = (Array.isArray(p.claims) ? p.claims : []).filter(
        (c) => c && c.id && claimIds.has(c.id)
      );
      if (!hits.length && parts.length && parts.includes(pid)) {
        links.push({ pos: p, hits: [], major: true });
        continue;
      }
      if (hits.length === 0) continue;
      links.push({ pos: p, hits, major: true });
    }
    return links;
  }

  function dossierFindBar(crux, verdictList) {
    const v = (crux && crux.verdict) || {};
    const ev = v.basis_title || v.evidence || "";
    if (ev) {
      const exact = (verdictList || []).find((b) => b && String(b.basis || "") === String(ev));
      if (exact) return exact;
    }
    const art = (ev.match(/第[一二三四五六七八九十百]+条/) || [])[0];
    if (!art) return null;
    return (verdictList || []).find((b) => b && String(b.basis || "").includes(art)) || null;
  }

  function dossierSubHTML(str) {
    const s = String(str == null ? "" : str);
    if (!mapSeg) return esc(s);
    const parts = [...mapSeg.segment(s)].map((x) => x.segment);
    const out = [];
    for (const t of parts) {
      if (out.length && !/^\s+$/.test(out[out.length - 1]) && /^[？?！!。，,、；;：:」』）)]+$/.test(t)) {
        out[out.length - 1] += t;
      } else {
        out.push(t);
      }
    }
    return out
      .map((t) => (/^\s+$/.test(t) ? esc(t) : `<span class="m-w">${esc(t)}</span>`))
      .join("");
  }

  function renderFullDossier(S, ctx) {
    if (!fullBodyEl) return;
    const A = S && typeof S === "object" ? S : {};
    const sm = A.sample_meta || {};
    const adj = ctx.adj || {};
    const noise = A.noise || {};
    const positionsList = ctx.positionsList || [];
    const cruxList = ctx.sortedCruxes || [];
    const consensusList = ctx.consensusList || [];
    const verdictList = ctx.verdictList || [];
    const pct = ctx.pct;
    const nCheck = cruxList.filter((c) =>
      Object.prototype.hasOwnProperty.call(VERDICT_TEXT, (c && c.verdict && c.verdict.label) || "")
    ).length;

    const sec = (no, id, title, html, idx) =>
      `<div class="full-sec" style="transition-delay:${idx * 45}ms"><h2 class="sec" id="${id}"><span>${no}</span>${title}</h2>${html}</div>`;

    const heroHtml = `<div class="dossier-hero">
    <div>
      <div class="dh-tag">完整调查档案</div>
      <div class="dh-title">${esc((A.topic && A.topic.query) || "")}</div>
      <p class="dh-sub">${dossierSubHTML(ctx.heroSub || "")}</p>
    </div>
    <div class="dh-stats">
      <div class="dh-stat"><div class="num">${esc(sm.n || 0)}</div><div class="lbl">样本条数</div></div>
      <div class="dh-stat"><div class="num">${pct}%</div><div class="lbl">经验事实或制度文本占比</div></div>
      <div class="dh-stat"><div class="num">${positionsList.length}</div><div class="lbl">派立场</div></div>
      <div class="dh-stat"><div class="num">${cruxList.length}</div><div class="lbl">处关键分歧</div></div>
    </div>
  </div>`;
    let h = "";
    if (fullHeroEl) fullHeroEl.innerHTML = heroHtml;
    else h += heroHtml;

    const groupN = typeof sm.pages === "number" && sm.pages > 0 ? sm.pages : 0;
    h += sec("01", "f-purpose", "这次材料里能看见什么", `<div class="card ratio-box">
    <div>
      <p style="margin:0 0 8px">共 <b>${esc(sm.n || 0)}</b> 条材料${groupN ? `，来自 ${esc(groupN)} 组关键词的检索结果` : ""}。提炼出 <b>${positionsList.length}</b> 派立场、<b>${cruxList.length}</b> 处关键分歧，其中 <b>${nCheck}</b> 处已提供公开依据。「材料」指本次选取的内容条目，「答主」指这些条目的作者，「论据」指从材料中抽出并归入某立场的主张，「交锋」指针对某一分歧、由已归属立场提出的表述。</p>
      <p style="margin:0;font-size:13px;color:var(--m-muted)">${noise.count ? `另有 ${esc(noise.count)} 条${esc(noise.note || "")}未纳入结构图。` : ""}</p>
    </div>
    <div>
      <div class="meter-meta"><span>经验事实或制度文本 / 全部主张</span><b>${esc(adj.high || 0)} / ${esc(adj.total || 0)}（${pct}%）</b></div>
      <div class="meter-track"><div class="meter-fill" style="--pct:${pct}%"></div></div>
      <div class="meter-meta"><span>其余为价值判断、预测或利益处境</span><span>${100 - pct}%</span></div>
      ${adj.total && noise.count ? `<p class="meter-denom" style="margin:8px 0 0;font-size:12px;color:var(--m-muted)">分母 ${esc(adj.total)} 是抽出的全部主张，其中含未归入立场、未纳入结构图的 ${esc(noise.count)} 条。</p>` : ""}
    </div>
  </div>`, 1);

    h += sec("02", "f-consensus", "各方都同意的",
      consensusList.length > 0
        ? `<div class="cons-grid">${consensusList
            .map((c, i) => `<div class="cons-item"><span class="ci-no">${String(i + 1).padStart(2, "0")}</span><p>${esc(c)}</p></div>`)
            .join("")}</div>`
        : `<div class="card"><p style="margin:0">本次材料中未提炼出各方共同接受的说法。</p></div>`, 2);

    const stanceCols = positionsList
      .map((p) => `<div class="stance-col" data-st-col="${esc(p.id)}">
    <div class="sc-head"><span class="sc-id">立场 ${esc(p.id)}</span><span class="sc-cnt">${(p.claims || []).length} 条论据</span></div>
    <h3>${esc(p.label)}</h3><p>${esc(p.steelman)}</p></div>`)
      .join("");
    const totalClaims = positionsList.reduce((s, p) => s + ((p.claims || []).length), 0);
    const tabBtns = [`<button type="button" class="tab-btn on" data-st="ALL">全部论据（${totalClaims}）</button>`]
      .concat(positionsList.map((p) => `<button type="button" class="tab-btn" data-st="${esc(p.id)}">立场 ${esc(p.id)}（${(p.claims || []).length}）</button>`))
      .join("");
    const claimPanels = positionsList
      .map((p) => `<div class="card" data-st-panel="${esc(p.id)}"><h3>立场 ${esc(p.id)} · ${esc(p.label)}（${(p.claims || []).length} 条）</h3>${(p.claims || []).map(dossierClaimHTML).join("")}</div>`)
      .join("");
    h += sec("03", "f-positions", "谁在说什么",
      `<div class="stance-grid">${stanceCols}</div><div class="tab-bar" role="tablist">${tabBtns}</div><div id="stancePanels">${claimPanels}</div>`, 3);

    h += sec("04", "f-crux", "分歧在哪", cruxList
      .map((x, i) => {
        const links = dossierCruxLinks(x, positionsList);
        const sides = links.slice(0, 2);
        const checkable = Object.prototype.hasOwnProperty.call(VERDICT_TEXT, (x.verdict && x.verdict.label) || "");
        const lineText = (e) => {
          if (e && e.hits && e.hits[0] && e.hits[0].text) return e.hits[0].text;
          return "";
        };
        const clashHtml = sides.length >= 2 && x.relation_kind !== "one_sided"
          ? `<div class="clash-row">
          <div class="clash-side"><div class="cs-k">立场 ${esc(sides[0].pos.id)} · ${esc(sides[0].pos.label)}</div><p>${esc(lineText(sides[0]))}</p></div>
          <div class="clash-vs">VS</div>
          <div class="clash-side"><div class="cs-k">立场 ${esc(sides[1].pos.id)} · ${esc(sides[1].pos.label)}</div><p>${esc(lineText(sides[1]))}</p></div>
        </div>`
          : links.map((e) => `<p>立场 ${esc(e.pos.id)}${lineText(e) ? "：" + esc(lineText(e)) : ""}</p>`).join("");
        const layerHtml = LAYER_TIP[x.layer] ? layerTipHtml(x.layer) : (layerFaceLabel(x.layer) ? `<span class="ly">${esc(layerFaceLabel(x.layer))}</span>` : "");
        const whoLine = x.relation_kind === "one_sided"
          ? (links.length > 0 ? joinChineseList(links.map((e) => formatStanceName(e.pos))) + " · 只有一方提出" : "只有一方提出")
          : (links.length >= 2 ? joinChineseList(links.map((e) => formatStanceName(e.pos))) : (links.length === 1 ? formatStanceName(links[0].pos) : "本次材料未对撞"));
        const degradeNote = dossierDegradeNote(x);
        const degradeHtml = degradeNote ? `<div class="cx-degrade">${esc(degradeNote)}</div>` : "";
        return `<div class="card${checkable ? " check" : ""}"><h3>分歧 ${i + 1} · ${esc(x.question)}</h3>
      <p style="margin:0 0 8px;font-size:12.5px;color:var(--m-muted)">${layerHtml}${layerHtml ? " · " : ""}${whoLine}</p>
      ${clashHtml}${degradeHtml}${dossierCheckBoxHTML(x, dossierFindBar(x, verdictList))}</div>`;
      })
      .join(""), 4);

    h += sec("05", "f-verdict", "已经核对的",
      verdictList.length > 0
        ? verdictList
            .map((b) => {
              const partialPrefix = (b.coverage === "partial" || b.label === "部分核实") ? "【部分核实】" : "";
              return `<div class="card check"><h3>${partialPrefix}${esc(String(b.checked || "").replace(/错误/g, "与该条不一致"))}</h3>
    <p>依据：<b>${esc(b.basis)}</b> · 核对于 ${esc(b.as_of)}${isClickableUrl(b.basis_url) ? ` · <a href="${safeUrl(b.basis_url)}" target="_blank" rel="noopener">官方原文 ↗</a>` : ""}</p><p style="margin-bottom:0;font-size:12.5px;color:var(--m-muted)">※ ${esc(b.scope_note)}</p></div>`;
            })
            .join("")
        : `<div class="card"><p style="margin:0">本次选取材料中，暂无已提供公开依据原文的核对结论。这不等于整场争论没有可查对象，也可能只是当前事实库尚未收录。</p></div>`, 5);

    const srcs = Array.isArray(A.sources_all) && A.sources_all.length > 0
      ? A.sources_all
      : (Array.isArray(A.sources) ? A.sources : []);
    const srcNote = sourcesCitedNote(srcs.length, sm && sm.n);
    const srcNoteHtml = srcNote ? `<div class="src-note">${esc(srcNote)}</div>` : "";
    h += sec("06", "f-sources", "原始内容",
      `${srcNoteHtml}<div class="card">${srcs
        .map((s, i) => `<div class="src"><span class="sn">${String(i + 1).padStart(2, "0")}</span><a href="${safeUrl(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a><span class="m">${esc(displayAuthorName(s.author))} · 赞同 ${esc(s.voteup)}</span></div>`)
        .join("")}</div>`, 6);

    fullBodyEl.innerHTML = h;

    // tab 切换（点击 tab 或点击对应立场列均可联动筛选）
    const selectStanceTab = (st) => {
      fullBodyEl.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("on", b.dataset.st === st));
      fullBodyEl.querySelectorAll("[data-st-panel]").forEach((p) => {
        p.style.display = st === "ALL" || p.dataset.stPanel === st ? "" : "none";
      });
    };
    fullBodyEl.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.onclick = () => selectStanceTab(btn.dataset.st);
    });
    fullBodyEl.querySelectorAll(".stance-col[data-st-col]").forEach((col) => {
      col.onclick = () => {
        const st = col.dataset.stCol;
        if (st) selectStanceTab(st);
      };
    });

    // 入场动画：在 #report-panel (.view-full) 与 #fullBody 同步触发 revealed
    if (reportPanelEl) reportPanelEl.classList.remove("revealed");
    fullBodyEl.classList.remove("revealed");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (reportPanelEl) reportPanelEl.classList.add("revealed");
        fullBodyEl.classList.add("revealed");
      });
    });
  }

  function renderAnalysis(S, { isUnavailable = false, searchGroups = null, snapshot = null, fromPreset = false } = {}) {
    if (reportStatusEl) {
      reportStatusEl.className = "report-status";
      reportStatusEl.hidden = true;
    }
    if (reportPanelEl && !(document.body.classList.contains("mode-map") && mapViewEl && !mapViewEl.hidden)) {
      reportPanelEl.hidden = false;
    }
    setReportLoading(false);
    const topic = S && S.topic ? S.topic : { query: "", type: "social", senses: [] };
    const meta = S && S.sample_meta ? S.sample_meta : { n: 0, pages: 0, note: "" };
    if (S && typeof S === "object" && (!S.sample_meta || typeof S.sample_meta !== "object")) {
      S.sample_meta = meta;
    }
    if (Array.isArray(searchGroups) && searchGroups.length > 0 && (!Array.isArray(meta.query_groups) || meta.query_groups.length === 0)) {
      meta.query_groups = searchGroups.map((g, i) => mapQueryGroup(g, i));
    }
    const verdictList = Array.isArray(S && S.verdict_bar) ? S.verdict_bar : [];
    const consensusList = Array.isArray(S && S.consensus) ? S.consensus : [];
    const positionsList = Array.isArray(S && S.positions) ? S.positions : [];
    const rawCruxesList = Array.isArray(S && S.cruxes) ? S.cruxes : [];
    const sortedCruxes = sortCruxesForDisplay(rawCruxesList);
    const A = resolveAdjudicability(S);
    const noise = S && S.noise ? S.noise : { count: 0, note: "" };
    const sourcesList = Array.isArray(S && S.sources) ? S.sources : [];

    const ratio = typeof A.ratio === "number" && Number.isFinite(A.ratio) ? A.ratio : 0;
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    const totalSampleN = meta.n || 0;
    const cruxVerifiedN = sortedCruxes.filter((c) => c && c.verdict && c.verdict.basis_text).length;
    const verifiedN = typeof (S && S.verified && S.verified.count) === "number"
      ? S.verified.count
      : Math.max(verdictList.length, cruxVerifiedN);
    const H = verifiedN;

    qEl.textContent = topic.query || "";
    // 不再拼 meta.note：后端硬编码的 note 语义与下句重复，统一由 sampleLine 同源供给 #qmeta 与 .dh-sub
    // 组数口径与 #decl 共用 formatSampleScope：M = 组数 - 失败 - 跳过，不再用 meta.pages
    const sampleLine = `${formatSampleScope(totalSampleN, meta.query_groups)}；本次分析仅针对这些选取材料`;
    qmetaEl.textContent = sampleLine;
    renderTopicStatusHint(isUnavailable ? "" : (S && S.topic_status));
    ensureTopicLibraryFacts(S);
    if (snapshot && snapshot.id && !isUnavailable) {
      showSnapshotBanner(snapshot, S, topic.query || "");
    }

    renderPurpose(S, {
      posN: positionsList.length,
      consN: consensusList.length,
      bearing: sortedCruxes.filter((c) => c && c.bearing && c.bearing !== "not_bearing").length,
      falseOpp: sortedCruxes.filter((c) => c && c.relation_kind === "false_opposition").length,
      oneSided: sortedCruxes.filter((c) => c && c.relation_kind === "one_sided").length,
      degraded: sortedCruxes.filter((c) => c && c.local_degradation).length,
      verifiedN: verifiedN,
      unavailable: isUnavailable
    });
    const nObservedForReport = sortedCruxes.filter((c) => c && c.relation_kind === "one_sided").length;
    const nMisalignedForReport = sortedCruxes.filter((c) => c && (c.relation_kind === "false_opposition" || c.relation_kind === "unresolved")).length;
    const nRealForReport = sortedCruxes.length - nObservedForReport - nMisalignedForReport;
    if (!isUnavailable && (totalSampleN > 0 || positionsList.length > 0)) {
      renderIntro(positionsList.length, sortedCruxes.length, nRealForReport, H);
      renderArgumentChain(positionsList.length, sortedCruxes.length, H, totalSampleN);
    } else {
      hideIntroAndOverview();
    }

    if (verdictList.length > 0) {
      verdictEl.classList.remove("verdict-empty");
      verdictEl.innerHTML = verdictList
        .map((v) => {
          const isPartialBar = v.coverage === "partial" || v.label === "部分核实";
          const vtagLabel = isPartialBar ? "部分核实" : "已核实";
          const hintHtml = isSearchOnlyUrl(v.basis_url)
            ? `<div class="basis-hint" style="font-size:12px;color:#6b6b6b;margin-top:4px">${esc(formatBasisHint(v.basis))}</div>`
            : "";
          return `
  <div class="verdict-item">
    <div class="row"><span class="vtag"${isPartialBar ? ` title="${esc(partialVerdictHintOpen())}"` : ""}>${esc(vtagLabel)}</span>${isPartialBar ? `<span class="checked">${esc(partialVerdictHintOpen())}</span>` : ""}<span class="checked">我们核了这一句：${esc(String(v.checked || "").replace(/错误/g, "与该条不一致"))}</span></div>
    <div class="basis">依据：<a href="${safeUrl(v.basis_url)}" target="_blank">${esc(v.basis)}</a>　·　截至 ${esc(v.as_of)}　·　${esc(v.scope_note)}</div>${hintHtml}
  </div>`;
        })
        .join("");
    } else {
      verdictEl.classList.add("verdict-empty");
      verdictEl.innerHTML =
        `<div class="verdict-empty-title"><b>本次选取材料中，暂无已提供公开依据原文的核对结论</b></div>` +
        `<div class="verdict-empty-body">我们只在能拿到公开依据原文的地方给出核对说明。这不等于整场争论没有可查对象，也可能只是当前事实库尚未收录。<br>其他有出处的判断不因此失效；想继续看分歧，可到 04。</div>`;
    }

    if (consensusList.length > 0) {
      consensusEl.innerHTML = `<div><span class="k">共识</span>在本次材料中，无论哪一派都同意：</div>
   <ul>${consensusList.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`;
    } else {
      consensusEl.innerHTML = '<div><span class="k">共识</span>暂未提取出明确共识</div>';
    }

    closePositionStage();
    renderPositionCompare(positionsList);

    if (positionsList.length > 0) {
      lastPositions = positionsList;
      positionsEl.innerHTML = positionsList
        .map(
          (p, idx) => `
  <div class="pc" data-pos="${idx}">
    <div class="hd"><span class="id">${esc(p.id)}</span><span class="lb">${esc(p.label)}</span></div>
    ${p.steelman ? `<div class="sm-note">按材料重建的立场表述，不是原话</div><div class="sm">${esc(p.steelman)}</div>` : ""}
    ${renderOriginLine(collectPositionOrigins(p))}
    <div class="cnt">${(p.claims || []).length} 条论据 · 点击查看</div>
  </div>`
        )
        .join("");
    } else {
      lastPositions = [];
      positionsEl.innerHTML = '<div class="pc"><div class="sm">未见明显对立</div></div>';
    }

    renderCruxesAndBottomDiscuss(sortedCruxes, positionsList, totalSampleN);

    const unverSummary = computeUnverifiableSummary(positionsList);
    adjEl.innerHTML = `
  <div class="t">本次所抽主张的类型构成</div>
  <div class="bar"><div class="b1" style="width:${pct}%"></div>
  <div class="b2" style="width:${100 - pct}%"></div></div>
  <div class="bar-legend"><span>${pct}% 经验事实或制度文本</span><span>${100 - pct}% 其他类型</span></div>
  <div class="adjn">本次从 ${totalSampleN} 个材料单元抽出 ${A.total || 0} 条主张，其中 ${A.high || 0} 条按当前手册归为经验事实或制度文本类（${A.high || 0}/${A.total || 0}，约 ${pct}%）。这是所抽主张的类型构成，不表示已核实，也不表示相同比例的争论能够解决。个案适用 ${typeof A.l3_case === "number" ? A.l3_case : 0} 条已计入总数、未算进前面那一类。${formatNoiseClause(noise)}其余类型主要涉及${esc(unverSummary)}。</div>
  <div class="adjn">在这些主张里，${((S && S.check_eligibility && S.check_eligibility.C) || 0)} 条能指明要核对的对象和范围，${((S && S.check_eligibility && S.check_eligibility.N) || 0)} 条不宜直接核，${((S && S.check_eligibility && S.check_eligibility.U) || 0)} 条还不能确定。已提供公开依据 ${((S && S.verified && S.verified.count) || verifiedN)} 项。这场争论能不能解决，本次不作判断。</div>`;

    const allSources = Array.isArray(S && S.sources_all) && S.sources_all.length > 0 ? S.sources_all : sourcesList;
    renderSources(allSources, totalSampleN);

    if (declEl) {
      declEl.innerHTML = isUnavailable ? "" : renderDeclHtml(meta, totalSampleN);
    }

    // 任务 G：完整视图主体按原型 dossier 结构渲染（旧六段仍在 #legacyReport 内隐藏保留）
    if (isUnavailable) {
      if (fullBodyEl) {
        fullBodyEl.innerHTML = "";
        fullBodyEl.classList.remove("revealed");
      }
    } else {
      renderFullDossier(S, {
        positionsList,
        sortedCruxes,
        consensusList,
        verdictList,
        adj: A,
        pct,
        heroSub: sampleLine
      });
    }

    renderMapView(S, {
      isUnavailable,
      positionsList,
      sortedCruxes,
      consensusList,
      verdictList,
      verifiedN,
      fromPreset,
      snapshot
    });
  }

  function renderUnavailableState(query) {
    renderAnalysis(
      {
        topic: { query, type: "social", senses: [] },
        sample_meta: { n: 0, pages: 0, note: "实时解析未成功，且本地题库暂无该问题预生成结果" },
        verdict_bar: [],
        consensus: [],
        positions: [],
        cruxes: [],
        adjudicability: { high: 0, total: 0, ratio: 0 },
        noise: { count: 0, note: "暂无数据" },
        sources: []
      },
      { isUnavailable: true }
    );
  }

  function buildLocalFallbackAnalysis(query, items, parts, pagesTotal, successSearchGroups, parsedItemIds) {
    const itemsMap = new Map();
    for (const item of items || []) {
      if (item && item.id) itemsMap.set(item.id, item);
    }

    const groupsByLayer = new Map();
    const allClaims = [];
    const activeItemIds = new Set();

    for (const part of parts) {
      for (const claim of part.claims || []) {
        if (!claim || !claim.layer) continue;
        const srcItem = itemsMap.get(claim.item_id);
        const enrichedClaim = {
          ...claim,
          source: srcItem
            ? { author: srcItem.author || "知乎答主", url: srcItem.url || "#", voteup: srcItem.voteup || 0 }
            : { author: "知乎答主", url: "#", voteup: 0 }
        };
        if (!groupsByLayer.has(claim.layer)) {
          groupsByLayer.set(claim.layer, []);
        }
        groupsByLayer.get(claim.layer).push(enrichedClaim);
        allClaims.push(enrichedClaim);
        if (claim.item_id) activeItemIds.add(claim.item_id);
      }
    }

    const positions = [];
    let idx = 0;
    for (const layer of LAYER_ORDER) {
      const claims = groupsByLayer.get(layer);
      if (!claims || claims.length === 0) continue;
      positions.push({
        id: String.fromCharCode(65 + idx),
        label: layerFaceLabel(layer),
        steelman: "",
        claims
      });
      idx += 1;
    }

    const hasClaim = activeItemIds.size;
    const totalItems = (items || []).length > 0 ? Math.max(items.length, hasClaim) : hasClaim;
    const typeStats = computeTypeRatioFromClaims(allClaims);
    const helper = typeof ExtractResilience !== "undefined" ? ExtractResilience : null;
    const cov = helper && typeof helper.summarizeExtractCoverage === "function"
      ? helper.summarizeExtractCoverage({ items, parsedItemIds: parsedItemIds || [], claims: allClaims })
      : null;
    const noiseCount = cov ? cov.unextracted_total : Math.max(0, totalItems - hasClaim);

    const sources = [...(items || [])]
      .sort((a, b) => (b.voteup || 0) - (a.voteup || 0))
      .slice(0, 8)
      .map((s) => ({
        title: s.title || "知乎内容",
        author: s.author || "匿名用户",
        url: s.url || "#",
        voteup: s.voteup || 0
      }));

    return {
      topic: { query, type: "social", senses: [] },
      sample_meta: {
        n: totalItems,
        pages: successSearchGroups || parts.length,
        note: `合并服务降级（已完成 ${parts.length}/${pagesTotal} 片本地按层分组）`
      },
      verdict_bar: [],
      consensus: [],
      positions,
      cruxes: [],
      adjudicability: typeStats,
      noise: cov
        ? {
            count: cov.unextracted_total,
            failed_unparsed: cov.failed_unparsed,
            parsed_no_claim: cov.parsed_no_claim,
            note: "未能抽出有效主张的内容"
          }
        : { count: noiseCount, note: "未能抽出有效主张的内容" },
      sources
    };
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    if (!res.ok || !data || data.ok === false) {
      const code = data && data.error && data.error.code ? data.error.code : `HTTP_${res.status}`;
      const msg = data && data.error && data.error.message ? data.error.message : "请求失败";
      const err = new Error(`${code}: ${msg}`);
      err.code = code;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const EXTRACT_TIMEOUT_MS = 45000;

  async function postExtractOnce(payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXTRACT_TIMEOUT_MS);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      let data = null;
      try {
        data = await res.json();
      } catch {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      if (!res.ok || !data || data.ok === false) {
        const code = data && data.error && data.error.code ? data.error.code : `HTTP_${res.status}`;
        const msg = data && data.error && data.error.message ? data.error.message : "请求失败";
        const err = new Error(`${code}: ${msg}`);
        err.code = code;
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.name === "AbortError") {
        const timeoutErr = new Error("请求超时");
        timeoutErr.timeout = true;
        timeoutErr.name = "AbortError";
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function postExtractWithRetry(payload) {
    const helper = typeof ExtractResilience !== "undefined" ? ExtractResilience : null;
    if (helper && typeof helper.withOneRetry === "function") {
      return helper.withOneRetry(() => postExtractOnce(payload), helper.isRetryableExtractFailure);
    }
    try {
      return await postExtractOnce(payload);
    } catch (err) {
      const retryable = helper && typeof helper.isRetryableExtractFailure === "function"
        ? helper.isRetryableExtractFailure(err)
        : Boolean(err && (err.status === 502 || err.timeout || /HTTP\s*502|超时|timeout/i.test(String(err.message || ""))));
      if (!retryable) throw err;
      return postExtractOnce(payload);
    }
  }

  function applyExtractCoverage(analysis, items, parsedItemIds, claims) {
    const helper = typeof ExtractResilience !== "undefined" ? ExtractResilience : null;
    if (!helper || typeof helper.summarizeExtractCoverage !== "function" || !analysis) {
      return null;
    }
    const cov = helper.summarizeExtractCoverage({ items, parsedItemIds, claims });
    analysis.noise = analysis.noise && typeof analysis.noise === "object" ? analysis.noise : {};
    analysis.noise.count = cov.unextracted_total;
    analysis.noise.failed_unparsed = cov.failed_unparsed;
    analysis.noise.parsed_no_claim = cov.parsed_no_claim;
    if (analysis.counts && typeof analysis.counts === "object") {
      analysis.counts.unextracted = cov.unextracted_total;
    }
    return cov;
  }

  async function fetchSearch(query, depth, options) {
    const bypassSnapshot = Boolean(options && options.bypassSnapshot);
    let searchUrl = `/api/search?q=${encodeURIComponent(query)}&depth=${encodeURIComponent(normalizeDepth(depth))}`;
    if (bypassSnapshot) searchUrl += "&refresh=1";
    const res = await fetch(searchUrl);
    let data = null;
    try {
      data = await res.json();
    } catch {
      throw new Error(`HTTP ${res.status}`);
    }
    if (!res.ok || !data || data.ok === false) {
      const code = data && data.error && data.error.code ? data.error.code : `HTTP_${res.status}`;
      const msg = data && data.error && data.error.message ? data.error.message : "检索失败";
      const err = new Error(`${code}: ${msg}`);
      err.code = code;
      err.status = res.status;
      if (data && data.error && Array.isArray(data.error.supported_topics)) {
        err.supported_topics = data.error.supported_topics;
      }
      throw err;
    }
    return data;
  }

  function chunkItems(items, size) {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }
    return chunks;
  }

  async function lookupPresetQuestion(query) {
    try {
      const res = await fetch("/data/questions.json");
      if (!res.ok) return null;
      const raw = await res.json();
      const list = Array.isArray(raw) ? raw : Object.values(raw || {});
      if (!Array.isArray(list)) return null;
      const norm = query.trim().toLowerCase();
      return (
        list.find((item) => item && item.topic && String(item.topic.query || "").trim().toLowerCase() === norm) ||
        null
      );
    } catch {
      return null;
    }
  }

  function showDemoUnsupported(query, err) {
    setReportLoading(false);
    if (typeof hideWaitChrome === "function") hideWaitChrome();
    if (reportPanelEl) reportPanelEl.hidden = true;
    hideIntroAndOverview();
    if (qEl) qEl.textContent = query || "";
    if (qmetaEl) qmetaEl.textContent = "演示版未收录该话题，没有用其他话题的材料顶替。";
    const topics = (err && Array.isArray(err.supported_topics) && err.supported_topics.length)
      ? err.supported_topics
      : EXAMPLE_TOPICS.slice(0, 1);
    if (reportStatusEl) {
      reportStatusEl.hidden = true;
      reportStatusEl.className = "report-status is-notice";
    }
    showMapUnsupported(query, topics);
    showBanner("演示版暂仅支持以下预设话题：" + topics.join("、"));
  }
  async function handleFullFailure(runId, query, stepLabel, errDetail) {
    resetLiveEl();
    if (typeof hideWaitChrome === "function") hideWaitChrome();
    const preset = await lookupPresetQuestion(query);
    if (runId !== activeRunId) return;

    if (preset) {
      renderAnalysis(preset, { fromPreset: true });
      showBanner(`当前为预生成结果（实时解析未成功）· 失败步骤：${stepLabel}（${errDetail}）`, function () {
        runAnalysis(query, { bypassSnapshot: true });
      });
    } else {
      renderUnavailableState(query);
      showRetryBanner(stepLabel, errDetail, function () {
        runAnalysis(query);
      });
    }
  }

  const TOPIC_STATUS_HINT = {
    factual: "这份材料在回答同一个事实问题，没有形成对立立场",
    incoherent: "这份材料主题分散，回答的不是同一个问题",
    thin: "有效观点太少，构不成一场讨论"
  };

  function ensureTopicStatusEl() {
    let el = document.getElementById("topicStatusHint");
    if (!el && qmetaEl && qmetaEl.parentNode) {
      el = document.createElement("p");
      el.id = "topicStatusHint";
      el.className = "topic-status-hint";
      el.style.cssText = "margin:8px 0 0;font-size:13px;color:#646D7E;line-height:1.55;";
      qmetaEl.parentNode.insertBefore(el, qmetaEl.nextSibling);
    }
    return el;
  }


  function topicLibraryFactsMarkup(facts) {
    const list = Array.isArray(facts) ? facts : [];
    if (!list.length) return "";
    return (
      "<summary>本题依据库有 " + list.length + " 条对口已核命题</summary>" +
      "<p class=\"tl-note\">这些条文属于本题话题范围，说明库里确有可核对的依据。分歧句上是否标成「可直接核对」，仍须通过主体、焦点、条件三道闸门，不会因为同属一个话题就自动挂上。</p>" +
      "<ul>" +
      list
        .map(function (f) {
          const basis = f && f.basis_title ? " <span class=\"tl-basis\">" + esc(f.basis_title) + "</span>" : "";
          return "<li><b>" + esc((f && f.id) || "") + "</b> " + esc((f && f.claim) || "") + basis + "</li>";
        })
        .join("") +
      "</ul>"
    );
  }

  function renderTopicLibraryFacts(facts) {
    const list = Array.isArray(facts) ? facts : [];
    const el = document.getElementById("topic-library-facts");
    if (el) {
      if (!list.length) {
        el.hidden = true;
        el.innerHTML = "";
      } else {
        el.hidden = false;
        el.innerHTML = topicLibraryFactsMarkup(list);
      }
    }
    const purposeHost = document.getElementById("purpose-topic-lib");
    if (purposeHost) {
      if (!list.length) {
        purposeHost.hidden = true;
        purposeHost.innerHTML = "";
      } else {
        purposeHost.hidden = false;
        purposeHost.innerHTML = "<div class=\"tl-h\">本题依据库中的对口已核命题</div>" + topicLibraryFactsMarkup(list).replace(/^<summary>[\s\S]*?<\/summary>/, "");
      }
    }
  }

  let topicLibGen = 0;

  async function ensureTopicLibraryFacts(S) {
    const req = ++topicLibGen;
    if (S && Array.isArray(S.topic_library_facts)) {
      if (req !== topicLibGen) return S.topic_library_facts;
      renderTopicLibraryFacts(S.topic_library_facts);
      return S.topic_library_facts;
    }
    const q = S && S.topic && S.topic.query ? String(S.topic.query) : "";
    if (!q) {
      if (req === topicLibGen) renderTopicLibraryFacts([]);
      return [];
    }
    try {
      const res = await fetch("/api/topic-library-facts?q=" + encodeURIComponent(q));
      const data = await res.json();
      const facts = data && data.ok && Array.isArray(data.facts) ? data.facts : [];
      if (req !== topicLibGen) return facts;
      if (S && typeof S === "object") S.topic_library_facts = facts;
      renderTopicLibraryFacts(facts);
      return facts;
    } catch (err) {
      if (req === topicLibGen) renderTopicLibraryFacts([]);
      return [];
    }
  }

  function renderTopicStatusHint(status) {
    const el = ensureTopicStatusEl();
    if (!el) return;
    const textHint = TOPIC_STATUS_HINT[status] || "";
    if (!textHint) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.textContent = textHint;
  }

  function formatSnapshotClock(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return hh + ":" + mm;
  }

  function showSnapshotBanner(snapshot, analysis, query) {
    if (!snapshot || !snapshot.id) {
      return;
    }
    const n = analysis && analysis.sample_meta && typeof analysis.sample_meta.n === "number" ? analysis.sample_meta.n : 0;
    const shortId = String(snapshot.id).replace(/^s_/, "");
    const clock = formatSnapshotClock(snapshot.created_at);
    const bits = ["快照 #" + shortId, "基于 " + n + " 条材料"];
    if (clock) bits.push("采样于 " + clock);
    showBanner(bits.join(" · "), function () {
      runAnalysis(query, { bypassSnapshot: true });
    });
    const btn = bannerEl && bannerEl.querySelector(".banner-retry");
    if (btn) btn.textContent = "重新检索";
  }

  async function saveResultSnapshot(query, depth, search, analysis, token) {
    try {
      const payload = {
        question: query,
        depth: normalizeDepth(depth),
        search: search || {},
        analysis
      };
      if (token) payload.token = token;
      await postJson("/api/snapshot", payload);
    } catch {
      /* 快照失败不影响当次展示 */
    }
  }

  async function runAnalysis(rawQuery, options) {
    const inspected = (uiApi() && typeof uiApi().inspectUserQuery === "function")
      ? uiApi().inspectUserQuery(rawQuery)
      : (function () {
          const q = String(rawQuery || "").trim();
          if (!q) return { ok: false, message: "请输入需要分析的问题后再试", query: "" };
          return { ok: true, message: "", query: q };
        })();
    if (!inspected.ok) {
      showBanner(inspected.message || "请输入需要分析的问题后再试");
      if (searchInput) searchInput.focus();
      return;
    }
    const query = inspected.query;

    const runId = ++activeRunId;
    const depth = currentDepth;
    const tokenRetryUsed = Boolean(options && options.tokenRetryUsed);
    const bypassSnapshot = Boolean(options && options.bypassSnapshot);
    closePositionStage();
    hideIntroAndOverview();
    resetLiveEl();
    if (qEl) qEl.textContent = query;
    if (qmetaEl) qmetaEl.textContent = "正在分析这次选取的材料…";
    if (reportStatusEl) reportStatusEl.className = "report-status";
    setReportLoading(true);
    showMapSkeleton(query);
    showWaitChrome(query);
    setWaitPhase("search", "正在检索");
    topicLibGen += 1;
    renderTopicLibraryFacts([]);
    window.scrollTo(0, 0);

    // 1. 检索阶段
    showBanner("检索中…");
    let searchData;
    try {
      searchData = await fetchSearch(query, depth, { bypassSnapshot });
    } catch (err) {
      if (runId !== activeRunId) return;
      if (err && err.code === "DEMO_UNSUPPORTED_QUERY") {
        showDemoUnsupported(query, err);
        return;
      }
      await handleFullFailure(runId, query, "检索阶段", err.message || "检索失败");
      return;
    }
    if (runId !== activeRunId) return;

    const sessionToken = typeof searchData.session_token === "string" ? searchData.session_token : "";
    const items = Array.isArray(searchData.items) ? searchData.items : [];
    if (searchData.demo_preset && searchData.analysis) {
      // MOCK 预置分析：不要接着用（可能不存在的）票去抽 996 fixtures
      hideWaitChrome();
      renderAnalysis(searchData.analysis, { fromPreset: true, searchGroups: searchData.groups });
      return;
    }
    if (!bypassSnapshot && searchData.snapshot && searchData.snapshot.analysis) {
      const snapAnalysis = searchData.snapshot.analysis;
      if (items.length > 0) {
        snapAnalysis.sources_all = [...items]
          .sort((a, b) => (b.voteup || 0) - (a.voteup || 0))
          .map((s) => ({
            title: s.title || "知乎内容",
            author: s.author || "匿名用户",
            url: s.url || "#",
            voteup: s.voteup || 0
          }));
      }
      hideWaitChrome();
      renderAnalysis(snapAnalysis, {
        searchGroups: searchData.groups,
        snapshot: searchData.snapshot
      });
      return;
    }
    const successSearchGroups = Array.isArray(searchData.groups)
      ? searchData.groups.filter((g) => g && typeof g.got === "number" && g.got > 0).length
      : 0;
    const slices = chunkItems(items, 7);
    if (slices.length === 0) {
      await handleFullFailure(runId, query, "检索阶段", "未返回可用内容条目");
      return;
    }

    renderLiveSearch(items, searchData.groups, searchData.deduped);
    setWaitPhase("extract", `已抓取 <em>${items.length}</em> 条知乎回答，<br>正在拆解第 <em>1/${slices.length}</em> 组`);

    const mergeSources = {};
    for (const it of items) {
      if (it && typeof it.id === "string" && it.id.trim()) {
        mergeSources[it.id.trim()] = {
          title: typeof it.title === "string" ? it.title : "",
          author: typeof it.author === "string" ? it.author : "",
          url: typeof it.url === "string" ? it.url : "",
          voteup: typeof it.voteup === "number" && Number.isFinite(it.voteup) ? it.voteup : 0
        };
      }
    }

    // 2. 并行抽取阶段（每片 <= 10 条）
    const totalSlices = slices.length;
    let finishedCount = 0;
    const accClaims = [];
    showBanner(`解析中（0/${totalSlices}）…`);

    const settled = await Promise.all(
      slices.map(async (sliceItems) => {
        try {
          const extractPayload = { items: sliceItems, question: query };
          if (sessionToken) extractPayload.token = sessionToken;
          const res = await postExtractWithRetry(extractPayload);
          if (runId === activeRunId && res && Array.isArray(res.claims)) {
            accClaims.push(...res.claims);
            updateLiveLayers(accClaims);
          }
          return { ok: true, data: res, sliceItems };
        } catch (err) {
          return { ok: false, error: err, sliceItems };
        } finally {
          finishedCount += 1;
          if (runId === activeRunId) {
            showBanner(`解析中（${finishedCount}/${totalSlices}）…`);
            const current = Math.min(totalSlices, Math.max(1, finishedCount < totalSlices ? finishedCount + 1 : totalSlices));
            setWaitPhase("extract", `已抓取 <em>${items.length}</em> 条知乎回答，<br>正在拆解第 <em>${current}/${totalSlices}</em> 组`);
          }
        }
      })
    );
    if (runId !== activeRunId) return;

    const extractMismatch = settled.some((r) => !r.ok && r.error && r.error.code === "ITEMS_MISMATCH");
    if (extractMismatch) {
      setReportLoading(false);
      showBanner("结果已失效，请重新检索", function () {
        runAnalysis(query);
      });
      return;
    }
    const extractExpired = settled.some((r) => !r.ok && r.error && r.error.code === "TOKEN_EXPIRED");
    if (extractExpired && !tokenRetryUsed) {
      return runAnalysis(query, { tokenRetryUsed: true });
    }

    const okParts = [];
    const failedErrors = [];
    const parsedItemIds = [];
    let nextClaimSeq = 1;
    for (const r of settled) {
      if (r.ok && r.data && Array.isArray(r.data.claims)) {
        const renumbered = r.data.claims.map((c) => ({
          ...c,
          id: `c${nextClaimSeq++}`
        }));
        okParts.push({ claims: renumbered });
        for (const it of r.sliceItems || []) {
          if (it && typeof it.id === "string" && it.id.trim()) parsedItemIds.push(it.id.trim());
        }
      } else {
        failedErrors.push(r.error ? r.error.message : "解析失败");
      }
    }

    if (okParts.length === 0) {
      await handleFullFailure(runId, query, "解析阶段", failedErrors[0] || "全部分片解析失败");
      return;
    }

    const failedCount = totalSlices - okParts.length;

    // 3. 合并阶段
    setWaitPhase("merge", "正在归并立场与分歧");
    showBanner("合并中…");
    try {
      const mergePayload = {
        parts: okParts,
        question: query,
        sources: mergeSources
      };
      if (sessionToken) mergePayload.token = sessionToken;
      const mergeRes = await postJson("/api/merge", mergePayload);
      if (runId !== activeRunId) return;

      if (mergeRes.analysis) {
        if (mergeRes.analysis.sample_meta && successSearchGroups > 0) {
          // 注意：pages 语义是「成功的搜索组数」，不是分页数（字段名沿用旧契约）
          mergeRes.analysis.sample_meta.pages = successSearchGroups;
        }
        const mappedAll = [...items]
          .sort((a, b) => (b.voteup || 0) - (a.voteup || 0))
          .map((s) => ({
            title: s.title || "知乎内容",
            author: s.author || "匿名用户",
            url: s.url || "#",
            voteup: s.voteup || 0
          }));
        mergeRes.analysis.sources_all = mappedAll;
        if (!Array.isArray(mergeRes.analysis.sources) || mergeRes.analysis.sources.length === 0) {
          mergeRes.analysis.sources = mappedAll.slice(0, 8);
        } else {
          const titleByUrl = new Map(items.filter((it) => it && it.url && it.title).map((it) => [it.url, it.title]));
          mergeRes.analysis.sources = mergeRes.analysis.sources.map((s) => {
            if (!s) return s;
            const realTitle = titleByUrl.get(s.url);
            if (realTitle && (!s.title || s.title === "知乎回答" || s.title.endsWith(" 的知乎回答"))) {
              return { ...s, title: realTitle };
            }
            return s;
          });
        }
      }
      const retryCurrent = function () {
        runAnalysis(query);
      };
      applyExtractCoverage(mergeRes.analysis, items, parsedItemIds, accClaims);
      await saveResultSnapshot(query, depth, { items, groups: searchData.groups, sources: mergeSources }, mergeRes.analysis, sessionToken);
      if (runId !== activeRunId) return;
      setWaitPhase("check", "正在核对依据");
      hideWaitChrome();
      renderAnalysis(mergeRes.analysis, { searchGroups: searchData.groups });
      finishLiveOnMerge(runId, { failedCount, mergeFailed: false, totalClaims: accClaims.length });
      if (failedCount > 0) {
        const cov = mergeRes.analysis && mergeRes.analysis.noise ? mergeRes.analysis.noise : {};
        const bits = [];
        if (cov.failed_unparsed > 0) bits.push(`${cov.failed_unparsed} 条因接口失败未解析`);
        if (cov.parsed_no_claim > 0) bits.push(`${cov.parsed_no_claim} 条解析后无有效主张`);
        const extra = bits.length ? ` · ${bits.join("，")}` : "";
        showBanner(
          `样本不完整（少 ${failedCount}/${totalSlices}）· 解析阶段有 ${failedCount} 片失败（${failedErrors[0]}）${extra}`,
          retryCurrent
        );
      } else {
        hideBanner();
      }
    } catch (err) {
      if (runId !== activeRunId) return;

      if (err && err.code === "ITEMS_MISMATCH") {
        setReportLoading(false);
        showBanner("结果已失效，请重新检索", function () {
          runAnalysis(query);
        });
        return;
      }
      if (err && err.code === "TOKEN_EXPIRED" && !tokenRetryUsed) {
        return runAnalysis(query, { tokenRetryUsed: true });
      }

      // merge 失败本地兜底：按 layer 分组直接渲染，跳过 steelman
      const fallbackAnalysis = buildLocalFallbackAnalysis(query, items, okParts, totalSlices, successSearchGroups, parsedItemIds);
      applyExtractCoverage(fallbackAnalysis, items, parsedItemIds, accClaims);
      renderAnalysis(fallbackAnalysis, { searchGroups: searchData.groups });
      finishLiveOnMerge(runId, { failedCount, mergeFailed: true, totalClaims: accClaims.length });
      const prefix = failedCount > 0 ? `样本不完整（少 ${failedCount}/${totalSlices}）· ` : "";
      showBanner(
        `${prefix}合并阶段失败（${err.message || "MERGE_FAILED"}），已降级为按归层直接分组渲染（跳过钢人化综述）`,
        function () {
          runAnalysis(query);
        }
      );
    }
  }

  document.addEventListener("click", function (e) {
    const chip = e.target && e.target.closest && e.target.closest(".chip");
    if (chip && chip.getAttribute("data-q")) {
      const next = chip.getAttribute("data-q");
      if (searchInput) searchInput.value = next;
      hideEmptyQueryBanner();
      openQuestion(next, { live: false });
      return;
    }
    // 任务 G：#decl / renderPurpose / renderArgumentChain 里的 <a href="#sec-*"> 原生锚点
    // 指向已移入隐藏 #legacyReport 的节点，原生跳转会落空。这里改走 dossier 锚点。
    const secLink = e.target && e.target.closest && e.target.closest('a[href^="#sec-"]');
    if (secLink) {
      const href = secLink.getAttribute("href") || "";
      const mapped = DOSSIER_ANCHOR_MAP[href] && document.querySelector(DOSSIER_ANCHOR_MAP[href]);
      if (mapped) {
        e.preventDefault();
        if (document.body.classList.contains("mode-map")) {
          switchToReportView(href);
        } else {
          mapped.scrollIntoView({ behavior: "smooth", block: "center" });
          mapped.classList.add("map-jump-flash");
          setTimeout(() => mapped.classList.remove("map-jump-flash"), 900);
        }
        return;
      }
    }
    if (onDossierNavClick(e)) return;
    const srcBtn = e.target && e.target.closest && e.target.closest(".src-expand");
    if (srcBtn) {
      sourcesExpanded = srcBtn.getAttribute("data-src-action") === "expand";
      renderSources(lastSourcesAll, lastSourcesAll.length);
    }
  });

  searchButton.addEventListener("click", function () {
    openQuestion(searchInput.value, { live: true });
  });

  searchInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      openQuestion(searchInput.value, { live: true });
    }
  });
  searchInput.addEventListener("input", function () {
    if (String(searchInput.value || "").trim()) hideEmptyQueryBanner();
  });

  // ========== 二期接线：分歧地图首屏模块（复用上方常量与工具，无全局泄漏） ==========
  const mapViewEl = document.getElementById("map-view");
  const mapSummaryEl = document.getElementById("map-summary");
  const mapLegendEl = document.getElementById("map-legend");
  const mapStageEl = document.getElementById("map-stage");
  const mapConsEl = document.getElementById("map-cons");
  const mapConsListEl = document.getElementById("map-cons-list");
  const mapConsViewportEl = document.getElementById("map-cons-viewport");
  const mapConsAllBtn = document.getElementById("map-cons-all");
  const mapConsAllLayer = document.getElementById("map-cons-all-layer");
  const mapConsAllListEl = document.getElementById("map-cons-all-list");
  const mapLegendConsAll = document.getElementById("map-legend-cons-all");
  let consAllItems = [];
  const mapCanvasEl = document.getElementById("map-canvas");
  const mapWiresEl = document.getElementById("map-wires");
  const mapRlPosEl = document.getElementById("map-rl-pos");
  const mapRlCruxEl = document.getElementById("map-rl-crux");
  const mapReadoutEl = document.getElementById("map-readout");
  const mapPlaceholderEl = document.getElementById("map-placeholder");
  const mapHintEl = document.getElementById("map-hint");
  const mapBarEl = document.getElementById("map-bar");
  const mapCtaEl = document.getElementById("map-cta");
  const mapCtaTextEl = document.getElementById("map-cta-text");
  const mapSeenNEl = document.getElementById("map-seen-n");
  const mapTotalNEl = document.getElementById("map-total-n");
  const mapTicksEl = document.getElementById("map-ticks");
  const mapDoneNoteEl = document.getElementById("map-done-note");
  const mapGuideBtn = document.getElementById("map-guide-btn");
  const mapExpandBtn = document.getElementById("map-expand-all");
  const mapScrimEl = document.getElementById("map-scrim");
  const mapPanelEl = document.getElementById("map-panel");
  const mpCloseBtn = document.getElementById("mp-close");
  const mpKindEl = document.getElementById("mp-kind");
  const mpTitleEl = document.getElementById("mp-title");
  const mpBodyEl = document.getElementById("mp-body");

  const PANEL_EXPAND_KEY = "dm_panel_expand_v1";
  function panelExpandWanted() {
    try { return localStorage.getItem(PANEL_EXPAND_KEY) === "1"; } catch (e) { return false; }
  }
  function applyPanelExpand(on, persist) {
    const next = Boolean(on);
    document.body.classList.toggle("is-panel-full", next);
    const app = document.getElementById("u-app");
    if (app) app.classList.toggle("is-panel-full", next);
    if (mapPanelEl) mapPanelEl.classList.toggle("is-full", next);
    const btn = document.getElementById("mp-expand");
    if (btn) {
      btn.setAttribute("aria-pressed", String(next));
      btn.textContent = next ? "退出全屏" : "全屏阅读";
    }
    if (persist) {
      try { localStorage.setItem(PANEL_EXPAND_KEY, next ? "1" : "0"); } catch (e) {}
    }
  }
  function initPanelExpand() {
    const btn = document.getElementById("mp-expand");
    if (btn) {
      btn.addEventListener("click", function () {
        applyPanelExpand(!document.body.classList.contains("is-panel-full"), true);
      });
    }
  }
  initPanelExpand();
  const mpLeftEl = document.getElementById("mp-left");
  const mpNextBtn = document.getElementById("mp-next");
  const btnBackMap = document.getElementById("btn-back-map");
  const btnCloseReport = document.getElementById("btn-close-report");

  const mapSeg = (typeof Intl !== "undefined" && Intl.Segmenter)
    ? new Intl.Segmenter("zh", { granularity: "word" })
    : null;
  function mapWordsHTML(str) {
    const s = String(str == null ? "" : str);
    if (!mapSeg) return esc(s);
    const parts = [...mapSeg.segment(s)].map((x) => x.segment);
    const out = [];
    for (const t of parts) {
      if (out.length && /^[？?！!。，,、；;：:」』）)]+$/.test(t)) out[out.length - 1] += t;
      else out.push(t);
    }
    if (out.length > 2 && out[out.length - 1].replace(/[？?！!。，,、]/g, "").length <= 1) {
      const last = out.pop();
      out[out.length - 1] += last;
    }
    return out.map((t) => `<span class="m-w">${esc(t)}</span>`).join("");
  }

  const MAP_POS_W = 212;
  const MAP_CRUX_W = 248;
  const MAP_PAD = 20;
  const MAP_ROW_GAP = 74;
  const MAP_TOP = 38;

  let mapState = {
    positions: [],
    cruxes: [],
    edges: [],
    byId: {},
    posOrder: [],
    visualOrder: [],
    wireTags: [],
    seen: new Set(),
    firstCheck: null,
    currentId: null,
    panelOpen: false,
    shiftMode: false,
    mobile: false,
    bootDone: false,
    lastS: null,
    positionsList: [],
    sortedCruxes: [],
    expandLevel: "overview",
    fromPreset: false,
    snapshot: null
  };
  let mapLayoutRaf = 0;
  let mapWireRaf = 0;

  function mapIsMobile() {
    return window.matchMedia("(max-width:860px)").matches;
  }
  function mapIsBottomSheet() {
    return window.matchMedia("(max-width:1180px)").matches;
  }
  function mapRectIn(el) {
    const m = mapCanvasEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { l: r.left - m.left, t: r.top - m.top, r: r.right - m.left, b: r.bottom - m.top, w: r.width, h: r.height };
  }
  function mapShort(p) {
    return formatStanceName(p);
  }
  function mapSetReadout(n) {
    if (!mapReadoutEl) return;
    if (!n) {
      mapReadoutEl.classList.remove("active");
      mapReadoutEl.innerHTML = `全图概览 · <b>${mapState.visualOrder.length}</b> 节点 / <b>${mapState.edges.length}</b> 条关系`;
      return;
    }
    mapReadoutEl.classList.add("active");
    if (n.kind === "pos") {
      const xs = n.links.map((e) => "分歧 " + mapState.byId[e.x].no).join("、") || "无直接分歧";
      mapReadoutEl.innerHTML = `焦点：<b>立场 ${esc(n.letter)}</b> · 关联 ${esc(xs)}`;
    } else {
      const ps = joinChineseList(n.links.map((e) => formatStanceName(mapState.byId[e.p]))) || "—";
      const rel = n.raw.relation_kind === "one_sided" ? "只有一方提出" : `关联${ps}`;
      mapReadoutEl.innerHTML = `焦点：<b>分歧 ${n.no}</b> · ${layerTipHtml(n.raw.layer)} · ${esc(rel)}`;
    }
  }
  function mapClearTrace() {
    if (!mapWiresEl) return;
    mapWiresEl.querySelectorAll(".m-wire-trace").forEach((el) => el.remove());
  }
  function mapClearLights() {
    if (!mapWiresEl) return;
    mapWiresEl.querySelectorAll(".lit").forEach((w) => w.classList.remove("lit"));
    mapState.wireTags.forEach((t) => t.classList.remove("show"));
    mapClearTrace();
  }
  function mapLight(id, on) {
    if (!mapWiresEl) return;
    mapWiresEl.querySelectorAll(".m-wire,.m-cap").forEach((w) => {
      if (w.dataset.p === id || w.dataset.x === id) w.classList.toggle("lit", on);
    });
    if (!mapState.mobile) {
      mapState.wireTags.forEach((t) => {
        if (t.dataset.p === id || t.dataset.x === id) t.classList.toggle("show", on);
      });
    }
  }
  function mapTraceFrom(id) {
    mapClearTrace();
    if (!mapWiresEl || window.matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    mapWiresEl.querySelectorAll(".m-wire").forEach((w) => {
      if (w.classList.contains("minor")) return;
      if (w.dataset.p !== id && w.dataset.x !== id) return;
      const len = w.getTotalLength();
      const tr = document.createElementNS("http://www.w3.org/2000/svg", "path");
      tr.setAttribute("class", "m-wire-trace");
      tr.setAttribute("d", w.getAttribute("d"));
      const rev = w.dataset.x === id;
      tr.style.strokeDasharray = `${len}`;
      tr.style.strokeDashoffset = `${rev ? -len : len}`;
      mapWiresEl.appendChild(tr);
      requestAnimationFrame(() => { tr.style.strokeDashoffset = "0"; });
    });
  }
  function mapRelated(id) {
    const n = mapState.byId[id];
    return n ? n.links.map((e) => (e.p === id ? e.x : e.p)) : [];
  }
  function hoverRelLabel(n) {
    if (!n) return "";
    if (n.kind === "crux") {
      const nHits = n.links.reduce((s, e) => s + ((e.hits && e.hits.length) ? e.hits.length : 1), 0);
      if (n.raw && n.raw.relation_kind === "one_sided") return "一方提出";
      return nHits ? (nHits + " 条相关主张") : ((n.links.length || 0) + " 方对撞");
    }
    const nHits = n.links.reduce((s, e) => s + ((e.hits && e.hits.length) ? e.hits.length : 0), 0);
    if (nHits) return nHits + " 条相关主张";
    if (n.links.length) return "卷入 " + n.links.length + " 处分歧";
    return "看这一派立场";
  }
  function mapClearHoverState() {
    if (mapStageEl) mapStageEl.classList.remove("hovering");
    if (mapCanvasEl) mapCanvasEl.classList.remove("is-hover");
    if (mapWiresEl) mapWiresEl.classList.remove("is-hover");
    mapState.visualOrder.forEach((m) => m.el && m.el.classList.remove("hot", "peer", "on"));
    const badge = document.getElementById("u-badge-check");
    if (badge) badge.classList.remove("is-related");
    const tag = document.getElementById("map-rel-tag");
    if (tag) tag.hidden = true;
  }
  function mapSetHoverState(id) {
    mapClearHoverState();
    if (mapStageEl) mapStageEl.classList.add("hovering");
    if (mapCanvasEl) mapCanvasEl.classList.add("is-hover");
    if (mapWiresEl) mapWiresEl.classList.add("is-hover");
    const n = mapState.byId[id];
    if (n && n.el) n.el.classList.add("hot", "on");
    // 悬浮时只有当前这张卡保持清晰；其余立场卡一律虚化（包括有连线的）。
    // 相连的分歧卡仍可点亮，与原来立场卡同一套逻辑。不要把冲突立场当 peer。
    mapRelated(id).forEach((pid) => {
      const rel = mapState.byId[pid];
      if (!rel || !rel.el) return;
      if (rel.kind === "pos") return;
      rel.el.classList.add("peer", "on");
    });
    const badge = document.getElementById("u-badge-check");
    if (badge && n && (n.checkable || mapRelated(id).some((pid) => mapState.byId[pid] && mapState.byId[pid].checkable))) {
      badge.classList.add("is-related");
    }
  }
  function mapHideHint() {
    if (mapHintEl) mapHintEl.classList.remove("show");
    const tag = document.getElementById("map-rel-tag");
    if (tag) tag.hidden = true;
  }
  function mapHintText(n) {
    if (n.kind === "pos") {
      if (n.isMine) {
        return `「${n.raw.label}」——只留在本地这张图上的立场，点开看主张与依据`;
      }
      const xs = n.links.map((e) => "分歧 " + mapState.byId[e.x].no).join("、");
      return xs
        ? `「${n.raw.label}」——${(n.raw.claims || []).length} 条论据，卷进了${xs}，点开看它站在哪`
        : `「${n.raw.label}」——${(n.raw.claims || []).length} 条论据，点开看主张与来源`;
    }
    const suffix = n.derivedByLayer ? "（按同层推导，材料未提供归属）" : "";
    if (n.raw.relation_kind === "one_sided") {
      const owner = n.links[0] ? mapShort(mapState.byId[n.links[0].p]) : "单方";
      return `该分歧只有一方提出（${owner}），不构成两方对撞：${n.raw.question}${suffix}`;
    }
    const ps = n.links.map((e) => mapState.byId[e.p].letter).join("、");
    const layerText = layerFaceLabel(n.raw.layer);
    return ps
      ? `这里 ${ps} 在${layerText ? "「" + layerText + "」" : ""}分岔：${n.raw.question}${suffix}`
      : `${layerText}分歧：${n.raw.question}${suffix}`;
  }
  function mapShowHint(n) {
    if (layerTipAnchor && layerTipPop && !layerTipPop.hidden) return;
    if (mapState.panelOpen || mapState.mobile || !n || !n.el || !mapCanvasEl) return;
    const tag = document.getElementById("map-rel-tag");
    if (!tag) return;
    tag.textContent = hoverRelLabel(n);
    tag.hidden = false;
    const r = mapRectIn(n.el);
    const hw = tag.offsetWidth || 96;
    const hh = tag.offsetHeight || 30;
    let x = r.l + 8;
    x = Math.max(8, Math.min(mapCanvasEl.clientWidth - hw - 8, x));
    let y = r.t - hh - 10;
    if (y < 8) y = r.b + 12;
    tag.style.left = x + "px";
    tag.style.top = y + "px";
  }

  function mapEqualize(list) {
    list.forEach((n) => { if (n.el) n.el.style.minHeight = ""; });
    const h = Math.max(0, ...list.map((n) => (n.el ? n.el.offsetHeight : 0)));
    list.forEach((n) => { if (n.el) n.el.style.minHeight = h + "px"; });
    return h;
  }

  const NOTES_STORAGE_KEY = "dm_node_notes_v1";

  const WAIT_STEPS = [
    { id: "search", label: "知乎检索" },
    { id: "extract", label: "分片抽取" },
    { id: "merge", label: "归并立场与分歧" },
    { id: "check", label: "核对依据" }
  ];
  let introSloganPlayed = false;
  let introTimers = [];
  let introClickBound = false;
  let onboardingTimer = 0;
  let onboardingStep = -1;
  let onboardingTarget = null;
  let onboardingBound = false;

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion:reduce)").matches;
  }
  function setStepClasses(root, stepId) {
    if (!root) return;
    const order = WAIT_STEPS.map((s) => s.id);
    const idx = order.indexOf(stepId);
    root.querySelectorAll("[data-step]").forEach((li) => {
      const i = order.indexOf(li.getAttribute("data-step"));
      li.classList.toggle("done", i >= 0 && i < idx);
      li.classList.toggle("now", i === idx);
      const em = li.querySelector("em");
      if (em) em.textContent = i < idx ? "已完成" : (i === idx ? "进行中" : "待开始");
    });
  }
  function waitLineFor(stepId) {
    if (stepId === "extract") return "正在拆解";
    if (stepId === "merge") return "正在归并";
    if (stepId === "check") return "正在核对";
    return "正在检索";
  }
  function setKickerText(text) {
    const kicker = document.getElementById("inquiry-kicker");
    if (!kicker) return;
    const label = kicker.querySelector(".kicker-text");
    if (label) label.textContent = text;
    else kicker.textContent = text;
  }
  function setWaitPhase(stepId, nowLineHtml) {
    setStepClasses(document.getElementById("inquiry-phase"), stepId);
    setStepClasses(document.getElementById("wait-steps-inline"), stepId);
    const line = document.getElementById("wait-now-line");
    const text = waitLineFor(stepId);
    if (line) line.textContent = text;
    setKickerText(text);
  }
  function showWaitChrome(query) {
    const app = document.getElementById("u-app");
    document.body.classList.add("is-waiting");
    if (app) app.classList.add("is-waiting");
    const phase = document.getElementById("inquiry-phase");
    if (phase) phase.hidden = true;
    const atmo = document.getElementById("wait-atmosphere");
    if (atmo) atmo.hidden = false;
    if (mapCanvasEl) mapCanvasEl.classList.add("wait-rich");
    const legend = document.getElementById("map-legend-v4");
    if (legend) legend.hidden = true;
    const dock = document.getElementById("map-dock");
    if (dock) dock.hidden = true;
    hideDiscussBubble();
    const intro = document.getElementById("u-intro");
    if (intro) intro.hidden = true;
    if (mapPlaceholderEl) mapPlaceholderEl.hidden = true;
    const q = document.getElementById("q");
    if (q && query) q.textContent = query;
    setWaitPhase("search", "正在检索");
    clearIntroTimers();
  }
  function hideWaitChrome() {
    const app = document.getElementById("u-app");
    document.body.classList.remove("is-waiting");
    if (app) app.classList.remove("is-waiting");
    const phase = document.getElementById("inquiry-phase");
    if (phase) phase.hidden = true;
    const atmo = document.getElementById("wait-atmosphere");
    if (atmo) atmo.hidden = true;
    if (mapCanvasEl) mapCanvasEl.classList.remove("wait-rich");
  }
  function showReadyChrome() {
    const legend = document.getElementById("map-legend-v4");
    if (legend) legend.hidden = false;
    const dock = document.getElementById("map-dock");
    if (dock) dock.hidden = true;
    showDiscussBubble();
  }
  function hideReadyChrome() {
    const legend = document.getElementById("map-legend-v4");
    if (legend) legend.hidden = true;
    const dock = document.getElementById("map-dock");
    if (dock) dock.hidden = true;
    hideDiscussBubble();
  }
  function clearIntroTimers() {
    introTimers.forEach(function (id) { clearTimeout(id); });
    introTimers = [];
  }
  function resetWireDrawStyles() {
    if (!mapWiresEl) return;
    mapWiresEl.querySelectorAll(".m-wire,.m-cap").forEach((w) => {
      w.style.strokeDasharray = "";
      w.style.strokeDashoffset = "";
      w.style.transition = "";
      w.style.opacity = "";
    });
  }
  function prepareWireDraw() {
    if (!mapWiresEl) return { solid: [], minor: [], caps: [] };
    const solid = [...mapWiresEl.querySelectorAll(".m-wire:not(.minor)")];
    const minor = [...mapWiresEl.querySelectorAll(".m-wire.minor")];
    const caps = [...mapWiresEl.querySelectorAll(".m-cap")];
    solid.forEach((w) => {
      try {
        const len = w.getTotalLength();
        w.style.strokeDasharray = String(len);
        w.style.strokeDashoffset = String(len);
      } catch (err) { /* ignore non-path */ }
    });
    minor.forEach((w) => { w.style.opacity = "0"; });
    caps.forEach((c) => { c.style.opacity = "0"; });
    return { solid, minor, caps };
  }
  function startWireDraw(parts, durationMs) {
    const dur = durationMs == null ? 360 : durationMs;
    (parts.solid || []).forEach((w, i) => {
      w.style.transition = "stroke-dashoffset " + dur + "ms ease " + (i * 20) + "ms";
      w.style.strokeDashoffset = "0";
    });
    (parts.minor || []).forEach((w) => {
      w.style.transition = "opacity " + Math.max(180, dur - 80) + "ms ease";
      w.style.opacity = "";
    });
    (parts.caps || []).forEach((c) => {
      c.style.transition = "opacity " + Math.max(160, dur - 100) + "ms ease";
      c.style.opacity = "";
    });
  }
  function finishMapReveal() {
    clearIntroTimers();
    const intro = document.getElementById("u-intro");
    if (intro) intro.hidden = true;
    if (mapCanvasEl) {
      mapCanvasEl.classList.remove("is-intro", "intro-hold", "intro-drop", "intro-draw", "intro-pulse");
    }
    resetWireDrawStyles();
    mapState.bootDone = true;
    if (mapState.visualOrder && mapState.visualOrder.length) showReadyChrome();
    maybeStartGuide();
  }
  function cueDepthOnce() {
    const bar = document.getElementById("depth-bar");
    if (!bar) return;
    bar.classList.add("depth-cue");
    introTimers.push(setTimeout(function () {
      bar.classList.remove("depth-cue");
    }, 4200));
  }
  function markLandingPlayedSafe() {
    try {
      if (window.UIBehavior && typeof UIBehavior.markLandingPlayed === "function") {
        UIBehavior.markLandingPlayed();
        return;
      }
    } catch (err) {}
    try {
      sessionStorage.setItem("divergence-map:landing-played", "1");
    } catch (err) {}
  }
  function hasLandingPlayedSafe() {
    try {
      if (window.UIBehavior && typeof UIBehavior.hasLandingPlayed === "function") {
        return UIBehavior.hasLandingPlayed();
      }
    } catch (err) {}
    try {
      return sessionStorage.getItem("divergence-map:landing-played") === "1";
    } catch (err) {
      return false;
    }
  }
  function finishLanding(done) {
    clearIntroTimers();
    document.body.classList.remove("is-landing", "landing-mark", "landing-word", "landing-motto", "landing-out", "landing-brand", "landing-logo-out", "landing-motto-center", "landing-motto-out");
    try { document.documentElement.classList.add("u-skip-landing"); } catch (err) {}
    const landingEl = document.getElementById("u-landing");
    if (landingEl) {
      landingEl.hidden = true;
      landingEl.setAttribute("aria-hidden", "true");
    }
    introSloganPlayed = true;
    markLandingPlayedSafe();
    cueDepthOnce();
    if (typeof done === "function") done();
  }
  function playLanding(done) {
    const landing = document.getElementById("u-landing");
    if (hasLandingPlayedSafe()) {
      finishLanding(done);
      return;
    }
    if (!document.body.classList.contains("is-landing") || !landing) {
      introSloganPlayed = true;
      if (typeof done === "function") done();
      return;
    }
    if (prefersReducedMotion()) {
      finishLanding(done);
      return;
    }
    const skip = function (ev) {
      if (ev) ev.preventDefault();
      finishLanding(done);
    };
    const skipBtn = document.getElementById("u-landing-skip");
    if (skipBtn && !skipBtn.dataset.bound) {
      skipBtn.dataset.bound = "1";
      skipBtn.addEventListener("click", skip);
    }
    if (!landing.dataset.bound) {
      landing.dataset.bound = "1";
      landing.addEventListener("click", function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest(".u-landing-skip")) return;
        skip(ev);
      });
    }
    const startClock = function () {
      if (!document.body.classList.contains("is-landing")) return;
      document.body.classList.add("landing-brand");
      introTimers.push(setTimeout(function () {
        document.body.classList.add("landing-motto");
      }, 520));
      introTimers.push(setTimeout(function () {
        document.body.classList.add("landing-logo-out");
      }, 2000));
      introTimers.push(setTimeout(function () {
        const motto = landing.querySelector(".u-landing-motto");
        if (motto) {
          const r = motto.getBoundingClientRect();
          const dy = (window.innerHeight / 2) - (r.top + r.height / 2);
          motto.style.setProperty("--motto-to-center", dy + "px");
        }
        document.body.classList.add("landing-motto-center");
      }, 2800));
      introTimers.push(setTimeout(function () {
        document.body.classList.add("landing-motto-out");
      }, 3660));
      introTimers.push(setTimeout(function () {
        finishLanding(done);
      }, 4300));
    };
    if (document.fonts && document.fonts.ready) {
      let started = false;
      const go = function () { if (started) return; started = true; startClock(); };
      document.fonts.ready.then(go);
      introTimers.push(setTimeout(go, 600));
    } else {
      startClock();
    }
  }
  function playMapReveal() {
    clearIntroTimers();
    hideWaitChrome();
    if (!mapCanvasEl || !mapState.visualOrder || !mapState.visualOrder.length) {
      finishMapReveal();
      return;
    }
    const intro = document.getElementById("u-intro");
    const withSlogan = !introSloganPlayed;
    introSloganPlayed = true;
    if (prefersReducedMotion()) {
      if (intro) intro.hidden = true;
      finishMapReveal();
      return;
    }
    hideReadyChrome();
    mapCanvasEl.classList.add("is-intro", "intro-hold");
    const skip = function (ev) {
      if (ev) ev.preventDefault();
      finishMapReveal();
    };
    if (intro && !introClickBound) {
      introClickBound = true;
      intro.addEventListener("click", function (ev) {
        if (!mapCanvasEl || !mapCanvasEl.classList.contains("is-intro")) return;
        skip(ev);
      });
      const skipBtn = document.getElementById("u-intro-skip");
      if (skipBtn) skipBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        skip(ev);
      });
    }
    const startClock = function () {
      if (!mapCanvasEl || !mapCanvasEl.classList.contains("is-intro")) return;
      const parts = prepareWireDraw();
      if (withSlogan) {
        if (intro) intro.hidden = false;
        mapCanvasEl.classList.add("intro-hold");
        introTimers.push(setTimeout(function () {
          mapCanvasEl.classList.remove("intro-hold");
          mapCanvasEl.classList.add("intro-drop");
        }, 400));
        introTimers.push(setTimeout(function () {
          mapCanvasEl.classList.add("intro-draw");
          startWireDraw(parts, 360);
        }, 800));
        introTimers.push(setTimeout(function () {
          mapCanvasEl.classList.add("intro-pulse");
        }, 1000));
        introTimers.push(setTimeout(function () {
          finishMapReveal();
        }, 1200));
      } else {
        if (intro) intro.hidden = true;
        requestAnimationFrame(function () {
          mapCanvasEl.classList.remove("intro-hold");
          mapCanvasEl.classList.add("intro-drop", "intro-draw");
          startWireDraw(parts, 280);
        });
        introTimers.push(setTimeout(function () {
          finishMapReveal();
        }, 400));
      }
    };
    if (withSlogan && document.fonts && document.fonts.ready) {
      let started = false;
      const go = function () { if (started) return; started = true; startClock(); };
      document.fonts.ready.then(go);
      introTimers.push(setTimeout(go, 400));
    } else {
      startClock();
    }
  }
  function openDiscussEntry(preferredId) {
    const id = preferredId || mapState.currentId || (mapState.firstCheck && mapState.firstCheck.id) || (mapState.visualOrder[0] && mapState.visualOrder[0].id);
    if (!id || !mapState.byId[id]) return;
    if (mapState.byId[id].kind === "crux") mapState.expandLevel = "expanded";
    mapOpenNode(id);
    const enter = document.getElementById("mp-enter");
    const field = enter && (enter.querySelector("textarea") || enter.querySelector("select"));
    if (field) {
      try { field.focus(); } catch (err) { /* ignore */ }
    }
  }

  function countAuthors(position) {
    const names = new Set();
    for (const c of (position && position.claims) || []) {
      const a = c && c.source && c.source.author;
      if (a && String(a).trim()) names.add(String(a).trim());
    }
    if (names.size) return names.size;
    return ((position && position.claims) || []).length;
  }

  function loadNodeNotes() {
    try {
      const raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" ? obj : {};
    } catch {
      return {};
    }
  }

  function noteStoreKey(topic, nodeId) {
    return String(topic || "").trim() + "::" + String(nodeId || "");
  }

  function readNodeNotes(topic, nodeId) {
    const all = loadNodeNotes();
    const list = all[noteStoreKey(topic, nodeId)];
    return Array.isArray(list) ? list : [];
  }

  function writeNodeNote(topic, nodeId, conclusion, reason) {
    const all = loadNodeNotes();
    const key = noteStoreKey(topic, nodeId);
    const list = Array.isArray(all[key]) ? all[key] : [];
    list.unshift({
      conclusion: String(conclusion || "").trim(),
      reason: String(reason || "").trim(),
      at: Date.now()
    });
    all[key] = list.slice(0, 8);
    try {
      window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(all));
    } catch {
      /* ignore quota */
    }
    return all[key];
  }

  function currentTopicQuery() {
    return (mapState.lastS && mapState.lastS.topic && mapState.lastS.topic.query) ||
      (searchInput && searchInput.value) ||
      "";
  }

  function renderNoteDock(container, nodeId, forceOpen) {
    const mount = document.getElementById("mp-enter") || container;
    if (!mount) return;
    if (mount.dataset.nodeId !== String(nodeId || "")) {
      mount.classList.remove("is-open");
      mount.dataset.nodeId = String(nodeId || "");
    }
    if (forceOpen) mount.classList.add("is-open");
    const topic = currentTopicQuery();
    const notes = readNodeNotes(topic, nodeId);
    const listHtml = notes.length
      ? notes.map((n) => `<div class="note-item"><b>${esc(n.conclusion)}</b>${esc(n.reason)}</div>`).join("")
      : "";
    const node = mapState.byId[nodeId];
    const faceHtml = node && node.kind === "crux" ? layerTipHtml(node.raw && node.raw.layer) : "";
    const posOptions = (mapState.positions || []).map((p) => {
      const selected = node && node.kind === "pos" && p.id === node.id ? " selected" : "";
      return `<option value="${esc(p.id)}"${selected}>立场 ${esc(p.letter)} ${esc((p.raw && p.raw.label) || "")}</option>`;
    }).join("");
    const showRelate = Boolean(node && (node.kind === "crux" || (mapState.positions || []).length > 1));
    mount.hidden = false;
    if (!mount.classList.contains("is-open")) {
      const n = notes.length;
      mount.innerHTML = `<button type="button" class="note-toggle" id="note-toggle">补充我的看法${n ? " · 已有 " + n + " 条" : ""}</button>`;
      const tog = mount.querySelector(".note-toggle");
      if (tog) tog.onclick = function () { renderNoteDock(container, nodeId, true); };
      return;
    }
    mount.innerHTML = `<h4>补充我的看法${faceHtml ? ` · ${faceHtml}` : ""} <button type="button" class="note-fold" id="note-fold">收起</button></h4>
      <p>写下你对这一处的看法，会留在这台电脑上。</p>
      <form class="note-form">
        ${showRelate ? `<select name="stance" aria-label="关联立场"><option value="">关联立场（可选）</option>${posOptions}</select>` : ""}
        <textarea id="note-conclusion" name="conclusion" maxlength="200" placeholder="写下你的看法"></textarea>
        <button type="submit" class="go">记下这条看法</button>
      </form>
      <div class="note-list">${listHtml}</div>`;
    const fold = mount.querySelector("#note-fold");
    if (fold) fold.onclick = function () { mount.classList.remove("is-open"); renderNoteDock(container, nodeId); };
    const form = mount.querySelector("form");
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      const conclusion = (form.elements.conclusion && form.elements.conclusion.value) || "";
      if (!String(conclusion).trim()) {
        form.elements.conclusion.focus();
        let hint = form.querySelector(".note-empty-hint");
        if (!hint) {
          hint = document.createElement("p");
          hint.className = "note-empty-hint";
          hint.setAttribute("role", "status");
          const go = form.querySelector(".go");
          form.insertBefore(hint, go || null);
        }
        hint.textContent = "请先写下你的看法";
        return;
      }
      let reason = "";
      const stanceId = form.elements.stance && form.elements.stance.value;
      if (stanceId && mapState.byId[stanceId]) {
        const p = mapState.byId[stanceId];
        reason = "关联立场 " + p.letter;
      }
      writeNodeNote(topic, nodeId, conclusion, reason);
      renderNoteDock(container, nodeId, true);
    });
  }

  function hideEmptyQueryBanner() {
    if (!bannerEl || bannerEl.hidden) return;
    const t = (bannerEl.textContent || "");
    if (t.indexOf("请输入需要分析的问题后再试") >= 0) hideBanner();
  }
  function clearArchiveHash() {
    try {
      if (location.hash) {
        history.replaceState(null, "", location.pathname + location.search);
      }
    } catch (err) {}
  }
  function beginTopicSwitch(query) {
    hideEmptyQueryBanner();
    clearArchiveHash();
    // 换题（或回到总览重新分析）时，左栏共识恢复默认展开
    resetConsToggleState();
    if (typeof mapClosePanel === "function") mapClosePanel(false);
    if (typeof showMapSkeleton === "function") showMapSkeleton(query);
    if (qEl && query) qEl.textContent = query;
    topicLibGen += 1;
    renderTopicLibraryFacts([]);
  }
  async function openQuestion(rawQuery, options) {
    const live = Boolean(options && options.live);
    let query = String(rawQuery || "").trim();
    if (live) {
      const inspected = (uiApi() && typeof uiApi().inspectUserQuery === "function")
        ? uiApi().inspectUserQuery(rawQuery)
        : { ok: Boolean(query), message: query ? "" : "请输入需要分析的问题后再试", query: query };
      if (!inspected.ok) {
        showBanner(inspected.message || "请输入需要分析的问题后再试");
        if (searchInput) searchInput.focus();
        return;
      }
      query = inspected.query;
    }
    // 首次进入由 playLanding 显式打开预置 996。不要把查询写回输入框，
    // 也不要在空输入时回退成 996，以免刷新或空搜又填回默认正文。
    if (query) beginTopicSwitch(query);
    if (!live) {
      const preset = await lookupPresetQuestion(query);
      if (preset) {
        hideEmptyQueryBanner();
        renderAnalysis(preset, { fromPreset: true });
        return;
      }
    }
    return runAnalysis(query, { bypassSnapshot: true });
  }

  // 左栏共识的收起状态：本题内记住用户的选择，换题时恢复默认展开
  let consUserCollapsed = false;
  function resetConsToggleState() {
    consUserCollapsed = false;
  }

  function updateInquiry(S, ctx) {
    const kicker = document.getElementById("inquiry-kicker");
    const scene = document.getElementById("inquiry-scene");
    const meta = document.getElementById("inquiry-meta");
    const stats = document.getElementById("inquiry-stats");
    const cons = document.getElementById("inquiry-cons");
    const consList = document.getElementById("inquiry-cons-list");
    const path = document.getElementById("inquiry-path");
    const foot = document.getElementById("inquiry-foot");
    const nPos = (ctx.positionsList || []).length;
    const nCrux = (ctx.sortedCruxes || []).length;
    const nCheck = (ctx.sortedCruxes || []).filter((c) => {
      const v = c && c.verdict ? c.verdict : {};
      return Object.prototype.hasOwnProperty.call(VERDICT_TEXT, v.label || "")
        || Boolean(c && c.verdict_ref && String(c.verdict_ref).trim())
        || Boolean(v && typeof v.basis_text === "string" && v.basis_text.trim());
    }).length;
    const n = (S && S.sample_meta && S.sample_meta.n) || 0;
    const status = S && S.topic_status;
    const expanded = mapState.expandLevel === "expanded" || mapState.panelOpen;
    if (kicker) {
      const curNode = mapState.currentId && mapState.byId ? mapState.byId[mapState.currentId] : null;
      const curPartial = Boolean(
        curNode &&
          curNode.kind === "crux" &&
          curNode.raw &&
          curNode.raw.verdict &&
          (curNode.raw.verdict.label === "部分核实" || curNode.raw.verdict.coverage === "partial")
      );
      if (mapState.panelOpen) {
        const curCheckable = Boolean(curNode && curNode.kind === "crux" && curNode.checkable);
        setKickerText(curPartial ? "正在了解 · 部分核实" : (curCheckable ? "正在了解 · 可核对" : "正在了解"));
      }
      else if (expanded) setKickerText("结构地图 · 已展开分歧层");
      else if (ctx.snapshot) setKickerText("结构地图 · 快照");
      else if (ctx.fromPreset || mapState.fromPreset) setKickerText("结构地图 · 预置结果");
      else setKickerText("结构地图 · 实时分析");
    }
    if (scene) {
      if (status === "factual") scene.textContent = "这份材料在回答同一个事实问题。先看清共同结论，再决定要不要继续核对细节。";
      else if (status === "incoherent") scene.textContent = "这份材料主题分散，回答的不是同一个问题。地图可能形不成对立，先看选取说明。";
      else if (status === "thin") scene.textContent = "有效观点还很少，还构不成一场讨论。可以换个问法，或重新实时检索。";
      else if (mapState.panelOpen) scene.textContent = "不替你站队，先看清这一处。";
      else scene.textContent = "不替你站队，只把真人论据与出处摊开。";
    }
    if (meta) {
      meta.hidden = false;
      const nLabel = n ? `${n} 条材料` : "材料数未记录";
      meta.innerHTML = `<span id="inquiry-n">${esc(nLabel)}</span><button type="button" class="btn-sm" id="btn-live-refresh">重新实时检索</button>`;
      const nBtn = document.getElementById("inquiry-n");
      if (nBtn && qmetaEl) {
        nBtn.style.cursor = "pointer";
        nBtn.title = "查看选取说明";
        nBtn.onclick = function () {
          qmetaEl.hidden = !qmetaEl.hidden;
        };
        if (!qmetaEl.dataset.outsideBound) {
          qmetaEl.dataset.outsideBound = "1";
          document.addEventListener("pointerdown", function (ev) {
            if (!qmetaEl || qmetaEl.hidden) return;
            const t = ev.target;
            if (t && t.closest && (t.closest("#qmeta") || t.closest("#inquiry-n"))) return;
            qmetaEl.hidden = true;
          }, true);
        }
      }
      const refreshBtn = document.getElementById("btn-live-refresh");
      if (refreshBtn) {
        refreshBtn.onclick = function () {
          openQuestion(currentTopicQuery(), { live: true });
        };
      }
    }
    const consensusList = ctx.consensusList || [];
    const nCons = consensusList.length;
    if (stats) {
      stats.hidden = false;
      stats.innerHTML =
        `<div class="stat cons"><span class="n">${nCons}</span><span class="u">条共识</span></div>` +
        `<div class="stat"><span class="n">${nPos}</span><span class="u">派立场</span></div>` +
        `<div class="stat"><span class="n">${nCrux}</span><span class="u">处分歧</span></div>` +
        (nCheck > 0
          ? `<div class="stat ok"><span class="n">${nCheck}</span><span class="u">处可直接核对</span></div>`
          : `<div class="stat"><span class="n">—</span><span class="u">暂无已核依据</span></div>`);
    }
    if (S && Array.isArray(S.topic_library_facts)) renderTopicLibraryFacts(S.topic_library_facts);
    else if (S) ensureTopicLibraryFacts(S);
    if (cons) {
      cons.hidden = false;
      if (nCons) {
        const consOpen = !consUserCollapsed;
        cons.innerHTML = `<span class="tag">共识</span><span>各方都同意 ${nCons} 点</span><button type="button" class="more" id="cons-toggle">${consOpen ? "收起 ▴" : "展开 ▾"}</button>`;
        if (consList) {
          consList.hidden = false;
          consList.innerHTML = consensusList.map((c) => `<li>${esc(c)}</li>`).join("");
          // 尊重用户上一次在本题里的收起/展开选择，不再每次重建都强制展开
          consList.classList.toggle("open", consOpen);
        }
        const tog = document.getElementById("cons-toggle");
        if (tog) {
          tog.onclick = function () {
            const open = consList && consList.classList.toggle("open");
            consUserCollapsed = !open;
            tog.textContent = open ? "收起 ▴" : "展开 ▾";
          };
        }
      } else {
        cons.innerHTML = `<span class="tag">共识</span><span>这次还没有提炼出明确共识</span>`;
        if (consList) {
          consList.hidden = true;
          consList.innerHTML = "";
          consList.classList.remove("open");
        }
      }
    }
    if (path) path.textContent = "";
    if (mapGuideBtn) {
      mapGuideBtn.textContent = nCheck ? "从可核对处开始了解 →" : "从第一个节点进入 →";
    }
    document.body.classList.toggle("has-result", Boolean(S && (nPos || nCrux || nCons)));
    const chips = document.getElementById("example-chips");
    if (chips) chips.hidden = false;
    if (mapExpandBtn) {
      mapExpandBtn.textContent = mapState.expandLevel === "expanded"
        ? "收起分歧，回到总览"
        : (nCrux ? `在地图上展开 ${nCrux} 处分歧` : "查看完整分析档案");
    }
    const arch = document.getElementById("inquiry-archive");
    if (arch && !arch.dataset.bound) {
      arch.dataset.bound = "1";
      arch.onclick = function () { switchToReportView(); };
    }
    const cta = document.getElementById("inquiry-cta");
    if (cta) cta.hidden = false;
    if (foot) foot.innerHTML = "";
  }

  function mapCardWidth(kind) {
    const uAppCard = document.getElementById("u-app");
    const panel = document.body.classList.contains("is-panel") || document.body.classList.contains("is-view-sheet") || (uAppCard && (uAppCard.classList.contains("is-panel") || uAppCard.classList.contains("is-view-sheet")));
    const narrow = window.innerWidth <= 1024;
    if (panel) return 180;
    if (narrow) return 176;
    return kind === "pos" ? 210 : 220;
  }

  function mapPositionAnchors(n, W, H, cardW, cardH, narrow, compact) {
    const slots = [];
    if (n <= 0) return slots;
    if (narrow) {
      // 两列：A 左上起向右再向下，给中间留出横向带给分歧卡
      const leftX = 12;
      const rightX = Math.max(leftX + cardW + 16, W - cardW - 12);
      const topY = 16;
      const botY = Math.max(topY + cardH + 150, H - cardH - 20);
      const midY = Math.round((topY + botY) / 2);
      const col = (i) => (i % 2 === 0 ? leftX : rightX);
      const row = (i, rows) => {
        if (rows <= 1) return midY;
        const r = Math.floor(i / 2);
        const rowCount = Math.ceil(n / 2);
        return Math.round(topY + r * ((botY - topY) / Math.max(1, rowCount - 1)));
      };
      for (let i = 0; i < n; i++) slots.push({ left: col(i), top: row(i) });
      return slots;
    }
    if (n === 1) slots.push([0.38, 0.30]);
    else if (n === 2) slots.push([0.10, 0.22], [0.58, 0.42]);
    else if (n === 3) slots.push([0.06, 0.10], [0.06, 0.58], [0.60, 0.30]);
    else if (n === 4) {
      // A 左上、B 左下、C 右上、D 右下，中间走廊给分歧
      slots.push([0.05, 0.07], [0.05, 0.62], [0.62, 0.16], [0.62, 0.68]);
    } else {
      const topN = Math.ceil(n / 2);
      const botN = n - topN;
      const spread = (count, fy, yJitter) => {
        if (count === 1) return [[0.36, fy]];
        return Array.from({ length: count }, (_, i) => {
          const t = i / (count - 1);
          return [0.04 + t * 0.66, fy + (i % 2 === 1 ? yJitter : 0)];
        });
      };
      slots.push(...spread(topN, 0.08, 0.03));
      slots.push(...spread(botN, compact ? 0.40 : 0.62, 0.04));
    }
    return slots.map((s) => {
      if (s.left != null) return s;
      const [fx, fy] = s;
      return { left: Math.round(fx * Math.max(1, W - cardW)), top: Math.round(fy * Math.max(1, H - cardH)) };
    });
  }

  function mapClampBox(left, top, w, h, W, H, pad) {
    return {
      left: Math.max(pad, Math.min(W - w - pad, left)),
      top: Math.max(pad, Math.min(H - h - pad, top)),
      w: w,
      h: h
    };
  }

  function mapRectsOverlap(a, b, gap) {
    const g = gap == null ? 12 : gap;
    const aw = a.w || a.width || 0;
    const ah = a.h || a.height || 0;
    const bw = b.w || b.width || 0;
    const bh = b.h || b.height || 0;
    return a.left < b.left + bw + g &&
      a.left + aw + g > b.left &&
      a.top < b.top + bh + g &&
      a.top + ah + g > b.top;
  }

  function mapFindSpot(prefLeft, prefTop, w, h, W, H, pad, obstacles, gap) {
    const clamp = (x, y) => mapClampBox(x, y, w, h, W, H, pad);
    const ok = (box) => !obstacles.some((o) => mapRectsOverlap(box, o, gap));
    const seed = clamp(prefLeft, prefTop);
    if (ok(seed)) return seed;
    const deltas = [];
    for (let k = 1; k <= 18; k++) {
      const dy = k * 28;
      const dx = k * 22;
      deltas.push([0, dy], [0, -dy], [dx, 0], [-dx, 0], [dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy]);
    }
    for (const [dx, dy] of deltas) {
      const box = clamp(prefLeft + dx, prefTop + dy);
      if (ok(box)) return box;
    }
    for (let y = pad; y <= H - h - pad; y += 18) {
      for (let x = pad; x <= W - w - pad; x += 22) {
        const box = { left: x, top: y, w, h };
        if (ok(box)) return box;
      }
    }
    return seed;
  }

  function ensureMapBadges() {
    if (!mapCanvasEl) return {};
    let check = document.getElementById("u-badge-check");
    if (!check) {
      check = document.createElement("button");
      check.type = "button";
      check.id = "u-badge-check";
      check.className = "u-badge";
      mapCanvasEl.appendChild(check);
    }
    let more = document.getElementById("u-badge-more");
    if (!more) {
      more = document.createElement("button");
      more.type = "button";
      more.id = "u-badge-more";
      more.className = "u-badge ghost";
      mapCanvasEl.appendChild(more);
    }
    return { check, more };
  }

  function onboardingStores() {
    let local = null;
    let sess = null;
    try { local = window.localStorage; } catch (err) {}
    try { sess = window.sessionStorage; } catch (err) {}
    return { local: local, sess: sess };
  }
  function hasOnboardingDoneSafe() {
    const s = onboardingStores();
    try {
      if (window.UIBehavior && typeof UIBehavior.hasOnboardingDone === "function") {
        return UIBehavior.hasOnboardingDone(s.local, s.sess);
      }
    } catch (err) {}
    try { if (s.local && s.local.getItem("divergence-map:onboarding-done") === "1") return true; } catch (err) {}
    try { if (s.sess && s.sess.getItem("divergence-map:onboarding-done") === "1") return true; } catch (err) {}
    return false;
  }
  function markOnboardingDoneSafe() {
    const s = onboardingStores();
    try {
      if (window.UIBehavior && typeof UIBehavior.markOnboardingDone === "function") {
        UIBehavior.markOnboardingDone(s.local, s.sess);
        return;
      }
    } catch (err) {}
    try { if (s.local) s.local.setItem("divergence-map:onboarding-done", "1"); } catch (err) {}
    try { if (s.sess) s.sess.setItem("divergence-map:onboarding-done", "1"); } catch (err) {}
  }
  function onboardingFlags() {
    return {
      done: hasOnboardingDoneSafe(),
      alreadyOpen: Boolean(document.getElementById("u-onboarding")),
      landing: document.body.classList.contains("is-landing"),
      waiting: document.body.classList.contains("is-waiting"),
      mainReady: Boolean(mapState.bootDone) && !document.body.classList.contains("is-landing")
    };
  }
  function canStartOnboarding() {
    try {
      if (window.UIBehavior && typeof UIBehavior.shouldStartOnboarding === "function") {
        return UIBehavior.shouldStartOnboarding(onboardingFlags());
      }
    } catch (err) {}
    const f = onboardingFlags();
    return !f.done && !f.alreadyOpen && !f.landing && !f.waiting && f.mainReady;
  }
  function clearOnboardingTimer() {
    if (onboardingTimer) {
      clearTimeout(onboardingTimer);
      onboardingTimer = 0;
    }
  }
  function teardownOnboardingDom() {
    clearOnboardingTimer();
    const el = document.getElementById("u-onboarding");
    if (el && el.parentNode) el.parentNode.removeChild(el);
    document.body.classList.remove("is-onboarding");
    const app = document.getElementById("u-app");
    if (app) app.classList.remove("is-onboarding");
    onboardingStep = -1;
    onboardingTarget = null;
    if (onboardingBound) {
      document.removeEventListener("click", onOnboardingTargetClick, true);
      document.removeEventListener("keydown", onOnboardingKey, true);
      window.removeEventListener("resize", onOnboardingRelayout);
      window.removeEventListener("scroll", onOnboardingRelayout, true);
      onboardingBound = false;
    }
    if (typeof syncDiscussBubble === "function") syncDiscussBubble();
  }
  function finishOnboarding() {
    markOnboardingDoneSafe();
    teardownOnboardingDom();
  }
  function onOnboardingKey(ev) {
    if (!document.getElementById("u-onboarding")) return;
    if (ev.key === "Escape" || ev.key === "Esc") {
      ev.preventDefault();
      ev.stopPropagation();
      finishOnboarding();
    }
  }
  function onOnboardingTargetClick(ev) {
    if (!document.getElementById("u-onboarding")) return;
    const t = ev.target;
    if (t && t.closest && t.closest("#u-onboarding")) return;
    if (onboardingTarget && t && (onboardingTarget === t || (onboardingTarget.contains && onboardingTarget.contains(t)))) {
      finishOnboarding();
    }
  }
  function onOnboardingRelayout() {
    if (!document.getElementById("u-onboarding") || onboardingStep < 0) return;
    layoutOnboardingStep(onboardingStep, true);
  }
  function onboardingSteps() {
    try {
      if (window.UIBehavior && UIBehavior.ONBOARDING_STEPS) return UIBehavior.ONBOARDING_STEPS;
    } catch (err) {}
    return [];
  }
  function resolveStepTarget(step) {
    try {
      if (window.UIBehavior && typeof UIBehavior.resolveOnboardingTarget === "function") {
        const hit = UIBehavior.resolveOnboardingTarget(step, document);
        return hit && hit.el ? hit.el : null;
      }
    } catch (err) {}
    const sels = [].concat((step && step.targets) || [], (step && step.fallbacks) || []);
    for (let i = 0; i < sels.length; i++) {
      const el = document.querySelector(sels[i]);
      if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 2 && r.height >= 2) return el;
    }
    return null;
  }
  function placeOnboardingCardSafe(targetRect, viewport, cardSize) {
    try {
      if (window.UIBehavior && typeof UIBehavior.placeOnboardingCard === "function") {
        return UIBehavior.placeOnboardingCard(targetRect, viewport, cardSize);
      }
    } catch (err) {}
    return { left: 16, top: 16, side: "fallback" };
  }
  function layoutOnboardingStep(index, quiet) {
    const root = document.getElementById("u-onboarding");
    const steps = onboardingSteps();
    const step = steps[index];
    if (!root || !step) return false;
    const target = resolveStepTarget(step);
    if (!target) return false;
    onboardingTarget = target;
    if (!quiet) {
      try {
        target.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: prefersReducedMotion() ? "auto" : "smooth"
        });
      } catch (err) {
        try { target.scrollIntoView(); } catch (e2) {}
      }
    }
    const r = target.getBoundingClientRect();
    const pad = 8;
    const hole = {
      left: Math.max(0, r.left - pad),
      top: Math.max(0, r.top - pad),
      right: Math.min(window.innerWidth, r.right + pad),
      bottom: Math.min(window.innerHeight, r.bottom + pad)
    };
    hole.width = Math.max(0, hole.right - hole.left);
    hole.height = Math.max(0, hole.bottom - hole.top);
    const dims = {
      t: root.querySelector(".u-onb-dim-t"),
      b: root.querySelector(".u-onb-dim-b"),
      l: root.querySelector(".u-onb-dim-l"),
      r: root.querySelector(".u-onb-dim-r")
    };
    const setBox = function (el, l, t, w, h) {
      if (!el) return;
      el.style.left = l + "px";
      el.style.top = t + "px";
      el.style.width = Math.max(0, w) + "px";
      el.style.height = Math.max(0, h) + "px";
    };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setBox(dims.t, 0, 0, vw, hole.top);
    setBox(dims.b, 0, hole.bottom, vw, vh - hole.bottom);
    setBox(dims.l, 0, hole.top, hole.left, hole.height);
    setBox(dims.r, hole.right, hole.top, vw - hole.right, hole.height);
    const spot = root.querySelector(".u-onb-spot");
    if (spot) {
      spot.style.left = hole.left + "px";
      spot.style.top = hole.top + "px";
      spot.style.width = hole.width + "px";
      spot.style.height = hole.height + "px";
      const radius = step.id === "check" || step.id === "start"
        ? 999
        : Math.max(8, Math.min(14, Math.round(Math.min(hole.width, hole.height) / 8)));
      spot.style.borderRadius = radius + "px";
    }
    const card = root.querySelector(".u-onb-card");
    if (card) {
      const cw = card.offsetWidth || 300;
      const ch = card.offsetHeight || 140;
      const pos = placeOnboardingCardSafe(
        { left: hole.left, top: hole.top, right: hole.right, bottom: hole.bottom, width: hole.width, height: hole.height },
        { width: vw, height: vh, w: vw, h: vh },
        { width: cw, height: ch, w: cw, h: ch }
      );
      card.style.left = (pos && pos.left != null ? pos.left : 16) + "px";
      card.style.top = (pos && pos.top != null ? pos.top : 16) + "px";
    }
    return true;
  }
  function renderOnboardingStep(index) {
    const steps = onboardingSteps();
    let i = index;
    while (i < steps.length && !resolveStepTarget(steps[i])) i += 1;
    if (i >= steps.length) {
      if (index === 0) teardownOnboardingDom();
      else finishOnboarding();
      return;
    }
    onboardingStep = i;
    const step = steps[i];
    const root = document.getElementById("u-onboarding");
    if (!root) return;
    const textEl = root.querySelector("#u-onb-text");
    const next = root.querySelector(".u-onb-next");
    const idx = root.querySelector(".u-onb-index");
    if (textEl) textEl.textContent = step.text;
    if (next) next.textContent = step.nextLabel || (i === steps.length - 1 ? "完成" : "下一步");
    if (idx) idx.textContent = (i + 1) + " / " + steps.length;
    const spot = root.querySelector(".u-onb-spot");
    if (spot) spot.classList.toggle("is-pulse", !prefersReducedMotion());
    layoutOnboardingStep(i, false);
    clearOnboardingTimer();
    onboardingTimer = setTimeout(function () { layoutOnboardingStep(i, true); }, 240);
    if (next && typeof next.focus === "function") {
      try { next.focus({ preventScroll: true }); } catch (err) {
        try { next.focus(); } catch (e2) {}
      }
    }
  }
  function ensureOnboardingRoot() {
    let el = document.getElementById("u-onboarding");
    if (el) return el;
    el = document.createElement("div");
    el.id = "u-onboarding";
    el.className = "u-onboarding";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "功能引导");
    el.innerHTML = '<div class="u-onb-dim u-onb-dim-t"></div><div class="u-onb-dim u-onb-dim-b"></div><div class="u-onb-dim u-onb-dim-l"></div><div class="u-onb-dim u-onb-dim-r"></div><div class="u-onb-spot" aria-hidden="true"></div><div class="u-onb-card"><p id="u-onb-text"></p><div class="u-onb-row"><button type="button" class="u-onb-skip">跳过</button><span class="u-onb-index"></span><button type="button" class="u-onb-next">下一步</button></div></div>';
    document.body.appendChild(el);
    el.querySelector(".u-onb-skip").addEventListener("click", function (ev) {
      ev.preventDefault();
      finishOnboarding();
    });
    el.querySelector(".u-onb-next").addEventListener("click", function (ev) {
      ev.preventDefault();
      const steps = onboardingSteps();
      if (onboardingStep >= steps.length - 1) finishOnboarding();
      else renderOnboardingStep(onboardingStep + 1);
    });
    if (!onboardingBound) {
      onboardingBound = true;
      document.addEventListener("click", onOnboardingTargetClick, true);
      document.addEventListener("keydown", onOnboardingKey, true);
      window.addEventListener("resize", onOnboardingRelayout);
      window.addEventListener("scroll", onOnboardingRelayout, true);
    }
    return el;
  }
  function maybeStartGuide() {
    if (hasOnboardingDoneSafe()) return;
    if (document.body.classList.contains("is-landing") || document.body.classList.contains("is-waiting")) return;
    if (!mapState.bootDone) return;
    if (document.getElementById("u-onboarding")) return;
    clearOnboardingTimer();
    let tries = 0;
    const start = function () {
      if (hasOnboardingDoneSafe()) return;
      if (document.body.classList.contains("is-landing") || document.body.classList.contains("is-waiting")) return;
      if (!mapState.bootDone) return;
      if (document.getElementById("u-onboarding")) return;
      const steps = onboardingSteps();
      const any = steps.some(function (s) { return resolveStepTarget(s); });
      if (!any) {
        if (tries < 15) {
          tries += 1;
          onboardingTimer = setTimeout(start, 80);
        }
        return;
      }
      document.body.classList.add("is-onboarding");
      const app = document.getElementById("u-app");
      if (app) app.classList.add("is-onboarding");
      ensureOnboardingRoot();
      renderOnboardingStep(0);
      if (typeof syncDiscussBubble === "function") syncDiscussBubble();
    };
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        onboardingTimer = setTimeout(start, 60);
      });
    });
  }

  function mapCurve(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const k = Math.max(24, Math.abs(dy) * 0.35 + Math.abs(dx) * 0.12);
    return {
      d: `M${x1},${y1} C${x1},${y1 + k} ${x2},${y2 - k} ${x2},${y2}`,
      mx: (x1 + x2) / 2,
      my: (y1 + y2) / 2
    };
  }

  function mapDrawWires() {
    if (!mapWiresEl || !mapCanvasEl) return;
    const W = mapCanvasEl.clientWidth;
    const H = mapCanvasEl.clientHeight;
    mapWiresEl.setAttribute("viewBox", `0 0 ${W} ${H}`);
    let out = "";
    const overview = mapState.expandLevel !== "expanded" && !mapState.panelOpen;
    const drawnPairs = new Set();
    mapState.edges.forEach((e) => {
      const pn = mapState.byId[e.p];
      const xn = mapState.byId[e.x];
      if (!pn || !xn || !pn.el) return;
      const checkable = Boolean(xn.checkable);
      const cls = "m-wire" + (checkable ? " checkable" : " minor") + (e.major ? " major" : "");
      const cap = "m-cap" + (checkable ? " checkable" : "");
      if (overview) {
        const peers = xn.links.map((l) => mapState.byId[l.p]).filter(Boolean);
        const drawPair = (a, b) => {
          if (!a || !b || !a.el || !b.el) return;
          const key = [a.id, b.id].sort().join("|") + (checkable ? "|c" : "|d");
          if (drawnPairs.has(key)) return;
          drawnPairs.add(key);
          const ra = mapRectIn(a.el);
          const rb = mapRectIn(b.el);
          const c = mapCurve(ra.l + ra.w / 2, ra.t + ra.h / 2, rb.l + rb.w / 2, rb.t + rb.h / 2);
          out += `<path class="${cls}" data-p="${a.id}" data-x="${b.id}" d="${c.d}"/>`;
        };
        if (peers.length >= 2) {
          drawPair(peers[0], peers[1]);
          const mines = peers.filter((p) => p.isMine);
          const others = peers.filter((p) => !p.isMine);
          mines.forEach((m) => { others.forEach((o) => drawPair(m, o)); });
        } else if (peers.length === 1 && peers[0].el) {
          // one-sided: skip a dangling wire on the overview, keep the canvas clean
        }
        return;
      }
      if (!xn.el) return;
      const a = mapRectIn(pn.el);
      const b = mapRectIn(xn.el);
      const x1 = a.l + a.w / 2;
      const y1 = a.t + a.h / 2;
      const x2 = b.l + b.w / 2;
      const y2 = b.t + b.h / 2;
      const c = mapCurve(x1, y1, x2, y2);
      out += `<path class="${cls}" data-p="${e.p}" data-x="${e.x}" d="${c.d}"/>` +
        `<circle class="${cap}" data-p="${e.p}" data-x="${e.x}" cx="${x1}" cy="${y1}" r="2.5"/>` +
        `<circle class="${cap}" data-p="${e.p}" data-x="${e.x}" cx="${x2}" cy="${y2}" r="2.5"/>`;
    });
    mapWiresEl.innerHTML = out + buildMineFallbackWires(overview, drawnPairs);
    if (mapState.currentId) mapLight(mapState.currentId, true);
  }
  function mapAnimateWires() {
    cancelAnimationFrame(mapWireRaf);
    const t0 = performance.now();
    const step = () => {
      mapDrawWires();
      if (performance.now() - t0 < 300) mapWireRaf = requestAnimationFrame(step);
    };
    step();
  }
  /**
   * 总览兜底：用「当下真实测量」把任何落进图例带的卡片抬上去。
   *
   * 为什么需要：mapLayout 里算的 H 取自 mapCanvasEl.clientHeight，而首帧布局常发生在
   * 顶栏/画布尺寸未稳定之前（实测 1248×671 窗口首帧拿到 H=671，稳定后变 607）。
   * 用旧 H 算出来的夹紧会把「我的立场」放到 legendBoundH-16，画布一缩就落进图例带。
   * 这里不信 H，直接量 legend 与 canvas 的 rect，按视口坐标回推并修正。
   * 幂等：每帧最多抬一次，已合规的卡不动。
   */
  function clampNodesOutOfLegendBand() {
    const legendEl = document.getElementById("map-legend-v4");
    if (!legendEl || legendEl.hidden || !mapCanvasEl) return false;
    if (mapState.expandLevel === "expanded" || mapState.panelOpen) return false;
    const canvasRect = mapCanvasEl.getBoundingClientRect();
    const legendRect = legendEl.getBoundingClientRect();
    if (!canvasRect.height || !legendRect.height) return false;
    // 图例带上沿（画布坐标）再往上留 8px 间隙
    const bandTop = legendRect.top - canvasRect.top - 8;
    if (!(bandTop > 0)) return false;
    const pad = 16;
    let moved = false;
    const nodes = (mapState.positions || []).concat(mapState.cruxes || []);
    for (const n of nodes) {
      if (!n || !n.el || !n.box) continue;
      if (n.el.classList.contains("is-hidden-overview")) continue;
      const h = n.el.offsetHeight || n.box.h;
      const bottom = n.box.top + h;
      if (bottom <= bandTop) continue;
      const nextTop = Math.max(pad, bandTop - h);
      if (nextTop === n.box.top) continue;
      n.box = { left: n.box.left, top: nextTop, w: n.box.w, h: n.box.h };
      n.cy = nextTop + h / 2;
      n.el.style.setProperty("--y", nextTop + "px");
      n.el.style.top = nextTop + "px";
      moved = true;
    }
    if (moved) mapDrawWires();
    return moved;
  }

  function mapLayout(trackWires) {
    if (!mapViewEl || mapViewEl.hidden || !mapCanvasEl) return;
    if (!mapState.visualOrder.length) return;
    mapState.mobile = mapIsMobile();
    const pad = 16;
    const overview = mapState.expandLevel !== "expanded" && !mapState.panelOpen;
    const legendEl = document.getElementById("map-legend-v4");
    const stageEl = document.getElementById("map-stage") || mapStageEl;
    // 展开时先把图例移出画布、停在舞台底槽，再量画布高度，避免图例叠在最下一排。
    if (legendEl && stageEl) {
      if (!overview) {
        stageEl.classList.add("is-legend-docked");
        if (legendEl.parentElement !== stageEl) stageEl.appendChild(legendEl);
      } else {
        stageEl.classList.remove("is-legend-docked");
        if (mapCanvasEl && legendEl.parentElement !== mapCanvasEl) mapCanvasEl.appendChild(legendEl);
      }
    } else if (stageEl && overview) {
      stageEl.classList.remove("is-legend-docked");
    }
    if (mapCanvasEl) {
      mapCanvasEl.classList.remove("is-expanded-scroll");
      void mapCanvasEl.offsetHeight;
    }
    const W = Math.max(320, mapCanvasEl.clientWidth || 800);
    const H = Math.max(420, mapCanvasEl.clientHeight || 640);
    const posW = mapCardWidth("pos");
    const cruxW = mapCardWidth("crux");
    // 总览也必须让开图例：图例是绝对定位叠在画布底部的，所以把「图例高度 + 底边距 + 间隙」
    // 作为底部预留，否则「我的立场」卡会压在总览图例上（1280×800 实测约 25px）。
    // 展开时图例已停到舞台底槽，画布本身已让出高度，只需少量底边距。
    let legendReserve = 0;
    const legendHeight = (legendEl && !legendEl.hidden) ? (legendEl.offsetHeight || 0) : 0;
    if (!overview) {
      const docked = !!(stageEl && stageEl.classList.contains("is-legend-docked"));
      if (docked) {
        legendReserve = 12;
      } else {
        legendReserve = (legendHeight > 0 ? legendHeight : 40) + 18;
      }
    } else {
      // .u-line .map-legend 的 bottom 在窄屏是 14px、其它 18px；再留 8px 间隙
      const legendBottom = (window.innerWidth || W) <= 1024 ? 14 : 18;
      legendReserve = (legendHeight > 0 ? legendHeight : 40) + legendBottom + 8;
    }
    const layoutH = Math.max(pad * 2 + 160, H - legendReserve);
    // 总览里「我的立场」与重叠消除用这个上边界：任何卡都不得落入图例带
    const legendBoundH = Math.max(pad * 2 + 96, H - legendReserve);

    mapState.positions.forEach((p) => { if (p.el) p.el.style.width = posW + "px"; });
    mapState.cruxes.forEach((x) => {
      if (!x.el) return;
      x.el.style.width = cruxW + "px";
      x.el.classList.toggle("is-hidden-overview", overview);
    });
    if (mapCanvasEl) void mapCanvasEl.offsetHeight;

    const savedLayout = mapState.forceDefaultLayout ? {} : loadMapLayout(currentTopicQuery());
    const letterOrder = mapState.posOrder.filter((p) => p && !p.isMine).slice().sort((a, b) => String(a.letter || "").localeCompare(String(b.letter || "")));
    const posH = Math.max(96, ...letterOrder.map((p) => (p.el && p.el.offsetHeight) || 112));
    const narrow = W < 640;
    const anchors = mapPositionAnchors(letterOrder.length, W, overview ? H : layoutH, posW, posH, narrow, !overview);
    function applyNodeBox(n, left, top, w, h) {
      const box = { left: left, top: top, w: w, h: h };
      n.cx = left + w / 2;
      n.cy = top + h / 2;
      n.box = box;
      if (n.el) {
        n.el.style.setProperty("--x", left + "px");
        n.el.style.setProperty("--y", top + "px");
        n.el.style.left = left + "px";
        n.el.style.top = top + "px";
      }
      return box;
    }
    letterOrder.forEach((p, i) => {
      const slot = anchors[i] || anchors[anchors.length - 1] || { left: pad, top: pad };
      const boundH = overview ? H : layoutH;
      const def = mapClampBox(slot.left, slot.top, posW, posH, W, boundH, pad);
      const saved = savedLayout[p.id];
      const box = saved ? mapClampBox(saved.left, saved.top, posW, posH, W, boundH, pad) : def;
      applyNodeBox(p, box.left, box.top, posW, posH);
    });

    // 总览也先给分歧卡占位（仍用 is-hidden-overview 藏起），避免「我的」卡落到展开后的分歧位置。
    {
      const obstacles = letterOrder.map((p) => ({
        left: p.box.left,
        top: p.box.top,
        w: p.box.w,
        h: (p.el && p.el.offsetHeight) || p.box.h
      }));
      const leftBound = obstacles.length ? Math.min(...obstacles.map((o) => o.left + o.w)) : pad;
      const rightBound = obstacles.length ? Math.max(...obstacles.map((o) => o.left)) : W - pad;
      const corridorWide = !narrow && rightBound - leftBound > cruxW + 24;
      const corridorX = corridorWide ? Math.round((leftBound + rightBound) / 2 - cruxW / 2) : Math.round((W - cruxW) / 2);
      const xs = mapState.cruxes.slice().sort((a, b) => Number(a.no || 0) - Number(b.no || 0));
      xs.forEach((x) => {
        const cruxH = Math.max(96, (x.el && x.el.offsetHeight) || 124);
        const peers = x.links.map((e) => mapState.byId[e.p]).filter((p) => p && p.el);
        let prefLeft;
        let prefTop;
        if (narrow) {
          // 窄画布：分歧卡放在上下两排立场之间的横带里
          const topRow = Math.min(...obstacles.map((o) => o.top + o.h));
          const botRow = Math.max(...obstacles.map((o) => o.top));
          prefLeft = Math.round((W - cruxW) / 2);
          prefTop = Math.round((topRow + botRow) / 2 - cruxH / 2);
          if (peers.length === 1) {
            prefLeft = mapClampBox(peers[0].cx - cruxW / 2, prefTop, cruxW, cruxH, W, layoutH, pad).left;
          }
        } else if (peers.length >= 2) {
          prefLeft = corridorWide ? corridorX : peers.reduce((s, p) => s + p.cx, 0) / peers.length - cruxW / 2;
          prefTop = peers.reduce((s, p) => s + p.cy, 0) / peers.length - cruxH / 2;
        } else if (peers.length === 1) {
          prefLeft = corridorWide ? corridorX : peers[0].cx - cruxW / 2;
          prefTop = peers[0].cy + 24;
        } else {
          prefLeft = corridorX;
          prefTop = layoutH - cruxH - pad - 8;
        }
        const savedX = savedLayout[x.id];
        let box;
        if (savedX) {
          const trial = mapClampBox(savedX.left, savedX.top, cruxW, cruxH, W, layoutH, pad);
          box = obstacles.some((o) => mapRectsOverlap(trial, o, 14))
            ? mapFindSpot(trial.left, trial.top, cruxW, cruxH, W, layoutH, pad, obstacles, 14)
            : trial;
        } else {
          box = mapFindSpot(prefLeft, prefTop, cruxW, cruxH, W, layoutH, pad, obstacles, 14);
        }
        applyNodeBox(x, box.left, box.top, cruxW, cruxH);
        obstacles.push({ left: box.left, top: box.top, w: cruxW, h: cruxH });
      });
    }

    const mineNodes = (mapState.positions || []).filter((p) => p && p.isMine);
    const obstaclesForMine = (mapState.positions || []).concat(mapState.cruxes || []).filter((n) => {
      if (!n || !n.box || n.isMine) return false;
      return true;
    }).map((n) => ({
      left: n.box.left, top: n.box.top, w: n.box.w, h: (n.el && n.el.offsetHeight) || n.box.h
    }));
    const mineBoundH = overview ? legendBoundH : layoutH;
    if (overview) {
      // 总览底栏障碍：顶 = 图例带上沿，高 = 预留高度（取代写死的 64px）
      obstaclesForMine.push({ left: 0, top: Math.max(pad, H - legendReserve), w: W, h: legendReserve });
    }
    mineNodes.forEach((p) => {
      const mineH = Math.max(96, (p.el && p.el.offsetHeight) || 112);
      const saved = savedLayout[p.id];
      let box;
      let prefLeft = Math.round(W * 0.36);
      let prefTop = Math.round(mineBoundH * 0.36);
      const host = p.raw && p.raw.mine && p.raw.mine.position_id ? findMapPos(p.raw.mine.position_id) : null;
      if (host && host.box) {
        prefLeft = host.box.left + (host.box.w || posW) + 16;
        prefTop = host.box.top + 12;
      } else if (p.peerIds && p.peerIds.length) {
        const peers = p.peerIds.map((id) => mapState.byId[id]).filter((n) => n && n.box);
        if (peers.length) {
          prefLeft = peers.reduce((s, n) => s + n.box.left, 0) / peers.length;
          prefTop = peers.reduce((s, n) => s + n.box.top, 0) / peers.length + 28;
        }
      }
      if (saved) {
        const trial = mapClampBox(saved.left, saved.top, posW, mineH, W, mineBoundH, pad);
        box = obstaclesForMine.some((o) => mapRectsOverlap(trial, o, 16))
          ? mapFindSpot(trial.left, trial.top, posW, mineH, W, mineBoundH, pad, obstaclesForMine, 16)
          : trial;
      } else {
        box = mapFindSpot(prefLeft, prefTop, posW, mineH, W, mineBoundH, pad, obstaclesForMine, 16);
      }
      // 找位失败时 mapFindSpot 会退回 seed：总览再夹一次，宁可稍挤也不入图例带
      if (overview) box = mapClampBox(box.left, box.top, posW, mineH, W, mineBoundH, pad);
      applyNodeBox(p, box.left, box.top, posW, mineH);
      obstaclesForMine.push({ left: box.left, top: box.top, w: posW, h: mineH });
    });

    (function resolveVisibleOverlaps() {
      const gap = 12;
      const boxOf = (n) => ({
        left: n.box.left,
        top: n.box.top,
        w: n.box.w,
        h: (n.el && n.el.offsetHeight) || n.box.h
      });
      const overlapsBox = (a, b) => mapRectsOverlap(a, b, gap);
      const vis = (mapState.positions || []).concat(mapState.cruxes || []).filter((n) => {
        return n && n.el && n.box && !n.el.classList.contains("is-hidden-overview");
      });
      const hasOverlap = () => {
        for (let i = 0; i < vis.length; i++) {
          for (let j = i + 1; j < vis.length; j++) {
            if (overlapsBox(boxOf(vis[i]), boxOf(vis[j]))) return true;
          }
        }
        return false;
      };
      if (overview) {
        const boundH = legendBoundH;
        for (let pass = 0; pass < 10; pass++) {
          let moved = false;
          for (let i = 0; i < vis.length; i++) {
            for (let j = i + 1; j < vis.length; j++) {
              const a = vis[i];
              const b = vis[j];
              if (!overlapsBox(boxOf(a), boxOf(b))) continue;
              const move = a.isMine ? a : (b.isMine ? b : (a.kind === "crux" ? a : (b.kind === "crux" ? b : null)));
              if (!move) continue;
              const mw = move.box.w;
              const mh = (move.el && move.el.offsetHeight) || move.box.h;
              const obstacles = vis.filter((n) => n !== move).map(boxOf);
              obstacles.push({ left: 0, top: Math.max(pad, H - legendReserve), w: W, h: legendReserve });
              const spot = mapFindSpot(move.box.left, move.box.top + 24, mw, mh, W, boundH, pad, obstacles, gap);
              if (spot && (spot.left !== move.box.left || spot.top !== move.box.top)) {
                applyNodeBox(move, spot.left, spot.top, mw, mh);
                moved = true;
              }
            }
          }
          if (!moved) break;
        }
        if (mapCanvasEl) mapCanvasEl.style.minHeight = "";
        return;
      }
      if (!hasOverlap()) {
        if (mapCanvasEl) mapCanvasEl.style.minHeight = "";
        return;
      }
      // 展开后若仍重叠：不动 2×3 立场格，把分歧卡和「我的」排到立场下方，必要时加高画布。
      const stances = (letterOrder || []).filter((n) => n && n.el && n.box);
      const flex = vis.filter((n) => n.isMine || n.kind === "crux").slice().sort((a, b) => {
        if (a.isMine && !b.isMine) return 1;
        if (!a.isMine && b.isMine) return -1;
        return Number(a.no || 0) - Number(b.no || 0);
      });
      const stanceBottom = stances.length
        ? Math.max(...stances.map((n) => n.box.top + ((n.el && n.el.offsetHeight) || n.box.h)))
        : pad;
      const heights = flex.map((n) => (n.el && n.el.offsetHeight) || n.box.h);
      const rowHs = [];
      {
        let x0 = pad;
        let rh = 0;
        flex.forEach((n, i) => {
          const nw = n.box.w;
          const nh = heights[i];
          if (x0 > pad && x0 + nw + pad > W) {
            rowHs.push(rh);
            x0 = pad;
            rh = 0;
          }
          x0 += nw + gap;
          rh = Math.max(rh, nh);
        });
        if (rh) rowHs.push(rh);
      }
      const stackH = rowHs.reduce((s, h, i) => s + h + (i ? gap : 0), 0);
      const packGap = 8;
      const yMax = Math.max(pad, layoutH - pad - stackH);
      let y = Math.min(stanceBottom + packGap, yMax);
      if (y < stanceBottom + packGap) y = stanceBottom + packGap;
      let x = pad;
      let rowH = 0;
      flex.forEach((n, i) => {
        const nw = n.box.w;
        const nh = heights[i];
        if (x > pad && x + nw + pad > W) {
          x = pad;
          y += rowH + packGap;
          rowH = 0;
        }
        applyNodeBox(n, x, y, nw, nh);
        x += nw + packGap;
        rowH = Math.max(rowH, nh);
      });
      if (mapCanvasEl) mapCanvasEl.style.minHeight = "";
    })();
    (function settleExpandedScroll() {
      const vis = (mapState.positions || []).concat(mapState.cruxes || []).filter((n) => {
        return n && n.el && n.box && !n.el.classList.contains("is-hidden-overview");
      });
      const maxBottom = vis.reduce((m, n) => Math.max(m, n.box.top + ((n.el && n.el.offsetHeight) || n.box.h)), 0);
      const overflow = !overview && maxBottom > layoutH - 4;
      let sizer = document.getElementById("map-canvas-sizer");
      if (!sizer && mapCanvasEl) {
        sizer = document.createElement("div");
        sizer.id = "map-canvas-sizer";
        sizer.setAttribute("aria-hidden", "true");
        mapCanvasEl.appendChild(sizer);
      }
      // 用文档流垫高，绝对定位的卡片本身不撑开 scrollHeight。
      if (sizer) sizer.style.height = overflow ? ((maxBottom + pad) + "px") : "0px";
      if (mapCanvasEl) {
        mapCanvasEl.classList.toggle("is-expanded-scroll", overflow);
        if (!overflow) mapCanvasEl.scrollTop = 0;
      }
    })();

    const badges = ensureMapBadges();
    const checkable = mapState.cruxes.filter((x) => x.checkable);
    const rest = mapState.cruxes.length - checkable.length;
    if (overview && checkable.length && badges.check) {
      const first = (mapState.firstCheck && mapState.firstCheck.checkable) ? mapState.firstCheck : checkable[0];
      const peers = first.links.map((e) => mapState.byId[e.p]).filter((p) => p);
      let left = W * 0.42;
      let top = H * 0.40;
      if (peers.length >= 2) {
        left = (peers.reduce((s, p) => s + p.cx, 0) / peers.length) - 70;
        top = (peers.reduce((s, p) => s + p.cy, 0) / peers.length) - 16;
      } else if (peers.length === 1) {
        left = peers[0].cx + 36;
        top = peers[0].cy + 16;
      }
      const obstacles = letterOrder.map((p) => p.box).filter(Boolean);
      const box = mapFindSpot(left, top, 160, 32, W, H, 12, obstacles, 8);
      const firstIsPartial = Boolean(first && first.raw && first.raw.verdict && (first.raw.verdict.label === "部分核实" || first.raw.verdict.coverage === "partial"));
      // 单方分歧（relation_kind === "one_sided" 或可核对但只连一方）不写「看两方交锋」，
      // 与卡片/面板上的「只有一方提出」保持一致；点击落点不变。
      const firstIsOneSided = Boolean(
        first && (
          (first.raw && first.raw.relation_kind === "one_sided") ||
          (Array.isArray(first.links) && first.links.length === 1)
        )
      );
      const badgeSuffix = firstIsOneSided ? "只有一方提出" : "看两方交锋";
      badges.check.hidden = false;
      badges.check.textContent = (firstIsPartial ? "部分核实 · " : "可核对 · ") + badgeSuffix;
      badges.check.style.left = box.left + "px";
      badges.check.style.top = box.top + "px";
      badges.check.onclick = function () {
        mapState.expandLevel = "expanded";
        mapOpenNode(first.id);
      };
    } else if (badges.check) {
      badges.check.hidden = true;
    }
    if (overview && rest > 0 && badges.more) {
      badges.more.hidden = false;
      badges.more.textContent = `另 ${rest} 处分歧 · 展开`;
      badges.more.style.left = Math.max(12, W - 180) + "px";
      badges.more.style.top = Math.max(12, H - 56) + "px";
      badges.more.onclick = function () {
        mapState.expandLevel = "expanded";
        mapLayout(true);
        updateInquiry(mapState.lastS || {}, {
          positionsList: mapState.positionsList,
          sortedCruxes: mapState.sortedCruxes,
          consensusList: (mapState.lastS && mapState.lastS.consensus) || [],
          fromPreset: mapState.fromPreset
        });
      };
    } else if (badges.more) {
      badges.more.hidden = true;
    }

    if (mapRlPosEl) mapRlPosEl.hidden = true;
    if (mapRlCruxEl) mapRlCruxEl.hidden = true;
    paintMySupportMarks();
    updateMapLayoutReset();
    // 总览：用实时矩形再夹一次（兜住首帧 H 偏大导致的落进图例带）
    if (overview) {
      clampNodesOutOfLegendBand();
      if (mapCanvasEl && typeof requestAnimationFrame === "function") {
        if (mapLayoutRaf) cancelAnimationFrame(mapLayoutRaf);
        mapLayoutRaf = requestAnimationFrame(function () {
          mapLayoutRaf = 0;
          if (!mapViewEl || mapViewEl.hidden) return;
          clampNodesOutOfLegendBand();
        });
      }
    }
    if (trackWires !== false) mapAnimateWires();
    else mapDrawWires();
    syncDiscussBubble();
  }

  function mapLayoutSoon() {
    cancelAnimationFrame(mapLayoutRaf);
    mapLayoutRaf = requestAnimationFrame(() => mapLayout(true));
  }

  function mapNextUnseen(fromId) {
    const list = mapState.visualOrder;
    const total = list.length;
    if (!total) return null;
    const i0 = Math.max(0, list.findIndex((n) => n.id === fromId));
    for (let k = 1; k <= total; k++) {
      const n = list[(i0 + k) % total];
      if (!mapState.seen.has(n.id)) return n;
    }
    return null;
  }
  function mapUpdateGuide() {
    const total = mapState.visualOrder.length;
    const left = total - mapState.seen.size;
    if (!mapGuideBtn || !mapCtaTextEl) return;
    if (!total) {
      mapGuideBtn.style.display = "none";
      return;
    }
    mapGuideBtn.style.display = "";
    if (mapState.seen.size === 0) {
      mapGuideBtn.textContent = mapState.firstCheck && mapState.firstCheck.checkable
        ? "从可核对处开始了解 →"
        : "从第一个节点进入 →";
      mapCtaTextEl.textContent = "点任意节点打开它";
    } else if (left > 0) {
      const nx = mapNextUnseen(mapState.currentId || (mapState.firstCheck && mapState.firstCheck.id));
      mapGuideBtn.textContent = nx ? `继续了解：${nx.kind === "pos" ? mapShort(nx) : "分歧 " + nx.no} →` : "继续了解 →";
      mapCtaTextEl.textContent = `还有 ${left} 处未看`;
    } else {
      mapGuideBtn.textContent = "重温首处分歧 →";
    }
  }
  function mapMarkSeen(id) {
    if (mapState.seen.has(id)) return;
    mapState.seen.add(id);
    const n = mapState.byId[id];
    if (n && n.el) {
      n.el.classList.add("seen");
      const cue = n.el.querySelector("[data-cue]");
      if (cue) { cue.classList.remove("start"); cue.textContent = "已看过"; }
    }
    if (mapState.seen.size === 1 && mapCanvasEl) {
      const st = mapCanvasEl.querySelector(".m-cue.start");
      if (st) { st.classList.remove("start"); st.textContent = "待解开 ↗"; }
    }
    if (mapSeenNEl) mapSeenNEl.textContent = String(mapState.seen.size);
    if (mapTicksEl) {
      const t = mapTicksEl.querySelector(`[data-id="${id}"]`);
      if (t) t.classList.add("on");
      if (mapState.seen.size === mapState.visualOrder.length) {
        mapTicksEl.classList.add("all-done");
        if (mapDoneNoteEl) mapDoneNoteEl.classList.add("show");
        if (mapCtaEl) mapCtaEl.style.display = "none";
      }
    }
    mapUpdateGuide();
  }
  function mapUpdateFoot() {
    const total = mapState.visualOrder.length;
    const left = total - mapState.seen.size;
    const nx = mapNextUnseen(mapState.currentId);
    if (mpLeftEl) mpLeftEl.textContent = left ? `还剩 ${left} 个节点没看` : `${total} 个节点全部看过`;
    if (mpNextBtn) {
      if (nx) {
        mpNextBtn.textContent = `下一个：${nx.kind === "pos" ? mapShort(nx) : "分歧 " + nx.no} →`;
        mpNextBtn.onclick = () => mapOpenNode(nx.id);
      } else {
        mpNextBtn.textContent = "看完整六段 →";
        mpNextBtn.onclick = () => switchToReportView();
      }
    }
  }

  function mapFindVerdictBar(crux, verdictList) {
    if (!Array.isArray(verdictList) || !verdictList.length) return null;
    if (crux.verdict_ref) {
      const byRef = verdictList.find((b) => b && (b.id === crux.verdict_ref || b.ref === crux.verdict_ref));
      if (byRef) return byRef;
    }
    const ev = (crux.verdict && (crux.verdict.basis_title || crux.verdict.evidence)) || "";
    if (ev) {
      const byExact = verdictList.find((b) => b && String(b.basis || "") === String(ev));
      if (byExact) return byExact;
    }
    const art = (String(ev).match(/第[一二三四五六七八九十百]+条/) || [])[0];
    if (art) {
      const byArt = verdictList.find((b) => b && String(b.basis || "").includes(art));
      if (byArt) return byArt;
    }
    return null;
  }
  function mapCheckBoxHTML(x) {
    const c = x.raw;
    const v = c.verdict || {};
    const b = x.bar || {};
    if (x.checkable) {
      const isPartial = v.label === "部分核实" || v.coverage === "partial" || b.coverage === "partial";
      const stmt = VERDICT_TEXT[v.label] || v.label || "已提供核对依据";
      const headLine = isPartial ? "部分核实 · 仅覆盖部分前提" : `可直接核对 · ${esc(stmt)}`;
      const partialHintHtml = isPartial ? `<div class="s">${esc(partialVerdictHintOpen())}</div>` : "";
      const basisTitle = v.basis_title || b.basis || v.evidence || "";
      const basisText = (typeof v.basis_text === "string" && v.basis_text.trim()) ? v.basis_text.trim() : "";
      const rawUrl = String(v.basis_url || b.basis_url || "").trim();
      let linkHtml = "";
      if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
        if (isSearchOnlyUrl(rawUrl)) {
          linkHtml = ` · <a href="${safeUrl(rawUrl)}" target="_blank" rel="noopener">→ 去官库核对</a> <span style="color:#8590A6">（${esc(formatBasisHint(basisTitle))}）</span>`;
        } else {
          linkHtml = ` · <a href="${safeUrl(rawUrl)}" target="_blank" rel="noopener">→ 官方原文</a>`;
        }
      }
      const asOf = v.as_of || b.as_of || "";
      const scopeNote = v.scope_note || b.scope_note || "只核了这一句，其余未核";
      return `<div class="mp-check">
        <div class="t"${isPartial ? ` title="${esc(partialVerdictHintOpen())}"` : ""}>${headLine}</div>
        ${partialHintHtml}
        <div class="c">依据：<b>${esc(basisTitle)}</b>${basisText ? `<br>「${esc(basisText)}」` : (b.checked ? `<br>核的是：${esc(b.checked)}` : "")}</div>
        <div class="s">${asOf ? `核对于 ${esc(asOf)} · ` : ""}※ ${esc(scopeNote)}${linkHtml}</div>
      </div>`;
    }
    return `<div class="mp-nocheck"><span class="t">${esc(noBasisLabel())}</span>${esc(cruxTypeNote(c, "no-basis"))}</div>`;
  }

  function mapPanelContent(n) {
    if (n.isMine && n.kind === "pos") {
      const rec = (n.raw && n.raw.mine) || {};
      const claims = Array.isArray(n.raw.claims) ? n.raw.claims : [];
      const layers = claims.map((cl) => `<span class="m-line">${layerChipHtml(cl.layer)} ${esc(cl.text)}</span>`).join("");
      const confs = (rec.conflicts || []).map((c) => {
        const pos = findMapPos(c.id);
        const label = pos ? ("立场 " + (pos.raw && pos.raw.id || pos.letter) + " " + ((pos.raw && pos.raw.label) || "")) : c.id;
        return `<span class="m-line">${esc(label)}：${esc(c.why || "")}</span>`;
      }).join("");
      return {
        kind: `<b>立场 ${esc(n.letter)}</b> · 仅留在本地这张图`,
        title: (n.raw && n.raw.label) || rec.my_label || "我的立场",
        body: `<dl class="mp-tri">
          <div><dt>主张</dt><dd>${esc(rec.extracted || rec.my_summary || rec.stance || (n.raw && n.raw.steelman) || "")}</dd></div>
          <div><dt>分岔</dt><dd>${confs || "未标出与已有立场的直接对撞"}</dd></div>
          <div><dt>依据</dt><dd>${layers || (rec.evidence ? esc(rec.evidence) : "这次没有单独拆出依据")}</dd></div>
        </dl>
        <p class="m-line" style="margin-top:10px"><button type="button" class="mp-jump" id="mp-withdraw-mine">撤回本次加入</button></p>`,
        deepLabel: claims.length ? `展开这条的逐条论据（${claims.length} 条）` : "这条暂无逐条论据",
        deepHtml: claims.length
          ? `<h3>我写下或确认的依据</h3>${claims.map(dossierClaimHTML).join("")}`
          : `<p style="font-size:13px;color:#8590A6;margin:10px 0">暂无逐条论据记录。</p>`,
        jumpSel: ""
      };
    }
    if (n.kind === "pos") {
      const p = n.raw;
      const claimsCount = (p.claims || []).length;
      const origins = collectPositionOrigins(p);
      const originHtml = origins.length ? renderOriginLine(origins, "#f-sources", { hideLabel: true }) : "<span style=\"color:#8590A6\">暂无来源记录</span>";
      const forks = n.links.map((e) => {
        const x = mapState.byId[e.x];
        const others = x.links.filter((o) => o.p !== n.id).map((o) => mapState.byId[o.p]);
        const otherHtml = others.length
          ? `与 ${others.map((o) => `<button type="button" class="mp-go" data-go="${o.id}">${esc(mapShort(o))}</button>`).join("、")} 在 `
          : "在 ";
        return `<span class="m-line">${otherHtml}${layerTipHtml(x.raw.layer)} → <button type="button" class="mp-go" data-go="${x.id}">分歧 ${x.no}</button>${e.major ? "" : "（未列入该分歧参与方）"}</span>`;
      }).join("");
      const claims = Array.isArray(p.claims) ? p.claims : [];
      const groups = {};
      claims.forEach((cl) => {
        if (!cl) return;
        const ly = cl.layer || "L1";
        (groups[ly] = groups[ly] || []).push(cl);
      });
      const deepHtml = LAYER_ORDER
        .filter((L) => groups[L] && groups[L].length)
        .map((L) => `<h3>${LAYER_TIP[L] ? layerTipHtml(L) : esc(layerFaceLabel(L))} · ${groups[L].length} 条</h3>${groups[L].map(dossierClaimHTML).join("")}`)
        .join("") || `<p style="font-size:13px;color:#8590A6;margin:10px 0">暂无逐条论据记录。</p>`;
      return {
        kind: `<b>立场 ${esc(n.letter)}</b> · ${claimsCount} 条论据`,
        title: p.label || `立场 ${n.letter}`,
        body: `<dl class="mp-tri">
          ${p.steelman ? `<div><dt>主张</dt><dd><div class="sm-note" style="margin:0 0 4px">按材料重建的立场表述，不是原话</div>${esc(p.steelman)}</dd></div>` : ""}
          <div><dt>分岔</dt><dd>${forks || `共 ${claimsCount} 条论据，未卷入已提炼的分歧`}</dd></div>
          <div><dt>来源</dt><dd>${originHtml}</dd></div>
        </dl>`,
        deepLabel: `展开这条的逐条论据（${claimsCount} 条）`,
        deepHtml,
        jumpSel: `.pc[data-pos="${n.origIdx}"]`
      };
    }
    const c = n.raw;
    const rawDispute = Array.isArray(c.dispute_lines) && c.dispute_lines.length > 0;
    const dLines = extractDisputeLines(c, mapState.positionsList);
    const derivedNote = !rawDispute && dLines.length > 0 ? `<span class="m-line" style="font-size:11.5px;color:#8590A6">（按主张推导）</span>` : "";
    const disputeHtml = dLines.length > 0
      ? dLines.map((line) => `<span class="m-line">${esc(line)}</span>`).join("") + derivedNote
      : (n.links.map((e) => {
          const p = mapState.byId[e.p];
          const firstClaim = e.hits && e.hits[0] ? e.hits[0].text : (p.raw.label || "");
          return `<span class="m-line"><button type="button" class="mp-go" data-go="${p.id}">${esc(mapShort(p))}</button>：${esc(firstClaim)}</span>`;
        }).join("") || "—");
    const relText = relationLabel(c.relation_kind || "");
    const bearingNote = c.bearing === "not_bearing" ? " · 不作为核心承重分歧" : "";
    const linkedPos = joinHtmlList(n.links.map((e) => {
      const p = mapState.byId[e.p];
      return p ? `<button type="button" class="mp-go" data-go="${e.p}">${esc(mapShort(p))}</button>` : "";
    }));
    const origins = collectCruxOrigins(c, mapState.positionsList);
    const originHtml = origins.length ? renderOriginLine(origins, "#f-sources", { hideLabel: true }) : "<span style=\"color:#8590A6\">暂无来源记录</span>";
    const allHits = n.links.flatMap((e) => e.hits || []);
    const cruxDeep = n.links
      .filter((e) => e.hits && e.hits.length)
      .map((e) => {
        const p = mapState.byId[e.p];
        return `<h3>${esc(mapShort(p))}「${esc(p.raw.label || "")}」· ${e.hits.length} 条相关主张</h3>${e.hits.map(dossierClaimHTML).join("")}`;
      })
      .join("") || `<p style="font-size:13px;color:#8590A6;margin:10px 0">暂无对应逐条主张记录。</p>`;
    return {
      kind: `${layerChipHtml(c.layer)}${layerFaceLabel(c.layer) ? " " : ""}分歧 ${n.no}${relText ? " · " + esc(relText) : ""}`,
      title: c.question || `分歧 ${n.no}`,
      body: `<dl class="mp-tri">
        <div><dt>交锋</dt><dd>${disputeHtml}</dd></div>
        <div><dt>关联</dt><dd>${linkedPos || "暂无直接归属"}${bearingNote ? `<span class="m-line" style="font-size:12px;color:#8590A6">${esc(bearingNote)}</span>` : ""}</dd></div>
        <div><dt>来源</dt><dd>${originHtml}</dd></div>
      </dl>${mapCheckBoxHTML(n)}`,
      deepLabel: `展开这条的逐条论据（${allHits.length} 条）`,
      deepHtml: cruxDeep,
      jumpSel: `[data-crux-card="${n.origIdx}"]`
    };
  }

  function mapOpenNode(id) {
    if (typeof hideLayerTip === "function") hideLayerTip();
    closeMyViewSheet(true);
    const n = mapState.byId[id];
    if (!n || !mapPanelEl) return;
    if (n.kind === "crux") mapState.expandLevel = "expanded";
    mapHideHint();
    mapClearHoverState();
    const wasOpen = mapState.panelOpen;
    mapState.visualOrder.forEach((m) => m.el && m.el.classList.toggle("on", m.id === id));
    mapState.currentId = id;
    mapClearLights();
    mapLight(id, true);
    mapSetReadout(n);
    const d = mapPanelContent(n);
    if (mpKindEl) mpKindEl.innerHTML = d.kind;
    if (mpTitleEl) mpTitleEl.innerHTML = mapWordsHTML(d.title);
    if (mpBodyEl) {
      mpBodyEl.innerHTML = d.body
        + `<button type="button" class="mp-jump" id="mp-jump-btn" aria-expanded="false">${esc(d.deepLabel)} ↓</button>`
        + `<div class="mp-deep" id="mp-deep">${d.deepHtml}<div class="mp-deep-full"><button type="button" id="mp-to-full">在完整视图中定位这条 →</button></div></div>`;
      mpBodyEl.scrollTop = 0;
      renderNoteDock(document.getElementById("mp-enter"), n.id);
      const deepBtn = document.getElementById("mp-jump-btn");
      const deepBox = document.getElementById("mp-deep");
      if (deepBtn && deepBox) {
        deepBtn.onclick = () => {
          const open = deepBox.classList.toggle("open");
          deepBtn.setAttribute("aria-expanded", String(open));
          deepBtn.textContent = open ? "收起逐条论据 ↑" : `${d.deepLabel} ↓`;
        };
      }
      const toFullBtn = document.getElementById("mp-to-full");
      if (toFullBtn) toFullBtn.onclick = () => switchToReportView(d.jumpSel);
      mpBodyEl.querySelectorAll("[data-go]").forEach((b) => {
        b.onclick = () => mapOpenNode(b.getAttribute("data-go"));
      });
      mpBodyEl.querySelectorAll(".origin-more").forEach((a) => {
        a.onclick = (e) => { e.preventDefault(); switchToReportView("#f-sources"); };
      });
      const withdrawBtn = document.getElementById("mp-withdraw-mine");
      if (withdrawBtn) {
        withdrawBtn.onclick = () => {
          const rec = n.raw && n.raw.mine;
          if (!rec) return;
          withdrawMyView(currentTopicQuery(), rec.id);
          mapClosePanel(true);
          refreshMyViewsOnMap();
        };
      }
    }
    mapMarkSeen(id);
    mapUpdateFoot();
    if (mpLeftEl && mpLeftEl.parentNode) {
      let noteBtn = document.getElementById("mp-note-btn");
      if (!noteBtn) {
        noteBtn = document.createElement("button");
        noteBtn.type = "button";
        noteBtn.id = "mp-note-btn";
        noteBtn.className = "btn";
        noteBtn.textContent = "留下看法";
        mpLeftEl.parentNode.insertBefore(noteBtn, mpNextBtn || null);
      }
      noteBtn.onclick = function () {
        renderNoteDock(document.getElementById("mp-enter"), n.id, true);
        const dock = document.getElementById("mp-enter");
        if (!dock) return;
        dock.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const input = dock.querySelector("#note-conclusion") || dock.querySelector("textarea");
        if (input) input.focus();
      };
    }
    mapState.panelOpen = true;
    if (mapStageEl) mapStageEl.classList.add("focusing");
    mapPanelEl.classList.add("open");
    document.body.classList.add("is-panel");
    applyPanelExpand(panelExpandWanted(), false);
    const uApp = document.getElementById("u-app");
    if (uApp) uApp.classList.add("is-panel");
    mapPanelEl.setAttribute("data-open", "1");
    const bottomSheet = mapIsBottomSheet();
    const usableIfShift = window.innerWidth - 400 - mapCanvasEl.getBoundingClientRect().left - 20;
    mapState.shiftMode = !bottomSheet && usableIfShift >= mapState.posOrder.length * (MAP_POS_W + 20);
    if (mapScrimEl) mapScrimEl.classList.toggle("show", bottomSheet || !mapState.shiftMode);
    if (!wasOpen) {
      mapLayout(true);
      requestAnimationFrame(() => mpCloseBtn && mpCloseBtn.focus({ preventScroll: true }));
    } else {
      mapLayout(true);
      mapTraceFrom(id);
    }
    updateInquiry(mapState.lastS || {}, {
      positionsList: mapState.positionsList,
      sortedCruxes: mapState.sortedCruxes,
      consensusList: (mapState.lastS && mapState.lastS.consensus) || [],
      fromPreset: mapState.fromPreset,
      snapshot: mapState.snapshot
    });
  }
  function mapClosePanel(refocus) {
    if (!mapState.panelOpen) return;
    mapState.panelOpen = false;
    applyPanelExpand(false, false);
    if (mapPanelEl) {
      mapPanelEl.classList.remove("open");
      mapPanelEl.removeAttribute("data-open");
    }
    document.body.classList.remove("is-panel");
    const uAppClose = document.getElementById("u-app");
    if (uAppClose) uAppClose.classList.remove("is-panel");
    if (mapScrimEl) mapScrimEl.classList.remove("show");
    if (mapStageEl) mapStageEl.classList.remove("focusing", "hovering");
    if (mapCanvasEl) mapCanvasEl.classList.remove("is-hover");
    if (mapWiresEl) mapWiresEl.classList.remove("is-hover");
    const enter = document.getElementById("mp-enter");
    if (enter) enter.hidden = true;
    mapClearHoverState();
    mapState.visualOrder.forEach((m) => m.el && m.el.classList.remove("on", "hot", "peer"));
    mapClearLights();
    mapSetReadout(null);
    const back = mapState.currentId && mapState.byId[mapState.currentId] && mapState.byId[mapState.currentId].el;
    mapState.currentId = null;
    mapState.ignoreCardFocus = true;
    mapLayout(true);
    updateInquiry(mapState.lastS || {}, {
      positionsList: mapState.positionsList,
      sortedCruxes: mapState.sortedCruxes,
      consensusList: (mapState.lastS && mapState.lastS.consensus) || [],
      fromPreset: mapState.fromPreset,
      snapshot: mapState.snapshot
    });
    const restore = (refocus !== false && back) ? back : (mapGuideBtn || mapCanvasEl);
    if (restore && typeof restore.focus === "function") {
      try { restore.focus({ preventScroll: true }); } catch (err) {}
    }
    mapState.ignoreCardFocus = false;
    mapClearHoverState();
    if (mapStageEl) mapStageEl.classList.remove("focusing", "hovering");
    if (mapCanvasEl) mapCanvasEl.classList.remove("is-hover");
    if (mapWiresEl) mapWiresEl.classList.remove("is-hover");
    mapState.visualOrder.forEach((m) => m.el && m.el.classList.remove("on", "hot", "peer"));
    mapClearLights();
    mapSetReadout(null);
  }

  /* 任务 G：旧六段移入隐藏的 #legacyReport 后，原有跳转选择器（#sec-*、.pc[data-pos]、
     [data-crux-card]）指向的节点不可见，scrollIntoView 会失效。
     这里把它们映射到 dossier 的对应锚点；映射不到时回退原选择器。 */
  const DOSSIER_ANCHOR_MAP = {
    "#sec-purpose": "#f-purpose",
    "#sec-consensus": "#f-consensus",
    "#sec-positions": "#f-positions",
    "#sec-crux": "#f-crux",
    "#sec-verdict": "#f-verdict",
    "#sec-sources": "#f-sources"
  };

  function resolveDossierTarget(scrollSelector) {
    if (!scrollSelector) return null;
    if (DOSSIER_ANCHOR_MAP[scrollSelector]) {
      const mapped = document.querySelector(DOSSIER_ANCHOR_MAP[scrollSelector]);
      if (mapped) return mapped;
    }
    // 立场卡 .pc[data-pos="i"] → 03 段第 i 列；分歧卡 [data-crux-card="i"] → 04 段第 i 张
    const posMatch = scrollSelector.match(/\.pc\[data-pos="(\d+)"\]/);
    if (posMatch && fullBodyEl) {
      const cols = fullBodyEl.querySelectorAll(".stance-col");
      const hit = cols[Number(posMatch[1])];
      if (hit) return hit;
      const f = document.querySelector("#f-positions");
      if (f) return f;
    }
    const cruxMatch = scrollSelector.match(/\[data-crux-card="(\d+)"\]/);
    if (cruxMatch && fullBodyEl) {
      const cards = fullBodyEl.querySelectorAll('.full-sec [id="f-crux"] ~ .card, #f-crux ~ .card');
      const scoped = cards.length > 0 ? cards : fullBodyEl.querySelectorAll(".card");
      const hit = scoped[Number(cruxMatch[1])];
      if (hit) return hit;
      const f = document.querySelector("#f-crux");
      if (f) return f;
    }
    return document.querySelector(scrollSelector);
  }

  function syncNarrowTopOffset() {
    try {
      const root = document.documentElement;
      const top = document.querySelector(".u-line .u-top") || document.querySelector(".u-top");
      const narrow = window.matchMedia && window.matchMedia("(max-width: 779px)").matches;
      if (narrow) {
        // 档案顶边要对齐的是「顶栏可视底边」而不是顶栏高度；
        // 窄屏顶栏可能换行、字体后加载还会变高，用 bottom 更稳。
        const rect = top ? top.getBoundingClientRect() : null;
        const bottom = rect ? Math.ceil(rect.bottom) : 0;
        if (root && root.style) root.style.removeProperty("--u-desktop-top-height");
        if (bottom > 0 && root && root.style) root.style.setProperty("--u-top-offset", bottom + "px");
      } else {
        const h = top ? Math.ceil(top.getBoundingClientRect().height) : 0;
        if (root && root.style) root.style.removeProperty("--u-top-offset");
        if (h > 0 && root && root.style) root.style.setProperty("--u-desktop-top-height", h + "px");
      }
    } catch (err) {}
    syncNarrowReportChrome();
    syncDossierNavOffset();
  }
  /**
   * 窄屏打开档案时，把「请用电脑查看完整地图」提示条藏起来。
   * 否则即使 --u-top-offset 量准了，字体后加载/换行造成的 1px 误差也会在
   * 顶栏与档案之间漏出一条被切掉的提示残条。用 visibility 而非 display，
   * 不影响顶栏布局与测量。
   */
  function syncNarrowReportChrome() {
    try {
      const narrow = window.matchMedia && window.matchMedia("(max-width: 779px)").matches;
      const open = Boolean(reportPanelEl && !reportPanelEl.hidden && !document.body.classList.contains("mode-map"));
      document.body.classList.toggle("is-narrow-report", Boolean(narrow && open));
    } catch (err) {}
  }
  /** 档案状态变化后，用 rAF 再量一次（盖住 hidden 切换与首帧布局的时序差）。 */
  function resyncAfterReportToggle() {
    syncNarrowReportChrome();
    requestAnimationFrame(function () {
      syncNarrowTopOffset();
      requestAnimationFrame(syncNarrowTopOffset);
    });
    try {
      if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
        document.fonts.ready.then(function () {
          syncNarrowTopOffset();
        });
      }
    } catch (err) {}
  }
  function syncDossierNavOffset() {
    try {
      const head = document.querySelector("#report-panel .full-head") || document.querySelector(".view-full .full-head");
      if (!head) return;
      const hidden = head.closest && head.closest("#report-panel") && head.closest("#report-panel").hidden;
      if (hidden) return;
      const h = Math.ceil(head.getBoundingClientRect().height);
      if (!(h > 0)) return;
      const value = (h + 20) + "px";
      const root = document.documentElement;
      const panel = document.getElementById("report-panel");
      if (panel && panel.style) panel.style.setProperty("--u-dossier-nav-offset", value);
      if (root && root.style) root.style.setProperty("--u-dossier-nav-offset", value);
    } catch (err) {}
  }
  function scrollDossierTarget(target) {
    if (!target) return;
    const panel = document.getElementById("report-panel");
    const head = document.querySelector("#report-panel .full-head") || document.querySelector(".view-full .full-head");
    const title = (target && target.matches && target.matches("h2.sec"))
      ? target
      : (target && target.querySelector && target.querySelector("h2.sec")) || target;
    const liveTitle = title || target;
    if (!panel || !liveTitle) return;
    const scroller = panel;
    const titles = [...panel.querySelectorAll("#fullBody h2.sec, .fullBody h2.sec, .full-sec > h2.sec")];
    const listed = titles.length ? titles : [...panel.querySelectorAll("h2.sec")].filter((el) => !el.closest("#legacyReport"));
    const idx = listed.indexOf(liveTitle);
    const prev = idx > 0 ? listed[idx - 1] : null;
    const adjust = function () {
      if (!scroller || !head) return;
      syncDossierNavOffset();
      const hr = head.getBoundingClientRect();
      const topBar = document.querySelector(".u-line .u-top") || document.querySelector(".u-top");
      const barBottom = topBar ? topBar.getBoundingClientRect().bottom : 64;
      const hideBelow = Math.min(hr.top, barBottom);
      const tr = liveTitle.getBoundingClientRect();
      let delta = 0;
      if (tr.top < hr.bottom + 8) delta = Math.max(delta, (hr.bottom + 8) - tr.top);
      if (prev) {
        const pr = prev.getBoundingClientRect();
        if (pr.bottom > hideBelow - 1) {
          delta = Math.max(delta, pr.bottom - hideBelow + 8);
        }
      }
      if (delta > 0) {
        const before = scroller.scrollTop;
        scroller.scrollTop = before + delta;
        const bodyEl = document.getElementById("fullBody");
        if (bodyEl && bodyEl !== scroller) bodyEl.scrollTop += delta;
        if (Math.abs((scroller.scrollTop) - before) < 1) {
          // 面板没能滚动时，用 scrollBy 再试一次
          if (typeof scroller.scrollBy === "function") scroller.scrollBy(0, delta);
        }
      }
      try {
        scroller.dataset.dossierAdjust = String(Math.round(delta));
        scroller.dataset.dossierScrollTop = String(Math.round(scroller.scrollTop || 0));
        scroller.dataset.dossierScrollMax = String(Math.round(Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0))));
      } catch (err) {}
    };
    try { liveTitle.scrollIntoView({ behavior: "auto", block: "start" }); } catch (err) {}
    adjust();
    requestAnimationFrame(function () { requestAnimationFrame(adjust); });
    setTimeout(adjust, 50);
    setTimeout(adjust, 200);
  }
  function onDossierNavClick(e) {
    const dossierNav = e.target && e.target.closest && e.target.closest(".full-nav a[href^='#f-']");
    if (!dossierNav) return false;
    const href = dossierNav.getAttribute("href") || "";
    const panel = document.getElementById("report-panel");
    const target = (panel && href && panel.querySelector(href)) || (href && document.querySelector(href));
    if (!target || !panel || panel.hidden) return false;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.stopPropagation) e.stopPropagation();
    try { history.replaceState(null, "", href); } catch (err) {}
    scrollDossierTarget(target);
    return true;
  }
  document.addEventListener("click", onDossierNavClick, true);
  window.addEventListener("hashchange", function () {
    const panel = document.getElementById("report-panel");
    if (!panel || panel.hidden) return;
    if (!/^#f-/.test(location.hash || "")) return;
    const target = panel.querySelector(location.hash);
    if (target) scrollDossierTarget(target);
  });
  function switchToReportView(scrollSelector) {
    mapClosePanel(false);
    document.body.classList.remove("mode-map");
    syncNarrowTopOffset();
    if (mapViewEl) mapViewEl.hidden = true;
    if (reportPanelEl) {
      reportPanelEl.hidden = false;
      reportPanelEl.classList.remove("revealed");
      requestAnimationFrame(function () { syncDossierNavOffset(); });
      // 档案真正显示后（而不是显示前）再量一次顶栏底边，并收起窄屏提示条
      resyncAfterReportToggle();
    }
    if (fullBodyEl && fullBodyEl.innerHTML.trim()) {
      fullBodyEl.classList.remove("revealed");
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (reportPanelEl) reportPanelEl.classList.add("revealed");
          fullBodyEl.classList.add("revealed");
        });
      });
    }
    if (scrollSelector) {
      requestAnimationFrame(() => {
        const target = resolveDossierTarget(scrollSelector);
        if (target) {
          // 若从立场节点跳转，自动把 03 段论据 Tab 切到该立场
          const stCol = target.getAttribute && target.getAttribute("data-st-col");
          if (stCol && fullBodyEl) {
            const tab = fullBodyEl.querySelector(`.tab-btn[data-st="${stCol}"]`);
            if (tab) tab.click();
          }
          scrollDossierTarget(target);
          target.setAttribute("tabindex", "-1");
          target.classList.add("map-jump-flash");
          target.focus({ preventScroll: true });
          setTimeout(() => target.classList.remove("map-jump-flash"), 900);
        }
      });
    } else if (reportPanelEl) {
      requestAnimationFrame(() => reportPanelEl.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
    if (typeof syncDiscussBubble === "function") syncDiscussBubble();
  }
  function switchToMapView() {
    if (reportPanelEl) reportPanelEl.hidden = true;
    if (mapViewEl) mapViewEl.hidden = false;
    document.body.classList.add("mode-map");
    // 关掉档案后恢复窄屏提示条，并重新对齐一次
    resyncAfterReportToggle();
    clearArchiveHash();
    mapLayout(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (typeof syncDiscussBubble === "function") syncDiscussBubble();
  }

  function mapClearNodes() {
    if (!mapCanvasEl) return;
    mapCanvasEl.querySelectorAll(".m-node,.m-wire-tag").forEach((el) => el.remove());
    if (mapWiresEl) mapWiresEl.innerHTML = "";
    mapState.wireTags = [];
  }

  /**
   * 进入加载态或 409/报错空态时清掉上一题残留：
   * 画布浮标、新手指引、左栏统计与共识。调用点：
   * setReportLoading(true)、showMapSkeleton、showMapUnsupported、
   * renderMapView 的 isUnavailable 分支。
   */
  function resetVisibleAnalysisChrome(mode) {
    const empty = mode !== "loading";
    const check = document.getElementById("u-badge-check");
    const more = document.getElementById("u-badge-more");
    if (check) check.hidden = true;
    if (more) more.hidden = true;
    const guide = document.getElementById("u-guide");
    if (guide && guide.parentNode) guide.parentNode.removeChild(guide);
    if (typeof teardownOnboardingDom === "function") teardownOnboardingDom();
    else {
      const onb = document.getElementById("u-onboarding");
      if (onb && onb.parentNode) onb.parentNode.removeChild(onb);
      document.body.classList.remove("is-onboarding");
    }
    setKickerText(empty ? "暂未生成地图" : "正在生成地图");
    const cons = document.getElementById("inquiry-cons");
    const consList = document.getElementById("inquiry-cons-list");
    if (cons) {
      cons.hidden = true;
      cons.innerHTML = "";
      cons.classList.remove("open");
    }
    if (consList) {
      consList.hidden = true;
      consList.innerHTML = "";
      consList.classList.remove("open");
    }
    const meta = document.getElementById("inquiry-meta");
    if (meta) {
      meta.innerHTML = "";
      meta.hidden = true;
    }
    const scene = document.getElementById("inquiry-scene");
    if (scene) {
      scene.hidden = true;
      scene.textContent = "";
    }
    const cta = document.getElementById("inquiry-cta");
    if (cta) cta.hidden = true;
    const path = document.getElementById("inquiry-path");
    if (path) path.innerHTML = "";
    const foot = document.getElementById("inquiry-foot");
    if (foot) foot.innerHTML = "";
    const note = document.getElementById("inquiry-note");
    if (note) {
      note.textContent = "";
      note.hidden = true;
    }
    document.body.classList.remove("has-result");
    const stats = document.getElementById("inquiry-stats");
    if (stats) {
      if (empty) {
        stats.innerHTML = "";
        stats.hidden = true;
      } else {
        stats.hidden = false;
        stats.innerHTML =
          `<div class="stat"><span class="n">—</span><span class="u">派立场</span></div>` +
          `<div class="stat"><span class="n">—</span><span class="u">处分歧</span></div>` +
          `<div class="stat"><span class="n">—</span><span class="u">暂无已核依据</span></div>`;
      }
    }
    mapClearNodes();
  }
  function showMapSkeleton(query) {
    if (!mapViewEl) return;
    mapClosePanel(false);
    document.body.classList.add("mode-map");
    if (reportStatusEl) reportStatusEl.hidden = true;
    if (reportPanelEl) reportPanelEl.hidden = true;
    mapViewEl.hidden = false;
    resetVisibleAnalysisChrome("loading");
    mapState.positions = [];
    mapState.cruxes = [];
    mapState.edges = [];
    mapState.visualOrder = [];
    mapState.byId = {};
    if (mapSummaryEl) mapSummaryEl.innerHTML = `<span>正在解析「<b>${esc(query || "")}</b>」的结构…</span>`;
    if (mapLegendEl) mapLegendEl.style.display = "none";
    if (mapConsEl) mapConsEl.hidden = true;
    if (mapRlPosEl) mapRlPosEl.hidden = true;
    if (mapRlCruxEl) mapRlCruxEl.hidden = true;
    if (mapReadoutEl) mapReadoutEl.textContent = "加载中…";
    if (mapBarEl) mapBarEl.style.display = "none";
    if (mapCanvasEl) mapCanvasEl.style.height = "auto";
    if (mapPlaceholderEl) {
      mapPlaceholderEl.hidden = false;
      mapPlaceholderEl.innerHTML = `<div>正在提取立场与关键分歧，生成调查地图…</div>
        <div class="m-skel-row"><div class="m-skel-box"></div><div class="m-skel-box"></div><div class="m-skel-box"></div></div>`;
    }
  }
  function showMapUnsupported(query, topics) {
    if (!mapViewEl) return;
    mapClosePanel(false);
    document.body.classList.add("mode-map");
    if (reportPanelEl) reportPanelEl.hidden = true;
    mapViewEl.hidden = false;
    resetVisibleAnalysisChrome("empty");
    mapState.positions = [];
    mapState.cruxes = [];
    mapState.edges = [];
    mapState.visualOrder = [];
    mapState.byId = {};
    if (mapSummaryEl) mapSummaryEl.innerHTML = `<span>演示版未收录该话题</span>`;
    if (mapLegendEl) mapLegendEl.style.display = "none";
    if (mapConsEl) mapConsEl.hidden = true;
    if (mapRlPosEl) mapRlPosEl.hidden = true;
    if (mapRlCruxEl) mapRlCruxEl.hidden = true;
    if (mapReadoutEl) mapReadoutEl.textContent = "未收录";
    if (mapBarEl) mapBarEl.style.display = "none";
    if (mapCanvasEl) mapCanvasEl.style.height = "auto";
    if (mapPlaceholderEl) {
      mapPlaceholderEl.hidden = false;
      mapPlaceholderEl.innerHTML = `<p><b>演示版暂仅支持以下预设话题</b></p>
        <p style="margin-top:6px">当前环境是本地演示数据，不能把已收录话题的分析结果套到「${esc(query || "")}」上。</p>
        <div class="example-chips">${topics.map((t) => `<button type="button" class="chip" data-q="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;
    }
  }

  function mapPermute(arr) {
    if (arr.length <= 1) return [arr];
    const out = [];
    arr.forEach((v, i) => {
      mapPermute(arr.slice(0, i).concat(arr.slice(i + 1))).forEach((r) => out.push([v].concat(r)));
    });
    return out;
  }
  function mapBuildGraph(positionsList, sortedCruxes, verdictList) {
    const claimOwner = new Map();
    const positions = (positionsList || []).map((p, idx) => {
      const cnt = {};
      (p.claims || []).forEach((cl) => {
        if (cl && cl.layer) cnt[cl.layer] = (cnt[cl.layer] || 0) + 1;
        if (cl && cl.id) claimOwner.set(cl.id, idx);
      });
      let mainLayer = null;
      let bestCnt = -1;
      for (const L of LAYER_ORDER) {
        if ((cnt[L] || 0) > bestCnt) {
          bestCnt = cnt[L] || 0;
          mainLayer = bestCnt > 0 ? L : mainLayer;
        }
      }
      return { kind: "pos", id: `P_${idx}`, letter: String(p.id || String.fromCharCode(65 + idx)), origIdx: idx, raw: p, mainLayer, links: [] };
    });

    const cruxes = (sortedCruxes || []).map((c, idx) => {
      const v = c && c.verdict ? c.verdict : {};
      const checkable = Object.prototype.hasOwnProperty.call(VERDICT_TEXT, v.label || "")
        || Boolean(c && c.verdict_ref && String(c.verdict_ref).trim())
        || Boolean(typeof v.basis_text === "string" && v.basis_text.trim());
      const bar = checkable ? mapFindVerdictBar(c, verdictList) : null;
      return { kind: "crux", id: `X_${idx}`, no: idx + 1, origIdx: idx, raw: c, checkable, bar, derivedByLayer: false, links: [] };
    });

    const edges = [];
    const byLetter = new Map(positions.map((p) => [p.letter.toUpperCase(), p]));

    cruxes.forEach((x) => {
      const c = x.raw;
      const hitsByPos = new Map();
      const api = consistencyApi();
      const rawPositions = positions.map((p) => p.raw);
      const participantIds = api && typeof api.participantsOf === "function"
        ? api.participantsOf(c, rawPositions)
        : (Array.isArray(c.participants) ? c.participants.slice() : []);
      const participantSet = new Set(participantIds);
      // 只按 claim_ids 归属连线；不再用 dispute_lines.side 或同层规则补方。
      if (Array.isArray(c.claim_ids) && c.claim_ids.length) {
        c.claim_ids.forEach((cid) => {
          const pIdx = claimOwner.get(cid);
          if (pIdx === undefined) return;
          const p = positions[pIdx];
          if (participantSet.size && !participantSet.has(p.letter) && !participantSet.has(p.raw && p.raw.id)) return;
          const cl = (p.raw.claims || []).find((k) => k && k.id === cid);
          if (!hitsByPos.has(p.id)) hitsByPos.set(p.id, []);
          if (cl) hitsByPos.get(p.id).push(cl);
        });
      }
      if (hitsByPos.size === 0 && participantSet.size) {
        positions.forEach((p) => {
          const pid = (p.raw && p.raw.id) || p.letter;
          if (!participantSet.has(pid) && !participantSet.has(p.letter)) return;
          if (!hitsByPos.has(p.id)) hitsByPos.set(p.id, []);
        });
      }

      let entries = [...hitsByPos.entries()];
      if (c.relation_kind === "one_sided" && entries.length > 1) {
        entries = entries.slice(0, 1);
      }
      entries.forEach(([pid, hits]) => {
        const p = positions.find((k) => k.id === pid);
        if (!p) return;
        const e = { p: p.id, x: x.id, hits, major: true };
        edges.push(e);
        p.links.push(e);
        x.links.push(e);
      });
    });

    const byId = {};
    positions.concat(cruxes).forEach((n) => { byId[n.id] = n; });

    function evalOrder(order) {
      const px = {};
      order.forEach((p, i) => { px[p.id] = i; });
      const cx = {};
      cruxes.forEach((x) => {
        const ps = x.links.map((e) => px[e.p]).filter((v) => v !== undefined);
        cx[x.id] = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0;
      });
      let cross = 0;
      let len = 0;
      for (let i = 0; i < edges.length; i++) {
        const a = edges[i];
        len += Math.abs(px[a.p] - cx[a.x]);
        for (let j = i + 1; j < edges.length; j++) {
          const b = edges[j];
          if ((px[a.p] - px[b.p]) * (cx[a.x] - cx[b.x]) < 0) cross += 1;
        }
      }
      let tie = 0;
      cruxes.forEach((x) => { if (x.checkable) tie += cx[x.id] * 0.01; });
      order.forEach((p, i) => { tie += i * (p.letter.charCodeAt(0) % 32) * 0.0001; });
      return cross * 100 + len + tie;
    }

    const posOrder = positions.length > 1 && positions.length <= 7
      ? mapPermute(positions).sort((a, b) => evalOrder(a) - evalOrder(b))[0]
      : positions.slice();
    posOrder.forEach((p, i) => { p.slot = i; });
    cruxes.forEach((x, idx) => {
      const s = x.links.map((e) => byId[e.p].slot);
      x.slot = s.length ? s.reduce((a, b) => a + b, 0) / s.length : idx;
    });
    const visualOrder = posOrder.concat(cruxes).slice().sort((a, b) => a.slot - b.slot || (a.kind === "pos" ? -1 : 1));
    return { positions, cruxes, edges, byId, posOrder, visualOrder };
  }

  function renderMapView(S, ctx) {
    if (!mapViewEl) return;
    const tStart = performance.now();
    mapClosePanel(false);
    document.body.classList.add("mode-map");
    if (reportPanelEl) reportPanelEl.hidden = true;
    mapViewEl.hidden = false;
    mapClearNodes();

    const { isUnavailable, positionsList, sortedCruxes, consensusList, verdictList } = ctx;
    mapState.lastS = S;
    mapState.positionsList = positionsList || [];
    mapState.sortedCruxes = sortedCruxes || [];
    mapState.seen = new Set();
    mapState.currentId = null;
    mapState.expandLevel = "overview";
    mapState.fromPreset = Boolean(ctx.fromPreset);
    mapState.snapshot = ctx.snapshot || null;
    hideWaitChrome();

    if (isUnavailable) {
      resetVisibleAnalysisChrome("empty");
      if (mapSummaryEl) mapSummaryEl.innerHTML = `<span>当前无法生成结构图</span>`;
      if (mapLegendEl) mapLegendEl.style.display = "none";
      if (mapConsEl) mapConsEl.hidden = true;
      if (mapRlPosEl) mapRlPosEl.hidden = true;
      if (mapRlCruxEl) mapRlCruxEl.hidden = true;
      if (mapReadoutEl) mapReadoutEl.textContent = "解析失败";
      if (mapBarEl) mapBarEl.style.display = "none";
      if (mapCanvasEl) mapCanvasEl.style.height = "auto";
      if (mapPlaceholderEl) {
        mapPlaceholderEl.hidden = false;
        mapPlaceholderEl.innerHTML = `<p><b>实时解析未成功，且本地题库暂无该问题预生成结果</b></p>
          <p style="margin-top:8px"><button type="button" class="m-btn accent" id="map-retry-btn">重试本次分析</button></p>`;
        const rb = document.getElementById("map-retry-btn");
        if (rb) rb.onclick = () => runAnalysis((S && S.topic && S.topic.query) || (searchInput && searchInput.value) || "");
      }
      return;
    }

    const g = mapBuildGraph(positionsList, sortedCruxes, verdictList);
    attachMyViewsToGraph(g);
    mapState.positions = g.positions;
    mapState.mineFallback = g.mineFallback || [];
    mapState.cruxes = g.cruxes;
    mapState.edges = g.edges;
    mapState.byId = g.byId;
    mapState.posOrder = g.posOrder;
    mapState.visualOrder = g.visualOrder;
    mapState.firstCheck = g.cruxes.find((x) => x.checkable) || g.visualOrder[0] || null;

    const nPos = g.positions.length;
    const nCrux = g.cruxes.length;
    const nObserved = g.cruxes.filter((x) => x.raw && x.raw.relation_kind === "one_sided").length;
    const nMisaligned = g.cruxes.filter((x) => x.raw && (x.raw.relation_kind === "false_opposition" || x.raw.relation_kind === "unresolved")).length;
    const nReal = nCrux - nObserved - nMisaligned;
    if (nReal < 0 || nReal + nObserved + nMisaligned !== nCrux) {
      console.error("[map] 分歧计数不自洽", { nCrux, nReal, nObserved, nMisaligned });
    }
    const nCheck = g.cruxes.filter((x) => x.checkable).length;
    if (mapSummaryEl) {
      const realText = nReal > 0 ? `（<b>${nReal}</b> 处两方对撞）` : `（本次材料里没有两方对撞）`;
      mapSummaryEl.innerHTML = `<span><b>${nPos}</b> 派立场</span><span class="sep">·</span><span><b>${nCrux}</b> 处分歧${realText}</span><span class="sep">·</span>` +
        (nCheck > 0
          ? `<span><b class="ok">${nCheck}</b> 处可直接核对</span>`
          : `<span>暂无已核依据</span>`);
    }
    if (mapLegendEl) mapLegendEl.style.display = "";

    // 顶层共识横带：有无条目都全部展示，放不下时只在带内缩放
    renderMapConsBand(consensusList);

    if (mapRlPosEl) mapRlPosEl.innerHTML = `<b>立场</b><span>· ${nPos} 派</span>`;
    if (mapRlCruxEl) mapRlCruxEl.innerHTML = `<b>分歧</b><span>· ${nCrux} 处</span>` + (nReal > 0 ? `<span class="rl-sub">· ${nReal} 处两方对撞</span>` : "");

    // 空态（如 positions 和 cruxes 均为空）
    updateInquiry(S, ctx);
    if (g.visualOrder.length === 0) {
      if (mapRlPosEl) mapRlPosEl.hidden = true;
      if (mapRlCruxEl) mapRlCruxEl.hidden = true;
      if (mapCanvasEl) mapCanvasEl.style.height = "auto";
      if (mapPlaceholderEl) {
        mapPlaceholderEl.hidden = false;
        mapPlaceholderEl.innerHTML = `<p><b>未见明显对立，暂无分歧提炼</b></p><p style="margin-top:6px">可点击下方「展开全部内容」查看本次选取的原始材料。</p>`;
      }
      if (mapBarEl) mapBarEl.style.display = "";
      if (mapSeenNEl) mapSeenNEl.textContent = "0";
      if (mapTotalNEl) mapTotalNEl.textContent = "0";
      if (mapTicksEl) mapTicksEl.innerHTML = "";
      mapUpdateGuide();
      return;
    }

    updateInquiry(S, ctx);
    if (mapPlaceholderEl) mapPlaceholderEl.hidden = true;
    if (mapBarEl) mapBarEl.style.display = "";
    if (mapCtaEl) mapCtaEl.style.display = "";
    if (mapDoneNoteEl) mapDoneNoteEl.classList.remove("show");
    if (mapSeenNEl) mapSeenNEl.textContent = "0";
    if (mapTotalNEl) mapTotalNEl.textContent = String(g.visualOrder.length);
    if (mapTicksEl) {
      mapTicksEl.classList.remove("all-done");
      mapTicksEl.innerHTML = g.visualOrder.map((n) => `<i data-id="${n.id}"></i>`).join("");
    }

    // 渲染节点 DOM
    bindMapLayoutReset();
    g.visualOrder.forEach((n) => { mountMapNode(n); });
    paintMySupportMarks();

    // 连线中点线索胶囊
    mapState.wireTags = g.edges.map((e) => {
      const el = document.createElement("div");
      el.className = "m-wire-tag";
      const hitsN = Math.max(1, (e.hits && e.hits.length) || 1);
      el.textContent = e.major ? `${hitsN} 条相关主张` : `${hitsN} 条牵连`;
      el.dataset.p = e.p;
      el.dataset.x = e.x;
      mapCanvasEl.insertBefore(el, mapHintEl);
      return el;
    });

    mapSetReadout(null);
    mapUpdateGuide();

    // 数据与首屏绘制先完成，开场动画在就绪后播放，不计入加载阻塞
    if (mapCanvasEl) mapCanvasEl.classList.remove("boot");
    mapLayout(false);
    void mapCanvasEl.offsetWidth;
    mapDrawWires();
    mapViewEl.setAttribute("data-render-ms", String(Math.round(performance.now() - tStart)));
    playMapReveal();
  }

  if (mpCloseBtn) mpCloseBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    mapClosePanel(true);
  });
  if (mapPanelEl) {
    mapPanelEl.addEventListener("click", (e) => {
      if (!document.body.classList.contains("is-panel-full")) return;
      if (e.target === mapPanelEl) applyPanelExpand(false, true);
    });
  }
  if (mapScrimEl) mapScrimEl.addEventListener("click", () => mapClosePanel(true));
  if (mapExpandBtn) mapExpandBtn.addEventListener("click", () => {
    if (!mapState.cruxes.length) {
      switchToReportView();
      return;
    }
    mapState.expandLevel = mapState.expandLevel === "expanded" ? "overview" : "expanded";
    if (mapState.expandLevel === "overview" && mapState.panelOpen) mapClosePanel(false);
    mapLayout(true);
    updateInquiry(mapState.lastS || {}, {
      positionsList: mapState.positionsList,
      sortedCruxes: mapState.sortedCruxes,
      consensusList: (mapState.lastS && mapState.lastS.consensus) || [],
      fromPreset: mapState.fromPreset,
      snapshot: mapState.snapshot
    });
  });
  if (btnBackMap) btnBackMap.addEventListener("click", () => switchToMapView());
  if (btnCloseReport) btnCloseReport.addEventListener("click", () => switchToMapView());
  /* #map-dock retired; discuss entry is #u-discuss-bubble */
  const archiveBtn = document.getElementById("inquiry-archive");
  if (archiveBtn && !archiveBtn.dataset.bound) {
    archiveBtn.dataset.bound = "1";
    archiveBtn.addEventListener("click", () => switchToReportView());
  }
  if (mapGuideBtn) {
    mapGuideBtn.addEventListener("click", () => {
      if (!mapState.visualOrder.length) return;
      const target = (mapState.seen.size === 0 && mapState.firstCheck)
        ? mapState.firstCheck
        : (mapState.seen.size < mapState.visualOrder.length
          ? mapNextUnseen(mapState.currentId || (mapState.firstCheck && mapState.firstCheck.id))
          : mapState.firstCheck);
      if (!target) return;
      if (target.kind === "crux") mapState.expandLevel = "expanded";
      mapOpenNode(target.id);
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (isMyViewSheetOpen()) {
      e.preventDefault();
      closeMyViewSheet();
      return;
    }
    if (!mapState.panelOpen) return;
    if (document.body.classList.contains("is-panel-full")) {
      applyPanelExpand(false, true);
      e.preventDefault();
      return;
    }
    mapClosePanel(true);
  });
  window.addEventListener("resize", () => {
    if (mapViewEl && !mapViewEl.hidden) mapLayoutSoon();
  });


  const MY_VIEWS_KEY = "u_my_views_v1";
  const MAP_LAYOUT_KEY = "u_map_layout_v1";
  const myViewEls = { sheet: null, title: null, kicker: null, body: null, foot: null, close: null };
  let myViewStep = "write";
  let myViewDraft = { stance: "", evidence: "" };
  let myViewPlacement = null;
  let myViewSuggest = null;
  let myViewBusy = false;
  let myViewReviewId = "";
  let mapCardDidDrag = false;

  function loadMyViewsAll() {
    try {
      const raw = window.localStorage.getItem(MY_VIEWS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    } catch (err) {
      return {};
    }
  }
  function saveMyViewsAll(all) {
    try {
      window.localStorage.setItem(MY_VIEWS_KEY, JSON.stringify(all));
    } catch (err) { /* ignore quota */ }
  }
  function myViewsForTopic(topic) {
    const key = String(topic || "").trim();
    if (!key) return [];
    const all = loadMyViewsAll();
    const list = all[key];
    return Array.isArray(list) ? list.filter((v) => v && !v.withdrawn) : [];
  }
  function upsertMyView(topic, rec) {
    const key = String(topic || "").trim();
    if (!key || !rec) return;
    const all = loadMyViewsAll();
    const list = Array.isArray(all[key]) ? all[key].slice() : [];
    const idx = list.findIndex((v) => v && v.id === rec.id);
    if (idx >= 0) list[idx] = rec;
    else list.push(rec);
    all[key] = list;
    saveMyViewsAll(all);
  }
  function withdrawMyView(topic, id) {
    const key = String(topic || "").trim();
    const all = loadMyViewsAll();
    const list = Array.isArray(all[key]) ? all[key] : [];
    all[key] = list.map((v) => (v && v.id === id ? Object.assign({}, v, { withdrawn: true }) : v));
    saveMyViewsAll(all);
  }
  function loadMapLayoutAll() {
    try {
      const raw = window.localStorage.getItem(MAP_LAYOUT_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    } catch (err) {
      return {};
    }
  }
  function loadMapLayout(topic) {
    const key = String(topic || "").trim();
    if (!key) return {};
    const all = loadMapLayoutAll();
    const rec = all[key];
    return rec && typeof rec === "object" && !Array.isArray(rec) ? rec : {};
  }
  function saveMapLayout(topic, layout) {
    const key = String(topic || "").trim();
    if (!key) return;
    const all = loadMapLayoutAll();
    if (!layout || !Object.keys(layout).length) delete all[key];
    else all[key] = layout;
    try {
      window.localStorage.setItem(MAP_LAYOUT_KEY, JSON.stringify(all));
    } catch (err) { /* ignore quota */ }
  }
  function clearMapLayout(topic) {
    saveMapLayout(topic, null);
  }
  function snapshotMapLayout() {
    const topic = currentTopicQuery();
    if (!topic) return;
    const layout = {};
    (mapState.positions || []).concat(mapState.cruxes || []).forEach(function (n) {
      if (!n || !n.id || !n.box) return;
      layout[n.id] = { left: n.box.left, top: n.box.top };
    });
    saveMapLayout(topic, layout);
    updateMapLayoutReset();
  }
  function hasCustomMapLayout() {
    const layout = loadMapLayout(currentTopicQuery());
    return Boolean(layout && Object.keys(layout).length);
  }
  function updateMapLayoutReset() {
    const btn = document.getElementById("map-layout-reset");
    if (!btn) return;
    const show = hasCustomMapLayout() && mapViewEl && !mapViewEl.hidden;
    btn.hidden = !show;
  }
  function resetMapLayoutToDefault() {
    clearMapLayout(currentTopicQuery());
    mapState.forceDefaultLayout = true;
    mapLayout(true);
    mapState.forceDefaultLayout = false;
    updateMapLayoutReset();
  }
  function bindMapLayoutReset() {
    const btn = document.getElementById("map-layout-reset");
    if (!btn || btn.dataset.bound === "1") return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      resetMapLayoutToDefault();
    });
  }

  function isMyViewSheetOpen() {
    const el = myViewEls.sheet || document.getElementById("u-view-sheet");
    return Boolean(el && !el.hidden && el.getAttribute("data-open") === "1");
  }
  function bindMyViewSheet() {
    myViewEls.sheet = document.getElementById("u-view-sheet");
    myViewEls.title = document.getElementById("u-view-title");
    myViewEls.kicker = document.getElementById("u-view-kicker");
    myViewEls.body = document.getElementById("u-view-body");
    myViewEls.foot = document.getElementById("u-view-foot");
    myViewEls.close = document.getElementById("u-view-close");
    if (myViewEls.close && !myViewEls.close.dataset.bound) {
      myViewEls.close.dataset.bound = "1";
      myViewEls.close.addEventListener("click", function () { closeMyViewSheet(); });
    }
  }
  function setMyViewSheetOpen(open) {
    bindMyViewSheet();
    const el = myViewEls.sheet;
    if (!el) return;
    const uApp = document.getElementById("u-app");
    if (open) {
      if (typeof closeConsAll === "function") closeConsAll();
      if (mapState.panelOpen) mapClosePanel(true);
      el.hidden = false;
      el.setAttribute("data-open", "1");
      document.body.classList.add("is-view-sheet");
      if (uApp) uApp.classList.add("is-view-sheet");
    } else {
      el.hidden = true;
      el.removeAttribute("data-open");
      document.body.classList.remove("is-view-sheet");
      if (uApp) uApp.classList.remove("is-view-sheet");
    }
    if (mapViewEl && !mapViewEl.hidden) mapLayout(false);
  }
  function closeMyViewSheet(skipLayout) {
    myViewStep = "write";
    myViewReviewId = "";
    setJudgeBusy(null, false);
    const el = myViewEls.sheet || document.getElementById("u-view-sheet");
    if (!el) return;
    const wasOpen = el.getAttribute("data-open") === "1";
    el.hidden = true;
    el.removeAttribute("data-open");
    document.body.classList.remove("is-view-sheet");
    const uApp = document.getElementById("u-app");
    if (uApp) uApp.classList.remove("is-view-sheet");
    if (wasOpen && !skipLayout && mapViewEl && !mapViewEl.hidden) mapLayout(false);
  }
  function mapPayloadForPlace() {
    const list = mapState.positionsList || [];
    return {
      question: currentTopicQuery(),
      positions: list.map(function (p) {
        return {
          id: p.id,
          label: p.label || "",
          steelman: p.steelman || "",
          claims: (p.claims || []).slice(0, 10).map(function (c, i) {
            return { id: c.id || (p.id + "-c" + i), text: c.text || "", layer: c.layer || "" };
          })
        };
      }),
      cruxes: (mapState.sortedCruxes || []).slice(0, 12).map(function (c) {
        return { question: c.question || "", layer: c.layer || "", claim_ids: c.claim_ids || [] };
      })
    };
  }
  function kindLabel(kind) {
    if (kind === "support") return "给已有立场补依据";
    if (kind === "near") return "靠近已有立场";
    return "一条新的本地立场";
  }
  function layerName(code) {
    return layerFaceLabel(code);
  }
  function layerChipHtml(code, extraClass, opts) {
    if (!LAYER_TIP[code]) {
      const label = layerFaceLabel(code);
      return label ? '<span class="u-kind">' + esc(label) + "</span>" : "";
    }
    return layerTipHtml(code, extraClass, opts);
  }
  function positionOptionHtml(selected) {
    return (mapState.positionsList || []).map(function (p) {
      const sel = p.id === selected ? " selected" : "";
      return '<option value="' + esc(p.id) + '"' + sel + ">立场 " + esc(p.id) + " " + esc(p.label || "") + "</option>";
    }).join("");
  }
  function openMyViewSheet() {
    bindMyViewSheet();
    if (!currentTopicQuery() || !mapState.positionsList || !mapState.positionsList.length) {
      bindMyViewSheet();
      if (myViewEls.title) myViewEls.title.textContent = "先打开一张地图";
      if (myViewEls.kicker) myViewEls.kicker.textContent = "表达我的看法";
      if (myViewEls.body) myViewEls.body.innerHTML = "<p class=\"u-view-lead\">先在左边选一道题、看完结构地图，再写下你的看法。看法只会留在这台电脑上的这张图里。</p>";
      if (myViewEls.foot) myViewEls.foot.innerHTML = "<button type=\"button\" class=\"btn\" id=\"u-view-cancel\">关闭</button>";
      const c = document.getElementById("u-view-cancel");
      if (c) c.onclick = function () { closeMyViewSheet(); };
      setMyViewSheetOpen(true);
      return;
    }
    myViewStep = "write";
    myViewReviewId = "";
    myViewSuggest = null;
    renderMyViewWrite();
    setMyViewSheetOpen(true);
    const ta = document.getElementById("u-view-stance");
    if (ta) {
      try { ta.focus(); } catch (err) {}
    }
  }
  function renderMyViewWrite() {
    bindMyViewSheet();
    const topic = currentTopicQuery();
    const saved = myViewsForTopic(topic);
    if (myViewEls.kicker) myViewEls.kicker.textContent = "表达我的看法";
    if (myViewEls.title) myViewEls.title.textContent = "写下你的观点";
    const savedHtml = saved.length
      ? "<p class=\"u-view-sec\">已留在这张本地地图上的看法</p><ul class=\"u-view-saved\">" +
        saved.map(function (v) {
          return "<li><div><b>" + esc(v.my_label || v.my_summary || v.extracted || "我的看法") + "</b><span>" + esc(kindLabel(v.kind)) + "</span></div>" +
            "<button type=\"button\" data-withdraw=\"" + esc(v.id) + "\">撤回</button></li>";
        }).join("") + "</ul>"
      : "";
    if (myViewEls.body) {
      myViewEls.body.innerHTML = savedHtml +
        "<p class=\"u-view-lead\">不必一次写全。先写下你的观点；有依据就补上。若只有观点，系统会先从当前材料里找出候选依据，由你勾选确认。</p>" +
        "<label class=\"u-view-field\"><span>我的观点</span><textarea id=\"u-view-stance\" rows=\"4\">" + esc(myViewDraft.stance) + "</textarea></label>" +
        "<label class=\"u-view-field\"><span>依据（可选）</span><textarea id=\"u-view-evidence\" rows=\"3\">" + esc(myViewDraft.evidence) + "</textarea></label>" +
        "<p class=\"u-view-error\" id=\"u-view-error\" hidden></p>";
    }
    if (myViewEls.foot) {
      myViewEls.foot.innerHTML =
        "<button type=\"button\" class=\"btn\" id=\"u-view-cancel\">取消</button>" +
        "<button type=\"button\" class=\"btn primary\" id=\"u-view-judge\">请系统先判断</button>";
    }
    const cancel = document.getElementById("u-view-cancel");
    if (cancel) cancel.onclick = function () { closeMyViewSheet(); };
    const judge = document.getElementById("u-view-judge");
    if (judge) judge.onclick = function () { submitMyViewJudge({}); };
    if (myViewEls.body) {
      myViewEls.body.querySelectorAll("[data-withdraw]").forEach(function (btn) {
        btn.onclick = function () {
          withdrawMyView(topic, btn.getAttribute("data-withdraw"));
          refreshMyViewsOnMap();
          renderMyViewWrite();
        };
      });
    }
  }
  function readWriteFields() {
    const st = document.getElementById("u-view-stance");
    const ev = document.getElementById("u-view-evidence");
    if (st) myViewDraft.stance = st.value;
    if (ev) myViewDraft.evidence = ev.value;
  }
  function showMyViewError(msg) {
    const el = document.getElementById("u-view-error");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.textContent = msg;
  }
  function setJudgeBusy(btn, on, label) {
    const el = btn || document.getElementById("u-view-judge") || document.getElementById("u-view-ev-go") || document.getElementById("u-view-ev-skip");
    if (!el) return;
    el.classList.toggle("is-judging", Boolean(on));
    el.disabled = Boolean(on);
    if (on) el.textContent = label || "正在判断";
    else if (label) el.textContent = label;
  }
  function waitMin(started, ms) {
    const left = Math.max(0, (ms || 800) - (Date.now() - started));
    return new Promise(function (resolve) { setTimeout(resolve, left); });
  }
  async function submitMyViewJudge(opts) {
    if (myViewBusy) return;
    const options = opts || {};
    if (!options.keepDraft) readWriteFields();
    if (!textTrim(myViewDraft.stance) && !textTrim(myViewDraft.evidence) && !(options.selected && options.selected.length)) {
      showMyViewError("请先写下观点或依据。");
      return;
    }
    showMyViewError("");
    const judgeBtn = options.btn || document.getElementById("u-view-judge");
    const idleLabel = options.idleLabel || "请系统先判断";
    setJudgeBusy(judgeBtn, true, "正在判断");
    myViewBusy = true;
    const started = Date.now();
    try {
      const payload = Object.assign(mapPayloadForPlace(), {
        stance: myViewDraft.stance,
        evidence: myViewDraft.evidence,
        skip_evidence: Boolean(options.skip),
        needs_evidence_check: !options.skip && !(options.selected && options.selected.length),
        selected_evidence: options.selected || []
      });
      const data = await postJson("/api/place-view", payload);
      await waitMin(started, 800);
      if (data && data.needs_evidence && data.suggest) {
        myViewSuggest = data.suggest;
        myViewStep = "evidence";
        renderMyViewEvidence();
        return;
      }
      myViewPlacement = data && data.placement ? data.placement : null;
      if (!myViewPlacement) throw new Error("没有得到判断");
      myViewStep = "confirm";
      renderMyViewConfirm();
    } catch (err) {
      showMyViewError((err && err.message) || "判断失败，请再试一次。");
      setJudgeBusy(judgeBtn, false, idleLabel);
    } finally {
      myViewBusy = false;
    }
  }
  function textTrim(s) { return String(s || "").trim(); }
  function bindAutosizeTextarea(el) {
    if (!el) return;
    const fit = function () {
      el.style.height = "auto";
      el.style.height = Math.max(64, el.scrollHeight) + "px";
    };
    el.addEventListener("input", fit);
    fit();
  }
  function evidenceSourceLabel(c) {
    const rawId = String((c && c.position_id) || "");
    const idShown = (/^c\d+$/i.test(rawId) || !rawId) ? "" : rawId;
    const label = stripInternalIds((c && c.position_label) || "");
    if (label) return "来自立场 " + (idShown ? idShown + " " : "") + label;
    return "来自当前地图";
  }
  function extractedFieldHtml(value) {
    return "<label class=\"u-view-field\"><span>你真正要表达的是</span><textarea class=\"u-view-extracted\" id=\"u-view-extracted\" rows=\"2\" maxlength=\"200\">" + esc(value || "") + "</textarea></label>";
  }
  function renderMyViewEvidence() {
    bindMyViewSheet();
    const s = myViewSuggest || {};
    if (myViewEls.kicker) myViewEls.kicker.textContent = "先确认依据";
    if (myViewEls.title) myViewEls.title.textContent = "从现有材料里勾选";
    const cands = Array.isArray(s.candidates) ? s.candidates : [];
    const candHtml = cands.length
      ? "<ul class=\"u-view-cands\" id=\"u-view-cands\">" + cands.map(function (c) {
          const src = evidenceSourceLabel(c);
          return "<li><input type=\"checkbox\" data-cand=\"" + esc(c.id) + "\"><span><b>" + esc(stripInternalIds(c.text)) + "</b><small>" + esc(src) + (c.layer ? " · " + layerName(c.layer) : "") + "</small></span></li>";
        }).join("") + "</ul>"
      : "<p class=\"u-view-lead\">当前材料里没有找到可相关的候选依据。没有材料就不会编。</p>";
    if (myViewEls.body) {
      myViewEls.body.innerHTML =
        "<p class=\"u-view-lead\">" + esc(stripInternalIds(s.note || "你只写了观点，依据还不够。请从当前材料里勾选；没有的不会编造。")) + "</p>" +
        extractedFieldHtml(s.extracted) +
        candHtml +
        "<p class=\"u-view-error\" id=\"u-view-error\" hidden></p>";
    }
    if (myViewEls.foot) {
      myViewEls.foot.innerHTML =
        "<button type=\"button\" class=\"btn\" id=\"u-view-ev-back\">返回修改</button>" +
        "<button type=\"button\" class=\"btn\" id=\"u-view-ev-skip\">仍只用我的观点继续</button>" +
        (cands.length ? "<button type=\"button\" class=\"btn primary\" id=\"u-view-ev-go\">用勾选的依据继续</button>" : "");
    }
    bindAutosizeTextarea(document.getElementById("u-view-extracted"));
    function selectedEvidenceCount() {
      let n = 0;
      document.querySelectorAll("#u-view-cands [data-cand]").forEach(function (box) {
        if (box.checked) n += 1;
      });
      return n;
    }
    function syncEvGoState() {
      const goBtn = document.getElementById("u-view-ev-go");
      if (!goBtn) return;
      const any = selectedEvidenceCount() > 0;
      goBtn.disabled = !any;
      goBtn.setAttribute("aria-disabled", any ? "false" : "true");
    }
    myViewEls.body.querySelectorAll("#u-view-cands li").forEach(function (li) {
      const box = li.querySelector("input[type=\"checkbox\"]");
      if (!box) return;
      const sync = function () {
        li.classList.toggle("is-on", box.checked);
        syncEvGoState();
      };
      box.addEventListener("change", sync);
    });
    syncEvGoState();
    const back = document.getElementById("u-view-ev-back");
    if (back) back.onclick = function () {
      const ex = document.getElementById("u-view-extracted");
      if (ex && textTrim(ex.value)) myViewDraft.stance = ex.value.trim();
      myViewStep = "write";
      renderMyViewWrite();
    };
    const skip = document.getElementById("u-view-ev-skip");
    if (skip) skip.onclick = function () {
      const ex = document.getElementById("u-view-extracted");
      if (ex && textTrim(ex.value)) myViewDraft.stance = ex.value.trim();
      submitMyViewJudge({ skip: true, keepDraft: true, btn: skip, idleLabel: "仍只用我的观点继续" });
    };
    const go = document.getElementById("u-view-ev-go");
    if (go) go.onclick = function () {
      const ex = document.getElementById("u-view-extracted");
      if (ex && textTrim(ex.value)) myViewDraft.stance = ex.value.trim();
      const selected = [];
      document.querySelectorAll("#u-view-cands [data-cand]").forEach(function (box) {
        if (!box.checked) return;
        const hit = cands.find(function (c) { return c.id === box.getAttribute("data-cand"); });
        if (hit) selected.push(hit);
      });
      if (!selected.length) {
        showMyViewError("请先勾选至少一条依据，或选择「仍只用我的观点继续」。");
        return;
      }
      submitMyViewJudge({ selected: selected, keepDraft: true, btn: go, idleLabel: "用勾选的依据继续" });
    };
  }
  function renderMyViewConfirm() {
    bindMyViewSheet();
    const p = myViewPlacement || {};
    if (myViewEls.kicker) myViewEls.kicker.textContent = "请确认或改正";
    if (myViewEls.title) myViewEls.title.textContent = "系统是这样理解的";
    const layers = Array.isArray(p.layers) && p.layers.length ? p.layers : [];
    const conflicts = Array.isArray(p.conflicts) ? p.conflicts : [];
    const kind = p.kind || "new";
    const kinds = [
      { id: "near", t: "靠近已有立场", d: "结论和某一条已有立场方向相同，是站到这一边。" },
      { id: "support", t: "给已有立场补依据", d: "主要是补一条事实或取舍等，不必新造立场。" },
      { id: "new", t: "构成一条新立场", d: "和现有各条都不同，只留在你本地这张图上。" }
    ];
    const kindHtml = "<p class=\"u-view-sec\">这份看法更像哪一种</p><div class=\"u-view-kind\">" + kinds.map(function (k) {
      return "<label class=\"" + (kind === k.id ? "is-on" : "") + "\"><input type=\"radio\" name=\"u-view-kind\" value=\"" + k.id + "\"" + (kind === k.id ? " checked" : "") + "><span><b>" + k.t + "</b><small>" + k.d + "</small></span></label>";
    }).join("") + "</div>";
    const posHtml = "<label class=\"u-view-field\" id=\"u-view-pos-wrap\"" + (kind === "new" ? " hidden" : "") + "><span>对应哪一条已有立场</span><select id=\"u-view-pos\">" + positionOptionHtml(p.position_id) + "</select></label>";
    const layerHtml = "<p class=\"u-view-sec\">依据落在哪一层</p>" + (layers.length
      ? "<ul class=\"u-view-layers\" id=\"u-view-layers\">" + layers.map(function (c, i) {
          const opts = ["L1", "L2", "L3", "L4", "L5", "L6"].map(function (code) {
            return "<option value=\"" + code + "\"" + (c.layer === code ? " selected" : "") + ">" + layerName(code) + "</option>";
          }).join("");
          return "<li><select data-layer-i=\"" + i + "\">" + opts + "</select><span>" + esc(stripInternalIds(c.text)) + "</span></li>";
        }).join("") + "</ul>"
      : "<p class=\"u-view-lead\">这次没有拆出单独的依据，也可以直接确认。</p>");
    const confHtml = "<p class=\"u-view-sec\">会和哪些已有观点产生分歧</p>" + (conflicts.length
      ? "<ul class=\"u-view-conflicts\" id=\"u-view-conflicts\">" + conflicts.map(function (c) {
          const pos = (mapState.positionsList || []).find(function (x) { return x.id === c.id; });
          const label = pos ? (formatStanceName(pos) + (pos.label ? " " + pos.label : "")) : stripInternalIds(c.id);
          return "<li><input type=\"checkbox\" data-conflict=\"" + esc(c.id) + "\" checked><span><b>" + esc(label) + "</b> " + esc(stripInternalIds(c.why || "")) + "</span></li>";
        }).join("") + "</ul>"
      : "<p class=\"u-view-lead\">系统没有标出直接对撞的已有立场，你仍可确认叠上。</p>");
    if (myViewEls.body) {
      myViewEls.body.innerHTML =
        extractedFieldHtml(p.extracted) +
        "<div class=\"u-view-reason\" id=\"u-view-reason\">" + esc(stripInternalIds(p.reason || "")) + "</div>" +
        kindHtml + posHtml +
        "<label class=\"u-view-field\" id=\"u-view-label-wrap\"" + (kind === "new" ? "" : " hidden") + "><span>新立场的短名</span><input type=\"text\" id=\"u-view-label\" maxlength=\"" + ((window.UIBehavior && window.UIBehavior.STANCE_TITLE_MAX) || 40) + "\" value=\"" + esc(p.my_label || "") + "\"></label>" +
        layerHtml + confHtml;
    }
    if (myViewEls.foot) {
      myViewEls.foot.innerHTML =
        "<button type=\"button\" class=\"btn\" id=\"u-view-back\">返回修改</button>" +
        "<button type=\"button\" class=\"btn\" id=\"u-view-cancel2\">取消</button>" +
        "<button type=\"button\" class=\"btn primary\" id=\"u-view-commit\">确认，叠到这张地图上</button>";
    }
    bindAutosizeTextarea(document.getElementById("u-view-extracted"));
    myViewEls.body.querySelectorAll("input[name=\"u-view-kind\"]").forEach(function (r) {
      r.addEventListener("change", function () {
        myViewEls.body.querySelectorAll(".u-view-kind label").forEach(function (lab) {
          lab.classList.toggle("is-on", lab.contains(r) && r.checked);
        });
        const wrap = document.getElementById("u-view-pos-wrap");
        if (wrap) wrap.hidden = r.value === "new";
        const labelWrap = document.getElementById("u-view-label-wrap");
        if (labelWrap) labelWrap.hidden = r.value !== "new";
        const lab = document.getElementById("u-view-label");
        if (lab && r.value === "new" && !String(lab.value || "").trim()) {
          const extracted = document.getElementById("u-view-extracted");
          const seed = (extracted && extracted.value) || (myViewPlacement && (myViewPlacement.extracted || myViewPlacement.my_label)) || "";
          const api = uiApi();
          lab.value = (api && typeof api.defaultStanceShortName === "function")
            ? api.defaultStanceShortName(seed)
            : String(seed || "").trim();
        }
      });
    });
    const back = document.getElementById("u-view-back");
    if (back) back.onclick = function () {
      readConfirmFields();
      myViewStep = "write";
      renderMyViewWrite();
    };
    const cancel = document.getElementById("u-view-cancel2");
    if (cancel) cancel.onclick = function () { closeMyViewSheet(); };
    const commit = document.getElementById("u-view-commit");
    if (commit) commit.onclick = commitMyView;
  }
  function readConfirmFields() {
    if (!myViewPlacement) myViewPlacement = {};
    const ex = document.getElementById("u-view-extracted");
    if (ex) myViewPlacement.extracted = ex.value.trim().slice(0, 200);
    const kindEl = document.querySelector("input[name=\"u-view-kind\"]:checked");
    if (kindEl) myViewPlacement.kind = kindEl.value;
    const pos = document.getElementById("u-view-pos");
    if (pos) myViewPlacement.position_id = pos.value;
    const lab = document.getElementById("u-view-label");
    if (lab) myViewPlacement.my_label = lab.value.trim().slice(0, (window.UIBehavior && window.UIBehavior.STANCE_TITLE_MAX) || 40);
    const layers = [];
    (myViewPlacement.layers || []).forEach(function (c, i) {
      const sel = document.querySelector('select[data-layer-i="' + i + '"]');
      layers.push({ layer: sel ? sel.value : c.layer, text: stripInternalIds(c.text) });
    });
    if (layers.length) myViewPlacement.layers = layers;
    const conf = [];
    document.querySelectorAll("#u-view-conflicts [data-conflict]").forEach(function (box) {
      if (box.checked) {
        const old = (myViewPlacement.conflicts || []).find(function (c) { return c.id === box.getAttribute("data-conflict"); });
        conf.push({ id: box.getAttribute("data-conflict"), why: old ? old.why : "" });
      }
    });
    myViewPlacement.conflicts = conf;
    if (myViewPlacement.extracted) {
      myViewPlacement.my_summary = myViewPlacement.extracted;
    }
    if (myViewPlacement.kind === "new") myViewPlacement.position_id = myViewPlacement.position_id || "";
  }
  function commitMyView() {
    readConfirmFields();
    const topic = currentTopicQuery();
    if (!topic || !myViewPlacement) return;
    const rec = {
      id: "my-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
      stance: myViewDraft.stance,
      evidence: myViewDraft.evidence,
      extracted: myViewPlacement.extracted || "",
      kind: myViewPlacement.kind,
      position_id: myViewPlacement.position_id || "",
      my_label: myViewPlacement.my_label || "",
      my_summary: myViewPlacement.my_summary || myViewPlacement.extracted || "",
      reason: myViewPlacement.reason || "",
      layers: myViewPlacement.layers || [],
      conflicts: myViewPlacement.conflicts || [],
      withdrawn: false
    };
    if (rec.kind === "new" && !rec.my_label) {
      const src = rec.extracted || rec.my_summary || "我的立场";
      rec.my_label = (window.UIBehavior && window.UIBehavior.defaultStanceShortName)
        ? window.UIBehavior.defaultStanceShortName(src)
        : src;
    }
    upsertMyView(topic, rec);
    closeMyViewSheet();
    refreshMyViewsOnMap();
  }
  function findMapPosIn(g, id) {
    if (!id || !g) return null;
    if (g.byId && g.byId[id]) return g.byId[id];
    const list = g.positions || [];
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.letter === id || (n.raw && n.raw.id === id) || n.id === id) return n;
    }
    return null;
  }
  function findMapPos(id) {
    return findMapPosIn(mapState, id);
  }
  function posGraphId(id) {
    const n = findMapPos(id);
    return n ? n.id : id;
  }
  function mineClaimsFromRec(rec) {
    return (rec.layers || []).map(function (c, i) {
      return { id: rec.id + "-l" + i, text: c.text, layer: c.layer };
    }).filter(function (c) { return c.text; });
  }
  function detachMineNodesFromGraph(g) {
    const graph = g || mapState;
    if (!graph) return;
    const mineIds = new Set((graph.positions || []).filter(function (p) { return p && p.isMine; }).map(function (p) { return p.id; }));
    if (!mineIds.size) {
      graph.mineFallback = [];
      return;
    }
    graph.positions = (graph.positions || []).filter(function (p) { return !p.isMine; });
    graph.posOrder = (graph.posOrder || []).filter(function (p) { return !p.isMine; });
    graph.visualOrder = (graph.visualOrder || []).filter(function (n) { return !n.isMine; });
    graph.edges = (graph.edges || []).filter(function (e) { return !mineIds.has(e.p) && !mineIds.has(e.x); });
    (graph.cruxes || []).forEach(function (x) {
      x.links = (x.links || []).filter(function (e) { return !mineIds.has(e.p); });
    });
    (graph.positions || []).forEach(function (p) {
      p.links = (p.links || []).filter(function (e) { return !mineIds.has(e.p) && !mineIds.has(e.x); });
    });
    if (graph.byId) {
      mineIds.forEach(function (id) { delete graph.byId[id]; });
    }
    graph.mineFallback = [];
    if (mapCanvasEl) {
      mapCanvasEl.querySelectorAll(".m-node.m-mine").forEach(function (el) { el.remove(); });
      mapCanvasEl.querySelectorAll(".m-mine-support").forEach(function (el) { el.remove(); });
    }
  }
  function attachMyViewsToGraph(g) {
    const graph = g || mapState;
    if (!graph) return;
    graph.mineFallback = [];
    const views = myViewsForTopic(currentTopicQuery());
    views.forEach(function (rec) {
      if (rec.kind === "support") return;
      const claims = mineClaimsFromRec(rec);
      const node = {
        id: rec.id,
        kind: "pos",
        isMine: true,
        letter: "我",
        origIdx: -1,
        slot: 99,
        raw: {
          id: rec.id,
          label: (window.UIBehavior && window.UIBehavior.stanceCardTitle)
            ? window.UIBehavior.stanceCardTitle(rec)
            : (rec.my_label || rec.extracted || rec.my_summary || "我的立场"),
          steelman: rec.my_summary || rec.extracted || rec.stance || "",
          claims: claims,
          mine: rec
        },
        links: [],
        peerIds: [],
        checkable: false
      };
      graph.positions.push(node);
      graph.byId[node.id] = node;
      const firstCrux = graph.visualOrder.findIndex(function (n) { return n.kind === "crux"; });
      if (firstCrux >= 0) graph.visualOrder.splice(firstCrux, 0, node);
      else graph.visualOrder.push(node);

      const layers = new Set((rec.layers || []).map(function (c) { return c.layer; }).filter(Boolean));
      const conflictPos = [];
      (rec.conflicts || []).forEach(function (c) {
        const other = findMapPosIn(graph, c.id);
        if (other && !other.isMine) conflictPos.push(other);
      });
      node.peerIds = conflictPos.map(function (p) { return p.id; });
      const preferred = [];
      const fallbackX = [];
      conflictPos.forEach(function (other) {
        (other.links || []).forEach(function (e) {
          const x = graph.byId[e.x];
          if (!x || x.kind === "pos") return;
          if (layers.size && x.raw && x.raw.layer && layers.has(x.raw.layer)) preferred.push(x);
          else fallbackX.push(x);
        });
      });
      const seenX = new Set();
      const use = preferred.length ? preferred : fallbackX;
      use.forEach(function (x) {
        if (seenX.has(x.id)) return;
        seenX.add(x.id);
        const edge = { p: node.id, x: x.id, hits: claims.slice(0, 2), major: false };
        graph.edges.push(edge);
        node.links.push(edge);
        x.links.push(edge);
      });
      if (!node.links.length && conflictPos.length) {
        graph.mineFallback.push({ from: node.id, peers: conflictPos.map(function (p) { return p.id; }) });
      }
    });
  }
  function paintMySupportMarks() {
    if (!mapCanvasEl) return;
    mapCanvasEl.querySelectorAll(".m-mine-support").forEach(function (el) { el.remove(); });
    myViewsForTopic(currentTopicQuery()).forEach(function (v) {
      if (v.kind !== "support") return;
      const host = findMapPos(v.position_id);
      if (!host || !host.el || host.el.querySelector(".m-mine-support")) return;
      const who = host.el.querySelector(".u-who");
      const mark = document.createElement("i");
      mark.className = "m-mine-support";
      mark.textContent = "我的依据";
      if (who) who.appendChild(mark);
      else host.el.appendChild(mark);
    });
  }
  function mountMapNode(n) {
    if (!mapCanvasEl || !n) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "m-node " + (n.kind === "pos" ? "m-pos node" : "m-crux dispute") + (n.checkable ? " check" : "") + (n.links && n.links.length > 1 ? " hot-ready" : "") + (n.isMine ? " m-mine" : "");
    b.dataset.id = n.id;
    if (n.kind === "pos") {
      if (n.isMine) {
        const title = (n.raw && n.raw.label) || "我的立场";
        b.innerHTML = "<span class=\"u-who\"><span class=\"u-mark\">" + esc(n.letter) + "</span>立场<i class=\"m-mine-mark\">我的</i></span>" +
          "<h3 class=\"u-title\">" + esc(title) + "</h3>" +
          "<span class=\"u-foot\"><span>仅留在本地这张图</span><span class=\"u-act\">看论据 →</span></span>";
        b.setAttribute("aria-label", "我的立场：" + title);
      } else {
        const authors = countAuthors(n.raw);
        const involved = (n.links || []).some(function (e) { return mapState.byId[e.x] && mapState.byId[e.x].checkable; });
        const act = involved ? "看交锋 →" : "看论据 →";
        const who = involved ? "立场 · 对撞中" : "立场";
        b.innerHTML = "<span class=\"u-who\"><span class=\"u-mark\">" + esc(n.letter) + "</span>" + who + "</span>" +
          "<h3 class=\"u-title\">" + esc(n.raw.label || "") + "</h3>" +
          "<span class=\"u-foot\"><span>" + authors + " 位知乎答主</span><span class=\"u-act\">" + act + "</span></span>";
        b.setAttribute("aria-label", "立场 " + n.letter + "：" + (n.raw.label || "") + "。" + authors + " 位知乎答主");
      }
    } else {
      const L = n.raw.layer || "";
      const relKind = n.raw.relation_kind || "";
      const layerUnit = layerFaceLabel(L);
      const tagParts = [];
      if (layerUnit) tagParts.push(layerUnit);
      const isPartialNode = Boolean(n.raw && n.raw.verdict && (n.raw.verdict.label === "部分核实" || n.raw.verdict.coverage === "partial"));
      const basisBadgeText = isPartialNode ? "部分核实" : "有官方依据";
      /* 前台不再展示 L1–L5 代号 */
      if (relKind === "one_sided" && n.checkable) {
        tagParts.push(basisBadgeText, "只有一方提出");
      } else if (relKind === "one_sided") {
        tagParts.push("只有一方提出");
      } else if (n.checkable) {
        tagParts.push(basisBadgeText);
      } else if (n.raw.bearing === "not_bearing") {
        tagParts.push("不作为核心承重分歧");
      } else if (L === "L5") {
        tagParts.push("为什么吵不完？");
      } else {
        tagParts.push(relationLabel(relKind) || "无法直接核对");
      }
      const tagText = tagParts.join(" · ");
      const who = relKind === "one_sided"
        ? (n.links[0] && mapState.byId[n.links[0].p] ? ("仅立场 " + mapState.byId[n.links[0].p].letter) : "仅一方")
        : (n.links.map(function (e) { return mapState.byId[e.p] && mapState.byId[e.p].letter; }).filter(Boolean).join(" ↔ ") || "两方对撞");
      const no = String(n.no).padStart(2, "0");
      const kindHtml = layerUnit ? layerChipHtml(L, null, { nested: true }) : "";
      const checkText = n.checkable
        ? (kindHtml + `<span class="u-ok"${isPartialNode ? ` title="${esc(partialVerdictHint())}"` : ""}>${basisBadgeText}</span>`)
        : (kindHtml + "<span class=\"u-muted\">" + esc(noBasisLabel()) + "</span>");
      b.innerHTML = "<span class=\"u-who\"><span class=\"u-idx\">" + no + "</span>" + esc(who) + "</span>" +
        "<h3 class=\"u-title\">" + esc(n.raw.question || "") + "</h3>" +
        "<span class=\"u-foot\">" + checkText + "</span>";
      b.setAttribute("aria-label", "分歧 " + n.no + "：" + (n.raw.question || "") + "。" + (layerUnit || tagText));
    }
    b.setAttribute("aria-haspopup", "dialog");
    b.addEventListener("mouseenter", function () {
      if (mapCardDidDrag) return;
      if (mapState.panelOpen) return;
      mapClearLights(); mapLight(n.id, true); mapTraceFrom(n.id); mapSetHoverState(n.id); mapSetReadout(n); mapShowHint(n);
    });
    b.addEventListener("mouseleave", function () {
      if (b.getAttribute("data-dragging") === "1") return;
      mapHideHint();
      if (!mapState.panelOpen) { mapClearLights(); mapClearHoverState(); mapSetReadout(null); }
    });
    b.addEventListener("focus", function () {
      if (mapState.panelOpen) return;
      if (mapState.ignoreCardFocus) return;
      // 关闭抽屉后的程序化回焦不要置灰其余节点；仅键盘可见焦点才进入悬停态。
      if (!b.matches(":focus-visible")) return;
      mapClearLights(); mapLight(n.id, true); mapTraceFrom(n.id); mapSetHoverState(n.id); mapSetReadout(n);
      mapShowHint(n);
    });
    b.addEventListener("blur", function () {
      mapHideHint();
      if (!mapState.panelOpen) { mapClearLights(); mapClearHoverState(); mapSetReadout(null); }
    });
    b.addEventListener("click", function (ev) {
      if (mapCardDidDrag) {
        ev.preventDefault();
        ev.stopPropagation();
        mapCardDidDrag = false;
        return;
      }
      mapOpenNode(n.id);
    });
    bindMapCardDrag(b, n);
    if (mapHintEl) mapCanvasEl.insertBefore(b, mapHintEl);
    else mapCanvasEl.appendChild(b);
    n.el = b;
  }
  function bindMapCardDrag(el, n) {
    if (!el || !n || el.dataset.dragBound === "1") return;
    el.dataset.dragBound = "1";
    el.addEventListener("pointerdown", function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      const originLeft = parseFloat(el.style.left) || (n.box && n.box.left) || 0;
      const originTop = parseFloat(el.style.top) || (n.box && n.box.top) || 0;
      let dragging = false;
      const move = function (ev2) {
        const dx = ev2.clientX - startX;
        const dy = ev2.clientY - startY;
        if (!dragging && (dx * dx + dy * dy) >= 36) {
          dragging = true;
          mapCardDidDrag = true;
          el.setAttribute("data-dragging", "1");
          try { el.setPointerCapture(ev.pointerId); } catch (err) {}
          mapHideHint();
        }
        if (!dragging) return;
        ev2.preventDefault();
        const W = Math.max(320, mapCanvasEl.clientWidth || 800);
        const H = Math.max(420, mapCanvasEl.clientHeight || 640);
        const w = el.offsetWidth || (n.box && n.box.w) || mapCardWidth(n.kind === "crux" ? "crux" : "pos");
        const h = el.offsetHeight || (n.box && n.box.h) || 96;
        const box = mapClampBox(originLeft + dx, originTop + dy, w, h, W, H, 16);
        el.style.left = box.left + "px";
        el.style.top = box.top + "px";
        el.style.setProperty("--x", box.left + "px");
        el.style.setProperty("--y", box.top + "px");
        n.box = { left: box.left, top: box.top, w: w, h: h };
        n.cx = box.left + w / 2;
        n.cy = box.top + h / 2;
        mapDrawWires();
      };
      const up = function () {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        el.removeAttribute("data-dragging");
        if (dragging) snapshotMapLayout();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    });
  }
  function refreshMyViewsOnMap() {
    if (!mapState || !mapState.visualOrder) return;
    detachMineNodesFromGraph(mapState);
    attachMyViewsToGraph(mapState);
    (mapState.visualOrder || []).forEach(function (n) {
      if (n.isMine && !n.el) mountMapNode(n);
    });
    paintMySupportMarks();
    if (mapViewEl && !mapViewEl.hidden) mapLayout(false);
  }
  function buildMineFallbackWires(overview, drawnPairs) {
    const list = mapState.mineFallback || [];
    if (!list.length) return "";
    let extra = "";
    list.forEach(function (item) {
      const a = mapState.byId[item.from];
      if (!a || !a.el) return;
      (item.peers || []).forEach(function (pid) {
        const b = mapState.byId[pid];
        if (!b || !b.el) return;
        const key = [a.id, b.id].sort().join("|") + "|d";
        if (drawnPairs && drawnPairs.has(key)) return;
        if (drawnPairs) drawnPairs.add(key);
        const ra = mapRectIn(a.el);
        const rb = mapRectIn(b.el);
        const c = mapCurve(ra.l + ra.w / 2, ra.t + ra.h / 2, rb.l + rb.w / 2, rb.t + rb.h / 2);
        extra += "<path class=\"m-wire minor\" data-p=\"" + esc(a.id) + "\" data-x=\"" + esc(b.id) + "\" d=\"" + c.d + "\"/>";
      });
    });
    return extra;
  }
  function layoutMyOverlay() {
    paintMySupportMarks();
  }

  bindMapLayoutReset();


  const DISCUSS_BUBBLE_KEY = "u_discuss_bubble_v1";
  const DISCUSS_BUBBLE_SIZE = 44;
  const DISCUSS_BUBBLE_INSET = (uiApi() && uiApi().DISCUSS_BUBBLE_INSET) || 16;
  let discussBubble = null;
  let discussBubbleTip = null;
  let discussEdge = "right";
  let discussOffset = 0;
  let discussOffsetBase = 0;
  let discussReady = false;
  let discussDrag = null;

  function discussAppRect() {
    const app = document.getElementById("u-app");
    const r = app ? app.getBoundingClientRect() : null;
    if (r && r.width > 2 && r.height > 2) return r;
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, width: window.innerWidth, height: window.innerHeight };
  }
  function discussClamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }
  function loadDiscussBubblePos() {
    try {
      const raw = localStorage.getItem(DISCUSS_BUBBLE_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      if (!obj || typeof obj !== "object") return null;
      const edge = obj.edge;
      if (edge !== "left" && edge !== "right" && edge !== "top" && edge !== "bottom") return null;
      const offset = Number(obj.offset);
      if (!isFinite(offset)) return null;
      return { edge: edge, offset: offset, base: Number(obj.base) || 0 };
    } catch (err) {
      return null;
    }
  }
  function saveDiscussBubblePos() {
    try {
      const app = discussAppRect();
      const base = (discussEdge === "left" || discussEdge === "right") ? app.height : app.width;
      localStorage.setItem(DISCUSS_BUBBLE_KEY, JSON.stringify({
        edge: discussEdge,
        offset: Math.round(discussOffset),
        base: Math.round(base)
      }));
    } catch (err) { /* ignore */ }
  }
  function defaultDiscussOffset(app) {
    return Math.round(app.height * 0.62 - DISCUSS_BUBBLE_SIZE / 2);
  }
  function clampDiscussOffset(edge, offset, app) {
    const size = DISCUSS_BUBBLE_SIZE;
    const inset = DISCUSS_BUBBLE_INSET;
    if (edge === "left" || edge === "right") {
      const min = inset;
      const max = Math.max(min, app.height - size - inset);
      return discussClamp(offset, min, max);
    }
    const min = inset;
    const max = Math.max(min, app.width - size - inset);
    return discussClamp(offset, min, max);
  }
  function applyDiscussBubblePos() {
    if (!discussBubble) return;
    const app = discussAppRect();
    const size = DISCUSS_BUBBLE_SIZE;
    const inset = DISCUSS_BUBBLE_INSET;
    discussOffset = clampDiscussOffset(discussEdge, discussOffset, app);
    let left, top;
    // 左贴边贴在画布列左缘，而不是整个应用左缘，避免挡住左侧共识（尤其第三条）。
    let dockLeft = app.left;
    if (discussEdge === "left") {
      const canvas = document.querySelector(".u-canvas-col") || document.getElementById("map-stage") || document.getElementById("map-view");
      const cr = canvas ? canvas.getBoundingClientRect() : null;
      if (cr && cr.width > 2) dockLeft = Math.max(app.left, cr.left);
    }
    if (discussEdge === "right") {
      left = app.right - size - inset;
      top = app.top + discussOffset;
    } else if (discussEdge === "left") {
      left = dockLeft + inset;
      top = app.top + discussOffset;
    } else if (discussEdge === "top") {
      left = app.left + discussOffset;
      top = app.top + inset;
    } else {
      left = app.left + discussOffset;
      top = app.bottom - size - inset;
    }
    discussBubble.style.left = Math.round(left) + "px";
    discussBubble.style.top = Math.round(top) + "px";
  }
  function rectsOverlap(a, b, pad) {
    const p = pad || 0;
    return !(a.right < b.left - p || a.left > b.right + p || a.bottom < b.top - p || a.top > b.bottom + p);
  }
  function discussBandRect(bubbleRect, app) {
    const pad = 8;
    const inward = 40;
    const r = bubbleRect;
    if (discussEdge === "right") {
      return { left: r.left - inward, top: r.top - pad, right: app.right, bottom: r.bottom + pad };
    }
    if (discussEdge === "left") {
      return { left: app.left, top: r.top - pad, right: r.right + inward, bottom: r.bottom + pad };
    }
    if (discussEdge === "top") {
      return { left: r.left - pad, top: app.top, right: r.right + pad, bottom: r.bottom + inward };
    }
    return { left: r.left - pad, top: r.top - inward, right: r.right + pad, bottom: app.bottom };
  }
  function elementLooksTexty(el) {
    if (!el || el === discussBubble || el === discussBubbleTip) return false;
    if (el.id === "map-wires" || el.classList && el.classList.contains("wires")) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    if (el.hidden || el.getAttribute("hidden") !== null) return false;
    const text = (el.innerText || "").replace(/\s+/g, "");
    return text.length > 0;
  }
  function discussEdgeHasText() {
    if (!discussBubble || discussBubble.hidden) return false;
    const app = discussAppRect();
    const br = discussBubble.getBoundingClientRect();
    const band = discussBandRect(br, app);
    const selectors = [
      ".u-top",
      "#inquiry .kicker",
      "#inquiry #q",
      "#inquiry-meta",
      "#inquiry-stats",
      "#inquiry-cons",
      "#inquiry-cons-list",
      "#inquiry-motto",
      "#inquiry-note",
      "#inquiry-cta",
      "#example-chips",
      "#map-panel",
      "#map-legend-v4",
      "#map-cons",
      "#map-canvas .m-node",
      "#u-badge-more",
      "#u-guide",
      "#u-onboarding",
      "#wait-now-line",
      "#wait-atmosphere .float-tag",
      "#wait-atmosphere .born",
      "#wait-atmosphere .crux-born"
    ];
    const seen = new Set();
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (seen.has(el)) continue;
        seen.add(el);
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (!rectsOverlap(r, band, 0)) continue;
        if (elementLooksTexty(el)) return true;
      }
    }
    return false;
  }
  function updateDiscussBubbleDim() {
    if (!discussBubble || discussBubble.hidden) return;
    const dim = discussEdgeHasText();
    discussBubble.classList.toggle("is-dim", dim);
  }
  function positionDiscussBubbleTip() {
    if (!discussBubbleTip || !discussBubble || discussBubbleTip.hidden) return;
    const r = discussBubble.getBoundingClientRect();
    const tw = discussBubbleTip.offsetWidth;
    const th = discussBubbleTip.offsetHeight;
    const gap = 8;
    let left, top;
    if (discussEdge === "right") {
      left = r.left - tw - gap;
      top = r.top + (r.height - th) / 2;
    } else if (discussEdge === "left") {
      left = r.right + gap;
      top = r.top + (r.height - th) / 2;
    } else if (discussEdge === "top") {
      left = r.left + (r.width - tw) / 2;
      top = r.bottom + gap;
    } else {
      left = r.left + (r.width - tw) / 2;
      top = r.top - th - gap;
    }
    left = discussClamp(left, 8, window.innerWidth - tw - 8);
    top = discussClamp(top, 8, window.innerHeight - th - 8);
    discussBubbleTip.style.left = Math.round(left) + "px";
    discussBubbleTip.style.top = Math.round(top) + "px";
  }
  function showDiscussBubbleTip() {
    if (!discussBubble || !discussBubbleTip || discussBubble.hidden || discussDrag) return;
    discussBubbleTip.hidden = false;
    discussBubble.setAttribute("aria-describedby", "u-discuss-bubble-tip");
    positionDiscussBubbleTip();
  }
  function hideDiscussBubbleTip() {
    if (!discussBubbleTip) return;
    discussBubbleTip.hidden = true;
    if (discussBubble) discussBubble.removeAttribute("aria-describedby");
  }
  function discussHideFlags() {
    const uApp = document.getElementById("u-app");
    return {
      landing: document.body.classList.contains("is-landing"),
      waiting: document.body.classList.contains("is-waiting"),
      intro: !!(mapCanvasEl && mapCanvasEl.classList.contains("is-intro")),
      panelFull: document.body.classList.contains("is-panel-full") || !!(uApp && uApp.classList.contains("is-panel-full")),
      panelOpen: document.body.classList.contains("is-panel") || !!(uApp && uApp.classList.contains("is-panel")),
      viewSheet: document.body.classList.contains("is-view-sheet") || !!(uApp && uApp.classList.contains("is-view-sheet")),
      onboarding: document.body.classList.contains("is-onboarding") || !!document.getElementById("u-onboarding"),
      reportOpen: !!(reportPanelEl && !reportPanelEl.hidden && !document.body.classList.contains("mode-map"))
    };
  }
  function showDiscussBubble() {
    discussReady = true;
    syncDiscussBubble();
  }
  function hideDiscussBubble() {
    discussReady = false;
    if (discussBubble) discussBubble.hidden = true;
    hideDiscussBubbleTip();
  }
  function syncDiscussBubble() {
    if (!discussBubble) return;
    const flags = discussHideFlags();
    const hide = (window.UIBehavior && window.UIBehavior.shouldHideDiscussBubble)
      ? window.UIBehavior.shouldHideDiscussBubble(flags)
      : (flags.landing || flags.waiting || flags.intro || flags.panelFull || flags.panelOpen || flags.viewSheet || flags.onboarding || flags.reportOpen);
    if (!discussReady || hide) {
      if (discussBubble && !discussBubble.hidden) hideDiscussBubbleTip();
      if (discussBubble) discussBubble.hidden = true;
      return;
    }
    discussBubble.hidden = false;
    if (!discussDrag) applyDiscussBubblePos();
    updateDiscussBubbleDim();
    if (discussBubbleTip && !discussBubbleTip.hidden) positionDiscussBubbleTip();
  }
  function snapDiscussBubble(cx, cy) {
    const app = discussAppRect();
    const edge = (window.UIBehavior && window.UIBehavior.snapDiscussSide)
      ? window.UIBehavior.snapDiscussSide(cx, app)
      : (Math.abs(cx - app.left) < Math.abs(app.right - cx) ? "left" : "right");
    discussEdge = edge;
    discussOffset = cy - DISCUSS_BUBBLE_SIZE / 2 - app.top;
    applyDiscussBubblePos();
    saveDiscussBubblePos();
    updateDiscussBubbleDim();
  }
  function initDiscussBubble() {
    discussBubble = document.getElementById("u-discuss-bubble");
    discussBubbleTip = document.getElementById("u-discuss-bubble-tip");
    if (!discussBubble) return;
    const saved = loadDiscussBubblePos();
    const app = discussAppRect();
    if (saved) {
      let edge = saved.edge;
      let offset = saved.offset;
      if (saved.base > 0) {
        const now = (edge === "left" || edge === "right") ? app.height : app.width;
        offset = saved.offset * (now / saved.base);
      }
      if (edge === "top" || edge === "bottom") {
        const midX = app.left + offset + DISCUSS_BUBBLE_SIZE / 2;
        discussEdge = (window.UIBehavior && window.UIBehavior.snapDiscussSide)
          ? window.UIBehavior.snapDiscussSide(midX, app)
          : (Math.abs(midX - app.left) < Math.abs(app.right - midX) ? "left" : "right");
        discussOffset = edge === "top"
          ? DISCUSS_BUBBLE_INSET
          : Math.max(DISCUSS_BUBBLE_INSET, app.height - DISCUSS_BUBBLE_SIZE - DISCUSS_BUBBLE_INSET);
      } else {
        discussEdge = edge;
        discussOffset = offset;
      }
    } else {
      discussEdge = "right";
      discussOffset = defaultDiscussOffset(app);
    }
    applyDiscussBubblePos();
    discussBubble.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (discussBubble.dataset.didDrag === "1") return;
      openMyViewSheet();
    });
    discussBubble.addEventListener("pointerdown", function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      ev.preventDefault();
      discussBubble.dataset.didDrag = "0";
      hideDiscussBubbleTip();
      discussDrag = { x: ev.clientX, y: ev.clientY, moved: false, pointerId: ev.pointerId };
      try { discussBubble.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
    });
    discussBubble.addEventListener("pointermove", function (ev) {
      if (!discussDrag || ev.pointerId !== discussDrag.pointerId) return;
      const dx = ev.clientX - discussDrag.x;
      const dy = ev.clientY - discussDrag.y;
      if (!discussDrag.moved && (dx * dx + dy * dy) < 36) return;
      discussDrag.moved = true;
      discussBubble.dataset.didDrag = "1";
      discussBubble.classList.add("is-drag");
      const app = discussAppRect();
      const size = DISCUSS_BUBBLE_SIZE;
      const inset = DISCUSS_BUBBLE_INSET;
      const left = discussClamp(ev.clientX - size / 2, app.left + inset, app.right - size - inset);
      const top = discussClamp(ev.clientY - size / 2, app.top + inset, app.bottom - size - inset);
      discussBubble.style.left = Math.round(left) + "px";
      discussBubble.style.top = Math.round(top) + "px";
    });
    function endDiscussDrag(ev) {
      if (!discussDrag || (ev && ev.pointerId !== discussDrag.pointerId)) return;
      const wasDrag = discussDrag.moved;
      const pointerId = discussDrag.pointerId;
      discussDrag = null;
      discussBubble.classList.remove("is-drag");
      try { discussBubble.releasePointerCapture(pointerId); } catch (err) { /* ignore */ }
      if (wasDrag) {
        const r = discussBubble.getBoundingClientRect();
        snapDiscussBubble(r.left + r.width / 2, r.top + r.height / 2);
        ev && ev.preventDefault();
      }
    }
    discussBubble.addEventListener("pointerup", endDiscussDrag);
    discussBubble.addEventListener("pointercancel", endDiscussDrag);
    discussBubble.addEventListener("mouseenter", showDiscussBubbleTip);
    discussBubble.addEventListener("mouseleave", function () {
      if (discussDrag) return;
      hideDiscussBubbleTip();
    });
    discussBubble.addEventListener("focus", showDiscussBubbleTip);
    discussBubble.addEventListener("blur", hideDiscussBubbleTip);
    window.addEventListener("resize", function () {
      if (discussReady) syncDiscussBubble();
    });
    let discussDimSoon = 0;
    function scheduleDiscussBubbleDim() {
      if (discussDimSoon || discussDrag) return;
      discussDimSoon = requestAnimationFrame(function () {
        discussDimSoon = 0;
        if (discussReady) syncDiscussBubble();
      });
    }
    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver(scheduleDiscussBubbleDim);
      mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      const uApp = document.getElementById("u-app");
      if (uApp) mo.observe(uApp, { attributes: true, attributeFilter: ["class"] });
      ["map-panel", "map-legend-v4", "map-cons", "map-canvas", "inquiry"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
      });
    }
  }

  // 首次打开：先播品牌开场，再秒开预置地图（不自动打实时链路）

  function consIndexLabel(i) {
    return String(i + 1).padStart(2, "0");
  }
  function setConsAllLegend(show) {
    const legend = document.getElementById("map-legend-v4");
    if (mapLegendConsAll) mapLegendConsAll.hidden = !show;
    if (legend) legend.classList.toggle("has-cons-all", Boolean(show));
  }
  function renderMapConsBand(consensusList) {
    if (!mapConsEl || !mapConsListEl) return;
    closeConsAll();
    mapConsEl.hidden = false;
    const list = Array.isArray(consensusList) ? consensusList : [];
    consAllItems = list.slice();
    const shown = list.slice(0, 3);
    if (shown.length > 0) {
      mapConsListEl.innerHTML = shown.map(function (c, i) {
        return `<li><span>${consIndexLabel(i)}</span>${esc(c)}</li>`;
      }).join("");
    } else {
      mapConsListEl.innerHTML = `<li class="is-empty">这次材料里还没有提炼出明确共识</li>`;
    }
    const hasAll = list.length > 3;
    mapConsEl.classList.toggle("has-all", hasAll);
    if (mapConsAllBtn) {
      mapConsAllBtn.hidden = !hasAll;
      mapConsAllBtn.setAttribute("aria-expanded", "false");
    }
    setConsAllLegend(hasAll);
  }
  function prefersConsReduce() {
    try {
      return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (err) {
      return false;
    }
  }
  function reserveBandListHeight(on) {
    if (!mapConsListEl) return;
    if (on) {
      mapConsListEl.style.minHeight = mapConsListEl.offsetHeight + "px";
      mapConsListEl.classList.add("is-pulled");
    } else {
      mapConsListEl.classList.remove("is-pulled");
      mapConsListEl.style.minHeight = "";
    }
  }
  function openConsAll() {
    if (!mapConsAllLayer || !mapConsAllListEl || consAllItems.length <= 3) return;
    if (mapConsAllLayer && !mapConsAllLayer.hidden) return;
    const reduce = prefersConsReduce();
    const origins = [];
    if (mapConsListEl) {
      mapConsListEl.querySelectorAll("li:not(.is-empty)").forEach(function (el, i) {
        if (i < 3) origins.push(el.getBoundingClientRect());
      });
    }
    mapConsAllListEl.classList.toggle("is-many", consAllItems.length > 4);
    mapConsAllListEl.innerHTML = consAllItems.map(function (c, i) {
      const kind = i < 3 ? "is-pull" : "is-arrive";
      const delay = reduce ? 0 : (80 + Math.max(0, i - 3) * 55);
      return `<li class="${kind}" style="--i:${i};--arrive-delay:${delay}ms"><span>${consIndexLabel(i)}</span>${esc(c)}</li>`;
    }).join("");
    mapConsAllLayer.hidden = false;
    if (mapCanvasEl) mapCanvasEl.classList.add("is-cons-all");
    if (mapConsAllBtn) {
      mapConsAllBtn.classList.add("is-open");
      mapConsAllBtn.setAttribute("aria-expanded", "true");
    }
    reserveBandListHeight(true);
    if (reduce) return;
    const items = mapConsAllListEl.querySelectorAll("li");
    items.forEach(function (li, i) {
      if (i >= 3 || !origins[i]) return;
      const target = li.getBoundingClientRect();
      const o = origins[i];
      const dx = o.left - target.left;
      const dy = o.top - target.top;
      const sx = target.width ? o.width / target.width : 1;
      const sy = target.height ? o.height / target.height : 1;
      li.style.transition = "none";
      li.style.transformOrigin = "top left";
      li.style.transform = "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ")";
    });
    void mapConsAllListEl.offsetWidth;
    items.forEach(function (li, i) {
      if (i >= 3) return;
      li.style.transition = "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)";
      li.style.transform = "none";
    });
  }
  function closeConsAll() {
    reserveBandListHeight(false);
    if (mapConsAllLayer) mapConsAllLayer.hidden = true;
    if (mapConsAllListEl) mapConsAllListEl.innerHTML = "";
    if (mapCanvasEl) mapCanvasEl.classList.remove("is-cons-all");
    if (mapConsAllBtn) {
      mapConsAllBtn.classList.remove("is-open");
      mapConsAllBtn.setAttribute("aria-expanded", "false");
    }
  }
  function initConsBand() {
    if (mapConsAllBtn) {
      mapConsAllBtn.addEventListener("mouseenter", openConsAll);
      mapConsAllBtn.addEventListener("mouseleave", closeConsAll);
      mapConsAllBtn.addEventListener("focus", openConsAll);
      mapConsAllBtn.addEventListener("blur", closeConsAll);
    }
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && mapConsAllLayer && !mapConsAllLayer.hidden) {
        ev.preventDefault();
        closeConsAll();
        if (mapConsAllBtn) mapConsAllBtn.blur();
      }
    });
    document.addEventListener("u-preview-consensus", function (ev) {
      const list = ev && ev.detail;
      if (!Array.isArray(list)) return;
      if (mapState.lastS) mapState.lastS.consensus = list.slice();
      renderMapConsBand(list);
      const ctx = {
        positionsList: mapState.positionsList,
        sortedCruxes: mapState.sortedCruxes,
        consensusList: list,
        fromPreset: mapState.fromPreset,
        snapshot: mapState.snapshot
      };
      updateInquiry(mapState.lastS || {}, ctx);
      if (mapViewEl && !mapViewEl.hidden) mapLayout(false);
    });
  }

  bindLayerTips();
  bindMyViewSheet();
  initDiscussBubble();
  initConsBand();
  syncNarrowTopOffset();
  window.addEventListener("resize", syncNarrowTopOffset);
  // 任何路径（包括 hash 直跳、返回键）改变了档案可见性，都重新对齐并收/放提示条
  if (reportPanelEl && typeof MutationObserver === "function") {
    try {
      new MutationObserver(function () { resyncAfterReportToggle(); })
        .observe(reportPanelEl, { attributes: true, attributeFilter: ["hidden"] });
    } catch (err) {}
  }
  if (window.matchMedia) {
    try {
      const mq = window.matchMedia("(max-width: 779px)");
      if (mq.addEventListener) mq.addEventListener("change", syncNarrowTopOffset);
      else if (mq.addListener) mq.addListener(syncNarrowTopOffset);
    } catch (err) {}
  }
  // 画布尺寸/位置稳定后自动重排：首帧布局可能在顶栏与画布尚未定型时跑过
  // （实测 1248×671 窗口：首帧 canvas 高 671，稳定后 607，导致按旧高夹紧的卡片落进图例带）。
  if (mapCanvasEl && typeof ResizeObserver === "function") {
    try {
      let lastW = 0;
      let lastH = 0;
      const ro = new ResizeObserver(function (entries) {
        const box = entries[0] && entries[0].contentRect;
        if (!box) return;
        const w = Math.round(box.width);
        const h = Math.round(box.height);
        if (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2) return;
        lastW = w;
        lastH = h;
        if (mapViewEl && !mapViewEl.hidden) mapLayoutSoon();
      });
      ro.observe(mapCanvasEl);
    } catch (err) {}
  }
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
    document.fonts.ready.then(function () {
      if (mapViewEl && !mapViewEl.hidden) mapLayoutSoon();
    }).catch(function () {});
  }
  playLanding(function () {
    openQuestion("996 工作制合理吗", { live: false });
  });
})();
