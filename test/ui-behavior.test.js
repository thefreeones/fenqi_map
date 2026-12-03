"use strict";

const assert = require("node:assert/strict");
const ui = require("../public/ui-behavior.js");

function check(name, fn) {
  try {
    fn();
    console.log("ok  " + name);
  } catch (err) {
    console.error("not ok  " + name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

check("全屏阅读、右侧详情、看法表单打开时隐藏讨论泡", () => {
  assert.equal(ui.shouldHideDiscussBubble({ panelFull: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ panelOpen: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ viewSheet: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ landing: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ waiting: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ intro: true }), true);
});

check("普通地图态不隐藏讨论泡", () => {
  assert.equal(ui.shouldHideDiscussBubble({}), false);
  assert.equal(ui.shouldHideDiscussBubble({ panelFull: false, panelOpen: false, viewSheet: false }), false);
});

check("新手引导进行中隐藏讨论泡", () => {
  assert.equal(ui.shouldHideDiscussBubble({ onboarding: true }), true);
});

check("贴边只在左或右之间择近，不再贴顶底", () => {
  const app = { left: 0, right: 1000, top: 0, bottom: 800 };
  assert.equal(ui.snapDiscussSide(20, app), "left");
  assert.equal(ui.snapDiscussSide(900, app), "right");
  assert.equal(ui.snapDiscussSide(499, app), "left");
  assert.equal(ui.snapDiscussSide(501, app), "right");
  assert.equal(ui.normalizeDiscussEdge("top"), "right");
  assert.equal(ui.normalizeDiscussEdge("bottom"), "right");
  assert.equal(ui.normalizeDiscussEdge("left"), "left");
  assert.equal(ui.normalizeDiscussEdge("right"), "right");
});

check("确认过短名的新立场，卡标题用短名；无短名时用完整抽取句不切到 16 字", () => {
  const full = "用官方典型案例说明 996 属于违法";
  assert.equal(ui.stanceCardTitle({ extracted: full, my_label: "按现行规定给" }), "按现行规定给");
  assert.equal(ui.stanceCardTitle({ extracted: full, my_summary: "完整摘要", my_label: "短名" }), "短名");
  assert.equal(ui.stanceCardTitle({ extracted: full }), full);
  assert.ok(ui.stanceCardTitle({ extracted: full }).includes("违法"));
  assert.notEqual(ui.stanceCardTitle({ extracted: full }), "用官方典型案例说明 996 属于");
  assert.equal(ui.defaultStanceShortName(full), full);
  assert.ok(ui.defaultStanceShortName(full).length > 16);
  assert.equal(ui.STANCE_TITLE_MAX, 40);
});

check("没有抽取句时才回退到摘要，最后才是我的立场", () => {
  assert.equal(ui.stanceCardTitle({ my_summary: "完整摘要" }), "完整摘要");
  assert.equal(ui.stanceCardTitle({ my_summary: "完整摘要", my_label: "短名" }), "短名");
  assert.equal(ui.stanceCardTitle({ my_label: "我写的短名" }), "我写的短名");
  assert.equal(ui.stanceCardTitle({}), "我的立场");
});

check("空态要清掉的左栏控件包含材料数、共识条、了解入口和旧说明句", () => {
  const ids = ui.INQUIRY_TOPIC_CHROME_IDS;
  assert.ok(ids.includes("inquiry-meta"));
  assert.ok(ids.includes("inquiry-stats"));
  assert.ok(ids.includes("inquiry-cons"));
  assert.ok(ids.includes("inquiry-cta"));
  assert.ok(ids.includes("inquiry-note"));
});

check("url_token 形态作者名显示为匿名答主，中文名保留或截断", () => {
  assert.equal(ui.displayAuthorName("excited-bunny-91"), "匿名答主");
  assert.equal(ui.displayAuthorName("wo-shi-xiao-ming"), "匿名答主");
  assert.equal(ui.displayAuthorName("abcdefghijklmnop"), "匿名答主");
  assert.equal(ui.displayAuthorName("张三"), "张三");
  assert.equal(ui.displayAuthorName("知乎用户小明"), "知乎用户小明");
  assert.equal(ui.displayAuthorName("十六字以内的中文名"), "十六字以内的中文名");
  assert.equal(ui.displayAuthorName("这是一个非常非常长的中文昵称超过十六字"), "这是一个非常非常长的中文昵称超过…");
  assert.equal(ui.displayAuthorName("Alice"), "Alice");
  assert.equal(ui.displayAuthorName("John Smith"), "John Smith");
  assert.equal(ui.displayAuthorName(""), "");
  assert.equal(ui.displayAuthorName(null), "");
});

check("空 query 与超长输入被拦截，正常问句放行", () => {
  assert.equal(ui.QUERY_MAX_LEN, 300);
  const empty = ui.inspectUserQuery("   ");
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "empty");
  assert.ok(empty.message.includes("请输入"));
  const long = ui.inspectUserQuery("问".repeat(301));
  assert.equal(long.ok, false);
  assert.equal(long.code, "too_long");
  assert.ok(long.message.includes("过长"));
  const ok = ui.inspectUserQuery("  该不该禁止儿童玩手机游戏  ");
  assert.equal(ok.ok, true);
  assert.equal(ok.query, "该不该禁止儿童玩手机游戏");
});

check("无依据与部分核实文案用通用口径，不含数值条文药方", () => {
  assert.equal(ui.NO_BASIS_LABEL, "暂无权威依据");
  assert.equal(ui.NO_BASIS_DETAIL, "还缺一条能对上这一问的可核对出处。");
  assert.ok(!ui.NO_BASIS_DETAIL.includes("写了数值的条文"));
  assert.equal(ui.PARTIAL_VERDICT_HINT, "这条依据只覆盖了问题的一部分，点开看核了哪半");
  assert.ok(!ui.PARTIAL_VERDICT_HINT.includes("不可信"));
});

check("06 段来源说明对 27 vs 8 写赞同最高子集，不写被引用或按赞同前", () => {
  assert.equal(ui.sourcesCitedNote(8, 27), "以下展示赞同最高的 8 条（共选取 27 条内容）");
  assert.equal(ui.sourcesCitedNote(8, 28), "以下展示赞同最高的 8 条（共选取 28 条内容）");
  assert.equal(ui.sourcesCitedNote(8, 8), "");
  assert.equal(ui.sourcesCitedNote(27, 27), "");
  assert.equal(ui.sourcesCitedNote(0, 27), "");
  assert.ok(!ui.sourcesCitedNote(8, 27).includes("被引用"));
  assert.ok(!ui.sourcesCitedNote(8, 27).includes("按赞同前"));
});

check("04 段只在有降级标记时给说明，双方未归属用部分主张未归属而非关系未明", () => {
  assert.equal(ui.dossierDegradeNote({}), "");
  assert.equal(ui.dossierDegradeNote({ local_degradation: 0 }), "");
  const twoSided = {
    local_degradation: 1,
    local_degradation_note: "这条分歧的部分主张未归入任何立场簇；关系已按已归属的双方主张判定，未归属部分不改变对撞类型。其他有出处的判断不因此失效。"
  };
  const note = ui.dossierDegradeNote(twoSided);
  assert.ok(note.includes("部分主张未归属") || note.includes("未归入任何立场簇"));
  assert.ok(!note.includes("关系未明"));
  const noNote = ui.dossierDegradeNote({ local_degradation: 1 });
  assert.equal(noNote, ui.DEGRADE_FALLBACK_NOTE);
  assert.ok(!noNote.includes("关系未明"));
});

check("主张赞同数展示读 source.voteup，空值显示破折号而不是补 0", () => {
  assert.equal(ui.claimVoteupText({ source: { voteup: 2064 } }), 2064);
  assert.equal(ui.claimVoteupText({ source: { voteup: 0 } }), 0);
  assert.equal(ui.claimVoteupText({ source: {} }), "—");
  assert.equal(ui.claimVoteupText({}), "—");
});

check("开场跳过用 sessionStorage，未写入时仍视为未播，不碰 localStorage", () => {
  const sess = {
    store: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
    setItem(k, v) { this.store[k] = String(v); }
  };
  const local = {
    store: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
    setItem(k, v) { this.store[k] = String(v); }
  };
  assert.equal(ui.LANDING_PLAYED_KEY, "divergence-map:landing-played");
  assert.equal(ui.hasLandingPlayed(sess), false);
  assert.equal(ui.markLandingPlayed(sess), true);
  assert.equal(ui.hasLandingPlayed(sess), true);
  assert.equal(sess.store[ui.LANDING_PLAYED_KEY], "1");
  assert.equal(Object.keys(local.store).length, 0);
  assert.equal(ui.hasLandingPlayed(local), false);

  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.equal(ui.hasLandingPlayed(broken), false);
  assert.equal(ui.markLandingPlayed(broken), false);

  const body = { classList: { removed: [], add() {}, remove() { Array.prototype.push.apply(this.removed, arguments); } } };
  const landing = { hidden: false, attrs: {}, style: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const doc = {
    documentElement: { classList: { added: [], add(c) { this.added.push(c); } } },
    body,
    getElementById(id) { return id === "u-landing" ? landing : null; }
  };
  assert.equal(ui.applyLandingSkipToDocument(doc, sess), true);
  assert.ok(doc.documentElement.classList.added.includes("u-skip-landing"));
  assert.ok(Array.prototype.includes.call(body.classList.removed, "is-landing"));
  assert.equal(landing.hidden, true);
  assert.equal(landing.attrs["aria-hidden"], "true");
  const emptySess = { store: {}, getItem() { return null; }, setItem() {} };
  assert.equal(ui.applyLandingSkipToDocument(doc, emptySess), false);
});


check("完整调查档案打开时隐藏讨论泡", () => {
  assert.equal(ui.shouldHideDiscussBubble({ reportOpen: true }), true);
  assert.equal(ui.shouldHideDiscussBubble({ reportOpen: false }), false);
});

check("展示前洗掉内部编号，不把 c47 这类代号给用户看", () => {
  const cleaned = ui.stripInternalIds("依据 c47 支持了结论，并提到 c20。");
  assert.ok(!cleaned.includes("c47") && !cleaned.includes("c20"));
  assert.ok(cleaned.includes("依据"));
  assert.equal(ui.stripInternalIds("立场 A 的理由"), "立场 A 的理由");
});

check("括号包裹的内部编号连括号一起洗掉，不残留空括号", () => {
  const cleaned = ui.stripInternalIds("说明（c47）支持的依据");
  assert.ok(!cleaned.includes("c47"), cleaned);
  assert.ok(!/[（(]\s*[)）]/.test(cleaned), "残留空括号: " + cleaned);
  assert.equal(cleaned, "说明支持的依据");
  // 全角括号、半角括号、大写编号都不得漏出
  for (const raw of ["说明（C20）", "说明(c7)", "说明 (c123) 结尾", "只有（c2）"]) {
    const out = ui.stripInternalIds(raw);
    assert.ok(!/\b[cC]\d+\b/.test(out), raw + " -> " + out);
    assert.ok(!/[（(]\s*[)）]/.test(out), raw + " -> " + out);
  }
});

check("立场列表用正常人能读的中文连接，我的立场不写成立场 我", () => {
  assert.equal(ui.formatStanceName({ isMine: true, letter: "我" }), "我的立场");
  assert.equal(ui.formatStanceName({ letter: "A", id: "A" }), "立场 A");
  assert.equal(ui.joinChineseList(["立场 A", "立场 B"]), "立场 A和立场 B");
  assert.equal(ui.joinChineseList(["立场 A", "立场 B", "我的立场"]), "立场 A、立场 B和我的立场");
});

check("已展开的核验说明不再写点开看核了哪半", () => {
  assert.equal(ui.PARTIAL_VERDICT_HINT, "这条依据只覆盖了问题的一部分，点开看核了哪半");
  assert.equal(ui.PARTIAL_VERDICT_HINT_OPEN, "这条依据只覆盖了问题的一部分");
  assert.ok(!ui.PARTIAL_VERDICT_HINT_OPEN.includes("点开"));
});

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log("ui-behavior: all passed");
