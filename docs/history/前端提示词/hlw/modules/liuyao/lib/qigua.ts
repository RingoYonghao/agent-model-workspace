/**
 * 六爻起卦法：铜钱摇卦、时间起卦、报数起卦、每日一卦。
 *
 * <p><b>三种自动起卦互不重复</b>：</p>
 * <ul>
 *   <li><b>铜钱摇卦</b>：三枚铜钱摇六次，老阴老阳为动爻 —— 六爻最正统的起卦法；</li>
 *   <li><b>时间起卦</b>：以年支序 + 月 + 日 + 时支序取数，得上下卦与动爻；</li>
 *   <li><b>报数起卦</b>：时间起卦定本卦，再以报出的三数之和取动爻。</li>
 * </ul>
 *
 * <p><b>为什么报数起卦不直接用「三个数定上下卦」</b>：那是梅花易数的数字起卦法，
 * 与本项目的六爻（纳甲筮法）体系不是一路 —— 卦名、世应、六亲的排布规则都不一样。
 * 六爻里的「以数定动」是：以时间起卦得本卦，报数只定哪一爻动。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/liuyao/qigua.ts`，未改算法。农历取数改用
 * `@hlw/domain` 的 `solarToLunar`（原来的 `lunar-typescript` 在 PC 端没有依赖）。</p>
 */

import { solarToLunar } from '@hlw/domain'
import { BA_GUA, BA_GUA_KEYS, type BaGuaKey } from './gua64'
import { YAO, type QiguaResult, type YaoState } from './types'

/** 地支序：子 1 … 亥 12 */
const ZHI_ORDER = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const

/** 余数归一到 1..base（0 作 base —— 传统「余 0 作 8 / 作 6」） */
function mod(n: number, base: number): number {
  return (((n - 1) % base) + base) % base + 1
}

/**
 * 铜钱摇卦：三枚铜钱一次的结果 → 一爻。
 *
 * <p>背面为阳（3）。三背 = 老阳（重，动）、两背一字 = 少阳（单）、
 * 一背两字 = 少阴（拆）、三字 = 老阴（交，动）。</p>
 *
 * @param backs 三枚中背面朝上的枚数（0..3）
 */
export function yaoByCoins(backs: number): YaoState {
  if (backs === 3) return YAO.LAO_YANG
  if (backs === 2) return YAO.SHAO_YANG
  if (backs === 1) return YAO.SHAO_YIN
  return YAO.LAO_YIN
}

/** 摇一次三枚铜钱：返回每枚的正反（true = 背）与背面枚数 */
export function shakeCoins(): { coins: boolean[]; backs: number } {
  const coins = [Math.random() < 0.5, Math.random() < 0.5, Math.random() < 0.5]
  return { coins, backs: coins.filter(Boolean).length }
}

/** 上下卦 + 动爻 → 六爻（初爻在下） */
function yaosOfGua(upper: BaGuaKey, lower: BaGuaKey, movingPos: number): YaoState[] {
  const yangs = [...BA_GUA[lower].yang, ...BA_GUA[upper].yang]
  return yangs.map((yang, index) => {
    if (index + 1 === movingPos) {
      return yang ? YAO.LAO_YANG : YAO.LAO_YIN
    }
    return yang ? YAO.SHAO_YANG : YAO.SHAO_YIN
  })
}

/** 历法口径 */
export type QiguaCalendar = 'lunar' | 'solar'

/**
 * 时间起卦（六爻传统「年月日时起卦」）。
 *
 * <p>上卦 =（年支序 + 月 + 日）÷ 8 余数取卦；下卦再加时支序；动爻 = 同一和数 ÷ 6 余数。</p>
 *
 * <p><b>农历口径（默认）</b>：与主流在线排盘实测一致 —— 年支取农历年（正月初一分界），
 * 闰月按本月序数取数（闰二月作 2）。</p>
 *
 * <p><b>公历口径</b>：民间公历起卦的通行规则是公历数字直加 ——
 * 上卦 =（公历年 + 月 + 日 + 小时）÷ 8，下卦再加分钟，动爻同下卦之和 ÷ 6。</p>
 */
