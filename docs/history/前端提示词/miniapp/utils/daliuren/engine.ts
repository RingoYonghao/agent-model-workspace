/**
 * 大六壬排盘引擎（以九宗门 1.15.1~1.15.9 原文为准）。
 *
 * <p><b>唯一基准</b>：本实现与 `scripts/_dlr_rule_check.py` 逐行同构，
 * 任何改动都必须让 `npm run dlr:check`（等价 `node scripts/_dlr_engine_test.mjs`）保持
 * <b>40 例 App 金样本 + 88 例 xls 三传零差异</b>。改引擎 = 改基线，必须同步改
 * `docs/大六壬算法逻辑.md`。</p>
 *
 * <p>流程：四柱 → 月将（中气换将）→ 占时 → 天地盘 d → 四课 → 克贼 → 九宗门取初传
 * → 中末传 → 天将 → 旬遁/空亡 → 局数/本命/行年。</p>
 */

import { Lunar, Solar } from 'lunar-typescript'

import { buildPillars } from '@/shared/engine'
import {
  G,
  GAN,
  GUI_DAY,
  GUI_NIGHT,
  GUI_SCHOOLS,
  HE,
  JIANG_FULL,
  JIANG_NAME,
  JIANG_NI,
  JIANG_SHUN,
  JIGONG,
  JIGONG_GAN,
  KE,
  KONG_CHAR,
  KETI_CLASS,
  MENG,
  SANHE_NEXT,
  SHENG,
  SHI_NAME,
  WX,
  XING,
  YIMA,
  Z,
  ZHONG,
  ZHONGQI_JIANG,
  ZHI
} from './constants'
import type { DlrChart, DlrChuan, DlrConfig, DlrDateInput, DlrGong, DlrKe, DlrOptions } from './types'

/** 引擎版本：口径变更必须升版本（档案存档靠它复现） */
export const DLR_ENGINE_VERSION = '1.0.0'

/** 默认口径（2026-10-25 由 7 例 App 判别样本裁定：不计寄宫） */
export const DEFAULT_CFG: DlrConfig = {
  shehaiJigong: 'none',
  shehaiEnd: false,
  shehaiTake: 'depth',
  jianji: 'dipan',
  zhuixia: 'ganshang',
  biezeYin: 'zhi',
  yaokeMulti: true,
  guiren: 'jiawugeng',
  zhouYe: 'auto'
}

/** 地支索引（越界归一，支持负数） */
export function zhiIdx(zhi: string): number {
  const i = Z.indexOf(zhi)
  return i < 0 ? 0 : i
}

/** 天干索引 */
export function ganIdx(gan: string): number {
  const i = G.indexOf(gan)
  return i < 0 ? 0 : i
}

/** 六十甲子序（查不到返回 -1） */
export function jiaZiIndex(gz: string): number {
  for (let i = 0; i < 60; i++) {
    if (G[i % 10] + Z[i % 12] === gz) {
      return i
    }
  }
  return -1
}

/** 序 → 干支 */
export function ganZhiOf(index: number): string {
  const i = ((index % 60) + 60) % 60
  return G[i % 10] + Z[i % 12]
}

/** 取模（保证非负） */
function mod(n: number, m: number): number {
  return ((n % m) + m) % m
}

/** 天内天盘：地盘支 → 天盘支（top = 地盘索引 + d） */
function topOf(i: number, d: number): string {
  return Z[mod(i + d, 12)]
}

/* ==================== 月将：中气换将 ==================== */

/**
 * 取该时刻的月将（按**中气**换将，节气不换）。
 *
 * <p>实现方式：从 lunar-typescript 的节气表里筛出 12 个中气，
 * 取「交气时刻 ≤ 当前时刻」中最近的一个。表覆盖「上一年冬至 ~ 今年大雪」，
 * 因此 1 月初的日期仍能拿到上年冬至。</p>
 */
export function jiangOfSolar(solar: Solar, lunar: Lunar): string {
  const table = lunar.getJieQiTable() as Record<string, { toYmdHms: () => string }>
  const now = solar.toYmdHms()
  let best = ''
  let bestTime = ''
  for (const name of Object.keys(table)) {
    if (!(name in ZHONGQI_JIANG)) {
      continue
    }
    const t = table[name].toYmdHms()
    if (t <= now && t > bestTime) {
      bestTime = t
      best = name
    }
  }
  // 兜底：冬至后必为丑将（理论上走不到，表缺项时不能让页面崩）
  return best ? ZHONGQI_JIANG[best] : '丑'
}

