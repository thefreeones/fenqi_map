"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ui = require("../public/ui-behavior.js");

const root = path.join(__dirname, "..");
const appSrc = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
const cssSrc = fs.readFileSync(path.join(root, "public/u-line.css"), "utf8");
const questions = JSON.parse(fs.readFileSync(path.join(root, "public/data/questions.json"), "utf8"));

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

function mediaBlock(css, query) {
  const needle = "@media " + query;
  const start = css.indexOf(needle);
  if (start < 0) return "";
  const brace = css.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(start, i + 1);
    }
  }
  return css.slice(start);
}

function lastMediaBlock(css, query) {
  const needle = "@media " + query;
  let start = -1;
  let from = 0;
  while (true) {
    const hit = css.indexOf(needle, from);
    if (hit < 0) break;
    start = hit;
    from = hit + needle.length;
  }
  if (start < 0) return "";
  return mediaBlock(css.slice(start), query) ? mediaBlock(css.slice(start), query) : mediaBlock(css, query);
}

check("档案 06 段与来源区都用赞同最高口径，不再写被引用", () => {
  assert.ok(appSrc.includes("sourcesCitedNote(srcs.length, sm && sm.n)"));
  assert.ok(appSrc.includes('sec("06", "f-sources", "原始内容"'));
  const around = appSrc.slice(appSrc.indexOf('sec("06", "f-sources"') - 400, appSrc.indexOf('sec("06", "f-sources"') + 200);
  assert.ok(!around.includes("被引用"));
  assert.ok(!around.includes("按赞同前"));
  assert.ok(!appSrc.includes("全部被引用的来源"));
  assert.ok(!appSrc.includes("被引用的前 "));
  assert.ok(!appSrc.includes("以下为被引用的 "));
  assert.equal(ui.sourcesCitedNote(8, 27), "以下展示赞同最高的 8 条（共选取 27 条内容）");
  const renderFn = appSrc.slice(appSrc.indexOf("function renderSources("), appSrc.indexOf("function renderDeclHtml("));
  assert.ok(renderFn.includes("sourcesCitedNote(shownCount, totalHint)") || renderFn.includes("sourcesCitedNote(total, totalHint)"));
  assert.ok(!renderFn.includes("被引用"));
});

check("档案 04 段对有降级标记的分歧输出 cx-degrade，996/远程办公抽查", () => {
  const idx = appSrc.indexOf('sec("04", "f-crux", "分歧在哪"');
  assert.ok(idx > 0);
  const block = appSrc.slice(idx, idx + 2200);
  assert.ok(block.includes("dossierDegradeNote(x)"));
  assert.ok(block.includes("cx-degrade"));

  const remote = questions["远程办公是好事吗"];
  const marked = [];
  const unmarked = [];
  (remote.cruxes || []).forEach((c, i) => {
    const note = ui.dossierDegradeNote(c);
    if (note) marked.push({ i, note, kind: c.relation_kind });
    else unmarked.push(i);
  });
  assert.ok(marked.length >= 3, "远程办公应有多处降级");
  marked.forEach((m) => {
    if (m.kind === "cross_layer_collision" || m.kind === "false_opposition") {
      assert.ok(m.note.includes("部分主张未归属") || m.note.includes("未归入任何立场簇"));
      assert.ok(!m.note.includes("关系未明"));
    }
  });
  const q996 = questions["996 工作制合理吗"];
  const notes996 = (q996.cruxes || []).map((c) => ui.dossierDegradeNote(c));
  const withNote = notes996.filter(Boolean);
  const without = notes996.filter((n) => !n);
  assert.equal(withNote.length, 1);
  assert.equal(without.length, 3);
});

check("窄屏 CSS 只在 779px 隐藏画布并放开顶栏，不影响 1024+", () => {
  const defaultTop = cssSrc.match(/\.u-line \.u-top \{\s*height: 56px;/);
  assert.ok(defaultTop, "默认顶栏仍锁 56px");
  const laterLock = cssSrc.includes("height: 64px") && cssSrc.includes("flex-basis: 64px");
  assert.ok(laterLock, "后续桌面锁高仍在");

  const all779 = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    all779.push(mediaBlock(cssSrc.slice(hit), "(max-width: 779px)"));
    from = hit + 10;
  }
  assert.ok(all779.length >= 1);
  const joined = all779.join("\n");
  assert.ok(joined.includes("height: auto"));
  assert.ok(joined.includes(".u-canvas-col"));
  assert.ok(joined.includes("display: none !important"));
  assert.ok(joined.includes("#map-view"));

  const mq1024 = [];
  from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 1024px)", from);
    if (hit < 0) break;
    mq1024.push(mediaBlock(cssSrc.slice(hit), "(max-width: 1024px)"));
    from = hit + 10;
  }
  const text1024 = mq1024.join("\n");
  assert.ok(!text1024.includes(".u-canvas-col") || !/1024px\)[\s\S]*\.u-canvas-col[\s\S]*display:\s*none/.test("@media (max-width: 1024px)" + text1024));
  assert.ok(!text1024.includes("请用电脑查看完整地图"));
  // 1024 规则里不得把画布藏掉
  for (const block of mq1024) {
    assert.ok(!block.includes("#map-view {\n    display: none"), block);
    assert.ok(!block.includes(".u-canvas-col,\n  .u-line #map-view"), "1024 must not hide canvas col");
  }
});

check("赞同数：题库主张并非全 0，展示读同一 source.voteup 字段，不改题库", () => {
  const rec = questions["996 工作制合理吗"];
  const claims = (rec.positions || []).flatMap((p) => p.claims || []);
  const votes = claims.map((c) => ui.claimVoteupText(c));
  const numeric = votes.filter((v) => typeof v === "number");
  const nonzero = numeric.filter((v) => v > 0);
  const zero = numeric.filter((v) => v === 0);
  assert.equal(claims.length, 33);
  assert.equal(zero.length, 5);
  assert.equal(nonzero.length, 28);
  assert.ok(nonzero.includes(2064) || (rec.sources || []).some((s) => s.voteup === 2064));
  assert.ok(nonzero.includes(947) || votes.includes(947) || (rec.sources || []).some((s) => s.voteup === 947));
  assert.ok(appSrc.includes("claimVoteupText(c)") || appSrc.includes("claimVoteupText(cl)"));
  assert.ok(appSrc.includes("function dossierClaimHTML"));
  // 两篇「傅立叶139爆火」不得按作者去重：来源里应仍是两篇不同赞数
  const fourier = (rec.sources || []).filter((s) => String(s.author || "").includes("傅立叶") || String(s.title || "").includes("傅立叶"));
  if (fourier.length >= 2) {
    const vu = fourier.map((s) => s.voteup);
    assert.ok(vu.includes(2064) && vu.includes(123), "两篇不同文章应保留 2064 与 123");
  }
});

