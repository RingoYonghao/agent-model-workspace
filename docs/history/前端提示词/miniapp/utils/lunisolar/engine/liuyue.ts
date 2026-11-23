import { Solar } from 'lunar-typescript'
import type { LiuYueItem } from '@/utils/lunisolar/types'
import { GAN, ZHI } from '@/utils/lunisolar/engine/constants'
import { shiShen } from '@/utils/lunisolar/engine/ganzhi'
import { listJieQi } from '@/utils/lunisolar/engine/jieqi'

/**
 * 流月。
 *
 * <p><b>为什么必须按「节」分月，而不是农历月或公历月</b>：八字的月柱以<b>节</b>为界
 * （立春、惊蛰、清明…），不是农历初一。实测同一命主 2026 年：2/3 月柱为己丑、
 * 2/5（立春后）变庚寅；3/5 仍庚寅、3/7（惊蛰后）变辛卯 —— 用农历月推会错半个月。</p>
 *
 * <p><b>月干由「五虎遁」定</b>：甲己之年丙作首、乙庚之岁戊为头、丙辛必定寻庚起、
 * 丁壬壬位顺行流、戊癸何方发甲寅之上好追求。定了正月的天干，后续顺推即可。</p>
 *
 * <p>体积：12 条/年，是唯一"可以预生成但仍不建议随快照存"的粒度（见 types 里注释）。</p>
 */

/** 五虎遁：年干 → 正月（寅月）天干索引 */
const FIVE_TIGER: Record<string, number> = {
  甲: 2, 己: 2, // 丙寅
  乙: 4, 庚: 4, // 戊寅
  丙: 6, 辛: 6, // 庚寅
  丁: 8, 壬: 8, // 壬寅
  戊: 0, 癸: 0 // 甲寅
}

/** 12 个月名（正月=寅月） */
const MONTH_LABELS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月']

/** 12 个「节」（不含中气）：正月从立春起，腊月到次年立春止 */
const JIE_NAMES = ['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒']

/** 取某年节气表：key = `年|节气名` */
function jieQiIndex(year: number): Record<string, string> {
  const map: Record<string, string> = {}
  for (const y of [year - 1, year, year + 1]) {
    for (const item of listJieQi(Solar.fromYmd(y, 6, 15).getLunar())) {
      const key = `${item.time.slice(0, 4)}|${item.name}`
      if (!map[key]) {
        map[key] = item.time
      }
    }
  }
  return map
}

/**
 * 生成某流年的 12 个流月。
 *
 * @param yearGanZhi 流年干支（如「丙午」）
 * @param year 流年对应的公历年（立春所在年）
 * @param dayGan 日主天干（用于计算月干十神）
 */
export function buildLiuYue(yearGanZhi: string, year: number, dayGan: string): LiuYueItem[] {
  const startGanIdx = FIVE_TIGER[yearGanZhi.charAt(0)]
  if (startGanIdx === undefined) {
    return []
  }

  const jieQi = jieQiIndex(year)
  // 12 个节的时刻；腊月的起点（小寒）落在次年
  const bounds = JIE_NAMES.map((name, i) => {
    const y = i === 11 ? year + 1 : year
    return jieQi[`${y}|${name}`] ?? ''
  })
  bounds.push(jieQi[`${year + 1}|立春`] ?? '')

  return MONTH_LABELS.map((label, i) => {
    const gan = GAN[(startGanIdx + i) % 10]
    const zhi = ZHI[(2 + i) % 12]
    return {
      index: i,
      label,
      ganZhi: `${gan}${zhi}`,
      shiShenGan: shiShen(dayGan, gan),
      startTime: bounds[i],
      endTime: bounds[i + 1] ?? ''
    }
  })
}


