/**
 * 紫微斗数流派配置（模块私有）。
 *
 * <p><b>为什么单独一层</b>：四个开关（闰月口径 / 换限口径 / 小限年界 / 庚干四化）
 * 各自都会**整盘级**地改变结果，但它们只在特定出生日才表现不同 —— 如果不集中管理，
 * 就会散落在各个函数里变成魔法值，谁也不知道当前是哪个口径。
 *
 * <p><b>解耦约定</b>：本文件只依赖 `./types`，不改排盘库的全局配置（`astro.config()`），
 * 也不触碰共享层（`utils/lunisuari` 等）—— 紫微模块下架时整目录删掉即可。</p>
 *
 * <p>口径来源与判定依据见 `docs/紫微斗数排盘算法手册.md` §13。</p>
 */

import type { ZiweiGengSihua, ZiweiMinorAgeBasis, ZiweiSchool } from './types'

/** 四化顺序（与排盘库 mutagen[] 顺序一致） */
export const MUTAGEN_ORDER = ['禄', '权', '科', '忌'] as const

/**
 * 十干四化表（禄 / 权 / 科 / 忌）。
 *
 * <p>来源：由排盘库实排反推（1984-1993 甲子→癸酉各一张盘读四化），并与第三方开源实现
 * `Renhuai123/ziwei-doushu` 的完整星名表逐干核对一致（`ziwei:check` §12 / §18 双重锁定）。</p>
 */
export const MUTAGEN_TABLE: Record<string, readonly string[]> = {
  甲: ['廉贞', '破军', '武曲', '太阳'],
  乙: ['天机', '天梁', '紫微', '太阴'],
  丙: ['天同', '天机', '文昌', '廉贞'],
  丁: ['太阴', '天同', '天机', '巨门'],
  戊: ['贪狼', '太阴', '右弼', '天机'],
  己: ['武曲', '贪狼', '天梁', '文曲'],
  庚: ['太阳', '武曲', '太阴', '天同'],
  辛: ['巨门', '太阳', '文曲', '文昌'],
  壬: ['天梁', '紫微', '左辅', '武曲'],
  癸: ['破军', '巨门', '太阴', '贪狼']
}

/** 庚干四化的 5 种流派变体（十干中唯一有分歧者） */
export const GENG_SIHUA_TABLE: Record<ZiweiGengSihua, readonly string[]> = {
  GYWYT: ['太阳', '武曲', '太阴', '天同'], // 阳武阴同（默认）
  GYWTY: ['太阳', '武曲', '天同', '太阴'], // 阳武同阴（科忌互换）
  GYWFT: ['太阳', '武曲', '天府', '天同'], // 阳武府同
  GYWFX: ['太阳', '武曲', '天府', '天相'], // 阳武府相
  GYWTX: ['太阳', '武曲', '天同', '天相'] // 阳武同相
}

/** 默认流派 = 主流通行口径（也是本模块改造前的历史行为，保证老档案不变样） */
export const DEFAULT_SCHOOL: ZiweiSchool = {
  leapRule: 'next',
  ageBasis: 'nominal',
  minorAgeBasis: 'lunar',
  gengSihua: 'GYWYT'
}

const LEAP_RULES: ZiweiSchool['leapRule'][] = ['next', 'current', 'half']
const AGE_BASES: ZiweiSchool['ageBasis'][] = ['nominal', 'birthday']
const MINOR_AGE_BASES: ZiweiMinorAgeBasis[] = ['lunar', 'solar']
const GENG_KEYS = Object.keys(GENG_SIHUA_TABLE) as ZiweiGengSihua[]

/**
 * 表单里的流派（可能缺字段、可能来自老档案）→ 完整配置。
 *
 * <p>非法值一律回落到默认口径，**不抛错** —— 老档案被手工改坏时也要能打开命盘。</p>
 */
export function resolveSchool(input?: Partial<ZiweiSchool> | null): ZiweiSchool {
  const pick = <T extends string>(values: T[], value: unknown, fallback: T): T =>
    values.includes(value as T) ? (value as T) : fallback
  return {
    leapRule: pick(LEAP_RULES, input?.leapRule, DEFAULT_SCHOOL.leapRule),
    ageBasis: pick(AGE_BASES, input?.ageBasis, DEFAULT_SCHOOL.ageBasis),
    minorAgeBasis: pick(MINOR_AGE_BASES, input?.minorAgeBasis, DEFAULT_SCHOOL.minorAgeBasis),
    gengSihua: pick(GENG_KEYS, input?.gengSihua, DEFAULT_SCHOOL.gengSihua)
  }
}

/**
 * 某天干的四化四星（禄权科忌），按流派取表。
 *
 * <p>庚干走变体表，其余九干各家一致。</p>
 */
export function mutagensOf(stem: string, school?: ZiweiSchool | null): string[] {
  const s = school ?? DEFAULT_SCHOOL
  if (stem === '庚') return [...(GENG_SIHUA_TABLE[s.gengSihua] ?? GENG_SIHUA_TABLE.GYWYT)]
  return [...(MUTAGEN_TABLE[stem] ?? [])]
}

