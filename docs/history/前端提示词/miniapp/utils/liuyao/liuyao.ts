/**
 * 六爻装卦：纳甲、六亲、六神、世应、变卦、互卦、用神、旬空。
 *
 * <p><b>纯函数、零依赖</b>：不 import 八字引擎的任何东西，也不发请求。
 * 输入六个爻 + 起卦时间，输出完整盘面 —— 与 {@code utils/bazi} 的定位一致，
 * 这样两个术数引擎可以各自演进，不会互相牵连。</p>
 *
 * <p><b>历法数据从哪来</b>：日建（干支）需要农历/干支换算，复用
 * {@code utils/bazi/lunarDate} 与 {@code utils/bazi/calendar} 中<b>与术数无关</b>的
 * 基础换算（年干支、月干支、日干支、时辰）—— 那是公共历法，不是八字的私有财产。
 * 装卦逻辑本身全部在本文件。</p>
 */

import { buildPillars } from '@/utils/lunisolar/engine/pillars'
import { shenShaTargets } from '@/utils/lunisolar/engine/shensha'
import type { BaziDateInput } from '@/utils/lunisolar/types'
import { BA_GUA, findGua, yingOfShi, type BaGuaKey } from './gua64'
import { YAO, isMoving, isYang, type GuaRow, type LiuYaoChart, type QiGuaMethod, type YaoState } from './types'

/** 十天干 */
const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
/** 十二地支 */
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']
/** 地支五行 */
const ZHI_WUXING: Record<string, string> = {
  子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火',
  午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水'
}
/** 天干五行 */
const GAN_WUXING: Record<string, string> = {
  甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土',
  庚: '金', 辛: '金', 壬: '水', 癸: '水'
}
/**
 * 六神起点（初爻的六神，按日建天干定）。
 *
 * 歌诀：甲乙起青龙，丙丁起朱雀，戊起勾陈，己起螣蛇，庚辛起白虎，壬癸起玄武。
 *
 * 注意「戊」与「己」不同、「庚辛」与「壬癸」也不同 —— 早先把己并进戊、
 * 庚辛并进己、壬癸并进庚辛，导致辛日（及其他四组）整盘六神错一位。
 * 实测：辛未日应「初爻白虎」却排成「初爻螣蛇」。
 */
const LIU_SHEN_START: Record<string, number> = {
  甲: 0, 乙: 0, // 青龙
  丙: 1, 丁: 1, // 朱雀
  戊: 2, // 勾陈
  己: 3, // 螣蛇
  庚: 4, 辛: 4, // 白虎
  壬: 5, 癸: 5 // 玄武
}
const LIU_SHEN = ['青龙', '朱雀', '勾陈', '螣蛇', '白虎', '玄武']

/**
 * 六亲 / 六神的术语键。
 *
 * <p>中文是算出来的权威值（提示词发给 AI 时也用它），术语键只给界面按语言显示用 ——
 * 术数专有词没有公认英译，交给 AI 翻会前后摇摆，而词典是运营可维护的。</p>
 */
const LIU_QIN_CODES: Record<string, string> = {
  父母: 'liuqin.fuMu',
  兄弟: 'liuqin.xiongDi',
  子孙: 'liuqin.ziSun',
  妻财: 'liuqin.qiCai',
  官鬼: 'liuqin.guanGui'
}

const LIU_SHEN_CODES: Record<string, string> = {
  青龙: 'liushen.qingLong',
  朱雀: 'liushen.zhuQue',
  勾陈: 'liushen.gouChen',
  螣蛇: 'liushen.tengShe',
  白虎: 'liushen.baiHu',
  玄武: 'liushen.xuanWu'
}

/** 爻位名 */
const POSITION_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻']

/** 阳支（用于卦身起法：阳世从子起、阴世从午起） */
const YANG_ZHI = new Set(['子', '寅', '辰', '午', '申', '戌'])

