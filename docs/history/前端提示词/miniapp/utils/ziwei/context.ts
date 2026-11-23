/**
 * 紫微斗数模块的页面间上下文（起盘表单 → 命盘 → AI 断局 → 档案回看）。
 *
 * <p><b>为什么用 storage 中转而不是 URL query</b>：命盘快照（十二宫星曜、四化、大限）
 * 有 10~30KB，URL query 装不下且会被截断 —— 与六爻（utils/liuyao/context.ts）
 * 同一思路。转交完即删，不留残留。</p>
 */

import type { ZiweiChart, ZiweiForm, ZiweiResult, ZiweiReview } from './types'

/** 起盘表单暂存键 */
export const ZIWEI_FORM_KEY = 'ziwei-form'
/** 排盘结果暂存键 */
export const ZIWEI_RESULT_KEY = 'ziwei-result'
/** 档案回看暂存键 */
export const ZIWEI_REVIEW_KEY = 'ziwei-review'

/** 读起盘表单 */
export function readZiweiForm(): ZiweiForm | null {
  const raw = uni.getStorageSync(ZIWEI_FORM_KEY)
  return raw && typeof raw === 'object' ? (raw as ZiweiForm) : null
}

/** 写起盘表单 */
export function writeZiweiForm(form: ZiweiForm): void {
  uni.setStorageSync(ZIWEI_FORM_KEY, form)
}

/** 读排盘结果 */
export function readZiweiResult(): ZiweiResult | null {
  const raw = uni.getStorageSync(ZIWEI_RESULT_KEY)
  return raw && typeof raw === 'object' ? (raw as ZiweiResult) : null
}

/** 写排盘结果 */
export function writeZiweiResult(result: ZiweiResult): void {
  uni.setStorageSync(ZIWEI_RESULT_KEY, result)
}

/** 清掉暂存（离开排盘页后调用，避免旧盘面残留到下一次起盘） */
export function clearZiweiContext(): void {
  uni.removeStorageSync(ZIWEI_FORM_KEY)
  uni.removeStorageSync(ZIWEI_RESULT_KEY)
}

/** 写回看快照 */
export function writeZiweiReview(review: ZiweiReview): void {
  uni.setStorageSync(ZIWEI_REVIEW_KEY, review)
}

/** 读回看快照 */
export function readZiweiReview(): ZiweiReview | null {
  const raw = uni.getStorageSync(ZIWEI_REVIEW_KEY)
  return raw && typeof raw === 'object' ? (raw as ZiweiReview) : null
}

/** 清回看快照 */
export function clearZiweiReview(): void {
  uni.removeStorageSync(ZIWEI_REVIEW_KEY)
}

/** 命盘存档快照的 JSON（写进 archive 的 output_data） */
export function chartToJson(chart: ZiweiChart): string {
  return JSON.stringify(chart)
}
