import { Lunar, LunarYear, Solar } from 'lunar-typescript'

/**
 * 农历 ↔ 公历互转与农历月表（只给「万年历」弹层的农历口径使用）。
 *
 * <p><b>为什么不放进 almanac.ts</b>：那一层是「纯取模/查表」的确定性计算，刻意不依赖 lunar 库；
 * 本文件必须依赖库（农历月份长度、闰月、日名都来自库的历法数据），两者混在一起会让
 * 「哪天需要换掉 lunar」的判断变得模糊。</p>
 *
 * <p><b>月份的正负约定</b>：沿用 lunar 库的口径 —— 闰月用负数表示（闰四月 = {@code -4}）。
 * 对外暴露时同时给出 {@code leap} 布尔，避免调用方到处判符号。</p>
 */

/** 农历月（用于月份网格） */
export interface LunarMonthCell {
  /** 月份，闰月为负数（-4 = 闰四月） */
  month: number
  /** 是否闰月 */
  leap: boolean
  /** 该月天数（29 或 30） */
  days: number
  /** 显示名：1月…12月，闰月带前缀「闰」 */
  name: string
}

/** 某农历年的月份表（含闰月，按时间顺序） */
export function lunarMonthsOfYear(year: number): LunarMonthCell[] {
  try {
    return LunarYear.fromYear(year)
      .getMonths()
      // 必须按年份过滤：库里返回的是「跨年窗口」（前一年末两月 + 本年 12/13 月 + 下年首两月，
      // 共 15 项），不过滤会让月表多出重复的十一/十二月，网格多两格、
      // 按 month 找下标时还会命中去年的同月
      .filter((item) => item.getYear() === year)
      .map((item) => ({
        month: item.getMonth(),
        leap: item.getMonth() < 0,
        days: item.getDayCount(),
        name: `${item.getMonth() < 0 ? '闰' : ''}${Math.abs(item.getMonth())}月`
      }))
  } catch {
    // 超出农历数据范围的年份：按月长 30 天兜底，至少让界面可用
    return Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      leap: false,
      days: 30,
      name: `${i + 1}月`
    }))
  }
}

/** 农历日的显示名（初一…三十）。 */
export function lunarDayName(year: number, month: number, day: number): string {
  try {
    return Lunar.fromYmd(year, month, day).getDayInChinese()
  } catch {
    return String(day)
  }
}

/** 农历月的传统叫法：正月、二月……冬月、腊月（闰月加「闰」前缀） */
const LUNAR_MONTH_NAMES: Record<number, string> = {
  1: '正月',
  2: '二月',
  3: '三月',
  4: '四月',
  5: '五月',
  6: '六月',
  7: '七月',
  8: '八月',
  9: '九月',
  10: '十月',
  11: '冬月',
  12: '腊月'
}

/**
 * 农历月的显示名。
 *
 * @param month 带符号的月（闰月为负，如 -4 = 闰四月）
 */
export function lunarMonthName(month: number): string {
  const abs = Math.abs(month)
  const name = LUNAR_MONTH_NAMES[abs] || `${abs}月`
  return month < 0 ? `闰${name}` : name
}

/** 公历 → 农历（month 带符号，闰月为负） */
export function solarToLunarParts(
  year: number,
  month: number,
  day: number
): { year: number; month: number; day: number } {
  const lunar = Solar.fromYmd(year, month, day).getLunar()
  return { year: lunar.getYear(), month: lunar.getMonth(), day: lunar.getDay() }
}

/** 农历 → 公历（month 带符号，闰月为负） */
export function lunarToSolarParts(
  year: number,
  month: number,
  day: number
): { year: number; month: number; day: number } {
  const solar = Lunar.fromYmd(year, month, day).getSolar()
  return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() }
}
