import type { BaziChart, BaziDetail } from '@/utils/lunisolar/types'

/** 提示词所需的命主信息（与排盘产物分开传，避免纯函数依赖页面 ref） */
export interface BaziPromptMeta {
  name?: string | null
  gender?: 'male' | 'female' | null
}

function solarTextOf(chart: BaziChart | null | undefined): string {
  const s = chart?.solar
  if (!s) {
    return ''
  }
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${s.year}年${s.month}月${s.day}日 ${pad(s.hour)}:${pad(s.minute)}`
}

/**
 * 组装八字解读提示词。
 *
 * <p>结果页的 AI 区块与「智能测算」对话入口共用同一份 —— 两处各写一套，改了解读口径
 * 必然只改一处，另一处悄悄漂移。</p>
 *
 * <p><b>为什么要把十神/藏干/大运喂给模型</b>：只给「辛巳 甲午 壬子 丙午」时，模型得自己
 * 推算十神与旺衰，既慢又容易算错；把盘面结论直接写进提示词，模型只需做「解读」这一件事，
 * 输出质量与稳定性明显更好。</p>
 */
export function buildBaziPrompt(
  chart: BaziChart | null | undefined,
  detail: BaziDetail | null | undefined,
  meta: BaziPromptMeta = {}
): string {
  const who = meta.name || '命主'
  const gender = meta.gender === 'female' ? '女' : '男'
  const lines: string[] = [
    '请以子平八字理论解读以下命盘并给出简要建议。',
    `命主：${who}（${gender}）`,
    `公历：${solarTextOf(chart)}`,
    `农历：${chart?.lunarText ?? ''}（${chart?.yearGanZhi ?? ''}年，属${chart?.animal ?? ''}）`
  ]

  if (detail) {
    const pillarText = detail.pillars
      .map((p) => {
        const hide = p.hideGan.map((h) => `${h.gan}${h.shiShen}`).join('、')
        return `${p.label} ${p.gan}${p.zhi}｜${p.shiShenGan}${hide ? '｜藏干 ' + hide : ''}｜${p.naYin}｜${p.diShi}`
      })
      .join('\n')
    lines.push(`盘面：\n${pillarText}`)
    lines.push(`胎元 ${detail.taiYuan}｜命宫 ${detail.mingGong}｜身宫 ${detail.shenGong}`)
    if (detail.trueSolar.applied) {
      lines.push(`排盘按真太阳时（较北京时间 ${detail.trueSolar.offsetMinutes} 分钟）`)
    }
    lines.push(
      `起运：${detail.yun.start.text}（${detail.yun.start.forward ? '顺排' : '逆排'}，交运 ${detail.yun.start.startDate}）`
    )
    lines.push(
      `大运：${detail.yun.daYun
        .slice(0, 8)
        .map((x) => `${x.startYear}(${x.startAge}岁)${x.ganZhi}`)
        .join(' ')}`
    )
  } else {
    lines.push(`四柱：${chart ? chart.pillars.map((p) => p.gan + p.zhi).join(' ') : ''}`)
  }

  lines.push(
    '请依次从：一、五行与日主强弱；二、格局与用神；三、性格特质；四、事业与财运；五、婚姻；六、健康与注意事项，分条解读，语言精炼。'
  )
  return lines.join('\n')
}
