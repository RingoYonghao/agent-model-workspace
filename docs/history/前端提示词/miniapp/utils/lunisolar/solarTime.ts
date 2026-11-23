/**
 * 真太阳时换算（本地近似实现）。
 *
 * <p>真太阳时 = 标准时间 + 经度差修正 + 均时差（EoT）：</p>
 * <ul>
 *   <li>经度差：以「所在时区的标准子午线」为基准，每偏 1° 差 4 分钟；</li>
 *   <li>均时差：地球轨道偏心 + 黄赤交角导致「真太阳日」长短不一，
 *       用标准近似公式（±16 分钟内）按年积日计算。</li>
 * </ul>
 *
 * <p><b>子午线由时区决定，不是固定 120°</b>：东八区是 120°E、东九区是 135°E、
 * 西五区是 75°W。硬编码 120° 只对东八区成立，海外出生会算出偏几小时的错值 ——
 * 所以调用方必须把时区传进来（{@link solarTimeOffsetByLongitudeTz}）。
 * 出生地模式走城市表（全部在东八区），用 {@link DEFAULT_UTC_OFFSET_MIN}。</p>
 *
 * <p><b>两级匹配</b>：出生地选择器输出「省 + 州/市 + 区县」（如「云南省 红河哈尼族彝族自治州 开远市」），
 * 区县名不可能全部内置。因此先按<b>城市</b>精确匹配，匹配不到再按<b>省份</b>用省会经度近似
 * （误差通常 ≤ 3°，约 12 分钟；云南开远 vs 昆明仅 0.55° ≈ 2 分钟）。</p>
 *
 * <p>近似结果会通过 {@link SolarOffsetInfo.level} 告知调用方，界面上标注「按省会近似」，
 * 不把近似值伪装成精确值。</p>
 */

/**
 * 默认时区偏移（分钟）：东八区。
 *
 * <p>出生地模式的城市表只覆盖中国 / 港澳台，全部使用北京时间，所以固定取它；
 * 经度模式由用户选择，海外出生才能算对。</p>
 */
export const DEFAULT_UTC_OFFSET_MIN = 480

/** 城市 → 东经度数（主要城市，精确匹配） */
const CITY_LNG: Record<string, number> = {
  北京: 116.41, 上海: 121.47, 天津: 117.2, 重庆: 106.55,
  广州: 113.27, 深圳: 114.06, 佛山: 113.12, 东莞: 113.75,
  杭州: 120.15, 苏州: 120.58, 宁波: 121.55, 无锡: 120.31, 南京: 118.78,
  武汉: 114.31, 成都: 104.07, 西安: 108.95, 沈阳: 123.43,
  哈尔滨: 126.53, 长春: 125.32, 大连: 121.62, 青岛: 120.38,
  郑州: 113.63, 济南: 117.0, 长沙: 112.94, 南昌: 115.89,
  福州: 119.3, 厦门: 118.09, 石家庄: 114.51, 太原: 112.55,
  呼和浩特: 111.75, 南宁: 108.32, 海口: 110.2, 贵阳: 106.63,
  昆明: 102.71, 拉萨: 91.11, 兰州: 103.83, 西宁: 101.78,
  银川: 106.28, 乌鲁木齐: 87.62, 香港: 114.17, 澳门: 113.55, 台北: 121.56,
  合肥: 117.28, 温州: 120.7, 珠海: 113.55, 中山: 113.39, 惠州: 114.42,
  汕头: 116.68, 泉州: 118.58, 烟台: 121.39, 潍坊: 119.16, 徐州: 117.18,
  常州: 119.95, 南通: 120.86, 绍兴: 120.58, 嘉兴: 120.75, 台州: 121.42,
  洛阳: 112.45, 开封: 114.31, 南阳: 112.53, 襄阳: 112.14, 宜昌: 111.29,
  岳阳: 113.13, 株洲: 113.13, 衡阳: 112.57, 赣州: 114.94, 九江: 116.0,
  绵阳: 104.68, 宜宾: 104.63, 遵义: 106.93, 曲靖: 103.8, 大理: 100.23,
  桂林: 110.29, 柳州: 109.42, 三亚: 109.51, 唐山: 118.18, 保定: 115.48,
  包头: 109.84, 鞍山: 122.99, 吉林市: 126.55, 齐齐哈尔: 123.92, 大庆: 125.03,
  宝鸡: 107.14, 咸阳: 108.71, 天水: 105.72, 喀什: 75.99, 伊宁: 81.32,
  // 西部 / 面积大省的重点城市：这些省份东西跨经度极大，只按省会有 30~45 分钟误差
  阿克苏: 80.26, 和田: 79.92, 库尔勒: 86.15, 哈密: 93.51, 克拉玛依: 84.89,
  石河子: 86.08, 吐鲁番: 89.19, 阿勒泰: 88.14, 日喀则: 88.88, 林芝: 94.36,
  昌都: 97.17, 那曲: 92.05, 格尔木: 94.9, 德令哈: 97.37, 玉树: 97.01,
  鄂尔多斯: 109.78, 赤峰: 118.89, 通辽: 122.24, 呼伦贝尔: 119.77, 乌兰察布: 113.13,
  巴彦淖尔: 107.39, 酒泉: 98.49, 张掖: 100.45, 武威: 102.64, 敦煌: 94.66,
  丽江: 100.23, 保山: 99.16, 景洪: 100.79, 蒙自: 103.38, 昭通: 103.72,
  攀枝花: 101.72, 乐山: 103.77, 南充: 106.11, 达州: 107.5, 西昌: 102.27,
  牡丹江: 129.63, 佳木斯: 130.32, 漠河: 122.53, 儋州: 109.58, 延吉: 129.51,
  锦州: 121.13, 丹东: 124.38
}