/**
 * 六冲的地支对（初四 / 二五 / 三上 三对全冲即六冲卦）。
 *
 * <p><b>为什么不维护 18 卦表</b>：六冲/六合完全由纳甲地支决定，直接判
 * 「三对地支是否全冲/全合」比抄一张 18 卦清单更可靠 —— 清单会抄错、也会随
 * 八宫表修正而失效（本次就修正过需/谦/比三卦的宫位）。
 * 用这条判据推导 64 卦，恰好得到典籍的 10 冲 + 8 合，可反向自证。</p>
 */
const CHONG_PAIRS = new Set([
  '子午', '午子', '丑未', '未丑', '寅申', '申寅',
  '卯酉', '酉卯', '辰戌', '戌辰', '巳亥', '亥巳'
])
/** 六合的地支对（子丑、寅亥、卯戌、辰酉、巳申、午未） */
const HE_PAIRS = new Set([
  '子丑', '丑子', '寅亥', '亥寅', '卯戌', '戌卯',
  '辰酉', '酉辰', '巳申', '申巳', '午未', '未午'
])

/** 地支相冲的另一支（月破判定用） */
function chongZhiOf(zhi: string): string {
  const i = ZHI.indexOf(zhi)
  return i < 0 ? '' : ZHI[(i + 6) % 12]
}

/**
 * 纳甲：八卦各爻的地支（内卦从初爻起，外卦从四爻起）。
 *
 * <p>规律：乾内甲子、坎内戊辰… 每个八卦的内卦三爻取对应天干的三正支，
 * 外卦三爻取该天干的四正支。这是装卦的地基，错一位整盘全错。</p>
 */
const NA_JIA: Record<string, string[]> = {
  qian: ['子', '寅', '辰', '午', '申', '戌'],
  dui:  ['巳', '卯', '丑', '亥', '酉', '未'],
  li:   ['卯', '丑', '亥', '酉', '未', '巳'],
  zhen: ['子', '寅', '辰', '午', '申', '戌'],
  xun:  ['丑', '亥', '酉', '未', '巳', '卯'],
  kan:  ['寅', '辰', '午', '申', '戌', '子'],
  gen:  ['辰', '午', '申', '戌', '子', '寅'],
  kun:  ['未', '巳', '卯', '丑', '亥', '酉']
}

/**
 * 纳甲的天干：[内卦三爻的干, 外卦三爻的干]。
 *
 * 八纯卦里只有乾、坤内外异干 —— 乾内甲外壬、坤内乙外癸；
 * 其余六卦内外同干（震庚、巽辛、坎戊、离己、艮丙、兑丁）。
 *
 * 早先乾写成「甲甲」、坤写成「乙乙」，导致乾为天外卦排成甲午/甲申/甲戌
 * （正确是壬午/壬申/壬戌）。
 */
const NA_JIA_GAN: Record<string, [string, string]> = {
  qian: ['甲', '壬'], dui: ['丁', '丁'], li: ['己', '己'], zhen: ['庚', '庚'],
  xun: ['辛', '辛'], kan: ['戊', '戊'], gen: ['丙', '丙'], kun: ['乙', '癸']
}

/** 由五行生克推六亲（以本宫五行为"我"） */
function liuQinOf(wo: string, ta: string): string {
  if (wo === ta) return '兄弟'
  const sheng: Record<string, string> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }
  const shengWo = Object.keys(sheng).find((k) => sheng[k] === wo)
  const woSheng = sheng[wo]
  if (ta === woSheng) return '子孙'   // 我生者
  if (ta === shengWo) return '父母'   // 生我者
  const ke: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }
  if (ta === ke[wo]) return '妻财'    // 我克者
  return '官鬼'                        // 克我者
}

/**
 * 由占事类型选用神：问事不同，看的六亲不同。
 *
 * <p><b>情感婚姻要分男女</b>：男问感情以妻财为用（妻财 = 妻/女友），
 * 女问感情以官鬼为用（官鬼 = 夫/男友）。早先不分男女一律取官鬼，
 * 男问就会得出「官鬼代表女方」这种自我矛盾的解读 —— 用神本身就是
 * 「所问之人」的代号，取错等于问错了对象。</p>
 *
 * @param matterType 占事大类
 * @param gender     卦主性别；情感婚姻必须给，缺省按女命取官鬼（宁可按常见问法）
 */
