"use strict";

/**
 * 前端可单测的纯行为：讨论泡显隐与贴边、立场卡标题、空态要清掉的左栏控件。
 * 不依赖 DOM。浏览器挂到 window.UIBehavior，Node 通过 module.exports 引用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof root === "object" && root) {
    root.UIBehavior = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {

  const STANCE_TITLE_MAX = 40;
  const QUERY_MAX_LEN = 300;
  const DISCUSS_BUBBLE_INSET = 16;
  const NO_BASIS_LABEL = "暂无权威依据";
  const NO_BASIS_DETAIL = "还缺一条能对上这一问的可核对出处。";
  const PARTIAL_VERDICT_HINT = "这条依据只覆盖了问题的一部分，点开看核了哪半";
  const PARTIAL_VERDICT_HINT_OPEN = "这条依据只覆盖了问题的一部分";
  const CJK_CHAR = /[\u3400-\u9FFF\uF900-\uFAFF]/;

  const INQUIRY_TOPIC_CHROME_IDS = [
    "inquiry-meta",
    "inquiry-stats",
    "inquiry-cons",
    "inquiry-cons-list",
    "inquiry-cta",
    "inquiry-scene",
    "inquiry-note"
  ];

  function shouldHideDiscussBubble(flags) {
    const f = flags || {};
    return Boolean(
      f.landing ||
      f.waiting ||
      f.intro ||
      f.panelFull ||
      f.panelOpen ||
      f.viewSheet ||
      f.onboarding ||
      f.reportOpen
    );
  }

  function snapDiscussSide(cx, app) {
    const left = Math.abs(cx - (app && typeof app.left === "number" ? app.left : 0));
    const right = Math.abs((app && typeof app.right === "number" ? app.right : 0) - cx);
    return left < right ? "left" : "right";
  }

  function normalizeDiscussEdge(edge) {
    return edge === "left" || edge === "right" ? edge : "right";
  }

  /**
   * 卡片标题：用户确认过的短名优先，没有短名才回退到完整抽取句/摘要。
   * 面板里的「主张」已展示完整抽取句，标题不必再重复长文。
   */
  function stanceCardTitle(rec) {
    const r = rec || {};
    const label = String(r.my_label || r.label || r.stance || "").trim();
    const extracted = String(r.extracted || "").trim();
    const summary = String(r.my_summary || "").trim();
    return label || extracted || summary || "我的立场";
  }

  function defaultStanceShortName(text) {
    const s = String(text || "").trim() || "我的立场";
    if (s.length <= STANCE_TITLE_MAX) return s;
    return s.slice(0, STANCE_TITLE_MAX);
  }

  /**
   * 作者名若是 url_token 形态（过长或无中文的一串字母/数字/连字符），
   * 前台改显示「匿名答主」，避免露出 token。含中文的名字过长则截断。
   */
  function displayAuthorName(raw) {
    const name = String(raw == null ? "" : raw).trim();
    if (!name) return "";
    if (CJK_CHAR.test(name)) {
      return name.length > 16 ? name.slice(0, 16) + "…" : name;
    }
    // 有空格或「首字母大写 + 小写」的拉丁名（如 Alice、John Smith）视为人名，不是 url_token。
    const hasTokenSep = /[_-]/.test(name);
    const looksHuman = (/\s/.test(name) || /[A-Z][a-z]/.test(name)) && !hasTokenSep;
    if (looksHuman && name.length <= 24) {
      return name.length > 16 ? name.slice(0, 16) + "…" : name;
    }
    const compact = name.replace(/\s+/g, "");
    const tokenLike = hasTokenSep
      || compact.length > 16
      || (!/\s/.test(name) && compact.length >= 12)
      || /^[a-z0-9][a-z0-9_\-]{7,}$/i.test(compact);
    if (tokenLike) return "匿名答主";
    return name.length > 16 ? name.slice(0, 16) + "…" : name;
  }

  const DEGRADE_FALLBACK_NOTE = "这条关系因语境不足只局部降级，其他有出处的判断仍然成立。";

  function inspectUserQuery(raw) {
    const query = String(raw == null ? "" : raw).trim();
    if (!query) {
      return { ok: false, code: "empty", message: "请输入需要分析的问题后再试", query: "" };
    }
    if (query.length > QUERY_MAX_LEN) {
      return { ok: false, code: "too_long", message: "问题过长，请缩短后再试", query: "" };
    }
    return { ok: true, code: "", message: "", query: query };
  }

  /**
   * 档案 06 段 / 来源区共用：列表展示的是赞同最高的已收录来源，不是「被引用全集」。
   * 预置快照的 sources 通常是按赞排序留下的子集，正文引用过的条目未必在其中。
   */
  function sourcesCitedNote(shownCount, sampleN) {
    const shown = Number(shownCount);
    const sample = Number(sampleN);
    const safeShown = Number.isFinite(shown) && shown > 0 ? shown : 0;
    const safeSample = Number.isFinite(sample) && sample > 0 ? sample : 0;
    if (safeShown > 0 && safeSample > safeShown) {
      return "以下展示赞同最高的 " + safeShown + " 条（共选取 " + safeSample + " 条内容）";
    }
    return "";
  }

  /**
   * 档案 04 段 / 左栏分歧卡共用：有 local_degradation 才给说明，否则空串。
   * 优先用已有 note（未归属双方对撞应写「部分主张未归属」，不要改成「关系未明」）。
   */
  function dossierDegradeNote(crux) {
    if (!crux || !crux.local_degradation) return "";
    const note = String(crux.local_degradation_note || "").trim();
    return note || DEGRADE_FALLBACK_NOTE;
  }


  const LANDING_PLAYED_KEY = "divergence-map:landing-played";

  function sessionStore(store) {
    if (store) return store;
    try {
      if (typeof sessionStorage !== "undefined") return sessionStorage;
    } catch (err) {}
    return null;
  }

  function hasLandingPlayed(store) {
    try {
      const s = sessionStore(store);
      if (!s || typeof s.getItem !== "function") return false;
      return s.getItem(LANDING_PLAYED_KEY) === "1";
    } catch (err) {
      return false;
    }
  }

  function markLandingPlayed(store) {
    try {
      const s = sessionStore(store);
      if (!s || typeof s.setItem !== "function") return false;
      s.setItem(LANDING_PLAYED_KEY, "1");
      return true;
    } catch (err) {
      return false;
    }
  }

  const LANDING_BODY_CLASSES = [
    "is-landing",
    "landing-mark",
    "landing-word",
    "landing-motto",
    "landing-out",
    "landing-brand",
    "landing-logo-out",
    "landing-motto-center",
    "landing-motto-out"
  ];

  function applyLandingSkipToDocument(doc, store) {
    if (!hasLandingPlayed(store)) return false;
    try {
      const d = doc || (typeof document !== "undefined" ? document : null);
      if (!d) return true;
      if (d.documentElement && d.documentElement.classList) {
        d.documentElement.classList.add("u-skip-landing");
      }
      if (d.body && d.body.classList) {
        LANDING_BODY_CLASSES.forEach(function (c) { d.body.classList.remove(c); });
      }
      const el = d.getElementById && d.getElementById("u-landing");
      if (el) {
        el.hidden = true;
        el.setAttribute("aria-hidden", "true");
        if (el.style) el.style.display = "none";
      }
    } catch (err) {}
    return true;
  }


  const ONBOARDING_DONE_KEY = "divergence-map:onboarding-done";

  const ONBOARDING_STEPS = [
    {
      id: "map",
      text: "这场争论已经被拆成共识、立场和分歧。先看结构，再下结论。",
      nextLabel: "下一步",
      targets: ["#map-stage", "#map-view"],
      fallbacks: ["#inquiry-stats"]
    },
    {
      id: "check",
      text: "蓝色标出来的是已核对的依据，核了哪一半、没核哪一半，都可以点开看。",
      nextLabel: "下一步",
      targets: ["#u-badge-check"],
      fallbacks: ["#inquiry-stats .stat.ok"]
    },
    {
      id: "start",
      text: "从这一处往下看，就能走进这场争论。",
      nextLabel: "下一步",
      targets: ["#map-guide-btn"]
    },
    {
      id: "chips",
      text: "换一道题，用的是同一套方法。",
      nextLabel: "完成",
      targets: ["#example-chips"]
    }
  ];

  function pickStore(store, fallbackName) {
    if (store) return store;
    try {
      if (typeof globalThis !== "undefined" && globalThis[fallbackName]) return globalThis[fallbackName];
    } catch (err) {}
    return null;
  }

  function storageGet(store, key) {
    try {
      if (!store || typeof store.getItem !== "function") return null;
      return store.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(store, key, value) {
    try {
      if (!store || typeof store.setItem !== "function") return false;
      store.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function hasOnboardingDone(localStore, sessionStore) {
    const local = pickStore(localStore, "localStorage");
    const sess = pickStore(sessionStore, "sessionStorage");
    return storageGet(local, ONBOARDING_DONE_KEY) === "1"
      || storageGet(sess, ONBOARDING_DONE_KEY) === "1";
  }

  function markOnboardingDone(localStore, sessionStore) {
    const local = pickStore(localStore, "localStorage");
    const sess = pickStore(sessionStore, "sessionStorage");
    const localOk = storageSet(local, ONBOARDING_DONE_KEY, "1");
    const sessOk = storageSet(sess, ONBOARDING_DONE_KEY, "1");
    return localOk || sessOk;
  }

  function shouldStartOnboarding(flags) {
    const f = flags || {};
    if (f.done || f.alreadyOpen) return false;
    if (f.landing || f.waiting) return false;
    if (!f.mainReady) return false;
    return true;
  }

  function isOnboardingTargetVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (typeof el.getAttribute === "function" && el.getAttribute("aria-hidden") === "true") return false;
    if (el.style && String(el.style.display || "").toLowerCase() === "none") return false;
    if (typeof el.getBoundingClientRect === "function") {
      const r = el.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) return false;
    }
    return true;
  }

  function resolveOnboardingTarget(step, doc) {
    if (!step || !doc || typeof doc.querySelector !== "function") return null;
    const lists = [step.targets || [], step.fallbacks || []];
    for (let i = 0; i < lists.length; i++) {
      const sels = lists[i];
      for (let j = 0; j < sels.length; j++) {
        const el = doc.querySelector(sels[j]);
        if (isOnboardingTargetVisible(el)) {
          return { el: el, selector: sels[j] };
        }
      }
    }
    return null;
  }

  function placeOnboardingCard(target, viewport, card, options) {
    const gap = (options && options.gap) || 12;
    const pad = (options && options.pad) || 12;
    const tw = Number(card && (card.width || card.w)) || 300;
    const th = Number(card && (card.height || card.h)) || 140;
    const vw = Number(viewport && (viewport.width || viewport.w)) || 1280;
    const vh = Number(viewport && (viewport.height || viewport.h)) || 800;
    const L = Number(target && target.left) || 0;
    const T = Number(target && target.top) || 0;
    const W = Number(target && (target.width || target.w || ((target.right || 0) - L))) || 0;
    const H = Number(target && (target.height || target.h || ((target.bottom || 0) - T))) || 0;
    const R = L + W;
    const B = T + H;
    const raw = [
      { left: L, top: B + gap, side: "below" },
      { left: L, top: T - gap - th, side: "above" },
      { left: R + gap, top: T, side: "right" },
      { left: L - gap - tw, top: T, side: "left" }
    ];
    function clamp(p) {
      return {
        left: Math.max(pad, Math.min(vw - tw - pad, p.left)),
        top: Math.max(pad, Math.min(vh - th - pad, p.top)),
        side: p.side
      };
    }
    function overlaps(p) {
      const l = p.left;
      const t = p.top;
      const r = l + tw;
      const b = t + th;
      return l < R + 4 && r > L - 4 && t < B + 4 && b > T - 4;
    }
    function fits(p) {
      return p.left >= pad - 0.5
        && p.top >= pad - 0.5
        && p.left + tw <= vw - pad + 0.5
        && p.top + th <= vh - pad + 0.5
        && !overlaps(p);
    }
    const scored = [];
    const bias = { below: 80, above: 20, right: 0, left: 0 };
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (!fits(c)) continue;
      let space = 0;
      if (c.side === "below") space = vh - pad - (B + gap);
      else if (c.side === "above") space = T - gap - pad;
      else if (c.side === "right") space = vw - pad - (R + gap);
      else space = L - gap - pad;
      const needed = (c.side === "left" || c.side === "right") ? tw : th;
      scored.push({ pos: c, score: (space - needed) + (bias[c.side] || 0) });
    }
    if (scored.length) {
      scored.sort(function (a, b) { return b.score - a.score; });
      return scored[0].pos;
    }
    for (let i = 0; i < raw.length; i++) {
      const p = clamp(raw[i]);
      if (!overlaps(p)) return p;
    }
    return clamp({ left: (vw - tw) / 2, top: vh - th - pad, side: "viewport" });
  }

  const INTERNAL_ID_RE = /\b[cC]\d{1,4}\b/g;

  function stripInternalIds(text) {
    return String(text == null ? "" : text)
      .replace(INTERNAL_ID_RE, "")
      .replace(/[（(]\s*[)）]/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([，。；、,.;])/g, "$1")
      .trim();
  }

  function formatStanceName(pos) {
    if (!pos) return "";
    if (pos.isMine || pos.letter === "我" || pos.id === "mine" || (pos.raw && pos.raw.mine)) {
      return "我的立场";
    }
    const letter = pos.letter || pos.id || "";
    return letter ? ("立场 " + letter) : "立场";
  }

  function joinChineseList(items) {
    const list = (items || []).map(function (s) { return String(s || "").trim(); }).filter(Boolean);
    if (!list.length) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + "和" + list[1];
    return list.slice(0, -1).join("、") + "和" + list[list.length - 1];
  }

  function claimVoteupText(claim) {
    const s = claim && claim.source ? claim.source : {};
    if (s.voteup === undefined || s.voteup === null || s.voteup === "") return "—";
    return s.voteup;
  }

  return {
    STANCE_TITLE_MAX: STANCE_TITLE_MAX,
    QUERY_MAX_LEN: QUERY_MAX_LEN,
    DISCUSS_BUBBLE_INSET: DISCUSS_BUBBLE_INSET,
    NO_BASIS_LABEL: NO_BASIS_LABEL,
    NO_BASIS_DETAIL: NO_BASIS_DETAIL,
    PARTIAL_VERDICT_HINT: PARTIAL_VERDICT_HINT,
    PARTIAL_VERDICT_HINT_OPEN: PARTIAL_VERDICT_HINT_OPEN,
    INQUIRY_TOPIC_CHROME_IDS: INQUIRY_TOPIC_CHROME_IDS,
    stripInternalIds: stripInternalIds,
    formatStanceName: formatStanceName,
    joinChineseList: joinChineseList,
    shouldHideDiscussBubble: shouldHideDiscussBubble,
    snapDiscussSide: snapDiscussSide,
    normalizeDiscussEdge: normalizeDiscussEdge,
    stanceCardTitle: stanceCardTitle,
    defaultStanceShortName: defaultStanceShortName,
    displayAuthorName: displayAuthorName,
    inspectUserQuery: inspectUserQuery,
    DEGRADE_FALLBACK_NOTE: DEGRADE_FALLBACK_NOTE,
    sourcesCitedNote: sourcesCitedNote,
    dossierDegradeNote: dossierDegradeNote,
    claimVoteupText: claimVoteupText,
    LANDING_PLAYED_KEY: LANDING_PLAYED_KEY,
    hasLandingPlayed: hasLandingPlayed,
    markLandingPlayed: markLandingPlayed,
    applyLandingSkipToDocument: applyLandingSkipToDocument,
    ONBOARDING_DONE_KEY: ONBOARDING_DONE_KEY,
    ONBOARDING_STEPS: ONBOARDING_STEPS,
    hasOnboardingDone: hasOnboardingDone,
    markOnboardingDone: markOnboardingDone,
    shouldStartOnboarding: shouldStartOnboarding,
    isOnboardingTargetVisible: isOnboardingTargetVisible,
    resolveOnboardingTarget: resolveOnboardingTarget,
    placeOnboardingCard: placeOnboardingCard
  };
});