check("1280x800 六立场默认锚点下 E 卡「看论据」不被底栏图例挡住，故不上移", () => {
  const start = appSrc.indexOf("function mapPositionAnchors(");
  const end = appSrc.indexOf("function mapClampBox(", start);
  assert.ok(start > 0 && end > start, "mapPositionAnchors 可提取");
  const fnSrc = appSrc.slice(start, end);
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(fnSrc + "\nmodule.exports = { mapPositionAnchors };", sandbox);
  const { mapPositionAnchors } = sandbox.module.exports;

  // 1280 视口：顶栏 64px，左栏 400px，3 条短共识约 100px 量级，画布约 880x636
  const cases = [
    { W: 880, H: 736, cardW: 210, cardH: 112, label: "无共识带、接近满高" },
    { W: 880, H: 636, cardW: 210, cardH: 112, label: "共识带约 100px" },
    { W: 880, H: 596, cardW: 210, cardH: 130, label: "共识带略高、标题两行" },
    { W: 880, H: 536, cardW: 210, cardH: 112, label: "偏短画布仍远高于图例" }
  ];
  const legendH = 18 + 40; // bottom 18px + 约 40px 条高
  const legend = { left: 20, w: 420, h: legendH };
  const gaps = [];
  for (const c of cases) {
    const anchors = mapPositionAnchors(6, c.W, c.H, c.cardW, c.cardH, false);
    assert.equal(anchors.length, 6);
    const e = anchors[4]; // A..F 字母序，E 是第 5 个、底排中略低
    const box = { left: e.left, top: e.top, w: c.cardW, h: c.cardH };
    const legendBox = { left: legend.left, top: c.H - legendH, w: legend.w, h: legend.h };
    const overlapX = box.left < legendBox.left + legendBox.w && box.left + box.w > legendBox.left;
    const gap = legendBox.top - (box.top + box.h);
    gaps.push({ label: c.label, gap, overlapX, top: box.top, bottom: box.top + box.h, legendTop: legendBox.top });
    assert.ok(gap >= 40, c.label + " 间隙过小: " + gap);
  }
  console.log("  E-card clearance", JSON.stringify(gaps));
});

