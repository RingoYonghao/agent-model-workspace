/**
 * 奇门排盘引擎（时家转盘）。
 *
 * <p><b>纯函数、零 UI 依赖</b>：历法（四柱/农历/节气）复用公共能力
 * {@code utils/bazi/engine/pillars}（解耦架构中登记的共享历法）；本文件只含奇门规则。</p>
 *
 * <h2>布盘规则（53 张案例全量回归定案，docs/_qm_work/）</h2>
 * <ol>
 *   <li><b>地盘</b>：戊落局数宫，阳遁顺飞、阴遁逆飞（宫号 ±1 mod 9）。</li>
 *   <li><b>九星</b>：值符星（旬首宫本星）随时干宫转——九星整体沿转盘环顺移
 *       stepST = 时干宫 → 由旬首宫起算的环上步数；即星现在所在宫 = 本宫环上顺移
 *       stepST。天盘干随星走：天盘干(宫X) = 星来源宫的地盘干。</li>
 *   <li><b>八门</b>：值使门（旬首宫本门）按「数宫法」落宫——自旬首宫起，按时辰
 *       距旬首的时序数，阳遁宫号递增、阴遁递减（中间遇 5 照数，落 5 寄坤二）；
 *       八门整体沿环移 doorShift = 本宫 → 落宫 的环上步数。</li>
 *   <li><b>八神</b>：值符落时干宫，阳遁顺布、阴遁逆布。</li>
 *   <li><b>中宫寄坤二</b>：时干/旬首仪落中五宫时按坤二宫参与转盘；天禽寄天芮，
 *       携带中宫地盘干（qinGan）随芮走。</li>
 *   <li><b>时干为甲</b>：以旬首仪代替（甲时即星门皆伏吟）。</li>
 *   <li><b>徽章</b>：星移 0/4、门移 0/4 → 伏吟/反吟（两者不一致时分别标
 *       星伏/星反/门伏/门反）；时干甲 → 天显；时干克日干 → 五不遇时。</li>
 *   <li><b>标记</b>：O = 日空落宫、马 = 日马落宫（与 App 显示一致）。</li>
 * </ol>
 *
 * <h2>定局（按盘式分立，当前实现：时家阴盘转盘）</h2>
 * <p>局数 = (年支序 + 农历月数 + 农历日数 + 时支序) mod 9，余 0 取 9。已用 15 张
 * 时家阴盘案例（docs/_qm_work/cases.jsonl #64-#78）全量回归。拆补/置闰/茅山/分家
 * 等盘式定局口径不同（茅山、分家见案例 #79-#98），布盘规则与本文一致。</p>
 *
 * <p><b>待拟合</b>：暗干（App 盘面每宫左上小字干，16 例尚无一致公式，暂不输出）。</p>
 */

import { buildPillars } from '@/utils/lunisolar/engine/pillars'
import type { Solar } from 'lunar-typescript'
import type { KeInfo, QimenChart, QimenDateInput, QimenGong, QimenPillar } from './types'
import { keYingOf } from './keYing'
// 飞盘是独立布盘体系，实现放在 ./feipan（本文件只在 paiPan 里按 opts.pan 分派，
// 转盘路径一行未动）。共用基元（地盘/旬首/干支序/反查落宫）已抽到 ./base，
// 依赖方向单向：engine → feipan → base、engine → base（避免循环 chunk 警告）。
import { layoutFeiPan } from './feipan'
import { diPan, gongOfGan, jiaZiIdx, maOf, xunShouOf } from './base'
import { anGanOf } from './anggan'
// 对外保持原导出面（index.ts 仍从 ./engine 取这几个），调用方无需改动
export { diPan, maOf, xunShouOf } from './base'
import {
  FEN_JU_YANG, FEN_JU_YIN,
  GAN, GONGS, GONG_FANGWEI, GONG_NAME, GONG_ZHI, JIEQI_JU_YANG, JIEQI_JU_YIN,
  MEN_CYCLE, MEN_HOME, MEN_ORDER, RI_GONG_ORDER, RING, SHEN_ORDER, XING_HOME, XUN_KONG,
  XUN_SHOU_YI, ZHI
} from './constants'

/** 洛书宫在转盘环上的下标 */
function ringIdx(gong: number): number {
  const i = RING.indexOf(gong)
  if (i < 0) {
    throw new Error(`宫 ${gong} 不在转盘环上`)
  }
  return i
}

/** 支序下标（子=0 … 亥=11） */
function zhiIdx(zhi: string): number {
  const i = ZHI.indexOf(zhi as (typeof ZHI)[number])
  if (i < 0) {
    throw new Error(`未知地支：${zhi}`)
  }
  return i
}

/** 六十甲子序（甲子=0 … 癸亥=59） */

/** 柱所在旬首（甲子/甲戌/甲申/甲午/甲辰/甲寅） */

/** 地支驿马（实现见 ./base） */

/**
 * 时家阴盘定局（文献口径 + 15 案例回归）：
 *
 * 局数 = (年支序 + 农历月数 + 农历日数 + 时支序) mod 9，余 0 取 9。
 * 地支序：子1丑2…亥12；月/日取农历数字（如九月十五 = 9 + 15）。
 *
 * @returns 局数 1-9
 */
export function dingJu(pillars: readonly QimenPillar[], lunarMonth: number, lunarDay: number): number {
  const sum = zhiIdx(pillars[0].zhi) + 1 + Math.abs(lunarMonth) + lunarDay + zhiIdx(pillars[3].zhi) + 1
  const n = sum % 9
  return n === 0 ? 9 : n
}

/** 阴阳遁：冬至→夏至为阳遁，夏至→冬至为阴遁（与阳盘一致） */
export function dunOf(prevJieQiName: string): 'yin' | 'yang' {
  const yinQi = ['夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪']
  return yinQi.includes(prevJieQiName) ? 'yin' : 'yang'
}

/** 五鼠遁：时干 → 子位天干（甲己甲、乙庚丙、丙辛戊、丁壬庚、戊癸壬） */
const ZI_GAN = [0, 2, 4, 6, 8, 0, 2, 4, 6, 8]

/**
 * 刻干支（刻家口径）。
 *
 * 「从时上起分，用五鼠遁」：以**时干**按五鼠遁取子位干支为第 1 刻，每刻进一位；
 * 一时辰 12 刻、每刻 10 分钟。与古籍「一时八刻、15 分钟一刻」不同 ——
 * 本项目以参考 App 的 12 刻口径为准（案例库 5 例反推，215 项断言 0 失败）。
 *
 * @param hourGan 时柱天干（刻干支的推进基准）
 * @param hourZhi 时柱地支（用于定位时辰起点）
 * @param hour/minute 起局时刻（已含真太阳时偏移）
 */
export function keGanZhiOf(
  hourGan: string,
  hourZhi: string,
  hour: number,
  minute: number
): KeInfo {
  const hGanIdx = (GAN as readonly string[]).indexOf(hourGan)
  const hZhiIdx = (ZHI as readonly string[]).indexOf(hourZhi)
  const startHour = (hZhiIdx * 2 + 23) % 24
  let minutesIn = (((hour - startHour + 24) % 24) * 60) + minute
  if (minutesIn > 120) {
    minutesIn -= 1440 // 子时跨日保护
  }
  const index = Math.floor(minutesIn / 10) + 1
  const idx = (((ZI_GAN[hGanIdx] ?? 0) * 6) + index - 1) % 60
  return {
    ganZhi: `${GAN[idx % 10]}${ZHI[idx % 12]}`,
    gan: GAN[idx % 10],
    zhi: ZHI[idx % 12],
    index,
    total: 12
  }
}