export function qiguaByTime(date: Date, calendar: QiguaCalendar = 'lunar'): QiguaResult {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hour = date.getHours()
  const minute = date.getMinutes()

  if (calendar === 'solar') {
    // 公历数字直加：年 + 月 + 日 + 小时（下卦与动爻再加分钟）
    const base = year + month + day + hour
    const upperNum = mod(base, 8)
    const lowerNum = mod(base + minute, 8)
    const movingPos = mod(base + minute, 6)
    const upper = BA_GUA_KEYS[upperNum - 1] ?? 'qian'
    const lower = BA_GUA_KEYS[lowerNum - 1] ?? 'kun'
    return {
      yaos: yaosOfGua(upper, lower, movingPos),
      upper,
      lower,
      movingPos,
      detail: [
        `公历 ${year} 年 ${month} 月 ${day} 日 ${hour} 时 ${minute} 分`,
        `上卦：${year} + ${month} + ${day} + ${hour} = ${base}，÷8 余 ${upperNum} → ${BA_GUA[upper].name}`,
        `下卦：再加分 ${minute} = ${base + minute}，÷8 余 ${lowerNum} → ${BA_GUA[lower].name}`,
        `动爻：${base + minute} ÷ 6 余 ${movingPos} → 第 ${movingPos} 爻动`,
      ],
    }
  }

  const lunar = solarToLunar({ year, month, day })
  if (!lunar) {
    throw new Error('超出农历历表范围，无法按农历起卦')
  }
  // 年支按农历年（正月初一分界），不用干支历的立春分界
  const yearZhi = ((lunar.year - 4) % 12 + 12) % 12 + 1
  const hourZhi = (Math.floor((hour + 1) / 2) % 12) + 1
  // 闰月按本月序数：闰二月作 2（传统取数不区分闰月）
  const lunarMonth = lunar.month
  const lunarDay = lunar.day

  const upperNum = mod(yearZhi + lunarMonth + lunarDay, 8)
  const lowerNum = mod(yearZhi + lunarMonth + lunarDay + hourZhi, 8)
  const movingPos = mod(yearZhi + lunarMonth + lunarDay + hourZhi, 6)
  const upper = BA_GUA_KEYS[upperNum - 1] ?? 'qian'
  const lower = BA_GUA_KEYS[lowerNum - 1] ?? 'kun'

  const leap = lunar.leap ? '闰' : ''
  const yearZhiText = ZHI_ORDER[(((lunar.year - 4) % 12) + 12) % 12] ?? ''
  const hourZhiText = ZHI_ORDER[hourZhi - 1] ?? ''
  return {
    yaos: yaosOfGua(upper, lower, movingPos),
    upper,
    lower,
    movingPos,
    detail: [
      `农历${leap}${lunarMonth}月${lunarDay}日 · 年支 ${yearZhiText}（${yearZhi}）· 时支 ${hourZhiText}（${hourZhi}）`,
      `上卦：${yearZhi} + ${lunarMonth} + ${lunarDay} = ${yearZhi + lunarMonth + lunarDay}，÷8 余 ${upperNum} → ${BA_GUA[upper].name}`,
      `下卦：再加时支 ${hourZhi} = ${yearZhi + lunarMonth + lunarDay + hourZhi}，÷8 余 ${lowerNum} → ${BA_GUA[lower].name}`,
      `动爻：${yearZhi + lunarMonth + lunarDay + hourZhi} ÷ 6 余 ${movingPos} → 第 ${movingPos} 爻动`,
    ],
  }
}

/**
 * 报数起卦：以时间起卦得本卦，报出的三数之和取动爻。
 *
 * @param sum 报出的数字之和
 */
export function qiguaByNumber(date: Date, sum: number, calendar: QiguaCalendar = 'lunar'): QiguaResult {
  const base = qiguaByTime(date, calendar)
  const movingPos = mod(sum, 6)
  const yaos = base.yaos.map((yao, index) => {
    if (index + 1 !== movingPos) {
      // 非动爻一律静：时间起卦算出的动爻在这一步被报数覆盖
      return yao === YAO.LAO_YANG ? YAO.SHAO_YANG : yao === YAO.LAO_YIN ? YAO.SHAO_YIN : yao
    }
    const yang = yao === YAO.LAO_YANG || yao === YAO.SHAO_YANG
    return yang ? YAO.LAO_YANG : YAO.LAO_YIN
  })
  return {
    yaos,
    upper: base.upper,
    lower: base.lower,
    movingPos,
    detail: [
      ...base.detail,
      `报数之和 ${sum} ÷ 6 余 ${movingPos} → 第 ${movingPos} 爻动（覆盖时间起卦的动爻），其余五爻为静`,
    ],
  }
}

/**
 * 每日一卦：以当天零点（子时）的干支取数起卦。
 *
 * <p><b>必须固定时刻与历法</b>：所有人在同一天看到的必须是同一个卦，
 * 否则「每日一卦」名不副实。所以这里不用「当前时间」，只用当天 00:00，
 * 历法固定农历 —— 与用户何时打开、在哪个时区打开都无关。</p>
 */
export function qiguaDaily(date: Date): QiguaResult {
  const fixed = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0)
  return qiguaByTime(fixed, 'lunar')
}
