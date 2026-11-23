import { DEFAULT_TZ_ID, findTz, isIntlTimezoneUsable, TZ_OPTIONS, tzOffsetAt } from '@/utils/lunisolar/timezone'
import { DEFAULT_UTC_OFFSET_MIN } from '@/utils/lunisolar/solarTime'
import { lookupSubdivision, SUBDIVISION_TZ, tzCenterLng, type SubdivisionTzRule } from '@/utils/lunisolar/subdivisionTz'

/**
 * 出生地 → 时区推断。
 *
 * <p><b>为什么需要它</b>：出生地选择器走的是后端全球地区树（国家 / 州 / 经纬度），
 * 用户能选到「德国 萨克森」；而夏令时判定原先在出生地模式下<b>硬编码东八区</b>
 * （理由是「城市表只覆盖中国 / 港澳台」），结果界面上出现
 * 「德国 萨克森 · 自动判断（按北京时间）」这种自相矛盾的提示，
 * 且算出的 event_time 会整体差 7 小时。</p>
 *
 * <h3>四层回退（任一缺失都继续往下，不报错）</h3>
 * <ol>
 *   <li><b>行政区表</b>（{@link lookupSubdivision}）：时区边界沿行政边界的国家
 *       （美 / 加 / 澳）。单时区州直接定案；跨时区州给候选集，再用经度细选；</li>
 *   <li><b>国家表</b>：单时区国家直接给时区；多时区但按经线划界的国家
 *       （俄 / 巴西 / 印尼 / 哈萨克）按经度在候选里选；</li>
 *   <li><b>经度</b>：每 15° 取整，匹配时区表里偏移最接近的一项；
 *       东经 73–136 一律按中国（新疆 87°E 若按 15° 会被推成 UTC+6）；</li>
 *   <li><b>东八区</b>：什么线索都没有时（与改动前行为一致，不会更差）。</li>
 * </ol>
 *
 * <p><b>为什么行政区优先于经度</b>：美国密歇根州横跨 -90° 附近却整州使用东部时区，
 * 印第安纳州同理 —— 纯经度算法必然判成中部，误差整 1 小时。实测 7 个美国城市里
 * 有 3 个会被纯经度判错。</p>
 *
 * <p><b>为什么经度仍不可少</b>：德克萨斯州跨中部 / 山地两个时区，
 * 「德州 → 中部」这一条会让 El Paso 错 1 小时，而经度（-106.5）能选对。</p>
 */

/** 推断依据，用于界面标注可信度 */
export type PlaceTzLevel =
  /** 命中行政区表（最准） */
  | 'subdivision'
  /** 命中国家表 */
  | 'country'
  /** 判定为中国（省名或东八区经度带） */
  | 'china'
  /** 仅按经度估（精度最低） */
  | 'longitude'

/** 推断结果 */
export interface PlaceTz {
  /** IANA 时区 ID */
  tzId: string
  /** 标准偏移（分钟，不含夏令时） */
  stdOffsetMin: number
  level: PlaceTzLevel
  /** 命中的行政区名（仅 level = subdivision 时给出，供界面展示核对） */
  subdivision?: string
}

/*
 * 国家 → 时区<b>不再有内置副本</b>，由远端表 miniapp_country_tz 下发，两个入口：
 *   ① /system/area/tree 的国家层节点带 tzIds —— 选出生地时随树一次拿全；
 *   ② /miniapp/country-tz/get 给全量 —— 用于预热、storage 缓存与排错。
 * 取不到就退回经度推断（与「时区表未覆盖该国」同一降级路径）。
 *
 * 数组首位即主时区：长度为 1 直接采用，多项时用经度在候选里选最近的一个
 * （俄 / 巴西 / 印尼这类按经线划界的国家）。
 */

/** 中国省 / 直辖市简称，用于「文本首词不是国家」时判定为中国 */
const CHINA_REGION_HINTS = [
  '北京', '天津', '上海', '重庆', '河北', '山西', '辽宁', '吉林', '黑龙江',
  '江苏', '浙江', '安徽', '福建', '江西', '山东', '河南', '湖北', '湖南',
  '广东', '海南', '四川', '贵州', '云南', '陕西', '甘肃', '青海', '台湾',
  '内蒙古', '广西', '西藏', '宁夏', '新疆', '香港', '澳门'
]

