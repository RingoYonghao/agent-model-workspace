/**
 * 增量 UTF-8 解码器。
 *
 * <p><b>为什么不用 TextDecoder</b>：小程序端的分块回调给到的是 ArrayBuffer，
 * 而 `TextDecoder` 在各端基础库上的可用性并不一致；更要紧的是<b>分块边界</b> ——
 * 一个汉字占 3 字节，服务端下发的块很可能正好切在汉字中间。
 * 若每块独立解码，边界处的字符必然乱码。</p>
 *
 * <p>所以这里自己实现，并把「不足一个完整字符的尾部字节」缓存下来，
 * 与下一块拼接后再解码 —— 这是流式中文场景必须处理的细节。</p>
 */
export interface Utf8Decoder {
  /** 解码一段字节，返回尽可能多的文本（尾部不完整字节会被留存） */
  decode(bytes: Uint8Array): string
}

export function createUtf8Decoder(): Utf8Decoder {
  let pending: number[] = []

  return {
    decode(bytes: Uint8Array): string {
      const data = pending.length ? new Uint8Array([...pending, ...bytes]) : bytes
      pending = []

      let out = ''
      let i = 0
      while (i < data.length) {
        const b0 = data[i]

        if (b0 < 0x80) {
          out += String.fromCharCode(b0)
          i += 1
          continue
        }

        let extra = 0 // 后续字节数
        let code = 0
        if ((b0 & 0xe0) === 0xc0) {
          extra = 1
          code = b0 & 0x1f
        } else if ((b0 & 0xf0) === 0xe0) {
          extra = 2
          code = b0 & 0x0f
        } else if ((b0 & 0xf8) === 0xf0) {
          extra = 3
          code = b0 & 0x07
        } else {
          // 非法起始字节：跳过，避免整条流被一个坏字节带偏
          i += 1
          continue
        }

        // 尾部字节不完整 —— 留到下一块，与后续字节拼接后再解
        if (i + extra >= data.length) {
          pending = Array.from(data.slice(i))
          break
        }

        let valid = true
        for (let k = 1; k <= extra; k += 1) {
          const bk = data[i + k]
          if ((bk & 0xc0) !== 0x80) {
            valid = false
            break
          }
          code = (code << 6) | (bk & 0x3f)
        }

        if (!valid) {
          i += 1
          continue
        }

        if (code > 0xffff) {
          // 需要用代理对表示（emoji 等）
          const offset = code - 0x10000
          out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff))
        } else {
          out += String.fromCharCode(code)
        }
        i += extra + 1
      }

      return out
    }
  }
}
