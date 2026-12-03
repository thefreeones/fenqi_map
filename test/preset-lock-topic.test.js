"use strict";

/**
 * 维稳验收：996 / 彩礼 refresh 路径锁住预置挂载，live merge 不覆盖 questions.json，
 * 话题层可亮出对口已核命题，但分歧句挂「可直接核对」仍须过闸门。
 * 不调真实 LLM / 591 搜索，不写 .env，不改预置快照文件。
 */

const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const {
  assertFactMatch,
  inferQuestionTopicDomain,
  inferFactTopicDomain
} = require(path.join(root, "src/core/fact-match"));
const {
  applyLockedPresetMounts,
  finalizeLiveMergeAnalysis,
  isLockedPresetQuestion,
  mayWriteQuestionsFile,
  questionsFileDigest,
  QUESTIONS_PATH,
  refuseQuestionsFileWrite,
  attachTopicLibraryFacts,
  listTopicLibraryFacts
} = require(path.join(root, "src/core/preset-lock"));
const snapshots = require(path.join(root, "src/core/result-snapshot"));
const { handler } = require(path.join(root, "handler"));
const { validateAnalysis } = require(path.join(root, "src/core/validate"));
const { loadFactCandidates } = require(path.join(root, "src/core/merge"));

const questions = JSON.parse(fs.readFileSync(path.join(root, "public/data/questions.json"), "utf8"));
const { factsMap } = loadFactCandidates([], "");

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(() => {
      if (typeof snapshots.resetSnapshotsForTests === "function") snapshots.resetSnapshotsForTests();
    })
    .then(fn)
    .then(() => {
      passed += 1;
      console.log("PASS", name);
    })
    .catch((err) => {
      console.error("FAIL", name);
      console.error(err && err.stack ? err.stack : err);
      process.exitCode = 1;
    });
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function findCrux(analysis, needle) {
  const list = analysis && Array.isArray(analysis.cruxes) ? analysis.cruxes : [];
  return list.find((c) => c && String(c.question || "").includes(needle)) || null;
}

function mountedRefs(analysis) {
  const list = analysis && Array.isArray(analysis.cruxes) ? analysis.cruxes : [];
  return list
    .filter((c) => c && typeof c.verdict_ref === "string" && c.verdict_ref.trim())
    .map((c) => ({ q: c.question, ref: c.verdict_ref, label: c.verdict && c.verdict.label }));
}

function live996RemountedToP010() {
  const preset = questions["996 工作制合理吗"];
  assert.ok(preset, "缺少 996 预置题");
  const live = clone(preset);
  const p010 = factsMap.get("P010");
  assert.ok(p010, "缺少 P010");
  // 复现 2026-12-02 对照：c0 问句被改写，改挂 P010「属实」
  live.cruxes[0] = {
    ...live.cruxes[0],
    question: "996的工时投入是否还能带来相应产出？",
    verdict_ref: "P010",
    verdict: {
      label: "属实",
      coverage: "full",
      evidence: p010.basis_title,
      as_of: p010.as_of,
      basis_title: p010.basis_title,
      basis_text: p010.basis_text,
      basis_url: p010.basis_url,
      scope_note: "典型案例 1 对 996 工时规章效力的认定"
    }
  };
  if (live.cruxes[2]) {
    live.cruxes[2] = {
      ...live.cruxes[2],
      verdict_ref: "P010",
      verdict: {
        label: "属实",
        coverage: "full",
        evidence: p010.basis_title,
        as_of: p010.as_of,
        basis_title: p010.basis_title,
        basis_text: p010.basis_text,
        basis_url: p010.basis_url,
        scope_note: "同一条典型案例 1"
      }
    };
  }
  live.verdict_bar = [
    {
      checked: p010.claim,
      basis: p010.basis_title,
      basis_url: p010.basis_url,
      as_of: p010.as_of,
      scope_note: "早9时至晚9时、每周工作6天的规章应认定无效",
      coverage: "full",
      label: "属实"
    }
  ];
  return validateAnalysis(live, { claims: collectClaims(live) });
}

