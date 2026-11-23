import type { AiCaseBrief } from '@/api/archive'

/**
 * 紫微斗数模块类型契约。
 *
 * <p>模块私有类型（utils/ziwei/ 内部共享）—— 与六爻的 utils/liuyao/types.ts 同层，
 * 不被其他模块引用（解耦红线）。</p>
 *
 * <p><b>排盘数据不自造</b>：十二宫星曜、四化、大限全部来自 iztro 的 FunctionalAstrolabe，
 * 本文件只声明「表单 / 结果 / 档案回看」的页面间结构，以及少量 iztro 类型的最小面
 * （避免页面直接 import iztro 类型导致耦合到库版本）。</p>
 */

/** 性别（iztro 口径：男/女） */
export type ZiweiGender = '男' | '女'

/** 历法 */
export type ZiweiCalendar = 'solar' | 'lunar'

/** 晚子时流派：next-day=晚子时算次日（默认）；current-day=晚子时算当日 */
export type LateZishiRule = 'next-day' | 'current-day'

/* ==================== 流派配置（可切换口径） ==================== */

/**
 * 闰月口径。
 *
 * - `next`：闰月出生**按下月**论（排盘库默认，主流软件多数如此）
 * - `current`：闰月**按本月**论（元亨利贞等站采用）
 * - `half`：闰月**上半月（初一~十五）按本月、下半月（十六以后）按下月**（部分流派）
 */
export type ZiweiLeapRule = 'next' | 'current' | 'half'

/**
 * 换限口径（大限何时进下一限）。
 *
 * - `nominal`：按**虚岁**（农历年换限，排盘库默认）
 * - `birthday`：按**周岁**（生日换限，元亨利贞等站采用）——两者只在换限前后约一年内不同
 */
export type ZiweiAgeBasis = 'nominal' | 'birthday'

/**
 * 小限「岁数」的取法（起宫一律用墓库冲处，此处只决定第几岁）。
 *
 * - `lunar`：农历年虚岁（紫微传统，排盘库默认）——春节前出生者比公历口径大 1 岁
 * - `solar`：公历年虚岁（`目标年 − 出生公历年 + 1`，元亨利贞等站采用）
 *
 * <p>只在「元旦~春节之间出生」的人身上有差别（差一宫）。判定依据：1957-01-05 女
 * 用农历虚岁 71 得子、用公历虚岁 70 得丑，站方为丑。</p>
 */
export type ZiweiMinorAgeBasis = 'lunar' | 'solar'

/**
 * 庚干四化变体（十干中**唯一**有流派分歧的一干；其余九干各家一致）。
 *
 * - `GYWYT` 阳武阴同（默认）
 * - `GYWTY` 阳武同阴（科忌互换）
 * - `GYWFT` 阳武府同
 * - `GYWFX` 阳武府相
 * - `GYWTX` 阳武同相
 */
export type ZiweiGengSihua = 'GYWYT' | 'GYWTY' | 'GYWFT' | 'GYWFX' | 'GYWTX'

/** 流派配置（四个开关，缺省即主流默认口径） */
export interface ZiweiSchool {
  leapRule: ZiweiLeapRule
  ageBasis: ZiweiAgeBasis
  minorAgeBasis: ZiweiMinorAgeBasis
  gengSihua: ZiweiGengSihua
}

/** 起盘表单 */
export interface ZiweiForm {
  /** 命主姓名（用户名称） */
  name: string
  /** 性别 */
  gender: ZiweiGender
  /** 历法：solar=公历 lunar=农历 */
  calendar: ZiweiCalendar
  /** 出生日期（YYYY-M-D，按 calendar 口径；农历月为正数，闰月另用 leapMonth 标记） */
  date: string
  /**
   * 农历闰月标记（仅 calendar='lunar' 有意义）。
   *
   * <p>闰月不写进 date 的月号（月号保持正数），单独一个布尔位 ——
   * 「2023--2-1」这类负号串肉眼难读、也容易被别的解析器误伤。</p>
   */
  leapMonth?: boolean
  /** 出生时间（HH:mm，钟表时间） */
  time: string
  /** 出生地（文本，仅展示与档案留存） */
  birthPlace?: string
  /** 出生地经度（东经为正）；有值才做真太阳时校正 */
  longitude?: number
  /** 是否启用真太阳时换算 */
  useTrueSolarTime?: boolean
  /** 晚子时流派 */
  lateZishi?: LateZishiRule
  /**
   * 是否按「夏令时」换算标准时间（1986-1991 中国实行夏令时，钟表比标准时间快 1 小时）。
   *
   * <p><b>默认关闭</b>：用户可能已经自行换算过，静默减一小时会算错。
   * 起盘页在出生日期落在夏令时区间时会给出提示，由用户勾选。</p>
   */
  applyDst?: boolean
  /** 流派开关（不改则走 {@link DEFAULT_SCHOOL} 的主流默认口径） */
  school?: Partial<ZiweiSchool>
  /** 分组名（空 = 未分组） */
  group?: string
  /** 已选标签 id（建档时随档案落库） */
  tagIds?: string[]
  /** 已选标签名（仅界面回显） */
  tagNames?: string[]
  /** 备注（标签弹层一起填的自由文本） */
  remark?: string
  /** 所问之事（AI 断局上下文，可空） */
  matter?: string
}

