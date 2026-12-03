"use strict";

/**
 * 四信号门控与机械回检（纯函数模块，无 I/O 与外部依赖）
 *
 * 保守原则：取不到判定信号时一律判「对不上」（ok: false, coverage: "none"）。
 * 宁可少挂，不可挂错；但已通过 S1（主体同域）、S2（焦点一致），且覆盖了问句一部分前提/子问题、
 * 同时未被 scope_note 排除或冲突的，判为「部分」（ok: true, coverage: "partial"），仍然挂标并标明边界。
 */

const VALID_SUBJECTS = new Set(["劳动者", "用人单位", "法院", "仲裁", "行政机关", "双方", "父母子女"]);
const VALID_PREDICATES = new Set([
  "数值",
  "报酬比例",
  "效力",
  "合法性",
  "义务",
  "职权",
  "返还规则",
  "适用范围"
]);

function escapeRegExp(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function inferFactTopicDomain(fact) {
  const blob = [
    fact && fact.claim,
    fact && fact.basis_title,
    ...(Array.isArray(fact && fact.conditions) ? fact.conditions : [])
  ]
    .filter(Boolean)
    .join(" ");

  if (/彩礼|婚姻|婚约|结婚|嫁妆|夫妻|离婚/.test(blob)) return "marriage";
  if (
    (fact && fact.subject === "父母子女") ||
    (/父母|子女|儿女|赡养|抚养/.test(blob) && !/用人单位|劳动者|职工|加班|工时|996/.test(blob))
  ) {
    return "family";
  }
  if (/劳动法|劳动合同|劳动者|劳动行政|劳动人事|工时|加班|用人单位|职工|休假|休息日|996/.test(blob)) return "labor";
  return "other";
}

/**
 * S1 主体同域校验：问句主语类与 fact.subject 必须同域。
 */
function checkSubjectMatch(q, fact) {
  const subject = fact && typeof fact.subject === "string" ? fact.subject.trim() : "";
  if (!VALID_SUBJECTS.has(subject)) {
    return {
      ok: false,
      stage: "S1",
      reason: `主体信号缺失：依据未标注有效主体类（当前为「${subject || "空"}」）`
    };
  }

  const factDomain = inferFactTopicDomain(fact);

  // 1. 问句明确指向劳动监察 / 行政执法部门
  const asksAdmin = /劳动监察|劳动行政部门|人社部门|人社局|行政部门|行政机关|监管部门|劳动保障监察|执法部门/.test(q);
  const asksAdminPenalty = /行政处罚|给予警告|责令改正|处以罚款|哪个部门.*(管|罚|查)|谁来管|谁负责/.test(q);
  if (asksAdmin) {
    if (subject !== "行政机关") {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「行政机关（劳动监察/行政部门）」，依据讲的是「${subject}」`
      };
    }
    return { ok: true };
  }

  // 2. 家庭代际关系（非婚约彩礼、非劳资用工）
  const hasMarriageSignal = /彩礼|婚约|借婚姻|嫁妆|结婚登记|领证|闪离|退彩礼/.test(q);
  const hasLaborSignal = /劳动者|员工|打工人|职工|用人单位|公司|企业|雇主|996|加班|工时|工作制|工作时间|补休|调休|休假日|节假日|试用期/.test(q);
  if (!hasMarriageSignal && !hasLaborSignal && /父母|子女|儿女|赡养|抚养/.test(q)) {
    if (factDomain === "family" && subject === "父母子女") {
      return { ok: true };
    }
    return {
      ok: false,
      stage: "S1",
      reason: `主体不一致：问的是「父母与子女」，依据讲的是「${subject}」`
    };
  }

  // 3. 问句明确指向法院 / 法官
  if (/法院|法官|审判/.test(q) && !hasLaborSignal && !hasMarriageSignal) {
    if (factDomain === "labor" || factDomain === "marriage" || subject !== "法院") {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「法院/法官」，依据讲的是「${subject}」`
      };
    }
    return { ok: true };
  }

  // 4. 问句明确指向仲裁机构（不含普通劳资主体的情况）
  if (/仲裁委|劳动仲裁|仲裁机构/.test(q) && !/劳动者|员工|用人单位|公司|企业|加班|996|工时/.test(q)) {
    if (subject !== "仲裁") {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「仲裁」，依据讲的是「${subject}」`
      };
    }
    return { ok: true };
  }

  // 5. 婚姻彩礼域
  if (hasMarriageSignal) {
    if (factDomain === "labor" || factDomain === "family" || !new Set(["双方", "法院"]).has(subject)) {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「婚姻彩礼相关主体」，依据讲的是「${subject}」`
      };
    }
    return { ok: true };
  }

  // 6. 劳资用工域
  if (hasLaborSignal) {
    if (factDomain === "marriage" || factDomain === "family") {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「劳资用工主体」，依据讲的是「${factDomain === "family" ? "父母子女" : "婚姻彩礼"}（${subject}）」`
      };
    }
    if (subject === "行政机关" && !asksAdminPenalty) {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「劳资主体」，依据讲的是「行政机关」`
      };
    }
    if (subject === "法院" && !/法院|诉讼|起诉/.test(q)) {
      return {
        ok: false,
        stage: "S1",
        reason: `主体不一致：问的是「劳资主体」，依据讲的是「法院」`
      };
    }
    return { ok: true };
  }

  // 7. 合成/通用场景：仅当问句显式包含依据主体词且依据不限定在劳资/彩礼专域时放行
  if (factDomain === "other" && q.includes(subject)) {
    return { ok: true };
  }

  return {
    ok: false,
    stage: "S1",
    reason: `主体不一致或信号缺失：无法确认问句主语与依据主体「${subject}」同域`
  };
}

