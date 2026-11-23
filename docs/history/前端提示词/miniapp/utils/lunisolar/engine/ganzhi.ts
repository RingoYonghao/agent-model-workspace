import type { WuXing } from '@/utils/lunisolar/types'
import {
  CHANG_SHENG,
  CHANG_SHENG_START,
  GAN,
  GAN_WU_XING,
  GAN_YANG,
  SHI_SHEN,
  WU_XING_KE,
  WU_XING_SHENG,
  ZHI,
  ZHI_WU_XING
} from '@/utils/lunisolar/engine/constants'

/**
 * 干支基础运算（纯函数，无副作用、无时间依赖）。
 *
 * <p>这里是所有上层能力的原子层：十神、长生、旬空、五行。
 * 每个函数都能用「已知干支 → 期望结果」直接对照验证，不依赖任何库。</p>
 */

/** 天干索引（0 = 甲）；非法返回 -1 */
export function ganIndex(gan: string): number {
  return GAN.indexOf(gan as (typeof GAN)[number])
}

/** 地支索引（0 = 子）；非法返回 -1 */
export function zhiIndex(zhi: string): number {
  return ZHI.indexOf(zhi as (typeof ZHI)[number])
}

/** 天干五行；非法干支兜底为「土」并保持类型安全（调用方应先用 isGan 校验） */
export function ganWuXing(gan: string): WuXing {
  return GAN_WU_XING[gan] ?? '土'
}

/** 地支五行 */
export function zhiWuXing(zhi: string): WuXing {
  return ZHI_WU_XING[zhi] ?? '土'
}

/**
 * 十神简写（盘面「藏气」行用）。
 *
 * <p><b>不能用「取末字」</b>：比肩末字是「肩」、食神是「神」、偏财是「财」（与正财撞车）、
 * 偏印是「印」（与正印撞车）、伤官是「官」（与正官撞车）。专业排盘的约定是
 * 「比 / 劫 / 食 / 伤 / 才 / 财 / 杀 / 官 / 枭 / 印」，必须查表。</p>
 */
const SHI_SHEN_SHORT: Record<string, string> = {
  比肩: '比',
  劫财: '劫',
  食神: '食',
  伤官: '伤',
  偏财: '才',
  正财: '财',
  七杀: '杀',
  正官: '官',
  偏印: '枭',
  正印: '印'
}

/** 十神 → 简写；未知值退回末字（容错，不应出现） */
export function shortShiShen(name: string): string {
  return SHI_SHEN_SHORT[name] ?? (name ? name.slice(-1) : '')
}

/** 是否阳干（甲丙戊庚壬） */
export function isYangGan(gan: string): boolean {
  return GAN_YANG[gan] === true
}

/** 是否阳支（子寅辰午申戌） */
export function isYangZhi(zhi: string): boolean {
  return zhiIndex(zhi) % 2 === 0
}

export function isGan(value: string): boolean {
  return ganIndex(value) >= 0
}

export function isZhi(value: string): boolean {
  return zhiIndex(value) >= 0
}

/**
 * 十神：以 {@code dayGan}（日主）为我，求 {@code targetGan} 的十神。
 *
 * <p>口诀：同我者比劫、我生者食伤、我克者财、克我者官杀、生我者印；
 * 同阴阳为「偏」类（比肩/食神/偏财/七杀/偏印），异阴阳为「正」类。</p>
 *
 * @example shiShen('壬', '辛') === '正印'
 */
export function shiShen(dayGan: string, targetGan: string): string {
  if (!isGan(dayGan) || !isGan(targetGan)) {
    return ''
  }
  const me = ganWuXing(dayGan)
  const it = ganWuXing(targetGan)
  const samePolarity = isYangGan(dayGan) === isYangGan(targetGan)
  const pick = (group: { same: string; diff: string }): string => (samePolarity ? group.same : group.diff)

  if (me === it) return pick(SHI_SHEN.same)
  if (WU_XING_SHENG[me] === it) return pick(SHI_SHEN.output)
  if (WU_XING_KE[me] === it) return pick(SHI_SHEN.wealth)
  if (WU_XING_KE[it] === me) return pick(SHI_SHEN.officer)
  if (WU_XING_SHENG[it] === me) return pick(SHI_SHEN.resource)
  return ''
}

/**
 * 十二长生（地势）：天干在指定地支的状态。
 *
 * <p>阳干从长生位顺行、阴干逆行 —— 这是「星运 / 自坐」两行的唯一算法，
 * 两行差别只在于「用本柱天干」还是「固定用日干」。</p>
 */
export function changSheng(gan: string, zhi: string): string {
  const start = CHANG_SHENG_START[gan]
  const si = zhiIndex(start)
  const zi = zhiIndex(zhi)
  if (si < 0 || zi < 0) {
    return ''
  }
  const offset = isYangGan(gan) ? (zi - si + 12) % 12 : (si - zi + 12) % 12
  return CHANG_SHENG[offset]
}

/**
 * 旬空（空亡）：该干支所在的旬中缺失的两个地支。
 *
 * <p>算法：同旬干支满足 {@code (ganIdx - zhiIdx) mod 12} 相等，记为 offset；
 * 旬空即 {@code (10 - offset)} 与 {@code (11 - offset)} 两个支。
 * 校验样例：辛巳 → 申酉；甲子 → 戌亥；甲戌 → 申酉。</p>
 */
export function xunKong(gan: string, zhi: string): string {
  const gi = ganIndex(gan)
  const zi = zhiIndex(zhi)
  if (gi < 0 || zi < 0) {
    return ''
  }
  const offset = ((gi - zi) % 12 + 12) % 12
  return `${ZHI[(10 - offset) % 12]}${ZHI[(11 - offset) % 12]}`
}

/** 六十甲子序号（0 = 甲子），非法返回 -1 */
export function jiaZiIndex(gan: string, zhi: string): number {
  const gi = ganIndex(gan)
  const zi = zhiIndex(zhi)
  if (gi < 0 || zi < 0 || gi % 2 !== zi % 2) {
    return -1
  }
  for (let i = 0; i < 60; i++) {
    if (i % 10 === gi && i % 12 === zi) {
      return i
    }
  }
  return -1
}
