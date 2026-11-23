/**
 * 奇门档案 → 回看快照（模块私有）。
 *
 * <p><b>为什么单独一层</b>（与 {@code utils/ziwei/review.ts} 同构）：档案中心通过 manifest 的
 * {@code archiveReview} 能力回看，模块自己的 history 页将来若也要点开条目，两处各写一份
 * 「birthInput 还原成 QimenForm」必然漂移 —— 漏一个 juManual / pan / jia 最难发现，
 * 回看时盘面口径会悄悄退回默认值。所以还原逻辑只此一份。</p>
 *
 * <p><b>口径</b>：盘面一律用存档快照（output_data.chart），<b>不重算</b> ——
 * 引擎定局法/节气口径升级后，老档案的数字必须保持不变（`存档即所见`）。</p>
 *
 * <p>快照缺失（老档案没有 output_data.chart 或 birth_input 解析失败）返回 null，
 * 由调用方（档案中心）决定提示文案。</p>
 */

import type { ArchiveAiCase, ArchiveNoteItem } from '@/api/archive'
import { listArchiveNotes } from '@/api/archive'
import { parseArchiveNoteCase, toAiCaseBrief } from '@/utils/archiveNote'
import type { QimenChart } from './types'
import type { QimenForm, QimenResult, QimenReview } from './context'

/** 档案条目里本模块要用到的字段（api/archive 的 ArchiveItem 满足此形状；后端可空字段允许 null） */
export interface QimenArchiveSource {
  id: string
  name?: string | null
  gender?: number | null
  matter?: string | null
  eventTime?: number | null
  birthInput?: string | null
  outputData?: string | null
  /** 起局地点（建档时落在 archive_profile.birth_place） */
  birthPlace?: string | null
}

/**
 * birthInput（JSON）→ 起局表单。
 *
 * <p>建档时只落了 `date / juManual / category / subType` 四个键（见 qimen/result.vue 的
 * createDraft）。盘式（pan）、起局类型（jia）、阴阳遁（dunMode）不从表单还原，而是
 * <b>以盘面快照为准</b> —— chart 自带 panType / jia / dun，比表单更权威（表单只是入参，
 * 实际落到哪一局由定局法决定）。</p>
 */
function formOf(source: QimenArchiveSource, chart: QimenChart): QimenForm | null {
  let input: Record<string, unknown> | null = null
  try {
    input = source.birthInput ? (JSON.parse(source.birthInput) as Record<string, unknown>) : null
  } catch {
    input = null
  }
  if (!input) {
    return null
  }
  const ju = Number(input.juManual)
  return {
    name: source.name || '',
    gender: source.gender === 2 ? 'female' : 'male',
    category: String(input.category ?? ''),
    subType: String(input.subType ?? ''),
    matter: source.matter || '',
    date: String(input.date ?? ''),
    // juManual=0 表示「自动定局」，与建档时一致
    juManual: Number.isFinite(ju) ? ju : 0,
    // 以下三项以快照为准，避免老档案缺键时回落到错误默认值
    jia: chart.jia,
    pan: chart.panType,
    dunMode: 'auto',
    place: source.birthPlace || ''
  }
}

/**
 * 构建回看快照。
 *
 * @returns 成功返回 {@link QimenReview}；盘面快照或表单缺失时返回 null
 */
export async function buildQimenReview(source: QimenArchiveSource): Promise<QimenReview | null> {
  let output: { chart?: QimenChart; savedAt?: number; conversationId?: string } | null = null
  if (source.outputData) {
    try {
      output = JSON.parse(source.outputData)
    } catch {
      output = null
    }
  }
  if (!output?.chart) {
    return null
  }
  // 上面守卫已排除 null，这里可安全取用（TS 需要先守卫再取字段才能收窄）
  const chart = output.chart
  const form = formOf(source, chart)
  if (!form) {
    return null
  }

  // archive_note 的 AI 断局（与八字/六爻/大六壬同构：content 为 JSON，更早数据按纯文本兜底）
  const notes: ArchiveNoteItem[] = await listArchiveNotes(source.id, 3).catch(() => [])
  const aiHistory = notes
    .map((note) => parseArchiveNoteCase(note))
    .filter((c): c is ArchiveAiCase => c !== null)
    .map(toAiCaseBrief)

  const result: QimenResult = {
    chart,
    form,
    profileId: source.id,
    // AI 断局会话 id（保存案例时随 output_data 落库）：带回后可续接当时的多轮对话
    conversationId: output.conversationId
  }

  return {
    result,
    profileId: source.id,
    saved: output.savedAt != null,
    savedAt: output.savedAt,
    aiHistory
  }
}
