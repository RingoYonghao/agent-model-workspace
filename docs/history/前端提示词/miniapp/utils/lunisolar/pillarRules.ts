/**
 * 四柱内部的推导规则：五虎遁（年干 → 月干）与五鼠遁（日干 → 时干）。
 *
 * <p><b>为什么需要这一层</b>：四柱不是四个独立的「干 + 支」，而是两组强约束：</p>
 * <ul>
 *   <li>年干 → 月柱：十二个月的天干被唯一确定（月支序列固定为寅卯辰…丑），
 *       所以「年柱定了，月柱只有 12 种可能」——不是范围，是枚举；</li>
 *   <li>日干 → 时柱：十二个时辰的天干同样被唯一确定，时柱也只有 12 种可能。</li>
 * </ul>
 *
 * <p>年柱与日柱之间、月柱与日柱之间没有任何遁法关系（日柱由连续干支纪日决定），
 * 所以「选了年柱」推不出日柱 —— 这是这套规则里唯一的断点，也是四柱需要
 * 反查而不是纯推导的原因。</p>
 *
 * <p><b>月支必须按节划分</b>：这里只做「给定月支求月干」，不判断某天属于哪个月 ——
 * 后者要看节气（立春、惊蛰…），属于排盘引擎的职责。</p>
 */

import { GAN, ZHI } from '@/utils/lunisolar/almanac'

/** 一柱干支 */
export interface GanZhiPillar {
  gan: string
  zhi: string
}

/**
 * 五虎遁：年干 → 寅月天干的下标。
 *
 * <p>甲己之年丙作首、乙庚之岁戊为头、丙辛必定寻庚起、丁壬壬位顺行流、戊癸甲寅。</p>
 */
const FIVE_TIGER: Record<string, number> = {
  甲: 2,
  己: 2,
  乙: 4,
  庚: 4,
  丙: 6,
  辛: 6,
  丁: 8,
  壬: 8,
  戊: 0,
  癸: 0
}

/** 月支从寅起算的序号（寅 = 0 … 丑 = 11），用于按月顺序推月干 */
function monthOrderOf(monthZhi: string): number {
  const idx = ZHI.indexOf(monthZhi)
  if (idx < 0) {
    return -1
  }
  // 月序以寅为首：寅(2) → 0，卯(3) → 1，子(0) → 10，丑(1) → 11
  return (idx - 2 + 12) % 12
}

/**
 * 由年干与月支求月干（五虎遁）。
 *
 * @returns 合法干支时返回天干字符；输入非法时返回空串
 */
export function monthGanOf(yearGan: string, monthZhi: string): string {
  const start = FIVE_TIGER[yearGan]
  const order = monthOrderOf(monthZhi)
  if (start === undefined || order < 0) {
    return ''
  }
  return GAN[(start + order) % 10]
}

/**
 * 由日干与时支求时干（五鼠遁）。
 *
 * <p>甲己还加甲、乙庚丙作初、丙辛从戊起、丁壬庚子居、戊癸壬子。写成公式即
 * {@code 时干索引 = (日干索引 % 5) * 2 + 时支索引}（时支从子起）。</p>
 *
 * @returns 合法干支时返回天干字符；输入非法时返回空串
 */
export function timeGanOf(dayGan: string, timeZhi: string): string {
  const dayIdx = GAN.indexOf(dayGan)
  const zhiIdx = ZHI.indexOf(timeZhi)
  if (dayIdx < 0 || zhiIdx < 0) {
    return ''
  }
  return GAN[((dayIdx % 5) * 2 + zhiIdx) % 10]
}

/**
 * 把月柱、时柱的天干对齐到年干 / 日干。
 *
 * <p><b>解决什么</b>：四柱编辑里改年柱或日柱后，原月干、时干就与新值不匹配了
 * （比如年干由甲改乙，寅月的月干必须从丙变戊）。不重算的话，盘面上会出现
 * 「乙年丙寅月」这种任何年份都排不出来的组合 —— 而干支校验只能发现单柱内
 * 阴阳错配，发现不了这种跨柱错配。</p>
 *
 * <p>只改天干、不动地支：地支是用户选定的（代表出生月份 / 时辰），
 * 天干只是它的推导结果。</p>
 */
export function alignPillars<T extends GanZhiPillar>(pillars: T[]): T[] {
  const out = pillars.map((p) => ({ ...p }))
  const [year, month, day, time] = out
  if (year && month && year.gan && month.zhi) {
    const gan = monthGanOf(year.gan, month.zhi)
    if (gan) {
      month.gan = gan
    }
  }
  if (day && time && day.gan && time.zhi) {
    const gan = timeGanOf(day.gan, time.zhi)
    if (gan) {
      time.gan = gan
    }
  }
  return out
}

/**
 * 某个柱的天干是否由其它柱推导得出。
 *
 * <p>月柱、时柱的天干不可独立选择 —— 选月支/时支即唯一确定，两列独立滚动的
 * 做法必然能滚出非法组合。</p>
 */
export function isDerivedGan(index: number): boolean {
  return index === 1 || index === 3
}
