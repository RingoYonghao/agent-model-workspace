/**
 * 六爻类型定义。
 *
 * <p>与八字的 {@code utils/bazi/types.ts} 平级，但<b>不 import 它的任何东西</b> ——
 * 两个引擎各自独立，改一个不该让另一个的编译失败。</p>
 */

/** 一爻的四种状态：老阴 / 少阳 / 少阴 / 老阳（前两者为动爻） */
export type YaoState = 0 | 1 | 2 | 3

/** 爻的枚举值（与界面选项顺序一致） */
export const YAO = {
  /** 老阴：交，阴而动，阳化 */
  LAO_YIN: 0 as YaoState,
  /** 少阳：单，阳而静 */
  SHAO_YANG: 1 as YaoState,
  /** 少阴：拆，阴而静 */
  SHAO_YIN: 2 as YaoState,
  /** 老阳：重，阳而动，阴化 */
  LAO_YANG: 3 as YaoState
} as const

/** 该爻是否为动爻（老阴、老阳会变） */
export function isMoving(yao: YaoState): boolean {
  return yao === YAO.LAO_YIN || yao === YAO.LAO_YANG
}

/** 该爻的阴阳（动爻取本卦的阴阳） */
export function isYang(yao: YaoState): boolean {
  return yao === YAO.SHAO_YANG || yao === YAO.LAO_YANG
}

/** 起卦方式（与 archive_profile.input_method 的编码一致） */
export type QiGuaMethod = 'manual' | 'time' | 'coins' | 'number' | 'daily'

/** 装卦后的一行（对应盘面上从初爻到上爻的一行） */
export interface GuaRow {
  /** 爻位：1=初爻 … 6=上爻 */
  position: number
  /** 爻位名：初爻 / 二爻 / 三爻 / 四爻 / 五爻 / 上爻 */
  positionName: string
  /** 本卦该爻的纳甲干支 */
  benGanZhi: string
  /** 本卦该爻的六亲 */
  benLiuQin: string
  /**
   * 本卦该爻的六亲术语键（{@code liuqin.guanGui} 等）。
   *
   * <p>与 {@link benLiuQin} 并存：中文是算出来的权威值，术语键是给界面按语言显示用的
   * （见 {@code utils/terminology.ts}）。两者并存而不是二选一 ——
   * 提示词（发给 AI 的盘面）仍用中文，界面显示用译文。</p>
   */
  benLiuQinCode?: string
  /** 本卦该爻的五行（纳甲地支的五行） */
  benWuXing: string
  /** 本卦该爻的六神 */
  liuShen: string
  /** 本卦该爻的六神术语键（{@code liushen.baiHu} 等） */
  liuShenCode?: string
  /** 是否动爻 */
  moving: boolean
  /** 变卦该爻的纳甲干支（动爻才有） */
  bianGanZhi?: string
  /** 变卦该爻的六亲（动爻才有） */
  bianLiuQin?: string
  /** 变卦该爻的六亲术语键（动爻才有） */
  bianLiuQinCode?: string
  /** 变卦该爻是否世爻（变卦的世应，静爻也有 —— 变卦是一整个卦） */
  bianShi?: boolean
  /** 变卦该爻是否应爻 */
  bianYing?: boolean
  /**
   * 伏神（本卦缺该六亲时才有）。
   *
   * <p>取本宫首卦（八纯卦）中同六亲所在爻位的纳甲与六亲 ——
   * 站点「元亨利贞」的盘面把伏神排在本卦六亲左侧，断卦时「用神不上卦看伏神」全靠它。</p>
   */
  fuShen?: string
  /** 伏神六亲（中文） */
  fuShenLiuQin?: string
  /** 伏神六亲术语键 */
  fuShenLiuQinCode?: string
  /** 伏神纳甲干支，如「戊午」 */
  fuShenGanZhi?: string
  /** 伏神地支五行 */
  fuShenWuXing?: string
  /** 该爻地支是否冲月建（月破） */
  yuePo?: boolean
  /** 是否世爻 */
  shi: boolean
  /** 是否应爻 */
  ying: boolean
}

