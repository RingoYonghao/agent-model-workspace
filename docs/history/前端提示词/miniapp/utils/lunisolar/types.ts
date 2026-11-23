/**
 * 八字模块类型定义。
 *
 * <p><b>扩展性约定</b>：本目录（{@code utils/bazi/} + {@code components/bazi/} + {@code pages/bazi/}）
 * 是自成一体的功能模块，与首页菜单只通过「{@code contentType=route} + {@code contentRef}」这一条弱耦合连接。
 * 后续往八字里加内容（大运、流年、合婚……）只在本目录内扩展，不动其它模块。</p>
 *
 * <p><b>两层数据结构的边界（很重要）</b>：</p>
 * <ul>
 *   <li>{@link BaziChart}：基础盘，只含四柱与农历描述 —— 体积小，可进 url query、可进本地存储；</li>
 *   <li>{@link BaziDetail}：盘面详情，含藏干/十神/大运/流年/神煞 —— 序列化后 20~30KB，
 *       <b>只能写 {@code output_data}（jsonb）</b>，绝不能塞进 url。</li>
 * </ul>
 */

/** 性别 */
export type Gender = 'male' | 'female'

/** 五行 */
export type WuXing = '木' | '火' | '土' | '金' | '水'

/** 起盘输入：公历或农历二选一（calendar 层统一归一为公历） */
export interface BaziDateInput {
  /** 阳历 */
  solar?: { year: number; month: number; day: number; hour: number; minute: number }
  /** 阴历（不带闰月标记时按当年是否闰该月处理） */
  lunar?: { year: number; month: number; day: number; hour: number; minute: number; leap?: boolean }
  /**
   * 出生地时区的 UTC 偏移（分钟，东八区 = 480）。
   *
   * <p><b>不参与排盘</b>，只用于两件事：把输入的「当地标准时间」换算成 UTC 时间戳
   * （档案的 event_time），以及真太阳时的标准子午线基准。
   * 缺省视为东八区，兼容加这个字段之前存下的档案。</p>
   */
  utcOffsetMin?: number
  /**
   * 出生地 IANA 时区 ID（如 `America/New_York`）。
   *
   * <p>比偏移更完整：偏移无法区分「美东（有夏令时）」与「利马（无夏令时）」，
   * 也拿不到历史规则（中国 1986–1991 有夏令时）。缺省视为 `Asia/Shanghai`。</p>
   */
  tzId?: string
  /**
   * 出生地当时是否处于夏令时。
   *
   * <p>只影响「墙钟时间 → UTC」的换算；真太阳时子午线必须用标准偏移，不含这一项。</p>
   */
  dst?: boolean
}

/** 一柱：天干 + 地支 */
export interface Pillar {
  /** 天干，如「己」 */
  gan: string
  /** 地支，如「酉」 */
  zhi: string
}

/** 排盘结果（基础盘，可进 url） */
export interface BaziChart {
  /** 四柱，依次为 年 / 月 / 日 / 时 */
  pillars: [Pillar, Pillar, Pillar, Pillar]
  /** 干支纪年，如「丙午」 */
  yearGanZhi: string
  /** 生肖，如「马」 */
  animal: string
  /** 农历描述，如「一九六九年冬月廿四」 */
  lunarText: string
  /** 农历年份干支描述 */
  lunarYearText: string
  /** 时辰描述，如「辰时」 */
  zhiShiText: string
  /** 归一化后的公历时间（含真太阳时提示位，暂不换算） */
  solar: { year: number; month: number; day: number; hour: number; minute: number }
}

/* ==================== 盘面详情（BaziDetail） ==================== */

/** 藏干：一个地支里所藏天干及其十神 */
export interface HideGanItem {
  /** 藏干，如「丙」 */
  gan: string
  /** 该藏干相对日主的十神，如「偏财」 */
  shiShen: string
}

/** 盘面中的一柱（年/月/日/时，或追加的大运/流年列） */
export interface PillarDetail {
  /** 列名：年柱 / 月柱 / 日柱 / 时柱 / 大运 / 流年 */
  label: string
  /** 天干 */
  gan: string
  /** 地支 */
  zhi: string
  /** 天干五行（用于着色，主题层据此取 --wx-* 变量） */
  ganWuXing: WuXing
  /** 地支五行 */
  zhiWuXing: WuXing
  /** 天干十神（日柱为「日主」） */
  shiShenGan: string
  /** 藏干与藏干十神，按本气/中气/余气顺序 */
  hideGan: HideGanItem[]
  /** 纳音，如「白蜡金」 */
  naYin: string
  /** 星运（该柱天干在本柱地支的十二长生状态），如「绝」 */
  diShi: string
  /** 自坐（日干在本柱地支的十二长生状态），如「帝旺」 */
  ziZuo: string
  /** 空亡，如「申酉」 */
  xunKong: string
  /** 该柱命中的神煞名 */
  shenSha: string[]
}

