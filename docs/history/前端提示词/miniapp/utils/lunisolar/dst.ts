import { isIntlTimezoneUsable, tzOffsetAt, wallToInstant, type WallClock } from '@/utils/lunisolar/timezone'
import dstRulesData from '@/static/dst-rules.json'

/**
 * 夏令时判定。
 *
 * <p><b>为什么需要它</b>：时区偏移同时被两件事使用 ——
 * ① 把「墙钟时间」换成 UTC（档案的 event_time）；② 真太阳时的标准子午线。
 * 夏令时期间前者要 +1 小时，后者**不变**（太阳位置不会因为拨钟而改变）。
 * 把两者混用，必然错一个。</p>
 *
 * <p><b>三级来源</b>（由 {@code dst.strategy} 配置控制）：</p>
 * <ul>
 *   <li>{@code intl}：用运行时 Intl 的时区数据库，最准（含历史规则变更）；</li>
 *   <li>{@code rules}：用规则表，可控但对早年规则是近似的；</li>
 *   <li>{@code mixed}：Intl 优先，不可用/抛错时降级规则表。</li>
 * </ul>
 *
 * <p><b>规则为什么是 JSON 而不是 switch 分支</b>：内置规则
 * （{@link BUILTIN_DST_RULES}）与远端表 {@code miniapp_dst_rule} 结构完全一致，
 * 同一段 {@link dstByRules} 既能解析内置常量、也能解析接口下发的规则 ——
 * 断网时回落内置，走的还是同一段逻辑，不会出现「两套规则实现慢慢不一致」。</p>
 */

export type DstStrategy = 'intl' | 'rules' | 'mixed'

/** 判定来源，用于界面标注「自动（Intl）」或「自动（规则）」 */
export type DstSource = 'intl' | 'rules' | 'manual' | 'none'

export interface DstResult {
  /** 最终是否处于夏令时 */
  dst: boolean
  source: DstSource
  /** 实际生效偏移（分钟，含夏令时）；无法判定时为 null */
  actualOffsetMin: number | null
  /**
   * 判定时使用的「同期标准偏移」（分钟）。
   *
   * <p>夏令时增量必须相对它计算，而不是相对出生地表里的固定 stdOffsetMin ——
   * 两者在历史年份会差几分钟（如 514 年北京的地方平时是 +8:06，表里写的是 480）。</p>
   */
  baselineOffsetMin?: number | null
}

/* ---------- 规则结构（与 miniapp_dst_rule 表同构） ---------- */

/**
 * 日期表达式（夏令时规则的开始 / 结束日）。
 *
 * <p><b>没有 mode 字段</b>：形态靠「写了哪些字段」区分，解析优先级
 * {@code day → from → nth → weekday} —— 写在前面的赢，同时写会被忽略。
 * 这样老规则加字段不会失效，也不需要为每种形态建枚举。</p>
 *
 * <p><b>四种形态</b></p>
 * <pre>
 * ① {"month":5,"day":4}                 5 月 4 日                        中国 1986 起
 * ② {"month":4,"from":11,"weekday":0}   4 月 11 日起第一个周日           中国 1987–1991
 * ③ {"month":3,"weekday":0,"nth":2}     3 月第 2 个周日                  美国 2007 起
 * ④ {"month":3,"weekday":0}             3 月第 1 个周日（等价 from:1）    兜底形态
 * </pre>
 *
 * <p><b>② 是最容易读错的形态，完整求值过程：</b></p>
 * <pre>
 * {"month":4,"from":11,"weekday":0}  读作「4 月 11 日起的第一个周日」
 *   1988 年：4/11 是周一 → 距下一个周日 6 天 → 4/17   ✅ 真实值
 *   若写成 {"month":4,"weekday":0,"nth":2}（第 2 个周日）：
 *     4/1 是周五 → 第 1 个周日 4/3 → 第 2 个 4/10      ❌ 早 7 天
 *   1989、1990 同样差 7 天 —— 这就是中国必须用 from 的原因。
 * </pre>
 *
 * <p><b>边界</b>：{@code from:11} 的结果恒定落在 11–17 日；若 11 号当天就是目标星期，
 * 返回 11 号本身（不是「之后的下一个」）。{@code nth:-1} 表示该月最后一个。
 * 跨年由 {@code end.month < start.month} 推断，不设字段（见 {@link ruleRange}）。</p>
 */
