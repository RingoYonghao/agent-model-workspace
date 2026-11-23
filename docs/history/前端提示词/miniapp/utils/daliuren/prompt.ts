/**
 * 大六壬 AI 断课 prompt 构造 + 方盘栅格。
 *
 * <p>与奇门 {@code buildQimenPrompt} 同级：先盘后断 —— 整盘结构化注入，
 * 模型只做解读、不重排盘面。</p>
 */

import { KONG_CHAR } from './constants'
import type { DlrChart } from './types'

/**
 * 天地盘方盘栅格（4×4 环布，中宫 2×2 留空）。
 *
 * <p>传统排法：巳在左上，顺时针 巳午未申 / 酉 / 戌 / 亥子丑寅（自右向左）/ 卯 / 辰。
 * {@code null} 表示中宫格，由页面放局数与月将信息。</p>
 */
export const PAN_GRID: Array<Array<string | null>> = [
  ['巳', '午', '未', '申'],
  ['辰', null, null, '酉'],
  ['卯', null, null, '戌'],
  ['寅', '丑', '子', '亥']
]

/**
 * 组装断课 prompt。
 *
 * @param chart 盘面
 * @param ctx 所占之事与求测人信息
 */
export function buildDaliurenPrompt(
  chart: DlrChart,
  ctx: {
    matter: string
    matterType?: string
    matterSubType?: string
    name?: string
    gender?: 'male' | 'female'
    place?: string
  }
): string {
  const L: string[] = []
  L.push('请以大六壬（九宗门）理论解读下面这一课，给出有针对性的判断与建议。')
  L.push('')

  const typeText = ctx.matterSubType
    ? `大类：${ctx.matterType}　小类：${ctx.matterSubType}`
    : ctx.matterType
      ? `类型：${ctx.matterType}`
      : ''
  L.push(`【所占】${ctx.matter}${typeText ? `（${typeText}）` : ''}`)
  if (ctx.name) {
    L.push(`【求测人】${ctx.name}${ctx.gender === 'female' ? '（女）' : '（男）'}`)
  }

  const ts = chart.trueSolarOffset
    ? `　【真太阳时】${chart.trueSolarOffset > 0 ? '+' : ''}${chart.trueSolarOffset} 分钟${
        ctx.place || chart.place ? `（${ctx.place || chart.place}）` : ''
      }`
    : ''
  L.push(`【起课】${chart.solarText}（农历 ${chart.lunarText}）　【四柱】${chart.pillars.join(' ')}${ts}`)
  L.push(
    `【课体】${chart.method}（${chart.keti}）　【局数】第 ${chart.ju} 局　` +
      `【月将】${chart.jiang}（${chart.jiangName}）　【占时】${chart.shi}（${chart.shiName}）　` +
      `【昼夜】${chart.zhouYe}占　【贵人】${chart.guiRen}`
  )
  L.push(
    `【旬】${chart.xunShou}旬　【空亡】${chart.xunKong}　【驿马】${chart.shenSha.yiMa}` +
      (chart.shenSha.dingMa ? `　【丁马】${chart.shenSha.dingMa}` : '')
  )
  if (chart.benMing || chart.xingNian) {
    L.push(`【本命】${chart.benMing || '—'}　【行年】${chart.xingNian || '—'}（虚岁 ${chart.xuSui}）`)
  }

  L.push('')
  L.push('【四课】（第一课起，格式：上神／下神・天将・克贼）')
  chart.siKe.forEach((k, i) => {
    const rel = k.type === '克' ? '上克下' : k.type === '贼' ? '下克上' : '比和'
    L.push(`  ${'一二三四'[i]}课：${k.up}／${k.low}・${k.jiang}・${rel}`)
  })

  L.push('')
  L.push('【三传】（格式：遁干＋支・天将・六亲・所临地盘宫）')
  const names = ['初传', '中传', '末传']
  chart.sanChuan.forEach((c, i) => {
    const dun = c.kong ? KONG_CHAR : c.dun
    L.push(`  ${names[i]}：${dun}${c.zhi}・${c.jiang}・${c.liuQin}・临${c.gong}宫${c.kong ? '（空亡）' : ''}`)
  })

  L.push('')
  L.push('【天地盘】（地盘宫 → 天盘支・所乘天将）')
  const rows: string[] = []
  for (const g of chart.pan) {
    rows.push(`${g.gong}→${g.tian}·${g.jiang}`)
  }
  L.push('  ' + rows.join('　'))

  L.push('')
  L.push('【取用约定】')
  L.push('日干为求测人，日支为事体；三传为事之初中末（初传事之发端、中传事之过程、末传事之结局）。')
  L.push('以三传与日干的生克、天将吉凶、旬空驿马定吉凶成败；课体（九宗门）已按古典口径判好，请勿自行重排。')
  L.push('空亡之传标注「空亡」，落空者主虚、主迟、主不实，需结合出旬与填实之期参看。')
  L.push('')
  L.push(
    '请依次说明：课体格局与整体气势、三传所示的起因—过程—结局、关键天将（贵人/青龙/白虎/玄武等）的吉凶指向、' +
      '旬空驿马对成败与应期的影响，最后给出可操作的建议与应期（月/日）。'
  )
  L.push('【篇幅】全文控制在 800-1200 字：分 5-6 段、每段 2-3 句；不要逐宫罗列天地盘，不要复述盘面原始数据。')
  L.push('本解读仅供传统文化研究参考。')
  return L.join('\n')
}
