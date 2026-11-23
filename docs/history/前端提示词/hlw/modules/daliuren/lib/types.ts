/**
 * 大六壬盘面类型（对应 sidecar `module=daliuren` 的 chart）。
 *
 * <p>与小程序 `utils/daliuren/types.ts` 同构，去掉术语键与本端用不到的研究字段。</p>
 */

/** 四课中的一课 */
export interface DlrKe {
  /** 上神（天盘支） */
  up: string
  /** 下神（第一课为日干本身） */
  low: string
  /** 上神所乘天将 */
  jiang: string
  /** 克贼关系（相对下神） */
  type: '克' | '贼' | '比'
}

/** 三传中的一传 */
export interface DlrChuan {
  zhi: string
  /** 旬遁天干；空亡支为空串（页面显示 〇） */
  dun: string
  kong: boolean
  jiang: string
  /** 六亲（相对日干） */
  liuQin: string
  /** 该传在地盘上的宫位 */
  gong: string
}

/** 天地盘的一宫 */
export interface DlrGong {
  /** 地盘宫（支） */
  gong: string
  /** 该宫上的天盘支 */
  tian: string
  /** 天盘支所乘天将 */
  jiang: string
}

/** 神煞（已定标项，不臆造） */
export interface DlrShenSha {
  /** 驿马（按日支） */
  yiMa: string
  /** 丁马（旬遁丁所临之支）；该旬无丁时为空串 */
  dingMa: string
  /** 旬空两支 */
  kong: [string, string]
  riZhi: string
}

/** 完整盘面 */
export interface DlrChart {
  solarText: string
  lunarText: string
  /** 四柱（年月日时） */
  pillars: [string, string, string, string]
  dayGz: string
  /** 日干 */
  gan: string
  /** 日支 */
  zhi: string
  /** 月将地支 */
  jiang: string
  /** 月将名（如「登明」） */
  jiangName: string
  /** 占时地支 */
  shi: string
  /** 占时名（如「子时」） */
  shiName: string
  /** 昼夜（卯酉分界） */
  zhouYe: '昼' | '夜'
  /** 贵人所临地盘宫 */
  guiRen: string
  /** 天地盘位移 */
  d: number
  /** 中宫局数 */
  ju: number
  /** 旬首 */
  xunShou: string
  /** 旬空（两支连写） */
  xunKong: string
  /** 旬遁干：支 → 干 */
  dunGan: Record<string, string>
  siKe: DlrKe[]
  sanChuan: DlrChuan[]
  /** 天地盘十二宫（按地盘 子→亥，页面自行重排为方盘） */
  pan: DlrGong[]
  panMap: Record<string, string>
  jiangMap: Record<string, string>
  /** 宗门细分（如「涉害·见机」） */
  method: string
  /** 课体大类 */
  keti: string
  shenSha: DlrShenSha
  /** 本命干支（未提供出生年则为空串） */
  benMing: string
  /** 行年干支 */
  xingNian: string
  /** 虚岁 */
  xuSui: number
  /** 真太阳时偏移（分钟）；0 表示未换算 */
  trueSolarOffset: number
  place: string
  engineVersion: string
}
