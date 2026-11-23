/**
 * 极简 Markdown → `rich-text` 节点树。
 *
 * <p><b>为什么不用 marked + DOMPurify</b>：那是 {@code agent-web} 的做法，但它依赖
 * 浏览器的 DOM 与解析能力 —— 小程序端<b>没有 DOM</b>，装了也跑不起来。移动端对话里
 * 真正高频的语法只有几项，所以这里零依赖实现，且输出的是 `rich-text` 的
 * <b>节点数组</b>（而不是 HTML 字符串）：免去转义问题，也更可控。</p>
 *
 * <p><b>支持范围</b>：代码块、行内代码、粗体、标题（#~###）、无序/有序列表、段落。</p>
 */

/** `rich-text` 节点 */
export interface RichNode {
  name?: string
  attrs?: Record<string, string>
  children?: RichNode[]
  type?: 'text'
  text?: string
}

const TEXT = (text: string): RichNode => ({ type: 'text', text })

/** 行内样式 */
const CODE_INLINE = 'font-family:Consolas,Menlo,monospace;background:#f2f3f5;padding:0 6rpx;border-radius:6rpx;'
const BOLD = 'font-weight:600;'

/**
 * 行内解析：`code`、**bold**。
 *
 * <p>刻意<b>不</b>做「先转义再替换」那套：输出是节点树，文本天然安全，
 * 不需要担心注入。</p>
 */
function inline(text: string): RichNode[] {
  const nodes: RichNode[] = []
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*/g
  let last = 0
  let match: RegExpExecArray | null = pattern.exec(text)

  while (match) {
    if (match.index > last) {
      nodes.push(TEXT(text.slice(last, match.index)))
    }
    if (match[1] !== undefined) {
      nodes.push({ name: 'span', attrs: { style: CODE_INLINE }, children: [TEXT(match[1])] })
    } else {
      nodes.push({ name: 'span', attrs: { style: BOLD }, children: [TEXT(match[2])] })
    }
    last = match.index + match[0].length
    match = pattern.exec(text)
  }

  if (last < text.length) {
    nodes.push(TEXT(text.slice(last)))
  }
  return nodes.length ? nodes : [TEXT(text)]
}

/** 段落：段内保留换行（`white-space:pre-wrap`），避免长回答塌成一行 */
const PARAGRAPH = 'margin:0 0 16rpx 0;line-height:1.75;white-space:pre-wrap;word-break:break-word;'
const HEADING = 'margin:16rpx 0 12rpx 0;font-weight:600;line-height:1.5;'
const LIST_ITEM = 'margin:0 0 10rpx 0;line-height:1.75;white-space:pre-wrap;word-break:break-word;'
const CODE_BLOCK =
  'background:#f2f3f5;border-radius:10rpx;padding:20rpx 24rpx;margin:0 0 16rpx 0;' +
  'font-family:Consolas,Menlo,monospace;font-size:24rpx;line-height:1.6;white-space:pre-wrap;word-break:break-all;'

/**
 * 把 Markdown 正文转成 `rich-text` 的 nodes。
 *
 * <p>先按 ``` 围栏切分「代码块 / 非代码块」，再逐行处理非代码块部分 ——
 * 这样代码块里的 `#`、`-` 不会被误当成标题和列表。</p>
 */
export function toRichNodes(markdown: string): RichNode[] {
  const nodes: RichNode[] = []
  const parts = String(markdown ?? '').split(/```/)

  parts.forEach((part, partIndex) => {
    // 奇数段是代码块（``` 之间的内容）
    if (partIndex % 2 === 1) {
      // 去掉语言标识那一行
      const body = part.replace(/^[^\n]*\n/, '')
      if (body.trim()) {
        nodes.push({ name: 'div', attrs: { style: CODE_BLOCK }, children: [TEXT(body.replace(/\n+$/, ''))] })
      }
      return
    }

    const lines = part.split('\n')
    let paragraph: string[] = []

    const flushParagraph = (): void => {
      if (!paragraph.length) {
        return
      }
      nodes.push({ name: 'div', attrs: { style: PARAGRAPH }, children: inline(paragraph.join('\n')) })
      paragraph = []
    }

    for (const line of lines) {
      const trimmed = line.trim()

      if (!trimmed) {
        flushParagraph()
        continue
      }

      const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed)
      if (heading) {
        flushParagraph()
        const size = heading[1].length === 1 ? '34rpx' : heading[1].length === 2 ? '31rpx' : '29rpx'
        nodes.push({
          name: 'div',
          attrs: { style: `${HEADING}font-size:${size};` },
          children: inline(heading[2])
        })
        continue
      }

      const bullet = /^[-*]\s+(.*)$/.exec(trimmed)
      if (bullet) {
        flushParagraph()
        nodes.push({ name: 'div', attrs: { style: LIST_ITEM }, children: [TEXT('• '), ...inline(bullet[1])] })
        continue
      }

      const ordered = /^(\d+)[.)]\s+(.*)$/.exec(trimmed)
      if (ordered) {
        flushParagraph()
        nodes.push({
          name: 'div',
          attrs: { style: LIST_ITEM },
          children: [TEXT(`${ordered[1]}. `), ...inline(ordered[2])]
        })
        continue
      }

      paragraph.push(trimmed)
    }

    flushParagraph()
  })

  return nodes
}
