/**
 * 飞盘（飞盘奇门）布盘 —— 与转盘 `engine.layout` **平行**的独立实现。
 *
 * <p>飞盘不是转盘的参数开关，而是另一套布盘体系。两者只共用「地盘」与「旬首/时干落宫」
 * 这两步，其余三处结构性不同：</p>
 *
 * | 项 | 转盘（layout） | 飞盘（本文件） |
 * |----|---------------|---------------|
 * | 九神 | 8 个，无中宫神 | **9 个，含中宫** |
 * | 九星／八门 | 整体**环移**（转） | 从本宫起按**宫号递增**飞布 |
 * | 中宫 | 无星无门（五寄坤二） | **有星有门**（八门含「中门」） |
 * | 天盘干 | 随星走＝星来源宫地盘干 | 地盘干整体进 Δ 位，且**含甲不含癸** |
 *
 * <p><b>口径来源</b>：元亨利贞网（p.china95.com）飞盘接口，52 例逐宫对拍
 * （40 例拟合 + 12 例留出，每例 45 项，零差异）。规则详记见
 * `docs/奇门算法逻辑.md` §4A。</p>
 *
 * <p><b>解耦约束</b>：本文件只依赖 `./engine`（diPan / xunShouOf）与 `./constants`，
 * 不被任何其他术数模块引用；下架奇门时随目录一并移除即可。</p>
 */
import { diPan, gongOfGan, xunShouOf } from './base'
import { XUN_SHOU_YI, ZHI } from './constants'

/** 九星本宫（宫 1→9，含中宫天禽） — 飞盘九星按此序沿宫号递增飞布 */
export const FEI_XING: readonly string[] = [
  '天蓬', '天芮', '天冲', '天辅', '天禽', '天心', '天柱', '天任', '天英'
]

/** 八门本宫（宫 1→9，含中宫「中门」） — 飞盘八门按此序沿宫号递增飞布 */
export const FEI_MEN: readonly string[] = [
  '休门', '死门', '伤门', '杜门', '中门', '开门', '惊门', '生门', '景门'
]

/**
 * 九神序（自值符宫起）：值符 → 九天 → 九地 → 朱雀 → 太常 → 勾陈 → 六合 → 太阴 → 螣蛇。
 *
 * <p>方向与直觉相反：**阴遁沿宫号递增、阳遁沿宫号递减**（站点 52 例一致）。
 * 转盘的八神是「阳顺阴逆」，两套体系连方向约定都不同，故不能共用常量。</p>
 */
export const FEI_SHEN: readonly string[] = [
  '值符', '九天', '九地', '朱雀', '太常', '勾陈', '六合', '太阴', '螣蛇'
]

/**
 * 天盘干使用的 9 干环（甲乙丙丁戊己庚辛壬）——**不含癸**。
 *
 * <p>飞盘天盘会把甲显出来（转盘藏甲于六仪）。癸为甲寅旬之仪，视同甲（环首），
 * 故地盘癸参与运算时按 index 0 计。</p>
 */
const TIAN_RING = '甲乙丙丁戊己庚辛壬'

export interface FeiPanParams {
  dun: 'yin' | 'yang'
  ju: number
  /** 时柱干支（时干为甲时以旬首仪代替） */
  hourGan: string
  hourZhi: string
}

export interface FeiPanResult {
  /** 宫 → 地盘干（与转盘完全相同） */
  di: Record<number, string>
  /** 宫 → 天盘干 */
  tian: Record<number, string>
  /** 宫 → 九星（中宫为天禽） */
  xingAt: Record<number, string>
  /** 宫 → 八门（含中宫「中门」） */
  menAt: Record<number, string>
  /** 宫 → 九神（含中宫） */
  shenAt: Record<number, string>
  /** 旬首宫（1-9，**不寄宫**；中宫即 5） */
  xunShouGong: number
  /** 时干宫 = 值符落宫（1-9，不寄宫） */
  zhiFuGong: number
  /** 时干宫别名（与转盘 LayoutResult 字段对齐，便于 paiPan 统一取值） */
  shiGanGong: number
  zhiFuXing: string
  zhiShiMen: string
  /** 值使门落宫（1-9，可为中宫 5） */
  zhiShiGong: number
  /** 天盘干位移 Δ =（旬首宫 − 时干宫）mod 9 */
  delta: number
  /** 飞盘无「天禽寄宫」，恒为 undefined（保留字段便于与转盘结果统一处理） */
  qinGong?: number
  qinGan?: string
  /** 飞盘不适用转盘的环移步数（星伏/门反判据），恒为 undefined */
  starShift?: number
  doorShift?: number
}

