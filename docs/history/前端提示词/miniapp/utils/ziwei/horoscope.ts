/**
 * 紫微斗数运限引擎（模块私有）：大限 / 小限 / 流年 / 流月 / 流日 / 流时，以及飞星四化。
 *
 * <p><b>与命盘快照的关系</b>：本命盘遵守「存档即所见」——回看直接用档案里的
 * {@link ZiweiChart} 快照，不重算；运限层是「按目标日期现算」的派生视图，
 * 用存档里的起盘表单（{@link ZiweiForm}）重建 iztro 星盘后再取运限，
 * 因此不必（也不可能）把每个流年都落库。</p>
 *
 * <p><b>为什么数组按下标对齐</b>：iztro 的 {@code palaceNames[i]} / {@code stars[i]}
 * 与本命 {@code palaces[i]} 同序（第 i 个本命宫在该运限里叫什么、挂哪些流耀），
 * 渲染层按下标叠加即可，不必按干支反查 —— 反查反而会在闰月/子时边界上错位。</p>
 *
 * <p><b>飞星四化</b>：iztro 只给「生年四化」的星曜标记，不给「宫干 → 四化」这张表，
 * 所以 {@link MUTAGEN_TABLE} 由 iztro 实际排盘反推（1984-1993 甲子→癸酉各一张盘读四化），
 * 并由 {@code npm run ziwei:check} 每次回归复验 —— iztro 升级若改了表，测试会先炸。</p>
 */

import { astro } from 'iztro'
import { Solar } from 'lunar-typescript'

import { resolveChartInput } from './chart'
import {
  MUTAGEN_ORDER,
  MUTAGEN_TABLE,
  fix12,
  minorPalaceIndex,
  minorStartIndex,
  monthlyIndexShift,
  mutagensOf,
  decadeAgeOf,
  solarNominalAge
} from './school'
import type {
  ZiweiAgeLayer,
  ZiweiChart,
  ZiweiDecade,
  ZiweiForm,
  ZiweiHoroscope,
  ZiweiMutagenEdge,
  ZiweiScopeLayer,
  ZiweiStar
} from './types'

/** 四化顺序与十干表在 school.ts（流派相关），此处转出保持既有调用方不变 */
export { MUTAGEN_ORDER, MUTAGEN_TABLE }

/** 十二宫名（顺序固定：命宫之后逐宫**逆行**排布，见下） */
const PALACE_NAMES = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '官禄', '田宅', '福德', '父母']

/**
 * 命宫在 index 时的十二宫名。
 *
 * <p>⚠️ 宫名是**随地支逆行**的：命宫在戌，兄弟就在酉（宫位下标 −1），夫妻在申…
 * 所以 {@code palaceNames[i] = NAMES[(index − i) mod 12]}；
 * 写成 {@code (i − index)} 会让整圈宫名镜像翻转（`ziwei:check` §20 的「宫名整体错位」会抓到）。</p>
 */
function palaceNamesFor(index: number): string[] {
  return PALACE_NAMES.map((_, i) => PALACE_NAMES[fix12(index - i)] ?? '')
}

/** iztro 运限层的原始形状（只声明用到的字段，避免耦合到库的完整类型） */
interface RawLayer {
  name?: string
  index?: number
  heavenlyStem?: string
  earthlyBranch?: string
  mutagen?: string[]
  palaceNames?: string[]
  stars?: Array<Array<{ name: string; type?: string; brightness?: string | null; mutagen?: string | null }>>
  nominalAge?: number
}

/** 运限层 → 可序列化结构（星曜只留最小面，与 ZiweiStar 一致） */
function mapLayer(scope: ZiweiScopeLayer['scope'], raw: RawLayer): ZiweiScopeLayer {
  const stars: ZiweiStar[][] = (raw.stars ?? []).map((group) =>
    (group ?? []).map((star) => ({
      name: String(star.name ?? ''),
      type: String(star.type ?? ''),
      brightness: star.brightness ?? '',
      mutagen: star.mutagen ?? ''
    }))
  )
  return {
    scope,
    name: String(raw.name ?? ''),
    index: Number(raw.index ?? 0),
    heavenlyStem: String(raw.heavenlyStem ?? ''),
    earthlyBranch: String(raw.earthlyBranch ?? ''),
    mutagen: (raw.mutagen ?? []).map((name) => String(name)),
    palaceNames: (raw.palaceNames ?? []).map((name) => String(name)),
    stars
  }
}

