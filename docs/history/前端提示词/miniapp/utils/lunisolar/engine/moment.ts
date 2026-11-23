import type { LiuRiItem, LiuShiItem } from '@/utils/lunisolar/types'
import { GAN, ZHI, ZHI_SHI } from '@/utils/lunisolar/engine/constants'
import { ganIndex, shiShen } from '@/utils/lunisolar/engine/ganzhi'
import { buildPillars, type PillarOptions } from '@/utils/lunisolar/engine/pillars'

/**
 * 流日 / 流时（任意时刻的干支）。
 *
 * <p><b>为什么流日不预生成、只按需算</b>：一年 365 天、十年 3650 条，流时更是 4.3 万条，
 * 写进快照会让存档从 30KB 涨到 MB 级。择日场景本就是"看一个区间"，范围由用户决定，
 * 现算（每次 <1ms）比预生成更合适。</p>
 *
 * <p><b>流日的代表性时刻取 12:00</b>：真太阳时偏移最大约 ±70 分钟（乌鲁木齐 −130 分），
 * 若用 00:30 加负偏移会退到前一天，出现"1 号的日柱是上月末"的错误。取正午最安全。</p>
 *
 * <p><b>流时用五鼠遁公式，不逐时排盘</b>：时干 = {@code (日干索引 % 5) * 2 + 时支索引}。
 * 这不是偷懒 —— 时辰干支只由日干与时支决定，公式即定义；公式还能避免逐时构造
 * {@code EightChar} 时的晚子时口径干扰（23:00 属于当日还是次日是"日"的问题，不是"时"的问题）。</p>
 */

/**
 * 某月每天的流日。
 *
 * @param year 公历年
 * @param month 公历月（1-12）
 * @param dayGan 日主天干（算日干十神）
 * @param options 口径（真太阳时偏移、晚子时）—— 与盘面保持一致
 */
export function buildLiuRiList(
  year: number,
  month: number,
  dayGan: string,
  options: PillarOptions = {}
): LiuRiItem[] {
  const dayCount = new Date(year, month, 0).getDate()
  const result: LiuRiItem[] = []
  for (let day = 1; day <= dayCount; day++) {
    const { eightChar } = buildPillars({ solar: { year, month, day, hour: 12, minute: 0 } }, options)
    const ganZhi = eightChar.getDay()
    result.push({
      date: `${year}-${pad(month)}-${pad(day)}`,
      ganZhi,
      shiShenGan: shiShen(dayGan, ganZhi.charAt(0))
    })
  }
  return result
}

/**
 * 某一天的 12 个流时（五鼠遁）。
 *
 * @param dayGanZhi 该日的日柱干支（如「甲戌」）
 * @param dayGan 日主天干（算时干十神；注意是该命主的日主，不是当天的日干）
 */
export function buildLiuShiList(dayGanZhi: string, dayGan: string): LiuShiItem[] {
  const dayIdx = ganIndex(dayGanZhi.charAt(0))
  if (dayIdx < 0) {
    return []
  }
  return ZHI_SHI.map((label, index) => {
    // 五鼠遁：甲己还加甲、乙庚丙作初、丙辛从戊起、丁壬庚子居、戊癸何方发壬子是真途
    const gan = GAN[((dayIdx % 5) * 2 + index) % 10]
    return {
      index,
      label,
      ganZhi: `${gan}${ZHI[index]}`,
      shiShenGan: shiShen(dayGan, gan)
    }
  })
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}
