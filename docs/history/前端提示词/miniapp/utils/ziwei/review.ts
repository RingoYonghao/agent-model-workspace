/**
 * 紫微档案 → 回看快照（模块私有）。
 *
 * <p><b>为什么单独一层</b>：档案中心（走 manifest 的 {@code archiveReview} 能力）与
 * 命例库页（history.vue 点条目回看）都要把一条档案还原成 {@link ZiweiReview} ——
 * 两处各写一份「birthInput 还原成 ZiweiForm」会慢慢漂移（漏 longitude / lateZishi /
 * leapMonth 这类字段最难发现，回看时排盘口径会悄悄变成默认值）。</p>
 *
 * <p>快照缺失（老档案没有 output_data.chart）返回 null，由调用方决定提示文案。</p>
 */

import type { ArchiveAiCase, ArchiveNoteItem } from '@/api/archive'
import { listArchiveNotes } from '@/api/archive'
import { parseArchiveNoteCase, toAiCaseBrief } from '@/utils/archiveNote'
import type { ZiweiChart, ZiweiForm, ZiweiReview } from './types'

/** 档案条目里本模块要用到的字段（api/archive 的 ArchiveItem 满足此形状；后端可空字段允许 null） */
export interface ZiweiArchiveSource {
  id: string
  name?: string | null
  gender?: number | null
  matter?: string | null
  eventTime?: number | null
  birthInput?: string | null
  outputData?: string | null
}

/** birthInput（JSON）→ 起盘表单；解析失败回 null（缺字段按默认值兜底） */
function formOf(source: ZiweiArchiveSource): ZiweiForm | null {
  let input: Record<string, unknown> | null = null
  try {
    input = source.birthInput ? (JSON.parse(source.birthInput) as Record<string, unknown>) : null
  } catch {
    input = null
  }
  if (!input) return null
  const lonRaw = input.longitude
  const lon = lonRaw === undefined || lonRaw === null || lonRaw === '' ? NaN : Number(lonRaw)
  return {
    name: source.name || '',
    gender: source.gender === 2 ? '女' : '男',
    calendar: input.calendar === 'lunar' ? 'lunar' : 'solar',
    date: String(input.date ?? ''),
    leapMonth: Boolean(input.leapMonth),
    time: String(input.time ?? ''),
    birthPlace: String(input.birthPlace ?? ''),
    longitude: Number.isFinite(lon) ? lon : undefined,
    useTrueSolarTime: Boolean(input.useTrueSolarTime),
    lateZishi: input.lateZishi === 'current-day' ? 'current-day' : 'next-day',
    matter: source.matter || ''
  }
}

/**
 * 构建回看快照。
 *
 * <p>本命盘直接用存档快照（不重算，算法升级后老档案不变样）；
 * 运限层留给命盘页按目标日期现算（见 horoscope.ts）。</p>
 */
export async function buildZiweiReview(source: ZiweiArchiveSource): Promise<ZiweiReview | null> {
  let output: { chart?: ZiweiChart; savedAt?: number; conversationId?: string } | null = null
  if (source.outputData) {
    try {
      output = JSON.parse(source.outputData)
    } catch {
      output = null
    }
  }
  const form = formOf(source)
  if (!output?.chart || !form) return null

  // archive_note 的 AI 解读（与八字/六爻同构：content 为 JSON，更早数据按纯文本兜底）
  const notes: ArchiveNoteItem[] = await listArchiveNotes(source.id, 3).catch(() => [])
  const aiHistory = notes
    .map((note) => parseArchiveNoteCase(note))
    .filter((c): c is ArchiveAiCase => c !== null)
    .map(toAiCaseBrief)

  return {
    result: {
      chart: output.chart,
      form,
      eventTime: Number(source.eventTime ?? Date.now()),
      profileId: source.id,
      conversationId: output.conversationId
    },
    profileId: source.id,
    saved: output.savedAt != null,
    savedAt: output.savedAt,
    aiHistory
  }
}
