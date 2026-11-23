/**
 * 奇门断局提示词。
 *
 * <p>先盘后断：整盘结构化注入 → 用神先行（日干为求测人、时干为所问之事）→
 * 吉凶有据（只引用盘面上有的格局与标记）→ 趋避建议。</p>
 *
 * <p>移植自 `agent-miniapp/src/utils/qimen/prompt.ts`，未改结构；仅把 i18n 文案
 * 换成中文常量，并按 PC 端不需要的字段删减。</p>
 */

import { insightStructureRule, type InsightSectionNode } from '@/ai/insight-config'
import { DISPLAY_GRID } from './constants'
import type { QimenChart, QimenGong } from './types'

function gongLine(g: QimenGong | undefined): string {
  if (g === undefined) return ''
  const parts: string[] = [`${g.gongName}${g.fangwei}`]
  if (g.shen) parts.push(g.shen)
  if (g.xing) parts.push(g.xing)
  // 日家只排八门、无天地盘干；空值时不写，否则会出现「天/地」空壳
  if (g.tianGan || g.diGan) parts.push(`天${g.tianGan}/地${g.diGan}`)
  // 暗干（转盘专有）：不给的话模型会把天盘干当唯一显干，暗中的生克线索全丢
  if (g.anGan) parts.push(`暗${g.anGan}`)
  if (g.men) parts.push(g.men)
  const marks: string[] = []
  if (g.kongMark) marks.push('日空')
  if (g.shiKong) marks.push('时空')
  if (g.maMark) marks.push('日马')
  if (marks.length) parts.push(`(${marks.join(',')})`)
  if (g.qinGan) parts.push(`天禽寄${g.qinGan}`)
  // 有定名的格局才写；表外组合只给断语，避免模型据此造名
  if (g.keYing?.geju) {
    const dy = g.keYing.duanYu ? `：${g.keYing.duanYu.split(/[。；;]/)[0]}` : ''
    parts.push(`〔${g.keYing.geju}${dy}〕`)
  } else if (g.keYing?.duanYu) {
    parts.push(`〔${g.keYing.pair} ${g.keYing.duanYu.split(/[。；;]/)[0]}〕`)
  }
  return parts.join(' ')
}

export interface QimenPromptContext {
  matter: string
  matterType?: string
  matterSubType?: string
  name?: string
  gender?: 'male' | 'female'
  place?: string
}

