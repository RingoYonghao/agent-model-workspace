import { Solar, Lunar, EightChar } from 'lunar-typescript'
import { DEFAULT_SECT } from '@/utils/lunisolar/engine/version'
import { daysInMonth, eraTextOf, ganZhiIndex, hourOfZhi, PILLAR_MAX_YEAR, PILLAR_MIN_YEAR } from '@/utils/lunisolar/almanac'
import type { BaziChart, BaziDateInput, FourPillarsQuery, PaiPanProvider, Pillar, PillarMatch } from '@/utils/lunisolar/types'

/**
 * 排盘适配层 —— 目前包装 lunar-typescript（纯本地计算），未来接后端精确排盘时只改本文件。
 *
 * <p>选 lunar-typescript 的理由：农历 / 节气 / 八字排盘是天文级算法（月柱以节气精确时刻分界），
 * 自己维护农历数据表或近似节气日期必然出错；该库纯计算、无原生依赖、三端可用。
 * 上层只依赖本文件导出的 {@link baziCalendar}（{@link PaiPanProvider}），不直接 import 库 ——
 * 这是将来把排盘换成后端 API 的唯一改动点。</p>
 *
 * <p>已知简化：真太阳时换算（出生地 → 时差修正）暂未启用，出生地仅随命例记录。</p>
 */

const GAN = '甲乙丙丁戊己庚辛壬癸'
const ZHI = '子丑寅卯辰巳午未申酉戌亥'

/** 农历月名（lunar 库 getMonthInChinese 返回不带「月」字） */
function lunarMonthName(leap: boolean, monthCn: string): string {
  return (leap ? '闰' : '') + monthCn + '月'
}

function toPillar(text: string): Pillar {
  // EightChar 的柱是「干支」两字，如「己酉」
  const gan = text.charAt(0)
  const zhi = text.charAt(1)
  if (!GAN.includes(gan) || !ZHI.includes(zhi)) {
    throw new Error(`非法干支：${text}`)
  }
  return { gan, zhi }
}

function solarOf(input: BaziDateInput): Solar {
  if (input.solar) {
    const { year, month, day, hour, minute } = input.solar
    return Solar.fromYmdHms(year, month, day, hour, minute, 0)
  }
  if (input.lunar) {
    const { year, month, day, hour, minute, leap } = input.lunar
    // lunar 库约定：闰月传负数月份
    const lunar = leap ? Lunar.fromYmd(year, -month, day) : Lunar.fromYmd(year, month, day)
    const s = lunar.getSolar()
    return Solar.fromYmdHms(s.getYear(), s.getMonth(), s.getDay(), hour, minute, 0)
  }
  throw new Error('起盘日期为空')
}

const ZHI_SHI = ['子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时']