function liveCailiUnmounted() {
  const preset = questions["彩礼该不该给"];
  assert.ok(preset, "缺少彩礼预置题");
  const live = clone(preset);
  const p013 = factsMap.get("P013");
  assert.ok(p013, "缺少 P013");
  live.cruxes = live.cruxes.map((c) => {
    if (c && c.verdict_ref === "P011") {
      return {
        ...c,
        question: "彩礼是不是礼俗上的必要开支？",
        verdict_ref: "P013",
        verdict: {
          label: "属实",
          coverage: "full",
          evidence: p013.basis_title,
          as_of: p013.as_of,
          basis_title: p013.basis_title,
          basis_text: p013.basis_text,
          basis_url: p013.basis_url,
          scope_note: p013.scope_note
        }
      };
    }
    return c;
  });
  live.verdict_bar = [
    {
      checked: p013.claim,
      basis: p013.basis_title,
      basis_url: p013.basis_url,
      as_of: p013.as_of,
      scope_note: p013.scope_note,
      label: "属实",
      coverage: "full"
    }
  ];
  return validateAnalysis(live, { claims: collectClaims(live) });
}

function collectClaims(analysis) {
  const claims = [];
  for (const pos of analysis.positions || []) {
    for (const c of pos.claims || []) claims.push(c);
  }
  return claims;
}

function appJsContract() {
  return fs.readFileSync(path.join(root, "public/app.js"), "utf8");
}

async function callHandler({ method, pathName, query, body }) {
  const event = {
    httpMethod: method,
    path: pathName,
    queryStringParameters: query || {},
    headers: { "content-type": "application/json" },
    body: body === undefined || body === null ? "" : typeof body === "string" ? body : JSON.stringify(body),
    isBase64Encoded: false
  };
  const result = await handler(event, {});
  let parsed = null;
  try {
    parsed = JSON.parse(result.body || "null");
  } catch {
    parsed = result.body;
  }
  return { status: result.statusCode, body: parsed };
}