/** 星曜最小面（iztro FunctionalStar 的稳定字段） */
export interface ZiweiStar {
  name: string
  /** major/minor/adjective */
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
  /** 天干 */
  heavenlyStem: string
  /** 地支 */
  earthlyBranch: string
  /** 是否身宫 */
  isBodyPalace: boolean
  /**
   * 小限岁数序列（该宫在小限上被走到的虚岁，如 [1,13,25,37]）。
   *
   * <p>排盘库 `palace.ages` 原样带出。**老快照没有这个字段**（2026-10-25 之前存的盘），
   * 缺失时详情弹层只显示流年岁数，不报错。</p>
   */
  ages?: number[]
  majorStars: ZiweiStar[]
  minorStars: ZiweiStar[]
  adjectiveStars: ZiweiStar[]
  /** 大限区间（如 "6-15"） */
  decadalRange: string
  /** 大限天干 */
  decadalStem: string
  /** 大限地支 */
  decadalBranch: string
}

/** 排盘结果（存档快照；可 JSON 序列化进 output_data） */
export interface ZiweiChart {
  /** 公历生日（YYYY-MM-DD，真太阳时校正后用于排盘的日期） */
  solarDate: string
  /** 农历生日（如 "壬申年正月廿四"） */
  lunarDate: string
  /** 干支纪年（如 "壬申 壬寅 甲寅 乙亥"）—— iztro 口径：年/月按<b>农历</b>（正月初一换年、农历月换月柱），生年四化与大限顺逆用它 */
  chineseDate: string
  /**
   * 子平四柱（立春换年 + **节气**换月），仅用于展示。
   *
   * <p>与 {@link chineseDate} 的区别只在「年/月」两柱的换界：四柱这一栏按子平口径
   * 才能与其他排盘站（元亨利贞等）对上；紫微的四化/顺逆则必须用农历口径。
   * 老快照没有该字段，页面回退到 {@link chineseDate}。</p>
   */
  baziPillars?: string
  /** 时辰（如 "亥时"） */
  time: string
  /** 时辰区间（如 "21:00 - 22:59"） */
  timeRange: string
  /** 性别 */
  gender: ZiweiGender
  /** 命宫地支（如 "寅"） */
  soulBranch: string
  /** 身宫地支 */
  bodyBranch: string
  /** 命主（年支系星，如「禄存」） */
  soulStar?: string
  /** 身主（年支系星，如「天梁」） */
  bodyStar?: string
  /**
   * 出生当日所处节气与交节时刻（如「霜降 10-23 17:38」）。
   *
   * <p>参考盘面把节气放在中宫：紫微的月柱口径与节气无关，但用户看「我生在哪个节气」有实际需求
   * （也是判断月柱口径争议时的第一手信息）。</p>
   */
  jieQi?: string
  /** 五行局（如 "水二局"） */
  fiveElementsClass: string
  /** 十二宫 */
  palaces: ZiweiPalace[]
  /** 真太阳时校正信息（未启用时为 null） */
  trueSolar?: {
    /** 校正后钟表时间 HH:mm */
    clock: string
    /** 总偏移（分钟，含符号） */
    offsetText: string
    /** 校正偏移（分钟，正数=更快） */
    totalMinutes: number
    /** 排盘日相对输入日的偏移（天） */
    dayOffset: number
  } | null
  /**
   * 本次排盘实际采用的流派口径（快照留存）。
   *
   * <p>口径变了结果就变，所以必须跟快照一起存 —— 否则「回看」会用今天的默认口径
   * 重算运限，与当初存档时看到的盘不一致。老快照没有该字段 → 视作默认口径。</p>
   */
  school?: ZiweiSchool
  /** 夏令时换算信息（未勾选或不落在区间时为 null） */
  dst?: { applied: boolean; offsetMinutes: number } | null
}