export function pickYongShen(matterType: string, gender?: 'male' | 'female'): string {
  if (matterType === '情感婚姻') {
    return gender === 'male' ? '妻财' : '官鬼'
  }
  const map: Record<string, string> = {
    财运事业: '妻财', 健康家宅: '子孙', 出行寻访: '父母', 特殊杂占: '兄弟'
  }
  return map[matterType] || '官鬼'
}

/**
 * 装卦主入口。
 *
 * @param yaos       六个爻，自下而上（初爻在前）
 * @param method     起卦方式
 * @param date       起卦时间（yyyy-MM-dd HH:mm）
 * @param matterType 占事类型（大类名，用于选用神）
 * @param gender     卦主性别：情感婚姻的用神分男女（男取妻财、女取官鬼）
 */
export function buildLiuYaoChart(
  yaos: YaoState[],
  method: QiGuaMethod,
  date: string,
  matterType = '特殊杂占',
  gender?: 'male' | 'female'
): LiuYaoChart {
  // ① 本卦六爻阴阳（自下而上）
  const benYang = yaos.map(isYang)
  const benGua = findGua(benYang)
  if (!benGua) {
    throw new Error('六爻数据异常：无法确定卦象')
  }

  // ② 变卦：动爻阴阳取反
  const movingIdx = yaos.map((y, i) => (isMoving(y) ? i : -1)).filter((i) => i >= 0)
  const bianYang = benYang.map((v, i) => (movingIdx.includes(i) ? !v : v))
  const bianGua = movingIdx.length ? findGua(bianYang) : undefined

  // ③ 互卦：二三四爻为下卦、三四五爻为上卦
  const huYang = [benYang[1], benYang[2], benYang[3], benYang[2], benYang[3], benYang[4]]
  const huGua = findGua(huYang)

  // ④ 四柱（年月日时）+ 旬空。日建仍取自同一处，六神与旬空都跟着它走
  const p = pillarsOf(date)
  const dayGanZhi = p.day
  const monthZhi = p.month[1] ?? ''
  const xunKong = xunKongOf(dayGanZhi)

  // ⑤ 世应
  const shi = benGua.shi
  const ying = yingOfShi(shi)

  // ⑥ 六神起点（按日建天干）
  const shenStart = LIU_SHEN_START[dayGanZhi[0]] ?? 0

  // ⑦ 装各行
  const gongWuXing = BA_GUA[benGua.gong].element
  // 变卦宫五行：变卦六亲一律以**本卦**宫为「我」（与站点一致），这里只用于展示变卦宫
  const bianGongWuXing = bianGua ? BA_GUA[bianGua.gong].element : undefined
  // 伏神：本卦缺哪个六亲，就伏在本宫首卦同六亲那一爻下
  const benLiuQinSet = new Set(
    yaos.map((_, i) =>
      liuQinOf(gongWuXing, ZHI_WUXING[NA_JIA[i < 3 ? benGua.lower : benGua.upper][i]])
    )
  )
  const fuShenList = fuShenOf(benGua.gong, benLiuQinSet, gongWuXing)
  const fuShenByPos = new Map(fuShenList.map((f) => [f.pos, f]))

  const rows: GuaRow[] = yaos.map((yao, i) => {
    // 纳甲分上下卦：初~三爻取下卦，四~上爻取上卦（纳甲表每卦六爻：内卦三爻 + 外卦三爻）
    const guaKey = i < 3 ? benGua.lower : benGua.upper
    const benZhi = NA_JIA[guaKey][i]
    const benGan = NA_JIA_GAN[guaKey][i < 3 ? 0 : 1]
    const benGanZhi = benGan + benZhi
    const benWuXing = ZHI_WUXING[benZhi]
    const liuQin = liuQinOf(gongWuXing, benWuXing)
    const row: GuaRow = {
      position: i + 1,
      positionName: POSITION_NAMES[i],
      benGanZhi,
      benLiuQin: liuQin,
      benLiuQinCode: LIU_QIN_CODES[liuQin],
      benWuXing,
      liuShen: LIU_SHEN[(shenStart + i) % 6],
      liuShenCode: LIU_SHEN_CODES[LIU_SHEN[(shenStart + i) % 6]],
      moving: isMoving(yao),
      shi: shi === i + 1,
      ying: ying === i + 1,
      yuePo: !!monthZhi && chongZhiOf(monthZhi) === benZhi
    }
    // 变卦：**全六爻都填**（变卦是完整的一卦，静爻也要能对照看），
    // 与站点一致；但界面只给动爻加重显示，静爻走弱化色
    if (bianGua) {
      const bianGuaKey = i < 3 ? bianGua.lower : bianGua.upper
      const bianZhi = NA_JIA[bianGuaKey][i]
      const bianGan = NA_JIA_GAN[bianGuaKey][i < 3 ? 0 : 1]
      row.bianGanZhi = bianGan + bianZhi
      row.bianLiuQin = liuQinOf(gongWuXing, ZHI_WUXING[bianZhi])
      row.bianLiuQinCode = LIU_QIN_CODES[row.bianLiuQin]
    }
    const fu = fuShenByPos.get(i + 1)
    if (fu) {
      row.fuShen = fu.liuqin + fu.ganzhi + fu.wuxing
      row.fuShenLiuQin = fu.liuqin
      row.fuShenLiuQinCode = LIU_QIN_CODES[fu.liuqin]
      row.fuShenGanZhi = fu.ganzhi
      row.fuShenWuXing = fu.wuxing
    }
    return row
  })

  // 变卦世应：变卦自身是一卦，世应与本卦无关（站点盘面的变卦列也标世应）
  if (bianGua) {
    const bianShi = bianGua.shi
    const bianYing = yingOfShi(bianShi)
    for (const row of rows) {
      row.bianShi = row.position === bianShi
      row.bianYing = row.position === bianYing
    }
  }

  // 取用神只算一次：中文值给提示词，术语键给界面
  const yongShen = pickYongShen(matterType, gender)

  return {
    benGuaName: benGua.name,
    benGuaCode: guaCodeOf(benGua),
    benGuaSymbol: symbolOf(benYang),
    bianGuaName: bianGua?.name,
    bianGuaCode: bianGua ? guaCodeOf(bianGua) : undefined,
    bianGuaSymbol: bianGua ? symbolOf(bianYang) : undefined,
    huGuaName: huGua?.name,
    huGuaCode: huGua ? guaCodeOf(huGua) : undefined,
    shiPosition: shi,
    yingPosition: ying,
    gongWuXing,
    yongShen: yongShen,
    yongShenCode: LIU_QIN_CODES[yongShen],
    dayGanZhi,
    gzYear: p.year,
    gzMonth: p.month,
    gzHour: p.hour,
    monthZhi,
    lunarText: p.lunarText,
    benGong: benGua.gong,
    benGongName: BA_GUA[benGua.gong].name,
    bianGong: bianGua?.gong,
    bianGongName: bianGua ? BA_GUA[bianGua.gong].name : undefined,
    bianGongWuXing,
    bianShiPosition: bianGua?.shi,
    bianYingPosition: bianGua ? yingOfShi(bianGua.shi) : undefined,
    guaShen: guaShenOf(rows),
    guaGe: guaGeOf(rows),
    shenSha: shenShaTargets(dayGanZhi[0] ?? '', dayGanZhi[1] ?? ''),
    xunKong,
    rows
  }
}

