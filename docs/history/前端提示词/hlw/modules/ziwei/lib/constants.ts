/**
 * 紫微常量：宫位布局、四化配色、庙旺、流派选项。
 *
 * <p><b>宫位在方盘上的位置是固定的</b>：以「巳午未申」为首行，逆时针排十二支，
 * 中宫 2×2 放命主信息。所以只要拿到每个宫的 `earthlyBranch` 就能定位，
 * 不必在类型里额外带「第几宫」—— 那个下标一旦与引擎顺序错位就会整盘错位。</p>
 */

/** 地支 → 方盘 4×4 的行列（1-based） */
export const PALACE_CELL: Readonly<Record<string, { row: number; col: number }>> = {
  巳: { row: 1, col: 1 },
  午: { row: 1, col: 2 },
  未: { row: 1, col: 3 },
  申: { row: 1, col: 4 },
  辰: { row: 2, col: 1 },
  酉: { row: 2, col: 4 },
  卯: { row: 3, col: 1 },
  戌: { row: 3, col: 4 },
  寅: { row: 4, col: 1 },
  丑: { row: 4, col: 2 },
  子: { row: 4, col: 3 },
  亥: { row: 4, col: 4 },
}

/** 中宫占位（第 2 行第 2 列起，跨 2×2） */
export const CENTER_AREA = '2 / 2 / 4 / 4'

/** 四化 → 配色类（禄绿、权紫、科蓝、忌红；与主流排盘软件一致） */
export const MUTAGEN_CLASS: Readonly<Record<string, string>> = {
  禄: 'mu-lu',
  权: 'mu-quan',
  科: 'mu-ke',
  忌: 'mu-ji',
}

/** 庙旺利陷（用于给星名加亮/暗） */
export const BRIGHTNESS_LIST: readonly string[] = ['庙', '旺', '得', '利', '平', '不', '陷']

/**
 * 亮度的视觉分级：庙旺为一档、得利平为一档、不陷为一档。
 *
 * <p>七档全靠颜色区分会变成彩虹盘；三档足够表达「这颗星在这个宫是有力还是无力」。</p>
 */
export function brightnessTone(brightness: string): string {
  if (brightness === '庙' || brightness === '旺') return 'is-bright'
  if (brightness === '不' || brightness === '陷') return 'is-dim'
  return ''
}

/** 大限区间（"6-15"）→ 起始虚岁；解析失败返回 Infinity（排到末尾） */
export function decadalStart(range: string): number {
  const match = /^(\d+)/.exec(range)
  return match === null ? Number.POSITIVE_INFINITY : Number(match[1])
}

/**
 * `2026-11-03` → `2026-11-3`（去掉前导零）。
 *
 * <p>引擎的 ZiweiForm.date 只认不补零格式。起盘与运限派生**必须用同一个字符串** ——
 * 两条路径各拼一次，迟早出现「起盘成功、换个日期算运限却报日期非法」这种只在特定输入下
 * 才复现的缺陷。</p>
 */
export function unpadDate(date: string): string {
  const [year = '', month = '', day = ''] = date.split('-')
  return `${year}-${String(Number(month))}-${String(Number(day))}`
}

/* ---------------- 流派口径 ---------------- */

export type ZiweiLeapRule = 'next' | 'current' | 'half'
export type ZiweiAgeBasis = 'nominal' | 'birthday'
export type ZiweiMinorAgeBasis = 'lunar' | 'solar'
export type ZiweiGengSihua = 'GYWYT' | 'GYWTY' | 'GYWFT' | 'GYWFX' | 'GYWTX'

export interface ZiweiSettings {
  leapRule: ZiweiLeapRule
  ageBasis: ZiweiAgeBasis
  minorAgeBasis: ZiweiMinorAgeBasis
  gengSihua: ZiweiGengSihua
  /** 晚子时：晚子时算次日（默认） */
  lateZishi: 'next-day' | 'current-day'
  /** 是否按夏令时换算标准时间（1986–1991 中国大陆） */
  applyDst: boolean
}

