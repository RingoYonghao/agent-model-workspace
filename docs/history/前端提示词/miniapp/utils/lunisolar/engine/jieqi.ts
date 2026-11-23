import type { Lunar } from 'lunar-typescript'
import type { JieQiItem, RenYuanSiLing } from '@/utils/lunisolar/types'

/**
 * 节气与人元司令。
 *
 * <p><b>节气</b>：直接取库的 {@code getJieQiTable()}，它精确到秒。注意表里同时有中文名与
 * 拼音别名（如「DA_XUE」与「大雪」），且含上一年的尾节气，因此需要过滤与排序。</p>
 *
 * <p><b>人元司令</b>：库不提供，本文件按《渊海子平》通行天数表自算
 * （寅月「戊 7、丙 7、甲 16」这一版）。不同流派有「5/9/16」等版本，
 * 因此：① 只在 UI 上作参考展示；② 结果随 {@code engineVersion} 存档，口径变化必须升版本。</p>
 */

/** 中文节气名（过滤掉拼音别名，如 DA_XUE / DONG_ZHI） */
function isChineseJieQi(name: string): boolean {
  return /^[\u4e00-\u9fa5]{2}$/.test(name)
}

/** 当年 24 节气（按交节时间升序） */
export function listJieQi(lunar: Lunar): JieQiItem[] {
  const table = lunar.getJieQiTable() as Record<string, { toYmdHms: () => string }>
  const items: JieQiItem[] = Object.keys(table)
    .filter(isChineseJieQi)
    .map((name) => ({ name, time: table[name].toYmdHms() }))
  // 按时间字符串排序（格式 yyyy-MM-dd HH:mm:ss，字典序即时间序）
  return items.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
}

/**
 * 人元司令天数表：月支 → [藏干, 当令天数]（本气在最后，天数合计 30）。
 *
 * <p>含义：交节后前 N 天由第一个藏干"用事"，接着第二个……最后归本气。
 * 这是判断月令旺衰的依据之一，但不参与四柱与十神计算。</p>
 */
const SI_LING_DAYS: Record<string, Array<{ gan: string; days: number }>> = {
  寅: [{ gan: '戊', days: 7 }, { gan: '丙', days: 7 }, { gan: '甲', days: 16 }],
  卯: [{ gan: '甲', days: 10 }, { gan: '乙', days: 20 }],
  辰: [{ gan: '乙', days: 9 }, { gan: '癸', days: 3 }, { gan: '戊', days: 18 }],
  巳: [{ gan: '戊', days: 5 }, { gan: '庚', days: 9 }, { gan: '丙', days: 16 }],
  午: [{ gan: '丙', days: 10 }, { gan: '己', days: 9 }, { gan: '丁', days: 11 }],
  未: [{ gan: '丁', days: 9 }, { gan: '乙', days: 3 }, { gan: '己', days: 18 }],
  申: [{ gan: '戊', days: 7 }, { gan: '壬', days: 7 }, { gan: '庚', days: 16 }],
  酉: [{ gan: '庚', days: 10 }, { gan: '辛', days: 20 }],
  戌: [{ gan: '辛', days: 9 }, { gan: '丁', days: 3 }, { gan: '戊', days: 18 }],
  亥: [{ gan: '戊', days: 7 }, { gan: '甲', days: 5 }, { gan: '壬', days: 18 }],
  子: [{ gan: '壬', days: 10 }, { gan: '癸', days: 20 }],
  丑: [{ gan: '癸', days: 9 }, { gan: '辛', days: 3 }, { gan: '己', days: 18 }]
}

/**
 * 人元司令：按「距上一节气已过天数」落在哪个藏干的区间。
 *
 * @param lunar 排盘用的农历对象（提供 getPrevJieQi 与当前时刻）
 * @param monthZhi 月柱地支
 * @returns 无法判定（缺表 / 缺节气）时返回 null，调用方跳过该行
 */
export function calcRenYuanSiLing(lunar: Lunar, monthZhi: string): RenYuanSiLing | null {
  const table = SI_LING_DAYS[monthZhi]
  if (!table) {
    return null
  }
  const prev = lunar.getPrevJieQi()
  if (!prev) {
    return null
  }
  const prevSolar = prev.getSolar()
  const prevDate = new Date(
    prevSolar.getYear(),
    prevSolar.getMonth() - 1,
    prevSolar.getDay(),
    prevSolar.getHour(),
    prevSolar.getMinute(),
    prevSolar.getSecond()
  )
  const now = new Date(
    lunar.getSolar().getYear(),
    lunar.getSolar().getMonth() - 1,
    lunar.getSolar().getDay(),
    lunar.getSolar().getHour(),
    lunar.getSolar().getMinute(),
    lunar.getSolar().getSecond()
  )
  const passedDays = Math.max(Math.floor((now.getTime() - prevDate.getTime()) / 86400000), 0)

  let accumulated = 0
  for (const item of table) {
    accumulated += item.days
    if (passedDays < accumulated) {
      return { gan: item.gan, days: item.days, passedDays }
    }
  }
  // 超出 30 天（理论上不会）：归最后一段的藏干
  const last = table[table.length - 1]
  return { gan: last.gan, days: last.days, passedDays }
}