check("779 隐藏地图展开按钮并把档案设为主按钮，1024/1280 不受影响", () => {
  const all779 = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    all779.push(mediaBlock(cssSrc.slice(hit), "(max-width: 779px)"));
    from = hit + 10;
  }
  assert.ok(all779.length >= 2, "应有前后两处 779 规则，避免后写锁高盖掉");
  const joined = all779.join("\n");
  assert.ok(/#map-expand-all\s*\{\s*display:\s*none\s*!important/.test(joined));
  const last = all779[all779.length - 1];
  assert.ok(last.includes("#inquiry-archive"));
  assert.ok(last.includes("background: var(--ink)"));
  assert.ok(last.includes("color: #fff"));
  assert.ok(last.includes("flex-direction: column"), "窄屏顶栏改为纵排，避免和 Logo 挤在一行");
  assert.ok(last.includes(".u-top .search") && last.includes("flex-direction: row"), "搜索栏内部仍横排");
  assert.ok(last.includes("min-width: 0"));
  assert.ok(last.includes("--u-top-offset"));
  assert.ok(last.includes(".full-head"));
  assert.ok(last.includes("display: none !important") && last.includes("#map-view"));
  assert.ok(last.includes("height: auto"));

  const collect = (query) => {
    const out = [];
    let i = 0;
    while (true) {
      const hit = cssSrc.indexOf("@media " + query, i);
      if (hit < 0) break;
      out.push(mediaBlock(cssSrc.slice(hit), query.replace("@media ", "") === query ? query : query));
      i = hit + 10;
    }
    return out;
  };
  for (const query of ["(max-width: 1024px)", "(max-width: 1280px)", "(min-width: 1024px)", "(min-width: 1280px)"]) {
    for (const block of collect(query)) {
      assert.ok(!/#map-expand-all\s*\{\s*display:\s*none/.test(block), query + " 不得隐藏展开按钮");
      assert.ok(!block.includes("#inquiry-archive") || !/inquiry-archive[\s\S]*background:\s*var\(--ink\)/.test(block), query + " 不得改档案主按钮");
    }
  }
});

check("开场同一会话跳过走 sessionStorage，未写入时仍播，不用 localStorage", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const key = ui.LANDING_PLAYED_KEY;
  assert.equal(key, "divergence-map:landing-played");
  assert.ok(htmlSrc.includes("sessionStorage.getItem(\"" + key + "\")"));
  assert.ok(htmlSrc.includes("u-skip-landing"));
  assert.ok(htmlSrc.includes("is-landing"));
  // 提前内联脚本：在 body 开场 class 之前就能写上 html 标记，避免闪一帧
  const headEnd = htmlSrc.indexOf("</head>");
  const firstSess = htmlSrc.indexOf("sessionStorage.getItem");
  assert.ok(firstSess >= 0 && firstSess < headEnd, "头里就要读 sessionStorage");
  assert.ok(!htmlSrc.includes("localStorage.getItem(\"" + key + "\")"));
  assert.ok(!htmlSrc.includes("localStorage.setItem(\"" + key + "\")"));

  assert.ok(appSrc.includes("hasLandingPlayedSafe") || appSrc.includes("hasLandingPlayed"));
  assert.ok(appSrc.includes("markLandingPlayedSafe") || appSrc.includes("markLandingPlayed"));
  const play = appSrc.slice(appSrc.indexOf("function playLanding("), appSrc.indexOf("function playMapReveal("));
  assert.ok(play.includes("hasLandingPlayedSafe()"));
  assert.ok(play.includes("finishLanding(done)"));
  assert.ok(play.includes("prefersReducedMotion()"));
  assert.ok(play.includes("4300"), "不得压缩开场时长");
  assert.ok(play.includes("setTimeout(go, 600)"));
  assert.ok(!play.includes("localStorage"));

  const finish = appSrc.slice(appSrc.indexOf("function finishLanding("), appSrc.indexOf("function playLanding("));
  assert.ok(finish.includes("markLandingPlayedSafe()"));

  const sessCalls = [];
  const re = /sessionStorage\.(getItem|setItem)\(\s*[\"']([^\"']+)/g;
  let m;
  while ((m = re.exec(appSrc + "\n" + htmlSrc))) sessCalls.push(m[2]);
  assert.ok(sessCalls.includes(key));
  assert.ok(!(appSrc.includes("localStorage.getItem(\"" + key + "\")") || appSrc.includes("localStorage.setItem(\"" + key + "\")")));
});

check("档案抬头只留完整调查档案，不再含 INVESTIGATIVE DOSSIER", () => {
  assert.ok(!appSrc.includes("INVESTIGATIVE DOSSIER"));
  const m = appSrc.match(/class="dh-tag">([^<]*)</);
  assert.ok(m, "找不到 dh-tag 文案");
  assert.equal(m[1], "完整调查档案");
  assert.ok(!/[A-Za-z]/.test(m[1]));
});

check("档案分歧行和可见层标签不再写出 L1–L6，改用已有中文用语", () => {
  const start = appSrc.indexOf("const LAYER_META = {");
  const end = appSrc.indexOf("const LAYER_TIP = {");
  assert.ok(start > 0 && end > start, "可提取 layerFaceLabel");
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(appSrc.slice(start, end) + "\nmodule.exports = { layerFaceLabel, LAYER_FACE, LAYER_META };", sandbox);
  const { layerFaceLabel, LAYER_FACE, LAYER_META } = sandbox.module.exports;
  assert.equal(layerFaceLabel("L1"), "看事实");
  assert.equal(layerFaceLabel("L2"), "看预测");
  assert.equal(layerFaceLabel("L3"), "查规则");
  assert.equal(layerFaceLabel("L4"), "对词义");
  assert.equal(layerFaceLabel("L5"), "看取舍");
  assert.equal(layerFaceLabel("L6"), "利益");
  assert.equal(layerFaceLabel("L6"), LAYER_META.L6.name);
  assert.equal(layerFaceLabel("L3"), LAYER_FACE.L3);
  assert.equal(layerFaceLabel("LX"), "");

  const cruxBlock = appSrc.slice(appSrc.indexOf('sec("04", "f-crux"'), appSrc.indexOf('sec("05", "f-verdict"'));
  assert.ok(cruxBlock.includes("layerFaceLabel") || cruxBlock.includes("layerTipHtml"));
  assert.ok(!cruxBlock.includes("${esc(x.layer)}"));
  assert.ok(!cruxBlock.includes("}层 ·"));

  const claimFn = appSrc.slice(appSrc.indexOf("function renderClaimItems("), appSrc.indexOf("function openPositionCard("));
  assert.ok(claimFn.includes("layerFaceLabel(c.layer)"));
  assert.ok(!claimFn.includes("${esc(c.layer)} ${esc(layerName)}"));

  const labelLine = appSrc.split("\n").find((ln) => ln.includes("const layerLabel ="));
  assert.ok(labelLine && labelLine.includes("layerFaceLabel(c.layer)"));
  assert.ok(!labelLine.includes("c.layer || \"\""));

  const guide = appSrc.slice(appSrc.indexOf("layerGuideTbody.innerHTML"), appSrc.indexOf("function setReportLoading("));
  assert.ok(guide.includes("layerFaceLabel(k)"));
  assert.ok(!guide.includes("${k} ${m.title}"));
});


check("窄屏 779 顶栏强制多行：Logo、搜索、「规模」各占一行，不默认隐藏规模", () => {
  const all779 = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    all779.push(mediaBlock(cssSrc.slice(hit), "(max-width: 779px)"));
    from = hit + 10;
  }
  const last = all779[all779.length - 1];
  assert.ok(last.includes(".u-top .brand"));
  assert.ok(last.includes(".u-top .search"));
  assert.ok(last.includes(".u-top .u-depth") || last.includes(".u-top .depth-bar"));
  assert.ok(last.includes("flex-direction: column"));
  assert.ok(last.includes("max-width: 100%"));
  assert.ok(last.includes("flex-direction: row"));
  // 规模须保留，不得在 779 里把深度条整个藏掉
  assert.ok(!/\.u-top \.u-depth\s*\{\s*display:\s*none/.test(last));
  assert.ok(!/#depth-bar\s*\{\s*display:\s*none/.test(last));
  assert.ok(!cssSrc.includes("@media (max-width: 768px)"));
});

check("窄屏打开详情抽屉须全屏覆盖，压过 1024 的 220px !important，桌面并排规则仍在", () => {
  const all779 = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    all779.push(mediaBlock(cssSrc.slice(hit), "(max-width: 779px)"));
    from = hit + 10;
  }
  const last = all779[all779.length - 1];
  assert.ok(last.includes("position: fixed !important"), "抽屉须 fixed 覆盖");
  assert.ok(last.includes("width: 100% !important"));
  assert.ok(last.includes("--u-top-offset"));
  assert.ok(/is-panel \.inquiry[\s\S]*width:\s*100%\s*!important/.test(last));
  assert.ok(last.includes("is-view-sheet"));
  assert.ok(last.includes("#u-view-sheet"));

  const mq1024 = [];
  from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 1024px)", from);
    if (hit < 0) break;
    mq1024.push(mediaBlock(cssSrc.slice(hit), "(max-width: 1024px)"));
    from = hit + 10;
  }
  const text1024 = mq1024.join("\n");
  assert.ok(text1024.includes("width: 220px !important"));
  assert.ok(text1024.includes("width: 320px") || text1024.includes("flex-basis: 320px"));
  for (const block of mq1024) {
    assert.ok(!/is-panel #map-panel[\s\S]{0,200}position:\s*fixed/.test(block), "1024 不得把抽屉改成全屏覆盖");
  }
});

check("档案粘性目录锚点跟实测高度走，不写死 156px", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(htmlSrc.includes("scroll-margin-top:var(--u-dossier-nav-offset, 72px)") || htmlSrc.includes("scroll-margin-top: var(--u-dossier-nav-offset, 72px)"));
  assert.ok(!htmlSrc.includes("scroll-margin-top:156px"));
  assert.ok(!htmlSrc.includes("scroll-margin-top: 156px"));
  assert.ok(appSrc.includes("function syncDossierNavOffset("));
  assert.ok(appSrc.includes("--u-dossier-nav-offset"));
  assert.ok(appSrc.includes("syncDossierNavOffset()"));
});

check("空输入有提示：看结构走横幅，补充看法有文案，按钮不再写并进入", () => {
  assert.ok(appSrc.includes("bannerEl.hidden = false") || appSrc.includes('bannerEl.removeAttribute("hidden")'));
  assert.ok(appSrc.includes("请先写下你的看法"));
  assert.ok(appSrc.includes("记下这条看法"));
  assert.ok(!appSrc.includes("记下并进入"));
  assert.ok(appSrc.includes('document.addEventListener("pointerdown"'));
  assert.ok(appSrc.includes('t.closest("#qmeta")'));
  assert.ok(appSrc.includes("分母 ") && appSrc.includes("抽出的全部主张"));
  assert.ok(appSrc.includes("未归入立场、未纳入结构图"));
});