/** 省级行政区：全称 → 省会经度（近似匹配用） */
interface ProvinceEntry {
  full: string
  short: string
  capital: string
  lng: number
}

const PROVINCES: ProvinceEntry[] = [
  { full: '北京市', short: '北京', capital: '北京', lng: 116.41 },
  { full: '天津市', short: '天津', capital: '天津', lng: 117.2 },
  { full: '河北省', short: '河北', capital: '石家庄', lng: 114.51 },
  { full: '山西省', short: '山西', capital: '太原', lng: 112.55 },
  { full: '内蒙古自治区', short: '内蒙古', capital: '呼和浩特', lng: 111.75 },
  { full: '辽宁省', short: '辽宁', capital: '沈阳', lng: 123.43 },
  { full: '吉林省', short: '吉林', capital: '长春', lng: 125.32 },
  { full: '黑龙江省', short: '黑龙江', capital: '哈尔滨', lng: 126.53 },
  { full: '上海市', short: '上海', capital: '上海', lng: 121.47 },
  { full: '江苏省', short: '江苏', capital: '南京', lng: 118.78 },
  { full: '浙江省', short: '浙江', capital: '杭州', lng: 120.15 },
  { full: '安徽省', short: '安徽', capital: '合肥', lng: 117.28 },
  { full: '福建省', short: '福建', capital: '福州', lng: 119.3 },
  { full: '江西省', short: '江西', capital: '南昌', lng: 115.89 },
  { full: '山东省', short: '山东', capital: '济南', lng: 117.0 },
  { full: '河南省', short: '河南', capital: '郑州', lng: 113.63 },
  { full: '湖北省', short: '湖北', capital: '武汉', lng: 114.31 },
  { full: '湖南省', short: '湖南', capital: '长沙', lng: 112.94 },
  { full: '广东省', short: '广东', capital: '广州', lng: 113.27 },
  { full: '广西壮族自治区', short: '广西', capital: '南宁', lng: 108.32 },
  { full: '海南省', short: '海南', capital: '海口', lng: 110.2 },
  { full: '重庆市', short: '重庆', capital: '重庆', lng: 106.55 },
  { full: '四川省', short: '四川', capital: '成都', lng: 104.07 },
  { full: '贵州省', short: '贵州', capital: '贵阳', lng: 106.63 },
  { full: '云南省', short: '云南', capital: '昆明', lng: 102.71 },
  { full: '西藏自治区', short: '西藏', capital: '拉萨', lng: 91.11 },
  { full: '陕西省', short: '陕西', capital: '西安', lng: 108.95 },
  { full: '甘肃省', short: '甘肃', capital: '兰州', lng: 103.83 },
  { full: '青海省', short: '青海', capital: '西宁', lng: 101.78 },
  { full: '宁夏回族自治区', short: '宁夏', capital: '银川', lng: 106.28 },
  { full: '新疆维吾尔自治区', short: '新疆', capital: '乌鲁木齐', lng: 87.62 },
  { full: '香港特别行政区', short: '香港', capital: '香港', lng: 114.17 },
  { full: '澳门特别行政区', short: '澳门', capital: '澳门', lng: 113.55 },
  { full: '台湾省', short: '台湾', capital: '台北', lng: 121.56 }
]

/** 命中结果：经度 + 命中的名称 + 精度（城市 / 省会近似） */
export interface MatchedPlace {
  lng: number
  name: string
  level: 'city' | 'province'
}

/**
 * 从自由文本出生地匹配经度。
 *
 * <p>顺序很关键：先城市（更准），再省份全称，最后省份简称。
 * 全称优先是为了避开「青海省 海南藏族自治州」被「海南」误判为海南省。</p>
 */