/**
 * 刻家定局：数和法把「时支」换成「刻支」，再按遁向偏移一宫 ——
 * 阳遁退一宫（数和 1 → 9）、阴遁进一宫（数和 9 → 1）。
 * 案例库 5 例验证（局 + 旬首 + 九宫逐宫），见 docs/奇门算法逻辑.md 第 13 节。
 */
export function dingJuKe(
  pillars: readonly QimenPillar[],
  lunarMonth: number,
  lunarDay: number,
  keZhi: string,
  dun: 'yin' | 'yang'
): number {
  const sum =
    zhiIdx(pillars[0].zhi) + 1 + Math.abs(lunarMonth) + lunarDay + (ZHI as readonly string[]).indexOf(keZhi) + 1
  const base = sum % 9 === 0 ? 9 : sum % 9
  return dun === 'yang' ? (base === 1 ? 9 : base - 1) : base === 9 ? 1 : base + 1
}

/** 阳盘·拆补法定局结果 */
export interface ChaiBuInfo {
  dun: 'yin' | 'yang'
  ju: number
  /** 符头干支（甲/己日） */
  fuTou: string
  /** 起局时刻所处节气（精确到分，与第二数据源元亨利贞网口径一致） */
  jieQi: string
  /** 三元（0 上 / 1 中 / 2 下），由符头支定：子午卯酉上、寅申巳亥中、辰戌丑未下 */
  yuan: 0 | 1 | 2
}

/**
 * 阳盘·拆补法定局（古典口径，已与第二数据源元亨利贞网逐宫对拍）。
 *
 * 1. 符头 = 距日柱最近的上一个甲/己日（含当日）；每元 5 天。
 * 2. 元由符头支定：子午卯酉 = 上元、寅申巳亥 = 中元、辰戌丑未 = 下元。
 * 3. 节气取**起局时刻**所处节气，精确到分（不是符头日）。
 *    这一点是 2026-10-25 与元亨利贞网对拍时定位并修正的：
 *    原实现对 `getPrevJieQi(true)` 的结果又按符头日回溯，等于「用符头日找节气」，
 *    在节气当日、交节时刻前后会取到上一个节气，导致局数偏差 1 局。
 * 4. 局数查节气三元局数表（constants.JIEQI_JU_YANG / JIEQI_JU_YIN）；
 *    阴阳遁随节气（冬至后阳、夏至后阴）。
 *
 * <p><b>口径依据</b>：本实现已用元亨利贞网（p.china95.com）作为**第二数据源**
 * 做随机样本交叉验证，逐宫（星/门/神/天盘干/地盘干）一致。
 * 详见 `docs/奇门算法逻辑.md` 第 3.2 节与 `scripts/check-qimen-vs-china95.mjs`。</p>
 *
 * @param pillars 四柱（只需日柱）
 * @param solar 起局时刻 Solar 实例（节气按此刻判断）
 */
export function dingJuChaiBuFrom(pillars: readonly QimenPillar[], solar: Solar): ChaiBuInfo {
  const dayJiaZi = jiaZiIdx(pillars[2].gan, pillars[2].zhi)
  let back = 0
  let ftIdx = dayJiaZi
  while (back < 10) {
    ftIdx = ((dayJiaZi - back) % 60 + 60) % 60
    if (ftIdx % 10 === 0 || ftIdx % 10 === 5) {
      break // 甲日（…0）或己日（…5）
    }
    back++
  }
  const fuTou = `${GAN[ftIdx % 10]}${ZHI[ftIdx % 12]}`
  const ftZhi = ZHI[ftIdx % 12]
  const yuan: 0 | 1 | 2 = '子午卯酉'.includes(ftZhi) ? 0 : '寅申巳亥'.includes(ftZhi) ? 1 : 2
  const jieQi = currentJieQiName(solar)
  const yangTab = JIEQI_JU_YANG[jieQi]
  const tab = yangTab ?? JIEQI_JU_YIN[jieQi]
  if (!tab) {
    throw new Error(`未知节气：${jieQi}`)
  }
  return { dun: yangTab ? 'yang' : 'yin', ju: tab[yuan], fuTou, jieQi, yuan }
}

/** 节气名（含大写键名映射，供精确比较用） */
const JIEQI_NAME_ALIAS: Record<string, string> = {
  DONG_ZHI: '冬至', XIAO_HAN: '小寒', DA_HAN: '大寒', LI_CHUN: '立春',
  YU_SHUI: '雨水', JING_ZHE: '惊蛰', CHUN_FEN: '春分', QING_MING: '清明',
  GU_YU: '谷雨', LI_XIA: '立夏', XIAO_MAN: '小满', MANG_ZHONG: '芒种',
  XIA_ZHI: '夏至', XIAO_SHU: '小暑', DA_SHU: '大暑', LI_QIU: '立秋',
  CHU_SHU: '处暑', BAI_LU: '白露', QIU_FEN: '秋分', HAN_LU: '寒露',
  SHUANG_JIANG: '霜降', LI_DONG: '立冬', XIAO_XUE: '小雪', DA_XUE: '大雪'
}

/**
 * 求起局**时刻**所处节气（精确到分）。
 *
 * <p>不能用 `lunar.getPrevJieQi(true)`：那是**按日**判定，交节当日不到交节时刻
 * 也会算作已交节。例如 2025-12-21 06:40（冬至 23:03 才到），按日会取到「冬至」，
 * 但按时刻应为「大雪」。节气差一个 → 三元局数整体偏一局。
 * 该差异由元亨利贞网交叉验证定位（见 scripts/check-qimen-vs-china95.mjs）。</p>
 */
export function currentJieQiName(solar: Solar): string {
  return currentJieQi(solar).name
}

/**
 * 取「≤ 此刻」的最近节气，同时给出**交节时刻**（茅山法按交节后经过的天数定元，必须用时刻）。
 */
export function currentJieQi(solar: Solar): { name: string; start: Solar } {
  const table = solar.getLunar().getJieQiTable()
  const now = solar.getYear() * 1e8 + solar.getMonth() * 1e6 + solar.getDay() * 1e4 + solar.getHour() * 100 + solar.getMinute()
  let best: { name: string; start: Solar; key: number } | null = null
  for (const key of Object.keys(table)) {
    const s = table[key]
    const stamp =
      s.getYear() * 1e8 + s.getMonth() * 1e6 + s.getDay() * 1e4 + s.getHour() * 100 + s.getMinute()
    if (stamp > now) continue
    if (!best || stamp > best.key) {
      best = { name: JIEQI_NAME_ALIAS[key] ?? key, start: s, key: stamp }
    }
  }
  if (!best) {
    const prev = solar.getLunar().getPrevJieQi(true)
    return { name: prev.getName(), start: prev.getSolar() }
  }
  return { name: best.name, start: best.start }
}

/** 茅山法定局结果 */
export interface MaoShanInfo {
  dun: 'yin' | 'yang'
  ju: number
  /** 所用节气（交节后即用该节气） */
  jieQi: string
  /** 三元（0 上 / 1 中 / 2 下）—— 按交节后经过的整 5 天数，不按符头支 */
  yuan: 0 | 1 | 2
  /** 交节后经过的天数（小数） */
  daysSince: number
}