check("窄屏全屏抽屉正文可收缩，底栏 flex-shrink: 0 留在可见区", () => {
  const all779 = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    all779.push(mediaBlock(cssSrc.slice(hit), "(max-width: 779px)"));
    from = hit + 10;
  }
  const last = all779[all779.length - 1];
  assert.ok(/#map-panel[\s\S]*min-height:\s*0/.test(last), "全屏 #map-panel 须 min-height: 0");
  assert.ok(/#map-panel[\s\S]*overflow:\s*hidden/.test(last), "全屏 #map-panel 须 overflow: hidden");
  assert.ok(/#u-view-sheet[\s\S]*min-height:\s*0/.test(last), "全屏 #u-view-sheet 须一起收住");
  const bodyRule = last.slice(last.search(/#map-panel \.mp-body/));
  assert.ok(bodyRule.includes(".mp-body"), "须单独写 .mp-body 收缩规则");
  assert.ok(/min-height:\s*0/.test(bodyRule));
  assert.ok(/overflow:\s*auto/.test(bodyRule));
  const footRule = last.slice(last.search(/#map-panel \.mp-foot/));
  assert.ok(footRule.includes(".mp-foot"));
  assert.ok(/flex-shrink:\s*0/.test(footRule), ".mp-foot 须 flex-shrink: 0");
  assert.ok(last.includes("#u-view-body") || last.includes(".u-view-body"));
  assert.ok(last.includes("#u-view-foot") || last.includes(".u-view-foot"));
  assert.ok(last.includes("position: fixed !important"));
  assert.ok(last.includes("height: auto !important"));
  assert.ok(last.includes("bottom: 0 !important"));
  assert.ok(!cssSrc.includes("@media (max-width: 768px)"));
});

check("跳过开场时强制显示主界面，避免 is-landing 把 .u-app 藏成白屏", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(htmlSrc.includes("html.u-skip-landing #u-landing"));
  assert.ok(htmlSrc.includes("html.u-skip-landing .u-line.is-landing .u-app"));
  assert.ok(htmlSrc.includes("html.u-skip-landing .u-app"));
  const skipBlockStart = htmlSrc.indexOf("html.u-skip-landing #u-landing");
  const skipBlockEnd = htmlSrc.indexOf("</style>", skipBlockStart);
  const skipBlock = htmlSrc.slice(skipBlockStart, skipBlockEnd);
  assert.ok(/html\.u-skip-landing\s+#u-landing/.test(skipBlock));
  assert.ok(/html\.u-skip-landing\s+\.u-line\.is-landing\s+\.u-app/.test(skipBlock));
  assert.ok(/html\.u-skip-landing\s+\.u-app/.test(skipBlock));
  assert.ok(/visibility:\s*visible\s*!important/.test(skipBlock));
  assert.ok(/pointer-events:\s*auto\s*!important/.test(skipBlock));
  const headEnd = htmlSrc.indexOf("</head>");
  assert.ok(skipBlockStart > 0 && skipBlockStart < headEnd, "强制显示规则须写在 head，越早越好");
  assert.ok(htmlSrc.includes("sessionStorage.getItem(\"divergence-map:landing-played\")"));
});

check("搜索框不预填 996，首次仍打开预置，空搜仍提示", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const inputHit = htmlSrc.match(/<div class="search"><input\b([^>]*)>/);
  assert.ok(inputHit, "找得到顶栏搜索框");
  const attrs = inputHit[1];
  assert.ok(/placeholder="输入要分析的问题"/.test(attrs), "须有占位提示");
  assert.ok(/aria-label="输入要分析的问题"/.test(attrs), "aria-label 保持原口径");
  assert.ok(!/value="996/.test(attrs), "不得把 996 预填成 value");
  assert.ok(!/placeholder="[^"]*996/.test(attrs), "placeholder 不得写成 996 默认正文");
  const valueAttr = attrs.match(/\bvalue="([^"]*)"/);
  assert.ok(!valueAttr || valueAttr[1] === "", "value 须为空");

  const openStart = appSrc.indexOf("async function openQuestion(");
  const openEnd = appSrc.indexOf("\n  function updateInquiry(", openStart);
  assert.ok(openStart > 0 && openEnd > openStart, "可提取 openQuestion");
  const openFn = appSrc.slice(openStart, openEnd);
  assert.ok(!openFn.includes('if (!query && !live) query = "996 工作制合理吗"'), "空输入不得回退成 996");
  assert.ok(!openFn.includes("searchInput.value = query"), "openQuestion 不得把查询写回输入框");
  assert.ok(openFn.includes("请输入需要分析的问题后再试"));
  assert.ok(openFn.includes("inspectUserQuery"));
  assert.ok(openFn.includes("lookupPresetQuestion"));
  assert.ok(openFn.includes("{ fromPreset: true }"));
  assert.ok(openFn.includes("bypassSnapshot: true"));

  const play = appSrc.slice(appSrc.indexOf("playLanding(function"), appSrc.indexOf("playLanding(function") + 280);
  assert.ok(play.includes('openQuestion("996 工作制合理吗", { live: false })'), "开场结束后须显式秒开预置 996");
  assert.ok(!play.includes("searchInput && searchInput.value"), "首次打开不得依赖输入框里的预填");

  assert.ok(appSrc.includes('searchInput.value = next') && appSrc.includes('openQuestion(next, { live: false })'), "芯片仍可填入并打开该题");
});

check("左栏共识列表为描边和外光留出内边距，避免 overflow 裁切边框", () => {
  const start = cssSrc.lastIndexOf("2026-12-02: 左栏共识卡片暖金描边");
  assert.ok(start >= 0, "须有为本轮裁切补丁留下的规则");
  const block = cssSrc.slice(start, start + 500);
  assert.ok(block.includes("#inquiry-cons-list"));
  assert.ok(block.includes(".cons-mini-list"));
  const pad = block.match(/padding:\s*(\d+)px\s+(\d+)px\s+(\d+)px/);
  assert.ok(pad, "须写明上/左右/下内边距");
  assert.ok(Number(pad[1]) >= 6, "上内边距须能放下外光");
  assert.ok(Number(pad[2]) >= 8, "左右内边距须能放下描边和外光");
  assert.ok(Number(pad[3]) >= 8, "下内边距须能放下外光");
  const openRuleStart = cssSrc.lastIndexOf("#inquiry-cons-list.open");
  assert.ok(openRuleStart > 0);
  const openRule = cssSrc.slice(openRuleStart, openRuleStart + 220);
  assert.ok(/overflow-y:\s*auto/.test(openRule), "过长列表仍在列表内滚动");
});

check("左栏示例芯片不被口号或父级 overflow 裁切", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const start = cssSrc.lastIndexOf("2026-12-02: 左栏「试试这些问题」芯片贴着");
  assert.ok(start >= 0, "须有为本轮芯片裁切补丁留下的规则");
  const block = cssSrc.slice(start, start + 700);
  assert.ok(block.includes("#example-chips"));
  assert.ok(/overflow:\s*visible/.test(block), "芯片容器 overflow 须可见，避免自裁描边");
  assert.ok(/flex:\s*0 0 auto/.test(block), "芯片区域不得被 flex 压矮");
  const pad = block.match(/padding:\s*(\d+)px\s+(\d+)px\s+(\d+)px/);
  assert.ok(pad, "须写明上/左右/下内边距");
  assert.ok(Number(pad[1]) >= 2, "上内边距须能放下描边");
  assert.ok(Number(pad[2]) >= 4, "左右内边距须能放下第二行芯片左侧描边");
  assert.ok(Number(pad[3]) >= 12, "下内边距须高于底栏向上白影并与口号留出间隙");

  const hideRe = /\.u-line\.has-result\s+#example-chips\s*\{[^}]*display:\s*none/;
  assert.ok(!hideRe.test(cssSrc), "结果页不得再强制隐藏示例芯片");

  const updateStart = appSrc.indexOf("document.body.classList.toggle(\"has-result\"");
  assert.ok(updateStart >= 0, "updateInquiry 仍切换 has-result");
  const updateSlice = appSrc.slice(updateStart, updateStart + 280);
  assert.ok(!/chips\.hidden\s*=\s*Boolean\(S\s*&&/.test(updateSlice), "有结果时不得再把芯片 hidden");
  assert.ok(appSrc.includes('searchInput.value = next') && appSrc.includes('openQuestion(next, { live: false })'), "芯片点击仍打开对应预置题");
  assert.ok(htmlSrc.includes('id="example-chips"') && htmlSrc.includes("试试这些问题"), "不得删除芯片区域");
});

check("首页「试试这些问题」只露出三道已核预置题", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(appSrc.includes('const EXAMPLE_TOPICS = ["996 工作制合理吗", "彩礼该不该给", "父母要求上交工资合理吗"]'), "EXAMPLE_TOPICS 须只含三道已核题");
  assert.ok(!appSrc.includes('const EXAMPLE_TOPICS = ["996 工作制合理吗", "AI 会取代程序员吗", "房价还会涨吗"]'), "不得再把未核技术题或房价题列为首页入口");

  const start = htmlSrc.indexOf('id="example-chips"');
  assert.ok(start >= 0, "须有芯片区域");
  const end = htmlSrc.indexOf("</div>", start);
  const block = htmlSrc.slice(start, end);
  const qs = [...block.matchAll(/data-q="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(qs, ["996 工作制合理吗", "彩礼该不该给", "父母要求上交工资合理吗"], "HTML 花片须与 EXAMPLE_TOPICS 一致");
  assert.ok(!block.includes("AI 会取代程序员吗") && !block.includes("房价还会涨吗"), "首页花片不得再出现未核题");
  assert.equal(questions["996 工作制合理吗"].verified.count, 1);
  assert.equal(questions["彩礼该不该给"].verified.count, 1);
  assert.equal(questions["父母要求上交工资合理吗"].verified.count, 1);
});


check("换题立即清掉旧画面，预置芯片仍走 live:false", () => {
  const openStart = appSrc.indexOf("async function openQuestion(");
  const openEnd = appSrc.indexOf("\n  function updateInquiry(", openStart);
  const openFn = appSrc.slice(openStart, openEnd > openStart ? openEnd : openStart + 2500);
  assert.ok(appSrc.includes("function beginTopicSwitch("));
  assert.ok(appSrc.includes("showMapSkeleton(query)"));
  assert.ok(appSrc.includes("clearArchiveHash("));
  assert.ok(openFn.includes("beginTopicSwitch(query)"));
  assert.ok(appSrc.includes('openQuestion(next, { live: false })'), "芯片仍走预置");
  assert.ok(!/chip[\s\S]{0,200}openQuestion\([^)]*live:\s*true/.test(appSrc.slice(appSrc.indexOf("const chip"), appSrc.indexOf("const chip") + 500)));
});

check("空搜提示会在输入、芯片填入或成功打开后消失", () => {
  assert.ok(appSrc.includes("function hideEmptyQueryBanner("));
  assert.ok(appSrc.includes('请输入需要分析的问题后再试') && appSrc.includes("hideEmptyQueryBanner()"));
  assert.ok(appSrc.includes('searchInput.addEventListener("input"'));
});

check("展开分歧时把图例高度计入落位底边，总览仍用满高", () => {
  const start = appSrc.indexOf("function mapLayout(trackWires)");
  const end = appSrc.indexOf("function mapLayoutSoon(", start);
  assert.ok(start > 0 && end > start);
  const fn = appSrc.slice(start, end);
  assert.ok(fn.includes("legendReserve"));
  assert.ok(fn.includes("map-legend-v4"));
  assert.ok(fn.includes("overview ? H : layoutH"));
  assert.ok(fn.includes("mapRectsOverlap("));
});

check("关闭抽屉后不以程序化回焦保持置灰，须靠 focus-visible 才进入悬停态", () => {
  assert.ok(appSrc.includes("ignoreCardFocus"));
  const focusAt = appSrc.indexOf('b.addEventListener("focus"');
  const focusFn = appSrc.slice(focusAt, focusAt + 500);
  assert.ok(focusFn.includes("ignoreCardFocus"));
  assert.ok(focusFn.includes(":focus-visible"));
});

check("档案打开隐藏讨论泡，看法表单盖在档案之上，锚点用 f-sources", () => {
  assert.ok(appSrc.includes("reportOpen:"));
  assert.ok(cssSrc.includes("z-index: 80") && cssSrc.includes("#u-view-sheet"));
  assert.ok(appSrc.includes('switchToReportView("#f-sources")') || appSrc.includes("hideLabel"));
  assert.ok(appSrc.includes('moreHref || "#f-sources"') || appSrc.includes('href = moreHref || "#f-sources"'));
  assert.ok(appSrc.includes('block: "start"'));
});

check("拖拽可发现：grab 光标与图例轻提示", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(cssSrc.includes("cursor: grab"));
  assert.ok(cssSrc.includes("cursor: grabbing"));
  assert.ok(htmlSrc.includes("可拖拽卡片调整布局"));
});

check("看法句改为自适应 textarea，未勾选时禁用带依据继续", () => {
  assert.ok(appSrc.includes("extractedFieldHtml("));
  assert.ok(appSrc.includes("<textarea class=\\\"u-view-extracted\\\"") || appSrc.includes("textarea class=\\\"u-view-extracted\\\""));
  assert.ok(!appSrc.includes('你真正要表达的是</span><input type="text"'));
  assert.ok(appSrc.includes("goBtn.disabled = !any") || appSrc.includes("goBtn.disabled = !any;"));
  assert.ok(appSrc.includes("stripInternalIds("));
  assert.ok(appSrc.includes("bindAutosizeTextarea("));
});

check("字体改为官方分片并在 CSS 中正确引用，不再预载损坏的单文件", () => {
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const fontCss = fs.readFileSync(path.join(root, "public/fonts.css"), "utf8");
  assert.ok(htmlSrc.includes('href="fonts.css"'));
  assert.ok(fontCss.includes('font-family: \'Noto Sans SC\'') || fontCss.includes('font-family: "Noto Sans SC"') || fontCss.includes("font-family: 'Noto Sans SC'"));
  assert.ok(fontCss.includes("fonts/noto-sans-sc/"));
  assert.ok(fontCss.includes("fonts/noto-serif-sc/"));
  assert.ok(fontCss.includes("font-weight: 400 600"));
  assert.ok(!htmlSrc.includes("fonts/NotoSansSC.woff2"));
  assert.ok(!htmlSrc.includes("fonts/NotoSerifSC.woff2"));
  assert.ok(!cssSrc.includes("fonts/NotoSansSC.woff2"));
});

check("展开后图例停在画布底槽，溢出用文档流垫高可滚到底", () => {
  const start = appSrc.indexOf("function mapLayout(trackWires)");
  const end = appSrc.indexOf("function mapLayoutSoon(", start);
  const fn = appSrc.slice(start, end);
  assert.ok(fn.includes("is-legend-docked"));
  assert.ok(fn.includes("map-canvas-sizer"));
  assert.ok(fn.includes("sizer.style.height"));
  assert.ok(!fn.includes('sizer.style.cssText = "position:absolute'));
  assert.ok(cssSrc.includes("#map-stage.is-legend-docked"));
  assert.ok(cssSrc.includes("is-expanded-scroll"));
});

check("档案跳转补偿粘性栏，上一节标题滚到栏和顶栏之上", () => {
  assert.ok(cssSrc.includes("scroll-padding-top: var(--u-dossier-nav-offset") || cssSrc.includes("scroll-padding-top:var(--u-dossier-nav-offset"));
  assert.ok(cssSrc.includes("margin-top: 0 !important"));
  const start = appSrc.indexOf("function scrollDossierTarget");
  const fn = appSrc.slice(start, start + 1800);
  assert.ok(fn.includes("#fullBody h2.sec") || fn.includes(".fullBody h2.sec"));
  assert.ok(fn.includes("hideBelow"));
  assert.ok(fn.includes("legacyReport") || fn.includes("#fullBody"));
});

check("层标签说明只在悬停/标签自身获焦时弹，点卡片或蓝标会先收掉", () => {
  const start = appSrc.indexOf("function bindLayerTips()");
  const end = appSrc.indexOf("const LAYER_EXPLAIN", start);
  assert.ok(start >= 0 && end > start, "未找到 bindLayerTips");
  const fn = appSrc.slice(start, end);
  // 整张分歧卡/立场卡获焦不再当成触发源
  assert.ok(!fn.includes("ev.target === card"));
  assert.ok(!fn.includes('card.querySelector(".u-face-tip")'));
  // 捕获阶段的 pointerdown 兜底：点到标签与气泡之外立刻收掉
  assert.ok(fn.includes('addEventListener("pointerdown"'));
  assert.ok(fn.includes(", true)"));
  assert.ok(fn.includes("hideLayerTip()"));
  // 悬停标签仍显示、Esc 仍关闭
  assert.ok(fn.includes('addEventListener("mouseover"'));
  assert.ok(fn.includes('addEventListener("mouseout"'));
  assert.ok(fn.includes("scheduleHideLayerTip()"));
  assert.ok(fn.includes('ev.key === "Escape"'));
});

check("mapOpenNode 打开节点前先收掉层标签说明", () => {
  const start = appSrc.indexOf("function mapOpenNode(");
  assert.ok(start >= 0, "未找到 mapOpenNode");
  const fn = appSrc.slice(start, start + 400);
  assert.ok(fn.includes("hideLayerTip()"));
  assert.ok(fn.indexOf("hideLayerTip()") < fn.indexOf("closeMyViewSheet(true)"));
});

check("看法确认步的层依据不露内部编号，无单独依据时仍给提示", () => {
  const start = appSrc.indexOf("function renderMyViewConfirm(");
  const end = appSrc.indexOf("function readConfirmFields(", start);
  assert.ok(start >= 0 && end > start, "未找到 renderMyViewConfirm");
  const fn = appSrc.slice(start, end);
  // 层依据必须走 stripInternalIds，不得保留未清洗的 esc(c.text)
  assert.ok(fn.includes("esc(stripInternalIds(c.text))"));
  assert.ok(!fn.includes("esc(c.text)"));
  assert.ok(fn.includes("这次没有拆出单独的依据，也可以直接确认。"));
});

check("确认后写入本地立场的层依据文本同样洗掉内部编号", () => {
  const start = appSrc.indexOf("function readConfirmFields(");
  assert.ok(start >= 0, "未找到 readConfirmFields");
  const fn = appSrc.slice(start, start + 1200);
  assert.ok(fn.includes("text: stripInternalIds(c.text)"));
  assert.ok(!fn.includes("text: c.text }"));
});

check("新立场卡标题取确认过的短名，无短名才回退完整抽取句", () => {
  const uiSrc = fs.readFileSync(path.join(root, "public/ui-behavior.js"), "utf8");
  const start = uiSrc.indexOf("function stanceCardTitle(");
  assert.ok(start >= 0, "未找到 stanceCardTitle");
  const fn = uiSrc.slice(start, uiSrc.indexOf("function defaultStanceShortName(", start));
  // 顺序：短名 -> extracted -> my_summary -> 我的立场
  const iLabel = fn.indexOf("my_label || r.label || r.stance");
  const iExtracted = fn.indexOf("r.extracted");
  const iSummary = fn.indexOf("r.my_summary");
  assert.ok(iLabel > 0 && iExtracted > iLabel && iSummary > iExtracted, "优先级应为短名 > extracted > my_summary");
  assert.ok(/return label \|\| extracted \|\| summary \|\| "我的立场"/.test(fn));
  // app.js 在无 UIBehavior 时的兜底也要优先短名
  const fb = appSrc.slice(appSrc.indexOf("function attachMyViewsToGraph("));
  assert.ok(fb.includes("rec.my_label || rec.extracted || rec.my_summary || \"我的立场\""));
});

check("单方分歧的蓝标不写看两方交锋，点击落点不变", () => {
  const start = appSrc.indexOf("const first = (mapState.firstCheck");
  assert.ok(start >= 0, "未找到蓝标布置处");
  const block = appSrc.slice(start, appSrc.indexOf("badges.more.hidden = false", start));
  assert.ok(block.length > 200, "蓝标块切片异常");
  assert.ok(block.includes('relation_kind === "one_sided"'), "需区分单方分歧");
  assert.ok(/links\.length === 1/.test(block), "需兼容只连一方的情况");
  assert.ok(block.includes('"只有一方提出"'));
  assert.ok(block.includes('"看两方交锋"'));
  // 不得再写死带「看两方交锋」的整句
  assert.ok(!block.includes('"部分核实 · 看两方交锋"'));
  assert.ok(!block.includes('"可核对 · 看两方交锋"'));
  // 点击仍打开第一个可核分歧
  assert.ok(block.includes("mapOpenNode(first.id)"));
});

check("打开节点不重置左栏共识的收起状态，换题才恢复默认展开", () => {
  assert.ok(appSrc.includes("let consUserCollapsed = false"));
  const start = appSrc.indexOf("function updateInquiry(");
  const end = appSrc.indexOf("const kicker", start);
  const fn = appSrc.slice(start, appSrc.indexOf("if (path) path.textContent", start));
  assert.ok(fn.includes("consUserCollapsed"), "重建列表时需读回收起状态");
  assert.ok(!fn.includes('consList.classList.add("open")'), "不得无条件展开");
  assert.ok(/classList\.toggle\("open", consOpen\)/.test(fn));
  assert.ok(fn.includes("consUserCollapsed = !open"), "用户点收起/展开时需记住");
  const topicSwitch = appSrc.slice(appSrc.indexOf("function beginTopicSwitch("), appSrc.indexOf("async function openQuestion("));
  assert.ok(topicSwitch.includes("resetConsToggleState()"), "换题需恢复默认展开");
  assert.ok(end > start);
});

check("侧栏吸底按钮不压住展开论据，全屏仍分开", () => {
  assert.ok(cssSrc.includes(".u-line:not(.is-panel-full) #map-panel .mp-body"));
  const start = cssSrc.indexOf(".u-line:not(.is-panel-full) #map-panel .mp-body");
  const block = cssSrc.slice(start, start + 600);
  assert.ok(/padding-bottom:\s*30px/.test(block), "正文底部须留出让位");
  assert.ok(!/padding-bottom:\s*4px/.test(block));
  assert.ok(/mask-image/.test(block), "底部淡出保留");
  assert.ok(cssSrc.includes(".u-line:not(.is-panel-full) #map-panel #mp-enter .note-toggle"));
  // 全屏阅读的既有规则不动：仍有 28px 让位、无遮罩、无向上阴影
  const full = cssSrc.slice(cssSrc.indexOf(".u-line.is-panel-full #map-panel .mp-body {\n  -webkit-mask-image: none"));
  assert.ok(/padding-bottom:\s*28px/.test(full.slice(0, 300)));
  assert.ok(full.slice(0, 400).includes("mask-image: none"));
});

check("总览为图例预留底边，「我的立场」不落入图例带", () => {
  // 源码契约：总览不再用 legendReserve = 0，写死的 H-64 障碍已换成 legendReserve
  const start = appSrc.indexOf("function mapLayout(");
  const end = appSrc.indexOf("function mapLayoutSoon(", start);
  assert.ok(start >= 0 && end > start, "未找到 mapLayout");
  const fn = appSrc.slice(start, end);
  assert.ok(/legendReserve = \(legendHeight > 0 \? legendHeight : 40\) \+ legendBottom \+ 8/.test(fn), "总览须按图例高度预留");
  assert.ok(fn.includes("const legendBoundH"), "总览须有图例上边界");
  assert.ok(!fn.includes("H - 64"), "写死的 64px 障碍必须移除");
  assert.ok(/obstaclesForMine\.push\(\{ left: 0, top: Math\.max\(pad, H - legendReserve\)/.test(fn), "我的立场障碍须用 legendReserve");
  assert.ok(/const mineBoundH = overview \? legendBoundH : layoutH/.test(fn), "我的立场 boundH 须预先让位");
  assert.ok(/const boundH = legendBoundH/.test(fn), "重叠消除也须用图例上边界");
  // 2×3 槽位不改：仍以满高计算 anchors
  assert.ok(fn.includes("mapPositionAnchors(letterOrder.length, W, overview ? H : layoutH"), "2×3 锚点仍用满高");
});

check("图例预留的几何：各典型视口下我的立场卡与图例框不相交", () => {
  // 用源码里的纯函数做几何验证（不依赖浏览器）
  const grab = (name) => {
    const i = appSrc.indexOf("function " + name + "(");
    assert.ok(i >= 0, "未找到 " + name);
    let depth = 0;
    let j = appSrc.indexOf("{", i);
    const begin = j;
    for (; j < appSrc.length; j++) {
      if (appSrc[j] === "{") depth += 1;
      else if (appSrc[j] === "}") {
        depth -= 1;
        if (depth === 0) {
          j += 1;
          break;
        }
      }
    }
    assert.ok(begin > 0 && j > begin, name + " 提取失败");
    return appSrc.slice(i, j);
  };
  const sandbox = {};
  vm.runInNewContext(
    [grab("mapClampBox"), grab("mapRectsOverlap"), grab("mapFindSpot"), "this.api = { mapClampBox, mapRectsOverlap, mapFindSpot };"].join("\n"),
    sandbox
  );
  const { mapClampBox, mapRectsOverlap, mapFindSpot } = sandbox.api;

  const cases = [
    { w: 1280, h: 736, legendH: 30, bottomGap: 18 },
    { w: 1440, h: 836, legendH: 30, bottomGap: 18 },
    { w: 1280, h: 736, legendH: 32, bottomGap: 18 },
    { w: 900, h: 700, legendH: 30, bottomGap: 14 }
  ];
  for (const c of cases) {
    const pad = 16;
    const posW = 210;
    const mineH = 112;
    const legendReserve = c.legendH + c.bottomGap + 8;
    const legendBoundH = Math.max(pad * 2 + 96, c.h - legendReserve);
    const legendBand = { left: 0, top: c.h - legendReserve, w: c.w, h: legendReserve };
    const obstacles = [legendBand];
    const box = mapFindSpot(Math.round(c.w * 0.36), Math.round(legendBoundH * 0.36), posW, mineH, c.w, legendBoundH, pad, obstacles, 16);
    assert.equal(mapRectsOverlap(box, legendBand, 0), false, `${c.w}x${c.h} 我的立场与图例相交`);
    assert.ok(box.top + mineH <= legendBand.top, `${c.w}x${c.h} 卡底越过了图例上沿`);
    assert.ok(box.top >= pad && box.top + mineH <= c.h - pad, `${c.w}x${c.h} 卡超出画布`);

    // 极端情况：上半屏全被占满，mapFindSpot 退回 seed 也必须仍被夹在图例之上
    const full = [{ left: 0, top: 0, w: c.w, h: legendBand.top }];
    const fallback = mapClampBox(
      mapFindSpot(pad, c.h - mineH - pad, posW, mineH, c.w, legendBoundH, pad, full, 16).left,
      mapFindSpot(pad, c.h - mineH - pad, posW, mineH, c.w, legendBoundH, pad, full, 16).top,
      posW,
      mineH,
      c.w,
      legendBoundH,
      pad
    );
    assert.ok(fallback.top + mineH <= legendBand.top, `${c.w}x${c.h} 退路仍压住图例`);
  }
});

check("窄屏档案对齐顶栏底边，且打开档案时收起提示残条", () => {
  const start = appSrc.indexOf("function syncNarrowTopOffset(");
  assert.ok(start >= 0, "未找到 syncNarrowTopOffset");
  const fn = appSrc.slice(start, appSrc.indexOf("function syncNarrowReportChrome(", start));
  // 窄屏用顶栏可视底边，而不是只取 height
  assert.ok(/Math\.ceil\(rect\.bottom\)/.test(fn), "窄屏 --u-top-offset 应用顶栏 bottom");
  assert.ok(fn.includes('setProperty("--u-top-offset"'), "仍需写入 --u-top-offset");
  // 档案开关后收/放提示条
  const chrome = appSrc.slice(appSrc.indexOf("function syncNarrowReportChrome("), appSrc.indexOf("function syncDossierNavOffset("));
  assert.ok(chrome.includes('classList.toggle("is-narrow-report"'), "需切换 is-narrow-report");
  assert.ok(chrome.includes("reportPanelEl.hidden"), "需以档案可见性为准");
  const resync = appSrc.slice(appSrc.indexOf("function resyncAfterReportToggle("), appSrc.indexOf("function syncDossierNavOffset("));
  assert.ok(resync.includes("document.fonts.ready"), "字体后加载需再量一次");
  assert.ok(resync.includes("requestAnimationFrame"), "显示后再用 rAF 量一次");

  // 打开/关闭档案都走同一套重对齐
  const openFn = appSrc.slice(appSrc.indexOf("function switchToReportView("), appSrc.indexOf("function switchToMapView("));
  assert.ok(openFn.indexOf("reportPanelEl.hidden = false") < openFn.indexOf("resyncAfterReportToggle()"), "测量须在显示之后");
  const closeFn = appSrc.slice(appSrc.indexOf("function switchToMapView("), appSrc.indexOf("function switchToMapView(") + 900);
  assert.ok(closeFn.includes("resyncAfterReportToggle()"), "关闭档案后需恢复提示条");

  // CSS：提示条只在窄屏、且仅在档案打开时隐藏；不得写死 146px
  assert.ok(!cssSrc.includes("146px"), "不得把 146px 写成死值");
  assert.ok(cssSrc.includes("var(--u-top-offset, 140px)"), "CSS 回退值仍保留 140px");
  assert.ok(/\.u-line\.is-narrow-report \.u-narrow-hint\s*\{[^}]*visibility:\s*hidden/.test(cssSrc));
  const narrow = mediaBlock(cssSrc, "(max-width: 779px)");
  assert.ok(narrow.includes("is-narrow-report"), "隐藏提示条的规则须在窄屏媒体查询内");
  assert.ok(!/is-narrow-report[\s\S]{0,80}display:\s*none/.test(cssSrc), "不要用 display:none 影响测量");
  // 桌面档案仍是 64px，未被抬高/压低
  const desk = mediaBlock(cssSrc, "(min-width: 780px)");
  assert.ok(/top:\s*64px !important/.test(desk), "桌面档案 top:64px 不得被改");
});

check("总览用实时矩形兜底把卡抬出图例带（不信首帧 H）", () => {
  const start = appSrc.indexOf("function clampNodesOutOfLegendBand(");
  assert.ok(start >= 0, "缺少 clampNodesOutOfLegendBand");
  const fn = appSrc.slice(start, appSrc.indexOf("function mapLayout(", start));
  assert.ok(/legendEl\.getBoundingClientRect\(\)/.test(fn), "必须用实时 legend 矩形");
  assert.ok(/mapCanvasEl\.getBoundingClientRect\(\)/.test(fn), "必须用实时 canvas 矩形");
  assert.ok(/legendRect\.top - canvasRect\.top/.test(fn), "按视口坐标回推带顶");
  assert.ok(/if \(bottom <= bandTop\) continue/.test(fn), "已合规的卡不动（幂等）");
  assert.ok(fn.includes('style.setProperty("--y"'), "修正后要同步 --y");
  assert.ok(fn.includes("mapState.expandLevel === \"expanded\"") || fn.includes('mapState.expandLevel === "expanded"'), "展开停槽不得夹紧");

  const layoutFn = appSrc.slice(appSrc.indexOf("function mapLayout("), appSrc.indexOf("function mapLayoutSoon("));
  assert.ok(layoutFn.includes("clampNodesOutOfLegendBand()"), "mapLayout 总览末尾须调夹紧");
  assert.ok(/requestAnimationFrame\(function \(\) \{[\s\S]{0,200}clampNodesOutOfLegendBand\(\)/.test(layoutFn), "下一帧需再夹一次（高度/尺寸稳定后）");
  assert.ok(/new ResizeObserver/.test(appSrc), "画布尺寸变化需自动重排");
  assert.ok(/document\.fonts\.ready[\s\S]{0,160}mapLayoutSoon/.test(appSrc), "字体就绪后需重排");
});

check("窄屏档案贴齐顶栏底边，提示条用 :has() 兜底隐藏", () => {
  const narrowBlocks = [];
  let from = 0;
  while (true) {
    const hit = cssSrc.indexOf("@media (max-width: 779px)", from);
    if (hit < 0) break;
    const start = cssSrc.indexOf("{", hit);
    let depth = 0;
    let end = start;
    for (; end < cssSrc.length; end++) {
      if (cssSrc[end] === "{") depth += 1;
      else if (cssSrc[end] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    narrowBlocks.push(cssSrc.slice(start, end));
    from = hit + 10;
  }
  assert.ok(narrowBlocks.length >= 2, "应有两处窄屏媒体查询");
  const joined = narrowBlocks.join("\n");
  // 两处 inset 都要把 .view-full 的 margin-top 清零（否则顶栏下漏 14px 缝）
  const marginResets = (joined.match(/margin-top:\s*0 !important/g) || []).length;
  assert.ok(marginResets >= 2, "两处窄屏档案规则都要清零 margin-top，实际 " + marginResets);
  assert.ok(/:has\(#report-panel:not\(\[hidden\]\)\)/.test(joined), "需 :has() 兜底，不依赖 JS 类");
  assert.ok(/\.u-line\.is-narrow-report \.u-narrow-hint/.test(joined), "保留 JS 类规则");
  assert.ok(/visibility:\s*hidden/.test(joined));
  assert.ok(!/is-narrow-report[\s\S]{0,80}display:\s*none/.test(cssSrc), "不要用 display:none 影响测量");
  assert.ok(!cssSrc.includes("146px") && !cssSrc.includes("170px"), "不得写死 146/170");
  // 桌面归档仍 64px，且桌面块里不得出现我们新加的 margin 清零影响
  const desk = mediaBlock(cssSrc, "(min-width: 780px)");
  assert.ok(/top:\s*64px !important/.test(desk));
});

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log("product-retake: all passed");
