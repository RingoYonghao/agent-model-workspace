/**
 * 奇门常量与口径归一化。
 *
 * <p><b>为什么互斥规则要写成代码而不是靠界面禁用</b>：奇门的口径维度互相牵制
 * （刻家必阴遁、分/年/日家必阳遁、飞盘只能时家），界面禁用只是「不让点」，
 * 一旦从 storage 恢复一份旧设置、或用户先选 A 再选 B 造成组合非法，
 * 就会把非法组合发给引擎 —— 引擎会报 PAN006，用户看到的是一句技术错误。
 * 所以每次提交前都要在 {@link normalizeSettings} 里做一次归一化，并把「被自动改了什么」
 * 作为提示带回界面。</p>
 */

/** 不参与计算的展示常量：宫名 */
export const GONG_NAME: Readonly<Record<number, string>> = {
  1: '坎', 2: '坤', 3: '震', 4: '巽', 5: '中', 6: '乾', 7: '兑', 8: '艮', 9: '离',
}

/** 各宫所辖地支（空亡/驿马标记用；中宫无地支） */
export const GONG_ZHI: Readonly<Record<number, readonly string[]>> = {
  1: ['子'], 8: ['丑', '寅'], 3: ['卯'], 4: ['辰', '巳'], 9: ['午'],
  2: ['未', '申'], 7: ['酉'], 6: ['戌', '亥'],
}

/** 传统盘面显示顺序：上离下坎、左震右兑 */
export const DISPLAY_GRID: readonly (readonly number[])[] = [
  [4, 9, 2],
  [3, 5, 7],
  [8, 1, 6],
]

/** 起局单位 */
export type QimenJia = 'shi' | 'ke' | 'fen' | 'nian' | 'ri'

/** 阴阳遁（`auto` 交给引擎按节气判定） */
export type QimenDun = 'auto' | 'yin' | 'yang'

/** 盘式：转盘 / 飞盘（飞盘仅时家） */
export type QimenPan = 'zhuan' | 'fei'

/** 定局法 */
export type QimenDingJuFa = 'chaibu' | 'maoshan' | 'zhirun'

/** 日家流派 */
export type QimenRiSchool = 'threeDay' | 'numberSum'

export interface QimenSettings {
  jia: QimenJia
  dun: QimenDun
  pan: QimenPan
  /** 0 = 自动（按节气定局） */
  ju: number
  dingJuFa: QimenDingJuFa
  riSchool: QimenRiSchool
}

export const DEFAULT_SETTINGS: QimenSettings = {
  jia: 'shi',
  dun: 'auto',
  pan: 'zhuan',
  ju: 0,
  dingJuFa: 'chaibu',
  riSchool: 'threeDay',
}

export const JIA_OPTIONS: ReadonlyArray<{ value: QimenJia; label: string; hint: string }> = [
  { value: 'shi', label: '时家', hint: '以时辰为起局单位（默认）' },
  { value: 'ke', label: '刻家', hint: '一时辰 12 刻，必为阴遁' },
  { value: 'fen', label: '分家', hint: '一时辰 12 分，必为阳遁' },
  { value: 'nian', label: '年家', hint: '一元 60 年共用一局，恒阴遁' },
  { value: 'ri', label: '日家', hint: '八门择日，只排八门' },
]

export const PAN_OPTIONS: ReadonlyArray<{ value: QimenPan; label: string; hint: string }> = [
  { value: 'zhuan', label: '转盘', hint: '九星八门沿八宫环转' },
  { value: 'fei', label: '飞盘', hint: '仅时家可用' },
]

export const DUN_OPTIONS: ReadonlyArray<{ value: QimenDun; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'yin', label: '阴遁' },
  { value: 'yang', label: '阳遁' },
]

export const DINGJU_OPTIONS: ReadonlyArray<{ value: QimenDingJuFa; label: string; hint: string }> = [
  { value: 'chaibu', label: '拆补', hint: '古典拆补法（默认）' },
  { value: 'maoshan', label: '茅山', hint: '茅山道士派' },
  { value: 'zhirun', label: '超接置闰', hint: '置闰法' },
]

