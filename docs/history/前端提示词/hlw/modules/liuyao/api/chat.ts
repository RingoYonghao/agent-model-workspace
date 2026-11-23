/**
 * 六爻 AI 解卦入口。
 *
 * <p>传输层已上移到 `@/ai/skill-chat`（奇门、大六壬、紫微都要同一套 SSE 协议，
 * 抄四份必然有一份漏掉 `ERROR`/`DONE` 语义）。本文件只把「六爻」这个模块名
 * 接到统一的发送入口上 —— 技能/智能体的多组降级由 {@code @/ai/insight-chat} 负责，
 * 页面不必知道最终用了哪一组。</p>
 */

import type { InsightTarget } from '@/ai/insight-config'
import { sendInsight } from '@/ai/insight-chat'
import type { SkillChatBody, SkillChatHandlers } from '@/ai/skill-chat'

export type ChatStreamBody = SkillChatBody
export type ChatStreamHandlers = SkillChatHandlers

/**
 * 发起一次六爻解读。
 *
 * @param buildMessage 按目标组构建消息体（每组有自己的 sections，提示词要跟着重建）
 */
export function chatStream(
  buildMessage: (target: InsightTarget) => string,
  conversationId: string,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
): Promise<InsightTarget> {
  return sendInsight('liuyao', buildMessage, conversationId, handlers, signal)
}