/**
 * 茅山道人法定局（文献口径 + 参考 App 5 例全中）。
 *
 * <p>与拆补的根本区别：**不看符头支定元**，只按「交节时刻起算、每 60 时辰（5 天）进一元」：</p>
 * ```
 * 1. 取 ≤ 起局时刻的最近节气 J 及其交节时刻 T（精确到分）
 * 2. days = 起局时刻 − T（天，小数）
 * 3. 元 = min(2, floor(days / 5))      —— 上元 0-5 天 / 中元 5-10 天 / 下元 10 天以上
 * 4. 阴阳遁随节气（冬至→夏至阳、夏至→冬至阴），三元局数表与拆补同一张
 * ```
 *
 * <p>两条延续规则自然满足：下元用满 60 时辰而新节气未到 → 元被钉在下元（min 2）；
 * 下元未满而新节气已到 → 节气换新、days 归零、直接回上元。</p>
 *
 * <p>校验：参考 App「时家茅山转盘」5 例（#93-#97）局数 5/5 一致；
 * 与文献《奇门遁甲：茅山派起局方法》记载「一交节即用上元，60 时辰转元」逐条对应。</p>
 */
export function dingJuMaoShanFrom(_pillars: readonly QimenPillar[], solar: Solar): MaoShanInfo {
  const { name: jieQi, start } = currentJieQi(solar)
  const toStamp = (s: Solar) =>
    Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), s.getHour(), s.getMinute())
  const daysSince = (toStamp(solar) - toStamp(start)) / 86400000
  const yuan: 0 | 1 | 2 = daysSince < 5 ? 0 : daysSince < 10 ? 1 : 2
  const yangTab = JIEQI_JU_YANG[jieQi]
  const tab = yangTab ?? JIEQI_JU_YIN[jieQi]
  if (!tab) {
    throw new Error(`未知节气：${jieQi}`)
  }
  return { dun: yangTab ? 'yang' : 'yin', ju: tab[yuan], jieQi, yuan, daysSince }
}

/** 便捷入口：按起局时刻算茅山定局 */
export function dingJuMaoShan(input: QimenDateInput): MaoShanInfo {
  const { pillars, solar } = buildPillars({ solar: input.solar })
  return dingJuMaoShanFrom(pillars, solar)
}

/** 便捷入口：直接按起局时刻算拆补定局（回归测试 / 调试用） */
export function dingJuChaiBu(input: QimenDateInput): ChaiBuInfo {
  const { pillars, solar } = buildPillars({ solar: input.solar })
  return dingJuChaiBuFrom(pillars, solar)
}

/**
 * 阳盘·超接置闰法定局（「置闰」/「超神接气」）。
 *
 * <p><b>口径（文献 + 元亨利贞网 1990-2026 共 37 年逐日实测一致）</b>：</p>
 * ```
 * ① 锚：以「至日」（冬至 / 夏至）为半年的起点，
 *      至日的「上元第一天」= 距该至日交节日最近的「上元符头日」
 *      （上元符头 = 甲/己日 且 日支 ∈ 子午卯酉；±7 天内必有一个）
 * ② 推：自锚起按节气顺序每节气 15 天（三元 × 5 天）推进上元第一天
 * ③ 闰：走到 芒种（阳遁末）/ 大雪（阴遁末）时评估——
 *      判据看**紧随其后的至日**：不置闰时至日上元第一天 = 本节气上元第一天 + 15，
 *      若「至日交节日 − 该值 ≥ 8 天」，则本节气三元**再排一遍**（多 15 天，元从头计）
 * ④ 元：元 = floor((起局日 − 该节气上元第一天) / 5)，取 0/1/2；局 = 三元表[节气][元]
 * ```
 *
 * <p><b>为什么判据看至日而不是本节气</b>：置闰的目的是让二至（阴阳遁换盘关口）的相位归位。
 * 实测反证两条：1992/2012 年大雪自身超神 8 天却**不**闰（冬至只超神 7 天）；
 * 2007 年芒种自身超神 7 天却**闰**（夏至超神 8 天）。只有「看至日」这一条能同时解释。</p>
 *
 * <p><b>为什么只在芒种/大雪</b>：这两个节气紧接二至；古籍「闰奇闰奇有妙诀…端在芒种与大雪」。
 * 其它节气即使超神十天也不置闰（实测同样如此）。</p>
 *
 * <p><b>与拆补的区别</b>：拆补用「符头支」定元、用「符头日已交的节气」定局，
 * 上中下三元常被切开（残局入、补局出）；置闰保持三元连贯对称，
 * 代价是起局所用的节气可能与当天实际节气不一致（置闰期的典型现象，站点也标「(闰)」）。</p>
 *
 * <p>例（2024 年冬）：大雪上元第一天 11/26，大雪交节 12/6；不闰则冬至上元第一天 = 12/11，
 * 冬至 12/21 ⇒ 超神 10 ≥ 8 ⇒ 置闰，12/11 起再排一遍大雪三元，冬至上元顺延到 12/26。
 * 站点同期盘面标「大雪(闰)」，逐日一致。</p>
 */
export function dingJuZhiRunFrom(pillars: readonly QimenPillar[], solar: Solar): ChaiBuInfo {
  const r = zhiRunAnchorOf(solar)
  const yangTab = JIEQI_JU_YANG[r.jieQi]
  const tab = yangTab ?? JIEQI_JU_YIN[r.jieQi]
  if (!tab) {
    throw new Error(`未知节气：${r.jieQi}`)
  }
  return { dun: yangTab ? 'yang' : 'yin', ju: tab[r.yuan], fuTou: r.fuTou, jieQi: r.jieQi, yuan: r.yuan }
}

/**
 * 分干支（分家起局单位）：算法与刻干支同源（五鼠遁起子、每 10 分钟进一位），
 * 但**语义不同** —— 刻家只用刻支去改数和定局，分家则把分干支整根当作「时柱」用
 * （旬首、时空、时马、五不遇、天显、布盘全按它走）。
 *
 * 单独包一层而不是直接复用 `keGanZhiOf`，是为了两者将来若分道（古籍「分」与「刻」并非一物）
 * 时能各自演化，且文档与调用点语义清晰。
 */
export function fenGanZhiOf(
  hourGan: string,
  hourZhi: string,
  hour: number,
  minute: number
): KeInfo {
  return keGanZhiOf(hourGan, hourZhi, hour, minute)
}

/** 分家定局结果 */
export interface FenJuInfo {
  dun: 'yin' | 'yang'
  ju: number
  yuan: 0 | 1 | 2
  /** 分干支所在旬（**不是时柱自旬** —— 这是分家的关键） */
  xunShou: string
}

