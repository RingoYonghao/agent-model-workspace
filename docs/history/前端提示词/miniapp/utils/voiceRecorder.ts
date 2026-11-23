/**
 * 跨端录音工具：H5 用 MediaRecorder，小程序用 {@code uni.getRecorderManager}。
 *
 * <p><b>为什么不用同一套实现</b>：小程序的录音管理器与浏览器的 MediaRecorder
 * 是两套完全不同的 API（事件模型、产物形态、取消语义都不同），
 * 硬凑成一套抽象只会得到一个处处妥协的接口。这里按端各写一份，
 * 对外只暴露"开始 / 停止 -> 得到可上传的文件"这一层。</p>
 *
 * <p><b>H5 端的硬限制</b>：浏览器只在<b>安全上下文</b>（https 或 localhost）下开放
 * {@code getUserMedia}。通过 http 隧道访问的 H5 页面拿不到麦克风，
 * 必须用小程序端或把 H5 部署到 https —— 这不是代码能绕开的。</p>
 */

/** 一次录音的产物 */
export interface VoiceRecording {
  /** 可直接交给 uni.uploadFile 的文件：小程序是临时路径，H5 是 File 对象 */
  filePath: string | File
  /** 时长（毫秒） */
  durationMs: number
  /** 文件名（后端按扩展名识别媒体类型） */
  fileName: string
}

/** 录音参数 */
export interface RecorderOptions {
  /** 最长录音时长（秒），到期自动停止 */
  maxSeconds: number
}

/** 录音句柄 */
export interface RecorderHandle {
  /** 停止并返回录音产物 */
  stop: () => Promise<VoiceRecording>
  /** 放弃本次录音（不产生产物） */
  cancel: () => void
}

/** 当前环境是否支持录音（H5 需安全上下文） */
export function recorderAvailable(): boolean {
  // #ifdef H5
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return false
  }
  // 非安全上下文下 getUserMedia 不可用，提前判定以免点了没反应
  return window.isSecureContext !== false
  // #endif
  // #ifndef H5
  return typeof uni.getRecorderManager === 'function'
  // #endif
}

/**
 * 开始录音。
 *
 * @throws 权限被拒或环境不支持时抛错（调用方需给出可见提示）
 */
export async function startRecording(opts: RecorderOptions): Promise<RecorderHandle> {
  // #ifdef H5
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    throw new Error('无法使用麦克风：' + ((error as Error)?.message || '请检查浏览器权限'))
  }
  /*
   * 录音格式的挑选顺序：mp3 → m4a → webm。
   *
   * <p><b>为什么优先 mp3</b>：千问 ASR（qwen-audio 系列）只收 wav / mp3，
   * 收不了 webm —— 而 Chrome / Edge 的 MediaRecorder 默认只能录 webm。
   * Safari 可以直接录 mp3，于是同一套代码在 Safari 上多一种 ASR 可用。</p>
   *
   * <p>webm 放在最后兜底：Chrome/Edge 只能录它，whisper / SenseVoice / Qwen3-ASR
   * 都收 webm，所以照样能识别（只是用不上千问那套）。</p>
   */
  const mimeType = ['audio/mp3', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || ''
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks: BlobPart[] = []
  const startedAt = Date.now()
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data)
    }
  }
  recorder.start()
  let cancelled = false
  return {
    stop: () =>
      new Promise<VoiceRecording>((resolve, reject) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop())
          if (cancelled) {
            reject(new Error('已取消录音'))
            return
          }
          const type = recorder.mimeType || 'audio/webm'
          const ext = type.includes('mp3') ? 'mp3' : type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
          const blob = new Blob(chunks, { type })
          const file = new File([blob], `voice.${ext}`, { type })
          resolve({ filePath: file, durationMs: Date.now() - startedAt, fileName: file.name })
        }
        try {
          recorder.stop()
        } catch (error) {
          reject(error instanceof Error ? error : new Error('录音停止失败'))
        }
      }),
    cancel: () => {
      cancelled = true
      try {
        recorder.stop()
      } catch {
        // 已经停了
      }
      stream.getTracks().forEach((track) => track.stop())
    }
  }
  // #endif

  // #ifndef H5
  const manager = uni.getRecorderManager()
  const maxDuration = Math.max(1, Math.min(opts.maxSeconds, 60)) * 1000
  manager.start({
    duration: maxDuration,
    // 16k 单声道足够语音识别，体积约为原始录音的 1/5
    sampleRate: 16000,
    numberOfChannels: 1,
    format: 'mp3',
    encodeBitRate: 48000
  })
  let settled = false
  return {
    stop: () =>
      new Promise<VoiceRecording>((resolve, reject) => {
        manager.onStop((res) => {
          if (settled) return
          settled = true
          resolve({
            filePath: res.tempFilePath,
            durationMs: res.duration || 0,
            fileName: `voice.${(res as { fileType?: string }).fileType || 'mp3'}`
          })
        })
        manager.onError((err) => {
          if (settled) return
          settled = true
          reject(new Error('录音失败：' + (err?.errMsg || '未知错误')))
        })
        manager.stop()
      }),
    cancel: () => {
      settled = true
      manager.stop()
    }
  }
  // #endif
}