export const RI_SCHOOL_OPTIONS: ReadonlyArray<{ value: QimenRiSchool; label: string }> = [
  { value: 'threeDay', label: '三日一局' },
  { value: 'numberSum', label: '数余法' },
]

/** 定局法只在「阳遁 + 时家」下有意义；其余组合引擎会用固定口径 */
export function dingJuSelectable(settings: QimenSettings): boolean {
  return settings.jia === 'shi' && settings.dun !== 'yin'
}

/** 飞盘只在时家可用 */
export function feiPanSelectable(settings: QimenSettings): boolean {
  return settings.jia === 'shi'
}

/**
 * 归一化：把非法组合纠正成合法组合，并返回被改动的说明。
 *
 * <p>返回的 `notes` 必须展示给用户 —— 悄悄改掉口径会让人以为「我选的是 A，
 * 出来的盘是 B」，对不上时无从判断是算法错还是被自动纠正了。</p>
 */
export function normalizeSettings(input: QimenSettings): {
  settings: QimenSettings
  notes: string[]
} {
  const settings: QimenSettings = { ...input }
  const notes: string[] = []

  // 飞盘只支持时家
  if (settings.pan === 'fei' && settings.jia !== 'shi') {
    settings.pan = 'zhuan'
    notes.push('飞盘仅支持时家，已切回转盘')
  }

  // 刻家必阴遁；分/年/日家必阳遁（各派口径固定，不由用户选）
  if (settings.jia === 'ke' && settings.dun === 'yang') {
    settings.dun = 'yin'
    notes.push('刻家固定阴遁，已改为阴遁')
  }
  if ((settings.jia === 'fen' || settings.jia === 'nian' || settings.jia === 'ri') && settings.dun === 'yin') {
    settings.dun = 'yang'
    notes.push('分家/年家/日家固定阳遁，已改为阳遁')
  }

  // 定局法仅在阳遁时家下可选，其余组合回到默认，避免发出无效 options
  if (!dingJuSelectable(settings) && settings.dingJuFa !== DEFAULT_SETTINGS.dingJuFa) {
    settings.dingJuFa = DEFAULT_SETTINGS.dingJuFa
    notes.push('当前口径不支持选择定局法，已回到拆补')
  }

  return { settings, notes }
}

/** 表单设置 → 引擎 options（只传有意义的键） */
export function toCastOptions(settings: QimenSettings): Record<string, unknown> {
  const options: Record<string, unknown> = { jia: settings.jia }
  if (settings.pan === 'fei') options.pan = 'fei'
  if (settings.dun !== 'auto') options.dun = settings.dun
  if (settings.ju >= 1 && settings.ju <= 9) options.ju = settings.ju
  if (dingJuSelectable(settings)) options.dingJuFa = settings.dingJuFa
  if (settings.jia === 'ri') options.riSchool = settings.riSchool
  return options
}

/** 设置摘要（折叠时只显示偏离默认的项，与小程序口径一致） */
export function settingsSummary(settings: QimenSettings): string {
  const parts: string[] = [JIA_OPTIONS.find((o) => o.value === settings.jia)?.label ?? '时家']
  if (settings.pan === 'fei') parts.push('飞盘')
  if (settings.dun !== 'auto') parts.push(settings.dun === 'yin' ? '阴遁' : '阳遁')
  if (settings.ju >= 1 && settings.ju <= 9) parts.push(`${settings.ju} 局`)
  if (dingJuSelectable(settings) && settings.dingJuFa !== DEFAULT_SETTINGS.dingJuFa) {
    parts.push(DINGJU_OPTIONS.find((o) => o.value === settings.dingJuFa)?.label ?? '')
  }
  if (settings.jia === 'ri') {
    parts.push(RI_SCHOOL_OPTIONS.find((o) => o.value === settings.riSchool)?.label ?? '')
  }
  return parts.filter(Boolean).join(' · ')
}
