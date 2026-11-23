/**
 * 六爻页面之间的快照传递。
 *
 * <p><b>为什么走存储而不是路由参数</b>：一张装好的盘 10–30KB（六爻虽然最小，
 * 六行 × 六亲/纳甲/变卦/伏神也接近 3KB），塞进 URL query 会被浏览器与网关截断；
 * 而结果页刷新后必须还在 —— 所以存 localStorage。</p>
 *
 * <p>键名带模块前缀与版本号：四个术数模块在同一域名下共存，不带前缀迟早会撞；
 * 带 `.v1` 是因为盘面结构会演进，旧快照读出来缺字段时应当作「没有」而不是拼出半张盘。</p>
 */

import { createLocalStorageKeyValue } from '@hlw/platform'
import type { LiuYaoChart, QiGuaMethod, YaoState } from './types'

const FORM_KEY = 'hlw.liuyao.form.v1'
const RESULT_KEY = 'hlw.liuyao.result.v1'

/** 起卦表单（起卦页 → 各个起卦方式页 → 排盘） */
export interface LiuYaoForm {
  /** 卦主姓名 */
  name: string
  gender: 'male' | 'female'
  /** 所占之事（用户原话，必填） */
  matter: string
  /** 占事大类（用神依据） */
  matterType: string
  /** 占事小类（可选，仅上下文） */
  matterSubType?: string
  /** 起卦方式 */
  method: QiGuaMethod
  /** 起卦时间 `YYYY-MM-DD HH:mm` */
  date: string
  /** 归档标签 id（随档案提交；只影响分类，不参与断卦） */
  tagIds?: string[]
  /** 归档标签名（仅用于界面回显，保存后由后端按 id 关联） */
  tagNames?: string[]
  /** 归档分组名（后端同名幂等） */
  groupName?: string
  /** 备注 */
  remark?: string
}

/** 结果页所需的一整份快照 */
export interface LiuYaoResult {
  chart: LiuYaoChart
  form: LiuYaoForm
  /** 六爻原始状态（改选占事类型时要重装一遍） */
  yaos: YaoState[]
  /** 起卦方式页展示过的推导过程 */
  detail?: string[]
  /** AI 会话 id：同一卦的追问要落回同一个会话 */
  conversationId?: string
  /**
   * 已保存 / 回看的档案 id。
   *
   * <p>AI 解读页的「保存解读」要挂在这条档案下；为空表示还没建档，
   * 首次保存时会用当前卦例新建一条。与 {@code conversationId} 一起随快照走，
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

export function writeLiuYaoForm(form: LiuYaoForm): void {
  store().setItem(FORM_KEY, JSON.stringify(form))
}

export function readLiuYaoForm(): LiuYaoForm | null {
  return readJson<LiuYaoForm>(FORM_KEY)
}

export function writeLiuYaoResult(result: LiuYaoResult): void {
  store().setItem(RESULT_KEY, JSON.stringify(result))
}

export function readLiuYaoResult(): LiuYaoResult | null {
  return readJson<LiuYaoResult>(RESULT_KEY)
}

/** 只更新会话 id（AI 页拿到新 id 后回写，避免离开再进来开出第二个会话） */
/** 档案建好后写回快照：否则第二条解读会再建一份一样的档案 */
export function patchProfileId(profileId: string): void {
  const current = readLiuYaoResult()
  if (current === null) return
  writeLiuYaoResult({ ...current, profileId })
}

export function patchConversationId(conversationId: string): void {
  const current = readLiuYaoResult()
  if (!current) return
  writeLiuYaoResult({ ...current, conversationId })
}

/** 起卦完成时清掉上一卦的痕迹，避免结果页读到旧盘 */
export function clearLiuYaoResult(): void {
  store().removeItem(RESULT_KEY)
}