export interface DstDateRule {
  /** 月份：1–12，必填 */
  month: number
  /** 星期几：0=周日 1=周一 … 6=周六 */
  weekday?: number
  /** 第几个：1–5；-1 = 该月最后一个 */
  nth?: number
  /**
   * 「找第一个 weekday」的起点日号，1–31（当天命中则取当天）。
   *
   * <p><b>它针对的是 weekday，不是 day</b>：{@code from} 与 {@code nth} 是同一角色的两种写法
   * —— 都是「找该月第几个星期几」，区别只在计数起点（{@code nth} 固定从 1 号数，
   * {@code from} 从指定号开始数）。{@code day} 是第三种独立形态（直接给日号），
   * 与 {@code from} 互斥：两者同时存在时按优先级 {@code day} 赢，{@code from} 被忽略。</p>
   *
   * <p>也可以记成：<b>{@code from:F} ≈ 把计数基准从 1 号换成 F 号的 {@code nth:1}</b>。
   * 结果恒落在 F ~ F+6 日之间（任意 7 个连续日期必含全部七种星期）。</p>
   *
   * <pre>
   * {"month":4,"from":11,"weekday":0}  11 号起的第一个周日   → 11~17 日
   * {"month":4,"nth":2,"weekday":0}    从 1 号数第 2 个周日  → 8~14 日
   * {"month":4,"day":11}               就是 11 号（不看星期）
   * </pre>
   */
  from?: number
  /** 固定日号（与星期无关），1–31 */
  day?: number
}

/** 一条夏令时规则（与 miniapp_dst_rule 表字段一一对应） */
export interface DstRule {
  /** 分组编码：CN / US / EU / AU_SOUTH / NZ … */
  dstGroupCode: string
  /** 适用的 IANA 时区 */
  tzIds: string[]
  /** 生效起始年（含） */
  yearFrom: number
  /** 生效结束年（含）；null / undefined = 至今 */
  yearTo?: number | null
  /** 0 = DST 周期（start/end 必填）；1 = 「该区间确定无夏令时」声明（start/end 必须为空） */
  kind?: 0 | 1
  /** kind=1 时为空 */
  start?: DstDateRule
  /** kind=1 时为空 */
  end?: DstDateRule
  /** DST 相对标准时的偏移（分钟），多数 60；豪勋爵岛类地区为 30 */
  offsetMin: number
  /** 优先级（大者优先），仅在同类行之间比较；声明行（kind=1）优先于 DST 行由 matchRule 显式保证 */
  priority: number
}

/* ---------- 日期计算 ---------- */

/** 月日 → 可比较的数字（3 月 12 日 = 312） */
function md(month: number, day: number): number {
  return month * 100 + day
}

/** 某年某月第 n 个星期几的日号（n=-1 表示最后一个） */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  if (n > 0) {
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
    const offset = (weekday - firstDow + 7) % 7
    return 1 + offset + (n - 1) * 7
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const lastDow = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay()
  return lastDay - ((lastDow - weekday + 7) % 7)
}

/** 某月「从 fromDay 起」的第一个指定星期几（当天命中则返回当天） */
function firstWeekdayFrom(year: number, month: number, fromDay: number, weekday: number): number {
  const dow = new Date(Date.UTC(year, month - 1, fromDay)).getUTCDay()
  return fromDay + ((weekday - dow + 7) % 7)
}

