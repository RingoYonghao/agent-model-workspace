/**
 * 中国夏令时（1986–1991）识别（模块私有）。
 *
 * <p><b>为什么紫微要管这个</b>：那六年里 4 月中到 9 月中，钟表被人为拨快 1 小时。
 * 出生在夏令时期间的人，若照着「出生证明上的时间」排盘，时辰可能整体偏一个（差 1 小时正好跨时辰边界），
 * 而紫微是**两小时一个时辰**，边界很敏感。</p>
 *
 * <p><b>为什么不默认开</b>：不少人手上的出生时间已经自行换算过（或来自农历转换工具），
 * 再减一小时会算错。所以做成**用户勾选项**：界面在出生日期落在区间内时给提示，由用户决定。</p>
 *
 * <p>区间取通行的六年公告日期（起止均为 02:00）：</p>
 * <pre>
 *   1986: 05-04 ~ 09-14    1989: 04-16 ~ 09-17
 *   1987: 04-12 ~ 09-13    1990: 04-15 ~ 09-16
 *   1988: 04-10 ~ 09-11    1991: 04-14 ~ 09-15
 * </pre>
 * <p>1940–1949 部分城市也实行过夏令时，但区间零散、无统一公告，本模块不处理（见算法手册 TODO-05）。</p>
 */

export interface DstWindow {
  year: number
  startMonth: number
  startDay: number
  endMonth: number
  endDay: number
}

/** 中国大陆 1986–1991 夏令时区间 */
export const MAINLAND_DST_WINDOWS: readonly DstWindow[] = [
  { year: 1986, startMonth: 5, startDay: 4, endMonth: 9, endDay: 14 },
  { year: 1987, startMonth: 4, startDay: 12, endMonth: 9, endDay: 13 },
  { year: 1988, startMonth: 4, startDay: 10, endMonth: 9, endDay: 11 },
  { year: 1989, startMonth: 4, startDay: 16, endMonth: 9, endDay: 17 },
  { year: 1990, startMonth: 4, startDay: 15, endMonth: 9, endDay: 16 },
  { year: 1991, startMonth: 4, startDay: 14, endMonth: 9, endDay: 15 }
] as const

/** 夏令时把钟表拨快的小时数（换算标准时间要**减去**它） */
const DST_SHIFT_MINUTES = -60

/** 当天 02:00 对应的分钟数（夏令时起止都在 02:00） */
const TRANSITION_MINUTE = 2 * 60

/** 把「月-日」压成可比较的整数（MMDD） */
const mmdd = (month: number, day: number): number => month * 100 + day

/** 某公历日是否落在夏令时区间内（只判日期，不判时刻） */
export function isDateInMainlandDst(year: number, month: number, day: number): boolean {
  const window = MAINLAND_DST_WINDOWS.find((w) => w.year === year)
  if (!window) return false
  const value = mmdd(month, day)
  return value >= mmdd(window.startMonth, window.startDay) && value <= mmdd(window.endMonth, window.endDay)
}

/**
 * 夏令时偏移分钟数：落在区间内返回 −60，否则 0。
 *
 * <p>起止日按 02:00 切：起始日的 00:00–01:59 还是标准时间（尚未拨快），
 * 结束日的 00:00–01:59 仍在夏令时中（还没拨回）。</p>
 */
export function mainlandDstOffsetMinutes(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): number {
  const window = MAINLAND_DST_WINDOWS.find((w) => w.year === year)
  if (!window) return 0
  const value = mmdd(month, day)
  const minutes = hour * 60 + minute

  if (value === mmdd(window.startMonth, window.startDay)) {
    return minutes >= TRANSITION_MINUTE ? DST_SHIFT_MINUTES : 0
  }
  if (value === mmdd(window.endMonth, window.endDay)) {
    return minutes < TRANSITION_MINUTE ? DST_SHIFT_MINUTES : 0
  }
  return value > mmdd(window.startMonth, window.startDay) && value < mmdd(window.endMonth, window.endDay)
    ? DST_SHIFT_MINUTES
    : 0
}

/** 起盘页提示用：该出生日期是否需要询问「是否已换算夏令时」 */
export function needsDstPrompt(year: number, month: number, day: number): boolean {
  return isDateInMainlandDst(year, month, day)
}
