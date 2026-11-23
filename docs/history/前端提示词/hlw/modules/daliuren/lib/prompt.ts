/**
 * 大六壬断课提示词。
 *
 * <p>先盘后断：整盘结构化注入（四课、三传、天地盘映射），模型只做解读、不重排盘面。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/daliuren/prompt.ts`；全角空格改为普通空格以满足 lint。</p>
 */

import { insightStructureRule, type InsightSectionNode } from '@/ai/insight-config'
import { KONG_CHAR } from './constants'
import type { DlrChart } from './types'

export interface DlrPromptContext {
  matter: string
  matterType?: string
  matterSubType?: string
  name?: string
  gender?: 'male' | 'female'
  place?: string
}

export function buildDaliurenPrompt(chart: DlrChart, ctx: DlrPromptContext, sections: InsightSectionNode[] = []): string {
  const lines: string[] = []
  lines.push('请以大六壬（九宗门）理论解读下面这一课，给出有针对性的判断与建议。')
  lines.push('')

  const typeText = ctx.matterSubType
    ? `大类：${ctx.matterType} 小类：${ctx.matterSubType}`
    : ctx.matterType
      ? `类型：${ctx.matterType}`
      : ''
  lines.push(`【所占】${ctx.matter}${typeText ? `（${typeText}）` : ''}`)
  if (ctx.name) {
    lines.push(`【求测人】${ctx.name}${ctx.gender === 'female' ? '（女）' : '（男）'}`)
  }

  const ts = chart.trueSolarOffset
    ? ` 【真太阳时】${chart.trueSolarOffset > 0 ? '+' : ''}${chart.trueSolarOffset} 分钟${
        ctx.place ?? chart.place
      }`
    : ''
  lines.push(`【起课】${chart.solarText}（农历 ${chart.lunarText}） 【四柱】${chart.pillars.join(' ')}${ts}`)
  lines.push(
    `【课体】${chart.method}（${chart.keti}） 【局数】第 ${chart.ju} 局 ` +
      `【月将】${chart.jiang}（${chart.jiangName}） 【占时】${chart.shi}（${chart.shiName}） ` +
      `【昼夜】${chart.zhouYe}占 【贵人】${chart.guiRen}`,
  )
  lines.push(
    `【旬】${chart.xunShou}旬 【空亡】${chart.xunKong} 【驿马】${chart.shenSha.yiMa}` +
      (chart.shenSha.dingMa ? ` 【丁马】${chart.shenSha.dingMa}` : ''),
  )
  if (chart.benMing || chart.xingNian) {
    lines.push(`【本命】${chart.benMing || '—'} 【行年】${chart.xingNian || '—'}（虚岁 ${chart.xuSui}）`)
  }

  lines.push('')
  lines.push('【四课】（第一课起，格式：上神／下神・天将・克贼）')
  chart.siKe.forEach((ke, index) => {
    const rel = ke.type === '克' ? '上克下' : ke.type === '贼' ? '下克上' : '比和'
    lines.push(`  ${'一二三四'[index]}课：${ke.up}／${ke.low}・${ke.jiang}・${rel}`)
  })

  lines.push('')
  lines.push('【三传】（格式：遁干＋支・天将・六亲・所临地盘宫）')
  const names = ['初传', '中传', '末传']
  chart.sanChuan.forEach((chuan, index) => {
    const dun = chuan.kong ? KONG_CHAR : chuan.dun
    lines.push(
      `  ${names[index] ?? ''}：${dun}${chuan.zhi}・${chuan.jiang}・${chuan.liuQin}・临${chuan.gong}宫${chuan.kong ? '（空亡）' : ''}`,
    )
  })

  lines.push('')
  lines.push('【天地盘】（地盘宫 → 天盘支・所乘天将）')
  lines.push('  ' + chart.pan.map((gong) => `${gong.gong}→${gong.tian}·${gong.jiang}`).join(' '))

  lines.push('')
  lines.push('【取用约定】')
  lines.push('日干为求测人，日支为事体；三传为事之初中末（初传事之发端、中传事之过程、末传事之结局）。')
  lines.push('以三传与日干的生克、天将吉凶、旬空驿马定吉凶成败；课体（九宗门）已按古典口径判好，请勿自行重排。')
  lines.push('空亡之传标注「空亡」，落空者主虚、主迟、主不实，需结合出旬与填实之期参看。')
  lines.push('')
  lines.push(
    '请依次说明：课体格局与整体气势、三传所示的起因—过程—结局、关键天将（贵人/青龙/白虎/玄武等）的吉凶指向、' +
      '旬空驿马对成败与应期的影响，最后给出可操作的建议与应期（月/日）。',
  )
  lines.push('【篇幅】全文控制在 800-1200 字：分 5-6 段、每段 2-3 句；不要逐宫罗列天地盘，不要复述盘面原始数据。')
  lines.push('本解读仅供传统文化研究参考。')
  const structure = insightStructureRule(sections)
  if (structure !== '') {
    lines.push('', structure)
  }
  return lines.join('\n')
}
