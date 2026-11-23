/**
 * 奇门 AI 断局提示词（与六爻的 buildLiuYaoPrompt 同级）。
 *
 * 先盘后断：整盘结构化注入 → 用神先行（日干为求测人、时干为所问之事）→
 * 吉凶有据（只引用盘面上有的格局与标记）→ 趋避建议 → 免责声明由 chat 组件外层承担。
 */

import type { QimenChart, QimenGong } from './types'

/** 传统盘面显示顺序：上离下坎、左震右兑（3×3 三行） */
export const DISPLAY_GRID: number[][] = [
  [4, 9, 2],
  [3, 5, 7],
  [8, 1, 6]
]

function gongLine(g: QimenGong): string {
  const parts: string[] = []
  parts.push(`${g.gongName}${g.fangwei}`)
  if (g.shen) parts.push(g.shen)
  if (g.xing) parts.push(g.xing)
  // 日家只排八门、无天地盘干；空值时不写，否则会出现「天/地」空壳
  if (g.tianGan || g.diGan) parts.push(`天${g.tianGan}/地${g.diGan}`)
  // 暗干（转盘专有）：不给的话模型会把「天盘干」当唯一显干，暗中的生克线索全丢
  if (g.anGan) parts.push(`暗${g.anGan}`)
  if (g.men) parts.push(g.men)
  const marks: string[] = []
  if (g.kongMark) marks.push('日空')
  if (g.shiKong) marks.push('时空')
  if (g.maMark) marks.push('日马')
  if (marks.length) parts.push(`(${marks.join(',')})`)
  if (g.qinGan) parts.push(`天禽寄${g.qinGan}`)
  // 有定名的格局才写（表外组合在 keYing.ts 里就不给名字，这里自然也不会编）
  // 断语（第二数据源元亨利贞网 81 条）只随格局名一起给，且截断到首句，避免提示词过长
  if (g.keYing?.geju) {
    const dy = g.keYing.duanYu ? `：${g.keYing.duanYu.split(/[。；;]/)[0]}` : ''
    parts.push(`〔${g.keYing.geju}${dy}〕`)
  } else if (g.keYing?.duanYu) {
    // 表外组合但有断语 —— 不给格局名，只给古籍描述，避免模型据此造名
    parts.push(`〔${g.keYing.pair} ${g.keYing.duanYu.split(/[。；;]/)[0]}〕`)
  }
  return parts.join(' ')
}