/* ==================== 旬遁 / 空亡 ==================== */

/** 旬信息：旬首、旬遁干（12 支全给）、旬空两支 */
export function xunInfo(gan: string, zhi: string): {
  xunShou: string
  dun: Record<string, string>
  kong: [string, string]
} {
  const n = jiaZiIndex(gan + zhi)
  const headIdx = Math.floor((n < 0 ? 0 : n) / 10) * 10
  const headZhi = Z[mod(headIdx, 12)]
  const hz = zhiIdx(headZhi)
  const dun: Record<string, string> = {}
  for (let k = 0; k < 12; k++) {
    dun[Z[(hz + k) % 12]] = G[k % 10]
  }
  return {
    xunShou: '甲' + headZhi,
    dun,
    kong: [Z[(hz + 10) % 12], Z[(hz + 11) % 12]]
  }
}

/* ==================== 克贼 / 涉害 ==================== */

/** 四课克贼：上神与下神比和 / 上克下（克）/ 下克上（贼） */
function keZei(gan: string, zhi: string, k: string[]): Array<{ type: '克' | '贼' | '比'; up: string }> {
  const lows = [gan, k[0], zhi, k[2]]
  const out: Array<{ type: '克' | '贼' | '比'; up: string }> = []
  for (let i = 0; i < k.length; i++) {
    const up = k[i]
    const a = WX[up]
    const b = WX[lows[i]]
    if (KE[a] === b) {
      out.push({ type: '克', up })
    } else if (KE[b] === a) {
      out.push({ type: '贼', up })
    } else {
      out.push({ type: '比', up })
    }
  }
  return out
}

/**
 * 涉害深度：自该支在天盘的位置，顺时针行至其地盘本位，数沿途**地盘支**克我之数。
 *
 * <p>三个易错点（见算法文档 §9.3）：① 数的是地盘支不是天盘支；② 起点宫不计；
 * ③ 终点（本位宫）默认不计（`shehaiEnd=false`）。</p>
 */
function shehaiDepth(x: string, d: number, cfg: DlrConfig): number {
  const wx = WX[x]
  const start = mod(zhiIdx(x) - d, 12)
  const end = zhiIdx(x)
  const steps = mod(end - start, 12) || 12
  let cnt = 0
  for (let s = 1; s <= steps; s++) {
    const i = (start + s) % 12
    const isEnd = i === end
    if (isEnd && !cfg.shehaiEnd) {
      continue
    }
    const gongZhi = Z[i]
    const hitZhi = KE[WX[gongZhi]] === wx
    const jiGan = (JIGONG_GAN[gongZhi] || '').split('').filter((g) => g && KE[WX[g]] === wx)
    if (cfg.shehaiJigong === 'none') {
      cnt += hitZhi ? 1 : 0
    } else if (cfg.shehaiJigong === 'or') {
      cnt += hitZhi || jiGan.length > 0 ? 1 : 0
    } else {
      cnt += (hitZhi ? 1 : 0) + jiGan.length
    }
  }
  return cnt
}

/**
 * 涉害：取最深者；并列则见机（四孟）→ 察微（四仲）→ 缀瑕
 *
 * <p>`cfg.shehaiTake === 'mengzhong'`（直取孟仲）时**跳过深度计数**，多候选直接进见机/察微 ——
 * 这是另一种流派做法，与默认（数深浅）在三传上会有实质差异，仅供研究对照；
 * 默认 `depth` 与参考 App 40 例一致，不能改。</p>
 */
