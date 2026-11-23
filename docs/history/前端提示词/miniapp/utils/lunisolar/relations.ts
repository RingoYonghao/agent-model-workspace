/**
 * 四柱之间的干支关系：天干五合 / 相冲，地支六合 / 三合 / 半合 / 三会 / 六冲 / 相刑 / 相害。
 *
 * <p><b>为什么单独成文件、不在结果页里算</b>：这些都是"跨柱"的判定，与单柱的
 * 十神 / 藏气 / 纳音不是一类；放一起会让盘式表越来越难改，而关系表以后还会
 * 继续加（暗合、破、孤辰寡宿…），独立出来才好扩。</p>
 *
 * <p><b>只报命中的，不列固定清单</b>：四柱只有八个字，绝大多数组合都不成立；
 * 把 8 类关系的全部条目铺出来，用户要在几十行里找哪条成立，反而更难读。</p>
 *
 * <p><b>刻意不做的两类</b>：</p>
 * <ul>
 *   <li><b>相破</b>（子酉、卯午、辰丑、戌未、寅亥、巳申）：与六合大面积重叠
 *       （寅亥、巳申既是合又是破），并列显示会让"这盘到底合还是破"变成新问题；</li>
 *   <li><b>缺字相刑</b>（只有丑戌、没有未）：传统以三字齐全论三刑，缺字不成刑；
 *       若硬报，会与"寅申相冲"叠加成两条互相矛盾的结论。</li>
 * </ul>
 */

/** 关系倾向：用于着色（合=吉；冲刑需留意；破害为弱干扰） */
export type RelationTone = 'he' | 'chong' | 'xing' | 'hai' | 'po'

/** 一条命中的关系 */
export interface RelationItem {
  /** 类型，如「六合」「三刑」「自刑」 */
  kind: string
  tone: RelationTone
  /** 展示文本，如「辰酉合金」「酉酉自刑」 */
  text: string
  /** 位置，如「月·日」；涉及运时形如「大运·日」 */
  positions: string
}

/** 柱位名（与四柱顺序一致） */
const POSITIONS = ['年', '月', '日', '时'] as const

/** 规则定义：需要同时出现的字（自刑为同一个字重复两次） */
interface Rule {
  kind: string
  tone: RelationTone
  chars: string
  /** 化气 / 局名 */
  result?: string
  /** 三合组名：三合齐全时跳过同组的半合 */
  group?: string
}

/** 天干关系（戊己居中，不相冲） */
const GAN_RULES: Rule[] = [
  { kind: '五合', tone: 'he', chars: '甲己', result: '土' },
  { kind: '五合', tone: 'he', chars: '乙庚', result: '金' },
  { kind: '五合', tone: 'he', chars: '丙辛', result: '水' },
  { kind: '五合', tone: 'he', chars: '丁壬', result: '木' },
  { kind: '五合', tone: 'he', chars: '戊癸', result: '火' },
  { kind: '相冲', tone: 'chong', chars: '甲庚' },
  { kind: '相冲', tone: 'chong', chars: '乙辛' },
  { kind: '相冲', tone: 'chong', chars: '丙壬' },
  { kind: '相冲', tone: 'chong', chars: '丁癸' }
]

/**
 * 地支关系。
 *
 * <p>顺序即展示顺序：先合（六合 → 三合 → 半合 → 三会），再冲、刑、害。
 * 用户先看到"成局"的信息，再看"冲突"的信息，与看盘习惯一致。</p>
 */