/**
 * 运限：按目标日期取六层（大限 / 小限 / 流年 / 流月 / 流日 / 流时）。
 *
 * @param form       起盘表单（回看时来自档案 birthInput 还原）
 * @param targetDate 目标公历日 YYYY-MM-DD
 * @param timeIndex  目标时辰序号（0-12；只影响流时层）
 * @returns 计算失败（日期非法 / 超出库的数据范围）返回 null
 */
export function buildHoroscope(
  form: ZiweiForm,
  targetDate: string,
  timeIndex = 0
): ZiweiHoroscope | null {
  const input = resolveChartInput(form)
  if ('error' in input) return null
  const { year, month, day } = input.solarDate
  const school = input.school
  try {
    // 本命星盘按同一套归一口径重建（真太阳时 / 晚子时 / 闰月口径已计入），保证运限与本命同源
    const astrolabe = astro.bySolar(`${year}-${month}-${day}`, input.timeIndex, input.gender, input.leapFix)
    const raw = astrolabe.horoscope(targetDate, timeIndex)
    const age: ZiweiAgeLayer = {
      ...mapLayer('age', raw.age as RawLayer),
      nominalAge: Number((raw.age as RawLayer).nominalAge ?? 0)
    }
    const decadal = mapLayer('decadal', raw.decadal as RawLayer)
    const yearly = mapLayer('yearly', raw.yearly as RawLayer)
    const monthly = mapLayer('monthly', raw.monthly as RawLayer)
    const daily = mapLayer('daily', raw.daily as RawLayer)
    const hourly = mapLayer('hourly', raw.hourly as RawLayer)

    // ① 四化按流派重贴（庚干 5 变体；其余九干等于复核一遍）
    for (const layer of [decadal, yearly, monthly, daily, hourly]) {
      const table = mutagensOf(layer.heavenlyStem, school)
      if (table.length) layer.mutagen = table
    }

    // ② 换限口径：birthday = 按「周岁」落在哪一段大限（童限不适用，保持库的童限口径）
    if (school.ageBasis === 'birthday') {
      const ageReal = decadeAgeOf(age.nominalAge, input.solarDate, targetDate)
      const idx = astrolabe.palaces.findIndex((p) => {
        const range = (p.decadal?.range ?? []) as number[]
        return range.length === 2 && ageReal >= range[0] && ageReal <= range[1]
      })
      if (idx >= 0) {
        const palace = astrolabe.palaces[idx]
        decadal.index = idx
        decadal.heavenlyStem = palace.decadal.heavenlyStem
        decadal.earthlyBranch = palace.decadal.earthlyBranch
        decadal.palaceNames = palaceNamesFor(idx)
      }
    }

    // ③ 小限岁数口径：solar = 用「公历年虚岁」（起宫仍是墓库冲处，男顺女逆）
    if (school.minorAgeBasis === 'solar') {
      const targetYear = Number(String(targetDate).slice(0, 4))
      // 起宫用「出生」的农历年支（墓库冲处），岁数用公历年虚岁
      const birthYearBranch = String(astrolabe.chineseDate ?? '').split(' ')[0].charAt(1)
      const start = minorStartIndex(birthYearBranch)
      const idx = minorPalaceIndex(start, solarNominalAge(input.solarDate.year, targetYear), input.gender === '男')
      if (idx >= 0) {
        const palace = astrolabe.palaces[idx]
        age.index = idx
        age.heavenlyStem = palace.heavenlyStem
        age.earthlyBranch = palace.earthlyBranch
      }
    }

    // ④ 流月闰月口径：库固定按「半月分段」，next / current 需整体平移一格；
    //    流日 = 流月 + (日−1)、流时 = 流日 + 时支，都是「父层整体轮转」，
    //    所以月层平移后日层/时层必须跟着平移，否则会出现「流月对、流日差一宫」。
    const shift = monthlyIndexShift(school.leapRule, input.lunarLeap, input.lunarDay)
    if (shift !== 0) {
      for (const layer of [monthly, daily, hourly]) {
        const idx = fix12(layer.index + shift)
        layer.index = idx
        layer.palaceNames = palaceNamesFor(idx)
      }
    }

    return {
      targetDate,
      timeIndex,
      age,
      decadal,
      yearly,
      monthly,
      daily,
      hourly
    }
  } catch {
    return null
  }
}

