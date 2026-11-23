/**
 * 六爻装卦：纳甲、六亲、六神、世应、变卦、互卦、用神、旬空、卦身、卦格。
 *
 * <p><b>纯函数</b>：不 import 八字模块的任何东西，也不发请求。输入六个爻 + 起卦时间，
 * 输出完整盘面 —— 与 sidecar 的 bazi 适配器互不牵连。</p>
 *
 * <p><b>为什么六爻的盘面在前端算，而奇门/大六壬/紫微走后端</b>：sidecar 的
 * `liuyao` 适配器只返回「起卦层」（六爻阴阳、卦名、动爻、起卦时刻），它的
 * `capabilities.gaps` 里写明「六亲/纳甲/六神属装卦层，前端已有实现」。
 * 装卦是纯查表计算（纳甲表 + 八宫表），搬 ≈400 行比新增一个跨端接口更划算，
 * 也不会出现「小程序与 PC 两套口径」的风险 —— 本文件逐行移植自
 * `agent-miniapp/src/utils/liuyao/liuyao.ts`，未改任何算法。</p>
 *
 * <p><b>历法从哪来</b>：日建（干支）需要农历/干支换算，直接用 `@hlw/domain` 的
 * `readBaziChart` 与 `solarToLunar` —— 那是公共历法，不是八字的私有财产。
 * 自己再写一份干支表，改一处忘一处必然错，而且错得看不出来。</p>
 */

import { readBaziChart, solarToLunar, type LunarDate } from '@hlw/domain'
import { BA_GUA, findGua, yingOfShi, type BaGuaKey } from './gua64'
import { shenShaTargets } from './shensha'
import { YAO, isMoving, isYang, type GuaRow, type LiuYaoChart, type QiGuaMethod, type YaoState } from './types'

/** 十天干 */
const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const
/** 十二地支 */
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const
/** 地支五行 */
const ZHI_WUXING: Readonly<Record<string, string>> = {
  子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火',
  午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水',
}

/**
 * 六神起点（初爻的六神，按日建天干定）。
 *
 * <p>歌诀：甲乙起青龙，丙丁起朱雀，戊起勾陈，己起螣蛇，庚辛起白虎，壬癸起玄武。</p>
 *
 * <p>注意「戊」与「己」不同、「庚辛」与「壬癸」也不同 —— 早先把己并进戊、
 * 庚辛并进己、壬癸并进庚辛，导致辛日（及其他四组）整盘六神错一位。</p>
 */
const LIU_SHEN_START: Readonly<Record<string, number>> = {
  甲: 0, 乙: 0, 丙: 1, 丁: 1, 戊: 2, 己: 3, 庚: 4, 辛: 4, 壬: 5, 癸: 5,
}
const LIU_SHEN = ['青龙', '朱雀', '勾陈', '螣蛇', '白虎', '玄武'] as const

/** 爻位名 */
const POSITION_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'] as const

/** 阳支（卦身起法：阳世从子起、阴世从午起） */
const YANG_ZHI = new Set(['子', '寅', '辰', '午', '申', '戌'])

/**
 * 六冲的地支对（初四 / 二五 / 三上 三对全冲即六冲卦）。
 *
 * <p>为什么不维护 18 卦表：六冲/六合完全由纳甲地支决定，直接判「三对地支是否
 * 全冲/全合」比抄一张清单可靠 —— 清单会抄错、也会随八宫表修正而失效。
 * 用这条判据推导 64 卦，恰好得到典籍的 10 冲 + 8 合，可反向自证。</p>
 */
const CHONG_PAIRS = new Set([
  '子午', '午子', '丑未', '未丑', '寅申', '申寅',
  '卯酉', '酉卯', '辰戌', '戌辰', '巳亥', '亥巳',
])
/** 六合的地支对（子丑、寅亥、卯戌、辰酉、巳申、午未） */
const HE_PAIRS = new Set([
  '子丑', '丑子', '寅亥', '亥寅', '卯戌', '戌卯',
  '辰酉', '酉辰', '巳申', '申巳', '午未', '未午',
])

