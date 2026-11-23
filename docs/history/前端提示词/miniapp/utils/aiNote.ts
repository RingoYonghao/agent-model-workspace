/**
 * AI 解读写入档案：请求体构造 + 完整性事实（纯函数，零依赖）。
 *
 * <p><b>为什么单独抽一层</b>：这段逻辑原先在 7 个调用点各抄了一遍（五个模块对话页 +
 * 八字结果页两处），每份都写死了 {@code type:3 / source:2}、手拼
 * {@code JSON.stringify({text,turns,finishedAt,source})}。抄写的后果已经出现过两次：</p>
 * <ul>
 *   <li>没有一处传 {@code contentFormat} —— 正文其实是 JSON 信封，列里却按 Markdown 记，
 *       于是 PC 档案页把整段 {@code {"text":…}} 原样显示给用户；</li>
 *   <li>截断事实无处落地 —— 会话里能看出「没答完」，存进档案后又是一段「看起来很完整」
 *       的正文，导出 Word/PDF 更是只剩残文。</li>
 * </ul>
 * <p>抽成一处之后，新维度（新的生成侧事实、新的信封字段）只改这里，7 个调用点不用动。</p>
 *
 * <p>本文件<b>不 import 任何东西</b>：请求体构造是纯函数，可以脱离 uni / 网络单测
 * （见 {@code scripts/check-ai-note.mjs}）。真正的 HTTP 调用在
 * {@code api/archive.ts} 的 {@code saveAiNote}。</p>
 */

/** {@code archive_note.type}：1=笔记 2=八字日记 3=AI 解读 4=论盘讨论引用 */
export const NOTE_TYPE_AI = 3

/** {@code archive_note.source}：1=人工 2=AI 生成 3=导入 */
export const NOTE_SOURCE_AI = 2

/**
 * {@code archive_note.content_format}：1=Markdown/纯文本 2=JSON 信封。
 *
 * <p>小程序这里<b>必须显式传 2</b>：正文是 {@code {text,sections,turns}} 信封，
 * 档案回看要靠 sections 分节、靠 turns 复盘追问。不传就走后端默认值 1，
 * 两端都会把它当 Markdown 直出（PC 档案页实测会显示一整段 JSON 源码）。</p>
 */
export const NOTE_FORMAT_JSON = 2

/**
 * 截断成因与预算（与后端 {@code AgentChunk.TruncationInfo}、PC 端 {@code Truncation} 对齐）。
 *
 * <p>{@code code} 决定向用户解释的口径：{@code length}=撞单次输出上限（调大预算可解）、
 * {@code reasoning}=推理把预算吃光、正文一个字都没产出。</p>
 */
export interface NoteTruncation {
  code?: 'length' | 'reasoning'
  /** 该轮允许的最大输出 token */
  maxTokens?: number
  /** 实际用掉的轮次（多轮工具调用时才 > 1） */
  rounds?: number
  /** 实际产出 token */
  completionTokens?: number
}

/**
 * 生成侧事实，原样落进 {@code archive_note.gen_meta}（jsonb）。
 *
 * <p><b>必须用 {@code type} 而不是 {@code interface}</b>：它要能赋给
 * {@code Record<string, unknown>}（请求体字段类型），而 interface 没有隐式索引签名，
 * 会报「缺少索引签名」。交集写法同时满足「是 Record」和「有已知键的类型提示」。</p>
 *
 * <p><b>{@code truncated} 是三态</b>：不传键 = 未知（流没走到 DONE / 老后端 / 人工内容）、
 * {@code false} = 确认答完了、{@code true} = 确认被截断。把「未知」写成 {@code false}
 * 等于替调用方断言完整，那正是历史数据被误解的原因。</p>
 */
export type AiNoteGenMeta = Record<string, unknown> & {
  truncated: boolean
  code?: 'length' | 'reasoning'
  maxTokens?: number
  rounds?: number
  completionTokens?: number
}

/** 生成侧事实里允许出现的标量键（白名单：容器要长大，但不能变成第二个 output_data） */
const TRUNCATION_KEYS = ['code', 'maxTokens', 'rounds', 'completionTokens'] as const

/**
 * 由「是否截断 + 成因」推出 {@link AiNoteGenMeta}。
 *
 * @param truncated {@code undefined} = 未知（例如流被切断、没收到 DONE）
 * @returns 未知时返回 {@code undefined}（调用方据此<b>不传</b> {@code genMeta} 键）
 */
export function genMetaOf(
  truncated: boolean | undefined,
  truncation?: NoteTruncation | null
): AiNoteGenMeta | undefined {
  // 未知 ≠ 完整：没收到 DONE 就别给结论，让库里留 NULL
  if (truncated === undefined) {
    return undefined
  }
  // 确认完整：成因没有意义，一个字都不带（带了反而要解释「没截断为什么有 code」）
  if (!truncated) {
    return { truncated: false }
  }
  /*
   * 先按 Record 攒再断言：AiNoteGenMeta 的已知键各自有具体类型，
   * 直接 meta[key] = value 会被 TS 收窄成交集的 never（键是联合类型）。
   */
  const meta: Record<string, unknown> = { truncated: true }
  if (truncation) {
    for (const key of TRUNCATION_KEYS) {
      const value = truncation[key]
      if (value !== undefined && value !== null) {
        meta[key] = value
      }
    }
  }
  return meta as AiNoteGenMeta
}

/** 一次「把 AI 解读写进档案」所需的输入（对话页与结果页共用） */
export interface AiNoteSource {
  text: string
  /** 问答轮次；老结果页的 aiCase 可能没有（未追问过），缺省落空数组 */
  turns?: Array<{ q: string; a: string }>
  /** 本轮是否被截断；{@code undefined} = 未知（流被切断 / 没收到 DONE） */
  truncated?: boolean
  truncation?: NoteTruncation | null
}

