/**
 * 紫微斗数排盘引擎（模块私有）。
 *
 * <p><b>排盘交给 iztro，不自造算法</b>：十二宫安星、四化、大限、五行局这些是
 * 「一步错则全盘失真」的查表 + 编排逻辑，成熟开源库（iztro）经过大量回归，
 * 比现场手写可靠。本文件只做三件事：</p>
 * <ol>
 *   <li>把页面表单（含真太阳时、晚子时流派）归一成 iztro 的入参；</li>
 *   <li>把 iztro 的 FunctionalAstrolabe 映射成可序列化的 {@link ZiweiChart}
 *       （存档快照要能 JSON 落库、回看不重算）；</li>
 *   <li>附带命宫三方四正、四化落宫等派生信息，供 AI 断局 prompt 直接引用。</li>
 * </ol>
 *
 * <p><b>与参考实现（ziwei-doushu）的关系</b>：参考项目自带一套手写算法
 * （lib/ziwei/algorithm.ts），本模块不移植它 —— 两套算法并存只会带来
 * 「对不上时听谁的」问题。真太阳时口径移植自参考项目（trueSolarTime.ts），
 * 与其回归用例保持一致。</p>
 */

import { astro } from 'iztro'
import type { ZiweiChart, ZiweiForm, ZiweiPalace, ZiweiStar, ZiweiGender, ZiweiSchool } from './types'
import { lunarToSolarParts } from '@/utils/lunisolar/lunarDate'
import { Solar } from 'lunar-typescript'
import { leapFixFlag, mutagensOf, resolveSchool, MUTAGEN_ORDER } from './school'
import { mainlandDstOffsetMinutes } from './dst'
import {
  calculateTrueSolarTime,
  formatSignedMinutes,
  formatTrueSolarClock,
  resolveZiweiDayOffset,
  shiftGregorianDate
} from './trueSolarTime'

/**
 * 钟表小时 → iztro 时辰序号（0=早子 1=丑 … 11=亥 12=晚子）。
 *
 * <p>23 点归 12（晚子），0 点归 0（早子）—— 两者的命盘相同（同为子时），
 * 但日柱归属不同（晚子按次日论，见 iztro 内部约定），因此必须分开传。</p>
 */
export function timeToIndex(hour: number): number {
  if (hour === 23) return 12
  if (hour === 0) return 0
  return Math.floor((hour + 1) / 2)
}

/** 解析 YYYY-MM-DD */
function parseYmd(date: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  return { year, month, day }
}

