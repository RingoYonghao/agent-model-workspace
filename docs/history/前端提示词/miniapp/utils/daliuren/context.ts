/**
 * 大六壬模块的页面间上下文（起课表单 → 排盘 → AI 断课 → 档案回看）。
 *
 * <p>与奇门 {@code utils/qimen/context.ts} 同构：盘面快照较大，用 storage 中转
 * 而不是 URL query。</p>
 */

import type { DlrForm, DlrResult, DlrReview } from './types'

/** 起课表单暂存键 */
export const DLR_FORM_KEY = 'daliuren-form'
/** 排盘结果暂存键 */
export const DLR_RESULT_KEY = 'daliuren-result'
/** 档案回看暂存键 */
export const DLR_REVIEW_KEY = 'daliuren-review'

/** 读起课表单 */
export function readDaliurenForm(): DlrForm | null {
  const raw = uni.getStorageSync(DLR_FORM_KEY)
  return raw && typeof raw === 'object' ? (raw as DlrForm) : null
}

/** 写起课表单 */
export function writeDaliurenForm(form: DlrForm): void {
  uni.setStorageSync(DLR_FORM_KEY, form)
}

/** 读排盘结果 */
export function readDaliurenResult(): DlrResult | null {
  const raw = uni.getStorageSync(DLR_RESULT_KEY)
  return raw && typeof raw === 'object' ? (raw as DlrResult) : null
}

/** 写排盘结果 */
export function writeDaliurenResult(result: DlrResult): void {
  uni.setStorageSync(DLR_RESULT_KEY, result)
}

/** 写回看快照 */
export function writeDaliurenReview(review: DlrReview): void {
  uni.setStorageSync(DLR_REVIEW_KEY, review)
}

/** 读回看快照 */
export function readDaliurenReview(): DlrReview | null {
  const raw = uni.getStorageSync(DLR_REVIEW_KEY)
  return raw && typeof raw === 'object' ? (raw as DlrReview) : null
}