function shehai(cands: string[], d: number, cfg: DlrConfig, k: string[]): [string, string] {
  let ties: string[]
  if (cfg.shehaiTake === 'mengzhong') {
    // 直取孟仲：不数深度，全部候选平等进入见机/察微
    ties = cands.slice()
  } else {
    const ds: Record<string, number> = {}
    for (const x of cands) {
      ds[x] = shehaiDepth(x, d, cfg)
    }
    const best = Math.max(...cands.map((x) => ds[x]))
    ties = cands.filter((x) => ds[x] === best)
  }
  if (ties.length === 1) {
    return [ties[0], '涉害']
  }
  const stages: Array<[string, string]> = [
    [MENG, '见机'],
    [ZHONG, '察微']
  ]
  for (const [gs, tag] of stages) {
    const sel =
      cfg.jianji === 'dipan'
        ? ties.filter((x) => gs.includes(Z[mod(zhiIdx(x) - d, 12)]))
        : ties.filter((x) => gs.includes(x))
    if (sel.length === 1) {
      return [sel[0], tag]
    }
    if (sel.length > 0) {
      ties = sel
    }
  }
  // 缀瑕：涉害俱同 / 同在两孟 / 同在两仲 → 取日干上神（原文 1.15.3.4）
  if (cfg.zhuixia === 'ganshang') {
    return [k[0], '缀瑕']
  }
  return [ties[0], '涉害(先见)']
}

/** 比用：多贼（或多克）里取与日干同阴阳者 */
function biYong(cands: string[], gan: string, d: number, cfg: DlrConfig, k: string[]): [string, string] {
  const uniq = dedupe(cands)
  if (uniq.length === 1) {
    return [uniq[0], '重审/元首']
  }
  const want = ganIdx(gan) % 2
  const pick = uniq.filter((c) => zhiIdx(c) % 2 === want)
  if (pick.length === 1) {
    return [pick[0], '比用']
  }
  return shehai(pick.length ? pick : uniq, d, cfg, k)
}

/** 遥克多神：同样用比法，仍并列再比涉害 */
function multiPick(cands: string[], gan: string, d: number, cfg: DlrConfig, k: string[], tag: string): [string, string] {
  const uniq = dedupe(cands)
  if (uniq.length === 1) {
    return [uniq[0], tag]
  }
  if (!cfg.yaokeMulti) {
    return [uniq[0], tag]
  }
  const want = ganIdx(gan) % 2
  const pick = uniq.filter((c) => zhiIdx(c) % 2 === want)
  if (pick.length === 1) {
    return [pick[0], tag + '·比']
  }
  return shehai(pick.length ? pick : uniq, d, cfg, k)
}

function dedupe(arr: string[]): string[] {
  return arr.filter((x, i) => arr.indexOf(x) === i)
}

/* ==================== 三传 ==================== */