/**
 * 分家定局（案例库 5 例整盘 220 断言 0 失败）。
 *
 * <p>与另外四法**完全独立**，三个要素都不是节气：</p>
 * ```
 * 阴阳遁 = 按【时辰支】分界：子..巳 → 阳遁；午..亥 → 阴遁
 * 旬首   = 分干支所在旬（非时柱自旬）
 * 元     = 旬首支：子午卯酉 → 上；寅申巳亥 → 中；辰戌丑未 → 下
 * 局     = 固定三元表：阳遁 [1,7,4]；阴遁 [3,9,6]     （不随节气变化）
 * ```
 *
 * <p><b>为什么遁按时辰、元按旬首</b>：#98（2025-02-02 08:41）分干支为甲戌（支戌、属阴），
 * 而 App 判阳遁四局 —— 说明遁不由分干支支决定；改按【时辰支】辰（属阳）后，
 * 甲戌旬 → 戌属土 → 下元 → 阳 [1,7,4][2] = 4，与 App 完全一致，5 例全中。</p>
 *
 * <p><b>历史遗留已澄清</b>：旧记录称「#98 为特例，甲时遁仪按显示旬而非时柱自旬」，
 * 实为数据集 `kgz` 字段把时柱（甲辰）误填成了分干支；真实分干支是甲戌，
 * 其旬恰为甲戌 —— 分家本就按分干支取旬，**不存在特例**。</p>
 *
 * @param hourZhi 时柱地支（仅用于判定阴阳遁）
 * @param fenGan  分干支天干
 * @param fenZhi  分干支地支
 */
export function dingJuFen(hourZhi: string, fenGan: string, fenZhi: string): FenJuInfo {
  const dun: 'yin' | 'yang' = '子丑寅卯辰巳'.includes(hourZhi) ? 'yang' : 'yin'
  const xunShou = xunShouOf({ gan: fenGan, zhi: fenZhi })
  const zhiOfXun = xunShou[1]
  const yuan: 0 | 1 | 2 = '子午卯酉'.includes(zhiOfXun) ? 0 : '寅申巳亥'.includes(zhiOfXun) ? 1 : 2
  const tab = dun === 'yang' ? FEN_JU_YANG : FEN_JU_YIN
  return { dun, ju: tab[yuan], yuan, xunShou }
}

/**
 * 年家上元首年（甲子年，公历）。
 *
 * <p>这个常数不是猜的，由古籍**可对拍的锚点**反推：</p>
 * <p>《遁甲演义》：「自嘉靖四十三年甲子起，杜门十年，一移万历甲午年移休。」</p>
 * <ul>
 *   <li>嘉靖四十三年 = 1564 年 = 甲子年。甲子年为元首，其直使门 = 本宫门[旬首仪落宫]；
 *       天盘戊（甲子旬之仪）阴遁落 4 宫时本宫门为杜门 ⇒ 该元局数 = 阴遁四局 ⇒ **中元**。</li>
 *   <li>万历甲午 = 1594 年，旬首甲午、旬首仪辛；阴遁四局中辛落 1 宫，本宫门为休门 ⇒ 与「移休」吻合。</li>
 * </ul>
 * <p>两处锚点同时成立，唯一解是 1564 为中元首年；中元 1564-1623、下元 1624-1683、
 * 故上元首年 = 1684（其后每 180 年一轮）。</p>
 */
const NIAN_YUAN_EPOCH = 1684

/** 某公历年（立春起的干支年）的干支 */
export function ganZhiOfYear(year: number): string {
  return `${GAN[((year - 4) % 10 + 10) % 10]}${ZHI[((year - 4) % 12 + 12) % 12]}`
}

/** 年家定局结果 */
export interface NianJuInfo {
  dun: 'yin'
  ju: number
  yuan: 0 | 1 | 2
  /** 年柱干支 */
  ganZhi: string
  /** 该年在本元中的序号（0-59） */
  yearIndex: number
  /** 该年所属公历年（立春换年后的年份） */
  year: number
}

/**
 * 年家定局（`paiPan({jia:'nian'})`）。
 *
 * <p>原文：「上元一宫起甲子，中元四宫起甲子，下元七宫起甲子。俱逆飞六仪，顺布三奇。
 * 随三元内各年支干，审在某甲旬内，则以其甲头为直符，符上之门为直使，将甲头直符之星
 * 逐年干转，直使随年支逆飞。」</p>
 *
 * <p>即：**一元 60 年共用一个局**（上元阴1、中元阴4、下元阴7），恒阴遁；
 * 布盘与转盘同构，只是把「时干支」换成「年干支」——所以直接复用 `layout`，
 * 由 `paiPan` 把 pivot 设为年柱即可，无需另写布盘。</p>
 *
 * <p>⚠️ 年家用的干支年是**立春换年**（与传统四柱一致）；`yearPillar` 与公历年干支不一致时
 * 自动回退一年，避免「春节前起局算错元」。</p>
 */
export function dingJuNian(yearPillar: QimenPillar, solar: Solar): NianJuInfo {
  const ganZhi = `${yearPillar.gan}${yearPillar.zhi}`
  let y = solar.getYear()
  if (ganZhiOfYear(y) !== ganZhi) {
    y -= 1
  }
  const d = (((y - NIAN_YUAN_EPOCH) % 180) + 180) % 180
  const yuan: 0 | 1 | 2 = d < 60 ? 0 : d < 120 ? 1 : 2
  return { dun: 'yin', ju: [1, 4, 7][yuan], yuan, ganZhi, yearIndex: d % 60, year: y }
}

/** 日家流派：threeDay = 《遁甲演义》三日一局（默认）；numberSum = 年月日数相加之数余法 */
export type RiSchool = 'threeDay' | 'numberSum'

/** 日家（八门择日）结果 */
export interface RiJiaInfo {
  school: RiSchool
  /** 日柱干支 */
  dayGanZhi: string
  /** 起休门之宫（八门顺布的起点） */
  startGong: number
  /** 三吉方（休/生/开 所在宫号） */
  jiFang: number[]
}

/**
 * 日家起宫：两种流派。
 *
 * <p><b>流派一（默认，threeDay）</b>——《遁甲演义》：「分阴阳二遁，按节推排，三日一局。
 * 顺行六甲，周而复始……其法自坎宫起甲子，每三日一换顺，飞八方，不入中五，
 * 看其日到何宫，便起休门一顺轮去。」</p>
 * <pre>
 * 宫序 = [1,2,3,4,6,7,8,9]（顺飞八方、不入中五）
 * 起宫 = 宫序[ floor(日柱六十甲子序 / 3) mod 8 ]
 * </pre>
 * <p>古文给了完整逐日表可对拍：甲子乙丑丙寅在坎、丁卯戊辰己巳在坤、庚午辛未壬申在震、
 * 癸酉甲戌乙亥在巽、丙子丁丑戊寅在乾、己卯庚辰辛巳在兑、壬午癸未甲申在艮、乙酉丙戌丁亥在离，
 * 之后戊子己丑庚寅复归坎 —— 正好是「每三日进一宫、八宫循环」。</p>
 *
 * <p><b>流派二（numberSum）</b>——刘卫《天机时空学》民间法：
 * 「年支数 + 月数 + 日数之和 ÷ 9，看余数是几，即以所临卦宫起休门。」
 * 例：1984 年（甲子，子=1）二月初三 → 1+2+3=6 → 乾六宫起休门。</p>
 *
 * <p>⚠️ 两派互斥（同一天给出不同宫位），故做成可选流派并分别门禁；
 * 八门一律**顺布**（原文明言「一顺轮去」），不随阴阳遁改向。</p>
 */