/**
 * 从生成侧事实推出「这条解读完不完整」。
 *
 * <p><b>为什么认 {@code genTruncated}（生成列）而不自己解析 jsonb</b>：那一列由数据库
 * 从 {@code gen_meta->>'truncated'} 派生，是唯一判定口径；应用层再解析一遍 jsonb，
 * 两套规则迟早分叉（后端把脏值退成 NULL 时，前端仍可能从 jsonb 里读出一个 true）。</p>
 *
 * @param genTruncated {@code 1}=截断、{@code 0}=完整、{@code null/undefined}=未知
 *                     （老数据 / 人工笔记 / 还没传 genMeta 的记录）
 * @returns 未知时返回空对象 —— <b>不返回 {@code truncated:false}</b>，否则「不知道」
 *          会在调用方变成「确认完整」，正是历史数据被误解的那条路
 */
export function truncationOf(
  genTruncated: number | null | undefined,
  genMeta?: Record<string, unknown> | null
): { truncated?: boolean; truncationCode?: string } {
  if (genTruncated !== 1) {
    return genTruncated === 0 ? { truncated: false } : {}
  }
  // 成因只采信非空字符串：脏值（数字 / 对象）宁可退通用文案，也不当成因用
  const code = genMeta?.code
  return typeof code === 'string' && code ? { truncated: true, truncationCode: code } : { truncated: true }
}

/**
 * 截断成因 → 文案 key。
 *
 * <p><b>为什么不写「%s」式的通用句子</b>：两种成因对用户意味着完全不同的下一步 ——
 * {@code length} 是「内容太长，可以重试或调大预算」，{@code reasoning} 是「思考就把预算烧完了，
 * 一个字没写，得换个问法」。合成一句笼统的「不完整」，用户只能干看着。</p>
 */
const TRUNCATION_TEXT_KEYS: Record<string, string> = {
  length: 'common.aiTruncatedLength',
  reasoning: 'common.aiTruncatedReasoning'
}

/**
 * 截断提示文案（角标点击 / 结果页错误行共用）。
 *
 * @param t    文案函数（把 i18n 留在页面层，本文件保持零依赖）
 * @param code 成因；未知或不认识的成因一律退通用文案 —— <b>不猜</b>
 *
 * <p>为什么宁可给通用文案也不猜：archive 里的 {@code code} 是历史数据，
 * 将来后端可能加新值；把新值当成 {@code length} 解释会给出错误建议。</p>
 */
export function truncationHintText(t: (key: string) => string, code?: string | null): string {
  const key = code ? TRUNCATION_TEXT_KEYS[code] : undefined
  return t(key ?? 'common.aiTruncatedGeneric')
}

/** {@link buildAiNotePayload} 的入参 */
export interface BuildAiNoteOptions extends AiNoteSource {
  profileId: string
  /**
   * 来源标记（{@code 'bazi-chat'} / {@code 'ziwei-chat'} …），写进信封。
   *
   * <p>只用于排查「这条是哪个入口写的」，不参与展示 —— 所以不做 i18n。</p>
   */
  from: string
  /** 已有分节时不重复切（结果页预先切好；对话页传空由档案端按 text 展示） */
  sections?: { title: string; content: string }[]
  title?: string
  /** 完成时间（毫秒）；与 {@code savedAt} 共用同一个 now，避免同一次保存差几毫秒 */
  finishedAt?: number
  refType?: number
  refKey?: string
}

/** 请求体形态（{@code POST /miniapp/archive/note/create}） */
export interface AiNotePayload {
  profileId: string
  type: number
  title: string
  content: string
  contentFormat: number
  source: number
  refType?: number
  refKey?: string
  genMeta?: AiNoteGenMeta
}

/**
 * 标题兜底：取正文前 24 个字（空白折叠成单个空格）。
 *
 * <p>不用「第一行」：模型常把第一行写成 {@code ## 一、命局概览}，标题里带标记符号很难看。
 * 有语义标题的调用方（八字用 {@code buildCaseTitle}）显式传 {@code title}，走不到这里。</p>
 */
function fallbackTitle(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, 24)
}

/**
 * 构造「新增 AI 解读」请求体。
 *
 * <p>固定项：{@code type=3}（AI 解读）、{@code source=2}（AI 生成）、
 * {@code contentFormat=2}（JSON 信封）。可变项：正文、分节、问答轮次、生成侧事实。</p>
 */
export function buildAiNotePayload(options: BuildAiNoteOptions): AiNotePayload {
  const text = options.text ?? ''
  const title = options.title?.trim() || fallbackTitle(text)
  const finishedAt = options.finishedAt ?? Date.now()
  const payload: AiNotePayload = {
    profileId: options.profileId,
    type: NOTE_TYPE_AI,
    title,
    content: JSON.stringify({
      text,
      // 分节是「可选优化」：没有就整个键不写，档案端据此决定要不要二次切分
      ...(options.sections && options.sections.length ? { sections: options.sections } : {}),
      turns: options.turns ?? [],
      title,
      finishedAt,
      source: options.from
    }),
    contentFormat: NOTE_FORMAT_JSON,
    source: NOTE_SOURCE_AI
  }
  if (options.refType !== undefined && options.refType !== null) {
    payload.refType = options.refType
  }
  if (options.refKey) {
    payload.refKey = options.refKey
  }
  const genMeta = genMetaOf(options.truncated, options.truncation)
  if (genMeta) {
    payload.genMeta = genMeta
  }
  return payload
}