const ZHI_RULES: Rule[] = [
  // 六合：午未的化气（土 / 火）各家不一，只报合、不标化气
  { kind: '六合', tone: 'he', chars: '子丑', result: '土' },
  { kind: '六合', tone: 'he', chars: '寅亥', result: '木' },
  { kind: '六合', tone: 'he', chars: '卯戌', result: '火' },
  { kind: '六合', tone: 'he', chars: '辰酉', result: '金' },
  { kind: '六合', tone: 'he', chars: '巳申', result: '水' },
  { kind: '六合', tone: 'he', chars: '午未' },

  // 三合局
  { kind: '三合', tone: 'he', chars: '申子辰', result: '水局' },
  { kind: '三合', tone: 'he', chars: '亥卯未', result: '木局' },
  { kind: '三合', tone: 'he', chars: '寅午戌', result: '火局' },
  { kind: '三合', tone: 'he', chars: '巳酉丑', result: '金局' },

  // 半合：三合里含旺神（子午卯酉）的两字；缺旺神的「申辰」属拱合，力度更弱，不计入
  { kind: '半合', tone: 'he', chars: '申子', result: '水', group: '申子辰' },
  { kind: '半合', tone: 'he', chars: '子辰', result: '水', group: '申子辰' },
  { kind: '半合', tone: 'he', chars: '亥卯', result: '木', group: '亥卯未' },
  { kind: '半合', tone: 'he', chars: '卯未', result: '木', group: '亥卯未' },
  { kind: '半合', tone: 'he', chars: '寅午', result: '火', group: '寅午戌' },
  { kind: '半合', tone: 'he', chars: '午戌', result: '火', group: '寅午戌' },
  { kind: '半合', tone: 'he', chars: '巳酉', result: '金', group: '巳酉丑' },
  { kind: '半合', tone: 'he', chars: '酉丑', result: '金', group: '巳酉丑' },

  // 三会方局
  { kind: '三会', tone: 'he', chars: '寅卯辰', result: '东方木' },
  { kind: '三会', tone: 'he', chars: '巳午未', result: '南方火' },
  { kind: '三会', tone: 'he', chars: '申酉戌', result: '西方金' },
  { kind: '三会', tone: 'he', chars: '亥子丑', result: '北方水' },

  // 六冲
  { kind: '六冲', tone: 'chong', chars: '子午' },
  { kind: '六冲', tone: 'chong', chars: '丑未' },
  { kind: '六冲', tone: 'chong', chars: '寅申' },
  { kind: '六冲', tone: 'chong', chars: '卯酉' },
  { kind: '六冲', tone: 'chong', chars: '辰戌' },
  { kind: '六冲', tone: 'chong', chars: '巳亥' },

  // 相刑：子卯为无礼之刑；寅巳申、丑戌未以三字齐为三刑；辰午酉亥自刑
  { kind: '相刑', tone: 'xing', chars: '子卯', result: '无礼之刑' },
  { kind: '相刑', tone: 'xing', chars: '寅巳申', result: '无恩之刑' },
  { kind: '相刑', tone: 'xing', chars: '丑戌未', result: '恃势之刑' },
  { kind: '自刑', tone: 'xing', chars: '辰辰' },
  { kind: '自刑', tone: 'xing', chars: '午午' },
  { kind: '自刑', tone: 'xing', chars: '酉酉' },
  { kind: '自刑', tone: 'xing', chars: '亥亥' },

  // 相害（六害）
  { kind: '相害', tone: 'hai', chars: '子未' },
  { kind: '相害', tone: 'hai', chars: '丑午' },
  { kind: '相害', tone: 'hai', chars: '寅巳' },
  { kind: '相害', tone: 'hai', chars: '卯辰' },
  { kind: '相害', tone: 'hai', chars: '申亥' },
  { kind: '相害', tone: 'hai', chars: '酉戌' },

  /*
   * 相破：放在最后，用更弱的颜色呈现。
   * 它与六合大面积重叠（寅亥、巳申既合又破），权重天然低于冲刑，
   * 若与合、冲同色同序，用户会把它当成同等强度的冲突。
   */
  { kind: '相破', tone: 'po', chars: '子酉' },
  { kind: '相破', tone: 'po', chars: '卯午' },
  { kind: '相破', tone: 'po', chars: '辰丑' },
  { kind: '相破', tone: 'po', chars: '戌未' },
  { kind: '相破', tone: 'po', chars: '寅亥' },
  { kind: '相破', tone: 'po', chars: '巳申' }
]

/**
 * 在某一组字（天干或地支）里找出规则所需字符的位置。
 *
 * <p>同一位置不能被两个不同字符占用（自刑则是同一字符占两个不同位置），
 * 所以按"贪心 + 已用位置"匹配，而不是简单的 {@code includes}。</p>
 *
 * @returns 命中时返回位置下标（升序），否则 {@code null}
 */
function findPositions(pool: string[], chars: string): number[] | null {
  const used = new Set<number>()
  const out: number[] = []
  for (const ch of chars) {
    const idx = pool.findIndex((value, i) => value === ch && !used.has(i))
    if (idx < 0) {
      return null
    }
    used.add(idx)
    out.push(idx)
  }
  return out.sort((a, b) => a - b)
}