/**
 * 卦身：阳世从子起、阴世从午起，顺数至世爻位。
 *
 * <p>已验证：与元亨利贞新版盘面「(卦身：X)」逐盘对拍 100/100。
 * 少数盘按此法得到的结果在站点上不显示（该站对某些世爻不给卦身），此处仍照算。</p>
 */
function guaShenOf(rows: GuaRow[]): string {
  const shiRow = rows.find((r) => r.shi)
  if (!shiRow) return ''
  const start = YANG_ZHI.has(shiRow.benGanZhi[1] ?? '') ? 0 : 6
  return ZHI[(start + shiRow.position - 1) % 12]
}

/**
 * 卦格：六冲 / 六合。
 *
 * <p>判据 = 初四 / 二五 / 三上 三对地支**全冲**为六冲、**全合**为六合。
 * 全 64 卦推导下来正是典籍的 10 冲 + 8 合，不需要另维护清单。</p>
 */
function guaGeOf(rows: GuaRow[]): 'chong' | 'he' | '' {
  const z = rows.map((r) => r.benGanZhi[1] ?? '')
  if (z.length !== 6) return ''
  const pairs = [[0, 3], [1, 4], [2, 5]]
  if (pairs.every(([i, j]) => CHONG_PAIRS.has(z[i] + z[j]))) return 'chong'
  if (pairs.every(([i, j]) => HE_PAIRS.has(z[i] + z[j]))) return 'he'
  return ''
}

