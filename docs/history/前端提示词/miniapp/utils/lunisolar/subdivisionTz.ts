import subdivisionTzData from '@/static/subdivision-tz.json'

/**
 * 行政区（一级）→ 时区 映射表。
 *
 * <p><b>为什么需要这张表</b>：有些国家的时区边界<b>沿行政边界走</b>，不按经线。
 * 美国密歇根州横跨 -90° 附近，但整州使用东部时间（UTC−5）；印第安纳州同理。
 * 任何「按经度取最近时区」的算法都会把它们判成中部时间，误差整 1 小时 ——
 * 足以把时柱推到下一个时辰。这类错误只有行政区信息能解。</p>
 *
 * <p><b>收录两类，标准各自独立</b>：</p>
 * <ol>
 *   <li><b>时区边界沿行政边界</b>（美 / 加 / 澳）：俄罗斯、巴西、印尼、哈萨克斯坦
 *       等国的时区基本沿经线划分，经度推断已准确，不收录；</li>
 *   <li><b>单时区国家的海外领地</b>（法 / 葡）：本土单一但领地时区不同，走
 *       {@code COUNTRY_TZ} 会静默给错 —— 留尼汪差 3 小时、亚速尔差 1 小时。</li>
 * </ol>
 * <p>不在地区树里的领地（西班牙加那利、美国波多黎各）用户根本选不到，无需收录。</p>
 *
 * <p><b>本表是「增强项」，不是「必需项」</b>：查不到时调用方会依次回退到
 * 国家表 → 经度 → 东八区，任何一层缺失都不会让出生地不可用。因此新增加拿大某省、
 * 或某州改名，都不会造成功能性故障，只会退回经度推断（精度略降）。</p>
 *
 * <h3>维护方式</h3>
 * <ul>
 *   <li>新增 / 修改后跑 {@code npm run verify:tz}：校验时区 ID 是否合法、
 *       跨时区标注是否必要、州名是否能在后端地区树里找到；</li>
 *   <li>跨时区的州必须用数组，并在 {@code boundary} 里写清分界依据
 *       （下一个维护者需要知道「为什么德州有两个候选」）；</li>
 *   <li>时区中心经度写在 {@link TZ_CENTER_LNG}，不要写进本表 —— 经度是时区的属性，
 *       同一个时区被多国引用时只应有一处定义。</li>
 * </ul>
 *
 * <p>数据来源：IANA tzdata 的 zone 划分 + 各国时区法规。核对基准是
 * 「该州最大城市在当地的实际偏移」。</p>
 */

/** 一条行政区规则 */
export interface SubdivisionTzRule {
  /** 单时区直接给 IANA ID；跨时区给候选数组，调用方再用经度细选 */
  tz: string | string[]
  /** 跨时区时必填：说明分界，供人工复核 */
  boundary?: string
  /**
   * 地区编码（system_region.code，如 US-MI；仅远端表有，内置表不硬编码）。
   *
   * <p>匹配时<b>优先于任何名字</b> —— 中文译名会因数据源调整而变化（实测有 6 处
   * 简繁/译名不一致），编码不会；且编码不随地区表重新编排 id 而变化。</p>
   */
  /** 统一用字符型：与档案表 archive_profile.birth_place_code（VARCHAR，存 code）一致，避免数字/字符串来回转换 */
  regionCode?: string
}

/**
 * 时区中心经度（度，东经为正）。
 *
 * <p><b>为什么用中心而不是代表城市</b>：美国中部时区跨度约 −85 ~ −102，
 * 中心在 −92；若拿芝加哥（−87.6）当代表，奥斯汀（−97.7）到它 10.1°、
 * 到丹佛（−105）7.3°，会被误判成山地时区。用中心就正确了。</p>
 */
