/**
 * 神煞。
 *
 * <p><b>为什么单列一个文件</b>：神煞是整套算法里派别差异最大的一层 —— 同一个名称，
 * 「以年干起、以日干起、以年支起、以月支起」各有版本，口诀也不同。把它隔离在这里，
 * 换派别只改本文件，不动四柱与十神。</p>
 *
 * <p><b>本文件采用的口径（务必与 UI 说明保持一致）</b>：</p>
 * <ul>
 *   <li>天乙贵人 / 文昌贵人 / 禄神：以<b>日干</b>与<b>年干</b>各起一遍（两套都算）；</li>
 *   <li>驿马 / 桃花 / 华盖 / 将星：以<b>年支</b>与<b>日支</b>各起一遍（三合局取法）；</li>
 *   <li>月德贵人：以<b>月支</b>三合局起，看四柱天干；</li>
 *   <li>天德贵人：以<b>月支</b>起，目标可能是天干或地支，两者都查。</li>
 * </ul>
 *
 * <p><b>未实现</b>：福星贵人、太极贵人、金舆、天医等 —— 口诀版本分歧大，
 * 与其给一个"和别人对不上"的结果，不如先不做（宁缺勿错）。</p>
 */

/** 神煞计算上下文（只需四柱干支） */
export interface ShenShaContext {
  yearGan: string
  monthGan: string
  dayGan: string
  timeGan: string
  yearZhi: string
  monthZhi: string
  dayZhi: string
  timeZhi: string
}

/** 天乙贵人（日干/年干 → 目标地支） */
const TIAN_YI: Record<string, string[]> = {
  甲: ['丑', '未'], 戊: ['丑', '未'], 庚: ['丑', '未'],
  乙: ['子', '申'], 己: ['子', '申'],
  丙: ['亥', '酉'], 丁: ['亥', '酉'],
  辛: ['午', '寅'],
  壬: ['卯', '巳'], 癸: ['卯', '巳']
}

/** 文昌贵人（日干/年干 → 目标地支） */
const WEN_CHANG: Record<string, string> = {
  甲: '巳', 乙: '午', 丙: '申', 丁: '酉', 戊: '申',
  己: '酉', 庚: '亥', 辛: '子', 壬: '寅', 癸: '卯'
}

/** 禄神（日干 → 目标地支） */
const LU_SHEN: Record<string, string> = {
  甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳',
  己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子'
}

/**
 * 三合局归属：申子辰=水、寅午戌=火、巳酉丑=金、亥卯未=木。
 *
 * <p>驿马/桃花/华盖/将星/月德都建立在三合局上，先按局归类再取目标，避免写 12×4 张表。</p>
 */
const SAN_HE: Record<string, '水' | '火' | '金' | '木'> = {
  申: '水', 子: '水', 辰: '水',
  寅: '火', 午: '火', 戌: '火',
  巳: '金', 酉: '金', 丑: '金',
  亥: '木', 卯: '木', 未: '木'
}

/** 驿马：冲三合局首字 */
const YI_MA: Record<string, string> = { 水: '寅', 火: '申', 金: '亥', 木: '巳' }
/** 桃花（咸池） */
const TAO_HUA: Record<string, string> = { 水: '酉', 火: '卯', 金: '午', 木: '子' }
/** 华盖 */
const HUA_GAI: Record<string, string> = { 水: '辰', 火: '戌', 金: '丑', 木: '未' }
/** 将星：三合局中神 */
const JIANG_XING: Record<string, string> = { 水: '子', 火: '午', 金: '酉', 木: '卯' }
/** 月德贵人（三合局 → 天干） */
const YUE_DE: Record<string, string> = { 火: '丙', 水: '壬', 木: '甲', 金: '庚' }

/** 天德贵人（月支 → 干或支） */
const TIAN_DE: Record<string, string> = {
  寅: '丁', 卯: '申', 辰: '壬', 巳: '辛', 午: '亥', 未: '甲',
  申: '癸', 酉: '寅', 戌: '丙', 亥: '乙', 子: '巳', 丑: '庚'
}

