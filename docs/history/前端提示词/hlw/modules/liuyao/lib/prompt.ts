/**
 * 六爻解卦提示词。
 *
 * <p>把整盘按「AI 读得懂的次序」排成纯文本：所占 → 时间与四柱 → 卦体与世应 →
 * 装卦逐爻 → 取用约定。逐爻部分按<b>上爻→初爻</b>输出，与纸面盘一致；
 * 但每行都标爻位名，AI 不会因为顺序颠倒而看反。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/liuyao/liuyao.ts` 的 `buildLiuYaoPrompt`。</p>
 */

import { insightStructureRule, type InsightSectionNode } from '@/ai/insight-config'
import type { LiuYaoChart, QiGuaMethod } from './types'

const POSITION_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'] as const

export interface LiuYaoPromptContext {
  /** 所占之事（用户原话） */
  matter: string
  /** 占事大类（用神按它取） */
  matterType: string
  /** 占事小类，仅作上下文，不影响用神 */
  matterSubType?: string
  name?: string
  gender?: 'male' | 'female'
  /** 起卦时间 `YYYY-MM-DD HH:mm` */
  date: string
  method: QiGuaMethod
}

const METHOD_NAMES: Readonly<Record<QiGuaMethod, string>> = {
  manual: '手工指定',
  time: '时间起卦',
  coins: '铜钱摇卦',
  number: '数理起卦',
  daily: '每日一卦',
}

/** 起卦提示词（交给 AI 解卦用） */
export function buildLiuYaoPrompt(chart: LiuYaoChart, ctx: LiuYaoPromptContext, sections: InsightSectionNode[] = []): string {
  const lines: string[] = []
  lines.push('请以六爻（纳甲筮法）理论解读下面这一卦，给出有针对性的判断与建议。')
  lines.push('')
  // 大小类都写出来：用神是按大类取的，只写小类会让 AI 看不出用神的依据
  const typeText = ctx.matterSubType
    ? `大类：${ctx.matterType} 小类：${ctx.matterSubType}`
    : `类型：${ctx.matterType}`
  lines.push(`【所占】${ctx.matter}（${typeText}）`)
  if (ctx.name) lines.push(`【卦主】${ctx.name}${ctx.gender === 'female' ? '（女）' : '（男）'}`)
  lines.push(`【起卦时间】${ctx.date}（方式：${METHOD_NAMES[ctx.method]}）`)
  // 取盘面上的日建，不再按 ctx.date 重算一遍：两处各算一次容易出现
  // 「六神按辛日起、旬空按别日算」这种看不出来的错位
  lines.push(`【日建】${chart.dayGanZhi} 【旬空】${chart.xunKong}`)
  // 四柱与月建：六爻断旺衰第一层是「月建日辰」，只有日建是不够的。
  // 老快照没有这些字段 → 拼出来是空串，跳过整行
  const pillars = [chart.gzYear, chart.gzMonth, chart.dayGanZhi, chart.gzHour]
    .filter(Boolean)
    .join(' ')
  if (pillars) {
    lines.push(`【四柱】${pillars} 【月建】${chart.monthZhi ?? ''}（月建定旺衰与月破）`)
  }
  lines.push('')
  const benGong = chart.benGongName ? `（${chart.benGongName}宫·${chart.gongWuXing}）` : ''
  const bianGong = chart.bianGongName ? `（${chart.bianGongName}宫）` : ''
  const bian = chart.bianGuaName ? ` 【变卦】${chart.bianGuaName}${bianGong}` : ''
  const hu = chart.huGuaName ? ` 【互卦】${chart.huGuaName}` : ''
  lines.push(`【本卦】${chart.benGuaName}${benGong}${bian}${hu}`)
  lines.push(
    `【世应】世在${POSITION_NAMES[chart.shiPosition - 1] ?? ''}，应在${POSITION_NAMES[chart.yingPosition - 1] ?? ''}`,
  )
  lines.push(
    `【本宫五行】${chart.gongWuXing} 【用神】${chart.yongShen ?? '官鬼'}` +
      `（按用户所选占事类型「${ctx.matterType}」取）`,
  )
  // 卦格 / 卦身 / 神煞：都是「一眼定性」的辅助信息，各一行，缺了就跳过
  if (chart.guaGe) {
    lines.push(`【卦格】${chart.guaGe === 'chong' ? '六冲卦（事多散、快）' : '六合卦（事多聚、缓）'}`)
  }
  if (chart.guaShen) {
    lines.push(`【卦身】${chart.guaShen}（取象用，非吉凶依据）`)
  }
  const ss = (chart.shenSha ?? []).filter((s) => s.zhi.length)
  if (ss.length) {
    lines.push(
      `【神煞·按日干支】${ss.map((s) => `${s.name}${s.zhi.join('')}`).join(' ')}` +
        '（驿马桃花按日支三合局、日禄贵人按日干；仅作参看，不作吉凶定论）',
    )
  }
  lines.push('')
  lines.push('【装卦】自下而上：')
  // 盘面自上而下是上爻→初爻，这里按阅读顺序反转输出
  for (const row of [...chart.rows].reverse()) {
    const mark = row.shi ? '（世）' : row.ying ? '（应）' : ''
    const move = row.moving ? ` 动→${row.bianGanZhi ?? ''}${row.bianLiuQin ?? ''}` : ''
    // 静爻的变卦六亲也带上：变卦是完整一卦，判断「动爻变出什么」时常要对照
    const bianStatic =
      !row.moving && row.bianGanZhi ? ` （变卦位：${row.bianLiuQin ?? ''}${row.bianGanZhi}）` : ''
    const fu = row.fuShen
      ? ` 伏神：${row.fuShenLiuQin ?? ''}${row.fuShenGanZhi ?? ''}（伏于此爻下）`
      : ''
    const po = row.yuePo ? ' 月破' : ''
    lines.push(
      `  ${row.positionName} ${row.liuShen} ${row.benLiuQin}${row.benGanZhi}${mark}${po}${fu}${move}${bianStatic}`,
    )
  }
  lines.push('')
  lines.push('【取用约定】')
  lines.push(`用神已按用户选定的占事类型「${ctx.matterType}」确定为「${chart.yongShen ?? '官鬼'}」。`)
  lines.push(
    '如果你认为取用可商榷（例如用户问升职却选了求财类），可以在开头用一句话提示，' +
      '但后续解读一律以用户所选类型为准 —— 不要自行改用神再据此下结论。',
  )
  // 说「改选类型」而不是「重新起卦」：排盘页能直接切类型，用神随之重算
  lines.push('用户可以在排盘页直接改选占事类型（无需重新起卦），改完用神随之变化。')
  lines.push('')
  lines.push('请依次说明：用神与世爻的状态、动爻的含义、事体吉凶、应期，以及可操作的建议。')
  const structure = insightStructureRule(sections)
  if (structure !== '') {
    lines.push('', structure)
  }
  return lines.join('\n')
}