/**
 * 伏神：本卦所缺的六亲，取**本宫首卦（八纯卦）**同六亲所在爻位的纳甲与六亲。
 *
 * <p>已验证：与元亨利贞旧版盘面的「伏神」列逐盘对拍 150/150（其中 105 盘确有伏神）。</p>
 *
 * @param presentLiuQin 本卦六爻已出现的六亲集合
 */
function fuShenOf(
  gong: BaGuaKey,
  presentLiuQin: Set<string>,
  gongWuXing: string
): Array<{ pos: number; liuqin: string; ganzhi: string; wuxing: string }> {
  const out: Array<{ pos: number; liuqin: string; ganzhi: string; wuxing: string }> = []
  const taken = new Set<string>()
  for (let i = 0; i < 6; i++) {
    const zhi = NA_JIA[gong][i]
    const gan = NA_JIA_GAN[gong][i < 3 ? 0 : 1]
    const liuqin = liuQinOf(gongWuXing, ZHI_WUXING[zhi])
    // 本卦已有该六亲 → 不伏；同一六亲只伏一次（取首卦里第一个位置）
    if (presentLiuQin.has(liuqin) || taken.has(liuqin)) continue
    taken.add(liuqin)
    out.push({ pos: i + 1, liuqin, ganzhi: gan + zhi, wuxing: ZHI_WUXING[zhi] })
  }
  return out
}

/** 卦象符号：阳 ▬ 阴 ▬▬，自下而上拼接 */
function symbolOf(yang: boolean[]): string {
  return yang.map((v) => (v ? '▬' : '▬▬')).join(' ')
}

/**
 * 卦名词条键：gua.{上卦}-{下卦}。
 *
 * <p>与术语词典的键一致（gua.qian-kun = 天地否）。用上下卦组合而不是拼音或
 * 周易序：卦名有 64 个，「泽雷随 / 水雷屯」这类光看名字定位不了，
 * 而拼音转写不稳定、周易序又要另维护一张映射表。</p>
 */
export function guaCodeOf(gua: { upper: string; lower: string }): string {
  return `gua.${gua.upper}-${gua.lower}`
}

/**
 * 旬空：日建所在旬，该旬天干轮完剩下的两个地支。
 *
 * <p>六十甲子从甲子起，每十日一旬；旬空即该旬没有轮到的两个地支。
 * 如甲子旬（子…酉）空戌亥。</p>
 */
