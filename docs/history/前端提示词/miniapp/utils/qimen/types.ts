/**
 * 奇门（时家阴盘转盘）引擎类型定义。
 *
 * <p>与 {@code utils/bazi/types}、{@code utils/liuyao/types} 同构：引擎输出纯数据，
 * 页面层只做展示，不掺任何排盘逻辑。</p>
 */

/** 排盘输入：公历时刻（+可选真太阳时偏移，口径与八字引擎一致） */
export interface QimenDateInput {
  solar: { year: number; month: number; day: number; hour: number; minute: number }
}

/** 一柱干支 */
export interface QimenPillar {
  gan: string
  zhi: string
}

/** 九宫编号：1 坎 2 坤 3 震 4 巽 5 中 6 乾 7 兑 8 艮 9 离（洛书数） */
export type GongNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** 单宫盘面 */
export interface QimenGong {
  /** 洛书宫号 */
  gong: GongNumber
  /** 宫名，如「坎」「坤」；中宫为「中」 */
  gongName: string
  /** 方位，如「北」「西南」；中宫为「中」 */
  fangwei: string
  /** 本宫九星（值符星随时干宫整体转）；中宫无星（天禽寄坤二宫随天芮） */
  xing?: string
  /** 本宫八门（值使门按数宫法落宫后整体转）；中宫无门 */
  men?: string
  /** 本宫八神（值符落时干宫，阳遁顺布、阴遁逆布）；中宫无神 */
  shen?: string
  /** 地盘干 */
  diGan: string
  /** 天盘干（随星走 = 星来源宫的地盘干）；中宫取地盘干 */
  tianGan: string
  /** 暗干（App 盘面左上小字干；规则待拟合，暂不输出） */
  anGan?: string
  /** 天禽寄宫干（仅坤二宫，显示在天芮左侧；取中宫地盘干） */
  qinGan?: string
  /** 日空标记（本宫地支在日柱旬空内） */
  riKong: boolean
  /** 时空标记（本宫地支在时柱旬空内） */
  shiKong: boolean
  /** 驿马标记（本宫地支为日支驿马） */
  ma: boolean
  /** 空亡圆圈标记「O」（时空） */
  kongMark?: string
  /** 驿马「马」字标记 */
  maMark?: string
  /** 十干克应（天盘干加地盘干）：格局名 + 生克关系，见 GAN_KE_YING */
  keYing?: KeYing
}

/** 十干克应（天盘干 × 地盘干） */
export interface KeYing {
  /** 组合文本，如「乙加辛」 */
  pair: string
  /** 经典格局名（仅收录可考的定名，其余不给，见 constants.GAN_KE_YING 注释） */
  geju?: string
  /** 天盘干 vs 地盘干的五行关系 */
  relation: 'ke' | 'beiKe' | 'sheng' | 'beiSheng' | 'he'
  /** 吉凶倾向：依格局名与生克而定，不引古籍断语原文 */
  luck: 'ji' | 'xiong' | 'ping'
  /**
   * 古籍断语（第二数据源：元亨利贞网，81 条；「甲加X / X加甲」19 组结构不可达）。
   * 以格局名为准、断语为辅。
   */
  duanYu?: string
}

/**
 * 刻家起局单位。
 *
 * 一时辰 12 刻、每刻 10 分钟；刻干支自时干按五鼠遁起子位，逐刻进一位。
 * 注：与古籍「一时八刻、15 分钟一刻」不同 —— 本模块以参考 App 的 12 刻口径为准
 * （案例库 5 例反推验证，见 docs/奇门算法逻辑.md 第 13 节）。
 */
export interface KeInfo {
  /** 刻干支，如「乙酉」 */
  ganZhi: string
  gan: string
  zhi: string
  /** 时辰内第几刻（1-12） */
  index: number
  total: number
}

/** 盘面格局徽章（伏吟 / 反吟 / 星伏星反门伏门反 / 天显 / 五不遇时 等） */export interface QimenBadge {
  key: 'fuyin' | 'fanyin' | 'wubuyu' | 'tianxian' | 'xingfu' | 'xingfan' | 'menfu' | 'menfan'
  text: string
}

/** 完整排盘结果 */
export interface QimenChart {
  /** 起局时间（公历） */
  solarText: string
  /** 农历文本，如「二〇二六年九月十五」 */
  lunarText: string
  /** 四柱 */
  pillars: [QimenPillar, QimenPillar, QimenPillar, QimenPillar]
  /** 阴遁/阳遁 + 局数，如「阴遁五局」 */
  juText: string
  /** 盘式：yin = 时家阴盘（数和定局，缺省）；yang = 时家阳盘·转盘（古典拆补定局） */
  panType?: 'yin' | 'yang'
  /** 定局明细（阳盘拆补时给出，如「拆补 · 己巳符头 · 冬至中元」；手动局时无） */
  dingJuDetail?: string

  /** 起局类型：'shi' 时家（缺省）/ 'ke' 刻家 / 'fen' 分家 */
  jia?: 'shi' | 'ke' | 'fen' | 'nian' | 'ri'

  /**
   * 盘式：undefined = 转盘（缺省）；'fei' = 飞盘。
   *
   * <p>与 {@link panType}（阴盘／阳盘，属定局法维度）是**两条独立的轴**：
   * 飞盘既能配拆补也能配置闰，故不能塞进 panType。</p>
   */
  pan?: 'fei'

  /** 日家专用（八门择日）：流派、日柱、起宫、三吉方 */
  riJia?: { school: 'threeDay' | 'numberSum'; dayGanZhi: string; startGong: number; jiFang: number[] }
  /** 刻家专用：刻干支与第几刻（时家/分家时为 undefined） */
  keInfo?: KeInfo
  /**
   * 分家专用：分干支与第几分（时家/刻家时为 undefined）。
   *
   * 与 keInfo 同构但语义不同：分家的分干支会整根替代时柱参与旬首/空马/徽章/布盘，
   * 而刻家的刻支只用于改数和定局。
   */
  fenInfo?: KeInfo
  /** 真太阳时偏移分钟数（含经度差与均时差）；未启用换算时无 */
  trueSolarOffset?: number
  /** 阴阳遁 */
  dun: 'yin' | 'yang'
  /** 局数 1-9 */
  ju: number
  /** 旬首，如「甲午」 */
  xunShou: string
  /** 旬首仪（六仪），如「辛」 */
  xunShouYi: string
  /** 旬首宫（旬首仪地盘落宫）。**日家无地盘，故为 undefined** */
  xunShouGong?: GongNumber
  /** 时干（年家为年干）地盘落宫。日家为 undefined */
  shiGanGong?: GongNumber
  /** 值符星名，如「天芮」。日家不论星，故为 undefined */
  zhiFuXing?: string
  /** 值使门名，如「死门」。日家只排八门、无值使，故为 undefined */
  zhiShiMen?: string
  /** 值符所在宫（= 时干宫）。日家为 undefined */
  zhiFuGong?: GongNumber
  /** 值使门落宫。日家为 undefined */
  zhiShiGong?: GongNumber
  /** 九宫盘面，按宫号 1-9 排列 */
  gongs: QimenGong[]
  /** 徽章（五不遇时 / 伏吟 / 反吟） */
  badges: QimenBadge[]
  /** 日空（两个地支），如「戌亥」 */
  riKong: string
  /** 时空（两个地支），如「辰巳」 */
  shiKong: string
  /** 日马（日支驿马地支） */
  riMa: string
  /** 时马（时支驿马地支） */
  shiMa: string
  /** 日干 */
  riGan: string
  /** 时干 */
  shiGan: string
}
