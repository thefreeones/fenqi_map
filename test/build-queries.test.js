"use strict";

const path = require("path");
const assert = require("assert");
const { buildQueries } = require(path.join(__dirname, "..", "src/core/search"));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("PASS", name);
}

const EXPECTED = [
  ["996 工作制合理吗", "996 工作制不合理"],
  ["AI 会取代程序员吗", "AI 不会取代程序员"],
  ["彩礼该不该给", "彩礼不该给"],
  ["房价还会涨吗", "房价不会再涨"],
  ["远程办公是好事吗", "远程办公不是好事"],
  ["35 岁程序员危机是真的吗", "35 岁程序员危机不是真的"],
  ["计算机专业还有必要读研吗", "计算机专业没必要读研"],
  ["AI 写代码是不是在毁掉程序员", "AI 写代码不是在毁掉程序员"],
  ["父母要求上交工资合理吗", "父母要求上交工资不合理"],
  ["年轻人该不该躺平", "年轻人不该躺平"],
  ["计算机专业是该先就业还是考研", "计算机专业是该先考研还是先就业"]
];

function assertNotSuffixStyle(q1, q2) {
  const a = String(q1 || "").trim();
  const b = String(q2 || "").trim();
  assert.notStrictEqual(b, a);
  assert.notStrictEqual(b, a + " 争议");
  assert.notStrictEqual(b, a + " 反对");
  assert.notStrictEqual(b, a + "争议");
  assert.notStrictEqual(b, a + "反对");
  assert.ok(!/^.+\s(争议|反对|怎么看|质疑)$/.test(b) || b.indexOf(a) !== 0, "q2 must not be q1 plus a short suffix: " + b);
  if (b.startsWith(a) && b.length > a.length) {
    const rest = b.slice(a.length).trim();
    assert.ok(rest.length > 6, "q2 must not use q1 as a whole prefix plus a short suffix: " + b);
  }
}

test("preset topics and the job-or-grad question keep q1 and rewrite q2 as the other pole", () => {
  EXPECTED.forEach(([q, q2exp]) => {
    const [q1, q2] = buildQueries(q);
    assert.strictEqual(q1, q, "q1 must stay the original: " + q);
    assert.strictEqual(q2, q2exp, "q2 mismatch for " + q + " => " + q2);
    assertNotSuffixStyle(q1, q2);
  });
});

test("already-negative questions flip to the affirmative pole, not another negation", () => {
  assert.deepStrictEqual(buildQueries("996 工作制不合理吗"), ["996 工作制不合理吗", "996 工作制合理"]);
  assert.deepStrictEqual(buildQueries("年轻人该躺平吗")[0], "年轻人该躺平吗");
  const neg = buildQueries("年轻人不该躺平吗");
  assert.strictEqual(neg[0], "年轻人不该躺平吗");
  assert.strictEqual(neg[1], "年轻人该躺平");
});

test("or-pole swaps handle 先 naturally", () => {
  assert.strictEqual(buildQueries("先就业还是考研")[1], "先考研还是先就业");
  assert.strictEqual(buildQueries("先工作还是先考研")[1], "先考研还是先工作");
  assert.strictEqual(buildQueries("就业还是考研")[1], "考研还是就业");
  assert.strictEqual(buildQueries("是该先就业还是该先考研")[1], "是该先考研还是先就业");
});

test("common leftovers rewrite to a natural other pole, not 并非 plus the original", () => {
  assert.strictEqual(buildQueries("年轻人该躺平吗")[1], "年轻人不该躺平");
  assert.strictEqual(buildQueries("北上广还值得去吗")[1], "北上广不值得去");
  assert.strictEqual(buildQueries("为什么要考研")[1], "为什么不要考研");
  assert.strictEqual(buildQueries("如何看待996")[1], "质疑996");
  // 事实问句翻不成自然对立面时，宁可第二组留空，也不写「不是多少度」这类病句
  assert.deepStrictEqual(buildQueries("水的沸点是多少度"), ["水的沸点是多少度", ""]);
});

test("q2 is never the original plus 争议/反对, including punctuation-only variants", () => {
  const samples = EXPECTED.map((row) => row[0]).concat([
    "996 工作制合理吗？",
    "年轻人该不该躺平?",
    "哲学有意义",
    "区块链"
  ]);
  samples.forEach((q) => {
    const [q1, q2] = buildQueries(q);
    assert.strictEqual(q1, String(q).trim());
    assert.ok(q2, "q2 should not be empty for: " + q);
    assertNotSuffixStyle(q1, q2);
    assert.ok(!/争议|反对/.test(q2) || !q2.startsWith(q1), "suffix-style leak: " + q2);
  });
});

test("empty and whitespace stay safe: both groups empty, no suffix appended", () => {
  assert.deepStrictEqual(buildQueries(""), ["", ""]);
  assert.deepStrictEqual(buildQueries("   "), ["", ""]);
  assert.deepStrictEqual(buildQueries("\t\n"), ["", ""]);
  assert.deepStrictEqual(buildQueries(null), ["", ""]);
  assert.deepStrictEqual(buildQueries(undefined), ["", ""]);
});

test("fallback still produces a visibly other-side phrase, not a repeat of the original", () => {
  const [q1a, q2a] = buildQueries("哲学有意义");
  assert.strictEqual(q1a, "哲学有意义");
  assert.strictEqual(q2a, "哲学没有意义");
  assertNotSuffixStyle(q1a, q2a);

  const [q1b, q2b] = buildQueries("区块链");
  assert.strictEqual(q1b, "区块链");
  assert.strictEqual(q2b, "并非区块链");
  assertNotSuffixStyle(q1b, q2b);
  assert.ok(q2b.indexOf("争议") < 0 && q2b.indexOf("反对") < 0);
});

console.log("\nAll", passed, "tests passed");