/** 组装断局 prompt */
export function buildQimenPrompt(
  chart: QimenChart,
  ctx: {
    matter: string
    matterType?: string
    matterSubType?: string
    name?: string
    gender?: 'male' | 'female'
    /** 起局地点（启用真太阳时时一并注入，便于模型理解时柱依据） */
    place?: string
  }
): string {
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
  // 飞盘是另一套布盘体系（九星八门飞布、九神九位含中宫、八门含中门），提示词必须点明，
  // 否则模型会按转盘的「五寄坤二 / 八神」逻辑去读盘，结论会错。
  // 日家只排八门，既非转盘也非飞盘，写「转盘」会误导
  const panText = chart.riJia ? '八门择日' : chart.pan === 'fei' ? '飞盘' : '转盘'
  lines.push(
    `请以奇门遁甲（${jiaText}${chart.riJia ? '' : '·' + panText}）理论解读下面这一局，给出有针对性的判断与建议。`
  )
  lines.push('')
  const typeText = ctx.matterSubType
    ? `大类：${ctx.matterType}　小类：${ctx.matterSubType}`
    : ctx.matterType
    ? `类型：${ctx.matterType}`
    : ''
  lines.push(`【所占】${ctx.matter}${typeText ? `（${typeText}）` : ''}`)
  if (ctx.name) {
    lines.push(`【求测人】${ctx.name}${ctx.gender === 'female' ? '（女）' : '（男）'}`)
  }
  // 真太阳时换算过就把依据写明：否则模型会把「北京时间」当成当地实际时间，
  // 在应期与时辰判断上给出前后矛盾的结论。
  const tsText = chart.trueSolarOffset
    ? `　【真太阳时】${chart.trueSolarOffset > 0 ? '+' : ''}${chart.trueSolarOffset} 分钟${
        ctx.place ? `（${ctx.place}）` : ''
      }`
    : ''
  lines.push(
    `【起局】${chart.solarText}（农历 ${chart.lunarText}）　【四柱】` +
      chart.pillars.map((p) => p.gan + p.zhi).join(' ') +
      tsText
  )
  if (chart.riJia) {
    // 日家只排八门：没有值符星/值使门，写出来会变成 undefined
    lines.push(`【局象】${chart.juText}　【旬首】${chart.xunShou}（${chart.xunShouYi}）　【八门盘】见下`)
  } else {
    lines.push(
      `【局象】${chart.juText}　【旬首】${chart.xunShou}（${chart.xunShouYi}）　` +
        `【值符】${chart.zhiFuXing}落${chart.zhiFuGong}宫　【值使】${chart.zhiShiMen}落${chart.zhiShiGong}宫`
    )
  }
  // 定局法必须写明：拆补／茅山／置闰 三法在同一时刻可能给出不同局数，
  // 不点明模型会拿「节气+符头」的默认口径去核对，得出「盘与时间不符」的错误结论。
  if (chart.dingJuDetail) {
    lines.push(`【定局】${chart.dingJuDetail}`)
  }
  // 刻家：一时辰 12 刻、每刻 10 分钟，刻干支替代时干支参与定局与布盘 ——
  // 不写明的话模型会拿「时柱」去核对盘面，得出「盘与时间不符」的错误结论。
  if (chart.keInfo) {
    lines.push(
      `【起局单位】刻家 · 刻干支 ${chart.keInfo.ganZhi}（一时辰 12 刻、每刻 10 分钟，本局为第 ${chart.keInfo.index} 刻）；` +
        `定局与布盘均以刻干支为准，时柱仅用于确定所属时辰`
    )
  }
  // 分家：一时辰 12 分、每分 10 分钟，分干支**整根替代**时柱参与旬首/空马/徽章/布盘 ——
  // 比刻家更彻底（刻家只换定局用的刻支），不点明模型会认为「旬首与盘面不符」。
  if (chart.fenInfo) {
    lines.push(
      `【起局单位】分家 · 分干支 ${chart.fenInfo.ganZhi}（一时辰 12 分、每分 10 分钟，本局为第 ${chart.fenInfo.index} 分）；` +
        `旬首、空亡、驿马、徽章与布盘均以分干支为准，阴遁/阳遁按时辰支分界、局数用分家固定三元表（不按节气）`
    )
  }
  // 年家：一元 60 年共用一局、恒阴遁，值符随年干、值使随年支；
  // 不点明模型会拿「当天节气+时柱」去核对，得出「盘与时间不符」的结论。
  if (chart.jia === 'nian') {
    lines.push(
      `【起局单位】年家 · ${chart.pillars[0].gan}${chart.pillars[0].zhi}年（一元 60 年共用一局、恒阴遁；值符随年干、值使随年支；局数按三元取阴一/阴四/阴七）`
    )
  }
  // 日家：只排八门（八门择日），无九星/八神/天地盘干，也谈不上值符值使。
  if (chart.riJia) {
    const sch = chart.riJia.school === 'numberSum' ? '数余法' : '三日一局'
    lines.push(
      `【起局单位】日家 · ${sch} · 日柱 ${chart.riJia.dayGanZhi} · 起休门于第 ${chart.riJia.startGong} 宫；` +
        `本盘只排八门（八门择日），**无九星八神与天地盘干、无值符值使**，请勿按星神干推演；三吉方（休/生/开）在 ${chart.riJia.jiFang.join('、')} 宫`
    )
  }
  if (chart.badges.length) {
    lines.push(`【盘面标记】${chart.badges.map((b) => b.text).join('、')}`)
  }
  lines.push(`【日空】${chart.riKong}　【时空】${chart.shiKong}　【日马】${chart.riMa}　【时马】${chart.shiMa}`)
  lines.push('')
  lines.push(
    `【九宫盘】（传统方位：上离下坎、左震右兑；每宫：宫名方位 ${
      chart.riJia ? '八门' : (chart.pan === 'fei' ? '九神' : '八神') + ' 九星 天盘干/地盘干 八门'
    } 标记）`
  )
  for (const row of DISPLAY_GRID) {
    lines.push('  ' + row.map((n) => gongLine(chart.gongs[n - 1])).join(' ｜ '))
  }
  lines.push('')
  lines.push('【取用约定】')
  lines.push(
    chart.riJia
      ? '日家以八门论方位吉凶：休/生/开为三吉方，宜往其方行事；死/惊/伤/杜为凶方，宜避。以日干为求测人。'
      : '日干为求测人、时干为所问之事；结合所占之事选取用神（如问财看生门与戊、问婚姻看六合与乙庚）。'
  )
  lines.push(
    chart.riJia
      ? '空亡与驿马标记已按日柱判定；日家不论伏吟/反吟/五不遇时，请以八门方位为唯一依据。'
      : '盘面标记（伏吟/反吟/五不遇时/空亡/驿马）已按古典口径判定，请以此为据展开，不要自行重排盘面。'
  )
  lines.push('')
  lines.push(
    chart.riJia
      ? '请依次说明：今日总体宜忌、三吉方与凶方分别适合/忌讳做什么、结合所问之事该往何方何时行事，并给出具体可操作建议。'
      : '请依次说明：大局走势（值符值使与格局）、用神落宫状态、关键宫位克应、事体吉凶与应期，以及方位/时机方面的可操作建议。'
  )
  // 篇幅约束：不加这一句时实测模型会写出上万字（单次生成曾超 4 分钟），
  // 既拖长用户等待又抬 token 成本；约束后 800-1200 字仍能覆盖全部要点。
  lines.push(
    '【篇幅】全文控制在 800-1200 字：分 5-6 段、每段 2-3 句；只展开与用神和所问之事相关的关键宫位，不要逐宫罗列，不要复述盘面原始数据。'
  )
  lines.push('本解读仅供传统文化研究参考。')
  return lines.join('\n')
}
