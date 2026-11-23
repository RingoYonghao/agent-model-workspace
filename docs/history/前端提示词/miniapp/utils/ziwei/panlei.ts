/**
 * 天地人三盘（中州派定义）的「差异摘要」。
 *
 * <p><b>为什么只算命宫与局、不做完整重排</b>：地盘/人盘的重排细节各家各说 ——
 * 地盘的身宫怎么定（重算 vs 沿用）、大限顺逆用年干还是新命宫干、生年四化用哪个干、
 * 三方四正按新宫位还是旧宫位，每项都有两种以上说法；而参考站（元亨利贞网）虽然表单上有
 * 「地盘 / 人盘」两个 radio，实际是 `disabled`，强提交后 90 个盘面格子里只有「盘类」那两个字不同
 * （详见 docs/紫微斗数开发文档.md §6.13）。**没有数据源能判定哪种实现是对的**。</p>
 *
 * <p>所以这里只做「定义层」可确定的部分：地盘命宫 = 天盘身宫、人盘命宫 = 天盘福德宫
 * （王亭之《王亭之谈斗数与玄空》），并给出该宫的干支与纳音五行局 ——
 * 局不同就意味着紫微位置、十四主星全都不同，用户能直观看到「三盘差在哪」。
 * 给一个无法验证的假盘，比只给差异摘要更糟。</p>
 */

import type { ZiweiChart } from './types'

/** 三盘标识 */
export type PanKey = 'tian' | 'di' | 'ren'

/** 单盘摘要 */
export interface PanSummary {
  key: PanKey
  /** 命宫地支 */
  branch: string
  /** 命宫干支（如「丙申」） */
  ganZhi: string
  /** 五行局（如「火六局」）；天盘直接用排盘库结果，地盘/人盘由纳音反推 */
  ju: string
}

const GANS = '甲乙丙丁戊己庚辛壬癸'
const ZHIS = '子丑寅卯辰巳午未申酉戌亥'

/**
 * 六十甲子的纳音五行局（每两组共用一个纳音，故 30 项）。
 *
 * <p>顺序按六十甲子：甲子乙丑 → 海中金（金四局）、丙寅丁卯 → 炉中火（火六局）……
 * 这份表只用于「某宫干支的五行局」，与八字侧的纳音展示各自独立（那边用 lunar-typescript 的字段）。</p>
 */
const NAYIN_JU = [
  '金四局', '火六局', '木三局', '土五局', '金四局', '火六局', '水二局', '土五局', '金四局', '木三局',
  '水二局', '土五局', '火六局', '木三局', '水二局', '金四局', '火六局', '木三局', '土五局', '金四局',
  '火六局', '水二局', '土五局', '金四局', '木三局', '水二局', '土五局', '火六局', '木三局', '水二局'
]

/** 干支 → 六十甲子序号（0=甲子 … 59=癸亥）；非法干支返回 -1 */
export function ganZhiIndex(ganZhi: string): number {
  if (typeof ganZhi !== 'string' || ganZhi.length < 2) return -1
  const g = GANS.indexOf(ganZhi.charAt(0))
  const z = ZHIS.indexOf(ganZhi.charAt(1))
  if (g < 0 || z < 0) return -1
  // 60 甲子里唯一满足「序 % 10 === 干序 且 序 % 12 === 支序」的数
  for (let i = 0; i < 60; i++) {
    if (i % 10 === g && i % 12 === z) return i
  }
  return -1
}

/**
 * 干支 → 五行局（纳音）。
 *
 * @example juOfGanZhi('丙申') === '火六局'；juOfGanZhi('壬子') === '木三局'
 */
export function juOfGanZhi(ganZhi: string): string {
  const idx = ganZhiIndex(ganZhi)
  if (idx < 0) return ''
  return NAYIN_JU[Math.floor(idx / 2)] ?? ''
}

/**
 * 三盘摘要（天 / 地 / 人）。
 *
 * <p>天盘取排盘库给的值；地盘以「天盘身宫」为命宫、人盘以「天盘福德宫」为命宫，
 * 各自的五行局由该宫干支的纳音反推。</p>
 */
export function threePanSummary(chart: ZiweiChart): PanSummary[] {
  const soul = chart.palaces.find((p) => p.name === '命宫')
  const body = chart.palaces.find((p) => p.isBodyPalace === true)
  const fuDe = chart.palaces.find((p) => p.name === '福德')
  const pick = (p: { heavenlyStem: string; earthlyBranch: string } | undefined) =>
    p ? { branch: p.earthlyBranch, ganZhi: `${p.heavenlyStem}${p.earthlyBranch}`, ju: juOfGanZhi(`${p.heavenlyStem}${p.earthlyBranch}`) } : null

  const out: PanSummary[] = []
  if (soul) {
    out.push({ key: 'tian', branch: soul.earthlyBranch, ganZhi: `${soul.heavenlyStem}${soul.earthlyBranch}`, ju: chart.fiveElementsClass })
  }
  const di = pick(body)
  if (di) out.push({ key: 'di', ...di })
  const ren = pick(fuDe)
  if (ren) out.push({ key: 'ren', ...ren })
  return out
}
