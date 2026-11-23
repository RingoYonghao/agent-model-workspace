/**
 * 大六壬常量与口径选项。
 *
 * <p><b>大六壬的口径分歧集中在四处</b>（涉害取法、涉害寄宫、贵人、昼夜），
 * 各家在这一处给出的初传可能完全不同。所以这些不是「高级设置」而是必须显式声明的口径，
 * 界面上要能一眼看到「本课用的是哪一套」—— 否则用户拿着两张不同的盘永远说不清谁对。</p>
 *
 * <p>默认值全部对齐参考 App；偏离默认时引擎会返回 PAN_W001/W002 警告，页面必须展示。</p>
 */

/** 地支（索引即序数：子=0 … 亥=11） */
export const ZHI: readonly string[] = '子丑寅卯辰巳午未申酉戌亥'.split('')

/** 十二月将名（支 → 将名） */
export const JIANG_NAME: Readonly<Record<string, string>> = {
  子: '神后', 丑: '大吉', 寅: '功曹', 卯: '太冲', 辰: '天罡', 巳: '太乙',
  午: '胜光', 未: '小吉', 申: '传送', 酉: '从魁', 戌: '河魁', 亥: '登明',
}

/** 空亡位显示字符（空亡支不标遁干） */
export const KONG_CHAR = '〇'

/**
 * 天地盘方盘栅格（4×4 环布，中宫 2×2 由页面放局数与月将信息）。
 *
 * <p>传统排法：巳在左上，顺时针 巳午未申 / 酉 / 戌 / 亥子丑寅（自右向左）/ 卯 / 辰。</p>
 */
export const PAN_GRID: ReadonlyArray<readonly (string | null)[]> = [
  ['巳', '午', '未', '申'],
  ['辰', null, null, '酉'],
  ['卯', null, null, '戌'],
  ['寅', '丑', '子', '亥'],
]

/** 涉害取法 */
export type ShehaiTake = 'depth' | 'mengzhong'
/** 涉害寄宫 */
export type ShehaiJigong = 'none' | 'add'
/** 贵人口径 */
export type GuirenSchool = 'jiawugeng' | 'jiawujian' | 'jiamaowugeng'
/** 昼夜贵 */
export type ZhouYeMode = 'auto' | 'day' | 'night'

export interface DlrSettings {
  shehaiTake: ShehaiTake
  shehaiJigong: ShehaiJigong
  guiren: GuirenSchool
  zhouYe: ZhouYeMode
}

export const DEFAULT_SETTINGS: DlrSettings = {
  shehaiTake: 'depth',
  shehaiJigong: 'none',
  guiren: 'jiawugeng',
  zhouYe: 'auto',
}

export const SHEHAI_TAKE_OPTIONS: ReadonlyArray<{ value: ShehaiTake; label: string; hint: string }> = [
  { value: 'depth', label: '数涉害深浅', hint: '取最深者，并列才看孟仲（默认，与参考 App 一致）' },
  { value: 'mengzhong', label: '直取孟仲', hint: '不数深浅，多候选直接取孟→仲（研究对照用）' },
]

export const SHEHAI_JIGONG_OPTIONS: ReadonlyArray<{ value: ShehaiJigong; label: string; hint: string }> = [
  { value: 'none', label: '不计寄宫', hint: '只数地盘支（默认）' },
  { value: 'add', label: '含寄宫', hint: '地支与寄干各计一次' },
]

export const GUIREN_OPTIONS: ReadonlyArray<{ value: GuirenSchool; label: string; hint: string }> = [
  { value: 'jiawugeng', label: '甲戊庚牛羊', hint: '默认，与参考 App 一致' },
  { value: 'jiawujian', label: '甲戊兼牛羊', hint: '庚改用虎马（《大六壬大全》系）' },
  { value: 'jiamaowugeng', label: '甲羊戊庚牛', hint: '甲与戊庚分列' },
]

export const ZHOUYE_OPTIONS: ReadonlyArray<{ value: ZhouYeMode; label: string }> = [
  { value: 'auto', label: '自动（卯酉分界）' },
  { value: 'day', label: '强制昼贵' },
  { value: 'night', label: '强制夜贵' },
]

/** 表单设置 → 引擎 options.cfg（只传四项口径，其余由引擎默认） */
export function toCastCfg(settings: DlrSettings): Record<string, unknown> {
  return {
    shehaiTake: settings.shehaiTake,
    shehaiJigong: settings.shehaiJigong,
    guiren: settings.guiren,
    zhouYe: settings.zhouYe,
  }
}

/** 口径摘要：只列偏离默认的项，全默认时给「默认口径」 */
export function settingsSummary(settings: DlrSettings): string {
  const parts: string[] = []
  if (settings.shehaiTake !== DEFAULT_SETTINGS.shehaiTake) {
    parts.push(SHEHAI_TAKE_OPTIONS.find((o) => o.value === settings.shehaiTake)?.label ?? '')
  }
  if (settings.shehaiJigong !== DEFAULT_SETTINGS.shehaiJigong) {
    parts.push(SHEHAI_JIGONG_OPTIONS.find((o) => o.value === settings.shehaiJigong)?.label ?? '')
  }
  if (settings.guiren !== DEFAULT_SETTINGS.guiren) {
    parts.push(GUIREN_OPTIONS.find((o) => o.value === settings.guiren)?.label ?? '')
  }
  if (settings.zhouYe !== DEFAULT_SETTINGS.zhouYe) {
    parts.push(ZHOUYE_OPTIONS.find((o) => o.value === settings.zhouYe)?.label ?? '')
  }
  return parts.length > 0 ? parts.filter(Boolean).join(' · ') : '默认口径'
}
