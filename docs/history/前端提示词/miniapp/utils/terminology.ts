import { ref } from 'vue'
import { getTerminology, type TerminologyMap } from '@/api/terminology'
import { getI18n } from '@/i18n'

/**
 * 术数术语的本地查表。
 *
 * <p><b>为什么要单独一层</b>：盘面上的天干、地支、五行、六亲、六神、十神、用神…
 * 都是术数专有词，英文没有公认译名（用神 ≠ useful god，世应 ≠ self/other）。
 * 交给 AI 翻译会前后摇摆，写死在前端又无法运营 —— 所以术语来自服务端词典，
 * 这里只负责取用与兜底。</p>
 *
 * <p><b>兜底策略（两层）</b>：</p>
 * <ol>
 *   <li>词典没拉到（网络失败 / 服务未起）→ 用本地内置的简体词表，
 *       盘面照常显示中文，绝不空白；</li>
 *   <li>词典拉到了但缺某个词 → 回落到本地词表，再回落到传入的原始中文。</li>
 * </ol>
 *
 * <p>词典按语言缓存：切语言时换一份缓存，不必重新请求（除非该语言还没拉过）。</p>
 */

/** 本地兜底词表（简体）。内容与服务端词典一致，只在词典不可用时生效。 */
const FALLBACK: TerminologyMap = {
  // 天干
  'gan.jia': '甲', 'gan.yi': '乙', 'gan.bing': '丙', 'gan.ding': '丁', 'gan.wu': '戊',
  'gan.ji': '己', 'gan.geng': '庚', 'gan.xin': '辛', 'gan.ren': '壬', 'gan.gui': '癸',
  // 地支
  'zhi.zi': '子', 'zhi.chou': '丑', 'zhi.yin': '寅', 'zhi.mao': '卯', 'zhi.chen': '辰',
  'zhi.si': '巳', 'zhi.wu': '午', 'zhi.wei': '未', 'zhi.shen': '申', 'zhi.you': '酉',
  'zhi.xu': '戌', 'zhi.hai': '亥',
  // 五行
  'wuxing.mu': '木', 'wuxing.huo': '火', 'wuxing.tu': '土',
  'wuxing.jin': '金', 'wuxing.shui': '水',
  // 八卦
  'bagua.qian': '乾', 'bagua.dui': '兑', 'bagua.li': '离', 'bagua.zhen': '震',
  'bagua.xun': '巽', 'bagua.kan': '坎', 'bagua.gen': '艮', 'bagua.kun': '坤',
  // 六亲
  'liuqin.fuMu': '父母', 'liuqin.xiongDi': '兄弟', 'liuqin.ziSun': '子孙',
  'liuqin.qiCai': '妻财', 'liuqin.guanGui': '官鬼',
  // 六神
  'liushen.qingLong': '青龙', 'liushen.zhuQue': '朱雀', 'liushen.gouChen': '勾陈',
  'liushen.tengShe': '螣蛇', 'liushen.baiHu': '白虎', 'liushen.xuanWu': '玄武',
  // 十神
  'shishen.biJian': '比肩', 'shishen.jieCai': '劫财', 'shishen.shiShen': '食神',
  'shishen.shangGuan': '伤官', 'shishen.pianCai': '偏财', 'shishen.zhengCai': '正财',
  'shishen.qiSha': '七杀', 'shishen.zhengGuan': '正官', 'shishen.pianYin': '偏印',
  'shishen.zhengYin': '正印',
  // 用神 / 世应 / 旬空
  'zhiwei.yongShen': '用神', 'zhiwei.xianShen': '原神', 'zhiwei.jiShen': '忌神',
  'zhiwei.qiuQing': '仇神', 'shiying.shi': '世爻', 'shiying.ying': '应爻',
  'xunkong.xuHai': '戌亥', 'xunkong.shiYou': '申酉', 'xunkong.wuWei': '午未',
  'xunkong.chenSi': '辰巳', 'xunkong.yinMao': '寅卯',
  // 神煞（六爻盘面「神煞」一行；服务端词典可覆盖）
  'shensha.yiMa': '驿马', 'shensha.taoHua': '桃花',
  'shensha.luShen': '日禄', 'shensha.tianYi': '贵人',
  // 卦名
  'qian.qianWeiTian': '乾为天', 'kun.kunWeiDi': '坤为地', 'zhen.zhenLei': '震为雷',
  'kan.kanShui': '坎为水', 'xun.xunFeng': '巽为风', 'li.liHuo': '离为火',
  'gen.genShan': '艮为山', 'dui.duiZe': '兑为泽',
  // 六十四卦（卦名 code 由上下卦组合而成，与 gua64.ts 的键一致）
  'gua.qian-qian': '乾为天',
  'gua.kun-kun': '坤为地',
  'gua.kan-zhen': '水雷屯',
  'gua.gen-kan': '山水蒙',
  'gua.kan-qian': '水天需',
  'gua.qian-kan': '天水讼',
  'gua.kun-kan': '地水师',
  'gua.kan-kun': '水地比',
  'gua.xun-qian': '风天小畜',
  'gua.qian-dui': '天泽履',
  'gua.kun-qian': '地天泰',
  'gua.qian-kun': '天地否',
  'gua.qian-li': '天火同人',
  'gua.li-qian': '火天大有',
  'gua.kun-gen': '地山谦',
  'gua.zhen-kun': '雷地豫',
  'gua.dui-zhen': '泽雷随',
  'gua.gen-xun': '山风蛊',
  'gua.kun-dui': '地泽临',
  'gua.xun-kun': '风地观',
  'gua.li-zhen': '火雷噬嗑',
  'gua.gen-li': '山火贲',
  'gua.gen-kun': '山地剥',
  'gua.kun-zhen': '地雷复',
  'gua.qian-zhen': '天雷无妄',
  'gua.gen-qian': '山天大畜',
  'gua.gen-zhen': '山雷颐',
  'gua.dui-xun': '泽风大过',
  'gua.kan-kan': '坎为水',
  'gua.li-li': '离为火',
  'gua.dui-gen': '泽山咸',
  'gua.zhen-xun': '雷风恒',
  'gua.qian-gen': '天山遁',
  'gua.zhen-qian': '雷天大壮',
  'gua.li-kun': '火地晋',
  'gua.kun-li': '地火明夷',
  'gua.xun-li': '风火家人',
  'gua.li-dui': '火泽睽',
  'gua.kan-gen': '水山蹇',
  'gua.zhen-kan': '雷水解',
  'gua.gen-dui': '山泽损',
  'gua.xun-zhen': '风雷益',
  'gua.dui-qian': '泽天夬',
  'gua.qian-xun': '天风姤',
  'gua.dui-kun': '泽地萃',
  'gua.kun-xun': '地风升',
  'gua.dui-kan': '泽水困',
  'gua.kan-xun': '水风井',
  'gua.dui-li': '泽火革',
  'gua.li-xun': '火风鼎',
  'gua.zhen-zhen': '震为雷',
  'gua.gen-gen': '艮为山',
  'gua.xun-gen': '风山渐',
  'gua.zhen-dui': '雷泽归妹',
  'gua.zhen-li': '雷火丰',
  'gua.li-gen': '火山旅',
  'gua.xun-xun': '巽为风',
  'gua.dui-dui': '兑为泽',
  'gua.xun-kan': '风水涣',
  'gua.kan-dui': '水泽节',
  'gua.xun-dui': '风泽中孚',
  'gua.zhen-gen': '雷山小过',
  'gua.kan-li': '水火既济',
  'gua.li-kan': '火水未济',
  // 七情
  'qijing.xi': '喜', 'qijing.nu': '怒', 'qijing.you': '忧', 'qijing.si': '思',
  'qijing.bei': '悲', 'qijing.kong': '恐', 'qijing.jing': '惊'
}