/** 三传核心（九宗门决策树），返回 d / 四课上神 / 三传 / 宗门细分 */
export function sanChuanOf(
  gan: string,
  zhi: string,
  jiang: string,
  shi: string,
  cfgIn?: Partial<DlrConfig>
): { d: number; k: string[]; chuan: string[]; method: string; kz: Array<{ type: '克' | '贼' | '比'; up: string }> } {
  const cfg: DlrConfig = { ...DEFAULT_CFG, ...(cfgIn || {}) }
  const d = mod(zhiIdx(jiang) - zhiIdx(shi), 12)
  const gong = zhiIdx(JIGONG[gan])
  const k = [
    topOf(gong, d),
    topOf(zhiIdx(topOf(gong, d)), d),
    topOf(zhiIdx(zhi), d),
    topOf(zhiIdx(topOf(zhiIdx(zhi), d)), d)
  ]
  const kz = keZei(gan, zhi, k)
  const zei = kz.filter((x) => x.type === '贼').map((x) => x.up)
  const ke = kz.filter((x) => x.type === '克').map((x) => x.up)
  const yang = ganIdx(gan) % 2 === 0
  let method = ''
  let chuan: string[] = []
  let first = ''

  if (d === 0) {
    /* ---------- 伏吟 1.15.8 ---------- */
    if (zei.length || ke.length) {
      method = '伏吟·不虞'
      first = k[0]
    } else {
      method = '伏吟·' + (yang ? '自任' : '自信')
      first = yang ? k[0] : k[2]
    }
    let mid: string
    if (XING[first] !== first) {
      mid = XING[first]
    } else {
      // 杜传：初传自刑 → 改取另一课（干上与支上互取）
      mid = first === k[0] ? k[2] : k[0]
      method += '·杜传'
    }
    let last: string
    if (XING[mid] !== mid) {
      last = XING[mid]
    } else {
      last = Z[mod(zhiIdx(mid) + 6, 12)]
    }
    if (last === first) {
      // 刑尽成环 → 取中传之冲
      last = Z[mod(zhiIdx(mid) + 6, 12)]
    }
    chuan = [first, mid, last]
  } else if (d === 6) {
    /* ---------- 返吟 1.15.9 ---------- */
    if (zei.length || ke.length) {
      let tag: string
      if (zei.length) {
        const uniq = dedupe(zei)
        ;[first, tag] = uniq.length > 1 ? biYong(zei, gan, d, cfg, k) : [zei[0], '重审']
      } else {
        const uniq = dedupe(ke)
        ;[first, tag] = uniq.length > 1 ? biYong(ke, gan, d, cfg, k) : [ke[0], '元首']
      }
      method = '返吟·有克:' + tag
      chuan = [first, Z[mod(zhiIdx(first) + 6, 12)], first]
    } else {
      method = '返吟·无亲(驿马发用)'
      chuan = [YIMA[zhi], k[2], k[0]]
    }
  } else {
    /* ---------- 常盘 ---------- */
    if (zei.length) {
      if (dedupe(zei).length === 1) {
        first = zei[0]
        method = '重审'
      } else {
        const r = biYong(zei, gan, d, cfg, k)
        first = r[0]
        method = r[1]
      }
    } else if (ke.length) {
      if (dedupe(ke).length === 1) {
        first = ke[0]
        method = '元首'
      } else {
        const r = biYong(ke, gan, d, cfg, k)
        first = r[0]
        method = r[1]
      }
    } else if (JIGONG[gan] === zhi) {
      /* 1.15.7 八专：阳日干上神顺数三位 / 阴日第四课上神逆数三位，中末皆干上神 */
      first = yang ? Z[mod(zhiIdx(k[0]) + 2, 12)] : Z[mod(zhiIdx(k[3]) - 2, 12)]
      method = '八专·' + (yang ? '阳数三' : '阴逆三')
      chuan = [first, k[0], k[0]]
    } else if (k[1] === k[2] || k[0] === k[3]) {
      /* 1.15.6 别责：四课不全（只有三课） */
      if (yang) {
        first = topOf(zhiIdx(JIGONG[HE[gan]]), d)
      } else {
        const nxt = SANHE_NEXT[zhi]
        first = cfg.biezeYin === 'zhi' ? nxt : topOf(zhiIdx(nxt), d)
      }
      method = '别责·' + (yang ? '阳取合宫上神' : '阴取三合下位')
      chuan = [first, k[0], k[0]]
    } else {
      /* 1.15.4 遥克：蒿矢（神克日干）优先于弹射（日干克神） */
      const hao = k.filter((x) => KE[WX[x]] === WX[gan])
      const tan = k.filter((x) => KE[WX[gan]] === WX[x])
      if (hao.length) {
        const r = multiPick(hao, gan, d, cfg, k, '遥克·蒿矢')
        first = r[0]
        method = r[1]
        chuan = [first, topOf(zhiIdx(first), d), topOf(zhiIdx(topOf(zhiIdx(first), d)), d)]
      } else if (tan.length) {
        const r = multiPick(tan, gan, d, cfg, k, '遥克·弹射')
        first = r[0]
        method = r[1]
        chuan = [first, topOf(zhiIdx(first), d), topOf(zhiIdx(topOf(zhiIdx(first), d)), d)]
      } else if (yang) {
        /* 1.15.5 昴星·虎视（阳日）：仰视天盘酉上神 */
        first = topOf(9, d)
        method = '昴星·虎视'
        chuan = [first, k[2], k[0]]
      } else {
        /* 昴星·冬蛇掩目（阴日）：俯视地盘酉上天盘支 */
        first = Z[mod(9 - d, 12)]
        method = '昴星·冬蛇掩目'
        chuan = [first, k[0], k[2]]
      }
    }
    if (!chuan.length) {
      // 贼克 / 比用 / 涉害：中末传 = 地盘转天盘（初传之上神，再上神）
      chuan = [first, topOf(zhiIdx(first), d), topOf(zhiIdx(topOf(zhiIdx(first), d)), d)]
    }
  }

  return { d, k, chuan, method, kz }
}

/* ==================== 天将 ==================== */

/** 昼夜：卯～申为昼，酉～寅为夜 */
export function isDayTime(shi: string): boolean {
  return [3, 4, 5, 6, 7, 8].includes(zhiIdx(shi))
}

