/**
 * 暗干（隐干）排法 —— 转盘专用。
 *
 * <p>口径来源（两个独立来源同向）：</p>
 * <ol>
 *   <li>文献《暗干的排盘方法》（易宇山人）/《佟氏奇门·暗干隐干应期干》：
 *       以**时干加于值使门落宫**，按「戊己庚辛壬癸丁丙乙」顺序，阳遁宫号递增、阴遁递减飞布九宫；
 *       六甲之时以旬首仪代时干；值符值使同宫时改从**中宫**起（避免暗干与地盘干伏吟）。</li>
 *   <li>元亨利贞网站点盘面每格首字的暗干：**87 盘逐宫全中**（本文件起点规则 H1）。</li>
 * </ol>
 *
 * <p><b>起点规则（实测收敛，87/87）</b>：</p>
 * ```
 * 值符宫 == 值使宫（同宫） ?
 *    ├─ 值使宫 == 5（中宫）→ 起点 = 2（中五寄坤二；此时地盘干与时干同宫，取寄宫避伏吟）
 *    └─ 否则               → 起点 = 5（中宫）
 * 否则                      → 起点 = 值使宫（**原始宫，不寄坤二**）
 * ```
 * 注意「值使宫」在两步里口径不同：判同宫与取起点用**原始宫**（可为 5），
 * 只有「同宫且原始宫就是 5」时才退到寄宫 2 —— 这是实测出来的唯一自洽组合，
 * 用「一律寄宫」或「一律不寄宫」都会错一批盘。
 *
 * <p>六甲之时天然落在「同宫」分支：时柱为甲 X 时，X 必为该旬旬首支，
 * 时辰距旬首为 0 ⇒ 旬首宫 == 值使宫，故无需单独分支。</p>
 */
import { diPan, gongOfGan, xunShouOf } from './base'
import { XUN_SHOU_YI, ZHI } from './constants'

/** 三奇六仪飞布序（戊己庚辛壬癸丁丙乙）—— 与地盘起布序一致 */
const YI_CYCLE = '戊己庚辛壬癸丁丙乙'

export interface AnGanParams {
  dun: 'yin' | 'yang'
  ju: number
  hourGan: string
  hourZhi: string
}

/**
 * 计算九宫暗干。
 *
 * @returns 宫号(1-9) → 暗干
 */
export function anGanOf(p: AnGanParams): Record<number, string> {
  const di = diPan(p.dun, p.ju)
  const xunShou = xunShouOf({ gan: p.hourGan, zhi: p.hourZhi })
  const xunShouYi = XUN_SHOU_YI[xunShou]
  const shiGanCalc = p.hourGan === '甲' ? xunShouYi : p.hourGan

  const xunShouGong = gongOfGan(di, xunShouYi)
  const shiGanGong = gongOfGan(di, shiGanCalc)
  const offset =
    ((((ZHI as readonly string[]).indexOf(p.hourZhi) - (ZHI as readonly string[]).indexOf(xunShou[1])) % 12) + 12) % 12
  const zhiShiGong = (((xunShouGong + (p.dun === 'yang' ? offset : -offset)) - 1) % 9 + 9) % 9 + 1

  // 起点：见文件头「起点规则」
  let start: number
  if (shiGanGong === zhiShiGong) {
    start = zhiShiGong === 5 ? 2 : 5
  } else {
    start = zhiShiGong
  }

  const startIdx = YI_CYCLE.indexOf(shiGanCalc)
  const out: Record<number, string> = {}
  for (let g = 1; g <= 9; g++) {
    const dist = p.dun === 'yang' ? (g - start + 9) % 9 : (start - g + 9) % 9
    out[g] = YI_CYCLE[(startIdx + dist) % 9]
  }
  return out
}
