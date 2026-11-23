/**
 * 时间轴的自算部分（流年 / 流月 / 流日 / 流时）。
 *
 * <p><b>为什么抽成独立文件</b>：表图页为了避免「100 个流年各调一次 `buildHoroscope`」的性能问题，
 * 这几层是自己算的；而命盘页走的是 iztro 的 `astrolabe.horoscope()`。**同一件事两套实现**是隐患，
 * 所以把自算部分收成一个纯函数模块，表图页引用它、`check-ziwei-consistency.mjs` 也引用它，
 * 再用 iztro 的结果反过来验它 —— 这样「自算」与「库算」不会各漂各的。</p>
 *
 * <p>本文件不含任何排盘库调用，只做干支/斗君的算术。</p>
 */

export const GANS = '甲乙丙丁戊己庚辛壬癸'
export const ZHIS = '子丑寅卯辰巳午未申酉戌亥'
export const MONTH_CN = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']

/** 公历年 → 干支（(y−4) 为六十甲子锚点） */
export function ganZhiOfYear(year: number): string {
  const g = (((year - 4) % 10) + 10) % 10
  const z = (((year - 4) % 12) + 12) % 12
  return `${GANS.charAt(g)}${ZHIS.charAt(z)}`
}

/** 五虎遁：由年干定正月天干，再顺推到第 n 个农历月（n 从 1 起） */
export function monthStemOf(yearGan: string, n: number): string {
  const base = ((GANS.indexOf(yearGan) % 5) * 2 + 2) % 10
  return GANS.charAt((base + (n - 1)) % 10)
}

/** 五鼠遁：由日干定子时天干，再顺推到第 hourIdx 个时辰（0=子） */
export function hourStemOf(dayGan: string, hourIdx: number): string {
  const base = (GANS.indexOf(dayGan) % 5) * 2
  return GANS.charAt((base + hourIdx) % 10)
}

/**
 * 流月斗君（**地支序**，不是宫殿索引）。
 *
 * <p>口诀：流年岁建起正月，逆逢生月顺回程。即从当年太岁支起，逆数到生月，再顺数到生时。</p>
 *
 * @param taiSuiBranch 当年年支序（子=0）
 * @param birthMonth   出生农历月（1–12）
 * @param birthHourBranch 出生时支序（子=0）
 */
export function douJunBranchOf(taiSuiBranch: number, birthMonth: number, birthHourBranch: number): number {
  return (((taiSuiBranch - (birthMonth - 1) + birthHourBranch) % 12) + 12) % 12
}

/** 第 n 个流月的命宫地支序 */
export function flowMonthBranchOf(douJunBranch: number, n: number): number {
  return (douJunBranch + (n - 1)) % 12
}

/** 流年命宫地支序 = 当年年支序（太岁宫） */
export function flowYearBranchOf(year: number): number {
  return (((year - 4) % 12) + 12) % 12
}