/** 中国本土经度带（含港澳台） */
const CHINA_LNG_MIN = 73
const CHINA_LNG_MAX = 136

/* 「国家中文名 ↔ 编码」的映射已随文本识别一起移除：
 * 选择器直接给 countryCode，档案回显走 /system/area/get 的 parentCodes，
 * 没有任何路径需要再从中文名猜国家。 */

/**
 * 标准偏移（不含夏令时）。
 *
 * <p><b>必须按出生年份取</b>：标准偏移本身会变 —— 哈萨克斯坦 2024 年起全国统一
 * UTC+5，但 2000 年是 +6。固定取某一年（旧实现固定 2000、TZ_OPTIONS 存的是当前值）
 * 都会让「另一年份出生的人」的子午线和 event_time 差 1 小时。</p>
 *
 * <p><b>已知局限</b>：取「该年 1 月与 7 月较小者」隐含假设「一年内标准偏移恒定」。
 * 哈萨克斯坦 2024-03、新西伯利亚 2016-07、土耳其 2016 都在年内中途改过标准偏移，
 * 对这些「变更年 + 变更前月份」出生的人，本函数会偏 1 小时 —— 影响窗口极小
 * （仅变更当年、变更月之前），且 DST 判定已通过推迟声明起始年绕开，标准偏移本身的
 * 误差暂不处理。</p>
 *
 * <p>优先级：Intl 按出生年取 → 时区表（Intl 不可用时的兜底，注意它存的是当前值）
 * → 时区中心经度估算 → 东八区。</p>
 */
export function stdOffsetForYear(tzId: string, year: number | null, longitude: number | null): number {
  if (isIntlTimezoneUsable()) {
    const y = year != null && year > 1901 ? year : new Date().getFullYear()
    const jan = tzOffsetAt(tzId, Date.UTC(y, 0, 15, 12))
    const jul = tzOffsetAt(tzId, Date.UTC(y, 6, 15, 12))
    if (jan != null && jul != null) {
      return Math.min(jan, jul)
    }
  }
  const known = findTz(tzId)
  if (known) {
    return known.offsetMin
  }
  const center = tzCenterLng(tzId)
  const lng = center ?? longitude
  return lng != null ? Math.round(lng / 15) * 60 : DEFAULT_UTC_OFFSET_MIN
}

/** 兼容旧调用的内部包装 */
function stdOffsetOf(tzId: string, longitude: number | null, year: number | null): number {
  return stdOffsetForYear(tzId, year, longitude)
}

/**
 * 在候选时区里按经度选最近的一个。
 *
 * <p>用<b>时区中心经度</b>而不是代表城市：美国中部时区中心在 -92，
 * 拿芝加哥（-87.6）会让奥斯汀（-97.7）被判成山地。</p>
 */
function nearestByLongitude(candidates: string[], longitude: number | null): string {
  if (longitude == null || candidates.length === 1) {
    return candidates[0]
  }
  let best = candidates[0]
  let bestDiff = Number.POSITIVE_INFINITY
  for (const tzId of candidates) {
    const center = tzCenterLng(tzId)
    if (center == null) {
      continue
    }
    // 经度环绕：关岛（144.8°E）与檀香山（-157.8°）实际只差约 57°，
    // 直接相减得 302°，会把太平洋岛屿判到大西洋一侧的时区（实测错 14 小时）。
    let diff = Math.abs(center - longitude)
    if (diff > 180) {
      diff = 360 - diff
    }
    if (diff < bestDiff) {
      best = tzId
      bestDiff = diff
    }
  }
  return best
}

/** 按经度每 15° 取整，在现有时区表里找偏移最接近的一项 */
function tzByLongitudeBand(longitude: number): string {
  const target = Math.round(longitude / 15) * 60
  let best = TZ_OPTIONS[0]
  let bestDiff = Math.abs(best.offsetMin - target)
  for (const item of TZ_OPTIONS) {
    const diff = Math.abs(item.offsetMin - target)
    if (diff < bestDiff) {
      best = item
      bestDiff = diff
    }
  }
  return best.id
}