/**
 * 大限条：十二宫各自的大限区间，按起始虚岁升序。
 *
 * <p>区间与宫位的对应关系来自本命盘（{@code palace.decadalRange}），
 * {@code horoscope.decadal.index} 就是「当前大限落在哪个宫」的下标。</p>
 */
export function decadesOf(chart: ZiweiChart): ZiweiDecade[] {
  return chart.palaces
    .map((palace, index) => {
      const start = Number((palace.decadalRange.split('-')[0] ?? '').trim())
      return {
        index,
        range: palace.decadalRange,
        startAge: Number.isFinite(start) ? start : 0,
        stemBranch: `${palace.decadalStem}${palace.decadalBranch}`,
        palaceName: palace.name
      }
    })
    .sort((a, b) => a.startAge - b.startAge)
}

/** 星曜名 → 宫下标（飞星定位用；四化星只可能是主星/辅星，但杂曜一并纳入更稳） */
function starPalaceIndex(chart: ZiweiChart): Map<string, number> {
  const map = new Map<string, number>()
  chart.palaces.forEach((palace, index) => {
    for (const star of [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars]) {
      if (!map.has(star.name)) {
        map.set(star.name, index)
      }
    }
  })
  return map
}

/**
 * 一组四化星 → 落宫连线端点（禄/权/科/忌顺序与入参一致）。
 *
 * <p>四化盘用它把「生年四化」或「当前运限四化」画成 A/B/C/D 连线；
 * 找不到的星曜（个别小星表里没有）会被跳过。</p>
 */
export function mutagenEdgesOf(chart: ZiweiChart, stars: string[]): ZiweiMutagenEdge[] {
  const indexOf = starPalaceIndex(chart)
  const out: ZiweiMutagenEdge[] = []
  stars.forEach((star, k) => {
    const toIndex = indexOf.get(star)
    if (toIndex === undefined) return
    out.push({
      mutagen: MUTAGEN_ORDER[k] ?? '',
      star,
      toIndex,
      toPalace: chart.palaces[toIndex]?.name ?? '',
      self: false
    })
  })
  return out
}

/**
 * 飞星：某个宫的宫干把哪四颗星化成了禄/权/科/忌，各飞进哪个宫。
 *
 * <p>自化（四化星仍在本宫）用 {@code self} 标出 —— 飞星盘里自化是关键信息，
 * 不能和「飞出去」混为一谈。</p>
 */
export function flyStarsOf(chart: ZiweiChart, palaceIndex: number): ZiweiMutagenEdge[] {
  const palace = chart.palaces[palaceIndex]
  // 宫干四化同样走流派表（庚干变体会影响飞星结果）
  const table = palace ? mutagensOf(palace.heavenlyStem, chart.school) : undefined
  if (!palace || !table) return []
  const indexOf = starPalaceIndex(chart)
  const out: ZiweiMutagenEdge[] = []
  table.forEach((star, k) => {
    const toIndex = indexOf.get(star)
    if (toIndex === undefined) return
    out.push({
      mutagen: MUTAGEN_ORDER[k] ?? '',
      star,
      toIndex,
      toPalace: chart.palaces[toIndex]?.name ?? '',
      self: toIndex === palaceIndex
    })
  })
  return out
}

/** 本命生年四化星（用年干查表，与盘面上的四化标记同源；庚干按流派变体） */
export function natalMutagens(chart: ZiweiChart): string[] {
  const yearStem = (chart.chineseDate.split(' ')[0] ?? '').charAt(0)
  return mutagensOf(yearStem, chart.school)
}

