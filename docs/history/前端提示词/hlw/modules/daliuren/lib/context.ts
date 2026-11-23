/**
 * 大六壬快照（localStorage）。
 *
 * <p>盘面 10–20KB（十二宫 + 四课 + 三传 + 旬遁干表），塞 URL 会被截断；
 * 结果页刷新后必须还在，所以落本地存储。键名带模块前缀与版本号。</p>
 */

import { createLocalStorageKeyValue } from '@hlw/platform'

import type { DlrSettings } from './constants'
import type { DlrChart } from './types'

const FORM_KEY = 'hlw.daliuren.form.v1'
const RESULT_KEY = 'hlw.daliuren.result.v1'
const SETTINGS_KEY = 'hlw.daliuren.settings.v1'

export interface DlrForm {
  name: string
  gender: 'male' | 'female'
  matter: string
  matterType: string
  matterSubType?: string
  /** 起课时刻 `YYYY-MM-DD HH:mm`（公历） */
  date: string
  /** 手动月将（空 = 按中气自动） */
  jiang: string
  /** 手动占时（空 = 按时柱） */
  shi: string
  /** 本命出生年（0 = 不填） */
  birthYear: number
  place?: string
  longitude?: number
  trueSolar: boolean
  settings: DlrSettings
  tagIds?: string[]
  tagNames?: string[]
  groupName?: string
  remark?: string
}

export interface DlrResult {
  chart: DlrChart
  form: DlrForm
  /** 引擎给出的口径警告（PAN_W001/W002），必须在结果页展示 */
  warnings: string[]
  conversationId?: string
  /**
   * 已保存 / 回看的档案 id。
   *
   * <p>AI 解读页的「保存解读」要挂在这条档案下；为空表示还没建档，
   * 首次保存时会用当前课体新建一条。与 {@code conversationId} 一起随快照走，
   * 刷新解读页也不丢。</p>
   */
  profileId?: string
}

function store() {
  return createLocalStorageKeyValue(window.localStorage)
}

function readJson<T>(key: string): T | null {
  const raw = store().getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function writeDlrForm(form: DlrForm): void {
  store().setItem(FORM_KEY, JSON.stringify(form))
}

export function readDlrForm(): DlrForm | null {
  return readJson<DlrForm>(FORM_KEY)
}

export function writeDlrResult(result: DlrResult): void {
  store().setItem(RESULT_KEY, JSON.stringify(result))
}

export function readDlrResult(): DlrResult | null {
  return readJson<DlrResult>(RESULT_KEY)
}

export function clearDlrResult(): void {
  store().removeItem(RESULT_KEY)
}

/** 档案建好后写回快照：否则第二条解读会再建一份一样的档案 */
export function patchDlrProfileId(profileId: string): void {
  const current = readDlrResult()
  if (current === null) return
  writeDlrResult({ ...current, profileId })
}

export function patchDlrConversationId(conversationId: string): void {
  const current = readDlrResult()
  if (current === null) return
  writeDlrResult({ ...current, conversationId })
}

export function writeDlrSettings(settings: DlrSettings): void {
  store().setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function readDlrSettings(): DlrSettings | null {
  return readJson<DlrSettings>(SETTINGS_KEY)
}
