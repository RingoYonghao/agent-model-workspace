/**
 * 跨端 SSE 文本解析器。
 *
 * <p>后端（Spring WebFlux，`Flux&lt;ServerSentEvent&lt;String&gt;&gt;`）的下发格式是标准 SSE：</p>
 *
 * ```
 * event: TEXT
 * data: {"type":"TEXT","content":"…"}
 *               ← 空行表示本事件结束
 * ```
 *
 * <p><b>为什么单独抽出来</b>：解析只依赖「一段段文本」，与「这些文本从哪来」无关 ——
 * 而三端拿字节的方式并不一样：</p>
 * <ul>
 *   <li>H5 / App：`fetch` + `ReadableStream` 逐块读</li>
 *   <li>微信小程序：`uni.request` 的 `enableChunked` + `onChunkReceived` 逐块回调</li>
 * </ul>
 *
 * <p>把两者的差异留在 `api/stream.ts`，解析逻辑只有这一份，避免两端行为漂移。</p>
 */

/** 事件回调：`event` 为 SSE 的 event 字段（即后端的 AgentChunkType），`chunk` 为解析后的 JSON */
export interface SseParserHandlers {
  onEvent?: (event: string, chunk: Record<string, unknown>) => void
  /** data 不是合法 JSON 时回调（保留原始文本，便于排查） */
  onRaw?: (event: string, raw: string) => void
}

/** SSE 增量解析器 */
export interface SseParser {
  /** 喂入一段新到达的文本（可跨事件边界，内部会自行拼接） */
  feed(text: string): void
  /** 流结束：把仍在缓冲区里的最后一条事件补发出去 */
  end(): void
}

/**
 * 创建增量解析器。
 *
 * <p>刻意做成「喂一段、解析一段」而不是「一次性解析整段」—— 流式场景下
 * 分块边界会随机落在任意位置（可能切在 `data:` 中间），必须靠缓冲区拼接才能正确还原。</p>
 */
export function createSseParser(handlers: SseParserHandlers = {}): SseParser {
  let buffer = ''
  let eventName = 'message'
  let dataLines: string[] = []

  const flush = (): void => {
    if (dataLines.length === 0) {
      eventName = 'message'
      return
    }
    const raw = dataLines.join('\n')
    dataLines = []
    const name = eventName
    eventName = 'message'

    let chunk: Record<string, unknown>
    try {
      chunk = JSON.parse(raw) as Record<string, unknown>
    } catch {
      // 只处理「data 不是合法 JSON」这一种情况
      handlers.onRaw?.(name, raw)
      return
    }

    // ⚠️ onEvent 刻意【不放进 try 里】。
    //    它属于调用方的渲染逻辑；一旦把它的异常也当成「JSON 解析失败」吞掉，
    //    渲染出错就会表现为「流收到了但界面不动」，排查方向被完全带偏
    //    （实测踩过：所有事件被静默丢弃，控制台干干净净）。
    //    让它正常抛出，至少能出现在控制台里。
    // 后端 body 里也带 type，优先用 body 的（与 event 字段一致，但更抗代理改写）
    const type = typeof chunk.type === 'string' && chunk.type ? chunk.type : name
    handlers.onEvent?.(type, chunk)
  }

  return {
    feed(text: string): void {
      buffer += text
      const lines = buffer.split(/\r?\n/)
      // 最后一段可能是被切断的半行，留在缓冲区等下一块
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line === '') {
          flush()
        } else if (line.startsWith(':')) {
          // 注释行（心跳），忽略
        } else if (line.startsWith('event:')) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''))
        }
      }
    },

    end(): void {
      const rest = buffer.trim()
      if (rest.startsWith('data:')) {
        dataLines.push(rest.slice(5).replace(/^ /, ''))
      }
      buffer = ''
      flush()
    }
  }
}
