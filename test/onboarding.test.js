"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ui = require("../public/ui-behavior.js");

const root = path.join(__dirname, "..");
const appSrc = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
const cssSrc = fs.readFileSync(path.join(root, "public/u-line.css"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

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

function mockStore(initial) {
  const store = Object.assign({}, initial || {});
  return {
    store,
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null;
    },
    setItem(k, v) {
      this.store[k] = String(v);
    }
  };
}

function throwingStore() {
  return {
    getItem() { throw new Error("denied"); },
    setItem() { throw new Error("denied"); }
  };
}

check("package.json dependencies 仍为空对象", () => {
  assert.deepEqual(pkg.dependencies, {});
});

check("引导存储键与开场同一前缀，完成或跳过会写入 local，失败则退到 session", () => {
  assert.equal(ui.ONBOARDING_DONE_KEY, "divergence-map:onboarding-done");
  assert.ok(ui.ONBOARDING_DONE_KEY.startsWith("divergence-map:"));

  const local = mockStore();
  const sess = mockStore();
  assert.equal(ui.hasOnboardingDone(local, sess), false);
  assert.equal(ui.markOnboardingDone(local, sess), true);
  assert.equal(local.store[ui.ONBOARDING_DONE_KEY], "1");
  assert.equal(sess.store[ui.ONBOARDING_DONE_KEY], "1");
  assert.equal(ui.hasOnboardingDone(local, sess), true);

  const local2 = throwingStore();
  const sess2 = mockStore();
  assert.equal(ui.hasOnboardingDone(local2, sess2), false);
  assert.equal(ui.markOnboardingDone(local2, sess2), true);
  assert.equal(sess2.store[ui.ONBOARDING_DONE_KEY], "1");
  assert.equal(ui.hasOnboardingDone(local2, sess2), true);

  const both = throwingStore();
  assert.equal(ui.markOnboardingDone(both, both), false);
  assert.equal(ui.hasOnboardingDone(both, both), false);
});

check("未完成引导时，开场结束后且主界面就绪才启动；完成后再进入不再启动", () => {
  assert.equal(ui.shouldStartOnboarding({ done: false, alreadyOpen: false, landing: true, waiting: false, mainReady: true }), false);
  assert.equal(ui.shouldStartOnboarding({ done: false, alreadyOpen: false, landing: false, waiting: true, mainReady: true }), false);
  assert.equal(ui.shouldStartOnboarding({ done: false, alreadyOpen: false, landing: false, waiting: false, mainReady: false }), false);
  assert.equal(ui.shouldStartOnboarding({ done: false, alreadyOpen: true, landing: false, waiting: false, mainReady: true }), false);
  assert.equal(ui.shouldStartOnboarding({ done: true, alreadyOpen: false, landing: false, waiting: false, mainReady: true }), false);
  assert.equal(ui.shouldStartOnboarding({ done: false, alreadyOpen: false, landing: false, waiting: false, mainReady: true }), true);

  const maybe = appSrc.slice(appSrc.indexOf("function maybeStartGuide()"), appSrc.indexOf("function mapCurve("));
  assert.ok(maybe.includes("hasOnboardingDoneSafe()"));
  assert.ok(maybe.includes("is-landing"));
  assert.ok(maybe.includes("mapState.bootDone"));
  assert.ok(maybe.includes("u-onboarding"));

  const finish = appSrc.slice(appSrc.indexOf("function finishMapReveal()"), appSrc.indexOf("function cueDepthOnce("));
  assert.ok(finish.includes("maybeStartGuide()"));
  assert.ok(!appSrc.includes("if (/996/.test(query)) guidePending"));
  assert.ok(!appSrc.includes("dm_guide_dismissed_v1"));

  const play = appSrc.slice(appSrc.indexOf("function playLanding("), appSrc.indexOf("function playMapReveal("));
  assert.ok(!play.includes("maybeStartGuide("));
  const finLanding = appSrc.slice(appSrc.indexOf("function finishLanding("), appSrc.indexOf("function playLanding("));
  assert.ok(!finLanding.includes("maybeStartGuide("));
});

check("四步目标与文案、下一步/完成/跳过控件存在", () => {
  const steps = ui.ONBOARDING_STEPS;
  assert.equal(steps.length, 4);
  assert.equal(steps[0].id, "map");
  assert.equal(steps[1].id, "check");
  assert.equal(steps[2].id, "start");
  assert.equal(steps[3].id, "chips");
  assert.ok(steps[0].text.includes("共识、立场和分歧"));
  assert.ok(steps[1].text.includes("已核对的依据"));
  assert.ok(steps[2].text.includes("从这一处往下看"));
  assert.ok(steps[3].text.includes("同一套方法"));
  assert.equal(steps[0].nextLabel, "下一步");
  assert.equal(steps[1].nextLabel, "下一步");
  assert.equal(steps[2].nextLabel, "下一步");
  assert.equal(steps[3].nextLabel, "完成");
  assert.ok(steps[0].targets.includes("#map-stage"));
  assert.ok(!steps[0].targets.includes("#inquiry"));
  assert.ok(steps[1].targets.includes("#u-badge-check"));
  assert.ok(steps[2].targets.includes("#map-guide-btn"));
  assert.ok(steps[3].targets.includes("#example-chips"));
  const htmlSrc = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const chipStart = htmlSrc.indexOf('id="example-chips"');
  const chipBlock = htmlSrc.slice(chipStart, htmlSrc.indexOf("</div>", chipStart));
  const chipQs = [...chipBlock.matchAll(/data-q="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(chipQs.length >= 2, "第 4 步高亮的须是真实花片区域，至少两枚可点花片");
  assert.ok(chipBlock.includes("试试这些问题"));
  assert.ok((steps[0].fallbacks || []).includes("#inquiry-stats"));
  assert.ok((steps[1].fallbacks || []).includes("#inquiry-stats .stat.ok"));

  const html = appSrc.slice(appSrc.indexOf("el.innerHTML = '"), appSrc.indexOf("document.body.appendChild(el);"));
  assert.ok(html.includes("u-onb-skip") && html.includes("跳过"));
  assert.ok(html.includes("u-onb-next"));
  assert.ok(html.includes("u-onb-text"));
  assert.ok(!appSrc.includes("换题前先选规模"));
});

check("resolveOnboardingTarget 先用真实可见节点，窄屏地图隐藏时落到左栏统计", () => {
  function el(id, opts) {
    const o = opts || {};
    return {
      id,
      hidden: Boolean(o.hidden),
      style: { display: o.display || "" },
      getAttribute(name) { return name === "aria-hidden" ? (o.ariaHidden || null) : null; },
      getBoundingClientRect() {
        if (o.display === "none" || o.zero) return { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
        const w = o.w == null ? 100 : o.w;
        const h = o.h == null ? 40 : o.h;
        return { width: w, height: h, left: 10, top: 10, right: 10 + w, bottom: 10 + h };
      }
    };
  }
  const mapStage = el("map-stage");
  const stats = el("inquiry-stats");
  const badge = el("u-badge-check", { display: "none" });
  const okStat = el("stat-ok", { w: 80, h: 36 });
  const nodes = {
    "#map-stage": mapStage,
    "#map-view": el("map-view", { display: "none" }),
    "#inquiry-stats": stats,
    "#u-badge-check": badge,
    "#inquiry-stats .stat.ok": okStat,
    "#map-guide-btn": el("map-guide-btn"),
    "#example-chips": el("example-chips")
  };
  const doc = { querySelector(sel) { return nodes[sel] || null; } };
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[0], doc).el, mapStage);
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[1], doc).selector, "#inquiry-stats .stat.ok");

  const narrow = {
    querySelector(sel) {
      if (sel === "#map-stage" || sel === "#map-view" || sel === "#u-badge-check") {
        return el("hidden-map", { display: "none" });
      }
      return nodes[sel] || null;
    }
  };
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[0], narrow).selector, "#inquiry-stats");
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[1], narrow).selector, "#inquiry-stats .stat.ok");
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[2], narrow).selector, "#map-guide-btn");
  assert.equal(ui.resolveOnboardingTarget(ui.ONBOARDING_STEPS[3], narrow).selector, "#example-chips");
});