export function matchPlace(place: string): MatchedPlace | null {
  if (!place) {
    return null
  }
  /*
   * ① 整词精确匹配优先：解决「大连 中山区」误命中广东「中山」——
   * 「中山区」≠「中山」，只有完整词相等才命中（子串包含会把它当成中山市）。
   * ② 找不到再退化到子串包含：无空格手输「浙江杭州」仍能命中「杭州」。
   */
  const words = place.split(/\s+/).filter(Boolean)
  for (const word of words) {
    const lng = CITY_LNG[word]
    if (lng != null) {
      return { lng, name: word, level: 'city' }
    }
  }
  // 城市按名称长度倒序：避免短名先命中（如「吉林市」vs「吉林」）
  const cities = Object.keys(CITY_LNG).sort((a, b) => b.length - a.length)
  for (const city of cities) {
    if (place.includes(city)) {
      return { lng: CITY_LNG[city], name: city, level: 'city' }
    }
  }
  const byFull = [...PROVINCES].sort((a, b) => b.full.length - a.full.length)
  for (const p of byFull) {
    if (place.includes(p.full)) {
      return { lng: p.lng, name: p.capital, level: 'province' }
    }
  }
  const byShort = [...PROVINCES].sort((a, b) => b.short.length - a.short.length)
  for (const p of byShort) {
    if (place.includes(p.short)) {
      return { lng: p.lng, name: p.capital, level: 'province' }
    }
  }
  return null
}

/** 从自由文本出生地中匹配城市，返回经度；匹配不到返回 null */
export function matchCityLongitude(place: string): number | null {
  return matchPlace(place)?.lng ?? null
}

/** 均时差（分钟），date 为标准时间对应的公历日期 */
function equationOfTime(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1)
  const n = Math.floor((Date.UTC(year, month - 1, day) - start) / 86400000) + 1
  const b = (2 * Math.PI * (n - 81)) / 364
  return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)
}

/** 换算结果：偏移分钟 + 精度（调用方据此标注「按省会近似」） */
export interface SolarOffsetInfo {
  minutes: number
  /** city = 按城市经度；province = 按省会近似 */
  level: 'city' | 'province'
  /** 实际参与计算的地点（省会名或城市名） */
  matchedName: string
}

/**
 * 计算真太阳时偏移（分钟），并返回匹配精度。
 *
 * @returns 出生地无法匹配任何城市 / 省份时返回 null
 */
export function solarTimeOffsetInfo(
  place: string,
  date: { year: number; month: number; day: number }
): SolarOffsetInfo | null {
  const hit = matchPlace(place)
  if (!hit) {
    return null
  }
  const lngMinutes = (hit.lng - tzMeridianLongitude(DEFAULT_UTC_OFFSET_MIN)) * 4
  const eot = equationOfTime(date.year, date.month, date.day)
  return { minutes: Math.round(lngMinutes + eot), level: hit.level, matchedName: hit.name }
}

/**
 * 时区（分钟）→ 该时区的标准子午线经度。
 *
 * <p>例：UTC+8 → 120°E，UTC+9 → 135°E，UTC−5 → 75°W（在代码里是 −75）。</p>
 */
export function tzMeridianLongitude(utcOffsetMin: number): number {
  return (utcOffsetMin / 60) * 15
}

/**
 * 按「经度 + 时区」计算真太阳时偏移。
 *
 * @param longitude    经度，东经为正、西经为负
 * @param utcOffsetMin 出生地的 UTC 偏移（分钟），如东八区 = 480
 * @param date         标准时间（用其年月日算均时差）
 */
export function solarTimeOffsetByLongitudeTz(
  longitude: number,
  utcOffsetMin: number,
  date: { year: number; month: number; day: number }
): number {
  return Math.round((longitude - tzMeridianLongitude(utcOffsetMin)) * 4 + equationOfTime(date.year, date.month, date.day))
}

/**
 * 按经度直接计算偏移（地区树已给出坐标时用这个，比文本匹配精确）。
 *
 * <p>城市表全部在东八区，所以等价于 {@code utcOffsetMin = 480} 的版本。</p>
 *
 * @param longitude 东经度数
 * @param date 标准时间（用其年月日算均时差）
 */
export function solarTimeOffsetByLongitude(
  longitude: number,
  date: { year: number; month: number; day: number }
): number {
  return solarTimeOffsetByLongitudeTz(longitude, DEFAULT_UTC_OFFSET_MIN, date)
}

/**
 * 计算真太阳时偏移（分钟）。
 *
 * @param place 出生地自由文本
 * @param date 标准时间（用其年月日算均时差）
 * @returns 偏移分钟数（可正可负）；出生地无法匹配时返回 null
 */
export function solarTimeOffsetMinutes(
  place: string,
  date: { year: number; month: number; day: number }
): number | null {
  return solarTimeOffsetInfo(place, date)?.minutes ?? null
}

/** 把偏移应用到具体时间上（分钟可为负），返回换算后的时间 */
export function applyOffset(
  t: { year: number; month: number; day: number; hour: number; minute: number },
  offsetMinutes: number
): { year: number; month: number; day: number; hour: number; minute: number } {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute))
  d.setUTCMinutes(d.getUTCMinutes() + offsetMinutes)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes()
  }
}
