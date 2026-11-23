import type { BaziChart, BaziDetail } from '@/utils/lunisolar/types'

/**
 * 智能测算的一次性上下文。
 *
 * <p>起盘页写入 storage → 测算对话页读取后<b>立即删除</b>。
 * 为什么不走 URL：chart + detail 有 20–30KB，远超小程序 URL 的安全长度。</p>
 */
export const SMART_CHAT_STORAGE_KEY = 'bazi:smartChat'

export interface SmartChatContext {
  /** 起盘瞬间建的草稿档案 id（AI 完成后把解读回写进去） */
  profileId: string
  /** 会话 id：随档案一起保存，后续追问可续接同一上下文 */
  conversationId: string
  /** 自动发送的盘面提示词 */
  prompt: string
  chart: BaziChart
  detail: BaziDetail
  /** 晚子时口径（回写 output_data 时要原样保留） */
  sect: number
}

/** 一段可展示的解读小节 */
export interface AnswerSection {
  title: string
  content: string
}

/** 案例标题：取首个非空行前 30 字（AI 常以「命主：…」或「一、…」开头） */
export function buildCaseTitle(text: string): string {
  const first = text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? 'AI 解读'
  return first.length > 30 ? `${first.slice(0, 30)}…` : first
}

/**
 * 把 AI 解读按小节拆开，便于在档案里分节展示。
 *
 * <p>提示词要求「一、…六、」的结构，但模型也可能输出 markdown 标题或加粗标题，
 * 所以三种都识别。识别不出至少 2 节时返回空数组 —— 宁可整段展示，也不要把
 * 正文里的普通编号句误判成标题。</p>
 */
export function splitAnswerSections(text: string): AnswerSection[] {
  const lines = text.split(/\r?\n/)
  // 一、/ 1. / ## 标题 / **标题**（标题行长度限制在下方判断，避免正文长句被误判）
  const heading = /^\s*(?:[一二三四五六七八九十]+[、.．)）]|\d{1,2}[、.．)）]|#{2,4}\s+|\*\*[^*]+\*\*)\s*/
  const sections: AnswerSection[] = []
  let title = ''
  let body: string[] = []
  const preamble: string[] = []

  const flush = (): void => {
    const content = body.join('\n').trim()
    if (title && content) {
      sections.push({ title, content })
    }
    title = ''
    body = []
  }

  for (const line of lines) {
    const isHeading = heading.test(line) && line.trim().length <= 40
    if (isHeading) {
      flush()
      title = line
        .replace(/^\s*(?:[一二三四五六七八九十]+[、.．)）]|\d{1,2}[、.．)）]|#{2,4}\s+)/, '')
        .replace(/^\*\*/, '')
        .replace(/\*\*$/, '')
        .trim()
      continue
    }
    if (title) {
      body.push(line)
    } else {
      preamble.push(line)
    }
  }
  flush()

  if (sections.length < 2) {
    return []
  }
  // 开头导语并入首节，避免丢失
  const head = preamble.join('\n').trim()
  if (head) {
    sections[0] = { title: sections[0].title, content: `${head}\n${sections[0].content}`.trim() }
  }
  return sections
}

/** 取出并清空上下文（页面只该消费一次） */
export function takeSmartChatContext(): SmartChatContext | null {
  const raw = uni.getStorageSync(SMART_CHAT_STORAGE_KEY)
  uni.removeStorageSync(SMART_CHAT_STORAGE_KEY)
  if (!raw) {
    return null
  }
  try {
    // 存的是对象时直接返回；个别端会序列化成字符串，兼容处理
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) as SmartChatContext
  } catch {
    return null
  }
}