/** 地支相冲的另一支（月破判定用） */
function chongZhiOf(zhi: string): string {
  const i = ZHI.indexOf(zhi as (typeof ZHI)[number])
  return i < 0 ? '' : (ZHI[(i + 6) % 12] ?? '')
}

/**
 * 纳甲：八卦各爻的地支（内卦从初爻起，外卦从四爻起）。
 *
 * <p>规律：乾内甲子、坎内戊辰… 每个八卦的内卦三爻取对应天干的三正支，
 * 外卦三爻取该天干的四正支。这是装卦的地基，错一位整盘全错。</p>
 */
const NA_JIA: Readonly<Record<BaGuaKey, readonly string[]>> = {
  qian: ['子', '寅', '辰', '午', '申', '戌'],
  dui: ['巳', '卯', '丑', '亥', '酉', '未'],
  li: ['卯', '丑', '亥', '酉', '未', '巳'],
  zhen: ['子', '寅', '辰', '午', '申', '戌'],
  xun: ['丑', '亥', '酉', '未', '巳', '卯'],
  kan: ['寅', '辰', '午', '申', '戌', '子'],
  gen: ['辰', '午', '申', '戌', '子', '寅'],
  kun: ['未', '巳', '卯', '丑', '亥', '酉'],
}

/**
 * 纳甲的天干：[内卦三爻的干, 外卦三爻的干]。
 *
 * <p>八纯卦里只有乾、坤内外异干 —— 乾内甲外壬、坤内乙外癸；其余六卦内外同干。
 * 早先乾写成「甲甲」、坤写成「乙乙」，导致乾为天外卦排成甲午/甲申/甲戌。</p>
 */
const NA_JIA_GAN: Readonly<Record<BaGuaKey, readonly [string, string]>> = {
  qian: ['甲', '壬'], dui: ['丁', '丁'], li: ['己', '己'], zhen: ['庚', '庚'],
  xun: ['辛', '辛'], kan: ['戊', '戊'], gen: ['丙', '丙'], kun: ['乙', '癸'],
}

/** 由五行生克推六亲（以本宫五行为「我」） */
function liuQinOf(wo: string, ta: string): string {
  if (wo === ta) return '兄弟'
  const sheng: Record<string, string> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }
  const shengWo = Object.keys(sheng).find((k) => sheng[k] === wo)
  const woSheng = sheng[wo]
  if (ta === woSheng) return '子孙' // 我生者
  if (ta === shengWo) return '父母' // 生我者
  const ke: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }
  if (ta === ke[wo]) return '妻财' // 我克者
  return '官鬼' // 克我者
}

/** 占事大类（用神按它取） */
export const MATTER_TYPES = ['财运事业', '情感婚姻', '健康家宅', '出行寻访', '特殊杂占'] as const
export type MatterType = (typeof MATTER_TYPES)[number]

/**
 * 由占事类型选用神：问事不同，看的六亲不同。
 *
 * <p><b>情感婚姻要分男女</b>：男问感情以妻财为用（妻财 = 妻/女友），
 * 女问感情以官鬼为用（官鬼 = 夫/男友）。早先不分男女一律取官鬼，男问就会得出
 * 「官鬼代表女方」这种自我矛盾的解读 —— 用神本身就是「所问之人」的代号。</p>
 */
export function pickYongShen(matterType: string, gender?: 'male' | 'female'): string {
  if (matterType === '情感婚姻' || matterType.includes('情') || matterType.includes('婚')) {
    return gender === 'male' ? '妻财' : '官鬼'
  }
  const map: Record<string, string> = {
    财运事业: '妻财', 健康家宅: '子孙', 出行寻访: '父母', 特殊杂占: '兄弟',
  }
  const exact = map[matterType]
  if (exact !== undefined) return exact

  /*
   * 关键词兜底：占事大类是后端标签字典给的（`archive_tag`），运营随时可能改名
   * （「财运事业」→「事业财运」）。写死精确匹配的话，改个名用神就静默退化成官鬼，
   * 而且界面上看不出任何异常 —— 这比报错难查得多。
   */
  if (/财|事业|工作|生意|经营/.test(matterType)) return '妻财'
  if (/健康|病|家宅|宅|身体|子嗣/.test(matterType)) return '子孙'
  if (/出行|寻访|走失|行人|文书|长辈/.test(matterType)) return '父母'
  if (/兄弟|朋友|合伙|竞争|同事/.test(matterType)) return '兄弟'
  return '官鬼'
}