function xunKongOf(dayGanZhi: string): string {
  const ganIndex = GAN.indexOf(dayGanZhi[0])
  const zhiIndex = ZHI.indexOf(dayGanZhi[1])
  if (ganIndex < 0 || zhiIndex < 0) return ''
  // 旬首地支：该旬第一个干支的地支
  const xunStartZhi = (zhiIndex - ganIndex + 12) % 12
  const kong1 = ZHI[(xunStartZhi + 10) % 12]
  const kong2 = ZHI[(xunStartZhi + 11) % 12]
  return `${kong1}${kong2}`
}

/**
 * 日建干支。
 *
 * <p><b>复用八字引擎而非自己算</b>：日柱是公共历法（与术数无关），
 * 自己再写一份干支表就是重复代码 —— 改一处忘一处必然错，而且错得看不出来
 * （两边都能算出一个"看起来对"的干支）。这里只取它的日柱。</p>
 */
function pillarsOf(date: string): {
  year: string
  month: string
  day: string
  hour: string
  lunarText: string
} {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/.exec(date)
  if (!m) {
    return { year: '', month: '', day: '甲子', hour: '', lunarText: '' }
  }
  try {
    const input: BaziDateInput = {
      solar: {
        year: Number(m[1]),
        month: Number(m[2]),
        day: Number(m[3]),
        hour: m[4] != null ? Number(m[4]) : 12,
        minute: m[5] != null ? Number(m[5]) : 0
      }
    }
    // 不传 options：晚子时等口径与日建保持与改造前完全一致（同一处取值）
    const r = buildPillars(input)
    const gz = r.pillars.map((pl) => pl.gan + pl.zhi)
    return {
      year: gz[0],
      month: gz[1],
      day: gz[2],
      hour: gz[3],
      lunarText: lunarTextOf(r.lunar)
    }
  } catch {
    return { year: '', month: '', day: '甲子', hour: '', lunarText: '' }
  }
}

/**
 * 农历日期文本（如「乙巳年 三月初五 午时」）。
 *
 * <p>只做展示，不参与任何判定 —— 六爻排盘里的农历是给人核对纸面盘用的。
 * 闰月由库给出「闰X」，这里原样拼。</p>
 */
function lunarTextOf(lunar: ReturnType<typeof buildPillars>['lunar']): string {
  try {
    const y = lunar.getYearInGanZhi()
    const mo = lunar.getMonthInChinese()
    const d = lunar.getDayInChinese()
    const hz = lunar.getTimeZhi()
    return `${y}年 ${mo}月${d} ${hz}时`
  } catch {
    return ''
  }
}