/** 排盘结果（chart + 表单 + 档案上下文） */
export interface ZiweiResult {
  chart: ZiweiChart
  form: ZiweiForm
  /** 起盘时间（毫秒时间戳，标准时间口径） */
  eventTime: number
  /** 草稿档案 id（排盘页建档后回填；保存案例/写解读时用） */
  profileId?: string
  /** AI 断局会话 id（续接对话用） */
  conversationId?: string
}

/** 档案回看快照（档案页 → 排盘页回看模式） */
export interface ZiweiReview {
  result: ZiweiResult
  /** 档案 id */
  profileId: string
  /** 是否已保存到命例库 */
  saved: boolean
  savedAt?: number
  /** AI 解读历史（最新在前） */
  aiHistory: AiCaseBrief[]
}

/* ==================== 运限（大限 / 小限 / 流年 / 流月 / 流日 / 流时） ==================== */

/**
 * 运限层标识。
 *
 * <p>{@code natal} 是本命（命盘快照本身，不参与运限计算）；其余六层都是「按目标日期现算」的派生视图。</p>
 */
export type ZiweiScope = 'natal' | 'decadal' | 'age' | 'yearly' | 'monthly' | 'daily' | 'hourly'

/**
 * 一个运限层。
 *
 * <p><b>为什么数组与 palaces 同序</b>：iztro 的 {@code palaceNames[i]} / {@code stars[i]}
 * 都按本命 palaces 的下标对齐（第 i 个本命宫在该运限里叫什么、挂哪些流耀），
 * 这样渲染时只需按下标叠加，不必再做干支反查。</p>
 */
export interface ZiweiScopeLayer {
  scope: Exclude<ZiweiScope, 'natal'>
  /** 层名（大限 / 小限 / 流年 / 流月 / 流日 / 流时） */
  name: string
  /** 该层所在的宫下标（大限/小限是宫位；流年等为命宫落宫） */
  index: number
  /** 该层干支（如 丁未） */
  heavenlyStem: string
  earthlyBranch: string
  /** 该层四化星，顺序固定为 禄/权/科/忌 */
  mutagen: string[]
  /** 与本命 palaces 同序：该层十二宫的宫名 */
  palaceNames: string[]
  /** 与本命 palaces 同序：该宫内的流耀（运喜/流禄/年解…） */
  stars: ZiweiStar[][]
}

/** 小限层额外带虚岁 */
export interface ZiweiAgeLayer extends ZiweiScopeLayer {
  /** 虚岁 */
  nominalAge: number
}

/** 一次运限查询的结果（全部六层同时给出，切 tab 不再重算） */
export interface ZiweiHoroscope {
  /** 目标公历日（YYYY-MM-DD） */
  targetDate: string
  /** 目标时辰序号（0-12，只影响流时层） */
  timeIndex: number
  /** 小限 */
  age: ZiweiAgeLayer
  decadal: ZiweiScopeLayer
  yearly: ZiweiScopeLayer
  monthly: ZiweiScopeLayer
  daily: ZiweiScopeLayer
  hourly: ZiweiScopeLayer
}

/** 大限条的一项（按起始虚岁升序） */
export interface ZiweiDecade {
  /** 宫下标（与 palaces 同序；= horoscope.decadal.index 时即当前大限） */
  index: number
  /** 大限区间（如 34-43） */
  range: string
  /** 起始虚岁 */
  startAge: number
  /** 大限干支（如 丁未） */
  stemBranch: string
  /** 该宫的本命宫名 */
  palaceName: string
}

/** 一条四化（飞星用）：哪个宫的宫干，把哪颗星化成了什么，飞进了哪个宫 */
export interface ZiweiMutagenEdge {
  /** 禄 / 权 / 科 / 忌 */
  mutagen: string
  /** 四化星名 */
  star: string
  /** 星曜所在宫（本命宫名） */
  toPalace: string
  /** 目标宫下标（与 palaces 同序） */
  toIndex: number
  /** 是否自化（四化星仍在本宫） */
  self: boolean
}
