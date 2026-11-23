import { ensureApiBase } from '@/config/runtime'
import { buildAuthHeader } from '@/utils/request'

/**
 * 文件上传封装（意见反馈的图片 / 附件）。
 *
 * <p><b>为什么不复用 {@code utils/request.ts}</b>：那里只发 JSON（{@code uni.request}），
 * 而上传必须用 {@code multipart/form-data} —— 普通请求封装既传不了二进制，
 * 也不能手工设置 Content-Type（boundary 由发送方生成）。两者共用的是
 * 「后端地址 + 鉴权头」，这部分已抽成 {@code buildAuthHeader}。</p>
 *
 * <p><b>目标接口</b>：{@code /app-api/infra/file/upload}（infra 模块的存储能力，
 * 网关按 {@code /app-api/infra/**} 路由）。</p>
 *
 * <p><b>关于「谁能上传」的真实情况</b>：实测<b>游客令牌也能上传成功</b> —— 后端只校验
 * 令牌有效，不区分匿名与正式会员。所以「游客不能上传」这件事目前只由前端界面兜着
 * （feedback.vue 用 {@code isMemberLogin()} 拦住游客），后端并没有真正拒绝。
 * 这意味着接口事实上是个匿名可用的图床，有滥用风险；收紧要动后端，
 * 不能靠前端这一层假装挡住了。</p>
 */

/** 上传接口（不含网关前缀 /app-api 之外的任何拼装，见下） */
const UPLOAD_PATH = '/app-api/infra/file/upload'

/** 上传超时（毫秒）：附件可能数 MB，比普通请求的 15s 放宽 */
const UPLOAD_TIMEOUT = 60000

/**
 * 单文件大小上限（10MB）。
 *
 * <p>与后端 {@code spring.servlet.multipart.max-file-size} 的默认值对齐：
 * 前端先拦一次，用户不用等到传完才看到「文件过大」。</p>
 */
export const MAX_FILE_SIZE = 10 * 1024 * 1024

/** 上传失败。{@code code === 401} 表示未登录 / 令牌失效，调用方据此给「去登录」提示 */
export class UploadError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'UploadError'
    this.code = code
  }
}

/** 后端统一返回结构（与 request.ts 的 ApiResult 同形） */
interface UploadResult {
  code: number
  msg: string
  data: string
}

/**
 * 解析响应体。
 *
 * <p>{@code uni.uploadFile} 的 {@code res.data} 在微信端是<b>字符串</b>，
 * 部分端可能已解析成对象，两种情况都要接住；解析失败返回 {@code null}，
 * 由调用方按「HTTP 状态 + 无响应体」处理（网关 502 返回的是 HTML，不是 JSON）。</p>
 */
function parseBody(raw: unknown): UploadResult | null {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as UploadResult
    } catch {
      return null
    }
  }
  if (raw && typeof raw === 'object' && typeof (raw as UploadResult).code === 'number') {
    return raw as UploadResult
  }
  return null
}

/**
 * 后端错误码 → 用户能看懂的话。
 *
 * <p><b>为什么要按 code 分级，而不是把后端 msg 直接透传</b>：后端的全局异常处理
 * 会把任何未预期的异常兜底成 {@code 500 / "系统异常"} —— 那是给开发看的词，
 * 用户看到只会觉得「这软件坏了」，既不知道发生了什么，也不知道该做什么。
 * 而真实原因往往很具体：存储服务挂了、文件太大、没登录。</p>
 *
 * <p>5xx 一律换成「服务暂时不可用，请稍后重试」；4xx 里能明确判断的（未登录 /
 * 无权限 / 文件过大）给对应提示；剩下的业务错误才用后端自己的 msg。</p>
 */
function friendlyMessage(code: number, serverMsg: string): string {
  if (code === 401) {
    return '登录后才能上传图片和附件'
  }
  if (code === 403) {
    return '没有上传权限，请稍后再试或联系客服'
  }
  if (code === 413) {
    return '文件太大，请压缩后再试'
  }
  if (code >= 500) {
    return '服务暂时不可用，请稍后重试'
  }
  return serverMsg || '上传失败'
}

/** 把一次成功响应收敛成 URL，失败统一抛 {@link UploadError} */
function toUrl(status: number, raw: unknown): string {
  const body = parseBody(raw)
  if (status === 401 || body?.code === 401) {
    throw new UploadError(401, '登录后才能上传图片和附件')
  }
  if (status < 200 || status >= 300 || !body) {
    throw new UploadError(status || -1, `上传失败：HTTP ${status || '网络异常'}`)
  }
  if (body.code !== 0) {
    throw new UploadError(body.code, friendlyMessage(body.code, body.msg || ''))
  }
  if (!body.data) {
    throw new UploadError(-1, '上传失败：服务端未返回文件地址')
  }
  return body.data
}

/**
 * 上传本地文件（小程序 / App 端用临时文件路径）。
 *
 * @param filePath  {@code uni.chooseImage} / {@code chooseMessageFile} 返回的临时路径
 * @param directory 存储目录（按业务分目录，便于生命周期清理），默认 feedback
 * @returns 可公网访问的文件地址
 */
export function uploadFile(filePath: string, directory = 'feedback'): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    void (async () => {
      let url: string
      try {
        url = `${await ensureApiBase()}${UPLOAD_PATH}`
      } catch (error) {
        reject(error instanceof Error ? error : new UploadError(-1, '后端地址未就绪'))
        return
      }
      uni.uploadFile({
        url,
        filePath,
        name: 'file',
        formData: { directory },
        header: buildAuthHeader(true),
        timeout: UPLOAD_TIMEOUT,
        success: (res) => {
          try {
            resolve(toUrl(res.statusCode || 0, res.data))
          } catch (error) {
            reject(error)
          }
        },
        fail: (err) => {
          reject(new UploadError(-1, err?.errMsg || '上传失败'))
        }
      })
    })()
  })
}

/**
 * 上传浏览器 File 对象（H5 专用）。
 *
 * <p>H5 端不能用 {@code uni.uploadFile}：它只接受 {@code filePath}，
 * 而浏览器里选出来的是 {@link File}，转 blob URL 再交给 uni 会多一层生命周期管理
 * （忘了 revoke 就是内存泄漏）。直接用 {@code fetch + FormData} 最短。</p>
 *
 * <p><b>这里刻意不用条件编译包裹</b>：调用点（{@code addH5File}）在 H5 才编译，
 * 但导出若也被裁掉，非 H5 端的 {@code import} 会变成「导入不存在的导出」直接构建失败。
 * 留着这段代码在小程序包里只是几百字节的死代码，代价远小于构建报错。</p>
 */
export async function uploadBlob(file: File, directory = 'feedback'): Promise<string> {
  const base = await ensureApiBase()
  const form = new FormData()
  // 第三个参数显式给文件名：否则部分文件名（中文 / 特殊字符）会被浏览器丢掉
  form.append('file', file, file.name)
  form.append('directory', directory)

  let response: Response
  try {
    response = await fetch(`${base}${UPLOAD_PATH}`, {
      method: 'POST',
      // 不能加 Content-Type：浏览器要自己生成 multipart boundary
      headers: buildAuthHeader(true),
      body: form
    })
  } catch {
    throw new UploadError(-1, '网络异常，上传失败')
  }

  const text = await response.text()
  return toUrl(response.status, text)
}
