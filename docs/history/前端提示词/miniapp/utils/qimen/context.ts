/**
 * 奇门模块的页面间上下文（起局表单 → 排盘 → AI 断局）。
 *
 * 与六爻的 utils/liuyao/context.ts 同构：盘面快照较大，用 storage 中转
 * 而不是 URL query；转交完即删，不留残留。
 */

import type { AiCaseBrief } from '@/api/archive'
import type { QimenChart } from './types'

/** 起局表单暂存键 */
export const QIMEN_FORM_KEY = 'qimen-form'
/** 排盘结果暂存键 */
export const QIMEN_RESULT_KEY = 'qimen-result'

/** 起局表单 */
export interface QimenForm {
  /** 求测人名称（空 = 无名局） */
  name: string
  /** 求测人性别 */
  gender: 'male' | 'female'
  /** 占事大类 */
  category: string
  /** 占事小类 */
  subType: string
  /** 所占之事 */
  matter: string
  /** 起局时刻（ISO 形态 yyyy-MM-ddTHH:mm，公历） */
  date: string
  /** 手动指定局数 1-9；0 = 自动（按盘式定局法） */
  juManual: number
  /** 起局类型：shi = 时家（缺省）；ke = 刻家（一时辰 12 刻 × 10 分钟） */
  jia?: 'shi' | 'ke' | 'fen' | 'nian' | 'ri'
  /** 盘式：yin = 阴盘·转盘（缺省）；yang = 阳盘·转盘；fei = 飞盘（仅时家） */
  pan?: 'yin' | 'yang' | 'fei'
  /** 阴阳遁：auto = 按节气（缺省）；yang/yin = 手动指定 */
  dunMode?: 'auto' | 'yang' | 'yin'
  /** 起局地点文本（选填，仅展示与存档回显） */
  place?: string
  /** 起局地点经度（东经为正）；空 = 未选地点 */
  longitude?: number
  /** 是否启用真太阳时换算（需同时有 longitude 才生效） */
  trueSolar?: boolean
  /** 分组名（空 = 未分组） */
  group?: string
  /** 已选标签 id */
  tagIds?: string[]
  /** 已选标签名（仅界面回显） */
  tagNames?: string[]
  /** 备注 */
  remark?: string
}

/** 排盘结果 */
export interface QimenResult {
  /** 盘面（排盘页起局时现算） */
  chart: QimenChart
  /** 起局表单（从起局页带过来） */
  form: QimenForm
  /** 草稿档案 id（排盘页建档后回填） */
  profileId?: string
  /** AI 断局会话 id（续接多轮对话） */
  conversationId?: string
}

/** 读起局表单 */
export function readQimenForm(): QimenForm | null {
  const raw = uni.getStorageSync(QIMEN_FORM_KEY)
  return raw && typeof raw === 'object' ? (raw as QimenForm) : null
}

/** 写起局表单 */
export function writeQimenForm(form: QimenForm): void {
  uni.setStorageSync(QIMEN_FORM_KEY, form)
}

/** 读排盘结果 */
export function readQimenResult(): QimenResult | null {
  const raw = uni.getStorageSync(QIMEN_RESULT_KEY)
  return raw && typeof raw === 'object' ? (raw as QimenResult) : null
}

/** 写排盘结果 */
export function writeQimenResult(result: QimenResult): void {
  uni.setStorageSync(QIMEN_RESULT_KEY, result)
}

/** 档案回看暂存键（档案页 / 历史页 → 排盘页回看模式） */
export const QIMEN_REVIEW_KEY = 'qimen-review'

/** 回看快照 */
export interface QimenReview {
  /** 排盘结果（chart 为存档快照，直接展示、不重算） */
  result: QimenResult
  /** 档案 id */
  profileId: string
  /** 是否已保存（output_data.savedAt 有值） */
  saved: boolean
  /** 保存时间（毫秒）；草稿没有 */
  savedAt?: number
  /** AI 断局记录（archive_note 解析而来，最新在前） */
  aiHistory: AiCaseBrief[]
}

/** 写回看快照 */
export function writeQimenReview(review: QimenReview): void {
  uni.setStorageSync(QIMEN_REVIEW_KEY, review)
}

/** 读回看快照 */
export function readQimenReview(): QimenReview | null {
  const raw = uni.getStorageSync(QIMEN_REVIEW_KEY)
  return raw && typeof raw === 'object' ? (raw as QimenReview) : null
}