export function riJiaOf(
  dayPillar: QimenPillar,
  lunarMonth: number,
  lunarDay: number,
  yearZhi: string,
  school: RiSchool = 'threeDay'
): RiJiaInfo {
  const dayGanZhi = `${dayPillar.gan}${dayPillar.zhi}`
  let startGong: number
  if (school === 'numberSum') {
    const sum = (ZHI as readonly string[]).indexOf(yearZhi) + 1 + Math.abs(lunarMonth) + lunarDay
    const r = sum % 9
    startGong = r === 0 ? 9 : r
  } else {
    startGong = RI_GONG_ORDER[Math.floor(jiaZiIdx(dayPillar.gan, dayPillar.zhi) / 3) % 8]
  }
  const order = RI_GONG_ORDER as readonly number[]
  const s = order.indexOf(startGong)
  const jiFang: number[] = []
  for (let k = 0; k < 8; k++) {
    const men = MEN_CYCLE[k]
    if (men === '休门' || men === '生门' || men === '开门') {
      jiFang.push(order[(s + k) % 8])
    }
  }
  return { school, dayGanZhi, startGong, jiFang }
}

/**
 * 日家八门盘：以起宫为休门，沿「顺飞八方、不入中五」的宫序顺布休生伤杜景死惊开。
 *
 * @returns 宫号 → 门名（中宫无门，故只含 8 宫）
 */
export function riJiaDoors(startGong: number): Record<number, string> {
  const order = RI_GONG_ORDER as readonly number[]
  const s = order.indexOf(startGong)
  const out: Record<number, string> = {}
  for (let k = 0; k < 8; k++) {
    out[order[(s + k) % 8]] = MEN_CYCLE[k]
  }
  return out
}

/**
 * 置闰法核心状态（供 `dingJuZhiRunFrom` 与门禁共用）。
 *
 * @returns L = 该节气「上元第一天」（`date` 为 YYYY-MM-DD，`fuTou` 为其干支）、节气标签、元
 */
