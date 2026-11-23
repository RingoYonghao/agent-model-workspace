/**
 * 紫微斗数盘面类型（对应 sidecar `module=ziwei` 的 chart）。
 *
 * <p>引擎返回的是 iztro 的 FunctionalAstrolabe 展开后的一层封装，字段远多于此处声明；
 * 这里<b>只声明界面真正用到的部分</b> —— 把 iztro 的类型搬进来会让本模块耦合到库版本，
 * 而库升级时字段增删与本端无关。</p>
 *
 * <p><b>运限（流年/流月/流日/流时）不在盘面内</b>：引擎的 `capabilities.gaps` 写明
 * 「horoscope 层按需现算，避免单次响应膨胀到数百 KB」。所以本模块只渲染本命盘与大限条，
 * 五层时间轴需等引擎补运限接口（见 manifest 的 stage 说明）。</p>
 */

/** 性别（iztro 口径） */
export type ZiweiGender = '男' | '女'

export type ZiweiCalendar = 'solar' | 'lunar'

/** 晚子时流派 */
export type LateZishiRule = 'next-day' | 'current-day'

/** 星曜最小面 */
export interface ZiweiStar {
  name: string
  /** major / minor / adjective */
  type: string
  /** 庙旺利陷等亮度；空串 = 未标注 */
  brightness: string
  /** 化禄/化权/化科/化忌；空串 = 不涉四化 */
  mutagen: string
}

/** 宫位最小面 */
export interface ZiweiPalace {
  /** 宫名（命宫、兄弟…） */
  name: string
  heavenlyStem: string
  earthlyBranch: string
  isBodyPalace: boolean
  /** 小限岁数序列（老快照可能没有） */
  ages?: number[]
  majorStars: ZiweiStar[]
  minorStars: ZiweiStar[]
  adjectiveStars: ZiweiStar[]
  /** 大限区间（如 "6-15"） */
  decadalRange: string
  decadalStem: string
  decadalBranch: string
}

/** 真太阳时校正信息 */
export interface ZiweiTrueSolar {
  clock: string
  offsetText: string
  totalMinutes: number
  dayOffset: number
}

/** 本命盘 */
export interface ZiweiChart {
  /** 公历生日（真太阳时校正后） */
  solarDate: string
  /** 农历生日（如「壬申年正月廿四」） */
  lunarDate: string
  /** 干支纪年（年/月按农历口径，生年四化与大限顺逆用它） */
  chineseDate: string
  /** 子平四柱（立春换年 + 节气换月），仅展示 */
  baziPillars?: string
  time: string
  timeRange: string
  gender: ZiweiGender
  soulBranch: string
  bodyBranch: string
  soulStar?: string
  bodyStar?: string
  /** 出生当日节气与交节时刻 */
  jieQi?: string
  /** 五行局（如「水二局」） */
  fiveElementsClass: string
  palaces: ZiweiPalace[]
  trueSolar?: ZiweiTrueSolar | null
  dst?: { applied: boolean; offsetMinutes: number } | null
  /** 本次排盘采用的流派口径（老快照可能没有） */
  school?: Record<string, string>
  /** 引擎补的入参回执 */
  inputs?: {
    calendar: string
    sourceDate: string
    sourceTime: string
    trueSolarOffsetMinutes: number
  }
}
