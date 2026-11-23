import { ganWuXing, zhiWuXing } from '@hlw/domain'

import type { PanPillarDetail } from '../api/pan'

/**
 * 盘式表的一列。
 *
 * <p>四柱与「追加列」（大运、流年）必须是同一种结构：它们要并排画在同一张矩阵里，
 * 行列对齐才有意义。四柱从引擎的 `pillars` 映射而来，追加列只填干支与标签，
 * 其余格显示「—」—— 大运没有藏干、纳音、旬空是事实，不是缺数据。</p>
 */
export interface ChartColumn {
  label: string
  gan: string
  zhi: string
  ganWuXing: string
  zhiWuXing: string
  shiShenGan: string
  hideGan: readonly { gan: string; shiShen: string }[]
  naYin: string
  xunKong: string
  diShi: string
  ziZuo: string
  shenSha: readonly string[]
  /** 简列：除主星与干支外，其余行显示「—」 */
  compact: boolean
}

/**
 * 柱名。
 *
 * <p>引擎给的是「年 / 月 / 日 / 时」，表头要的是「年柱」。已经带「柱」的不再重复加，
 * 否则换一版引擎就会变成「年柱柱」。</p>
 */
function pillarLabel(label: string): string {
  return label.endsWith('柱') ? label : `${label}柱`
}

/** 四柱 → 表格列 */
export function pillarsToColumns(pillars: readonly PanPillarDetail[]): ChartColumn[] {
  return pillars.map((pillar) => ({
    label: pillarLabel(pillar.label),
    gan: pillar.gan,
    zhi: pillar.zhi,
    ganWuXing: pillar.ganWuXing === '' ? ganWuXing(pillar.gan) : pillar.ganWuXing,
    zhiWuXing: pillar.zhiWuXing === '' ? zhiWuXing(pillar.zhi) : pillar.zhiWuXing,
    shiShenGan: pillar.shiShenGan,
    hideGan: pillar.hideGan,
    naYin: pillar.naYin,
    xunKong: pillar.xunKong,
    diShi: pillar.diShi,
    ziZuo: pillar.ziZuo,
    shenSha: pillar.shenSha,
    compact: false,
  }))
}

/**
 * 追加列（大运 / 流年）。
 *
 * <p>只给干支：十神要有日主才能算，而这里的日主在四柱那一侧，
 * 让调用方传进来只会多一处可能传错的参数。表上的主星行留「—」，由关系清单补足语义。</p>
 */
export function compactColumn(label: string, ganZhi: string): ChartColumn {
  const gan = ganZhi.slice(0, 1)
  const zhi = ganZhi.slice(1, 2)
  return {
    label,
    gan,
    zhi,
    ganWuXing: ganWuXing(gan),
    zhiWuXing: zhiWuXing(zhi),
    shiShenGan: '',
    hideGan: [],
    naYin: '',
    xunKong: '',
    diShi: '',
    ziZuo: '',
    shenSha: [],
    compact: true,
  }
}