/** 解析 HH:mm */
function parseHm(time: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

/** iztro 星曜 → 最小面 */
function mapStar(s: {
  name: string
  type: string
  brightness?: string | null
  mutagen?: string | null
}): ZiweiStar {
  return {
    name: s.name,
    type: s.type,
    brightness: s.brightness ?? '',
    mutagen: s.mutagen ?? ''
  }
}

/** 排盘入参（归一后的公历口径） */
export interface ChartInput {
  /** 排盘用公历日期（真太阳时/晚子时规则调整后） */
  solarDate: { year: number; month: number; day: number }
  /** 时辰序号（0-12） */
  timeIndex: number
  /** 校正后的钟点（真太阳时 / 原钟表时间），四柱推算用 */
  hour: number
  /** 校正后的分钟 */
  minute: number
  gender: ZiweiGender
  /** 真太阳时校正信息（未启用为 null） */
  trueSolar: ZiweiChart['trueSolar']
  /** 输入历法 */
  calendar: 'solar' | 'lunar'
  /** 流派口径（已归一，缺省即主流默认） */
  school: ZiweiSchool
  /** 传给排盘库的闰月调整开关（由流派 + 农历日算出） */
  leapFix: boolean
  /** 出生农历是否闰月 / 农历日（流月修正与测试用） */
  lunarLeap: boolean
  lunarDay: number
  /** 夏令时换算信息（未勾选为 null） */
  dst: ZiweiChart['dst']
}

/**
 * 表单 → 排盘入参。
 *
 * <p>处理顺序（顺序不能换）：⓪ 农历入参先换算成公历（真太阳时校正与晚子时日偏移
 * 都是公历日上的操作，必须先落到公历轴）；① 钟表时间 → 真太阳时校正（可选，经度+均时差）；
 * ② 晚子时流派定排盘日偏移；③ 归一出 iztro 的日期 + 时辰序号。</p>
 *
 * <p><b>为什么农历在入口就换算</b>：iztro 的 byLunar 与「先转公历再 bySolar」
 * 实测完全等价（300 张随机盘 0 差异，闰月样本亦一致，见 check-ziwei 回归），
 * 而 byLunar 链路拿不到换算后的公历日，真太阳时/晚子时的跨日偏移会在分派处丢失 ——
 * 统一走公历轴后这类偏移只有一条处理路径，不会漏。</p>
 */
export function resolveChartInput(form: ZiweiForm): ChartInput | { error: string } {
  const t = parseHm(form.time)
  if (!t) return { error: 'invalid-time' }

  // 先把日期落到公历轴：农历按「月号正数 + leapMonth 标记」→ 带符号月（闰月为负）
  let d: { year: number; month: number; day: number } | null
  if (form.calendar === 'lunar') {
    const lunar = parseLunarYmd(form.date)
    if (!lunar) return { error: 'invalid-date' }
    try {
      d = lunarToSolarParts(lunar.year, form.leapMonth === true ? -lunar.month : lunar.month, lunar.day)
    } catch {
      // 农历数据范围外 / 该月无此日
      return { error: 'invalid-date' }
    }
  } else {
    d = parseYmd(form.date)
    if (!d) return { error: 'invalid-date' }
  }

  const school = resolveSchool(form.school)
  let solarDate = d
  let hour = t.hour
  let minute = t.minute
  let trueSolar: ZiweiChart['trueSolar'] = null

  // ⓪ 夏令时换算：1986-1991 钟表快 1 小时，勾选后才减（默认不减，见 dst.ts 说明）
  let dst: ZiweiChart['dst'] = null
  if (form.applyDst) {
    const offset = mainlandDstOffsetMinutes(d.year, d.month, d.day, hour, minute)
    if (offset !== 0) {
      let totalMinutes = hour * 60 + minute + offset
      if (totalMinutes < 0) {
        totalMinutes += 24 * 60
        solarDate = shiftGregorianDate(solarDate, -1)
      }
      hour = Math.floor(totalMinutes / 60)
      minute = totalMinutes % 60
    }
    dst = { applied: offset !== 0, offsetMinutes: offset }
  }

  // ① 真太阳时（基于「已修正夏令时」的钟表时间）
  if (form.useTrueSolarTime && form.longitude !== undefined && Number.isFinite(form.longitude)) {
    const r = calculateTrueSolarTime({
      year: solarDate.year,
      month: solarDate.month,
      day: solarDate.day,
      clockHour: hour,
      clockMinute: minute,
      longitude: form.longitude
    })
    hour = r.hour
    minute = r.minute
    const dayShift = resolveZiweiDayOffset(r, form.lateZishi ?? 'next-day')
    solarDate = shiftGregorianDate(solarDate, dayShift)
    trueSolar = {
      clock: formatTrueSolarClock(r),
      offsetText: `${formatSignedMinutes(r.totalCorrectionMinutes)} 分`,
      totalMinutes: r.totalCorrectionMinutes,
      dayOffset: dayShift
    }
  } else if (hour === 23 && (form.lateZishi ?? 'next-day') === 'current-day') {
    // 未开真太阳时，也要处理晚子时流派：算当日 = 排盘日退回一天（日柱用当日）
    solarDate = shiftGregorianDate(solarDate, -1)
  }

  // ② 闰月口径：由流派 + 农历日算出给排盘库的 fixLeap（half 规则要看「是否过了十五」）
  const lunarInfo = lunarInfoOf(solarDate)

  return {
    solarDate,
    timeIndex: timeToIndex(hour),
    hour,
    minute,
    gender: form.gender,
    trueSolar,
    calendar: form.calendar,
    school,
    leapFix: leapFixFlag(school.leapRule, lunarInfo.isLeap, lunarInfo.day),
    lunarLeap: lunarInfo.isLeap,
    lunarDay: lunarInfo.day,
    dst
  }
}

/** 公历日 → 农历（是否闰月、农历日），闰月口径与流月修正都要用 */
function lunarInfoOf(date: { year: number; month: number; day: number }): { isLeap: boolean; day: number } {
  try {
    const lunar = Solar.fromYmd(date.year, date.month, date.day).getLunar()
    // lunar-typescript 的闰月以负数月份表示
    return { isLeap: lunar.getMonth() < 0, day: lunar.getDay() }
  } catch {
    return { isLeap: false, day: 1 }
  }
}

/** 农历字符串（YYYY-M-D）→ 数字三元组 */
function parseLunarYmd(lunar: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(lunar.trim())
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

/**
 * 排盘。入参为 {@link resolveChartInput} 的输出（入参不合法时返回错误码）。
 *
 * <p>农历已在 {@link resolveChartInput} 换算成公历，这里只走 bySolar 一条链路 ——
 * 与 byLunar 实测等价（见该函数注释），且真太阳时 / 晚子时的跨日偏移已在公历轴上算完，
 * 不会再被分派到另一条链路时丢掉。</p>
 */
export function buildChart(input: ChartInput | { error: string }): ZiweiChart | { error: string } {
  if ('error' in input) return input

  const { year, month, day } = input.solarDate
  // 第四个参数 = 闰月口径（true 作下月 / false 作本月），由流派开关决定
  const astroChart = astro.bySolar(`${year}-${month}-${day}`, input.timeIndex, input.gender, input.leapFix)

  const palaces: ZiweiPalace[] = astroChart.palaces.map((p) => ({
    name: p.name,
    heavenlyStem: p.heavenlyStem,
    earthlyBranch: p.earthlyBranch,
    isBodyPalace: p.isBodyPalace,
    majorStars: (p.majorStars ?? []).map(mapStar),
    minorStars: (p.minorStars ?? []).map(mapStar),
    adjectiveStars: (p.adjectiveStars ?? []).map(mapStar),
    decadalRange: `${p.decadal.range[0]}-${p.decadal.range[1]}`,
    decadalStem: p.decadal.heavenlyStem,
    decadalBranch: p.decadal.earthlyBranch,
    ages: Array.isArray(p.ages) ? [...p.ages] : []
  }))

  // 生年四化按流派重贴（庚干 5 变体；其余九干与排盘库一致，等于只是复核一遍）
  applyNatalSihua(palaces, String(astroChart.chineseDate ?? '').split(' ')[0].charAt(0), input.school)

  return {
    solarDate: astroChart.solarDate,
    lunarDate: astroChart.lunarDate,
    chineseDate: astroChart.chineseDate,
    baziPillars: baziPillarsOf(input),
    time: astroChart.time,
    timeRange: astroChart.timeRange,
    gender: astroChart.gender as ZiweiGender,
    soulBranch: astroChart.earthlyBranchOfSoulPalace,
    bodyBranch: astroChart.earthlyBranchOfBodyPalace,
    // 命主 / 身主：排盘库按年支给出本命星（参考盘面也把它们放在中宫）
    soulStar: String((astroChart as unknown as { soul?: string }).soul ?? ''),
    bodyStar: String((astroChart as unknown as { body?: string }).body ?? ''),
    jieQi: jieQiOf(input),
    fiveElementsClass: astroChart.fiveElementsClass,
    palaces,
    trueSolar: input.trueSolar,
    school: input.school,
    dst: input.dst
  }
}

/**
 * 生年四化：按流派的十干表重贴星曜上的 `mutagen`。
 *
 * <p>为什么不能直接用排盘库的标记：庚干有 5 种流派变体，库只认自己的默认表；
 * 我们统一在这里**清空后重贴**，保证「盘面四化」与「四化条/飞星/四化盘」永远同源。</p>
 */
function applyNatalSihua(palaces: ZiweiPalace[], yearStem: string, school: ZiweiSchool): void {
  const table = mutagensOf(yearStem, school)
  if (!table.length) return
  for (const palace of palaces) {
    for (const star of [...palace.majorStars, ...palace.minorStars]) {
      const order = table.indexOf(star.name)
      star.mutagen = order >= 0 ? (MUTAGEN_ORDER[order] ?? '') : ''
    }
  }
}

/**
 * 子平四柱（立春换年 + <b>节气</b>换月），仅供展示。
 *
 * <p><b>为什么不直接用 iztro 的 chineseDate</b>：iztro 的月柱按<b>农历月</b>切换
 * （实测 1988-10-08 寒露 09:44 之后仍给辛酉，到 10-11 农历九月初一才变壬戌），
 * 那是紫微传统排盘的农历口径；而用户拿来对照的八字/其它排盘站（元亨利贞等）用的是
 * 节气月柱，同一天会差一个月柱。两个口径都对，但「四柱」这一栏按子平口径更符合预期。</p>
 *
 * <p><b>为什么不覆盖 chineseDate</b>：紫微的年干支必须按农历年（正月初一换年）——
 * 生年四化、大限顺逆、纳音局都以它为准。若把「立春换年」的子平年写进 chineseDate，
 * 立春到春节之间出生的人四化就会算错。所以这里只<b>另存</b>一份供展示。</p>
 */
function baziPillarsOf(input: ChartInput): string {
  try {
    const { year, month, day } = input.solarDate
    const lunar = Solar.fromYmdHms(year, month, day, input.hour, input.minute, 0).getLunar()
    return `${lunar.getYearInGanZhiExact()} ${lunar.getMonthInGanZhiExact()} ${lunar.getDayInGanZhiExact()} ${lunar.getTimeInGanZhi()}`
  } catch {
    // 库数据范围外（极少）：不展示四柱，页面回退到 chineseDate
    return ''
  }
}

/** 一步到位：表单 → 命盘 */
/**
 * 出生当日所处节气 + 交节时刻（用于中宫展示）。
 *
 * <p>只做展示，不参与任何计算 —— 紫微的月柱走农历口径，与节气无关。</p>
 */
function jieQiOf(input: ChartInput): string {
  try {
    const { year, month, day } = input.solarDate
    const lunar = Solar.fromYmdHms(year, month, day, input.hour, input.minute, 0).getLunar()
    const prev = lunar.getPrevJieQi(true)
    if (!prev) return ''
    const t = prev.getSolar()
    const p2 = (n: number): string => (n < 10 ? `0${n}` : String(n))
    return `${prev.getName()} ${p2(t.getMonth())}-${p2(t.getDay())} ${p2(t.getHour())}:${p2(t.getMinute())}`
  } catch {
    return ''
  }
}

export function paipan(form: ZiweiForm): ZiweiChart | { error: string } {
  return buildChart(resolveChartInput(form))
}

/* ==================== 派生信息（AI 断局 prompt 用） ==================== */

/** 命宫 */
export function soulPalace(chart: ZiweiChart): ZiweiPalace | undefined {
  return chart.palaces.find((p) => p.name === '命宫')
}

/** 命宫三方四正：命宫 + 财帛 + 官禄 + 迁移（iztro 宫名除命宫外无「宫」字后缀） */
export function soulTriple(chart: ZiweiChart): ZiweiPalace[] {
  const names = ['命宫', '财帛', '官禄', '迁移']
  return names
    .map((n) => chart.palaces.find((p) => p.name === n))
    .filter((p): p is ZiweiPalace => !!p)
}

/** 全盘四化星（生年四化）落宫 */
export function mutagenMap(chart: ZiweiChart): Array<{ star: string; mutagen: string; palace: string }> {
  const out: Array<{ star: string; mutagen: string; palace: string }> = []
  for (const p of chart.palaces) {
    for (const s of p.majorStars) {
      if (s.mutagen) out.push({ star: s.name, mutagen: s.mutagen, palace: p.name })
    }
    for (const s of p.minorStars) {
      if (s.mutagen) out.push({ star: s.name, mutagen: s.mutagen, palace: p.name })
    }
  }
  return out
}

/** 宫位一行摘要（AI prompt 文本用） */
export function palaceBrief(p: ZiweiPalace): string {
  const major = p.majorStars.length
    ? p.majorStars.map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ''}${s.mutagen ? `[${s.mutagen}]` : ''}`).join('、')
    : '空宫'
  const minor = p.minorStars.map((s) => s.name).join('、')
  return `${p.name}[${p.heavenlyStem}${p.earthlyBranch}]${p.isBodyPalace ? '(身宫)' : ''}：${major}${minor ? ` | ${minor}` : ''} | 大限${p.decadalRange}`
}

/* 真太阳时工具再出口：调用方（页面 / 校验脚本）只从本模块拿能力，不深挖子文件 */
export * from './trueSolarTime'