/** 已拉取的词典：locale → 映射 */
const cache = new Map<string, TerminologyMap>()

/** 正在进行的请求：同一语言并发调用只发一次 */
const pending = new Map<string, Promise<void>>()

/**
 * 词典版本号：词典就位（或换语言）后 +1。
 *
 * <p><b>为什么需要它</b>：词典是异步拉取的，而盘面渲染时 {@link term} 是<b>同步</b>调用 ——
 * 首屏渲染那一刻词典可能还没到，只能用本地兜底表显示中文；如果没有这个版本号，
 * 词典后到了界面也不会变，用户会一直看到中文的「官鬼 / 白虎」。</p>
 *
 * <p>{@link term} 内部读一次这个 ref，模板里调用 {@link term} 时就建立了依赖，
 * 版本号一变 → 组件重渲染 → 术语换成译文。</p>
 */
const version = ref(0)

/**
 * 当前词典版本号。
 *
 * <p>给不走 {@link term} 的场景用（如首页入口直接算卦名后查表）：
 * 在 computed 里读一次即可建立依赖，词典到位后随全局重渲染。</p>
 */
export function terminologyVersion(): number {
  return version.value
}

/** 当前界面语言 */
function currentLocale(): string {
  const locale = getI18n()?.global.locale.value
  return typeof locale === 'string' ? locale : 'zh-CN'
}

/**
 * 天干 / 地支单字 → 术语键。
 *
 * <p>盘面上显示的是「丙午」这样的两字组合，实际是两个独立术语。
 * 这里给出映射，渲染时拆开查表 —— 英文下要显示成 "Bing Wu" 而不是
 * 一个查不到的 "丙午"。</p>
 */