/** 把日期表达式解析成「几号」 */
function resolveDay(rule: DstDateRule, year: number): number {
  if (rule.day != null) {
    return rule.day
  }
  const weekday = rule.weekday ?? 0
  if (rule.from != null) {
    return firstWeekdayFrom(year, rule.month, rule.from, weekday)
  }
  if (rule.nth != null) {
    return nthWeekday(year, rule.month, weekday, rule.nth)
  }
  return firstWeekdayFrom(year, rule.month, 1, weekday)
}

/** 收窄后的 DST 周期行：start/end 必填（kind=0 且字段完整） */
type DstCycleRule = DstRule & { start: DstDateRule; end: DstDateRule }

/** 判断一条规则是否为「完整的 DST 周期行」。判别联合的运行时替代：收窄后 TS 不再允许 start/end 为 undefined */
function isDstCycle(rule: DstRule): rule is DstCycleRule {
  return rule.kind !== 1 && !!rule.start && !!rule.end
}

/**
 * 算出规则在某一年的生效区间（月日数字，可跨年）。
 *
 * <p>跨年由 {@code end.month < start.month} 推断，不额外设字段：
 * 南半球规则 start=10 月、end=4 月，区间即「今年 10 月 ~ 次年 4 月」。</p>
 */
function ruleRange(rule: DstCycleRule, year: number): { start: number; end: number } {
  const start = md(rule.start.month, resolveDay(rule.start, year))
  const crossYear = rule.end.month < rule.start.month
  const end = md(rule.end.month, resolveDay(rule.end, crossYear ? year + 1 : year))
  return { start, end }
}

/** 判断日期是否落在区间内；start > end 表示跨年，此时命中条件为「在 start 之后或 end 之前」 */
function inRange(current: number, start: number, end: number): boolean {
  return start <= end ? current >= start && current <= end : current >= start || current <= end
}

/* ---------- 内置规则（与 miniapp_dst_rule 的 seed 一致） ---------- */

/**
 * 内置规则：断网 / 接口失败时的兜底，必须与表里的 seed 保持一致。
 *
 * <p><b>中国 1987–1991 用 {@code from: 11} 而不是 {@code nth: 2}</b>：真实规则是
 * 「4 月 11 日起第一个周日」，写成「第 2 个周日」会让 1988–1990 年早 7 天。
 * 改这里之前请先跑一遍 Intl 逐日比对。</p>
 */
/*
 * 时区分组常量：规则行的 tzIds 大量复用，提取出来避免 20 行数组复制粘贴改漏一处。
 *
 * 分档不是随意切，每档边界都由 verify:dst 的逐日比对定出：
 *  - Anchorage 1983 年 11 月时区改革（offset 突变被 tzdata 记成持续“夏令时”），
 *    ND/Center 1992 年、Iqaluit 2000 年同类改革 —— 日级规则表达不了，
 *    这些 zone 只进 2007+ 行（改革前返回 null，宁缺勿错）；
 *  - 1974/75 能源危机多数州未跟随（Louisville 1974 多算 295 天），只保留 4 个基本时区。
 */
/**
 * 内置夏令时规则（离线兜底）。
 *
 * <p><b>不再手写在这里</b>：唯一权威是数据库表 {@code miniapp_dst_rule}，
 * 由 {@code npm run export:tz} 导出到 {@code src/static/dst-rules.json}。
 * 原先内置常量与表各一份、靠人工同步，改一边漏一边。</p>
 *
 * <p>字段与远端表一一对应（{@code dstGroupCode} 是规则分组，不是行政区编码），
 * 因此 {@link dstByRules} 能同时解析内置与远端规则。</p>
 */
export const BUILTIN_DST_RULES: DstRule[] = dstRulesData as DstRule[]
/* ---------- 规则匹配 ---------- */