async function run() {
  await test("锁范围：仅 996 与彩礼，不含父母题", () => {
    assert.equal(isLockedPresetQuestion("996 工作制合理吗"), true);
    assert.equal(isLockedPresetQuestion("996工作制合理吗？"), true);
    assert.equal(isLockedPresetQuestion("彩礼该不该给"), true);
    assert.equal(isLockedPresetQuestion("父母要求上交工资合理吗"), false);
    assert.equal(isLockedPresetQuestion("AI 会取代程序员吗"), false);
    assert.equal(mayWriteQuestionsFile("996 工作制合理吗"), false);
    assert.equal(mayWriteQuestionsFile("任意新题"), false);
  });

  await test("996 live refresh：改挂 P010 后仍锁回 P018「部分核实」，产出句卸挂", () => {
    const live = live996RemountedToP010();
    assert.equal(findCrux(live, "工时投入").verdict_ref, "P010");
    assert.ok(!findCrux(live, "支付加班费或劳动者自愿"), "对照用例在上锁前已改写 c0 问句");

    const locked = applyLockedPresetMounts(live, "996 工作制合理吗");
    const presetCrux = findCrux(locked, "支付加班费或劳动者自愿");
    assert.ok(presetCrux, "必须补回预置已核分歧句");
    assert.equal(presetCrux.verdict_ref, "P018");
    assert.equal(presetCrux.verdict.label, "部分核实");
    assert.equal(presetCrux.verdict.coverage, "partial");
    assert.match(String(presetCrux.verdict.scope_note || ""), /核了自愿放弃这一半，没核支付加班费能否使 996 合法/);

    const outputCrux = findCrux(locked, "工时投入");
    assert.ok(outputCrux, "实时改写的产出句应保留，但不得继续挂依据");
    assert.equal(outputCrux.verdict_ref, null);
    assert.equal(outputCrux.verdict.label, "暂未核查");

    const refs = mountedRefs(locked);
    assert.deepEqual(refs.map((r) => r.ref), ["P018"]);
    assert.ok(!refs.some((r) => r.ref === "P010"), "不得把 P010 留在任何分歧句上");

    assert.equal(locked.verdict_bar.length, 1);
    assert.equal(locked.verdict_bar[0].label, "部分核实");
    assert.match(String(locked.verdict_bar[0].checked || ""), /放弃加班费/);
    assert.ok(!String(locked.verdict_bar[0].checked || "").includes("早9时至晚9时"));
    assert.equal(locked.verified.count, 1);
    assert.equal(locked.verified.cruxes_with_basis, 1);
  });

  await test("彩礼 live refresh：改挂后仍锁回 P011，不挂空", () => {
    const live = liveCailiUnmounted();
    assert.ok(!findCrux(live, "自愿赠与还是借婚姻索取财物") || findCrux(live, "自愿赠与还是借婚姻索取财物").verdict_ref !== "P011");

    const locked = applyLockedPresetMounts(live, "彩礼该不该给");
    const presetCrux = findCrux(locked, "自愿赠与还是借婚姻索取财物");
    assert.ok(presetCrux, "必须补回预置已核分歧句");
    assert.equal(presetCrux.verdict_ref, "P011");
    assert.equal(presetCrux.verdict.label, "属实");
    const refs = mountedRefs(locked);
    assert.deepEqual(refs.map((r) => r.ref), ["P011"]);
    assert.equal(locked.verdict_bar.length, 1);
    assert.match(String(locked.verdict_bar[0].checked || ""), /借婚姻索取财物/);
    assert.equal(locked.verified.count, 1);
  });

  await test("finalizeLiveMergeAnalysis：上锁后附话题层依据库，且不把库内命题自动挂到分歧句", () => {
    const live = live996RemountedToP010();
    const final = finalizeLiveMergeAnalysis(live, "996 工作制合理吗");
    assert.ok(Array.isArray(final.topic_library_facts));
    const ids = final.topic_library_facts.map((f) => f.id);
    assert.ok(ids.includes("P018"), "话题层应亮出 P018");
    assert.ok(ids.includes("P010"), "话题层可以亮出同域 P010，供查阅");
    assert.ok(ids.includes("P006"), "同属劳动域的已核命题可出现在话题层");
    assert.ok(!ids.includes("P011"), "彩礼命题不得因 996 话题被列入");
    const refs = mountedRefs(final);
    assert.deepEqual(refs.map((r) => r.ref), ["P018"]);
    assert.ok(!refs.some((r) => r.ref === "P010" || r.ref === "P006"));
  });

  await test("live merge / snapshots.put 不得覆盖 questions.json 预置快照", () => {
    const before = questionsFileDigest();
    const live = live996RemountedToP010();
    const saved = snapshots.put({
      question: "996 工作制合理吗",
      depth: "normal",
      search: { items: [], groups: [] },
      analysis: live
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.persistedToQuestionsFile, false);
    const afterPut = questionsFileDigest();
    assert.equal(afterPut, before, "put 之后 questions.json 摘要不得变化");

    const hit = snapshots.get("996 工作制合理吗", "normal");
    assert.ok(hit && hit.analysis);
    const refs = mountedRefs(hit.analysis);
    assert.deepEqual(refs.map((r) => r.ref), ["P018"]);
    assert.equal(findCrux(hit.analysis, "支付加班费或劳动者自愿").verdict.label, "部分核实");

    const cailiLive = liveCailiUnmounted();
    const cailiSaved = snapshots.put({
      question: "彩礼该不该给",
      depth: "normal",
      search: { items: [], groups: [] },
      analysis: cailiLive
    });
    assert.equal(cailiSaved.ok, true);
    assert.equal(cailiSaved.persistedToQuestionsFile, false);
    const cailiHit = snapshots.get("彩礼该不该给", "normal");
    assert.equal(findCrux(cailiHit.analysis, "自愿赠与还是借婚姻索取财物").verdict_ref, "P011");

    const refused = refuseQuestionsFileWrite("996 工作制合理吗", live);
    assert.equal(refused.ok, false);
    assert.equal(refused.code, "PRESET_LOCKED");
    const afterRefuse = questionsFileDigest();
    assert.equal(afterRefuse, before);
    const onDisk = JSON.parse(fs.readFileSync(QUESTIONS_PATH, "utf8"));
    assert.equal(onDisk["996 工作制合理吗"].cruxes[0].verdict_ref, "P018");
    assert.equal(onDisk["彩礼该不该给"].cruxes.find((c) => c.verdict_ref).verdict_ref, "P011");
  });

  await test("父母题维持现状：applyLockedPresetMounts 不强制锁回 P020", () => {
    const preset = questions["父母要求上交工资合理吗"];
    assert.ok(preset);
    const live = clone(preset);
    const target = live.cruxes.find((c) => c.verdict_ref === "P020");
    assert.ok(target);
    target.verdict_ref = null;
    target.verdict = { label: "暂未核查", evidence: "暂未核查", as_of: "2026-12-03" };
    live.verdict_bar = [];
    const out = applyLockedPresetMounts(live, "父母要求上交工资合理吗");
    const after = (out.cruxes || []).find((c) => String(c.question || "").includes("法定上交父母"));
    assert.ok(after);
    assert.equal(after.verdict_ref, null);
    assert.equal(isLockedPresetQuestion("父母要求上交工资合理吗"), false);
  });

  await test("话题层列出对口已核命题；分歧句仍须过三道闸门才可挂「可直接核对」", () => {
    assert.equal(inferQuestionTopicDomain("996 工作制合理吗"), "labor");
    assert.equal(inferQuestionTopicDomain("彩礼该不该给"), "marriage");
    assert.equal(inferQuestionTopicDomain("父母要求上交工资合理吗"), "family");
    assert.equal(inferQuestionTopicDomain("房价还会涨吗"), "other");

    const labor = listTopicLibraryFacts("996 工作制合理吗");
    const marriage = listTopicLibraryFacts("彩礼该不该给");
    const family = listTopicLibraryFacts("父母要求上交工资合理吗");
    const none = listTopicLibraryFacts("房价还会涨吗");

    assert.ok(labor.some((f) => f.id === "P018"));
    assert.ok(labor.some((f) => f.id === "P010"));
    assert.ok(!labor.some((f) => f.id === "P011"));
    assert.ok(marriage.some((f) => f.id === "P011"));
    assert.ok(!marriage.some((f) => f.id === "P018"));
    assert.ok(family.some((f) => f.id === "P020"));
    assert.ok(!family.some((f) => f.id === "P018" || f.id === "P011"));
    assert.deepEqual(none, []);

    const p006 = factsMap.get("P006");
    assert.equal(inferFactTopicDomain(p006), "labor");
    const gate = assertFactMatch("不定时工作制批文能否覆盖996的加班时长？", p006);
    assert.equal(gate.ok, false);
    assert.equal(gate.stage, "S2");
    assert.ok(labor.some((f) => f.id === "P006"), "P006 可出现在话题层，但不得因此过闸");
  });

  await test("UI/数据契约：话题层展示依据库，不按符合话题自动挂到分歧句", () => {
    const appJs = appJsContract();
    assert.ok(appJs.includes("topic_library_facts") || appJs.includes("topic-library-facts"));
    assert.ok(appJs.includes("renderTopicLibraryFacts"));
    assert.ok(appJs.includes("不会因为同属一个话题就自动挂上") || appJs.includes("不会因为同属一个话题就自动挂"));
    assert.ok(appJs.includes("主体、焦点、条件"));
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    assert.ok(html.includes('id="topic-library-facts"'));
  });

  await test("GET /api/topic-library-facts 返回对口已核命题，不要求票据", async () => {
    const res = await callHandler({
      method: "GET",
      pathName: "/api/topic-library-facts",
      query: { q: "996 工作制合理吗" }
    });
    assert.equal(res.status, 200, JSON.stringify(res.body && res.body.error));
    assert.equal(res.body.ok, true);
    const ids = (res.body.facts || []).map((f) => f.id);
    assert.ok(ids.includes("P018"));
    assert.ok(ids.includes("P010"));
    assert.ok(!ids.includes("P011"));

    const empty = await callHandler({
      method: "GET",
      pathName: "/api/topic-library-facts",
      query: { q: "房价还会涨吗" }
    });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.facts, []);
  });

  await test("attachTopicLibraryFacts 不改已有挂载", () => {
    const preset = questions["996 工作制合理吗"];
    const attached = attachTopicLibraryFacts(clone(preset), "996 工作制合理吗");
    assert.equal(findCrux(attached, "支付加班费或劳动者自愿").verdict_ref, "P018");
    assert.ok(attached.topic_library_facts.some((f) => f.id === "P018"));
  });

  const failed = process.exitCode === 1;
  if (!failed) {
    console.log("OK", passed, "tests passed");
  }
}

run();