/** 关系展示文本 */
function labelOf(rule: Rule): string {
  switch (rule.kind) {
    case '五合':
      return `${rule.chars}合${rule.result ?? ''}`
    case '六合':
      return rule.result ? `${rule.chars}合${rule.result}` : `${rule.chars}合`
    case '三合':
      return `${rule.chars}三合${rule.result ?? ''}`
    case '半合':
      return `${rule.chars}半合${rule.result ?? ''}`
    case '三会':
      return `${rule.chars}会${rule.result ?? ''}`
    case '相冲':
    case '六冲':
      return `${rule.chars}相冲`
    case '相害':
      return `${rule.chars}相害`
    case '相破':
      return `${rule.chars}相破`
    case '相刑':
      return `${rule.chars}相刑（${rule.result ?? ''}）`
    case '自刑':
      return `${rule.chars[0]}${rule.chars[1]}自刑`
    default:
      return rule.chars
  }
}

/** 位置下标 → 「月·日」 */
function positionText(indexes: number[], names: readonly string[]): string {
  return indexes.map((i) => names[i] ?? '').join('·')
}

/**
 * 关系计算主过程。
 *
 * @param gans        天干序列
 * @param zhis        地支序列
 * @param names       各位置的名字（四柱为「年/月/日/时」；含运时首项为「大运」）
 * @param requiredIndex 只输出包含该下标的命中（用于「运与命局」，避免把原局内部关系再报一遍）
 */
function compute(
  gans: string[],
  zhis: string[],
  names: readonly string[],
  requiredIndex?: number
): RelationItem[] {
  const out: RelationItem[] = []
  const hit = (rule: Rule, pool: string[]): boolean => {
    const idx = findPositions(pool, rule.chars)
    if (!idx) {
      return false
    }
    // 运与命局的清单只要"跨到运"的那几条，原局自身的合冲另有清单
    if (requiredIndex !== undefined && !idx.includes(requiredIndex)) {
      return false
    }
    out.push({
      kind: rule.kind,
      tone: rule.tone,
      text: labelOf(rule),
      positions: positionText(idx, names)
    })
    return true
  }

  // 天干：合 → 冲
  for (const rule of GAN_RULES) {
    hit(rule, gans)
  }

  /*
   * 地支：先探测哪些三合组是齐全的（只探测、不输出），
   * 再按表的顺序统一输出 —— 否则三合会被提到六合前面，展示顺序与定义顺序不一致。
   */
  const fullGroups = new Set<string>()
  for (const rule of ZHI_RULES) {
    if (rule.kind === '三合' && findPositions(zhis, rule.chars)) {
      fullGroups.add(rule.chars)
    }
  }
  for (const rule of ZHI_RULES) {
    // 三合齐全时跳过同组半合，避免「成局」与「半合」两条讲同一件事
    if (rule.kind === '半合' && rule.group && fullGroups.has(rule.group)) {
      continue
    }
    hit(rule, zhis)
  }

  return out
}

/**
 * 计算四柱之间的干支关系（原局内部）。
 *
 * @param pillars 四柱（年 / 月 / 日 / 时）；不足两柱时返回空数组
 */
export function pillarRelations(pillars: { gan: string; zhi: string }[]): RelationItem[] {
  if (!pillars || pillars.length < 2) {
    return []
  }
  return compute(
    pillars.map((p) => p.gan),
    pillars.map((p) => p.zhi),
    POSITIONS
  )
}

/**
 * 计算「运与命局」的关系：大运或流年这一柱与四柱之间的合冲刑害。
 *
 * <p><b>为什么与 {@link pillarRelations} 分开</b>：运是后天叠加的时间轴，
 * 与命局的关系另有论法（运冲日支、运合月干…）。混进同一份清单会让人分不清
 * "原局自带"与"这步运才出现"。这里只输出<b>跨到运</b>的命中，
 * 原局内部的关系由 {@link pillarRelations} 负责。</p>
 *
 * @param label 运的名字，「大运」或「流年」
 * @param extra 该运的干支
 * @param pillars 四柱
 */
export function crossRelations(
  label: string,
  extra: { gan: string; zhi: string },
  pillars: { gan: string; zhi: string }[]
): RelationItem[] {
  if (!extra || !extra.gan || !extra.zhi || !pillars || !pillars.length) {
    return []
  }
  return compute(
    [extra.gan, ...pillars.map((p) => p.gan)],
    [extra.zhi, ...pillars.map((p) => p.zhi)],
    [label, ...POSITIONS],
    0
  )
}