check("点跳过或最后完成会关掉引导、写入存储，且不挡主界面", () => {
  const skipClick = appSrc.slice(appSrc.indexOf('el.querySelector(".u-onb-skip")'), appSrc.indexOf('el.querySelector(".u-onb-next")'));
  assert.ok(skipClick.includes("finishOnboarding()"));
  const nextClick = appSrc.slice(appSrc.indexOf('el.querySelector(".u-onb-next")'), appSrc.indexOf("if (!onboardingBound)"));
  assert.ok(nextClick.includes("finishOnboarding()"));
  assert.ok(nextClick.includes("steps.length - 1"));
  const finishFn = appSrc.slice(appSrc.indexOf("function finishOnboarding()"), appSrc.indexOf("function onOnboardingKey("));
  assert.ok(finishFn.includes("markOnboardingDoneSafe()"));
  assert.ok(finishFn.includes("teardownOnboardingDom()"));
  const tear = appSrc.slice(appSrc.indexOf("function teardownOnboardingDom()"), appSrc.indexOf("function finishOnboarding()"));
  assert.ok(tear.includes('getElementById("u-onboarding")'));
  assert.ok(tear.includes("removeChild"));
  assert.ok(tear.includes("is-onboarding"));
  const keyFn = appSrc.slice(appSrc.indexOf("function onOnboardingKey("), appSrc.indexOf("function onOnboardingTargetClick("));
  assert.ok(keyFn.includes("Escape"));
  assert.ok(keyFn.includes("finishOnboarding()"));
  const clickFn = appSrc.slice(appSrc.indexOf("function onOnboardingTargetClick("), appSrc.indexOf("function onOnboardingRelayout("));
  assert.ok(clickFn.includes("finishOnboarding()"));
  assert.ok(clickFn.includes("onboardingTarget"));
});