/*
 * 文本识别国家（matchCountry / resolveCountry / 国家别名表）已移除。
 *
 * 依据：出生地弹层没有自由文本输入（只有树内搜索），选择器总会给出 countryCode；
 * 档案回显改为从 GET /system/area/get 的 parentCodes[0] 取国家编码。
 * 保留一个「按中文名猜国家」的分支，等于把译名漂移的风险留在唯一一条冷路径上
 * —— 它出错的后果是静默差 1 小时，且没人会在测试里覆盖到。
 */

/** {@link resolvePlaceTimeZone} 的辅助参数 */
export interface PlaceTzOptions {
  /** 地区树给出的经度（可能来自祖级节点，可为 null） */
  longitude?: number | null
  /** 行政区映射表：默认用内置常量，远端表到达后传远端那份 */
  table?: Record<string, SubdivisionTzRule>
  /**
   * 一级行政区编码（system_region 一级节点的 code，如 US-MI / CA-BC / AU-NSW）。
   *
   * <p>由地区选择器直接给出（第 2 列的 code），不依赖文本解析，也不受译名影响。
   * 注意不要传区县等更深层级的 code —— 时区表只到一级行政区。</p>
   */
  regionCode?: string | null
  /**
   * 国家编码（system_region 国家层 code，如 CN / US / JP）。
   *
   * <p>由地区选择器第 1 列的 code 给出。有了它，非美/加/澳国家不必再从
   * 「出生地文本首词」猜国家名（译名差异会导致猜错并落到经度推断）。</p>
   */
  countryCode?: string | null
  /**
   * 该国家的时区候选数组（来自地区树 {@code tzIds}，或国家时区接口的缓存）。
   *
   * <p>由调用方直接传入选中节点上的值 —— 比 countryCode 更直接，省掉一次按编码查表；
   * 与 {@link #countryTz} 同时给时以本字段优先。</p>
   */
  countryTzIds?: string[] | null
  /**
   * 全量「国家编码 → 时区数组」表（远端下发）。
   *
   * <p>没有内置副本：拿不到就退回经度推断。字段名与 {@code miniapp_country_tz}
   * 的下发结构一致，中间不做转换。</p>
   */
  countryTz?: Record<string, string[]> | null
  /**
   * 出生年份：标准偏移按它取（标准偏移本身会变，如哈萨克斯坦 2024 年 +6→+5）。
   * 不传时用当前年。
   */
  year?: number | null
}

/**
 * 解析出生地对应的时区。
 *
 * @param place   出生地文本，如「德国 萨克森」「美国 加利福尼亚州」「浙江 杭州 西湖区」
 * @param options 经度 / 映射表 / 地区编码
 */
