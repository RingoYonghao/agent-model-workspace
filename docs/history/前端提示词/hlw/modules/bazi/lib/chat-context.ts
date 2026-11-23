/**
 * 八字「AI 解读」的跨页快照（localStorage）。
 *
 * <p><b>为什么要落本地存储而不是走路由参数</b>：盘面（四柱 + 藏干 + 神煞 + 大运流年）
 * 有十几 KB，塞进 query 会撞浏览器 URL 长度上限；走 store 又会在刷新后丢失，
 * 而「刷新一下接着看解读」是常见动作。</p>
 *
 * <p><b>为什么单独一个 key，不复用排盘页状态</b>：解读页只读快照、不回写表单；
 * 共用一份状态会让「在解读页改了东西、排盘页跟着变」这种耦合变得可能，
 * 而这两页的职责本来就是分开的。</p>
 */
import type { ArchiveSaveRequest } from '@hlw/contracts'
import { createLocalStorageKeyValue } from '@hlw/platform'

import type { BaziPanChart } from '../api/pan'

const KEY = 'hlw.bazi.chat.v1'

/** 生成提示词需要的表单信息（盘面里没有这些） */
export interface BaziChatForm {
  name?: string
  gender: 'male' | 'female'
  birthPlace?: string
  longitude?: number
  /** 真太阳时的展示文案，已在排盘页算好，解读页不重算 */
  trueSolarText?: string
  matter?: string
}

export interface BaziChatSnapshot {
  chart: BaziPanChart
  /**
   * 排盘页提前算好的档案落库请求。
   *
   * <p>解读常常发生在「还没保存档案」的时候（刚排完盘就直接问 AI）。此时点「保存解读」
   * 需要先建档案，而建档案要还原墙钟、真太阳时偏移、出生地编码等一串字段 ——
   * 那套换算已经写在排盘侧（`buildArchivePayload`），这里存一份结果，解读页就不必
   * 再引一遍换算逻辑（重复实现迟早与档案页存出的数据不一致）。</p>
   */
  saveRequest: ArchiveSaveRequest
  /** 已有档案时直接挂解读；空 = 还没建档，保存解读时才建 */
  profileId?: string
  form: BaziChatForm
  /**
   * 用户气泡上的一行摘要。
   *
   * <p>整段提示词有几十行（四柱 + 大运 + 解读要求），原样铺在气泡里会把回答挤出屏幕，
   * 用户也读不出重点。摘要只留「哪一天、什么时辰」。</p>
   */
  summary: string
  conversationId?: string
}

function store() {
  return createLocalStorageKeyValue(window.localStorage)
}

export function writeBaziChat(snapshot: BaziChatSnapshot): void {
  store().setItem(KEY, JSON.stringify(snapshot))
}

export function readBaziChat(): BaziChatSnapshot | null {
  const raw = store().getItem(KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as BaziChatSnapshot
  } catch {
    return null
  }
}

/** 会话 id 建好后写回：离开再进来要接着聊，而不是每次新开一段 */
export function patchBaziConversationId(conversationId: string): void {
  const current = readBaziChat()
  if (current === null) return
  store().setItem(KEY, JSON.stringify({ ...current, conversationId }))
}

/**
 * 档案 id 建好后写回。
 *
 * <p>保存第一条解读时会顺带建档案，id 必须记住 —— 否则保存第二条解读又会建一份档案，
 * 档案页里立刻出现两条内容相同、时间相隔几秒的记录。</p>
 */
export function patchBaziProfileId(profileId: string): void {
  const current = readBaziChat()
  if (current === null) return
  store().setItem(KEY, JSON.stringify({ ...current, profileId }))
}
