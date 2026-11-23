/**
 * 奇门盘面类型（对应 sidecar `module=qimen` 的 chart）。
 *
 * <p>与小程序 `utils/qimen/types.ts` 同构，只去掉术语键（PC 端本期只出中文）。</p>
 *
 * <p><b>为什么这里要把整份盘面结构写全</b>：`castPan` 的泛型参数是「引擎返回什么就给什么」，
 * 类型不写全就等于放弃了编译期核对 —— 少一个 `qinGan`，界面上的天禽寄宫会静默消失，
 * 而盘面看起来依然完整。</p>
 */

/** 洛书宫号：1 坎 2 坤 3 震 4 巽 5 中 6 乾 7 兑 8 艮 9 离 */
export type GongNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** 十干克应（天盘干 × 地盘干） */
export interface KeYing {
  /** 组合文本，如「乙加辛」 */
  pair: string
  /** 经典格局名（仅收录可考的定名） */
  geju?: string
  /** 天盘干 vs 地盘干的五行关系 */
  relation: 'ke' | 'beiKe' | 'sheng' | 'beiSheng' | 'he'
  /** 吉凶倾向 */
  luck: 'ji' | 'xiong' | 'ping'
  /** 古籍断语（第二数据源，81 条） */
  duanYu?: string
}

/** 一宫盘面 */
export interface QimenGong {
  gong: GongNumber
  /** 宫名，如「坎」；中宫为「中」 */
  gongName: string
  /** 方位，如「北」 */
  fangwei: string
  /** 九星；中宫无星（天禽寄坤二） */
  xing?: string
  /** 八门；中宫无门 */
  men?: string
  /** 八神；中宫无神 */
  shen?: string
  /** 地盘干 */
  diGan: string
  /** 天盘干 */
  tianGan: string
  /** 暗干（转盘独有） */
  anGan?: string
  /** 天禽寄宫干（仅坤二宫） */
  qinGan?: string
  /** 日空标记 */
  riKong: boolean
  /** 时空标记 */
  shiKong: boolean
  /** 驿马标记 */
  ma: boolean
  /** 空亡圆圈「O」 */
  kongMark?: string
  /** 驿马「马」字 */
  maMark?: string
  /** 十干克应 */
  keYing?: KeYing
}

/** 刻家 / 分家的干支信息 */
export interface KeInfo {
  ganZhi: string
  gan: string
  zhi: string
  /** 时辰内第几刻/分（1-12） */
  index: number
  total: number
}

/** 盘面徽章 */
export interface QimenBadge {
  key: 'fuyin' | 'fanyin' | 'wubuyu' | 'tianxian' | 'xingfu' | 'xingfan' | 'menfu' | 'menfan'
  text: string
}

export interface QimenPillar {
  gan: string
  zhi: string
}

/** 起局单位 */
export type QimenJia = 'shi' | 'ke' | 'fen' | 'nian' | 'ri'

/** 日家三吉方 */
export interface RiJiaInfo {
  school: 'threeDay' | 'numberSum'
  dayGanZhi: string
  startGong: number
  jiFang: number[]
}

/** 完整盘面 */
export interface QimenChart {
  solarText: string
  lunarText: string
  pillars: [QimenPillar, QimenPillar, QimenPillar, QimenPillar]
  /** 如「阴遁五局」 */
  juText: string
  /** 盘式（阴盘/阳盘，属定局维度） */
  panType?: 'yin' | 'yang'
  /** 定局明细（阳盘拆补时给出） */
  dingJuDetail?: string
  /** 起局类型 */
  jia?: QimenJia
  /** 飞盘标记（与 panType 是两条独立的轴） */
  pan?: 'fei'
  riJia?: RiJiaInfo
  keInfo?: KeInfo
  fenInfo?: KeInfo
  /** 真太阳时偏移分钟数 */
  trueSolarOffset?: number
  dun: 'yin' | 'yang'
  ju: number
  xunShou: string
  xunShouYi: string
  xunShouGong?: GongNumber
  shiGanGong?: GongNumber
  zhiFuXing?: string
  zhiShiMen?: string
  zhiFuGong?: GongNumber
  zhiShiGong?: GongNumber
  /** 九宫，按宫号 1-9 排列 */
  gongs: QimenGong[]
  badges: QimenBadge[]
  /** 日空（两个地支） */
  riKong: string
  /** 时空 */
  shiKong: string
  /** 日马 */
  riMa: string
  /** 时马 */
  shiMa: string
  riGan: string
  shiGan: string
}