/**
 * 昼夜判定（可被口径强制覆盖）。
 *
 * <p>`cfg.zhouYe` 为 `day`/`night` 时**不再看占时** —— 这是「昼贵/夜贵」手动档的落点：
 * 有些课在卯酉临界（如刚交卯时）上，昼占夜占各有应验，研究者需要强制指定来对照。</p>
 */
export function zhouYeOf(shi: string, cfg: DlrConfig = DEFAULT_CFG): 'day' | 'night' {
  if (cfg.zhouYe === 'day') {
    return 'day'
  }
  if (cfg.zhouYe === 'night') {
    return 'night'
  }
  return isDayTime(shi) ? 'day' : 'night'
}

/**
 * 贵人（按昼夜取贵支）。
 *
 * @param cfg 口径；`guiren` 决定用哪张表（三表差异只在甲/庚，见 GUI_SCHOOLS）
 */
export function guiRenOf(gan: string, shi: string, cfg: DlrConfig = DEFAULT_CFG): string {
  const table = GUI_SCHOOLS[cfg.guiren] ?? GUI_SCHOOLS.jiawugeng
  return (zhouYeOf(shi, cfg) === 'day' ? table.day : table.night)[gan]
}

/**
 * 十二天将布列：返回 **天盘支 → 天将**。
 *
 * <p>铁律：贵人加临于「贵支所落之地盘宫」；该宫在亥子丑寅卯辰 → 顺布，
 * 在巳午未申酉戌 → 逆布。键必须换回天盘支（写错会让三传全对而整盘将序偏移）。</p>
 */
export function jiangMapOf(
  gan: string,
  shi: string,
  d: number,
  cfg: DlrConfig = DEFAULT_CFG
): Record<string, string> {
  const gz = guiRenOf(gan, shi, cfg)
  const luo = mod(zhiIdx(gz) - d, 12)
  const order = '亥子丑寅卯辰'.includes(Z[luo]) ? JIANG_SHUN : JIANG_NI
  const out: Record<string, string> = {}
  for (let i = 0; i < 12; i++) {
    out[Z[(luo + i + d) % 12]] = JIANG_FULL[order[i]]
  }
  return out
}

/* ==================== 局数 / 行年 / 六亲 ==================== */

/** 中宫局数 = (占时序 − 月将序) mod 12 + 1 */
export function juOf(jiang: string, shi: string): number {
  return mod(zhiIdx(shi) - zhiIdx(jiang), 12) + 1
}

/**
 * 行年（古法）：男一岁起丙寅顺行、女一岁起壬申逆行，一岁一位，虚岁计。
 *
 * <p>年界按农历年（春节）—— 1975 乙卯男，2026 年虚岁 52 → 丁巳。</p>
 */
export function xingNianOf(age: number, male: boolean): string {
  const start = jiaZiIndex(male ? '丙寅' : '壬申')
  const step = (age - 1) * (male ? 1 : -1)
  return ganZhiOf(start + step)
}

/** 六亲（相对日干） */
export function liuQinOf(zhi: string, gan: string): string {
  const a = WX[zhi]
  const b = WX[gan]
  if (a === b) {
    return '兄弟'
  }
  if (SHENG[a] === b) {
    return '父母'
  }
  if (SHENG[b] === a) {
    return '子孙'
  }
  if (KE[a] === b) {
    return '官鬼'
  }
  return '妻财'
}

/* ==================== 排盘主入口 ==================== */

/**
 * 排盘。
 *
 * @param input 起课时刻（公历）
 * @param opts 月将/占时手动覆盖、真太阳时、本命、口径
 */
