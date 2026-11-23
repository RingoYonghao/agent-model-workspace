import { EightChar, Lunar, Solar } from 'lunar-typescript'
import type { BaziDateInput, Pillar } from '@/utils/lunisolar/types'
import { ZHI, ZHI_SHI } from '@/utils/lunisolar/engine/constants'
import { DEFAULT_SECT } from '@/utils/lunisolar/engine/version'

/**
 * 时间 → 四柱。
 *
 * <p>本文件是<b>唯一</b>接触 lunar 时间解析的地方：上层的十神、藏干、大运都基于这里产出的
 * {@link EightChar}，换排盘引擎（后端精确排盘）只需替换本文件与 {@link buildBaziDetail} 的调用。</p>
 *
 * <p>三个必须显式的口径：</p>
 * <ol>
 *   <li><b>晚子时</b>：{@code sect=1} 时 23 点后日柱算次日，{@code sect=2} 算当日（默认）；</li>
 *   <li><b>真太阳时</b>：传 {@code trueSolarOffsetMinutes} 时先把时间平移到真太阳时再排，
 *       可能跨日（跨日时农历、日柱都会变，这是正确行为）；</li>
 *   <li><b>月柱以节气为界</b>：由库按交节时刻精确判定，不要用"农历月份"近似。</li>
 * </ol>
 */

/** 排盘选项 */
export interface PillarOptions {
  /** 晚子时口径：1=次日，2=当日（默认 2） */
  sect?: number
  /** 真太阳时偏移（分钟），正数表示真太阳时早于北京时间 */
  trueSolarOffsetMinutes?: number
}

/** 四柱解析结果 */
export interface PillarResult {
  /** 农历对象（提供节气、胎元、命宫等） */
  lunar: Lunar
  /** 八字对象（提供十神、藏干、纳音、长生、大运） */
  eightChar: EightChar
  /** 四柱干支 */
  pillars: [Pillar, Pillar, Pillar, Pillar]
  /** 实际参与排盘的公历时刻（已应用真太阳时） */
  solar: Solar
  /** 时辰名，如「午时」 */
  zhiShiText: string
  /** 晚子时口径 */
  sect: number
  /** 真太阳时偏移，0 表示未应用 */
  trueSolarOffsetMinutes: number
}

/** 把用户输入（公历或农历）统一成公历 */
export function solarOfInput(input: BaziDateInput): Solar {
  if (input.solar) {
    const s = input.solar
    return Solar.fromYmdHms(s.year, s.month, s.day, s.hour, s.minute, 0)
  }
  if (input.lunar) {
    const { year, month, day, hour, minute, leap } = input.lunar
    // lunar 库约定：闰月传负数月份
    const lunar = leap ? Lunar.fromYmd(year, -month, day) : Lunar.fromYmd(year, month, day)
    const s = lunar.getSolar()
    // 农历只精确到日，时分用用户输入补（口径与 calendar.ts 的 solarOf 一致）
    return Solar.fromYmdHms(s.getYear(), s.getMonth(), s.getDay(), hour, minute, 0)
  }
  // 兜底：调用方保证至少给一种；这里退回 1970，避免抛错中断整个页面
  return Solar.fromYmdHms(1970, 1, 1, 0, 0, 0)
}

/** 按分钟平移时间（真太阳时），可能跨日 */
function shiftByMinutes(base: Solar, minutes: number): Solar {
  if (!minutes) {
    return base
  }
  const date = new Date(
    base.getYear(),
    base.getMonth() - 1,
    base.getDay(),
    base.getHour(),
    base.getMinute(),
    base.getSecond()
  )
  const shifted = new Date(date.getTime() + minutes * 60000)
  return Solar.fromYmdHms(
    shifted.getFullYear(),
    shifted.getMonth() + 1,
    shifted.getDate(),
    shifted.getHours(),
    shifted.getMinutes(),
    shifted.getSeconds()
  )
}

/**
 * 解析四柱。
 *
 * @param input 起盘输入（公历或农历）
 * @param options 口径选项；默认 {@link DEFAULT_SECT}、不启用真太阳时
 */
export function buildPillars(input: BaziDateInput, options: PillarOptions = {}): PillarResult {
  const sect = options.sect ?? DEFAULT_SECT
  const offset = Math.round(options.trueSolarOffsetMinutes ?? 0)
  const base = solarOfInput(input)
  const solar = shiftByMinutes(base, offset)
  const lunar = solar.getLunar()

  const eightChar = lunar.getEightChar()
  // 必须显式设置：库的默认值会随版本变化，写死才能保证存档可复现
  eightChar.setSect(sect)

  const pillars = [eightChar.getYear(), eightChar.getMonth(), eightChar.getDay(), eightChar.getTime()].map(
    (text) => ({ gan: text.slice(0, 1), zhi: text.slice(1, 2) })
  ) as [Pillar, Pillar, Pillar, Pillar]

  const zhiIdx = ZHI.indexOf(pillars[3].zhi as (typeof ZHI)[number])

  return {
    lunar,
    eightChar,
    pillars,
    solar,
    zhiShiText: zhiIdx >= 0 ? ZHI_SHI[zhiIdx] : '',
    sect,
    trueSolarOffsetMinutes: offset
  }
}
