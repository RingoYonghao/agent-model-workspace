/**
 * 奇门排盘的**共用基元**：地盘、旬首、干支序、由地盘反查落宫。
 *
 * <p>转盘（`engine.layout`）与飞盘（`feipan.layoutFeiPan`）都只在这三件事上一致，
 * 抽到本文件的目的**不是复用**，而是**断开模块循环引用**：
 * 若 `feipan` 直接从 `engine` 取，就会形成 engine → feipan → engine 的循环 chunk
 * （小程序构建会报 `Circular chunk` 警告）。依赖方向现为单向：
 * `engine → feipan → base`、`engine → base`。</p>
 */
import { GAN, GONGS, MA_TABLE, XUN_KONG, YI_QI, ZHI } from './constants'

/** 六十甲子序（甲子=0 … 癸亥=59） */
export function jiaZiIdx(gan: string, zhi: string): number {
  const g = GAN.indexOf(gan as (typeof GAN)[number])
  const z = ZHI.indexOf(zhi as (typeof ZHI)[number])
  if (g < 0 || z < 0) {
    throw new Error(`非法干支：${gan}${zhi}`)
  }
  // 干支同奇偶才能成柱；序号满足 n ≡ g (mod 10)、n ≡ z (mod 12)
  for (let n = g; n < 60; n += 10) {
    if (n % 12 === z) {
      return n
    }
  }
  throw new Error(`非法干支：${gan}${zhi}`)
}

/** 柱所在旬首（甲子/甲戌/甲申/甲午/甲辰/甲寅） */
export function xunShouOf(pillar: { gan: string; zhi: string }): string {
  const names = ['甲子', '甲戌', '甲申', '甲午', '甲辰', '甲寅']
  const n = jiaZiIdx(pillar.gan, pillar.zhi)
  return names[Math.floor((n - (n % 10)) / 10)]
}

/** 地支驿马 */
export function maOf(zhi: string): string {
  return MA_TABLE[zhi] || ''
}

/** 旬空两地支（如「戌亥」） */
export function xunKongOf(xunShou: string): string {
  return XUN_KONG[xunShou]
}

/** 地盘：阳遁戊落 N 宫顺飞、阴遁逆飞（宫号 ±1 mod 9，9 的下一个是 1） */
export function diPan(dun: 'yin' | 'yang', ju: number): Record<number, string> {
  const pan: Record<number, string> = {}
  for (let i = 0; i < 9; i++) {
    const step = dun === 'yin' ? -i : i
    const gong = (((ju - 1 + step) % 9) + 9) % 9 + 1
    pan[gong] = YI_QI[i]
  }
  return pan
}

/** 由地盘反查某干落宫 */
export function gongOfGan(pan: Record<number, string>, gan: string): number {
  for (const g of GONGS) {
    if (pan[g] === gan) {
      return g
    }
  }
  throw new Error(`地盘中找不到 ${gan}`)
}