/**
 * 闰月口径 → 传给排盘库的 `fixLeap`。
 *
 * <p>排盘库的语义：`true` = 闰月作下月、`false` = 闰月作本月；
 * 而 `half` 需要按**农历日**决定，故由本函数先算成布尔再传。</p>
 */
export function leapFixFlag(rule: ZiweiSchool['leapRule'], isLeapMonth: boolean, lunarDay: number): boolean {
  if (!isLeapMonth) return false
  if (rule === 'current') return false
  if (rule === 'half') return lunarDay > 15
  return true
}

/**
 * 流月层相对排盘库结果的**下标偏移**（闰月口径差异导致）。
 *
 * <p>排盘库算流月用的是「闰月按半月分段」（生月：上半月本月、下半月下月），
 * 与本模块 `next` / `current` 两种整月口径不一致，故需要修正：</p>
 * <ul>
 *   <li>`next`：闰月上半月按排盘库算成了本月 → 需 −1（再往前推一月）</li>
 *   <li>`current`：闰月下半月按排盘库算成了下月 → 需 +1</li>
 *   <li>`half`：与排盘库一致 → 0</li>
 * </ul>
 */
export function monthlyIndexShift(
  rule: ZiweiSchool['leapRule'],
  isLeapMonth: boolean,
  lunarDay: number
): number {
  if (!isLeapMonth) return 0
  if (rule === 'half') return 0
  if (rule === 'next') return lunarDay > 15 ? 0 : -1
  return lunarDay > 15 ? 1 : 0
}

/** 农历地支序（子=0…亥=11） */
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']

/** 取模到 0…11 */
export const fix12 = (value: number): number => ((value % 12) + 12) % 12

/**
 * 小限起宫（**墓库冲处**，不是年支宫）。
 *
 * <p>诀：「寅午戌人辰上起，申子辰人自戌宫，巳酉丑人未宫始，亥卯未人起丑宫」。</p>
 *
 * <p><b>返回宫位下标（0=寅）</b>，不是地支序 —— 两者差 2，混用会让小限整体偏两宫
 * （算法手册 ZW-09 的同类错误）。</p>
 */
export function minorStartIndex(yearBranch: string): number {
  const b = BRANCHES.indexOf(yearBranch)
  if (b < 0) return -1
  // 先按地支序取墓库之冲，再换算成宫位下标（下标 0 = 寅）
  let branch: number
  if ([2, 6, 10].includes(b)) branch = 4 // 寅午戌 → 辰
  else if ([8, 0, 4].includes(b)) branch = 10 // 申子辰 → 戌
  else if ([5, 9, 1].includes(b)) branch = 7 // 巳酉丑 → 未
  else branch = 1 // 亥卯未 → 丑
  return fix12(branch - 2)
}

/**
 * 小限宫下标。
 *
 * @param startIndex 起宫下标（{@link minorStartIndex}）
 * @param nominalAge 虚岁（1 起）
 * @param male       男顺女逆
 */
export function minorPalaceIndex(startIndex: number, nominalAge: number, male: boolean): number {
  if (startIndex < 0 || nominalAge <= 0) return -1
  const step = male ? 1 : -1
  return fix12(startIndex + step * (nominalAge - 1))
}

/**
 * 「生日换限」口径下用于查大限的岁数。
 *
 * <p>站方（元亨利贞）的做法不是用周岁，而是**虚岁但生日未到减一年**：</p>
 * <ul>
 *   <li>1983-11-22 生、目标 2026-10-25：虚岁 44，生日未到 → 用 43 → 落 34-43（站方一致）</li>
 *   <li>2010-12-31 生、目标 2026-10-25：虚岁 17，生日未到 → 用 16 → 落 16-25（站方一致）</li>
 *   <li>1992-02-27 生、生日已过：虚岁 35 → 落 34-43（与虚岁口径相同）</li>
 * </ul>
 *
 * @param nominalAge 农历虚岁（排盘库给出）
 * @param birth      出生公历日（归一后的排盘日）
 * @param target     目标公历日 YYYY-MM-DD
 */
export function decadeAgeOf(
  nominalAge: number,
  birth: { year: number; month: number; day: number },
  target: string
): number {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(target).trim())
  if (!m) return nominalAge
  const tm = Number(m[2])
  const td = Number(m[3])
  const passed = tm > birth.month || (tm === birth.month && td >= birth.day)
  return passed ? nominalAge : nominalAge - 1
}

/**
 * 公历年虚岁（目标年 − 出生公历年 + 1）。
 *
 * <p>用于「小限岁数」的公历口径；农历虚岁由排盘库给出。两者只在元旦~春节之间差 1。</p>
 */
export function solarNominalAge(birthYear: number, targetYear: number): number {
  return targetYear - birthYear + 1
}
