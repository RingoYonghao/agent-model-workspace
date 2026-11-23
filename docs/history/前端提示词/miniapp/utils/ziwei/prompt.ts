/**
 * 紫微斗数 AI 断局 prompt 构建（模块私有）。
 *
 * <p>prompt 里带完整命盘（十二宫、四化、五行局、大限）—— 盘面由本模块引擎算好，
 * AI 只做解读，不依赖排盘技能也能断局；配了技能则走技能端点，
 * 解读时能额外读到紫微断局规则（格局、四化飞星、古籍赋文）。</p>
 */

import type { ZiweiChart, ZiweiForm, ZiweiGender } from './types'
import { mutagenMap, palaceBrief, soulTriple } from './chart'

/**
 * 构建 AI 断局 prompt。
 *
 * @param chart 命盘（paipan 的输出）
 * @param ctx 表单上下文（姓名、所问之事等）
 */
export function buildZiweiPrompt(chart: ZiweiChart, ctx: Partial<ZiweiForm> & { eventTime?: number }): string {
  const lines: string[] = []
  lines.push('请以紫微斗数理论解读下面这张命盘，给出有针对性的判断与建议。')
  lines.push('')

  const genderText: string = chart.gender === '女' ? '女' : '男'
  if (ctx.name) lines.push(`【命主】${ctx.name}（${genderText}）`)
  else lines.push(`【命主】（${genderText}）`)
  if (ctx.matter) lines.push(`【所问】${ctx.matter}`)

  const birthText = `${chart.solarDate} ${chart.time}（${chart.lunarDate}　${chart.chineseDate}）`
  lines.push(`【生辰】${birthText}`)
  if (ctx.birthPlace) lines.push(`【出生地】${ctx.birthPlace}`)
  if (chart.trueSolar) {
    lines.push(`【真太阳时】已换算：${chart.trueSolar.clock}（偏移 ${chart.trueSolar.offsetText}）`)
  }
  lines.push(`【命宫】${chart.soulBranch}　【身宫】${chart.bodyBranch}　【五行局】${chart.fiveElementsClass}`)
  lines.push('')

  lines.push('【十二宫】')
  for (const p of chart.palaces) {
    lines.push(`  ${palaceBrief(p)}`)
  }
  lines.push('')

  const muta = mutagenMap(chart)
  if (muta.length) {
    lines.push(
      `【生年四化】${muta.map((m) => `${m.star}${m.mutagen}入${m.palace}`).join('　')}`
    )
    lines.push('')
  }

  const triple = soulTriple(chart)
  if (triple.length) {
    lines.push(
      `【命宫三方四正】${triple.map((p) => `${p.name}(${p.majorStars.map((s) => s.name).join('/') || '空'})`).join('　')}`
    )
    lines.push('')
  }

  lines.push('【解读要求】')
  lines.push('1. 先给总评（命格基调、性格底色），再分事业、财运、感情、健康等专题，最后给当前大限提示与建议。')
  lines.push('2. 每个判断都要指明依据（哪一宫、哪些星、什么四化关系），不要空泛。')
  lines.push('3. 宫位无主星（空宫）时借对宫星曜参断，并注明「借对宫」。')
  lines.push('4. 用平实、理性的语言，不恐吓、不夸大、不替代用户决策。')
  if (ctx.matter) {
    lines.push(`5. 用户特别关心「${ctx.matter}」，请以此为重点展开。`)
  }
  return lines.join('\n')
}

/** 性别文本（存档/展示共用） */
export function genderText(g: ZiweiGender): string {
  return g === '女' ? '女' : '男'
}
