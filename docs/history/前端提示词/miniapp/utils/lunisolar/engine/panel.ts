import type { EightChar } from 'lunar-typescript'
import type { PillarDetail } from '@/utils/lunisolar/types'
import { ZHI_HIDE_GAN } from '@/utils/lunisolar/engine/constants'
import { changSheng, ganWuXing, shiShen, xunKong, zhiWuXing } from '@/utils/lunisolar/engine/ganzhi'

/**
 * 盘面行组装：把 {@code EightChar} 摊平成「按列展示」的结构。
 *
 * <p>设计取舍：<b>十神、藏干、空亡一律自算</b>（{@code ganzhi.ts}），不直接取库的同名字段。
 * 原因有三：① 自算才能与神煞、大运共用同一套基础函数；② 库的部分方法在边界数据上会抛异常
 * （实测 {@code DaYun.getXunKong()} 在起运前占位步上抛 NPE）；③ 自算结果可以与库对照，
 * 形成双向校验（见 {@code scripts/verify-bazi.cjs}）。</p>
 */

/** 四柱列名 */
const LABELS = ['年柱', '月柱', '日柱', '时柱'] as const

/**
 * 组装四柱盘面。
 *
 * @param ec 八字对象
 * @param shenSha 与四柱同序的神煞名（由 shensha.ts 计算）
 */
export function buildPanels(ec: EightChar, shenSha: string[][]): PillarDetail[] {
  const dayGan = ec.getDayGan()
  const texts = [ec.getYear(), ec.getMonth(), ec.getDay(), ec.getTime()]
  const naYin = [ec.getYearNaYin(), ec.getMonthNaYin(), ec.getDayNaYin(), ec.getTimeNaYin()]
  const diShi = [ec.getYearDiShi(), ec.getMonthDiShi(), ec.getDayDiShi(), ec.getTimeDiShi()]
  const shiShenGan = [
    ec.getYearShiShenGan(),
    ec.getMonthShiShenGan(),
    '日主', // 日柱天干就是日主本身，不标十神
    ec.getTimeShiShenGan()
  ]

  return texts.map((text, i) => {
    const gan = text.charAt(0)
    const zhi = text.charAt(1)
    return {
      label: LABELS[i],
      gan,
      zhi,
      ganWuXing: ganWuXing(gan),
      zhiWuXing: zhiWuXing(zhi),
      shiShenGan: shiShenGan[i] ?? '',
      // 藏干按本气/中气/余气顺序，每个藏干各自算十神
      hideGan: (ZHI_HIDE_GAN[zhi] ?? []).map((hide) => ({
        gan: hide,
        shiShen: shiShen(dayGan, hide)
      })),
      naYin: naYin[i] ?? '',
      diShi: diShi[i] ?? '',
      // 自坐 = 日干在本柱地支的十二长生（日柱时与「星运」相同，属正常）
      ziZuo: changSheng(dayGan, zhi),
      xunKong: xunKong(gan, zhi),
      shenSha: shenSha[i] ?? []
    }
  })
}