/**
 * 计算四柱神煞。
 *
 * @returns 与四柱顺序一致的命中名数组（如 `[['天乙贵人'], [], [], ['桃花']]`）
 */
export function calcShenSha(ctx: ShenShaContext): string[][] {
  const gans = [ctx.yearGan, ctx.monthGan, ctx.dayGan, ctx.timeGan]
  const zhis = [ctx.yearZhi, ctx.monthZhi, ctx.dayZhi, ctx.timeZhi]
  const result: string[][] = [[], [], [], []]

  const hit = (index: number, name: string): void => {
    if (index >= 0 && index < 4 && !result[index].includes(name)) {
      result[index].push(name)
    }
  }
  /** 按目标地支命中（同一神煞起两遍时会被去重） */
  const hitByZhi = (target: string | undefined, name: string): void => {
    if (!target) return
    zhis.forEach((z, i) => {
      if (z === target) hit(i, name)
    })
  }
  /** 按目标天干命中 */
  const hitByGan = (target: string | undefined, name: string): void => {
    if (!target) return
    gans.forEach((g, i) => {
      if (g === target) hit(i, name)
    })
  }

  // ---- 以日干 / 年干起 ----
  for (const base of [ctx.dayGan, ctx.yearGan]) {
    ;(TIAN_YI[base] ?? []).forEach((z) => hitByZhi(z, '天乙贵人'))
    hitByZhi(WEN_CHANG[base], '文昌贵人')
  }
  hitByZhi(LU_SHEN[ctx.dayGan], '禄神')

  // ---- 以年支 / 日支起（三合局）----
  for (const base of [ctx.yearZhi, ctx.dayZhi]) {
    const group = SAN_HE[base]
    if (!group) continue
    hitByZhi(YI_MA[group], '驿马')
    hitByZhi(TAO_HUA[group], '桃花')
    hitByZhi(HUA_GAI[group], '华盖')
    hitByZhi(JIANG_XING[group], '将星')
  }

  // ---- 以月支起 ----
  const monthGroup = SAN_HE[ctx.monthZhi]
  if (monthGroup) {
    hitByGan(YUE_DE[monthGroup], '月德贵人')
  }
  const tianDe = TIAN_DE[ctx.monthZhi]
  if (tianDe) {
    // 目标可能是天干也可能是地支，两者都查（各派取法不同，宁可多命中一次）
    hitByGan(tianDe, '天德贵人')
    hitByZhi(tianDe, '天德贵人')
  }

  return result
}

/**
 * 「神煞所临之支」—— 占卜类（六爻等）盘面要的是「今日驿马在亥」这种方位，
 * 而不是「哪一柱命中神煞」。
 *
 * <p><b>与 {@link calcShenSha} 的区别</b>：那个回答「四柱里哪几柱带神煞」，
 * 本函数回答「神煞落在哪个地支」。六爻盘面写「驿马－亥 桃花－午 日禄－午 贵人－亥、酉」
 * 用的是后者。</p>
 *
 * <p><b>口径</b>（与 calcShenSha 一致，避免同一引擎两套说法）：
 * 驿马 / 桃花 以**日支**三合局起，日禄 / 天乙贵人 以**日干**起。
 * 神煞各家表分歧最大，界面必须同时出示这句口径。</p>
 *
 * @param dayGan 日干
 * @param dayZhi 日支
 * @returns 顺序固定的四项；某项取不到目标时 zhi 为空数组
 */
export function shenShaTargets(
  dayGan: string,
  dayZhi: string
): Array<{ key: string; name: string; zhi: string[] }> {
  const group = SAN_HE[dayZhi]
  const ma = group ? YI_MA[group] : ''
  const tao = group ? TAO_HUA[group] : ''
  const lu = LU_SHEN[dayGan] ?? ''
  const gui = TIAN_YI[dayGan] ?? []
  return [
    { key: 'yiMa', name: '驿马', zhi: ma ? [ma] : [] },
    { key: 'taoHua', name: '桃花', zhi: tao ? [tao] : [] },
    { key: 'luShen', name: '日禄', zhi: lu ? [lu] : [] },
    { key: 'tianYi', name: '贵人', zhi: gui.slice() }
  ]
}
