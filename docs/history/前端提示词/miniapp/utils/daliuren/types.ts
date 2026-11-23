import type { AiCaseBrief } from '@/api/archive'

/**
 * 大六壬类型契约。
 *
 * <p>页面层只认这里导出的类型；引擎内部结构改动时，先改这里再改实现，
 * 编译器会把页面里所有受影响的地方指出来。</p>
 */

/**
 * 贵人口径（三种，差异只在「甲」「庚」两干，其余八干各家一致）。
 *
 * <p>典籍在这一处有真实分歧，故做成可切换的研究对照项；默认取第一种（与参考 App 一致）。</p>
 */
export type GuirenSchool =
  /** ① 甲戊庚牛羊，乙己鼠猴乡，丙丁猪鸡位，壬癸蛇兔藏，六辛逢马虎 —— 默认，与参考 App 一致 */
  | 'jiawugeng'
  /** ② 甲戊兼牛羊，…，庚辛逢虎马 —— 《大六壬大全》系：庚改用虎马（昼寅/夜午） */
  | 'jiawujian'
  /** ③ 甲羊戊庚牛（壬兔癸蛇） —— 甲与戊庚分列：甲先取羊（昼未/夜丑） */
  | 'jiamaowugeng'

/** 涉害取法 */
export type ShehaiTake =
  /** 数涉害深浅取最深者，并列才看孟仲（默认，与参考 App 一致） */
  | 'depth'
  /** 不数深浅，多候选直接按「取孟→取仲」定初传（研究对照用，与默认口径结果不同） */
  | 'mengzhong'

/** 昼夜贵 */
export type ZhouYeMode =
  /** 按卯酉分界自动判定（默认） */
  | 'auto'
  /** 强制昼贵 */
  | 'day'
  /** 强制夜贵 */
  | 'night'

/** 排盘口径开关（除下列几项外，其余口径已定标、不对外暴露） */
export interface DlrConfig {
  /**
   * 涉害是否含寄宫。
   * - `none`（默认，2026-10-25 由 7 例 App 判别样本裁定）：只数地盘支，不计寄宫；
   * - `add`：地支 + 寄干各计一次；
   * - `or`：同宫「支或寄干」只计一次（原文 1.15.3.1 字面口径）。
   */
  shehaiJigong: 'none' | 'add' | 'or'
  /** 涉害路径是否计「本位宫」（`none` 口径下无影响） */
  shehaiEnd: boolean
  /** 涉害取法：数深浅 / 直接取孟仲（见 {@link ShehaiTake}） */
  shehaiTake: ShehaiTake
  /** 见机判据：`dipan` = 看候补神所临地盘宫（默认） */
  jianji: 'dipan' | 'tianpan'
  /** 缀瑕取传：`ganshang` = 取日干上神（原文口径） */
  zhuixia: 'ganshang' | 'first'
  /** 别责柔日：`zhi` = 取三合下一位支本身（默认） */
  biezeYin: 'zhi' | 'shang'
  /** 遥克多神并见是否用比法（默认开） */
  yaokeMulti: boolean
  /** 贵人口径（见 {@link GuirenSchool}） */
  guiren: GuirenSchool
  /** 昼夜贵：自动按卯酉分界，或强制昼/夜（见 {@link ZhouYeMode}） */
  zhouYe: ZhouYeMode
}

/** 起课时间输入（公历） */
export interface DlrDateInput {
  solar: {
    year: number
    month: number
    day: number
    hour: number
    minute: number
  }
}

/** 排盘选项 */
export interface DlrOptions {
  /** 手动指定月将（'寅'…'丑'）；不传则按中气自动换将 */
  jiang?: string
  /** 手动指定占时（'子'…'亥'）；不传则按时柱地支 */
  shi?: string
  /** 真太阳时偏移（分钟）；正数表示真太阳时早于北京时间 */
  trueSolarOffsetMinutes?: number
  /** 本命：出生年（公历年份）。提供后计算本命干支与行年 */
  birthYear?: number
  /** 性别（行年顺逆：男顺女逆） */
  gender?: 'male' | 'female'
  /** 口径覆盖（一般不用） */
  cfg?: Partial<DlrConfig>
  /** 起课地点（仅存档与 prompt 展示） */
  place?: string
}

/** 四课中的一课 */
export interface DlrKe {
  /** 上神（天盘支） */
  up: string
  /** 下神（天盘支；第一课为日干本身） */
  low: string
  /** 上神所乘天将 */
  jiang: string
  /** 该课的克贼关系（相对于下神） */
  type: '克' | '贼' | '比'
}