/**
 * 盘面列：四柱 + 可追加的大运/流年列。
 *
 * <p>{@code compact=true} 的列（大运、流年）只渲染干支与主星，
 * 藏气/纳音/星运等行显示为「—」，避免误读成"该柱没有藏干"。</p>
 */
export type ChartColumn = PillarDetail & {
  /** 简列：仅干支 + 主星（大运/流年列） */
  compact?: boolean
}

/** 一步大运 */
export interface DaYunItem {
  /** 序号（1 起，0 为起运前占位，已过滤） */
  index: number
  /** 干支，如「癸巳」 */
  ganZhi: string
  /** 起始公历年 */
  startYear: number
  /** 结束公历年 */
  endYear: number
  /** 起始虚岁 */
  startAge: number
  /** 结束虚岁 */
  endAge: number
  /** 该步大运旬空 */
  xunKong: string
  /** 该步大运内的流年（按需生成，默认 10 条） */
  liuNian: LiuNianItem[]
  /** 该步大运内的小运 */
  xiaoYun: XiaoYunItem[]
}

/** 一个流年 */
export interface LiuNianItem {
  year: number
  age: number
  ganZhi: string
  /** 该流年干支相对日主的十神（天干） */
  shiShenGan: string
}

/** 一个小运 */
export interface XiaoYunItem {
  year: number
  age: number
  ganZhi: string
}

/**
 * 流月。
 *
 * <p>12 个/年，体积可控，但仍<b>不进 {@code output_data} 快照</b>：
 * 10 步大运 × 10 流年 × 12 月 = 1200 条，会把存档从 30KB 推到 130KB+。
 * 选中某流年时现算即可（毫秒级）。</p>
 */
export interface LiuYueItem {
  /** 序号：0=正月（寅月） */
  index: number
  /** 月名：正月 / 二月 … 腊月 */
  label: string
  /** 月柱干支，如「庚寅」 */
  ganZhi: string
  /** 月干相对日主的十神 */
  shiShenGan: string
  /** 交节时刻（本节开始） */
  startTime: string
  /** 下一节时刻（本节结束） */
  endTime: string
}

/** 流日 */
export interface LiuRiItem {
  /** 公历日期，如「2026-03-01」 */
  date: string
  /** 日柱干支 */
  ganZhi: string
  /** 日干相对日主的十神 */
  shiShenGan: string
}

/** 流时 */
export interface LiuShiItem {
  /** 时辰序号：0=子时 */
  index: number
  /** 时辰名，如「午时」 */
  label: string
  /** 时柱干支 */
  ganZhi: string
  /** 时干相对日主的十神 */
  shiShenGan: string
}

/** 起运信息 */
export interface YunStart {
  /** 出生后经过的年数 */
  years: number
  /** 出生后经过的月数 */
  months: number
  /** 出生后经过的天数 */
  days: number
  /** 出生后经过的小时数 */
  hours: number
  /** 顺排（阳年男 / 阴年女）为 true */
  forward: boolean
  /** 交运公历时刻，如「2005-08-28 11:45」 */
  startDate: string
  /** 展示文案：只到「年+月」，天级各派换算不同，不做承诺 */
  text: string
}

/** 大运整体 */
export interface YunDetail {
  start: YunStart
  daYun: DaYunItem[]
}

/** 节气项 */
export interface JieQiItem {
  /** 节气名，如「立春」 */
  name: string
  /** 交节时刻，如「2001-02-04 02:28」 */
  time: string
}

/** 人元司令（月令用事藏干） */
export interface RenYuanSiLing {
  /** 当令藏干，如「丙」 */
  gan: string
  /** 该藏干当令天数（区间描述用文字，避免天级争议） */
  days: number
  /** 距上一个节气已过天数 */
  passedDays: number
}