/** 地盘干 → 天盘干所依据的 9 干环下标；癸按甲（0）计 */
function ringIdxOfGan(gan: string): number {
  const i = TIAN_RING.indexOf(gan)
  return i < 0 ? 0 : i
}

/**
 * 飞盘布盘。
 *
 * ```
 * 地盘     与转盘相同：戊落局数宫，阳遁顺飞、阴遁逆飞
 * 旬首宫   = 旬首仪在地盘的宫号            （不寄宫，可为 5）
 * 值符宫   = 时干（甲→旬首仪）在地盘的宫号  （不寄宫，可为 5）
 * 值符星   = 九星本宫[旬首宫]              值使门 = 八门本宫[旬首宫]
 * 九星     宫 g = 九星本宫[(旬首宫−1 + g − 值符宫) mod 9]
 * 八门     宫 g = 八门本宫[(旬首宫−1 + g − 值使宫) mod 9]
 * 值使宫   = 旬首宫 ± 时辰数（阳进阴退，宫号 1..9 环形）
 * 九神     阴遁 宫 g = 九神[(g − 值符宫) mod 9]；阳遁同理反向
 * 天盘干   宫 g = 干环[(地盘干序 + Δ) mod 9]，Δ =（旬首宫 − 值符宫）mod 9
 * ```
 */
export function layoutFeiPan(p: FeiPanParams): FeiPanResult {
  const { dun, ju } = p
  const di = diPan(dun, ju)

  const xunShou = xunShouOf({ gan: p.hourGan, zhi: p.hourZhi })
  const xunShouYi = XUN_SHOU_YI[xunShou]
  const shiGanCalc = p.hourGan === '甲' ? xunShouYi : p.hourGan

  const xunShouGong = gongOfGan(di, xunShouYi)
  const zhiFuGong = gongOfGan(di, shiGanCalc)

  // 值使门：自旬首宫起，按时辰数沿宫号环飞（阳进阴退），落中即中（不寄坤二）
  const offset =
    ((((ZHI as readonly string[]).indexOf(p.hourZhi) - (ZHI as readonly string[]).indexOf(xunShou[1])) % 12) + 12) % 12
  let zhiShiGong = xunShouGong + (dun === 'yang' ? offset : -offset)
  zhiShiGong = ((zhiShiGong - 1) % 9 + 9) % 9 + 1

  const zhiFuXing = FEI_XING[xunShouGong - 1]
  const zhiShiMen = FEI_MEN[xunShouGong - 1]

  // 天盘干：地盘干整体进 Δ 位（Δ 只取决于旬首宫与值符宫的宫距）
  const delta = ((xunShouGong - zhiFuGong) % 9 + 9) % 9

  const xingAt: Record<number, string> = {}
  const menAt: Record<number, string> = {}
  const shenAt: Record<number, string> = {}
  const tian: Record<number, string> = {}

  for (let g = 1; g <= 9; g++) {
    xingAt[g] = FEI_XING[((xunShouGong - 1 + g - zhiFuGong) % 9 + 9) % 9]
    menAt[g] = FEI_MEN[((xunShouGong - 1 + g - zhiShiGong) % 9 + 9) % 9]
    // 九神：阴遁沿宫号递增、阳遁沿宫号递减
    const shenIdx = dun === 'yin' ? (g - zhiFuGong + 9) % 9 : (zhiFuGong - g + 9) % 9
    shenAt[g] = FEI_SHEN[shenIdx]
    tian[g] = TIAN_RING[(ringIdxOfGan(di[g]) + delta) % 9]
  }

  return {
    di,
    tian,
    xingAt,
    menAt,
    shenAt,
    xunShouGong,
    zhiFuGong,
    shiGanGong: zhiFuGong,
    zhiFuXing,
    zhiShiMen,
    zhiShiGong,
    delta
  }
}