/**
 * 选出某个墙钟时间适用的规则。
 *
 * <p><b>year-1 兜底必须带条件</b>：只在上一年规则是<b>跨年周期</b>
 * （如南半球 10 月 → 次年 3 月）、且当前日期仍落在这个周期内（{@code month <= end.month}）时借用。</p>
 *
 * <p>无条件兜底踩过坑：中国规则是 1987–1991，1992 年查询时 {@code matchRule(1992)} 为空，
 * 落到 {@code matchRule(1991)} 拿到那条规则，于是 1992 年整年（155 天）被判成夏令时 ——
 * 而中国 1992 年起已取消。Intl 逐日比对才暴露出来。</p>
 */
function findRule(rules: DstRule[], tzId: string, wall: WallClock): DstRule | null {
  const sameYear = matchRules(rules, tzId, wall.year)
  if (sameYear.length > 0) {
    return sameYear[0]
  }
  // 借用上一年只适用于「上一年是跨年 DST 周期」；无 DST 声明行（kind=1）没有区间，跳过
  const prevYear = matchRules(rules, tzId, wall.year - 1)
  return (
    prevYear.find(
      (rule) => isDstCycle(rule) && rule.end.month < rule.start.month && wall.month <= rule.end.month
    ) ?? null
  )
}

/** 判断某个日期是否落在该规则的周期内（跨年周期按 baseYear 计算） */
function inRuleRange(rule: DstCycleRule, baseYear: number, current: number): boolean {
  const { start, end } = ruleRange(rule, baseYear)
  return inRange(current, start, end)
}

/**
 * 同年命中的候选规则，按「声明行优先 → priority → yearFrom」筛出并列最优的<b>一批</b>。
 *
 * <p><b>为什么是「一批」而不是「一条」</b>：历史上确实存在同一年两段夏令时 ——
 * 埃及 2014 年为省电两度启用（5/16–6/26、8/1–9/25，斋月期间暂停）。单条模型只能
 * 二选一，表现为整段「漏算」或「多算」。因此 priority 与 yearFrom 完全并列时
 * 全部保留，交给 {@link dstByRules} 按「任一区间命中即为 DST」判定。</p>
 *
 * <p><b>能分出高低时仍只取一条</b>：澳洲 2000–2007 同时被 {@code AU_SOUTH}(2000–)
 * 与 {@code AU_SA}(1995–2007) 覆盖，两者 yearFrom 不同 → 只留 AU_SOUTH，行为与改造前一致。
 * 塔州 2006 的单年特例同理（yearFrom=2006 胜过 AU_SOUTH 的 2000）。</p>
 *
 * <p><b>「确定无 DST」声明（kind=1）显式优先于 DST 周期行</b>：否定断言比「有周期」
 * 更强，不该靠「把声明行 priority 填大」这种人肉约定来仲裁 —— 那样忘填一个 20 就错。</p>
 */
function matchRules(rules: DstRule[], tzId: string, year: number): DstRule[] {
  const same: DstRule[] = []
  for (const rule of rules) {
    if (rule.yearFrom > year) {
      continue
    }
    if (rule.yearTo != null && rule.yearTo < year) {
      continue
    }
    if (!rule.tzIds.includes(tzId)) {
      continue
    }
    same.push(rule)
  }
  if (same.length === 0) {
    return []
  }
  const noDst = same.filter((rule) => rule.kind === 1)
  if (noDst.length > 0) {
    return [noDst[0]]
  }
  const topPriority = Math.max(...same.map((rule) => rule.priority))
  let best = same.filter((rule) => rule.priority === topPriority)
  if (best.length > 1) {
    const newest = Math.max(...best.map((rule) => rule.yearFrom))
    best = best.filter((rule) => rule.yearFrom === newest)
  }
  return best
}