export function paiPan(input: DlrDateInput, opts: DlrOptions = {}): DlrChart {
  const offset = Math.round(opts.trueSolarOffsetMinutes ?? 0)
  const built = buildPillars({ solar: input.solar }, { trueSolarOffsetMinutes: offset })
  const pillars = built.pillars.map((p) => p.gan + p.zhi) as [string, string, string, string]
  const solar = built.solar
  const lunar = built.lunar

  const dayGz = pillars[2]
  const gan = dayGz.slice(0, 1)
  const zhi = dayGz.slice(1, 2)

  const jiang = opts.jiang && ZHI.includes(opts.jiang) ? opts.jiang : jiangOfSolar(solar, lunar)
  const shi = opts.shi && ZHI.includes(opts.shi) ? opts.shi : pillars[3].slice(1, 2)

  // 口径合并只做一次，往下传完整 cfg（别再各处 opts.cfg 反复合并，容易漏项）
  const cfg: DlrConfig = { ...DEFAULT_CFG, ...(opts.cfg || {}) }

  const core = sanChuanOf(gan, zhi, jiang, shi, cfg)
  const d = core.d
  const { dun, kong, xunShou } = xunInfo(gan, zhi)
  const jm = jiangMapOf(gan, shi, d, cfg)

  /* ----- 四课 ----- */
  const siKe: DlrKe[] = core.k.map((up, i) => ({
    up,
    low: [gan, core.k[0], zhi, core.k[2]][i],
    jiang: jm[up],
    type: core.kz[i].type
  }))

  /* ----- 三传（遁干 / 天将 / 六亲 / 所临地盘宫） ----- */
  const sanChuan: DlrChuan[] = core.chuan.map((x) => {
    const isKong = kong.includes(x)
    return {
      zhi: x,
      dun: isKong ? '' : dun[x] || '',
      kong: isKong,
      jiang: jm[x],
      liuQin: liuQinOf(x, gan),
      gong: Z[mod(zhiIdx(x) - d, 12)]
    }
  })

  /* ----- 天地盘十二宫（按地盘 子→亥） ----- */
  const pan: DlrGong[] = ZHI.map((gong) => {
    const tian = Z[mod(zhiIdx(gong) + d, 12)]
    return { gong, tian, jiang: jm[tian] }
  })
  const panMap: Record<string, string> = {}
  for (const g of pan) {
    panMap[g.gong] = g.tian
  }

  /* ----- 神煞 ----- */
  const kongPair: [string, string] = [kong[0], kong[1]]
  let dingMa = ''
  for (const z of ZHI) {
    if (dun[z] === '丁') {
      dingMa = z
      break
    }
  }

  /* ----- 本命 / 行年 ----- */
  let benMing = ''
  let xingNian = ''
  let xuSui = 0
  if (opts.birthYear && opts.birthYear > 1900 && opts.birthYear < 2200) {
    const birthLunar = Lunar.fromYmd(opts.birthYear, 1, 1)
    benMing = birthLunar.getYearInGanZhi()
    xuSui = lunar.getYear() - opts.birthYear + 1
    if (xuSui > 0) {
      xingNian = xingNianOf(xuSui, (opts.gender ?? 'male') === 'male')
    }
  }

  // 课体大类：method 的前缀（'遥克·蒿矢' → '遥克'、'返吟·有克:元首' → '返吟'）
  const ketiBase = core.method.split('·')[0].split(':')[0]
  const keti = KETI_CLASS[ketiBase] || ketiBase

  return {
    solarText: `${solar.getYear()}-${pad2(solar.getMonth())}-${pad2(solar.getDay())} ${pad2(solar.getHour())}:${pad2(solar.getMinute())}`,
    lunarText: `${lunar.getYearInChinese()}年${lunar.getMonthInChinese()}月${lunar.getDayInChinese()} ${lunar.getTimeZhi()}时`,
    pillars,
    dayGz,
    gan,
    zhi,
    jiang,
    jiangName: JIANG_NAME[jiang],
    shi,
    shiName: SHI_NAME[shi],
    zhouYe: zhouYeOf(shi, cfg) === 'day' ? '昼' : '夜',
    guiRen: guiRenOf(gan, shi, cfg),
    d,
    ju: juOf(jiang, shi),
    xunShou,
    xunKong: kong.join(''),
    dunGan: dun,
    siKe,
    sanChuan,
    pan,
    panMap,
    jiangMap: jm,
    method: core.method,
    keti,
    shenSha: { yiMa: YIMA[zhi], dingMa, kong: kongPair, riZhi: zhi },
    benMing,
    xingNian,
    xuSui,
    trueSolarOffset: offset,
    place: opts.place ?? '',
    engineVersion: DLR_ENGINE_VERSION
  }
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

/** 三传遁干展示口径：空亡支显示 〇（App 与古籍一致） */
export function dunText(c: DlrChuan): string {
  return c.kong ? KONG_CHAR : c.dun
}

/** 天干数组再出口（页面排十干寄宫表时用） */
export { GAN }