const GAN_CODES: Record<string, string> = {
  甲: 'gan.jia', 乙: 'gan.yi', 丙: 'gan.bing', 丁: 'gan.ding', 戊: 'gan.wu',
  己: 'gan.ji', 庚: 'gan.geng', 辛: 'gan.xin', 壬: 'gan.ren', 癸: 'gan.gui'
}

const ZHI_CODES: Record<string, string> = {
  子: 'zhi.zi', 丑: 'zhi.chou', 寅: 'zhi.yin', 卯: 'zhi.mao', 辰: 'zhi.chen',
  巳: 'zhi.si', 午: 'zhi.wu', 未: 'zhi.wei', 申: 'zhi.shen', 酉: 'zhi.you',
  戌: 'zhi.xu', 亥: 'zhi.hai'
}

/** 天干术语键（不在表内时返回空） */
export function ganCode(gan: string): string {
  return GAN_CODES[gan] ?? ''
}

/**
 * 六亲中文名 → 术语键。
 *
 * <p>「改占事类型」会重算用神（妻财 ↔ 官鬼），此时只有中文名在手，
 * 用它反查术语键给界面显示。</p>
 */
export function liuQinCodeOf(name: string): string {
  const map: Record<string, string> = {
    父母: 'liuqin.fuMu',
    兄弟: 'liuqin.xiongDi',
    子孙: 'liuqin.ziSun',
    妻财: 'liuqin.qiCai',
    官鬼: 'liuqin.guanGui'
  }
  return map[name] ?? ''
}

/** 地支术语键 */
export function zhiCode(zhi: string): string {
  return ZHI_CODES[zhi] ?? ''
}

/**
 * 干支组合的显示文本。
 *
 * <p>「丙午」拆成两个术语分别查表：英文下是 "Bing Wu"，
 * 查表不到时原样显示「丙午」。</p>
 */
export function ganZhiText(ganZhi: string | undefined): string {
  if (!ganZhi) {
    return ''
  }
  const gan = ganZhi.charAt(0)
  const zhi = ganZhi.charAt(1)
  const ganText = term(GAN_CODES[gan] ?? '', gan)
  const zhiText = term(ZHI_CODES[zhi] ?? '', zhi)
  // 拉丁字母译名（Ren / Xu）之间要留空格，否则 "RenXu" 读不出来；
  // 中文（壬戌）是密排书写，保持原样
  const isAscii = (s: string): boolean => /^[A-Za-z]+$/.test(s)
  return isAscii(ganText) || isAscii(zhiText) ? `${ganText} ${zhiText}` : ganText + zhiText
}

/**
 * 取术语（同步）。
 *
 * <p>不触发网络请求 —— 词典需要提前 {@link loadTerminology} 拉好。
 * 未拉到时用本地兜底表。</p>
 *
 * @param code     术语业务键，如 {@code liuqin.guanGui}
 * @param fallback 兜底原文（通常是盘面算出来的那串中文）
 */
export function term(code: string | undefined, fallback?: string): string {
  if (!code) {
    return fallback ?? ''
  }
  // 读一次版本号：在模板里调用时建立依赖，词典到位后自动重渲染
  version.value
  const locale = currentLocale()
  const map = cache.get(locale)
  if (map && map[code]) {
    return map[code]
  }
  // 该语言还没拉到：退回任意已缓存语言的译文，再退本地表
  for (const value of cache.values()) {
    if (value[code]) {
      return value[code]
    }
  }
  return FALLBACK[code] ?? fallback ?? code
}

/**
 * 批量取术语（同步）。
 *
 * @param codes    术语业务键数组
 * @param fallback 与 codes 等长的兜底原文数组
 */
export function terms(codes: string[], fallback: string[] = []): string[] {
  return codes.map((code, index) => term(code, fallback[index]))
}

/**
 * 拉取并缓存术语包。
 *
 * <p>切语言时调用：拿到新语言的词典后界面上的术语会自动换成新语言
 * （渲染时读的是缓存里的当前语言映射）。</p>
 *
 * @param locale 目标语言；不传用当前界面语言
 */
export async function loadTerminology(locale?: string): Promise<void> {
  const target = locale || currentLocale()
  if (cache.has(target)) {
    return
  }
  const inflight = pending.get(target)
  if (inflight) {
    return inflight
  }
  // 泛型写成 void：调用方只关心「加载完成」，取词走缓存
  const task: Promise<void> = getTerminology(target)
    .then((map) => {
      cache.set(target, map || {})
      // 版本号 +1：盘面等界面上的术语从本地兜底（中文）切成译文
      version.value += 1
    })
    .catch(() => {
      // 词典拉不到不是致命错误：本地兜底表顶上，盘面照常显示中文
      cache.set(target, {})
    })
    .finally(() => {
      pending.delete(target)
    })
  pending.set(target, task)
  return task
}

/** 当前语言是否已有词典（用于判断要不要显示加载态） */
export function hasTerminology(locale?: string): boolean {
  return cache.has(locale || currentLocale())
}
