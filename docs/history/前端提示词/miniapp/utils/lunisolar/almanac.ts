/**
 * 万年历 / 四柱共用的历法小工具。
 *
 * <p><b>为什么单独一层</b>：干支换算、时辰映射、历史年号都是「纯查表/取模」的确定性计算，
 * 与排盘（{@code calendar.ts}）不是一类东西 —— 混在一起会让排盘适配层越来越难替换成后端实现。
 * 这里不依赖 lunar 库，任何年份都能算，只在需要农历/八字时才调库。</p>
 */

export const GAN = '甲乙丙丁戊己庚辛壬癸'
export const ZHI = '子丑寅卯辰巳午未申酉戌亥'

/**
 * 万年历网格的年份范围。
 *
 * <p>与既有滚轮弹层的 1901–2100 保持一致：这一段是 lunar 库农历数据最稳的区间，
 * 再放宽会让「农历回显」在个别年份出现偏差。</p>
 */
export const ALMANAC_MIN_YEAR = 1901
export const ALMANAC_MAX_YEAR = 2100

/**
 * 四柱反查的年份范围。
 *
 * <p><b>下限取公元 1 年</b>：干支纪年可无限外推，lunar 库实测公元 1 年也能正常排盘
 * （闰月、节气都有），所以这里不需要留余量。更低（公元前）不予支持 ——
 * 纪年方式不同，界面上也没有对应的展示。</p>
 *
 * <p><b>下限放宽的代价由「输入时间」面板兜住</b>：原生 date picker 只到 1901 年，
 * 反查到更早的日期时该面板改用三段选择器，否则会出现「查得到、改不了」的死角。</p>
 *
 * <p><b>上限 2100</b>：与万年历网格 {@link ALMANAC_MIN_YEAR}–{@link ALMANAC_MAX_YEAR} 对齐。
 * 库其实能算到 2200 年以远，但四柱能反查到、其它面板却打不开的年份没有意义。</p>
 */
export const PILLAR_MIN_YEAR = 1
export const PILLAR_MAX_YEAR = 2100

/** 一柱干支 */
export interface GanZhi {
  gan: string
  zhi: string
  /** 干支两字，如「己酉」 */
  text: string
}

/** 由干、支求 60 甲子序号；组合不合法（如「甲丑」）返回 -1 */
export function ganZhiIndex(gan: string, zhi: string): number {
  const g = GAN.indexOf(gan)
  const z = ZHI.indexOf(zhi)
  if (g < 0 || z < 0) {
    return -1
  }
  // 60 甲子中，序号同时满足 i%10==g 与 i%12==z；两条件在 60 内最多一个解
  for (let i = 0; i < 60; i++) {
    if (i % 10 === g && i % 12 === z) {
      return i
    }
  }
  return -1
}

/** 序号（0=甲子）→ 干支 */
export function ganZhiOf(index: number): GanZhi {
  const i = ((index % 60) + 60) % 60
  const gan = GAN.charAt(i % 10)
  const zhi = ZHI.charAt(i % 12)
  return { gan, zhi, text: gan + zhi }
}

/**
 * 某公历年「立春之后」的年柱。
 *
 * <p>按 60 甲子循环粗算：公元 4 年为甲子年，故 {@code (year - 4) % 60}。
 * 1 月 1 日至立春前仍属上一柱 —— 这个偏差由调用方「逐日校验年柱」兜住，
 * 这里只负责给出候选年份，不做边界判断（立春时刻每年不同，取整年近似反而更容易错）。</p>
 */
export function yearGanZhi(year: number): GanZhi {
  return ganZhiOf(year - 4)
}

/**
 * 某年某月的天数（1 起）。
 *
 * <p><b>为什么不用 {@code new Date(y, m, 0)}</b>：
 * 它把 0–99 的年份映射到 1900+（公元 5 年会被当成 1905 年），
 * 而且对 1582 年改历前的年份一律套用格列高利规则。</p>
 *
 * <p><b>历法口径必须和 lunar 库一致</b>：库对 1582-10 之前的日期用儒略历
 * （实测 1500-02-29 合法），之后才是格列高利历。界面若按格列高利算 1500 年 2 月只有 28 天，
 * 用户就永远选不到库里真实存在的 29 日。</p>
 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const julian = year < 1582
    const leap = julian ? year % 4 === 0 : (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

/**
 * 某年某月「真实存在」的公历日列表。
 *
 * <p>格里高利改历：1582-10-04 的次日是 10-15，中间的 5–14 日在历法上不存在。
 * lunar 库对这几天直接抛错，列表里必须剔除，否则用户选中后起盘会失败。</p>
 */
export function solarDays(year: number, month: number): number[] {
  const max = daysInMonth(year, month)
  const days: number[] = []
  for (let day = 1; day <= max; day++) {
    if (year === 1582 && month === 10 && day >= 5 && day <= 14) {
      continue
    }
    days.push(day)
  }
  return days
}

/** 小时 → 时辰地支（23 点与 0 点都算子时） */
export function zhiOfHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  // 23:00–00:59 子时；其后每两小时一个地支
  const index = Math.floor(((h + 1) % 24) / 2)
  return ZHI.charAt(index)
}

/**
 * 时辰地支 → 反查时使用的代表小时。
 *
 * <p><b>子时取 0 点而不是 23 点</b>：23 点属于「晚子时」，按默认口径日柱会算到次日，
 * 反查出的日期就会整体错一天。取 0 点（早子时）保证日柱与列表展示的日期一致。</p>
 */