check("引导层叠高于窄屏抽屉，完成后拆除；减动效时取消脉冲", () => {
  const blockStart = cssSrc.indexOf("新用户四步功能引导");
  assert.ok(blockStart > 0);
  const block = cssSrc.slice(blockStart, blockStart + 2200);
  assert.ok(/z-index:\s*36/.test(block));
  assert.ok(block.includes("prefers-reduced-motion"));
  assert.ok(block.includes("animation: none !important"));
  assert.ok(cssSrc.includes("u-onb-pulse"));
  assert.ok(appSrc.includes("prefersReducedMotion()"));
  assert.ok(appSrc.includes("is-pulse"));
  assert.ok(appSrc.includes("teardownOnboardingDom()"));
  // 窄屏不要直接关掉引导
  assert.ok(!/max-width:\s*779px[^}]*#u-onboarding[^}]*display:\s*none/s.test(cssSrc));
  assert.ok(appSrc.includes("scrollIntoView"));
});

check("placeOnboardingCard 避开高亮区，大地图时落到左侧空隙", () => {
  const map = { left: 400, top: 80, width: 860, height: 700 };
  const pos = ui.placeOnboardingCard(map, { width: 1280, height: 800 }, { width: 300, height: 140 });
  assert.equal(pos.side, "left");
  assert.ok(pos.left + 300 <= 400 + 1, "card should sit left of the map");
  const compact = { left: 16, top: 120, width: 358, height: 72 };
  const below = ui.placeOnboardingCard(compact, { width: 390, height: 844 }, { width: 320, height: 140 });
  assert.equal(below.side, "below");
  assert.ok(below.top >= 120 + 72);
  const chips = { left: 32, top: 516, width: 339, height: 88 };
  const beside = ui.placeOnboardingCard(chips, { width: 1280, height: 800 }, { width: 300, height: 140 });
  assert.equal(beside.side, "right");
  assert.ok(beside.left >= 32 + 339);
});

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log("onboarding: all passed");
