/**
 * 紫微快照（localStorage）。
 *
 * <p>一张本命盘 JSON 有 30–60KB（十二宫 × 主辅杂曜 + 四化 + 大限），是所有术数里最大的，
 * 只能落本地存储。键名带模块前缀与版本号。</p>
 */

import { createLocalStorageKeyValue } from '@hlw/platform'

import type { ZiweiSettings } from './constants'
import type { ZiweiCalendar, ZiweiChart, ZiweiGender } from './types'

const FORM_KEY = 'hlw.ziwei.form.v1'
const RESULT_KEY = 'hlw.ziwei.result.v1'
const SETTINGS_KEY = 'hlw.ziwei.settings.v1'

export interface ZiweiForm {
  name: string
  gender: ZiweiGender
  calendar: ZiweiCalendar
  /** 出生日期 `YYYY-M-D`（按 calendar 口径；农历闰月另用 leapMonth 标记） */
  date: string
  leapMonth: boolean
  /** 出生时间 `HH:mm` */
  time: string
  birthPlace?: string
  longitude?: number
  trueSolar: boolean
  matter: string
  settings: ZiweiSettings
  tagIds?: string[]
  tagNames?: string[]
  groupName?: string
  remark?: string
}

export interface ZiweiResult {
  chart: ZiweiChart
  form: ZiweiForm
  /** 引擎给的口径警告（如未提供性别） */
  warnings: string[]
  /** 起盘时间（毫秒） */
  eventTime: number
  conversationId?: string
  /**
   * 已保存 / 回看的档案 id。
   *
   * <p>AI 解读页的「保存解读」要挂在这条档案下；为空表示还没建档，
   * 首次保存时会用当前盘新建一条。与 {@code conversationId} 一起随快照走，
   * 刷新解读页也不丢。</p>
   */
  profileId?: string
  /**
   * 档案未记录排盘口径、已按默认值兜底。
   *
   * <p>回看时必须提示：否则用户会以为当年就是按这套口径排的，
   * 而实际可能差一个闰月或一个庚干变体。</p>
   */
  degraded?: boolean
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

export function writeZiweiForm(form: ZiweiForm): void {
  store().setItem(FORM_KEY, JSON.stringify(form))
}

export function readZiweiForm(): ZiweiForm | null {
  return readJson<ZiweiForm>(FORM_KEY)
}

export function writeZiweiResult(result: ZiweiResult): void {
  store().setItem(RESULT_KEY, JSON.stringify(result))
}

export function readZiweiResult(): ZiweiResult | null {
  return readJson<ZiweiResult>(RESULT_KEY)
}

export function clearZiweiResult(): void {
  store().removeItem(RESULT_KEY)
}

/** 档案建好后写回快照：否则第二条解读会再建一份一样的档案 */
export function patchZiweiProfileId(profileId: string): void {
  const current = readZiweiResult()
  if (current === null) return
  writeZiweiResult({ ...current, profileId })
}

export function patchZiweiConversationId(conversationId: string): void {
  const current = readZiweiResult()
  if (current === null) return
  writeZiweiResult({ ...current, conversationId })
}

export function writeZiweiSettings(settings: ZiweiSettings): void {
  store().setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function readZiweiSettings(): ZiweiSettings | null {
  return readJson<ZiweiSettings>(SETTINGS_KEY)
}