/**
 * 装卦主入口。
 *
 * @param yaos       六个爻，自下而上（初爻在前）
 * @param method     起卦方式
 * @param date       起卦时间（`YYYY-MM-DD HH:mm`）
 * @param matterType 占事大类（用于选用神）
 * @param gender     卦主性别：情感婚姻的用神分男女
 */
export function buildLiuYaoChart(
  yaos: readonly YaoState[],
  method: QiGuaMethod,
  date: string,
  matterType = '特殊杂占',
  gender?: 'male' | 'female',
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
  const huYang = [benYang[1], benYang[2], benYang[3], benYang[2], benYang[3], benYang[4]].map(
    (v) => v === true,
  )
  const huGua = findGua(huYang)

  // ④ 四柱 + 旬空。日建取自同一处，六神与旬空都跟着它走
  const p = pillarsOf(date)
  const dayGanZhi = p.day
  const monthZhi = p.month.charAt(1)
  const xunKong = xunKongOf(dayGanZhi)

  // ⑤ 世应
  const shi = benGua.shi
  const ying = yingOfShi(shi)

  // ⑥ 六神起点（按日建天干）
  const shenStart = LIU_SHEN_START[dayGanZhi.charAt(0)] ?? 0

  // ⑦ 装各行
  const gongWuXing = BA_GUA[benGua.gong].element
  const bianGongWuXing = bianGua ? BA_GUA[bianGua.gong].element : undefined
  // 伏神：本卦缺哪个六亲，就伏在本宫首卦同六亲那一爻下
  const benLiuQinSet = new Set(
    yaos.map(
      (_, i) =>
        liuQinOf(
          gongWuXing,
          ZHI_WUXING[NA_JIA[i < 3 ? benGua.lower : benGua.upper][i] ?? ''] ?? '',
        ),
    ),
  )
  const fuShenList = fuShenOf(benGua.gong, benLiuQinSet, gongWuXing)
  const fuShenByPos = new Map(fuShenList.map((f) => [f.pos, f]))

  const rows: GuaRow[] = yaos.map((yao, i) => {
    const guaKey = i < 3 ? benGua.lower : benGua.upper
    const benZhi = NA_JIA[guaKey][i] ?? ''
    const benGan = NA_JIA_GAN[guaKey][i < 3 ? 0 : 1]
    const benGanZhi = benGan + benZhi
    const benWuXing = ZHI_WUXING[benZhi] ?? ''
    const liuQin = liuQinOf(gongWuXing, benWuXing)
    const shenIndex = (shenStart + i) % 6
    const row: GuaRow = {
      position: i + 1,
      positionName: POSITION_NAMES[i] ?? '',
      benGanZhi,
      benLiuQin: liuQin,
      benWuXing,
      liuShen: LIU_SHEN[shenIndex] ?? '',
      moving: isMoving(yao),
      shi: shi === i + 1,
      ying: ying === i + 1,
      yuePo: monthZhi !== '' && chongZhiOf(monthZhi) === benZhi,
    }
    // 变卦：全六爻都填（变卦是完整的一卦，静爻也要能对照看），界面只给动爻加重
    if (bianGua) {
      const bianGuaKey = i < 3 ? bianGua.lower : bianGua.upper
      const bianZhi = NA_JIA[bianGuaKey][i] ?? ''
      const bianGan = NA_JIA_GAN[bianGuaKey][i < 3 ? 0 : 1]
      row.bianGanZhi = bianGan + bianZhi
      row.bianLiuQin = liuQinOf(gongWuXing, ZHI_WUXING[bianZhi] ?? '')
    }
    const fu = fuShenByPos.get(i + 1)
    if (fu) {
      row.fuShen = fu.liuqin + fu.ganzhi + fu.wuxing
      row.fuShenLiuQin = fu.liuqin
      row.fuShenGanZhi = fu.ganzhi
      row.fuShenWuXing = fu.wuxing
    }
    return row
  })

  // 变卦世应：变卦自身是一卦，世应与本卦无关
  if (bianGua) {
    const bianShi = bianGua.shi
    const bianYing = yingOfShi(bianShi)
    for (const row of rows) {
      row.bianShi = row.position === bianShi
      row.bianYing = row.position === bianYing
    }
  }

  const yongShen = pickYongShen(matterType, gender)

  return {
    benGuaName: benGua.name,
    benGuaSymbol: symbolOf(benYang),
    bianGuaName: bianGua?.name,
    bianGuaSymbol: bianGua ? symbolOf(bianYang) : undefined,
    huGuaName: huGua?.name,
    shiPosition: shi,
    yingPosition: ying,
    gongWuXing,
    yongShen,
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
    shenSha: shenShaTargets(dayGanZhi.charAt(0), dayGanZhi.charAt(1)),
    xunKong,
    rows,
  }
}