/**
 * 用规则表判定。
 *
 * <p><b>为什么要试两个基准年</b>：南半球规则跨年（今年 10 月 ~ 次年 4 月），
 * 1–4 月的日期属于「上一年 10 月开始」的那个周期。只按 wall.year 算区间会漏掉，
 * 所以再以 year-1 为基准算一次。</p>
 *
 * <p><b>精度边界（已知且接受）</b>：规则是「日级」的，而夏令时实际在切换日的
 * 02:00 生效 / 结束。所以结束日当天 00:00–02:00 会被判成「仍在夏令时」，
 * 与真实值相差 1 小时。Intl 可用时走精确路径，不受此限制。</p>
 *
 * @param rules 规则集；默认用内置规则，远端下发时传入
 * @returns true/false = 确定的结论；null = 规则表不覆盖，无法判断
 */
export function dstByRules(tzId: string, wall: WallClock, rules: DstRule[] = BUILTIN_DST_RULES): boolean | null {
  const current = md(wall.month, wall.day)
  const candidates = matchRules(rules, tzId, wall.year)

  /*
   * 跨年规则必须<b>只用一个基准年</b>：靠 wall.month 判断这个日期属于
   * 「今年开启的周期」还是「去年开启的周期」。
   *
   * 这里踩过两次坑：
   * ① 对所有规则都试 year-1 → 1987 年的区间（4/12~9/13）误命中 1988-04-12；
   * ② 只对跨年规则试两个基准年、任一命中即 true → 南半球出现更隐蔽的错：
   *    2012-04-02 命中 baseYear=2012 的区间（10/7 ~ 次年 4 月初），
   *    2012-10-02 命中 baseYear=2011 的区间起点；
   *    两年周期的端点在同一个月日上互相污染，靠「都试一遍」永远修不干净。
   *
   * 用 Intl tzdata 逐日比对过（22 万个时区×日），修掉这条后澳洲 2012/2018/2023/2024
   * 的误判（每年各 6~12 天）全部消失。
   */
  const baseYearFor = (rule: DstCycleRule) =>
    rule.end.month < rule.start.month && wall.month < rule.start.month ? wall.year - 1 : wall.year

  if (candidates.length === 0) {
    // 当年无规则：只有「上一年是跨年周期且当前月份仍在该周期内」才借用，否则无法判断
    const prevCycles = matchRules(rules, tzId, wall.year - 1)
      .filter(isDstCycle)
      .filter((rule) => rule.end.month < rule.start.month && wall.month <= rule.end.month)
    if (prevCycles.length === 0) {
      return null
    }
    return prevCycles.some((rule) => inRuleRange(rule, wall.year - 1, current))
  }

  // 「确定无夏令时」声明行：yearFrom 起该时区确定不实行 DST（日本 1952 取消、土耳其 2016 取消…）
  if (candidates.some((rule) => rule.kind === 1)) {
    return false
  }
  const cycles = candidates.filter(isDstCycle)
  if (cycles.length === 0) {
    return null
  }
  // 多条并列 = 同年多段（埃及 2014 斋月两段）：任一段命中即处于 DST
  return cycles.some((rule) => inRuleRange(rule, baseYearFor(rule), current))
}

/* ---------- 判定入口 ---------- */

/**
 * 判定某个「出生地墙钟时间」是否处于夏令时。
 *
 * @param tzId         出生地 IANA 时区
 * @param stdOffsetMin 该时区的标准偏移（分钟）
 * @param wall         当地墙钟时间
 * @param strategy     判定策略（来自远端配置 dst.strategy）
 * @param rules        规则集（默认内置；远端规则下发后传入）
 */
/**
 * 该日期「同期」的标准偏移：取同年 1 月与 7 月偏移中的较小值。
 *
 * <p><b>为什么不能直接用传入的 stdOffsetMin</b>：它来自出生地表，是个固定值（中国恒为 480），
 * 而 Intl 对历史年份返回的是当时真实生效的偏移（514 年北京是地方平时 +8:06）。
 * 用固定值做基准，任何「历史偏移与表里不一致」的时刻都会被误判成夏令时。</p>
 *
 * <p><b>为什么取 1 / 7 月的较小值</b>：有夏令时的时区必然在夏半年偏大 ——
 * 北半球 1 月小、7 月大，南半球反过来，取 min 两种半球都得到标准偏移；
 * 没有夏令时的时区两个采样点相同，于是「当前偏移 > 基准」永远不成立。</p>
 */
