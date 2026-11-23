import type { AiCaseBrief, ArchiveAiCase, ArchiveNoteItem } from '@/api/archive'
import { truncationOf } from '@/utils/aiNote'

/**
 * 解析 archive_note 的一条 AI 案例。
 *
 * <p><b>为什么单独抽出来</b>：档案中心（基础设施）与各模块的「档案回看」能力
 * （manifest 上的 {@code archiveReview}）都要把 note 还原成结果页能读的案例 ——
 * 解析规则必须只有一份，否则各模块的回看与档案页的解析口径会慢慢漂移。</p>
 *
 * <p>content 由「保存案例」写成 JSON（text/sections/turns）；更早的数据可能是纯文本，
 * 解析失败时按纯文本兜底，不丢内容。</p>
 *
 * <p>完整性事实（{@code truncated/truncationCode}）走 {@link truncationOf}：
 * 判定口径只有一份，且与「写档案」共用同一个三态约定（{@code null} = 未知）。</p>
 */
export function parseArchiveNoteCase(note: ArchiveNoteItem): ArchiveAiCase | null {
  const millis = ((): number | undefined => {
    const n = Number(note.createTime)
    return note.createTime != null && Number.isFinite(n) ? n : undefined
  })()
  const truncation = truncationOf(note.genTruncated, note.genMeta)
  try {
    const parsed = JSON.parse(note.content) as Partial<ArchiveAiCase>
    if (!parsed?.text) {
      return null
    }
    return {
      text: parsed.text,
      sections: parsed.sections ?? [],
      turns: parsed.turns ?? [],
      title: note.title ?? '',
      finishedAt: parsed.finishedAt ?? millis,
      ...truncation
    }
  } catch {
    return note.content
      ? { text: note.content, title: note.title ?? '', finishedAt: millis, ...truncation }
      : null
  }
}

/**
 * 把完整案例压成回看摘要。
 *
 * <p>装配处一律走它，不要手写 {@code { text, finishedAt }}：那样每漏一处就丢一次
 * 完整性事实，且编译期毫无提示（多出来的字段只是没被选中，不是类型错误）。</p>
 */
export function toAiCaseBrief(c: ArchiveAiCase): AiCaseBrief {
  return {
    text: c.text,
    finishedAt: c.finishedAt,
    truncated: c.truncated,
    truncationCode: c.truncationCode
  }
}