/** 本地排盘实现 */
const localProvider: PaiPanProvider = {
  paipan(input: BaziDateInput, options?: { sect?: number }): BaziChart {
    const solar = solarOf(input)
    const lunar = solar.getLunar()
    const ec: EightChar = lunar.getEightChar()
    // 晚子时口径必须显式设置：库默认值会随版本变化，且必须与 engine 的默认一致，
    // 否则 23 点后起盘会出现「档案 chart 与结果页盘面日柱不一致」
    ec.setSect(options?.sect ?? DEFAULT_SECT)

    const pillars = [ec.getYear(), ec.getMonth(), ec.getDay(), ec.getTime()].map(toPillar) as [
      Pillar,
      Pillar,
      Pillar,
      Pillar
    ]

    return {
      pillars,
      yearGanZhi: lunar.getYearInGanZhiExact(),
      animal: lunar.getYearShengXiao(),
      // 「一九六九年冬月廿四」（闰月带「闰」前缀）；不依赖 toString，口径自己掌握
      lunarText:
        `${lunar.getYearInChinese()}年` +
        lunarMonthName(lunar.getMonth() < 0, lunar.getMonthInChinese()) +
        lunar.getDayInChinese(),
      lunarYearText: `${lunar.getYearInGanZhi()}年`,
      // 时柱地支即出生时辰（23:00–00:59 子时……），不必再从小时推
      zhiShiText: (pillars[3].zhi ? ZHI_SHI[ZHI.indexOf(pillars[3].zhi)] : '') || '',
      solar: {
        year: solar.getYear(),
        month: solar.getMonth(),
        day: solar.getDay(),
        hour: solar.getHour(),
        minute: solar.getMinute()
      }
    }
  },

  /**
   * 四柱模式：按四柱反查历史上完全相同的日期（截图里的「为你查到下列日期」）。
   *
   * <p><b>为什么不能逐日扫全史</b>：公元 5–2100 有 76 万天，逐日排盘在小程序里要几秒以上。
   * 这里用两级剪枝把计算量压到千次量级：</p>
   * <ol>
   *   <li><b>年柱</b>定候选年：60 年一个循环，2100 年只剩约 35 个年份（立春前的 1 月属上一年，
   *       所以每个目标年份连带看相邻一年）；</li>
   *   <li><b>月柱</b>定候选月：节气月与公历月最多错开半个月，取相邻两个月即可覆盖边界。</li>
   * </ol>
   * <p>剩下的日柱/时柱在候选日上逐日校验，最后再用 eightChar 复核（含晚子时口径）——
   * 粗筛用的 {@code getXxxInGanZhiExact} 与 EightChar 在极少数边界日可能不一致，
   * 以复核结果为准。</p>
   *
   * <p><b>子时为什么要探两个时刻</b>：子时横跨两个日柱 —— 早子（00:00–00:59）属当日，
   * 晚子（23:00–23:59）在「23 点后算次日」口径下属次日。只探 0 点会漏掉「前一天 23 点出生」，
   * 只探 23 点又会漏掉「当日 0 点出生」。两个都探、各自按 sect 排盘，两种口径都不会漏；
   * 同一天两条的 key 带小时，不会互相覆盖。</p>
   */
  matchByPillars(
    query: FourPillarsQuery,
    limit: number,
    options?: { sect?: number }
  ): PillarMatch[] {
    const asked = [query.year, query.month, query.day, query.time]
    if (!asked.some(Boolean)) {
      return []
    }
    // 「甲丑」「子甲」这类组合在 60 甲子里不存在，排盘永远产生不了 → 直接空
    for (const pillar of asked) {
      if (pillar && ganZhiIndex(pillar.gan, pillar.zhi) < 0) {
        return []
      }
    }

    const sect = options?.sect ?? DEFAULT_SECT
    const hours = hoursToProbe(query.time?.zhi)
    const seen = new Set<string>()
    const out: PillarMatch[] = []
    // 年份 / 月份 / 日期一律降序遍历 —— 输出天然就是「近 → 远」，与截图列表顺序一致
    const years = candidateYears(query.year)
    const months = query.month ? monthsOfZhi(query.month.zhi) : [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]

    for (const candidate of years) {
      const y = candidate.year
      for (const m of months) {
        // 立春前才可能命中「上一年柱」的年份：3 月以后不必再算
        if (candidate.earlyOnly && m > 2) continue
        const days = daysInMonth(y, m)
        for (let d = days; d >= 1; d--) {
          for (const hour of hours) {
            // 23 点按哪种口径算日柱，取决于 sect；0 点（早子）不受影响
            const lateZi = hour === 23
            let lunar: Lunar
            try {
              lunar = Solar.fromYmdHms(y, m, d, hour, 0, 0).getLunar()
            } catch {
              // lunar 库对极早年份或非法日期可能抛错：跳过，不影响其它年份
              continue
            }
            /*
             * 日柱粗筛必须按口径选方法（lunar 的三个方法语义不同）：
             *   getDayInGanZhi()       = 自然日，23 点仍算当日
             *   getDayInGanZhiExact()  = 晚子时算次日（sect=1）
             *   getDayInGanZhiExact2() = 晚子时算当日（sect=2）
             * 非 23 点三者相同，用自然日口径即可。
             */
            if (query.day) {
              const dayText = lateZi
                ? sect === 1
                  ? lunar.getDayInGanZhiExact()
                  : lunar.getDayInGanZhiExact2()
                : lunar.getDayInGanZhi()
              if (dayText !== pillarText(query.day)) continue
            }
            /*
             * 年柱 / 月柱在 23 点可能跨立春、跨节气交节，粗筛口径不可靠 ——
             * 直接跳过（这类边界日极少，交给下面的 eightChar 复核）。
             */
            if (!lateZi) {
              const monthText = exactMonthGanZhi(lunar)
              if (query.month && monthText && monthText !== pillarText(query.month)) continue
              if (query.year && lunar.getYearInGanZhiExact() !== pillarText(query.year)) continue
            }

            let chart: BaziChart
            try {
              chart = localProvider.paipan({ solar: { year: y, month: m, day: d, hour, minute: 0 } }, { sect })
            } catch {
              continue
            }
            if (!matchesFourPillars(chart, query)) continue

            const key = `${y}-${m}-${d}-${hour}`
            if (seen.has(key)) continue
            seen.add(key)
            out.push({
              solar: { year: y, month: m, day: d, hour },
              chart,
              eraText: eraTextOf(y)
            })
            if (out.length >= limit) {
              return out.sort(compareSolarDesc)
            }
          }
        }
      }
    }
    return out.sort(compareSolarDesc)
  }
}