/** 真太阳时应用情况 */
export interface TrueSolarInfo {
  /** 是否已参与排盘 */
  applied: boolean
  /** 偏移分钟数（东经修正 + 均时差），正数为提前 */
  offsetMinutes: number
  /** 排盘实际使用的北京时间 */
  usedSolar: string
}

/** 盘面详情（体积大，只进 output_data / 本地存储，不进 url） */
export interface BaziDetail {
  /** 算法版本：口径变化时递增，老档案可据此判断是否需要重算 */
  engineVersion: string
  /** 晚子时口径：1=23 点后日柱算次日；2=算当日 */
  sect: number
  /** 真太阳时应用情况 */
  trueSolar: TrueSolarInfo
  /** 四柱详情 */
  pillars: PillarDetail[]
  /** 胎元 */
  taiYuan: string
  /** 命宫 */
  mingGong: string
  /** 身宫 */
  shenGong: string
  /** 起运与大运 */
  yun: YunDetail
  /** 当年（排盘年）24 节气 */
  jieQi: JieQiItem[]
  /** 人元司令；无法判定时为 null */
  renYuanSiLing: RenYuanSiLing | null
}

/** 命例（保存到命例库的记录） */
export interface BaziProfile {
  /** 本地生成的 id */
  id: string
  /** 称呼 */
  name: string
  gender: Gender
  /** 分组（家人 / 朋友 / 客户……，自由文本） */
  group: string
  /** 标签备注 */
  remark: string
  /** 出生地（仅记录，暂不参与真太阳时换算） */
  birthPlace: string
  /** 输入的原始日期（保留用户视角：可能来自农历） */
  input: BaziDateInput
  /** 排盘结果快照 */
  chart: BaziChart
  /** 创建时间（毫秒） */
  createdAt: number
}

/** 起盘方式注册表项 —— 新增起盘方式（拍照识别、从八字库选人……）时往数组里加一项即可 */
export interface BaziMethod {
  key: 'input' | 'calendar' | 'pillars' | 'voice' | string
  /**
   * tab 文案的 i18n key（界面用 t(labelKey) 取）。
   *
   * <p>为什么不让常量表直接放译文：常量表是纯数据（不依赖运行时），
   * 而语言随时可切 —— 文案必须留在语言包里。</p>
   */
  labelKey: string
  /** 角标「新」等的 i18n key；可空 */
  badgeKey?: string
}

/**
 * 四柱反查条件。
 *
 * <p>只传需要参与匹配的柱：缺省表示「该柱不限」。实际使用时四柱总是齐全
 * （界面上的四柱始终有值），缺省能力留给「只想找某个日柱」的扩展场景。</p>
 */
export interface FourPillarsQuery {
  year?: Pillar
  month?: Pillar
  day?: Pillar
  time?: Pillar
}

/** 四柱反查命中的一天 */
export interface PillarMatch {
  /** 公历日期 + 该时辰的代表小时（子时取 0 点，见 almanac.hourOfZhi） */
  solar: { year: number; month: number; day: number; hour: number }
  /** 该日该时的排盘结果（列表直接用于展示农历 / 时辰） */
  chart: BaziChart
  /** 历史年号，如「[清] 高宗 乾隆五十四年」；无对应年号为空串 */
  eraText: string
}

/** 排盘算法提供者 —— 未来后端精确排盘（真太阳时 / 节气精确到分）上线时，实现同一个接口替换本地实现 */
export interface PaiPanProvider {
  /** 由日期输入排盘（{@code sect} 为晚子时口径，默认取 engine/version 的 DEFAULT_SECT） */
  paipan(input: BaziDateInput, options?: { sect?: number }): BaziChart
  /**
   * 四柱反查：找出历史上四柱完全相同的日期，供「四柱」模式列表。
   *
   * <p><b>必须与起盘用同一套晚子时口径</b>：反查出的日期会回到卡片上起盘，
   * 若反查按「23 点后算次日」、起盘按「算当日」，同一组四柱会排不出一样的结果。</p>
   *
   * <p>返回按公历时间<b>降序</b>（近 → 远），最多 {@code limit} 条；
   * 四柱组合不合法（如「甲丑」）时返回空数组。</p>
   *
   * @param options.sect 晚子时口径，默认取 {@code DEFAULT_SECT}（1=23 点后算次日）
   */
  matchByPillars(
    query: FourPillarsQuery,
    limit: number,
    options?: { sect?: number }
  ): PillarMatch[]
}