/** 完整的排盘结果 */
export interface LiuYaoChart {
  /** 本卦名，如「水地比」 */
  benGuaName: string
  /** 本卦名词条键（gua.qian-kun 等），供界面按语言显示 */
  benGuaCode?: string
  /** 本卦卦象符号（六爻阴阳，自下而上） */
  benGuaSymbol: string
  /** 变卦名（有动爻才有） */
  bianGuaName?: string
  /** 变卦名词条键（gua.qian-kun 等） */
  bianGuaCode?: string
  /** 变卦卦象符号 */
  bianGuaSymbol?: string
  /** 互卦名（有动爻才有） */
  huGuaName?: string
  /** 互卦名词条键（gua.qian-kun 等） */
  huGuaCode?: string
  /** 世爻爻位（1-6） */
  shiPosition: number
  /** 应爻爻位（1-6） */
  yingPosition: number
  /** 六亲（本宫五行） */
  gongWuXing: string
  /** 用神（按占事类型取，见 pickYongShen） */
  yongShen?: string
  /** 用神术语键（liuqin.guanGui 等），供界面按语言显示 */
  yongShenCode?: string
  /** 日建干支（如「辛未」）。
   *
   * <p>六神与旬空都由它决定。放在盘面上而不是让调用方自己再算一次 ——
   * 两处各算一遍，格式稍有出入就会出现「六神按辛日起、旬空按别日算」的错位。</p>
   */
  dayGanZhi: string
  /** 年柱干支（**可选**：老快照没有该字段，界面缺几行不报错） */
  gzYear?: string
  /** 月柱干支（月建） */
  gzMonth?: string
  /** 时柱干支 */
  gzHour?: string
  /** 月建地支（单独存一份：月破判定与界面展示都要用，不想每次都切字符串） */
  monthZhi?: string
  /** 农历日期文本（如「乙巳年 三月初五 午时」） */
  lunarText?: string
  /** 本卦所属八宫（键：qian/dui/…）；`gongWuXing` 已是宫五行 */
  benGong?: string
  /** 本卦宫名（如「坎」） */
  benGongName?: string
  /** 变卦所属八宫 */
  bianGong?: string
  /** 变卦宫名 */
  bianGongName?: string
  /** 变卦宫五行 */
  bianGongWuXing?: string
  /** 变卦世爻位（1-6）；变卦是完整的一卦，世应与本卦无关 */
  bianShiPosition?: number
  /** 变卦应爻位 */
  bianYingPosition?: number
  /**
   * 卦身（部分盘无卦身 → 空串）。
   *
   * <p>起法：**阳世从子起、阴世从午起，顺数至世爻位**（世在几爻就数几位）。
   * 已与元亨利贞新版盘面的「(卦身：X)」逐盘对拍 100/100 一致。</p>
   */
  guaShen?: string
  /**
   * 卦格：`chong`=六冲、`he`=六合、空=都不是。
   *
   * <p>判据 = 初四 / 二五 / 三上 三对地支**全冲**为六冲、**全合**为六合。
   * 这样推导出来恰好是典籍的 10 冲 + 8 合（冲＝八纯卦＋天雷无妄＋雷天大壮；
   * 合＝否、泰、复、豫、节、困、贲、旅），不需要另维护 18 卦表。</p>
   */
  guaGe?: 'chong' | 'he' | ''
  /**
   * 神煞（按日干支推，返回各类神煞**所临地支**）。
   *
   * <p>口径：驿马/桃花按**日支三合局**，日禄/贵人按**日干** —— 这是六爻排盘通行做法。
   * 各家神煞表分歧大，界面需同时给出这句口径说明，避免"和某某站对不上"的误解。</p>
   */
  shenSha?: Array<{ key: string; name: string; zhi: string[] }>
  /** 旬空（日建旬中空亡的两个地支） */
  xunKong: string
  /** 装卦行（初爻在前，界面自上而下展示时反转） */
  rows: GuaRow[]
}
