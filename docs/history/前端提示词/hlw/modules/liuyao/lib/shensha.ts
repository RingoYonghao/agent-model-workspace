/**
 * 六爻盘面神煞：只回答「神煞落在哪个地支」。
 *
 * <p><b>口径</b>（各家神煞表分歧最大，界面必须同时出示这句说明）：
 * 驿马 / 桃花以<b>日支三合局</b>起，日禄 / 天乙贵人以<b>日干</b>起。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/lunisolar/engine/shensha.ts` 的
 * {@code shenShaTargets}；同文件的 {@code calcShenSha}（四柱哪一柱带神煞）
 * 是八字盘用的，六爻不需要，故不搬。</p>
 */

/** 天乙贵人（日干 → 目标地支） */
const TIAN_YI: Readonly<Record<string, readonly string[]>> = {
  甲: ['丑', '未'], 戊: ['丑', '未'], 庚: ['丑', '未'],
  乙: ['子', '申'], 己: ['子', '申'],
  丙: ['亥', '酉'], 丁: ['亥', '酉'],
  辛: ['午', '寅'],
  壬: ['卯', '巳'], 癸: ['卯', '巳'],
}

/** 禄神（日干 → 目标地支） */
const LU_SHEN: Readonly<Record<string, string>> = {
  甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳',
  己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
}

/** 三合局归属：申子辰=水、寅午戌=火、巳酉丑=金、亥卯未=木 */
const SAN_HE: Readonly<Record<string, '水' | '火' | '金' | '木'>> = {
  申: '水', 子: '水', 辰: '水',
  寅: '火', 午: '火', 戌: '火',
  巳: '金', 酉: '金', 丑: '金',
  亥: '木', 卯: '木', 未: '木',
}

/** 驿马：冲三合局首字 */
const YI_MA: Readonly<Record<string, string>> = { 水: '寅', 火: '申', 金: '亥', 木: '巳' }
/** 桃花（咸池） */
const TAO_HUA: Readonly<Record<string, string>> = { 水: '酉', 火: '卯', 金: '午', 木: '子' }

export interface ShenShaTarget {
  key: string
  name: string
  zhi: string[]
}

/**
 * 神煞所临之支。
 *
 * <p>顺序固定为 驿马 / 桃花 / 日禄 / 贵人：盘面上是一行小字，顺序固定才好核对，
 * 换来换去会让人以为值变了。</p>
 */
export function shenShaTargets(dayGan: string, dayZhi: string): ShenShaTarget[] {
  const group = SAN_HE[dayZhi]
  const ma = group ? (YI_MA[group] ?? '') : ''
  const tao = group ? (TAO_HUA[group] ?? '') : ''
  const lu = LU_SHEN[dayGan] ?? ''
  const gui = TIAN_YI[dayGan] ?? []
  return [
    { key: 'yiMa', name: '驿马', zhi: ma ? [ma] : [] },
    { key: 'taoHua', name: '桃花', zhi: tao ? [tao] : [] },
    { key: 'luShen', name: '日禄', zhi: lu ? [lu] : [] },
    { key: 'tianYi', name: '贵人', zhi: [...gui] },
  ]
}