/** 组装断局提示词 */
export function buildQimenPrompt(chart: QimenChart, ctx: QimenPromptContext, sections: InsightSectionNode[] = []): string {
  const lines: string[] = []
  const jiaText =
    chart.jia === 'ke'
      ? '刻家（以刻为起局单位）'
      : chart.jia === 'fen'
        ? '分家（以分为起局单位）'
        : chart.jia === 'nian'
          ? '年家（以年为起局单位）'
          : chart.jia === 'ri'
            ? '日家（八门择日）'
            : '时家'
  // 飞盘是另一套布盘体系（九星八门飞布、九神九位含中宫），必须点明，
  // 否则模型会按转盘的「五寄坤二 / 八神」逻辑读盘
  const panText = chart.riJia ? '八门择日' : chart.pan === 'fei' ? '飞盘' : '转盘'
  lines.push(
    `请以奇门遁甲（${jiaText}${chart.riJia ? '' : '·' + panText}）理论解读下面这一局，给出有针对性的判断与建议。`,
  )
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

  // 真太阳时换算过就把依据写明，否则模型会把「北京时间」当当地实际时间
  const tsText = chart.trueSolarOffset
    ? ` 【真太阳时】${chart.trueSolarOffset > 0 ? '+' : ''}${chart.trueSolarOffset} 分钟${
        ctx.place ? `（${ctx.place}）` : ''
      }`
    : ''
  lines.push(
    `【起局】${chart.solarText}（农历 ${chart.lunarText}） 【四柱】` +
      chart.pillars.map((p) => p.gan + p.zhi).join(' ') +
      tsText,
  )

  if (chart.riJia) {
    // 日家只排八门：没有值符星/值使门，写出来会变成 undefined
    lines.push(`【局象】${chart.juText} 【旬首】${chart.xunShou}（${chart.xunShouYi}） 【八门盘】见下`)
  } else {
    lines.push(
      `【局象】${chart.juText} 【旬首】${chart.xunShou}（${chart.xunShouYi}） ` +
        `【值符】${chart.zhiFuXing ?? ''}落${chart.zhiFuGong ?? ''}宫 【值使】${chart.zhiShiMen ?? ''}落${chart.zhiShiGong ?? ''}宫`,
    )
  }

  // 定局法必须写明：三法在同一时刻可能给出不同局数
  if (chart.dingJuDetail) {
    lines.push(`【定局】${chart.dingJuDetail}`)
  }
  // 刻家：刻干支参与定局与布盘，不写明模型会拿时柱核对
  if (chart.keInfo) {
    lines.push(
      `【起局单位】刻家 · 刻干支 ${chart.keInfo.ganZhi}（一时辰 12 刻、每刻 10 分钟，本局为第 ${chart.keInfo.index} 刻）；` +
        '定局与布盘均以刻干支为准，时柱仅用于确定所属时辰',
    )
  }
  // 分家：分干支整根替代时柱
  if (chart.fenInfo) {
    lines.push(
      `【起局单位】分家 · 分干支 ${chart.fenInfo.ganZhi}（一时辰 12 分、每分 10 分钟，本局为第 ${chart.fenInfo.index} 分）；` +
        '旬首、空亡、驿马、徽章与布盘均以分干支为准，阴遁/阳遁按时辰支分界、局数用分家固定三元表（不按节气）',
    )
  }
  if (chart.jia === 'nian') {
    const year = chart.pillars[0]
    lines.push(
      `【起局单位】年家 · ${year.gan}${year.zhi}年（一元 60 年共用一局、恒阴遁；值符随年干、值使随年支；局数按三元取阴一/阴四/阴七）`,
    )
  }
  if (chart.riJia) {
    const school = chart.riJia.school === 'numberSum' ? '数余法' : '三日一局'
    lines.push(
      `【起局单位】日家 · ${school} · 日柱 ${chart.riJia.dayGanZhi} · 起休门于第 ${chart.riJia.startGong} 宫；` +
        `本盘只排八门（八门择日），无九星八神与天地盘干、无值符值使，请勿按星神干推演；三吉方（休/生/开）在 ${chart.riJia.jiFang.join('、')} 宫`,
    )
  }

  if (chart.badges.length) {
    lines.push(`【盘面标记】${chart.badges.map((b) => b.text).join('、')}`)
  }
  lines.push(`【日空】${chart.riKong} 【时空】${chart.shiKong} 【日马】${chart.riMa} 【时马】${chart.shiMa}`)
  lines.push('')
  lines.push(
    `【九宫盘】（传统方位：上离下坎、左震右兑；每宫：宫名方位 ${
      chart.riJia ? '八门' : (chart.pan === 'fei' ? '九神' : '八神') + ' 九星 天盘干/地盘干 八门'
    } 标记）`,
  )
  for (const row of DISPLAY_GRID) {
    lines.push('  ' + row.map((n) => gongLine(chart.gongs[n - 1])).join(' ｜ '))
  }
  lines.push('')
  lines.push('【取用约定】')
  lines.push(
    chart.riJia
      ? '日家以八门论方位吉凶：休/生/开为三吉方，宜往其方行事；死/惊/伤/杜为凶方，宜避。以日干为求测人。'
      : '日干为求测人、时干为所问之事；结合所占之事选取用神（如问财看生门与戊、问婚姻看六合与乙庚）。',
  )
  lines.push(
    chart.riJia
      ? '空亡与驿马标记已按日柱判定；日家不论伏吟/反吟/五不遇时，请以八门方位为唯一依据。'
      : '盘面标记（伏吟/反吟/五不遇时/空亡/驿马）已按古典口径判定，请以此为据展开，不要自行重排盘面。',
  )
  lines.push('')
  lines.push(
    chart.riJia
      ? '请依次说明：今日总体宜忌、三吉方与凶方分别适合/忌讳做什么、结合所问之事该往何方何时行事，并给出具体可操作建议。'
      : '请依次说明：大局走势（值符值使与格局）、用神落宫状态、关键宫位克应、事体吉凶与应期，以及方位/时机方面的可操作建议。',
  )
  // 篇幅约束：不加这一句实测模型会写出上万字（单次生成曾超 4 分钟）
  lines.push(
    '【篇幅】全文控制在 800-1200 字：分 5-6 段、每段 2-3 句；只展开与用神和所问之事相关的关键宫位，不要逐宫罗列，不要复述盘面原始数据。',
  )
  lines.push('本解读仅供传统文化研究参考。')
  const structure = insightStructureRule(sections)
  if (structure !== '') {
    lines.push('', structure)
  }
  return lines.join('\n')
}