/**
 * 提取问句焦点类别及其允许匹配的 fact.predicate 集合。
 */
function inferQuestionFocus(q) {
  // 纯应然价值取舍或宏观趋势问法，现行条文谓词无法直接回答
  if (
    /该不该|应不应该|值不值得|是否值得|合不合理|是否合理|合理吗|是好事吗|是否应(?:该|当)?(?!按|依|由|向|给付)|是否应当(介入|禁止|废除|立法|鼓励|支持)|是否必须同时反对|不平等做法/.test(
      q
    )
  ) {
    return { label: "应然价值取舍", allowed: [] };
  }

  // 1. 事实/证据如何认定（须先于其它规则，避免「如何认定」被误判为职权或一般是否）
  if (/如何认定|怎么认定|认定标准|影响.*认定|算不算加班/.test(q)) {
    return { label: "如何认定", allowed: ["效力", "适用范围"] };
  }

  // 2. 职权与行政处罚
  if (
    /谁负责|谁来管|哪个部门|由谁(管|处罚|查处)|什么(行政)?处罚|如何(行政)?处罚|行政处罚|处以罚款|给予警告|责令改正/.test(
      q
    )
  ) {
    return { label: "职权与处罚", allowed: ["职权"] };
  }

  // 3. 返还规则
  if (/返还|退还|退不退|要不要退|用不用退|能要回|退彩礼/.test(q)) {
    return { label: "返还规则", allowed: ["返还规则"] };
  }

  // 4. 报酬比例 / 工资倍数
  if (
    /几倍|多少倍|百分之多少|什么比例|报酬比例|工资比例|不低于多少|加班(费|工资).*(多少|几倍|比例|怎么算)/.test(
      q
    )
  ) {
    return { label: "报酬比例", allowed: ["报酬比例", "数值"] };
  }

  // 5. 数值 / 时长与金额标准（注意区分「上限是多少」与「能否覆盖/豁免上限」）
  if (
    /多少小时|几小时|几个小时|多长时间|几天|(上限|下限|标准)是?(多少|几)|固定金额|统一(金额)?标准|金额标准|多少算(高|超时)|(工时|时长).*(怎么规定|如何规定)/.test(
      q
    )
  ) {
    return { label: "数值标准", allowed: ["数值", "报酬比例"] };
  }

  // 6. 豁免 / 覆盖效力
  if (/能否(覆盖|豁免|突破|排除|免除)|可否(覆盖|豁免|突破|排除|免除)/.test(q)) {
    return { label: "能否豁免", allowed: ["效力", "合法性", "义务", "适用范围"] };
  }

  // 7. 适用范围 / 当事人适格
  if (
    /属不属于|不属于|算不算彩礼|属于.+吗|列为(当事人|共同被告|共同原告)|共同被告|共同原告|适用(范围|到哪种)/.test(
      q
    )
  ) {
    return { label: "适用范围", allowed: ["适用范围", "效力", "合法性"] };
  }

  // 8. 效力 / 合法性 / 法定义务（含单独「是否」触发；排除纯经验数值高低/涨跌比较）
  const hasEmpiricalOnlyShifou =
    /是否(?:普遍|真能|已经|已|正在|会导致|引发)?(?:高于|低于|大于|小于|超过|上涨|下降|萎缩|抵消|缩短|筑底)/.test(q) &&
    !/合法|违法|有效|无效|义务|免除|排除|禁止|违反|协商|规定/.test(q);
  if (
    !hasEmpiricalOnlyShifou &&
    /能否|可否|可以.+吗|是否|合不合法|违不违法|违法|合法|有效|无效|有没有效|负有.*义务|法定义务|需不需要|必须.*(协商|同意)|怎么规定|如何规定/.test(
      q
    )
  ) {
    const allowed = ["效力", "合法性", "义务"];
    if (/能否|可否|可以.+吗|是否/.test(q)) allowed.push("适用范围");
    return { label: "效力/合法性/义务", allowed };
  }

  // 9. 「是A还是B」式法律定性边界问句（两极须含明确法律定性词，排除纯概念/心理处境问句）
  if (/是.+还是.+/.test(q) && /违法|合法|有效|无效|禁止|赠与|索取财物|侵权|法定义务/.test(q)) {
    return { label: "合法性/法律定性", allowed: ["合法性", "效力", "适用范围"] };
  }

  return null;
}