/**
 * 卦身：阳世从子起、阴世从午起，顺数至世爻位。
 *
 * <p>已验证：与元亨利贞新版盘面「(卦身：X)」逐盘对拍 100/100。</p>
 */
function guaShenOf(rows: readonly GuaRow[]): string {
  const shiRow = rows.find((r) => r.shi)
  if (!shiRow) return ''
  const start = YANG_ZHI.has(shiRow.benGanZhi.charAt(1)) ? 0 : 6
  return ZHI[(start + shiRow.position - 1) % 12] ?? ''
}

/**
 * 卦格：六冲 / 六合。
 *
 * <p>判据 = 初四 / 二五 / 三上 三对地支全冲为六冲、全合为六合。
 * 全 64 卦推导下来正是典籍的 10 冲 + 8 合，不需要另维护清单。</p>
 */
function guaGeOf(rows: readonly GuaRow[]): 'chong' | 'he' | '' {
  const z = rows.map((r) => r.benGanZhi.charAt(1))
  if (z.length !== 6) return ''
  const pairs: ReadonlyArray<readonly [number, number]> = [[0, 3], [1, 4], [2, 5]]
  const joined = (i: number, j: number) => `${z[i] ?? ''}${z[j] ?? ''}`
  if (pairs.every(([i, j]) => CHONG_PAIRS.has(joined(i, j)))) return 'chong'
  if (pairs.every(([i, j]) => HE_PAIRS.has(joined(i, j)))) return 'he'
  return ''
}

/**
 * 伏神：本卦所缺的六亲，取本宫首卦（八纯卦）同六亲所在爻位的纳甲与六亲。
 *
 * <p>已验证：与元亨利贞旧版盘面的「伏神」列逐盘对拍 150/150（其中 105 盘确有伏神）。</p>
 */
function fuShenOf(
  gong: BaGuaKey,
  presentLiuQin: ReadonlySet<string>,
  gongWuXing: string,
): Array<{ pos: number; liuqin: string; ganzhi: string; wuxing: string }> {
  const out: Array<{ pos: number; liuqin: string; ganzhi: string; wuxing: string }> = []
  const taken = new Set<string>()
  for (let i = 0; i < 6; i += 1) {
    const zhi = NA_JIA[gong][i] ?? ''
    const gan = NA_JIA_GAN[gong][i < 3 ? 0 : 1]
    const liuqin = liuQinOf(gongWuXing, ZHI_WUXING[zhi] ?? '')
    // 本卦已有该六亲 → 不伏；同一六亲只伏一次（取首卦里第一个位置）
    if (presentLiuQin.has(liuqin) || taken.has(liuqin)) continue
    taken.add(liuqin)
    out.push({ pos: i + 1, liuqin, ganzhi: gan + zhi, wuxing: ZHI_WUXING[zhi] ?? '' })
  }
  return out
}

/** 卦象符号：阳 ▬ 阴 ▬▬，自下而上拼接 */
function symbolOf(yang: readonly boolean[]): string {
  return yang.map((v) => (v ? '▬' : '▬▬')).join(' ')
}