/** 三传中的一传 */
export interface DlrChuan {
  /** 地支 */
  zhi: string
  /** 旬遁天干；空亡支为空串（页面显示 〇） */
  dun: string
  /** 是否旬空 */
  kong: boolean
  /** 所乘天将 */
  jiang: string
  /** 六亲（相对日干） */
  liuQin: string
  /** 该传在地盘上的宫位（天盘支所临地盘宫） */
  gong: string
}

/** 天地盘的一个宫 */
export interface DlrGong {
  /** 地盘宫（支） */
  gong: string
  /** 该宫上的天盘支 */
  tian: string
  /** 天盘支所乘天将 */
  jiang: string
}

/** 神煞集合（已定标项，P1 项不臆造） */
export interface DlrShenSha {
  /** 驿马（按日支） */
  yiMa: string
  /** 丁马（旬遁丁所临之支）；该旬无丁时为空串 */
  dingMa: string
  /** 旬空两支 */
  kong: [string, string]
  /** 日支 */
  riZhi: string
}

/** 完整盘面 */
export interface DlrChart {
  /** 公历时间文本 */
  solarText: string
  /** 农历时间文本（含干支） */
  lunarText: string
  /** 四柱（年月日时） */
  pillars: [string, string, string, string]
  /** 日柱 */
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
  /** 天地盘位移 d = 月将序 − 占时序 */
  d: number
  /** 中宫局数 = (占时序 − 月将序) mod 12 + 1 */
  ju: number
  /** 旬首（如「甲子」） */
  xunShou: string
  /** 旬空（两支连写） */
  xunKong: string
  /** 旬遁干：支 → 干（12 支全给，含空亡支的续借干，展示时按 kong 屏蔽） */
  dunGan: Record<string, string>
  /** 四课（课 1→4） */
  siKe: DlrKe[]
  /** 三传（初/中/末） */
  sanChuan: DlrChuan[]
  /** 天地盘十二宫（按地盘 子→亥 顺序，页面自行重排为方盘） */
  pan: DlrGong[]
  /** 地盘宫 → 天盘支 */
  panMap: Record<string, string>
  /** 天盘支 → 天将 */
  jiangMap: Record<string, string>
  /** 宗门细分（如「涉害·见机」） */
  method: string
  /** 课体大类（贼克/比用/涉害/遥克/昴星/别责/八专/伏吟/返吟） */
  keti: string
  /** 神煞 */
  shenSha: DlrShenSha
  /** 本命干支（未提供出生年则为空串） */
  benMing: string
  /** 行年干支（未提供出生年则为空串） */
  xingNian: string
  /** 虚岁（未提供出生年则为 0） */
  xuSui: number
  /** 真太阳时偏移（分钟）；0 表示未换算 */
  trueSolarOffset: number
  /** 起课地点（仅展示） */
  place: string
  /** 引擎版本（口径变更必须升版本，存档靠它复现） */
  engineVersion: string
}

/** 起课表单（页面间传递） */
export interface DlrForm {
  /** 求测人名称（空 = 无名课） */
  name: string
  /** 性别 */
  gender: 'male' | 'female'
  /** 所占之事 */
  matter: string
  /** 占事大类 */
  category: string
  /** 占事小类 */
  subType: string
  /** 起课时刻（ISO 形态 yyyy-MM-ddTHH:mm，公历） */
  date: string
  /** 手动指定月将（空 = 按中气自动） */
  jiang: string
  /** 手动指定占时（空 = 按时柱） */
  shi: string
  /** 本命出生年（公历；0 = 不填） */
  birthYear: number
  /** 起课地点（选填） */
  place?: string
  /** 地点经度（东经为正） */
  longitude?: number
  /** 是否启用真太阳时 */
  trueSolar?: boolean
  /** 分组名 */
  group?: string
  /** 标签 id */
  tagIds?: string[]
  /** 标签名（界面回显） */
  tagNames?: string[]
  /** 备注 */
  remark?: string
}

/** 起课结果（页面间传递） */
export interface DlrResult {
  chart: DlrChart
  form: DlrForm
  /** 草稿档案 id */
  profileId?: string
  /** AI 断课会话 id */
  conversationId?: string
}

/** 档案回看快照 */
export interface DlrReview {
  result: DlrResult
  profileId: string
  saved: boolean
  savedAt?: number
  aiHistory: AiCaseBrief[]
}