export const TZ_CENTER_LNG: Record<string, number> = {
  // 北美
  'America/New_York': -78,
  'America/Chicago': -92,
  'America/Denver': -107,
  'America/Phoenix': -112,
  'America/Los_Angeles': -121,
  'America/Anchorage': -150,
  'Pacific/Honolulu': -157,
  // 州专属 zone：历史与邻居不同，但它们的地理中心仍在同一片经度上
  'America/Detroit': -84.5,
  'America/Menominee': -87.6,
  'America/Indiana/Indianapolis': -86.2,
  'America/Kentucky/Louisville': -85.8,
  'America/North_Dakota/Center': -101.3,
  'America/Boise': -116.2,
  'America/Halifax': -63,
  'America/St_Johns': -57.5,
  'America/Toronto': -79,
  'America/Winnipeg': -97,
  'America/Regina': -105,
  'America/Edmonton': -114,
  'America/Vancouver': -123,
  'America/Whitehorse': -135,
  'America/Yellowknife': -114,
  'America/Iqaluit': -68,
  // 大洋洲
  'Australia/Sydney': 151,
  'Australia/Melbourne': 145,
  'Australia/Brisbane': 153,
  'Australia/Adelaide': 138.6,
  'Australia/Perth': 116,
  'Australia/Hobart': 147,
  'Australia/Darwin': 131,
  // 按经线划界的多时区国家（不进行政区表，但需要中心经度做细选）
  'Europe/Moscow': 37.6,
  'Asia/Yekaterinburg': 60.6,
  'Asia/Novosibirsk': 82.9,
  'Asia/Krasnoyarsk': 92.9,
  'Asia/Irkutsk': 104.3,
  'Asia/Vladivostok': 131.9,
  'America/Sao_Paulo': -46.6,
  'America/Manaus': -60,
  'America/Recife': -34.9,
  'Asia/Jakarta': 106.8,
  'Asia/Makassar': 119.4,
  'Asia/Jayapura': 140.7,
  'Asia/Almaty': 76.9,
  'Asia/Aqtobe': 57.2,
  'America/Mexico_City': -99.1,
  'America/Tijuana': -117,
  'America/Cancun': -86.8,
  // 海外领地（单时区，用于 Intl 缺失时的标准偏移估算）
  'Indian/Reunion': 55.5,
  'Indian/Mayotte': 45.2,
  'America/Cayenne': -53.2,
  'America/Martinique': -61,
  'America/Guadeloupe': -61.5,
  'Atlantic/Azores': -25.7
}

/**
 * `国家|一级行政区` → 时区。
 *
 * <p>键用「国家名|行政区名」扁平格式（不是嵌套对象）：查找是 O(1)，
 * 且 diff 时能直接看出是哪个州被改动。</p>
 */
/**
 * 行政区 → 时区（内置兜底表）。
 *
 * <p><b>不再手写在这里</b>：数据唯一权威是数据库表 {@code miniapp_subdivision_tz}，
 * 由 {@code npm run export:tz}（scripts/export-tz-data.mjs）导出到
 * {@code src/static/subdivision-tz.json}。这样「改数据只改库」，
 * 不会出现代码与表两份副本慢慢漂移。</p>
 *
 * <p>JSON 结构：{@code { "国家|行政区": { tz, boundary?, regionCode } }}，
 * 键与远端表同构，因此兜底表也支持按 {@code regionCode} 精确匹配。</p>
 */
export const SUBDIVISION_TZ: Record<string, SubdivisionTzRule> =
  subdivisionTzData as Record<string, SubdivisionTzRule>

/** 行政区名里可以省略的后缀：地区树可能写「加利福尼亚州」，也可能写「加利福尼亚」 */
const SUBDIVISION_SUFFIXES = ['特别行政区', '自治区', '自治州', '地区', '省', '州', '县', '都', '府', '道']

/** 归一化：去空格、去末尾行政级别后缀，便于容错匹配 */
function normalizeSubdivision(name: string): string {
  let result = name.replace(/\s/g, '')
  for (const suffix of SUBDIVISION_SUFFIXES) {
    if (result.length > suffix.length && result.endsWith(suffix)) {
      result = result.slice(0, -suffix.length)
      break
    }
  }
  return result
}