/**
 * 需要探的「代表小时」。
 *
 * <p>子时返回 0 点与 23 点两个：这是同一个时辰的两个日柱归属，
 * 少探一个就会漏掉「23 点/0 点出生」中的一半（见 {@code matchByPillars} 注释）。</p>
 */
function hoursToProbe(timeZhi?: string): number[] {
  if (!timeZhi) {
    return [12]
  }
  if (timeZhi === '子') {
    return [0, 23]
  }
  return [hourOfZhi(timeZhi)]
}

/** 月支 → 可能落到的公历月份（节气月跨公历月，取相邻两个覆盖边界） */
const ZHI_MONTHS: Record<string, number[]> = {
  寅: [2, 3],
  卯: [3, 4],
  辰: [4, 5],
  巳: [5, 6],
  午: [6, 7],
  未: [7, 8],
  申: [8, 9],
  酉: [9, 10],
  戌: [10, 11],
  亥: [11, 12],
  子: [12, 1],
  丑: [1, 2]
}

function monthsOfZhi(zhi: string): number[] {
  const list = ZHI_MONTHS[zhi] || []
  // 去重 + 降序：与「近 → 远」的输出顺序一致
  return Array.from(new Set(list)).sort((a, b) => b - a)
}

/** 候选年：{@code earlyOnly} 表示只有立春前（1–2 月）才可能命中目标年柱 */
interface CandidateYear {
  year: number
  earlyOnly: boolean
}

/**
 * 年柱 → 候选公历年（降序）。
 *
 * <p>{@code (y - 4) % 60} 只是「立春后」的年柱；1 月 1 日至立春前仍属上一柱，
 * 所以目标年柱也可能出现在「年柱序号 = target + 1」的年份的年初 ——
 * 这类年份标成 {@code earlyOnly}，后面只看 1–2 月，省掉一半无用的逐日扫描。</p>
 */
function candidateYears(yearPillar?: Pillar): CandidateYear[] {
  const years: CandidateYear[] = []
  if (yearPillar) {
    const target = ganZhiIndex(yearPillar.gan, yearPillar.zhi)
    const prev = (target + 1) % 60
    for (let y = PILLAR_MAX_YEAR; y >= PILLAR_MIN_YEAR; y--) {
      const idx = (((y - 4) % 60) + 60) % 60
      if (idx === target) {
        years.push({ year: y, earlyOnly: false })
      } else if (idx === prev) {
        years.push({ year: y, earlyOnly: true })
      }
    }
    return years
  }
  // 没有年柱：按「近 160 年」往回扫，避免 76 万天的全史遍历
  const now = new Date().getFullYear()
  const top = Math.min(now, PILLAR_MAX_YEAR)
  const bottom = Math.max(PILLAR_MIN_YEAR, top - 160)
  for (let y = top; y >= bottom; y--) {
    years.push({ year: y, earlyOnly: false })
  }
  return years
}

/** 一柱 → 干支两字（lunar 库的对比口径都是字符串，Pillar 只有 gan/zhi 两字段） */
function pillarText(pillar: Pillar): string {
  return pillar.gan + pillar.zhi
}