export const DEFAULT_SETTINGS: ZiweiSettings = {
  leapRule: 'next',
  ageBasis: 'nominal',
  minorAgeBasis: 'lunar',
  gengSihua: 'GYWYT',
  lateZishi: 'next-day',
  applyDst: false,
}

export const LEAP_RULE_OPTIONS: ReadonlyArray<{ value: ZiweiLeapRule; label: string; hint: string }> = [
  { value: 'next', label: '按下月论', hint: '排盘库默认，主流软件多数如此' },
  { value: 'current', label: '按本月论', hint: '元亨利贞等站采用' },
  { value: 'half', label: '上下半月分论', hint: '初一至十五按本月，十六以后按下月' },
]

export const AGE_BASIS_OPTIONS: ReadonlyArray<{ value: ZiweiAgeBasis; label: string; hint: string }> = [
  { value: 'nominal', label: '按虚岁换限', hint: '农历年换限（默认）' },
  { value: 'birthday', label: '按周岁换限', hint: '生日换限，与虚岁口径只在换限前后一年内不同' },
]

export const MINOR_AGE_OPTIONS: ReadonlyArray<{ value: ZiweiMinorAgeBasis; label: string; hint: string }> = [
  { value: 'lunar', label: '农历虚岁', hint: '紫微传统（默认）' },
  { value: 'solar', label: '公历虚岁', hint: '元旦至春节间出生者差一宫' },
]

export const GENG_SIHUA_OPTIONS: ReadonlyArray<{ value: ZiweiGengSihua; label: string; hint: string }> = [
  { value: 'GYWYT', label: '阳武阴同', hint: '默认（十干中唯一有分歧的一干）' },
  { value: 'GYWTY', label: '阳武同阴', hint: '科忌互换' },
  { value: 'GYWFT', label: '阳武府同', hint: '天府科' },
  { value: 'GYWFX', label: '阳武府相', hint: '天府科、天相忌' },
  { value: 'GYWTX', label: '阳武同相', hint: '天同科、天相忌' },
]

export const LATE_ZISHI_OPTIONS: ReadonlyArray<{ value: 'next-day' | 'current-day'; label: string }> = [
  { value: 'next-day', label: '晚子时算次日（默认）' },
  { value: 'current-day', label: '晚子时算当日' },
]

/** 表单设置 → 引擎 options（school 四项 + lateZishi + applyDst） */
export function toCastOptions(settings: ZiweiSettings): Record<string, unknown> {
  return {
    lateZishi: settings.lateZishi,
    applyDst: settings.applyDst,
    school: {
      leapRule: settings.leapRule,
      ageBasis: settings.ageBasis,
      minorAgeBasis: settings.minorAgeBasis,
      gengSihua: settings.gengSihua,
    },
  }
}

/** 口径摘要：只列偏离默认的项 */
export function settingsSummary(settings: ZiweiSettings): string {
  const parts: string[] = []
  if (settings.leapRule !== DEFAULT_SETTINGS.leapRule) {
    parts.push(`闰月${LEAP_RULE_OPTIONS.find((o) => o.value === settings.leapRule)?.label ?? ''}`)
  }
  if (settings.ageBasis !== DEFAULT_SETTINGS.ageBasis) {
    parts.push(AGE_BASIS_OPTIONS.find((o) => o.value === settings.ageBasis)?.label ?? '')
  }
  if (settings.minorAgeBasis !== DEFAULT_SETTINGS.minorAgeBasis) {
    parts.push(MINOR_AGE_OPTIONS.find((o) => o.value === settings.minorAgeBasis)?.label ?? '')
  }
  if (settings.gengSihua !== DEFAULT_SETTINGS.gengSihua) {
    parts.push(`庚干${GENG_SIHUA_OPTIONS.find((o) => o.value === settings.gengSihua)?.label ?? ''}`)
  }
  if (settings.lateZishi !== DEFAULT_SETTINGS.lateZishi) {
    parts.push('晚子时算当日')
  }
  if (settings.applyDst) {
    parts.push('夏令时已换算')
  }
  return parts.length > 0 ? parts.filter(Boolean).join(' · ') : '默认口径'
}
