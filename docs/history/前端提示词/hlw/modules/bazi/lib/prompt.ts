/**
 * 八字解读提示词。
 *
 * <p>提示词里带完整盘面（四柱、藏干十神、纳音星运、神煞、大运）—— 盘由引擎算好，
 * AI 只做解读。把干支再让模型自己排一遍，它会算出另一张盘，而用户分不出谁对。</p>
 */
import { insightStructureRule, type InsightSectionNode } from '@/ai/insight-config'
import type { BaziPanChart } from '../api/pan'

export interface BaziPromptContext {
  name?: string
  matter?: string
  birthPlace?: string
  longitude?: number
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function buildBaziPrompt(chart: BaziPanChart, ctx: BaziPromptContext, sections: InsightSectionNode[] = []): string {
  const lines: string[] = []
  lines.push('请以子平八字理论解读下面这张命盘，给出有针对性的判断与建议。')
  lines.push('')

  const genderText = chart.inputs.gender === 'female' ? '女' : '男'
  lines.push(ctx.name ? `【命主】${ctx.name}（${genderText}）` : `【命主】（${genderText}）`)
  if (ctx.matter !== undefined && ctx.matter !== '') lines.push(`【所问】${ctx.matter}`)

  const solar = chart.chart.solar
  const clock = `${solar.year}-${pad2(solar.month)}-${pad2(solar.day)} ${pad2(solar.hour)}:${pad2(solar.minute)}`
  lines.push(`【生辰】公历 ${clock}（${chart.chart.lunarText} · ${chart.chart.zhiShiText}）`)
  if (ctx.birthPlace !== undefined && ctx.birthPlace !== '') lines.push(`【出生地】${ctx.birthPlace}`)
  if (typeof ctx.longitude === 'number') lines.push(`【经度】${ctx.longitude.toFixed(2)}°E`)

  const trueSolar = chart.detail.trueSolar
  if (trueSolar.applied) {
    lines.push(
      `【真太阳时】已换算：排盘实际用 ${trueSolar.usedSolar}（相对钟表时间 ${trueSolar.offsetMinutes} 分钟）`,
    )
  }

  lines.push('')
  lines.push('【四柱】')
  chart.detail.pillars.forEach((pillar) => {
    const hide = pillar.hideGan.map((item) => `${item.gan}(${item.shiShen})`).join('、')
    const shenSha = pillar.shenSha.length > 0 ? ` 神煞 ${pillar.shenSha.join('、')}` : ''
    lines.push(
      `  ${pillar.label}：${pillar.gan}${pillar.zhi}（${pillar.shiShenGan}）` +
        ` 藏干 ${hide === '' ? '无' : hide} 纳音 ${pillar.naYin} 星运 ${pillar.diShi}` +
        ` 自坐 ${pillar.ziZuo} 空亡 ${pillar.xunKong}${shenSha}`,
    )
  })

  const dayPillar = chart.detail.pillars[2]
  if (dayPillar !== undefined) {
    lines.push('')
    lines.push(`【日主】${dayPillar.gan}（${dayPillar.ganWuXing}）`)
  }

  lines.push(
    `【胎元】${chart.detail.taiYuan} 【命宫】${chart.detail.mingGong} 【身宫】${chart.detail.shenGong}`,
  )

  const yun = chart.detail.yun
  lines.push('')
  lines.push('【大运】')
  lines.push(`  起运：${yun.start.text}（${yun.start.forward ? '顺排' : '逆排'}）`)
  for (const step of yun.daYun.slice(0, 8)) {
    lines.push(`  ${step.startAge}–${step.endAge} 岁 ${step.ganZhi}（${step.startYear}–${step.endYear}）`)
  }

  lines.push('')
  lines.push('【解读要求】')
  lines.push('1. 先给命局总评（日主强弱、格局倾向、喜忌取舍），再分事业、财运、感情、健康等专题。')
  lines.push('2. 每个判断都要指明依据（哪一柱、哪个十神、哪组刑冲合害或神煞），不要空泛。')
  lines.push('3. 结合大运说明走势，指出值得留意的年龄段，但不要编造精确到日的预测。')
  lines.push('4. 用平实、理性的语言，不恐吓、不夸大、不替用户做决定。')
  if (ctx.matter !== undefined && ctx.matter !== '') {
    lines.push(`5. 用户特别关心「${ctx.matter}」，请以此为重点展开。`)
  }

  const structure = insightStructureRule(sections)
  if (structure !== '') {
    lines.push('', structure)
  }
  return lines.join('\n')
}