function standardOffsetNear(tzId: string, wall: WallClock, fallbackMin: number): number | null {
  const sample = (month: number, day: number): number | null => {
    const instant = wallToInstant(tzId, { ...wall, month, day }, fallbackMin)
    return instant === null ? null : tzOffsetAt(tzId, instant)
  }
  const january = sample(1, 15)
  const july = sample(7, 15)
  if (january === null && july === null) {
    return null
  }
  if (january === null) {
    return july
  }
  if (july === null) {
    return january
  }
  return Math.min(january, july)
}

export function detectDst(
  tzId: string,
  stdOffsetMin: number,
  wall: WallClock,
  strategy: DstStrategy,
  rules: DstRule[] = BUILTIN_DST_RULES
): DstResult {
  // ① Intl 优先（rules 策略下跳过）
  if (strategy !== 'rules' && isIntlTimezoneUsable()) {
    const instant = wallToInstant(tzId, wall, stdOffsetMin)
    if (instant !== null) {
      const offset = tzOffsetAt(tzId, instant)
      if (offset !== null) {
        const baseline = standardOffsetNear(tzId, wall, stdOffsetMin)
        return {
          /*
           * 只有「比同期标准偏移更大」才算夏令时。
           *
           * 不能写成 offset !== stdOffsetMin：stdOffsetMin 来自出生地表、是固定值，
           * 而 Intl 对历史年份返回的是当时真实的偏移。两者一差，就会被判成夏令时 ——
           * 实测公元 514 年北京：Intl 给 +8:06（地方平时），表里写 480，
           * 于是显示「该日夏令时 +6m」，时柱被平白挪了 6 分钟。
           * 而公元 514 年根本不存在夏令时制度。
           */
          dst: baseline !== null && offset > baseline,
          source: 'intl',
          actualOffsetMin: offset,
          baselineOffsetMin: baseline
        }
      }
    }
  }

  // ② 规则表兜底（intl 策略下不降级 —— 用户明确要求只用 Intl）
  if (strategy !== 'intl') {
    const byRules = dstByRules(tzId, wall, rules)
    if (byRules !== null) {
      const rule = findRule(rules, tzId, wall)
      const delta = rule ? rule.offsetMin : 60
      return {
        dst: byRules,
        source: 'rules',
        actualOffsetMin: byRules ? stdOffsetMin + delta : stdOffsetMin,
        // 规则表按年/月/日判断，基准就是传入的标准偏移
        baselineOffsetMin: stdOffsetMin
      }
    }
  }

  // ③ 都不可用：不下结论，由界面引导用户手动选择
  return { dst: false, source: 'none', actualOffsetMin: null }
}

/**
 * 墙钟时间 → UTC 毫秒（含夏令时）。
 *
 * <p>Intl 可用时用迭代法直接求；不可用时用「标准偏移 + DST 增量」近似。</p>
 *
 * @param dstDeltaMin DST 增量（= detectDst 的 actualOffsetMin − stdOffsetMin，无 DST 时为 0）。
 *                    <b>不要传布尔值</b>：豪勋爵岛类地区夏令时是 +30 分钟，硬编码 60 会差半小时。
 */
export function wallToUtcMs(
  tzId: string,
  stdOffsetMin: number,
  wall: WallClock,
  dstDeltaMin: number
): number {
  if (isIntlTimezoneUsable()) {
    const instant = wallToInstant(tzId, wall, stdOffsetMin)
    if (instant !== null) {
      return instant
    }
  }
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - (stdOffsetMin + dstDeltaMin) * 60000
}