/**
 * 旬空：日建所在旬，该旬天干轮完剩下的两个地支。
 *
 * <p>六十甲子从甲子起，每十日一旬；旬空即该旬没有轮到的两个地支。
 * 如甲子旬（子…酉）空戌亥。</p>
 */
function xunKongOf(dayGanZhi: string): string {
  const ganIndex = GAN.indexOf(dayGanZhi.charAt(0) as (typeof GAN)[number])
  const zhiIndex = ZHI.indexOf(dayGanZhi.charAt(1) as (typeof ZHI)[number])
  if (ganIndex < 0 || zhiIndex < 0) return ''
  // 旬首地支：该旬第一个干支的地支
  const xunStartZhi = (zhiIndex - ganIndex + 12) % 12
  const kong1 = ZHI[(xunStartZhi + 10) % 12] ?? ''
  const kong2 = ZHI[(xunStartZhi + 11) % 12] ?? ''
  return `${kong1}${kong2}`
}

/** 农历月名的中文写法（索引 0 不用） */
const LUNAR_MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'] as const
/** 农历日名的中文写法（初一到三十） */
const LUNAR_DAY_NAMES = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
] as const

/**
 * 农历日期文本（如「乙巳年 三月初五 午时」）。
 *
 * <p>只做展示，不参与任何判定 —— 六爻盘里的农历是给人核对纸面盘用的。</p>
 */
function lunarTextOf(lunar: LunarDate | null, hourZhi: string): string {
  if (!lunar) return ''
  const y = yearGanZhiOf(lunar.year)
  const mo = `${lunar.leap ? '闰' : ''}${LUNAR_MONTH_NAMES[lunar.month - 1] ?? ''}月`
  const d = LUNAR_DAY_NAMES[lunar.day - 1] ?? ''
  return `${y}年 ${mo}${d} ${hourZhi}时`
}

/** 农历年的干支纪年（农历年本身已按正月初一分界，不需要再判立春） */
function yearGanZhiOf(lunarYear: number): string {
  const offset = ((lunarYear - 4) % 60 + 60) % 60
  return `${GAN[offset % 10] ?? ''}${ZHI[offset % 12] ?? ''}`
}

/**
 * 四柱 + 农历文本。
 *
 * <p>解析失败时给一盘「占位盘」而不是抛错：起卦时间是页面自己填的，
 * 走到这里说明格式一定对得住，真出错也不该让用户看到白屏 —— 但日建缺失会让
 * 六亲六神全歪，所以界面应把 `dayGanZhi` 为空当作硬错误提示出来。</p>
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
    return { year: '', month: '', day: '', hour: '', lunarText: '' }
  }
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = m[4] == null ? 12 : Number(m[4])
  try {
    const r = readBaziChart({ year, month, day, hour })
    const lunar = solarToLunar({ year, month, day })
    const hourZhi = ZHI[Math.floor((hour + 1) / 2) % 12] ?? ''
    return {
      year: r.pillars.year.text,
      month: r.pillars.month.text,
      day: r.pillars.day.text,
      hour: r.pillars.hour === null ? '' : r.pillars.hour.text,
      lunarText: lunarTextOf(lunar, hourZhi),
    }
  } catch {
    return { year: '', month: '', day: '', hour: '', lunarText: '' }
  }
}

/** 供界面展示的当前卦象摘要（实时预览用） */
export function previewSummary(yaos: readonly YaoState[]): string {
  const moving = yaos.filter(isMoving).length
  return `已指定 ${yaos.length} 爻 · 动爻 ${moving} 个`
}

/** 四爻状态的中文名（手工指定页的选项文案） */
export const YAO_OPTIONS: ReadonlyArray<{ value: YaoState; label: string; alias: string; yang: boolean }> = [
  { value: YAO.LAO_YIN, label: '老阴', alias: '交', yang: false },
  { value: YAO.SHAO_YANG, label: '少阳', alias: '单', yang: true },
  { value: YAO.SHAO_YIN, label: '少阴', alias: '拆', yang: false },
  { value: YAO.LAO_YANG, label: '老阳', alias: '重', yang: true },
]