export function zhiRunAnchorOf(solar: Solar): {
  date: string
  fuTou: string
  jieQi: string
  yuan: 0 | 1 | 2
} {
  const list = jieQiListOf(solar)
  // 目标节气位置（≤ 起局时刻的最近一个），仅用于定位锚点搜索起点
  let ti = -1
  for (let i = 0; i < list.length; i++) {
    if (stampOf(list[i].start) <= stampOf(solar)) {
      ti = i
    }
  }
  if (ti < 0) {
    throw new Error('节气表覆盖不到该起局时刻')
  }

  // 锚：最近的「至日」且其「上元第一天」不晚于起局日
  // （接气时上元第一天会落在至日之后，此时须退回上一个至，由链式推进自然跨过）
  let ai = -1
  let L = solar
  for (let i = ti; i >= 0; i--) {
    if (list[i].name !== '冬至' && list[i].name !== '夏至') {
      continue
    }
    const cand = nearestShangYuanFuTou(list[i].start)
    if (dayDiff(cand, solar) >= 0) {
      ai = i
      L = cand
      break
    }
  }
  if (ai < 0) {
    throw new Error('节气表中找不到可用的冬至/夏至锚点')
  }

  // 链式块推进：每元 5 天；芒种/大雪做完三元后，若**下一个至日**（夏至/冬至）
  // 的上元第一天超神 ≥ 8 天，则在该节气置闰（再排一遍三元）
  let jq = list[ai].name
  let jqL = L
  let k = 0
  while (dayDiff(L, solar) >= 5) {
    L = L.next(5)
    k += 1
    if (k >= 3) {
      const leap = leapNeeded(list, jq, jqL)
      if (leap) {
        // 闰：同一节气再排一遍三元，但「上元第一天」换成新符头（元从头计）
        jqL = L
        k = 0
      } else {
        const next = nextJieQiNameIn(list, jq, jqL)
        if (!next) {
          throw new Error('节气链断在 ' + jq)
        }
        jq = next
        k = 0
        jqL = L
      }
    }
  }

  const yuan: 0 | 1 | 2 = (k % 3) as 0 | 1 | 2
  const g = jqL.getLunar()
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${jqL.getYear()}-${pad(jqL.getMonth())}-${pad(jqL.getDay())}`,
    fuTou: `${g.getDayGan()}${g.getDayZhi()}`,
    jieQi: jq,
    yuan
  }
}

/** 置闰阈值：芒种/大雪的「超神」（交节日 − 上元第一天）达到该天数即置闰 */
const LEAP_CHAO_SHEN = 8

/**
 * 是否需要置闰：只在芒种（阳遁末）/ 大雪（阴遁末）评估，
 * 判据是**紧随其后的至日**（夏至/冬至）的上元第一天超神量 ≥ {@link LEAP_CHAO_SHEN}。
 *
 * <p>为什么看至日而不是本节气：置闰的目的是让阴阳遁换盘关口（二至）的相位归位。
 * 实测反证：1992/2012 年大雪自身超神 8 天却不闰（因冬至只超神 7 天），
 * 而 2007 年芒种自身超神 7 天却闰（因夏至超神 8 天）——只有"看至日"这一条能同时解释。</p>
 */
function leapNeeded(list: { name: string; start: Solar }[], jq: string, jqL: Solar): boolean {
  const zhi = jq === '芒种' ? '夏至' : jq === '大雪' ? '冬至' : ''
  if (!zhi) {
    return false
  }
  const zhiStart = jieQiStartNear(list, zhi, jqL.next(15))
  if (!zhiStart) {
    return false
  }
  // 不置闰时至日的上元第一天 = 本节气上元第一天 + 15
  return dayDiff(jqL.next(15), zhiStart) >= LEAP_CHAO_SHEN
}

/** 在节气表里找指定名称、距 near 最近的那个节气（含交节时刻） */
function jieQiStartNear(list: { name: string; start: Solar }[], name: string, near: Solar): Solar | null {
  let best: Solar | null = null
  let bestGap = 9999
  for (const item of list) {
    if (item.name !== name) {
      continue
    }
    const gap = Math.abs(dayDiff(near, item.start))
    if (gap < bestGap) {
      bestGap = gap
      best = item.start
    }
  }
  return best
}

/** 链上 nextJqL 之后的那个节气名（按节气表次序；跨至不重置，闰已在前一步处理） */
function nextJieQiNameIn(
  list: { name: string; start: Solar }[],
  jq: string,
  jqL: Solar
): string | null {
  let at = -1
  let bestGap = 999
  for (let i = 0; i < list.length; i++) {
    if (list[i].name !== jq) {
      continue
    }
    const gap = Math.abs(dayDiff(jqL, list[i].start))
    if (gap < bestGap) {
      bestGap = gap
      at = i
    }
  }
  if (at < 0 || at + 1 >= list.length) {
    return null
  }
  return list[at + 1].name
}

/** 节气时间戳（到分），用于排序与比较 */
function stampOf(s: Solar): number {
  return s.getYear() * 1e8 + s.getMonth() * 1e6 + s.getDay() * 1e4 + s.getHour() * 100 + s.getMinute()
}

/** 节气表（名称规范化后按时间排序） */
function jieQiListOf(solar: Solar): { name: string; start: Solar }[] {
  const table = solar.getLunar().getJieQiTable()
  return Object.keys(table)
    .map((k) => {
      const s = table[k]
      return { name: JIEQI_NAME_ALIAS[k] ?? k, start: s, key: stampOf(s) }
    })
    .filter((x) => !!JIEQI_JU_YANG[x.name] || !!JIEQI_JU_YIN[x.name])
    .sort((a, b) => a.key - b.key)
}

/** 是否「上元符头日」：甲/己日 且 日支 ∈ 子午卯酉 */
function isShangYuanFuTou(s: Solar): boolean {
  const l = s.getLunar()
  return (l.getDayGan() === '甲' || l.getDayGan() === '己') && '子午卯酉'.includes(l.getDayZhi())
}

/** 距某日最近的「上元符头日」（±7 天内必然存在；等距取较早一侧，即超神优先） */
function nearestShangYuanFuTou(day: Solar): Solar {
  for (let d = 0; d <= 8; d++) {
    const early = day.next(-d)
    if (isShangYuanFuTou(early)) {
      return early
    }
    if (d > 0) {
      const late = day.next(d)
      if (isShangYuanFuTou(late)) {
        return late
      }
    }
  }
  throw new Error('找不到上元符头日')
}

/** 便捷入口：按起局时刻算置闰定局 */
export function dingJuZhiRun(input: QimenDateInput): ChaiBuInfo {
  const { pillars, solar } = buildPillars({ solar: input.solar })
  return dingJuZhiRunFrom(pillars, solar)
}

/** 求某日之后的第一个节气（含名称与日期） */
function nextJieQiOf(solar: Solar): { name: string; solar: Solar } | null {
  const table = solar.getLunar().getJieQiTable()
  const curStamp = solar.getYear() * 10000 + solar.getMonth() * 100 + solar.getDay()
  let best: { name: string; solar: Solar; key: number } | null = null
  for (const key of Object.keys(table)) {
    const s = table[key]
    const stamp = s.getYear() * 10000 + s.getMonth() * 100 + s.getDay()
    if (stamp <= curStamp) continue
    const name = JIEQI_NAME_ALIAS[key] ?? key
    if (!JIEQI_JU_YANG[name] && !JIEQI_JU_YIN[name]) continue
    if (!best || stamp < best.key) {
      best = { name, solar: s, key: stamp }
    }
  }
  return best
}

/** 两个日期相差的天数（按日粒度） */
function dayDiff(a: Solar, b: Solar): number {
  const ta = Date.UTC(a.getYear(), a.getMonth() - 1, a.getDay())
  const tb = Date.UTC(b.getYear(), b.getMonth() - 1, b.getDay())
  return Math.round((tb - ta) / 86400000)
}

/** 地盘：阳遁戊落 N 宫顺飞、阴遁逆飞（宫号 ±1 mod 9，9 的下一个是 1） */

/** 由地盘反查某干落宫 */

/** 星本宫 → 星名 反查表（由 XING_HOME 反转） */
const HOME_TO_XING: Record<number, string> = Object.fromEntries(
  Object.entries(XING_HOME).map(([g, x]) => [Number(g), x])
)

/** 门名 → 本宫 反查表（由 MEN_HOME 反转） */
const MEN_HOME_PALACE: Record<string, number> = Object.fromEntries(
  Object.entries(MEN_HOME).map(([g, m]) => [m, Number(g)])
)

/**
 * 时干克日干（同阴阳）→ 五不遇时（古典口径：时干为日干之七杀）。
 * 案例 #65 丁/辛、#80/#84 戊/壬 命中；#83 己/壬（异性）、#66 丙/辛（异性）不命中。
 * 已知例外：#64 辛日戊戌时、#78 壬日甲寅时 App 亦标五不遇，规则待拟合。
 */
function isWuBuYu(riGan: string, shiGan: string): boolean {
  const WX: Record<string, string> = {
    甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土',
    己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水'
  }
  const ke: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }
  const gi = GAN.indexOf(shiGan as (typeof GAN)[number])
  const ri = GAN.indexOf(riGan as (typeof GAN)[number])
  return ke[WX[shiGan]] === WX[riGan] && gi >= 0 && ri >= 0 && gi % 2 === ri % 2
}

/** 布盘核心参数与结果（供 paiPan 与回归测试共用） */
export interface LayoutParams {
  dun: 'yin' | 'yang'
  ju: number
  /** 时柱干支（时干为甲时内部以旬首仪代替） */
  hourGan: string
  hourZhi: string
}

export interface LayoutResult {
  di: Record<number, string>
  /** 宫 → 九星（天禽寄坤二随天芮，芮所在宫另带 qinGan） */
  xingAt: Record<number, string>
  /** 宫 → 天盘干 */
  tian: Record<number, string>
  /** 宫 → 八门（中宫无） */
  menAt: Record<number, string>
  /** 宫 → 八神（中宫无） */
  shenAt: Record<number, string>
  /** 旬首宫（中宫寄坤二后） */
  xunShouGong: number
  /** 时干宫（中宫寄坤二后） */
  shiGanGong: number
  /** 值符星落宫 = 时干宫 */
  zhiFuGong: number
  zhiFuXing: string
  zhiShiMen: string
  /** 值使门落宫（数宫法，落中寄坤二） */
  zhiShiGong: number
  /** 九星整体环移步数（0 伏 / 4 反） */
  starShift: number
  /** 八门整体环移步数 */
  doorShift: number
  /** 天禽（中宫）地盘干，随芮显示 */
  qinGan: string
  /** 天禽所在宫 = 芮所在宫 */
  qinGong: number
}

/**
 * 布盘核心：给定遁/局/时柱，输出星门神干全盘。
 * 独立导出以便用案例集（docs/_qm_work/cases.jsonl）做全量回归。
 */
export function layout(p: LayoutParams): LayoutResult {
  const { dun, ju } = p
  const di = diPan(dun, ju)

  const xunShou = xunShouOf({ gan: p.hourGan, zhi: p.hourZhi } as QimenPillar)
  const xunShouYi = XUN_SHOU_YI[xunShou]
  // 时干为甲 → 以旬首仪代替（甲时星门俱伏吟）
  const shiGanCalc = p.hourGan === '甲' ? xunShouYi : p.hourGan

  const sRaw = gongOfGan(di, xunShouYi)
  const tRaw = gongOfGan(di, shiGanCalc)
  const xunShouGong = sRaw === 5 ? 2 : sRaw
  const shiGanGong = tRaw === 5 ? 2 : tRaw

  // ---- 九星：值符星随时干宫，整体环移 stepST ----
  const starShift = (ringIdx(shiGanGong) - ringIdx(xunShouGong) + 8) % 8
  const xingAt: Record<number, string> = {}
  const tian: Record<number, string> = {}
  let qinGong = 2
  for (const g of RING) {
    const src = RING[(ringIdx(g) - starShift + 8) % 8]
    xingAt[g] = HOME_TO_XING[src]
    tian[g] = di[src]
    if (src === 2) {
      qinGong = g
    }
  }
  // 中宫不随盘转：天盘干取地盘干
  tian[5] = di[5]

  // ---- 八门：值使门按数宫法落宫，整体环移 doorShift ----
  const zhiShiMen = MEN_HOME[xunShouGong]
  const offset = (((zhiIdx(p.hourZhi) - zhiIdx(xunShou.slice(1))) % 12) + 12) % 12
  let zs = sRaw + (dun === 'yang' ? offset : -offset)
  zs = ((zs - 1) % 9 + 9) % 9 + 1
  if (zs === 5) {
    zs = 2 // 落中宫寄坤二
  }
  const doorShift = (ringIdx(zs) - ringIdx(MEN_HOME_PALACE[zhiShiMen]) + 8) % 8
  const menAt: Record<number, string> = {}
  for (const g of RING) {
    const src = RING[(ringIdx(g) - doorShift + 8) % 8]
    menAt[g] = MEN_HOME[src]
  }

  // ---- 八神：值符落时干宫，阳遁顺布、阴遁逆布 ----
  const dir = dun === 'yang' ? 1 : -1
  const tIdx = ringIdx(shiGanGong)
  const shenAt: Record<number, string> = {}
  for (let i = 0; i < 8; i++) {
    shenAt[RING[(tIdx + dir * i + 16) % 8]] = SHEN_ORDER[i]
  }

  const zhiFuXing = sRaw === 5 ? '天禽' : XING_HOME[xunShouGong]

  return {
    di,
    xingAt,
    tian,
    menAt,
    shenAt,
    xunShouGong,
    shiGanGong,
    zhiFuGong: shiGanGong,
    zhiFuXing,
    zhiShiMen,
    zhiShiGong: zs,
    starShift,
    doorShift,
    qinGan: di[5],
    qinGong
  }
}

/**
 * 排盘主入口。
 *
 * @param input 起局时刻（公历）
 * @param opts 可选覆盖：
 *   - dingJuFa：定局法——'shuhe'（缺省，时家阴盘数和定局）或 'chaibu'
 *     （阳盘·转盘，古典拆补法定局）；
 *   - ju：手动指定局数 1-9（起局设置「九宫选局」，两种定局法均可覆盖）；
 *   - dun：手动指定阴阳遁（起局设置「阴阳遁」选非自动时传入）；
 *   - trueSolarOffsetMinutes：真太阳时偏移（经度差 + 均时差，分钟），
 *     只改历法取时，不影响任何布盘规则；
 *   - jia：起局类型——'shi' 时家（缺省，以时辰为起局单位）或 'ke' 刻家
 *     （一时辰 12 刻 × 10 分钟，刻干支替代时干支参与定局与布盘）。
 *   布盘与其余流程不受影响（布盘规则阴阳遁通用，见 layout）。
 */
export function paiPan(
  input: QimenDateInput,
  opts?: {
    ju?: number
    dun?: 'yin' | 'yang'
    dingJuFa?: 'shuhe' | 'chaibu' | 'zhirun' | 'maoshan'
    trueSolarOffsetMinutes?: number
    jia?: 'shi' | 'ke' | 'fen' | 'nian' | 'ri'
  /** 日家流派（仅 jia==='ri' 生效）：threeDay 三日一局（缺省）/ numberSum 数余法 */
  riSchool?: 'threeDay' | 'numberSum'
    /** 盘式：'zhuan' 转盘（缺省）或 'fei' 飞盘（另一套布盘体系，见 ./feipan） */
    pan?: 'zhuan' | 'fei'
  }
): QimenChart {
  const solarOffset = Math.round(opts?.trueSolarOffsetMinutes ?? 0)
  const { pillars, solar, lunar } = buildPillars(
    { solar: input.solar },
    { trueSolarOffsetMinutes: solarOffset }
  )
  const [yearP, monthP, dayP, hourP] = pillars

  // ---- 起局单位：时家取时柱，刻家取刻干支，分家取分干支，年家取年柱 ----
  // （年家/日家见 §5.6/§5.7；年家以「年」为纲，故 pivot 换成整根年柱）
  const keInfo =
    opts?.jia === 'ke'
      ? keGanZhiOf(hourP.gan, hourP.zhi, solar.getHour(), solar.getMinute())
      : undefined
  const fenInfo =
    opts?.jia === 'fen'
      ? fenGanZhiOf(hourP.gan, hourP.zhi, solar.getHour(), solar.getMinute())
      : undefined
  const unitInfo = keInfo ?? fenInfo
  const pivot: QimenPillar = unitInfo
    ? { gan: unitInfo.gan, zhi: unitInfo.zhi }
    : opts?.jia === 'nian'
      ? yearP
      : opts?.jia === 'ri'
        ? dayP // 日家以「日」为纲
        : hourP

  // ---- 日家（八门择日）：只排八门，不排星/神/天地盘干 ----
  const riInfo =
    opts?.jia === 'ri'
      ? riJiaOf(dayP, lunar.getMonth(), lunar.getDay(), yearP.zhi, opts?.riSchool ?? 'threeDay')
      : undefined
  const riDoors = riInfo ? riJiaDoors(riInfo.startGong) : null

  // ---- 定局与地盘 ----
  let ju: number
  let dun: 'yin' | 'yang'
  let panType: 'yin' | 'yang' = 'yin'
  let dingJuDetail: string | undefined
  if (riInfo) {
    // 日家：局数位放「起休门之宫」（日家无三元局数概念），遁仅按节气标注
    ju = riInfo.startGong
    dun = dunOf(lunar.getPrevJieQi().getName())
    const sch = riInfo.school === 'numberSum' ? '数余法' : '三日一局'
    dingJuDetail =
      `日家 · ${sch} · 起休门于${GONG_NAME[ju]}${ju}宫 · 三吉方 ${riInfo.jiFang.map((g) => GONG_NAME[g]).join('/')}`
  } else if (fenInfo) {
    // 分家：自成一法（遁按时辰支分界、元按旬首支、固定三元表），不吃 dingJuFa
    const fj = dingJuFen(hourP.zhi, fenInfo.gan, fenInfo.zhi)
    ju = fj.ju
    dun = fj.dun
    panType = 'yang'
    const yuanName = ['上元', '中元', '下元'][fj.yuan]
    dingJuDetail = `分家 · 分干支${fenInfo.ganZhi}（第 ${fenInfo.index} 分）· ${fj.xunShou}旬${yuanName}`
  } else if (opts?.jia === 'nian') {
    // 年家：60 年一元、180 年一周，恒阴遁，局数按元取 1/4/7
    const nj = dingJuNian(yearP, solar)
    ju = nj.ju
    dun = 'yin'
    panType = 'yang'
    const yuanName = ['上元', '中元', '下元'][nj.yuan]
    dingJuDetail = `年家 · ${nj.ganZhi}年${yuanName} · 阴遁${['一', '四', '七'][nj.yuan]}局（第 ${nj.yearIndex + 1}/60 年）`
  } else if (opts?.dingJuFa === 'chaibu') {
    // 阳盘·转盘：古典拆补定局
    const cb = dingJuChaiBuFrom(pillars, solar)
    ju = cb.ju
    dun = cb.dun
    panType = 'yang'
    const yuanName = ['上元', '中元', '下元'][cb.yuan]
    dingJuDetail = `拆补 · ${cb.fuTou}符头 · ${cb.jieQi}${yuanName}`
  } else if (opts?.dingJuFa === 'zhirun') {
    // 阳盘·转盘：超接置闰定局
    const zr = dingJuZhiRunFrom(pillars, solar)
    ju = zr.ju
    dun = zr.dun
    panType = 'yang'
    const yuanName = ['上元', '中元', '下元'][zr.yuan]
    dingJuDetail = `置闰 · ${zr.fuTou}符头 · ${zr.jieQi}${yuanName}`
  } else if (opts?.dingJuFa === 'maoshan') {
    // 茅山道人法：按交节后经过的天数定元（不看符头）
    const ms = dingJuMaoShanFrom(pillars, solar)
    ju = ms.ju
    dun = ms.dun
    panType = 'yang'
    const yuanName = ['上元', '中元', '下元'][ms.yuan]
    dingJuDetail = `茅山 · ${ms.jieQi}${yuanName}（交节 ${ms.daysSince.toFixed(1)} 天）`
  } else {
    dun = dunOf(lunar.getPrevJieQi().getName())
    ju = keInfo
      ? dingJuKe(pillars, lunar.getMonth(), lunar.getDay(), keInfo.zhi, dun)
      : dingJu(pillars, lunar.getMonth(), lunar.getDay())
  }
  if (opts?.dun) {
    dun = opts.dun
  }
  if (opts?.ju) {
    ju = opts.ju
    dingJuDetail = undefined // 手动局为复盘场景，自动定局明细不再适用
  }
  // ---- 布盘：转盘（缺省）或飞盘（opts.pan === 'fei'）----
  // 日家只排八门，不走转盘/飞盘布局
  const feiLay =
    opts?.pan === 'fei' && !riDoors
      ? layoutFeiPan({ dun, ju, hourGan: pivot.gan, hourZhi: pivot.zhi })
      : null
  const lay = riDoors ? null : (feiLay ?? layout({ dun, ju, hourGan: pivot.gan, hourZhi: pivot.zhi }))

  // ---- 空亡 / 驿马 ----
  const riXunShou = xunShouOf(dayP)
  const riKongStr = XUN_KONG[riXunShou]
  const hourXunShou = xunShouOf(pivot)
  const shiKongStr = XUN_KONG[hourXunShou]
  const riMa = maOf(dayP.zhi)
  const shiMa = maOf(pivot.zhi)

  // ---- 徽章 ----
  const badges: QimenChart['badges'] = []
  if (isWuBuYu(dayP.gan, pivot.gan)) {
    badges.push({ key: 'wubuyu', text: '五不遇时' })
  }
  if (pivot.gan === '甲') {
    badges.push({ key: 'tianxian', text: '天显' })
  }
  if (riDoors) {
    // 日家只排八门、无环移概念，星伏/门反/伏吟族一概不判
  } else if (feiLay) {
    // 飞盘没有「整体环移」概念（星门是飞布不是转动），故星伏/门反一类判据不适用；
    // 伏吟的飞盘等价形式：天盘干未动（Δ=0）且值使门归旬首宫。
    if (feiLay.delta === 0 && feiLay.zhiShiGong === feiLay.xunShouGong) {
      badges.push({ key: 'fuyin', text: '伏吟' })
    }
  } else if (lay) {
    const st = lay.starShift
    const dm = lay.doorShift
    if (st === 0 && dm === 0) {
      badges.push({ key: 'fuyin', text: '伏吟' })
    } else if (st === 4 && dm === 4) {
      badges.push({ key: 'fanyin', text: '反吟' })
    } else {
      if (st === 0) badges.push({ key: 'xingfu', text: '星伏' })
      if (st === 4) badges.push({ key: 'xingfan', text: '星反' })
      if (dm === 0) badges.push({ key: 'menfu', text: '门伏' })
      if (dm === 4) badges.push({ key: 'menfan', text: '门反' })
    }
  }

  // ---- 组装九宫 ----
  // 暗干是**转盘**概念（时干加值使门飞布）；飞盘的暗干另有口诀，未验证故不输出
  const anGanAt = riDoors || feiLay ? null : anGanOf({ dun, ju, hourGan: pivot.gan, hourZhi: pivot.zhi })
  // lay 仅在日家时为 null（上面已提前 return），故此处必非空
  const L = lay as NonNullable<typeof lay>
  const gongs: QimenGong[] = GONGS.map((g) => {
    const zhis = GONG_ZHI[g] || []
    const inRiKong = zhis.some((z) => riKongStr.includes(z))
    const inMa = zhis.includes(riMa)
    if (riDoors) {
      // 日家：只出八门（中宫无门），星/神/天地盘干/暗干/克应一概不适用
      return {
        gong: g,
        gongName: GONG_NAME[g],
        fangwei: GONG_FANGWEI[g],
        men: riDoors[g],
        diGan: '',
        tianGan: '',
        riKong: inRiKong,
        shiKong: zhis.some((z) => shiKongStr.includes(z)),
        ma: inMa,
        kongMark: inRiKong ? 'O' : undefined,
        maMark: inMa ? '马' : undefined
      }
    }
    return {
      gong: g,
      gongName: GONG_NAME[g],
      fangwei: GONG_FANGWEI[g],
      xing: L.xingAt[g],
      // 转盘中宫无星无门无神（五寄坤二）；飞盘中宫三者俱全，须保留
      men: g === 5 && !feiLay ? undefined : L.menAt[g],
      shen: g === 5 && !feiLay ? undefined : L.shenAt[g],
      diGan: L.di[g],
      tianGan: L.tian[g],
      anGan: anGanAt ? anGanAt[g] : undefined,
      qinGan: g === L.qinGong ? L.qinGan : undefined,
      riKong: inRiKong,
      shiKong: zhis.some((z) => shiKongStr.includes(z)),
      ma: inMa,
      kongMark: inRiKong ? 'O' : undefined,
      maMark: inMa ? '马' : undefined,
      keYing: keYingOf(L.tian[g], L.di[g])
    }
  })

  const pad = (n: number) => String(n).padStart(2, '0')
  const lunarText =
    `${lunar.getYearInChinese()}年` +
    (lunar.getMonth() < 0 ? '闰' : '') +
    `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`

  return {
    solarText: `${solar.getYear()}-${pad(solar.getMonth())}-${pad(solar.getDay())} ${pad(solar.getHour())}:${pad(solar.getMinute())}`,
    lunarText,
    pillars: [
      { gan: yearP.gan, zhi: yearP.zhi },
      { gan: monthP.gan, zhi: monthP.zhi },
      { gan: dayP.gan, zhi: dayP.zhi },
      { gan: hourP.gan, zhi: hourP.zhi }
    ],
    juText: riInfo
      ? `日家 · 起休门于${GONG_NAME[ju]}${ju}宫`
      : `${dun === 'yin' ? '阴遁' : '阳遁'}${'一二三四五六七八九'[ju - 1]}局`,
    panType,
    pan: opts?.pan === 'fei' ? 'fei' : undefined,
    dingJuDetail,
    jia: opts?.jia ?? 'shi',
    keInfo,
    fenInfo,
    riJia: riInfo,
    trueSolarOffset: solarOffset === 0 ? undefined : solarOffset,
    dun,
    ju,
    xunShou: hourXunShou,
    xunShouYi: XUN_SHOU_YI[hourXunShou],
    // 日家无地盘/无值符值使，这些字段一律不出现（类型上已为可选）
    ...(lay
      ? {
          xunShouGong: lay.xunShouGong as QimenChart['xunShouGong'],
          shiGanGong: lay.shiGanGong as QimenChart['shiGanGong'],
          zhiFuXing: lay.zhiFuXing,
          zhiShiMen: lay.zhiShiMen,
          zhiFuGong: lay.zhiFuGong as QimenChart['zhiFuGong'],
          zhiShiGong: lay.zhiShiGong as QimenChart['zhiShiGong']
        }
      : {}),
    gongs,
    badges,
    riKong: riKongStr,
    shiKong: shiKongStr,
    riMa,
    shiMa,
    riGan: dayP.gan,
    shiGan: pivot.gan
  }
}