/**
 * 查行政区对应的时区规则。
 *
 * <p><b>匹配顺序</b>：</p>
 * <ol>
 *   <li><b>地区树节点 id</b>（最稳）：中文译名会变，id 不会；</li>
 *   <li>名字精确（`国家|行政区`）；</li>
 *   <li>名字归一化（去「州 / 省」后缀 + 双向包含）。</li>
 * </ol>
 *
 * <p>都不中返回 null，调用方继续往下走 —— 地区树的命名与这张表不可能永远一致，
 * 匹配不上是常态而非异常。</p>
 *
 * <p>{@code table} 由调用方注入：默认用内置常量，远端表到达后传远端那份
 * （见 {@code subdivisionTzStore}）。保持参数化而不是直接读 store，
 * 是为了让本函数仍是纯函数，便于单元测试传假表。</p>
 */
export function lookupSubdivision(
  country: string,
  subdivision: string,
  table: Record<string, SubdivisionTzRule> = SUBDIVISION_TZ,
  regionCode?: string | null
): SubdivisionTzRule | null {
  // ① 编码优先：即使名字对不上（地区树改译名 / 简繁差异），只要编码一致就命中
  if (regionCode != null) {
    for (const rule of Object.values(table)) {
      if (rule.regionCode === regionCode) {
        return rule
      }
    }
  }
  if (!country || !subdivision) {
    return null
  }
  const exact = table[`${country}|${subdivision}`]
  if (exact) {
    return exact
  }
  const target = normalizeSubdivision(subdivision)
  if (!target) {
    return null
  }
  /*
   * 名字兜底的「唯一候选」原则。
   *
   * 双向包含是为了兼容「加利福尼亚」↔「加利福尼亚州」这类写法差异，但州名互为子串时
   * 会同时命中多条：弗吉尼亚 / 西弗吉尼亚、北达科他 / 南达科他、华盛顿州 / 华盛顿特区。
   * 以前直接 return 第一条，命中哪条取决于对象属性顺序 —— 时区可能差 1~3 小时，
   * 且完全无法复现。现在：多于一条就判定为「猜不准」，返回 null 交给国家表/经度，
   * 宁可精度降级也不静默给错。
   */
  let matched: SubdivisionTzRule | null = null
  for (const [key, rule] of Object.entries(table)) {
    const [keyCountry, keySub] = key.split('|')
    if (keyCountry !== country) {
      continue
    }
    const candidate = normalizeSubdivision(keySub)
    if (candidate === target || candidate.includes(target) || target.includes(candidate)) {
      if (matched) {
        return null
      }
      matched = rule
    }
  }
  return matched
}

/**
 * 把远端下发的数组转成与内置表同构的 Record。
 *
 * <p>远端的 {@code tzIds} 永远是数组；内置表的 {@code tz} 允许是字符串（单时区简写）。
 * 统一成数组后，下游 {@code nearestByLongitude} 不需要区分两种形态。</p>
 */
export function toSubdivisionTable(
  items: Array<{
    countryName: string
    subdivision: string
    tzIds: string[]
    boundary?: string | null
    regionCode?: string | null
  }>
): Record<string, SubdivisionTzRule> {
  const table: Record<string, SubdivisionTzRule> = {}
  for (const item of items) {
    if (!item?.countryName || !item?.subdivision || !Array.isArray(item.tzIds) || item.tzIds.length === 0) {
      continue
    }
    table[`${item.countryName}|${item.subdivision}`] = {
      tz: item.tzIds,
      boundary: item.boundary ?? undefined,
      // 远端表才有编码；内置表靠名字匹配（其名字已与地区树对齐）。
      // 后端直接下发 system_region.code（不再有内部 id），与档案 birth_place_code 同一口径。
      regionCode: item.regionCode ?? undefined
    }
  }
  return table
}

/** 时区中心经度；表里没有时返回 null，由调用方决定兜底方式 */
export function tzCenterLng(tzId: string): number | null {
  const value = TZ_CENTER_LNG[tzId]
  return typeof value === 'number' ? value : null
}
