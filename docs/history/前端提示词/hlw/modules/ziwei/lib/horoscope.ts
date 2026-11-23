/**
 * 紫微运限（六层）与飞星四化。
 *
 * <p><b>两件事分开处理</b>：</p>
 * <ul>
 *   <li><b>运限必须由引擎算</b> —— 它依赖排盘库的 horoscope 层（星盘重建 + 流耀布列），
 *       前端复算就会与本命盘口径分叉（闰月/晚子时/真太阳时的处理都在引擎里）。
 *       所以走 `POST /derive`（kind=horoscope），入参是起盘表单而不是盘面快照 ——
 *       快照里没有那几位入参。</li>
 *   <li><b>飞星是纯查表</b> —— 「宫干 → 十干四化 → 星在哪一宫」全部可由本命盘算出，
 *       不涉及任何历法，因此放在前端，切换视图时零延迟。</li>
 * </ul>
 *
 * <p>十干四化表由排盘库实排反推并与开源实现核对过（见小程序 `utils/ziwei/school.ts` 注释），
 * 这里原样移植；庚干是十干中唯一有流派分歧的一干，走 5 变体表。</p>
 */

import { derivePan } from '@/pan/api'

import { unpadDate } from './constants'
import type { ZiweiSettings } from './constants'
import type { ZiweiChart, ZiweiStar } from './types'

/** 四化顺序（禄 / 权 / 科 / 忌） */
export const MUTAGEN_ORDER = ['禄', '权', '科', '忌'] as const

/** 十干四化（禄 / 权 / 科 / 忌） */
export const MUTAGEN_TABLE: Readonly<Record<string, readonly string[]>> = {
  甲: ['廉贞', '破军', '武曲', '太阳'],
  乙: ['天机', '天梁', '紫微', '太阴'],
  丙: ['天同', '天机', '文昌', '廉贞'],
  丁: ['太阴', '天同', '天机', '巨门'],
  戊: ['贪狼', '太阴', '右弼', '天机'],
  己: ['武曲', '贪狼', '天梁', '文曲'],
  庚: ['太阳', '武曲', '太阴', '天同'],
  辛: ['巨门', '太阳', '文曲', '文昌'],
  壬: ['天梁', '紫微', '左辅', '武曲'],
  癸: ['破军', '巨门', '太阴', '贪狼'],
}

/** 庚干四化的 5 种流派变体（十干中唯一有分歧者） */
export const GENG_SIHUA_TABLE: Readonly<Record<string, readonly string[]>> = {
  GYWYT: ['太阳', '武曲', '太阴', '天同'],
  GYWTY: ['太阳', '武曲', '天同', '太阴'],
  GYWFT: ['太阳', '武曲', '天府', '天同'],
  GYWFX: ['太阳', '武曲', '天府', '天相'],
  GYWTX: ['太阳', '武曲', '天同', '天相'],
}

/** 某天干的四化四星（庚干按流派变体取） */
export function mutagensOf(stem: string, gengSihua: string): string[] {
  if (stem === '庚') {
    return [...(GENG_SIHUA_TABLE[gengSihua] ?? GENG_SIHUA_TABLE.GYWYT ?? [])]
  }
  return [...(MUTAGEN_TABLE[stem] ?? [])]
}

/* ---------------- 飞星 ---------------- */

/** 一条飞化：哪个宫干把哪颗星化成了什么，飞进哪个宫 */
export interface ZiweiMutagenEdge {
  mutagen: string
  star: string
  /** 星曜所在宫（本命宫名） */
  toPalace: string
  /** 目标宫下标（与 palaces 同序） */
  toIndex: number
  /** 是否自化（四化星仍在本宫） */
  self: boolean
}

/**
 * 星曜名 → 宫下标（飞星定位用）。
 *
 * <p>导出是为了让调用方<b>算一次、多处复用</b>：一次方盘渲染要查 12 个宫 × 4 条飞化，
 * 详情弹层再查 24 次，若每次都重建这张表，等于每帧遍历全盘星曜数十遍。</p>
 */
export function starPalaceIndexOf(chart: ZiweiChart): Map<string, number> {
  const map = new Map<string, number>()
  chart.palaces.forEach((palace, index) => {
    for (const star of [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars]) {
      if (!map.has(star.name)) map.set(star.name, index)
    }
  })
  return map
}

/**
 * 飞星：某个宫的宫干把哪四颗星化成了禄/权/科/忌，各飞进哪个宫。
 *
 * <p>自化（四化星仍在本宫）用 `self` 标出 —— 飞星盘里自化是关键信息，不能和「飞出去」混为一谈。</p>
 */
export function flyStarsOf(
  chart: ZiweiChart,
  palaceIndex: number,
  gengSihua: string,
  /** 可复用的星→宫索引；不传则现建（批量调用时应传入） */
  prebuilt?: Map<string, number>,
): ZiweiMutagenEdge[] {
  const palace = chart.palaces[palaceIndex]
  if (palace === undefined) return []
  const table = mutagensOf(palace.heavenlyStem, gengSihua)
  const indexOf = prebuilt ?? starPalaceIndexOf(chart)
  const out: ZiweiMutagenEdge[] = []
  table.forEach((star, k) => {
    const toIndex = indexOf.get(star)
    if (toIndex === undefined) return
    out.push({
      mutagen: MUTAGEN_ORDER[k] ?? '',
      star,
      toIndex,
      toPalace: chart.palaces[toIndex]?.name ?? '',
      self: toIndex === palaceIndex,
    })
  })
  return out
}

/** 本命生年四化星（用年干查表，与盘面上的四化标记同源） */
export function natalMutagens(chart: ZiweiChart, gengSihua: string): string[] {
  const yearStem = (chart.chineseDate.split(' ')[0] ?? '').charAt(0)
  return mutagensOf(yearStem, gengSihua)
}

