/**
 * 紫微断局提示词。
 *
 * <p>提示词里带完整命盘（十二宫、四化、五行局、三方四正、大限）—— 盘面由引擎算好，
 * AI 只做解读；配了技能时还能额外读到紫微断局规则。</p>
 */

import { insightStructureRule, type InsightSectionNode } from '@/ai/insight-config'
import { mutagenMap, palaceBrief, soulTriple } from './derive'
import type { ZiweiChart } from './types'

export interface ZiweiPromptContext {
  name?: string
  matter?: string
  birthPlace?: string
}

export function buildZiweiPrompt(chart: ZiweiChart, ctx: ZiweiPromptContext, sections: InsightSectionNode[] = []): string {
  const lines: string[] = []
  lines.push('请以紫微斗数理论解读下面这张命盘，给出有针对性的判断与建议。')
  lines.push('')

  const genderText = chart.gender === '女' ? '女' : '男'
  lines.push(ctx.name ? `【命主】${ctx.name}（${genderText}）` : `【命主】（${genderText}）`)
  if (ctx.matter) lines.push(`【所问】${ctx.matter}`)

  lines.push(`【生辰】${chart.solarDate} ${chart.time}（${chart.lunarDate} ${chart.chineseDate}）`)
  if (ctx.birthPlace) lines.push(`【出生地】${ctx.birthPlace}`)
  if (chart.trueSolar) {
    lines.push(`【真太阳时】已换算：${chart.trueSolar.clock}（偏移 ${chart.trueSolar.offsetText}）`)
  }
  lines.push(`【命宫】${chart.soulBranch} 【身宫】${chart.bodyBranch} 【五行局】${chart.fiveElementsClass}`)
  lines.push('')

  lines.push('【十二宫】')
  for (const palace of chart.palaces) {
    lines.push(`  ${palaceBrief(palace)}`)
  }
  lines.push('')

  const mutagens = mutagenMap(chart)
  if (mutagens.length > 0) {
    lines.push(`【生年四化】${mutagens.map((item) => `${item.star}${item.mutagen}入${item.palace}`).join(' ')}`)
    lines.push('')
  }

  const triple = soulTriple(chart)
  if (triple.length > 0) {
    lines.push(
      `【命宫三方四正】${triple
        .map((palace) => `${palace.name}(${palace.majorStars.map((star) => star.name).join('/') || '空'})`)
        .join(' ')}`,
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
  const structure = insightStructureRule(sections)
  if (structure !== '') {
    lines.push('', structure)
  }
  return lines.join('\n')
}