/** 起卦提示词（交给 AI 解卦用，与八字的 buildBaziPrompt 同级） */
export function buildLiuYaoPrompt(
  chart: LiuYaoChart,
  ctx: {
    matter: string
    /** 占事大类（用神就按它取） */
    matterType: string
    /** 占事小类（如「求财」），仅作上下文，不影响用神 */
    matterSubType?: string
    name?: string
    gender?: 'male' | 'female'
    date: string
    method: QiGuaMethod
  }
): string {
  const lines: string[] = []
  lines.push('请以六爻（纳甲筮法）理论解读下面这一卦，给出有针对性的判断与建议。')
  lines.push('')
  // 大小类都写出来：用神是按大类取的，只写小类会让 AI 看不出用神的依据
  const typeText = ctx.matterSubType
    ? `大类：${ctx.matterType}　小类：${ctx.matterSubType}`
    : `类型：${ctx.matterType}`
  lines.push(`【所占】${ctx.matter}（${typeText}）`)
  if (ctx.name) lines.push(`【卦主】${ctx.name}${ctx.gender === 'female' ? '（女）' : '（男）'}`)
  lines.push(`【起卦时间】${ctx.date}（方式：${methodName(ctx.method)}）`)
  // 取盘面上的日建，不再按 ctx.date 重算一遍：两处各算一次容易出现
  // 「六神按辛日起、旬空按别日算」这种看不出来的错位
  lines.push(`【日建】${chart.dayGanZhi}　【旬空】${chart.xunKong}`)
  // 四柱与月建：六爻断旺衰第一层是「月建日辰」，只有日建是不够的。
  // 老快照没有这些字段 → 拼出来是空串，跳过整行，不让提示词出现「【四柱】」
  const pillars = [chart.gzYear, chart.gzMonth, chart.dayGanZhi, chart.gzHour]
    .filter(Boolean)
    .join('　')
  if (pillars) {
    lines.push(`【四柱】${pillars}　【月建】${chart.monthZhi ?? ''}（月建定旺衰与月破）`)
  }
  lines.push('')
  lines.push(`【本卦】${chart.benGuaName}${chart.benGongName ? `（${chart.benGongName}宫·${chart.gongWuXing}）` : ''}${chart.bianGuaName ? `　【变卦】${chart.bianGuaName}${chart.bianGongName ? `（${chart.bianGongName}宫）` : ''}` : ''}${chart.huGuaName ? `　【互卦】${chart.huGuaName}` : ''}`)
  lines.push(`【世应】世在${POSITION_NAMES[chart.shiPosition - 1]}，应在${POSITION_NAMES[chart.yingPosition - 1]}`)
  lines.push(
    `【本宫五行】${chart.gongWuXing}　【用神】${chart.yongShen ?? '官鬼'}` +
      `（按用户所选占事类型「${ctx.matterType}」取）`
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
      `【神煞·按日干支】${ss.map((s) => `${s.name}${s.zhi.join('')}`).join('　')}` +
        `（驿马桃花按日支三合局、日禄贵人按日干；仅作参看，不作吉凶定论）`
    )
  }
  lines.push('')
  lines.push('【装卦】自下而上：')
  // 盘面自上而下是上爻→初爻，这里按阅读顺序反转输出
  for (const row of [...chart.rows].reverse()) {
    const mark = row.shi ? '（世）' : row.ying ? '（应）' : ''
    const move = row.moving ? `　动→${row.bianGanZhi}${row.bianLiuQin}` : ''
    // 静爻的变卦六亲也带上：变卦是完整一卦，判断「动爻变出什么」时常要对照
    const bianStatic = !row.moving && row.bianGanZhi ? `　（变卦位：${row.bianLiuQin}${row.bianGanZhi}）` : ''
    const fu = row.fuShen ? `　伏神：${row.fuShenLiuQin}${row.fuShenGanZhi}（伏于此爻下）` : ''
    const po = row.yuePo ? '　月破' : ''
    lines.push(`  ${row.positionName}　${row.liuShen}　${row.benLiuQin}${row.benGanZhi}${mark}${po}${fu}${move}${bianStatic}`)
  }
  lines.push('')
  lines.push('【取用约定】')
  lines.push(`用神已按用户选定的占事类型「${ctx.matterType}」确定为「${chart.yongShen ?? '官鬼'}」。`)
  lines.push(
    '如果你认为取用可商榷（例如用户问升职却选了求财类），可以在开头用一句话提示，' +
      '但后续解读一律以用户所选类型为准 —— 不要自行改用神再据此下结论。'
  )
  // 说「改选类型」而不是「重新起卦」：排盘页能直接切类型，用神随之重算，
  // 不需要重新摇一遍爻（提示词里说重排会把简单事说复杂）
  lines.push('用户可以在排盘页直接改选占事类型（无需重新起卦），改完用神随之变化。')
  lines.push('')
  lines.push('请依次说明：用神与世爻的状态、动爻的含义、事体吉凶、应期，以及可操作的建议。')
  return lines.join('\n')
}

function methodName(method: QiGuaMethod): string {
  const names: Record<QiGuaMethod, string> = {
    manual: '手工指定',
    time: '时间起卦',
    coins: '铜钱摇卦',
    number: '数理起卦',
    daily: '每日一卦'
  }
  return names[method]
}

/** 供界面展示的当前卦象摘要（实时预览用） */
export function previewSummary(yaos: YaoState[]): string {
  const moving = yaos.filter(isMoving).length
  return `已指定 ${yaos.length} 爻 · 动爻 ${moving} 个`
}