export function resolvePlaceTimeZone(place: string, options: PlaceTzOptions = {}): PlaceTz {
  const longitude = options.longitude ?? null
  const table = options.table ?? SUBDIVISION_TZ
  const regionCode = options.regionCode ?? null
  const countryCode = options.countryCode ?? null
  const countryTzIds = options.countryTzIds ?? null
  const countryTz = options.countryTz ?? null
  const year = options.year ?? null
  const parts = (place || '').trim().split(/\s+/).filter(Boolean)
  const head = parts[0] || ''
  const rest = parts.slice(1).join(' ')

  /*
   * ⓪ 地区编码优先，且不依赖文本能否解析。
   *
   * 这条放在最前面是有意的：地区树改译名时，文本可能已经对不上任何国家名
   * （matchCountry 返回 null），此时只有编码能救。若放进 "if (country)" 里，
   * 恰恰在最需要它的场景下用不上。
   */
  if (regionCode != null) {
    const byCode = lookupSubdivision('', '', table, regionCode)
    if (byCode) {
      const tzId = typeof byCode.tz === 'string' ? byCode.tz : nearestByLongitude(byCode.tz, longitude)
      return {
        tzId,
        stdOffsetMin: stdOffsetOf(tzId, longitude, year),
        level: 'subdivision',
        // 展示用地区树当前的叫法（新译名），而不是表里存的老名字
        subdivision: rest.split(/\s+/)[0]
      }
    }
  }

  // ① 国家：只认选择器给出的编码（不再从文本首词识别 —— 译名会漂移）
  if (countryCode) {
    // 行政区名：界面上用来核对「这个时区是不是我所在的地方」
    const subdivision = rest.split(/\s+/)[0]
    // 节点自带的值优先，其次查全量表；两者都没有说明该国家未收录 → 落到经度推断
    const candidates = countryTzIds ?? countryTz?.[countryCode] ?? []
    if (candidates.length === 1) {
      return {
        tzId: candidates[0],
        stdOffsetMin: stdOffsetOf(candidates[0], longitude, year),
        level: 'country',
        subdivision
      }
    }
    if (candidates.length > 1) {
      // 多时区国家（按经线划界）→ 用经度在候选里选；无经度时取首位（主时区）
      const tzId = nearestByLongitude(candidates, longitude)
      return { tzId, stdOffsetMin: stdOffsetOf(tzId, longitude, year), level: 'country', subdivision }
    }
  }

  // ② 中国：首词是省 / 直辖市简称（中国文本按惯例不带「中国」前缀）
  if (CHINA_REGION_HINTS.some((name) => head.startsWith(name))) {
    return { tzId: DEFAULT_TZ_ID, stdOffsetMin: DEFAULT_UTC_OFFSET_MIN, level: 'china' }
  }

  /*
   * ③ 有经度、但没有可识别的国家 / 省名前缀。
   *
   * 经度落在 73–136 一律按中国处理，不能走「每 15° 取整」：
   * 新疆 87°E 会被推成 UTC+6，而全境实际统一用北京时间。
   */
  if (longitude != null) {
    if (longitude >= CHINA_LNG_MIN && longitude <= CHINA_LNG_MAX) {
      return { tzId: DEFAULT_TZ_ID, stdOffsetMin: DEFAULT_UTC_OFFSET_MIN, level: 'china' }
    }
    const tzId = tzByLongitudeBand(longitude)
    return { tzId, stdOffsetMin: stdOffsetOf(tzId, longitude, year), level: 'longitude' }
  }

  // ④ 什么线索都没有：按中国处理（与历史行为一致，不会比改动前更差）
  return { tzId: DEFAULT_TZ_ID, stdOffsetMin: DEFAULT_UTC_OFFSET_MIN, level: 'china' }
}

/**
 * 州专属时区的中文短名。
 *
 * <p>这些 zone 不进 {@link TZ_OPTIONS}（那是给用户手选的下拉列表，塞几十个州专属 zone
 * 只会更难找），但推断结果会用到它们 —— 提示里不能显示成「Detroit时间」。</p>
 */
const TZ_SHORT_NAMES: Record<string, string> = {
  'America/Detroit': '底特律',
  'America/Menominee': '密歇根西部',
  'America/Indiana/Indianapolis': '印第安纳',
  'America/Kentucky/Louisville': '路易维尔',
  'America/North_Dakota/Center': '北达科他',
  'America/Boise': '博伊西'
}

/** 时区的中文短名，用于界面提示：`Asia/Shanghai` → 北京 */
export function tzShortName(tzId: string, preferLatin = false): string {
  /*
   * 非中文界面改用 IANA 末段的城市名（Shanghai / New York / Berlin）。
   *
   * 中文别名（北京 / 纽约）拼进英文句子会变成 "Auto-detected (北京 time)"——
   * 而 IANA 末段是国际通用写法，任何语言都认得出是哪座城市。
   */
  if (preferLatin) {
    const seg = tzId.split('/').pop() || tzId
    return seg.replace(/_/g, ' ')
  }
  const alias = TZ_SHORT_NAMES[tzId]
  if (alias) {
    return alias
  }
  const option = findTz(tzId)
  if (option) {
    const parts = option.name.split('·')
    return parts.length > 1 ? parts[1].trim().replace(/（.*）$/, '') : option.name
  }
  // 不在常用表里：取 IANA ID 末段，`America/Argentina/Buenos_Aires` → Buenos Aires
  const last = tzId.split('/').pop() || tzId
  return last.replace(/_/g, ' ')
}