/**
 * 取精确月柱（节气时刻口径）。
 *
 * <p>用类型断言而不是直接调：{@code getMonthInGanZhiExact} 属于 lunar 库的较新 API，
 * 不同小版本可能缺失。缺失时返回空串 → 只放弃这一层剪枝，后面的 eightChar 复核仍会给出正确答案
 * （代价是多重算几次排盘，不影响结果）。</p>
 */
function exactMonthGanZhi(lunar: Lunar): string {
  const api = lunar as unknown as { getMonthInGanZhiExact?: () => string }
  return typeof api.getMonthInGanZhiExact === 'function' ? api.getMonthInGanZhiExact() : ''
}

/** 四柱全等校验（以 eightChar 结果为准） */
function matchesFourPillars(chart: BaziChart, query: FourPillarsQuery): boolean {
  const pillars = chart.pillars
  const same = (index: number, target?: Pillar): boolean =>
    !target || (pillars[index].gan === target.gan && pillars[index].zhi === target.zhi)
  return same(0, query.year) && same(1, query.month) && same(2, query.day) && same(3, query.time)
}

/** 公历时间降序（同一天 23:00 排在 00:00 前） */
function compareSolarDesc(a: PillarMatch, b: PillarMatch): number {
  const key = (s: PillarMatch['solar']): number => ((s.year * 100 + s.month) * 100 + s.day) * 100 + s.hour
  return key(b.solar) - key(a.solar)
}

export const baziCalendar: PaiPanProvider = localProvider

/** 天干 → 五行 */
export function ganWuxing(gan: string): string {
  const map = '木木火火土土金金水水'
  const i = GAN.indexOf(gan)
  return i >= 0 ? map.charAt(i) : ''
}

/** 地支 → 五行（含藏干主气口径） */
export function zhiWuxing(zhi: string): string {
  const map = '水土木木土火火土金金土水'
  const i = ZHI.indexOf(zhi)
  return i >= 0 ? map.charAt(i) : ''
}

/**
 * 五行 → 展示色。
 *
 * <p><b>为什么返回 CSS 变量而不是色值</b>：五行色属于「业务固定语义」（木绿/火红/土黄/金灰/水黑），
 * 但深色皮肤下需要提亮版本，否则深底上看不清。具体色值定义在 theme/tokens.ts 的
 * SemanticTokens（按深浅两套），这里只负责「五行 → 变量名」的映射 —— 排盘、命盘结果页
 * 都通过它取色，切主题时自动跟随。</p>
 */
export const WUXING_COLOR: Record<string, string> = {
  木: 'var(--wx-mu)',
  火: 'var(--wx-huo)',
  土: 'var(--wx-tu)',
  金: 'var(--wx-jin)',
  水: 'var(--wx-shui)'
}

/**
 * 解析语音格式文本为表单数据（供 VoiceDialog 复用；ASR 未接入时也可用于手动粘贴解析）。
 * 格式：姓名: xxx / 性别: 男|女 / 生日: 阴历或阳历xxxx年x月xx日xx点xx分
 */
export function parseVoiceText(text: string): {
  name?: string
  gender?: 'male' | 'female'
  date?: { lunar: boolean; year: number; month: number; day: number; hour?: number; minute?: number }
} {
  const out: ReturnType<typeof parseVoiceText> = {}
  const name = text.match(/姓\s*名[:：]?\s*([^\s，,。]+)/)
  if (name) out.name = name[1]
  const gender = text.match(/性\s*别[:：]?\s*(男|女)/)
  if (gender) out.gender = gender[1] === '男' ? 'male' : 'female'
  const date = text.match(/(阴历|阳历|农历|公历)?\s*(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})?\s*[点时]?\s*(\d{1,2})?\s*分?/)
  if (date) {
    const kind = date[1]
    out.date = {
      lunar: !kind || kind.includes('阴') || kind.includes('农'),
      year: Number(date[2]),
      month: Number(date[3]),
      day: Number(date[4]),
      hour: date[5] ? Number(date[5]) : undefined,
      minute: date[6] ? Number(date[6]) : undefined
    }
  }
  return out
}
