/**
 * 六爻模块的页面间上下文（起卦表单 → 指定爻 → 排盘 → AI 解卦）。
 *
 * <p><b>为什么用 storage 中转而不是 URL query</b>：盘面快照（含装卦盘、六亲六神、
 * 纳甲干支）有 10~30KB，URL query 装不下且会被截断 —— 与八字模块
 * （{@code utils/bazi/smartChat.ts}）同一思路。转交完即删，不留残留。</p>
 */

import type { AiCaseBrief } from '@/api/archive'

import type { LiuYaoChart, QiGuaMethod, YaoState } from './types'

/** 起卦表单暂存键 */
export const LIUYAO_FORM_KEY = 'liuyao-form'
/** 排盘结果暂存键 */
export const LIUYAO_RESULT_KEY = 'liuyao-result'

/** 起卦表单 */
export interface LiuYaoForm {
  /** 卦主姓名 */
  name: string
  /** 卦主性别 */
  gender: 'male' | 'female'
  /** 占事大类 */
  category: string
  /** 占事小类 */
  subType: string
  /** 占事描述 */
  matter: string
  /** 起卦方式 */
  method: QiGuaMethod
  /** 起卦时间 */
  date: string
  /**
   * 分组名（空 = 未分组）。
   *
   * <p>存名字而不是 id：后端 {@code groupName} 为空或不存在时会落到内置「未分组」，
   * 传名字省掉一次「先把 id 换成名字」的查询，也与八字起盘卡同一口径。</p>
   */
  group?: string
  /** 已选标签 id（建档时随档案落库） */
  tagIds?: string[]
  /** 已选标签名（仅界面回显，后端不要） */
  tagNames?: string[]
  /** 备注（标签弹层里一起填的自由文本） */
  remark?: string
}

/** 排盘结果 */
export interface LiuYaoResult {
  /** 六爻（自下而上） */
  yaos: YaoState[]
  /** 起卦时间 */
  date: string
  /** 装卦盘 */
  chart: LiuYaoChart
  /** 起卦方式 */
  method: QiGuaMethod
  /** 起卦表单（从表单页带过来） */
  form: LiuYaoForm
  /** 草稿档案 id（排盘页建档后回填；保存案例时要用它写解读） */
  profileId?: string
  /**
   * AI 解卦会话 id。
   *
   * <p>档案侧存一份（output_data.conversationId，AI 保存案例时写入），
   * 回看时带回这里 —— chat 页优先复用它，续接当时的对话而不是开新会话；
   * 没有就现场生成（老档案 / 尚未解卦）。</p>
   */
  conversationId?: string
}

/** 读起卦表单 */
export function readLiuYaoForm(): LiuYaoForm | null {
  const raw = uni.getStorageSync(LIUYAO_FORM_KEY)
  return raw && typeof raw === 'object' ? (raw as LiuYaoForm) : null
}

/** 写起卦表单 */
export function writeLiuYaoForm(form: LiuYaoForm): void {
  uni.setStorageSync(LIUYAO_FORM_KEY, form)
}

/** 读排盘结果 */
export function readLiuYaoResult(): LiuYaoResult | null {
  const raw = uni.getStorageSync(LIUYAO_RESULT_KEY)
  return raw && typeof raw === 'object' ? (raw as LiuYaoResult) : null
}

/** 写排盘结果 */
export function writeLiuYaoResult(result: LiuYaoResult): void {
  uni.setStorageSync(LIUYAO_RESULT_KEY, result)
}

/** 清掉两份暂存（离开排盘页后调用，避免旧盘面残留到下一次起卦） */
export function clearLiuYaoContext(): void {
  uni.removeStorageSync(LIUYAO_FORM_KEY)
  uni.removeStorageSync(LIUYAO_RESULT_KEY)
}

/** 档案回看暂存键（档案页 → 排盘页回看模式） */
export const LIUYAO_REVIEW_KEY = 'liuyao-review'

/** 回看快照：排盘结果 + 档案侧的回看元信息 */
export interface LiuYaoReview {
  /** 排盘结果（chart 为存档快照，回看时直接展示、不重算） */
  result: LiuYaoResult
  /** 档案 id（回看态的「保存案例」「AI 解卦写解读」都落回这条档案） */
  profileId: string
  /** 用户是否已点过「保存案例」（output_data.savedAt 有值）——决定保存按钮的初始态 */
  saved: boolean
  /** 保存时间（毫秒）；草稿档案没有 */
  savedAt?: number
  /** AI 解读（archive_note 解析而来，按时间倒序，最新在前） */
  aiHistory: AiCaseBrief[]
}

/** 写回看快照 */
export function writeLiuYaoReview(review: LiuYaoReview): void {
  uni.setStorageSync(LIUYAO_REVIEW_KEY, review)
}

/** 读回看快照 */
export function readLiuYaoReview(): LiuYaoReview | null {
  const raw = uni.getStorageSync(LIUYAO_REVIEW_KEY)
  return raw && typeof raw === 'object' ? (raw as LiuYaoReview) : null
}
