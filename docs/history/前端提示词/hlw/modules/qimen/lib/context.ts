/**
 * 奇门快照传递（localStorage）。
 *
 * <p>一张排好的奇门盘 JSON 有 10–20KB（九宫 × 十来个字段 + 克应断语），
 * 塞 URL 必然被截断；结果页刷新后必须还在，所以落本地存储。</p>
 *
 * <p>键名带模块前缀与版本号：四个术数模块同域共存，不带前缀迟早撞车。</p>
 */

import { createLocalStorageKeyValue } from '@hlw/platform'

import type { QimenSettings } from './constants'
import type { QimenChart } from './types'

const FORM_KEY = 'hlw.qimen.form.v1'
const RESULT_KEY = 'hlw.qimen.result.v1'
const SETTINGS_KEY = 'hlw.qimen.settings.v1'

/** 起局表单 */
export interface QimenForm {
  name: string
  gender: 'male' | 'female'
  matter: string
  matterType: string
  matterSubType?: string
  /** 起局时刻 `YYYY-MM-DD HH:mm` */
  date: string
  /** 地点名（启用真太阳时时用于换算与展示） */
  place?: string
  /** 经度（东经为正） */
  longitude?: number
  /** 是否启用真太阳时换算 */
  trueSolar: boolean
  /** 口径设置 */
  settings: QimenSettings
  /** 归档标签/分组/备注 */
  tagIds?: string[]
  tagNames?: string[]
  groupName?: string
  remark?: string
}

/** 结果页所需的一整份快照 */
export interface QimenResult {
  chart: QimenChart
  form: QimenForm
  /** 归一化时被自动纠正的说明（要在结果页展示，别让用户以为选什么就是什么） */
  notes: string[]
  conversationId?: string
  /**
   * 已保存 / 回看的档案 id。
   *
   * <p>AI 解读页的「保存解读」要挂在这条档案下；为空表示还没建档，
   * 首次保存时会用当前盘新建一条。与 {@code conversationId} 一起随快照走，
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

export function writeQimenForm(form: QimenForm): void {
  store().setItem(FORM_KEY, JSON.stringify(form))
}

export function readQimenForm(): QimenForm | null {
  return readJson<QimenForm>(FORM_KEY)
}

export function writeQimenResult(result: QimenResult): void {
  store().setItem(RESULT_KEY, JSON.stringify(result))
}

export function readQimenResult(): QimenResult | null {
  return readJson<QimenResult>(RESULT_KEY)
}

export function clearQimenResult(): void {
  store().removeItem(RESULT_KEY)
}

/** 档案建好后写回快照：否则第二条解读会再建一份一样的档案 */
export function patchQimenProfileId(profileId: string): void {
  const current = readQimenResult()
  if (current === null) return
  writeQimenResult({ ...current, profileId })
}

export function patchQimenConversationId(conversationId: string): void {
  const current = readQimenResult()
  if (current === null) return
  writeQimenResult({ ...current, conversationId })
}

/** 口径设置单独存一份：起局参数是「用户偏好」，换一局也要沿用 */
export function writeQimenSettings(settings: QimenSettings): void {
  store().setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function readQimenSettings(): QimenSettings | null {
  return readJson<QimenSettings>(SETTINGS_KEY)
}