/** 一组四化星 → 落宫端点（四化视图画 A/B/C/D 用） */
export function mutagenEdgesOf(chart: ZiweiChart, stars: readonly string[]): ZiweiMutagenEdge[] {
  const indexOf = starPalaceIndexOf(chart)
  const out: ZiweiMutagenEdge[] = []
  stars.forEach((star, k) => {
    const toIndex = indexOf.get(star)
    if (toIndex === undefined) return
    out.push({
      mutagen: MUTAGEN_ORDER[k] ?? '',
      star,
      toIndex,
      toPalace: chart.palaces[toIndex]?.name ?? '',
      self: false,
    })
  })
  return out
}

/* ---------------- 运限（引擎现算） ---------------- */

/** 运限层标识 */
export type ZiweiScope = 'decadal' | 'age' | 'yearly' | 'monthly' | 'daily' | 'hourly'

/**
 * 一个运限层。
 *
 * <p><b>数组与本命 palaces 同序</b>：引擎的 `palaceNames[i]` / `stars[i]` 都按本命宫下标对齐，
 * 渲染时按下标叠加即可，不必按干支反查 —— 反查反而会在闰月/子时边界上错位。</p>
 */
export interface ZiweiScopeLayer {
  scope: ZiweiScope
  name: string
  /** 该层所在宫下标 */
  index: number
  heavenlyStem: string
  earthlyBranch: string
  /** 该层四化星，顺序固定为 禄/权/科/忌 */
  mutagen: string[]
  /** 与本命 palaces 同序：该层十二宫的宫名 */
  palaceNames: string[]
  /** 与本命 palaces 同序：该宫内的流耀 */
  stars: ZiweiStar[][]
}

/** 小限层额外带虚岁 */
export interface ZiweiAgeLayer extends ZiweiScopeLayer {
  nominalAge: number
}

export interface ZiweiHoroscope {
  targetDate: string
  timeIndex: number
  age: ZiweiAgeLayer
  decadal: ZiweiScopeLayer
  yearly: ZiweiScopeLayer
  monthly: ZiweiScopeLayer
  daily: ZiweiScopeLayer
  hourly: ZiweiScopeLayer
}

/** 时间轴主链的层级（真父子关系：流月嵌在流年内、流日嵌在流月内） */
export type ZiweiScopeStep = 'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly'

/**
 * 时间轴主链：大限（10年）→ 流年（1年）→ 流月 → 流日 → 流时。
 *
 * <p><b>小限不在这条链上</b>：小限按虚岁起宫、男顺女逆，与太岁无关，是一年粒度上的
 * **另一条并行体系**（实务上是「主看流年、参看小限」）。把它塞进链里会暗示
 * 「小限是大限的下一层、流年的上一层」，八字上不成立；做成「年：小限/流年 二选一」
 * 则更糟 —— 那等于要求用户在两个都要看的体系里挑一个。</p>
 *
 * <p>所以主链只放真层级，小限单独一张并列卡（见页面），且不参与盘面叠加。</p>
 */
export const SCOPE_STEPS: ReadonlyArray<{ scope: ZiweiScopeStep; label: string; hint: string }> = [
  { scope: 'decadal', label: '大限', hint: '十年一步，定十年基调' },
  { scope: 'yearly', label: '流年', hint: '以太岁宫看当年事' },
  { scope: 'monthly', label: '流月', hint: '按月轮转' },
  { scope: 'daily', label: '流日', hint: '按日轮转' },
  { scope: 'hourly', label: '流时', hint: '按时辰轮转' },
]

/**
 * 起盘表单 → 引擎的 ZiweiForm。
 *
 * <p>字段名有两处历史差异必须映射：本端用 `trueSolar`（布尔），引擎要 `useTrueSolarTime`；
 * 本端的口径放在 `settings` 里，引擎要平铺的 `school` + `lateZishi` + `applyDst`。
 * 映射只此一处，避免 `cast` 与 `horoscope` 各写一份导致口径分叉。</p>
 */
export interface EngineZiweiForm {
  name: string
  gender: '男' | '女'
  calendar: 'solar' | 'lunar'
  date: string
  leapMonth: boolean
  time: string
  birthPlace?: string
  longitude?: number
  useTrueSolarTime: boolean
  lateZishi: string
  applyDst: boolean
  school: ZiweiSettings
}

export function toEngineForm(form: {
  name: string
  gender: '男' | '女'
  calendar: 'solar' | 'lunar'
  date: string
  leapMonth: boolean
  time: string
  birthPlace?: string
  longitude?: number
  trueSolar: boolean
  settings: ZiweiSettings
}): EngineZiweiForm {
  return {
    name: form.name,
    gender: form.gender,
    calendar: form.calendar,
    // 与 castZiwei 用同一个归一化：引擎只认 `YYYY-M-D`（不补零）
    date: unpadDate(form.date),
    leapMonth: form.leapMonth,
    time: form.time,
    ...(form.birthPlace === undefined ? {} : { birthPlace: form.birthPlace }),
    ...(form.longitude === undefined ? {} : { longitude: form.longitude }),
    useTrueSolarTime: form.trueSolar,
    lateZishi: form.settings.lateZishi,
    applyDst: form.settings.applyDst,
    school: { ...form.settings },
  }
}

/** 取某一天的六层运限（引擎现算，不落库） */
export async function fetchHoroscope(
  form: EngineZiweiForm,
  targetDate: string,
  timeIndex = 0,
): Promise<ZiweiHoroscope> {
  return derivePan<ZiweiHoroscope>(
    { module: 'ziwei', kind: 'horoscope', form, targetDate, timeIndex },
  )
}