export function hourOfZhi(zhi: string): number {
  const table: Record<string, number> = {
    子: 0,
    丑: 1,
    寅: 3,
    卯: 5,
    辰: 7,
    巳: 9,
    午: 11,
    未: 13,
    申: 15,
    酉: 17,
    戌: 19,
    亥: 21
  }
  return table[zhi] ?? 0
}

/** 地支 → 「戌时」 */
export function zhiShiName(zhi: string): string {
  return ZHI.includes(zhi) ? `${zhi}时` : ''
}

const CN_DIGITS = '〇一二三四五六七八九'

/**
 * 阿拉伯数字 → 中文数字（1–99）。
 *
 * <p>只覆盖年号年数需要的范围（最长康熙六十一年）。刻意不做到「万」级：
 * 那需要处理零的读法（一千零五），而年号年数永远用不到。</p>
 */
export function cnNumber(n: number): string {
  if (n <= 0) {
    return ''
  }
  if (n < 10) {
    return CN_DIGITS.charAt(n)
  }
  if (n < 20) {
    const ones = n % 10
    return `十${ones ? CN_DIGITS.charAt(ones) : ''}`
  }
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return `${CN_DIGITS.charAt(tens)}十${ones ? CN_DIGITS.charAt(ones) : ''}`
}

/** 历史年号一行 */
interface EraRow {
  /** 起始公历年（含） */
  from: number
  /** 结束公历年（含） */
  to: number
  /** 朝代简称：明 / 清 */
  dynasty: string
  /** 帝王庙号 */
  emperor: string
  /** 年号 */
  era: string
}

/**
 * 年号表（明 1368–1644、清 1644–1911）。
 *
 * <p><b>为什么只做明清</b>：截图里出现的 1549（明嘉靖）、1729（清雍正）、1789（清乾隆）
 * 都落在这两朝；更早的朝代年号表体量大、且「同一年多个政权并存」（南北朝、五代十国）
 * 不存在唯一答案，硬做反而会给出误导性文字。表里没有的年份不显示年号，
 * 只显示公历年 + 农历，语义上仍然完整。</p>
 */
const ERAS: EraRow[] = [
  { from: 1368, to: 1398, dynasty: '明', emperor: '太祖', era: '洪武' },
  { from: 1399, to: 1402, dynasty: '明', emperor: '惠帝', era: '建文' },
  { from: 1403, to: 1424, dynasty: '明', emperor: '成祖', era: '永乐' },
  { from: 1425, to: 1425, dynasty: '明', emperor: '仁宗', era: '洪熙' },
  { from: 1426, to: 1435, dynasty: '明', emperor: '宣宗', era: '宣德' },
  { from: 1436, to: 1449, dynasty: '明', emperor: '英宗', era: '正统' },
  { from: 1450, to: 1457, dynasty: '明', emperor: '代宗', era: '景泰' },
  { from: 1457, to: 1464, dynasty: '明', emperor: '英宗', era: '天顺' },
  { from: 1465, to: 1487, dynasty: '明', emperor: '宪宗', era: '成化' },
  { from: 1488, to: 1505, dynasty: '明', emperor: '孝宗', era: '弘治' },
  { from: 1506, to: 1521, dynasty: '明', emperor: '武宗', era: '正德' },
  { from: 1522, to: 1566, dynasty: '明', emperor: '世宗', era: '嘉靖' },
  { from: 1567, to: 1572, dynasty: '明', emperor: '穆宗', era: '隆庆' },
  { from: 1573, to: 1620, dynasty: '明', emperor: '神宗', era: '万历' },
  { from: 1620, to: 1620, dynasty: '明', emperor: '光宗', era: '泰昌' },
  { from: 1621, to: 1627, dynasty: '明', emperor: '熹宗', era: '天启' },
  { from: 1628, to: 1644, dynasty: '明', emperor: '思宗', era: '崇祯' },
  { from: 1644, to: 1661, dynasty: '清', emperor: '世祖', era: '顺治' },
  { from: 1662, to: 1722, dynasty: '清', emperor: '圣祖', era: '康熙' },
  { from: 1723, to: 1735, dynasty: '清', emperor: '世宗', era: '雍正' },
  { from: 1736, to: 1795, dynasty: '清', emperor: '高宗', era: '乾隆' },
  { from: 1796, to: 1820, dynasty: '清', emperor: '仁宗', era: '嘉庆' },
  { from: 1821, to: 1850, dynasty: '清', emperor: '宣宗', era: '道光' },
  { from: 1851, to: 1861, dynasty: '清', emperor: '文宗', era: '咸丰' },
  { from: 1862, to: 1874, dynasty: '清', emperor: '穆宗', era: '同治' },
  { from: 1875, to: 1908, dynasty: '清', emperor: '德宗', era: '光绪' },
  { from: 1909, to: 1911, dynasty: '清', emperor: '逊帝', era: '宣统' }
]

/**
 * 公历年 → 历史年号描述，如「[清] 高宗 乾隆五十四年」；不在表内返回空串。
 *
 * <p>格式刻意与截图一致（朝代用方括号包住），调用方直接拼在公历年后面即可。</p>
 */
export function eraTextOf(year: number): string {
  const row = ERAS.find((item) => year >= item.from && year <= item.to)
  if (!row) {
    return ''
  }
  return `[${row.dynasty}] ${row.emperor} ${row.era}${cnNumber(year - row.from + 1)}年`
}