/**
 * S2 焦点一致性校验：问句焦点必须落在 fact.predicate 可回答集合内。
 */
function checkPredicateMatch(q, fact) {
  const predicate = fact && typeof fact.predicate === "string" ? fact.predicate.trim() : "";
  if (!VALID_PREDICATES.has(predicate)) {
    return {
      ok: false,
      stage: "S2",
      reason: `焦点信号缺失：依据未标注有效谓词（当前为「${predicate || "空"}」）`
    };
  }

  const focus = inferQuestionFocus(q);
  if (!focus || focus.allowed.length === 0) {
    return {
      ok: false,
      stage: "S2",
      reason: focus
        ? `焦点不一致：问的是「${focus.label}」，依据答的是「${predicate}」`
        : `焦点未知：无法从问句提取可与「${predicate}」对齐的判定焦点`
    };
  }

  if (!focus.allowed.includes(predicate)) {
    return {
      ok: false,
      stage: "S2",
      reason: `焦点不一致：问的是「${focus.label}」，依据答的是「${predicate}」`
    };
  }

  return { ok: true, focus };
}

/**
 * 检查 fact.scope_note 或互斥条件是否明确将问句前提排除在外。
 */
function checkScopeContradiction(q, fact) {
  const scopeNote = fact && typeof fact.scope_note === "string" ? fact.scope_note.trim() : "";
  const factConds = Array.isArray(fact && fact.conditions) ? fact.conditions.join(" ") : "";
  const factClaim = (fact && fact.claim) || "";
  const factCore = `${factClaim} ${factConds}`;

  // 1. 登记状态互斥检查（已办理结婚登记 vs 未办理结婚登记）
  const qUnregistered = /未办理结婚登记|未办结婚登记|没领证|未领证/.test(q);
  const qRegistered = !qUnregistered && /已办理结婚登记|已登记结婚|领了证|登记结婚后/.test(q);
  const fUnregistered = /未办理结婚登记|未办结婚登记/.test(factCore);
  const fRegistered = !fUnregistered && /结婚登记|已登记结婚/.test(factCore);
  if (qUnregistered && fRegistered) {
    return `条件冲突：问句前提为「未办理结婚登记」，依据仅适用「已办理结婚登记」`;
  }
  if (qRegistered && fUnregistered) {
    return `条件冲突：问句前提为「已办理结婚登记」，依据仅适用「未办理结婚登记」`;
  }

  if (!scopeNote) return null;

  // 2. 提取 scope_note 中的排除子句
  const rawExclusions = [];
  let m;
  const negPrefixRe = /(?:不核|不含|不包括|不适用于|不适用|不涉及)([^，。；]+)/g;
  while ((m = negPrefixRe.exec(scopeNote)) !== null) {
    m[1]
      .split(/[、]/)
      .map((s) => s.replace(/^(?:不核|不含|不包括|不适用于|不适用|不涉及)/, "").trim())
      .filter(Boolean)
      .forEach((s) => rawExclusions.push(s));
  }

  const negSuffixRe = /([^，。；、]+?)(?:除外|不适用该项|不适用|未核)/g;
  while ((m = negSuffixRe.exec(scopeNote)) !== null) {
    const seg = m[1].replace(/^.*[；。，]/, "").trim();
    if (seg) rawExclusions.push(seg);
  }

  const altRegimeRe = /([^，。；]+?)另按[^，。；]*执行/g;
  while ((m = altRegimeRe.exec(scopeNote)) !== null) {
    const seg = m[1].trim();
    if (seg) rawExclusions.push(seg);
  }

  const alsoSeeRe = /例外[（(]([^）)]+)[）)]另见/g;
  while ((m = alsoSeeRe.exec(scopeNote)) !== null) {
    const seg = m[1].trim();
    if (seg) rawExclusions.push(seg);
  }

  for (const excl of rawExclusions) {
    // 复合动作型排除：「加班费具体计算」仅当问句也在问计算/基数时冲突，不误伤「支付加班费」
    if (/计算|基数/.test(excl)) {
      if (/计算|怎么算|基数/.test(q) && /加班费|工资/.test(q)) {
        return `范围排除：依据声明不核「${excl}」，与问句冲突`;
      }
      continue;
    }
    // 复合动作型排除：「加班事实如何认定」仅当问句在问认定标准时冲突
    if (/事实如何认定|事实认定/.test(excl)) {
      if (/如何认定|怎么认定|事实认定/.test(q)) {
        return `范围排除：依据声明不核「${excl}」，与问句冲突`;
      }
      continue;
    }
    // 个案裁量排除
    if (/如何裁量|个案/.test(excl)) {
      if (/如何裁量|个案裁量/.test(q)) {
        return `范围排除：依据声明「${excl}」未核，与问句冲突`;
      }
      continue;
    }

    // 肯定态前提排除（如「已依法安排补休」不适用）：若问句为否定态「不能安排补休」则不冲突
    if (/^已/.test(excl)) {
      const coreAfterYi = excl.replace(/^已(依法)?/, "").trim();
      if (coreAfterYi.length >= 2) {
        const negatedRe = new RegExp(`(?:不能|未|没|不|无)${escapeRegExp(coreAfterYi)}`);
        if (q.includes(coreAfterYi) && !negatedRe.test(q)) {
          return `范围排除：依据声明「${excl}」不适用，与问句前提冲突`;
        }
      }
      continue;
    }

    // 拆分并列制度/场景词（如「综合计算工时制与不定时工作制」「不定时工作制批文能否豁免工时上限」）
    const cleaned = excl
      .replace(/等《[^》]+》[^，。；]*/g, "")
      .replace(/(?:能否|是否|如何).*$/g, "")
      .replace(/[「」『』“”"']/g, "")
      .trim();

    const subTerms = cleaned
      .split(/[与和或及、]/)
      .map((s) => s.replace(/(?:的情形|的情况|特殊情形|紧急情形|问题)$/g, "").trim())
      .filter((s) => s.length >= 2);

    // 若包含「且」（如「共同生活时间较短且数额过高」），要求两侧条件同时命中才算踩中例外排除
    if (cleaned.includes("且")) {
      const conjParts = cleaned
        .split("且")
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      if (conjParts.length >= 2 && conjParts.every((p) => q.includes(p))) {
        return `范围排除：问句命中依据排除的例外情形「${excl}」`;
      }
      continue;
    }

    for (const term of subTerms) {
      if (q.includes(term)) {
        return `范围排除：问句前提「${term}」已被依据 scope_note 明确排除（${excl}）`;
      }
    }
  }

  return null;
}

/**
 * 条件概念词表：
 * - hardRegime: true 表示特殊制度/场景前置前提（如不定时工作制、远程办公、批文、试用期），
 *   一旦问句以此为前提而依据未覆盖，直接判「拒」，不得降级为「部分」。
 * - hardRegime: false 表示可组合/并列子条件（如「支付加班费或劳动者自愿」），
 *   部分命中且无冲突时判「部分」（partial）。
 */
const CONDITION_CONCEPTS = [
  {
    key: "irregular_hours",
    shortLabel: "不定时工作制",
    coveredDesc: "不定时工作制适用规则",
    uncoveredDesc: "不定时工作制能否豁免工时上限",
    qRe: /不定时工作制|不定时工时/,
    fRe: /不定时工作制|不定时工时/,
    hardRegime: true
  },
  {
    key: "comprehensive_hours",
    shortLabel: "综合计算工时制",
    coveredDesc: "综合计算工时制适用规则",
    uncoveredDesc: "综合计算工时制适用规则",
    qRe: /综合计算工时|综合工时/,
    fRe: /综合计算工时|综合工时/,
    hardRegime: true
  },
  {
    key: "admin_approval_doc",
    shortLabel: "批文豁免",
    coveredDesc: "行政批文豁免范围",
    uncoveredDesc: "批文能否覆盖超时加班时长",
    qRe: /批文/,
    fRe: /批文/,
    hardRegime: true
  },
  {
    key: "remote_work",
    shortLabel: "远程办公",
    coveredDesc: "远程办公场景加班认定",
    uncoveredDesc: "远程办公场景下的加班认定规则",
    qRe: /远程办公|居家办公|在家办公/,
    fRe: /远程办公|居家办公|在家办公/,
    hardRegime: true
  },
  {
    key: "probation",
    shortLabel: "试用期",
    coveredDesc: "试用期适用规则",
    uncoveredDesc: "试用期特定规则",
    qRe: /试用期/,
    fRe: /试用期/,
    hardRegime: true
  },
  {
    key: "post_termination",
    shortLabel: "离职后",
    coveredDesc: "离职后权利义务",
    uncoveredDesc: "离职后特定规则",
    qRe: /离职后|解除劳动合同后/,
    fRe: /离职后|解除劳动合同后/,
    hardRegime: true
  },
  {
    key: "emergency",
    shortLabel: "抢险救灾等紧急情形",
    coveredDesc: "紧急情形延长工时规则",
    uncoveredDesc: "抢险救灾等特殊情形",
    qRe: /抢险救灾|紧急情形/,
    fRe: /抢险救灾|紧急情形/,
    hardRegime: true
  },
  {
    key: "overtime_approval_proc",
    shortLabel: "加班审批手续",
    coveredDesc: "未履行加班审批手续不影响加班事实认定",
    uncoveredDesc: "加班审批手续对事实认定的影响",
    qRe: /审批手续|加班审批|未经?审批/,
    fRe: /审批手续|加班审批/,
    hardRegime: true
  },
  {
    key: "festival_daily_gift",
    shortLabel: "节日生日小额礼物与日常消费",
    coveredDesc: "节日生日小额礼物与日常消费不属于彩礼",
    uncoveredDesc: "节日生日礼物与日常消费定性",
    qRe: /节日|生日|日常消费|小额礼物/,
    fRe: /节日|生日|日常消费|小额礼物/,
    hardRegime: true
  },
  {
    key: "betrothal_parents_party",
    shortLabel: "彩礼纠纷列父母为当事人",
    coveredDesc: "婚约财产纠纷中实际给付或接收彩礼的父母可列为共同诉讼当事人",
    uncoveredDesc: "能否将对方父母列为诉讼当事人",
    qRe: /(?:彩礼|婚约).*(?:父母|共同被告|共同原告|丈母娘)|(?:父母|共同被告|共同原告|丈母娘).*(?:彩礼|婚约)/,
    fRe: /父母|共同被告|共同原告/,
    hardRegime: true
  },
  {
    key: "pay_overtime_exempt",
    shortLabel: "支付加班费",
    coveredDesc: "支付加班费能否豁免超时违法",
    uncoveredDesc: "支付加班费能否使 996 合法",
    qRe: /(?:支付|发足|发放|发|给够|给)加班(?:费|工资)/,
    fRe: /(?:支付|发足)加班(?:费|工资).*(?:合法|违法|有效|无效|豁免)/,
    hardRegime: false
  },
  {
    key: "waive_overtime_agreement",
    shortLabel: "放弃加班费协议",
    coveredDesc: "约定放弃加班费的协议无效",
    uncoveredDesc: "约定放弃加班费协议的效力",
    qRe: /放弃加班费|奋斗者协议|奋斗者计划/,
    fRe: /放弃加班费/,
    hardRegime: false
  },
  {
    key: "worker_voluntary",
    shortLabel: "劳动者自愿",
    coveredDesc: "自愿放弃这一半",
    uncoveredDesc: "劳动者自愿能否豁免违法性",
    qRe: /(?:劳动者|员工)?自愿(?!赠与)|员工同意|劳动者同意|签字同意/,
    fRe: /自愿放弃|劳动者自愿|约定放弃/,
    hardRegime: false
  },
  {
    key: "union_consultation",
    shortLabel: "工会与劳动者协商",
    coveredDesc: "与工会和劳动者协商程序",
    uncoveredDesc: "与工会和劳动者协商程序",
    qRe: /工会|协商/,
    fRe: /工会|协商/,
    hardRegime: false
  },
  {
    key: "schedule_996",
    shortLabel: "996工时制度",
    coveredDesc: "996工时规章制度本身超时违法、应认定无效",
    uncoveredDesc: "996工时制度本身的合法性",
    qRe: /996/,
    fRe: /996/,
    hardRegime: false
  },
  {
    key: "statutory_holiday",
    shortLabel: "法定休假日",
    coveredDesc: "法定休假日安排工作的加班工资比例",
    uncoveredDesc: "法定休假日加班报酬规则",
    qRe: /法定休假日|法定节假日|节假日/,
    fRe: /法定休假日|法定节假日/,
    hardRegime: false
  },
  {
    key: "rest_day",
    shortLabel: "休息日加班",
    coveredDesc: "休息日安排工作的加班工资比例",
    uncoveredDesc: "休息日加班报酬规则",
    qRe: /休息日|周末|双休日/,
    fRe: /休息日|周末/,
    hardRegime: false
  },
  {
    key: "no_comp_time",
    shortLabel: "不能安排补休",
    coveredDesc: "不能安排补休的前提",
    uncoveredDesc: "不能安排补休的前提",
    qRe: /不能安排补休|未安排补休|不调休|无补休/,
    fRe: /不能安排补休|未安排补休/,
    hardRegime: false
  },
  {
    key: "workday_overtime",
    shortLabel: "工作日延长工作时间",
    coveredDesc: "工作日延长工作时间的报酬比例",
    uncoveredDesc: "工作日延长工作时间的报酬比例",
    qRe: /工作日延长|工作日加班|平时加班/,
    fRe: /工作日延长/,
    hardRegime: false
  },
  {
    key: "monthly_limit",
    shortLabel: "每月加班上限",
    coveredDesc: "每月延长工作时间上限",
    uncoveredDesc: "每月延长工作时间上限",
    qRe: /每月|月加班/,
    fRe: /每月/,
    hardRegime: false
  },
  {
    key: "daily_limit",
    shortLabel: "每日加班上限",
    coveredDesc: "每日延长工作时间上限",
    uncoveredDesc: "每日延长工作时间上限",
    qRe: /每日[^，。？?]*?(?:延长|加班)|(?:延长|加班)[^，。？?]*?每日|每天加班|单日加班|(?<![息假作双])日加班/,
    fRe: /每日.*(?:一小时|1\s*小时|三小时|3\s*小时)|每日延长/,
    hardRegime: false
  },
  {
    key: "standard_work_hours",
    shortLabel: "标准工时上限",
    coveredDesc: "每日8小时、每周40/44小时标准工时制度",
    uncoveredDesc: "标准工时制度上限",
    qRe: /每周|周工时|8\s*小时|40\s*小时|44\s*小时/,
    fRe: /每周|8\s*小时|40\s*小时|44\s*小时/,
    hardRegime: false
  },
  {
    key: "standard_regime",
    shortLabel: "标准工时制",
    coveredDesc: "标准工时制适用前提",
    uncoveredDesc: "标准工时制适用前提",
    qRe: /标准工时/,
    fRe: /标准工时/,
    hardRegime: false
  },
  {
    key: "illegal_overtime_general",
    shortLabel: "违法延长工作时间",
    coveredDesc: "违法延长劳动者工作时间的禁止与责任",
    uncoveredDesc: "违法延长工作时间规则",
    qRe: /延长.*工作时间|延长工时|强迫.*加班|违法加班/,
    fRe: /延长.*工作时间|延长工时/,
    hardRegime: false
  },
  {
    key: "extort_via_marriage",
    shortLabel: "借婚姻索取财物",
    coveredDesc: "禁止借婚姻索取财物及返还后果",
    uncoveredDesc: "借婚姻索取财物的禁止规则",
    qRe: /借婚姻索取|索取财物|买卖婚姻/,
    fRe: /借婚姻索取|索取财物/,
    hardRegime: false
  },
  {
    key: "marriage_registered",
    shortLabel: "已办理结婚登记",
    coveredDesc: "双方已办理结婚登记",
    uncoveredDesc: "已办理结婚登记情形",
    qRe: /已办理结婚登记|已登记结婚|领了证|登记结婚/,
    fRe: /结婚登记|已登记结婚/,
    hardRegime: false
  },
  {
    key: "marriage_unregistered",
    shortLabel: "未办理结婚登记",
    coveredDesc: "双方未办理结婚登记",
    uncoveredDesc: "未办理结婚登记情形",
    qRe: /未办理结婚登记|未办结婚登记|没领证|未领证/,
    fRe: /未办理结婚登记|未办结婚登记/,
    hardRegime: false
  },
  {
    key: "cohabitation",
    shortLabel: "共同生活",
    coveredDesc: "双方已共同生活",
    uncoveredDesc: "共同生活情形",
    qRe: /共同生活|同居|一起生活/,
    fRe: /共同生活/,
    hardRegime: false
  },
  {
    key: "short_cohabitation",
    shortLabel: "共同生活时间较短",
    coveredDesc: "共同生活时间较短",
    uncoveredDesc: "共同生活时间较短的例外情形",
    qRe: /时间较短|闪离|结婚时间短/,
    fRe: /时间较短/,
    hardRegime: false
  },
  {
    key: "excessive_bride_price",
    shortLabel: "彩礼数额过高",
    coveredDesc: "彩礼数额过高的认定或返还",
    uncoveredDesc: "彩礼数额过高的情形",
    qRe: /数额过高|彩礼过高|高额彩礼|天价彩礼|多少算高|固定金额|统一标准/,
    fRe: /数额过高|彩礼过高|固定金额/,
    hardRegime: false
  },
  {
    key: "adult_child_wage_duty",
    shortLabel: "成年子女工资归属与法定上交义务",
    coveredDesc: "成年子女合法工资收入归属及赡养费法定给付条件",
    uncoveredDesc: "成年子女工资归属与法定上交义务",
    qRe: /(?:成年子女|子女).*(?:工资|合法收入).*(?:法定|义务|归属|所有权|上交父母)|法定上交父母|工资.*法定上交/,
    fRe: /成年子女.*工资|合法工资收入|法定上交父母|赡养费/,
    hardRegime: false
  }
];

/**
 * S3 条件覆盖与范围校验：区分「拒」「部分」「对上」。
 */
function checkConditionCoverage(q, fact) {
  const contradiction = checkScopeContradiction(q, fact);
  if (contradiction) {
    return {
      ok: false,
      coverage: "none",
      stage: "S3",
      reason: contradiction
    };
  }

  const factCondText = [
    fact && fact.claim,
    ...(Array.isArray(fact && fact.conditions) ? fact.conditions : [])
  ]
    .filter(Boolean)
    .join(" ");

  const matchedConcepts = CONDITION_CONCEPTS.filter((c) => c.qRe.test(q));

  // 若问句未命中预设概念表，退回检查 fact.conditions 是否在问句中全部显式出现
  if (matchedConcepts.length === 0) {
    const conds = Array.isArray(fact && fact.conditions)
      ? fact.conditions.filter((c) => typeof c === "string" && c.trim())
      : [];
    if (conds.length > 0 && conds.every((c) => q.includes(c.trim()))) {
      return {
        ok: true,
        coverage: "full",
        stage: "S3",
        reason: "条件完全覆盖",
        covered: conds,
        uncovered: []
      };
    }
    return {
      ok: false,
      coverage: "none",
      stage: "S3",
      reason: "条件信号缺失：无法确认问句前提与依据适用条件一致"
    };
  }

  // 若问句含硬性特殊制度前提（如不定时工作制、批文、远程办公、试用期）且依据未覆盖，直接拒
  for (const concept of matchedConcepts) {
    if (concept.hardRegime && !concept.fRe.test(factCondText)) {
      return {
        ok: false,
        coverage: "none",
        stage: "S3",
        reason: `条件未覆盖：问句前提「${concept.shortLabel}」不在依据适用范围内`
      };
    }
  }

  const covered = [];
  const uncovered = [];
  for (const concept of matchedConcepts) {
    if (concept.fRe.test(factCondText)) {
      covered.push(concept);
    } else {
      uncovered.push(concept);
    }
  }

  if (covered.length === 0) {
    return {
      ok: false,
      coverage: "none",
      stage: "S3",
      reason: `条件未覆盖：问句前提「${uncovered.map((c) => c.shortLabel).join("、")}」均未被依据覆盖`
    };
  }

  // 当问句在「996」背景下同时追问具体豁免抗辩（如支付加班费、劳动者自愿），且依据已覆盖其中具体抗辩（如自愿放弃无效），
  // 未覆盖项聚焦于另一未核抗辩（如支付加班费能否使 996 合法），避免把背景词重复计为独立未核项
  const effectiveUncovered =
    uncovered.length > 1 && covered.some((c) => c.key === "worker_voluntary" || c.key === "waive_overtime_agreement")
      ? uncovered.filter((c) => c.key !== "schedule_996")
      : uncovered;

  if (effectiveUncovered.length === 0) {
    // 若问句仅含「996」而无其它子条件，则必须依据本身覆盖 996 才算 full（已在上面 covered 命中）
    if (uncovered.length > 0) {
      return {
        ok: true,
        coverage: "partial",
        stage: "S3",
        reason: `部分覆盖：覆盖了「${covered.map((c) => c.shortLabel).join("、")}」，未直接覆盖「${uncovered.map((c) => c.shortLabel).join("、")}」`,
        covered: covered.map((c) => c.shortLabel),
        uncovered: uncovered.map((c) => c.shortLabel),
        coveredDetails: covered,
        uncoveredDetails: uncovered
      };
    }
    return {
      ok: true,
      coverage: "full",
      stage: "S3",
      reason: "条件与焦点完全覆盖",
      covered: covered.map((c) => c.shortLabel),
      uncovered: []
    };
  }

  return {
    ok: true,
    coverage: "partial",
    stage: "S3",
    reason: `部分覆盖：核了「${covered.map((c) => c.shortLabel).join("、")}」，未核「${effectiveUncovered.map((c) => c.shortLabel).join("、")}」`,
    covered: covered.map((c) => c.shortLabel),
    uncovered: effectiveUncovered.map((c) => c.shortLabel),
    coveredDetails: covered,
    uncoveredDetails: effectiveUncovered
  };
}

/**
 * 四信号门主入口：按 S1（主体）→ S2（焦点）→ S3（条件覆盖与排斥）顺序执行机械回检。
 *
 * @param {string} question 分歧问句
 * @param {object} fact 条文/典型案例命题对象
 * @returns {{ ok: boolean, coverage: "none"|"partial"|"full", stage: string, reason: string, covered?: string[], uncovered?: string[] }}
 */
function assertFactMatch(question, fact) {
  if (typeof question !== "string" || !question.trim() || !fact || typeof fact !== "object") {
    return {
      ok: false,
      coverage: "none",
      stage: "S1",
      reason: "输入无效：问句或依据对象为空"
    };
  }

  const q = question.trim();

  const s1 = checkSubjectMatch(q, fact);
  if (!s1.ok) {
    return {
      ok: false,
      coverage: "none",
      stage: "S1",
      reason: s1.reason
    };
  }

  const s2 = checkPredicateMatch(q, fact);
  if (!s2.ok) {
    return {
      ok: false,
      coverage: "none",
      stage: "S2",
      reason: s2.reason
    };
  }

  return checkConditionCoverage(q, fact);
}

/**
 * 为「部分核实」条目构造用户可见的范围说明：明确写出核了哪一步、哪一步没核，并保留原依据边界。
 */
function buildPartialScopeNote(question, fact, gateResult) {
  const baseScope =
    fact && typeof fact.scope_note === "string" && fact.scope_note.trim()
      ? fact.scope_note.trim()
      : "只核了这一句，其余未核";
  const gate = gateResult || assertFactMatch(question, fact);
  if (!gate || gate.coverage !== "partial") return baseScope;

  const coveredDesc = Array.isArray(gate.coveredDetails) && gate.coveredDetails.length > 0
    ? gate.coveredDetails.map((c) => c.coveredDesc || c.shortLabel).join("、")
    : (Array.isArray(gate.covered) ? gate.covered.join("、") : "其中一部分前提");

  const uncoveredDesc = Array.isArray(gate.uncoveredDetails) && gate.uncoveredDetails.length > 0
    ? gate.uncoveredDetails.map((c) => c.uncoveredDesc || c.shortLabel).join("、")
    : (Array.isArray(gate.uncovered) ? gate.uncovered.join("、") : "其余前提");

  return `核了${coveredDesc}，没核${uncoveredDesc}。（依据原注：${baseScope}）`;
}


/**
 * 话题域推断：只用于话题层亮出依据库，不参与分歧句闸门，不放宽 assertFactMatch。
 */
function inferQuestionTopicDomain(q) {
  const text = String(q || "");
  const hasMarriageSignal = /彩礼|婚约|借婚姻|嫁妆|结婚登记|领证|闪离|退彩礼|婚姻/.test(text);
  const hasLaborSignal =
    /劳动者|员工|打工人|职工|用人单位|公司|企业|雇主|996|加班|工时|工作制|工作时间|补休|调休|休假日|节假日|试用期|劳动法|劳动合同/.test(
      text
    );
  if (hasMarriageSignal) return "marriage";
  if (!hasMarriageSignal && !hasLaborSignal && /父母|子女|儿女|赡养|抚养|上交工资/.test(text)) {
    return "family";
  }
  if (hasLaborSignal) return "labor";
  return "other";
}

function isCuratedLibraryFact(fact) {
  return Boolean(fact && typeof fact.verdict === "string" && fact.verdict.trim() && fact.verdict !== "待查证");
}

/**
 * 列出与该题话题域对口的已核命题，供话题层展示。
 * 纯函数：调用方传入 facts 列表。返回值不得直接当作分歧句挂载；
 * 挂「可直接核对」仍须走 assertFactMatch。
 */
function listTopicLibraryFacts(question, factsList) {
  const domain = inferQuestionTopicDomain(question);
  if (domain === "other") return [];
  const list = Array.isArray(factsList) ? factsList : [];
  const out = [];
  const seen = new Set();
  for (const fact of list) {
    if (!isCuratedLibraryFact(fact)) continue;
    if (inferFactTopicDomain(fact) !== domain) continue;
    const id = String(fact.id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      claim: typeof fact.claim === "string" ? fact.claim : "",
      verdict: fact.verdict,
      basis_title: typeof fact.basis_title === "string" ? fact.basis_title : "",
      basis_url: typeof fact.basis_url === "string" ? fact.basis_url : "",
      as_of: typeof fact.as_of === "string" ? fact.as_of : "",
      scope_note: typeof fact.scope_note === "string" ? fact.scope_note : ""
    });
  }
  out.sort((a, b) => String(a.id).localeCompare(String(b.id), "en"));
  return out;
}

module.exports = {
  VALID_SUBJECTS,
  VALID_PREDICATES,
  assertFactMatch,
  buildPartialScopeNote,
  checkSubjectMatch,
  checkPredicateMatch,
  checkConditionCoverage,
  inferFactTopicDomain,
  inferQuestionTopicDomain,
  listTopicLibraryFacts
};
