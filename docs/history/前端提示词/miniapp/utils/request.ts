import { ensureApiBase, memberTenantId, terminal } from '@/config/runtime'
import { ensureAnonymousToken } from '@/utils/anonymousAuth'
import { goLogin } from '@/utils/authGuard'
import { clearMemberAuth, getMemberToken, isAnonymousSession } from '@/utils/memberAuth'

/**
 * 跨端普通请求封装（对应 {@code api/stream.ts} 的「非流式」版本）。
 *
 * <p><b>为什么与流式请求分开</b>：流式对话要边收边渲染（{@code onChunkReceived}），
 * 而登录这类接口是「一问一答」—— 一次拿完、解包 {@code CommonResult}，
 * 两者除了「都发 HTTP」之外没有共用逻辑，硬凑在一起会让两边都难读。</p>
 *
 * <p><b>必须带 {@code tenant-id}</b>：会员接口走 yudao 网关，网关的租户过滤器要求
 * 每个请求都带租户编号，否则直接返回「请求的租户标识未传递」而到不了业务代码。
 * 租户编号的取值见 {@link memberTenantId}。</p>
 */

/** 后端统一返回结构（对应 CommonResult） */
export interface ApiResult<T = unknown> {
  code: number
  msg: string
  data: T
}

/**
 * 业务异常。
 *
 * <p>把后端 {@code code} 带出来，是为了让调用方能区分「网络不通」与「业务被拒」
 * （例如验证码错误 vs 域名未配置）—— 两者的处理方式完全不同，
 * 统一成一句「请求失败」会让排查失去方向。</p>
 */
export class ApiError extends Error {
  readonly code: number

  constructor(code: number, msg: string) {
    super(msg)
    this.name = 'ApiError'
    this.code = code
  }
}

/**
 * app-api 前缀。
 *
 * <p>与后台的 {@code /admin-api} 对称：网关按前缀路由到不同模块，
 * 会员端接口一律在 {@code /app-api} 下（本项目的会员接口由 member-server 提供）。</p>
 */
const APP_API_PREFIX = '/app-api'

/** 请求超时（毫秒）—— 登录是用户感知很强的操作，不宜等太久 */
const TIMEOUT = 15000

export interface RequestOptions {
  /** 是否携带会员令牌；登录类接口传 false（此时本来也没有令牌） */
  withToken?: boolean
  /** 失败时是否自动 toast；需要自定义提示的调用方传 false */
  showError?: boolean
  /**
   * 内部使用：401 静默重签后的重试标记。
   *
   * <p>业务调用方<b>不要传</b> —— 它的唯一作用是让重试不会无限递归。</p>
   */
  retried?: boolean
}

/*
 * terminal() 已移到 config/runtime.ts：匿名登录（utils/anonymousAuth.ts）要自己发一次
 * 裸请求，两边各写一份的话，将来新增端会漏改其中一处。
 */

/**
 * 组装鉴权相关请求头（不含 Content-Type）。
 *
 * <p><b>为什么单独导出</b>：文件上传走 {@code uni.uploadFile} / {@code fetch}，
 * 不能手工设置 Content-Type（multipart 的 boundary 必须由发送方生成），
 * 但 {@code tenant-id} / {@code terminal} / {@code Authorization} 必须与普通请求完全一致。
 * 三处各写一份的话，漏一个头就是「上传 401 / 租户未传递」这类难查的问题。</p>
 */
export function buildAuthHeader(withToken: boolean): Record<string, string> {
  const header: Record<string, string> = {
    'tenant-id': memberTenantId(),
    terminal: String(terminal())
  }
  const token = getMemberToken()
  if (withToken && token) {
    // 前缀在「发送」这一侧拼：存储里保持原始令牌，见 utils/memberAuth.ts 的说明
    header.Authorization = `Bearer ${token}`
  }
  return header
}

/** 组装 JSON 请求头（普通请求用） */
function buildHeader(withToken: boolean): Record<string, string> {
  return {
    'Content-Type': 'application/json;charset=UTF-8',
    ...buildAuthHeader(withToken)
  }
}

/**
 * 需要身份时确保本地有令牌。
 *
 * <p>已登录（含匿名）时是零开销的同步判断；只有「未登录且令牌为空」才会尝试匿名签发。
 * 而 {@code ensureAnonymousToken} 自带并发去重与失败冷却，不会让每个请求都多一次往返 ——
 * 这是「不在请求里无脑 await 签发」的关键。</p>
 *
 * <p>签发失败<b>不抛错</b>：按未登录继续发请求，真正的引导登录交给 401 分支。否则
 * 「后端关闭游客模式」会让所有只读接口在客户端就失败，用户连内容都看不到。</p>
 */
async function resolveToken(withToken: boolean): Promise<void> {
  if (!withToken || getMemberToken()) {
    return
  }
  try {
    await ensureAnonymousToken()
  } catch {
    // 忽略：匿名不可用时按未登录处理
  }
}

/** 提示（失败时统一入口，避免各调用方写法不一） */
function toast(message: string): void {
  uni.showToast({ title: message, icon: 'none', mask: true })
}

/**
 * 发起一次请求。
 *
 * <p>刻意<b>不做全局 401 自动重登</b>：会员的刷新令牌接口目前没有接入（本项目还没有
 * 「登录态过期后静默续期」的需求），遇到 401 直接清掉本地令牌。</p>
 *
 * <p>但 401 时<b>统一把人送到登录页</b>：此前靠每个页面自己 catch 再跳，漏一处就是
 * 「数据加载失败、界面空白、什么都没发生」，用户只能退出重进。跳转本身由
 * {@code authGuard} 去重（同一页面只自动跳一次），不会因为并发请求弹多层登录页。</p>
 */
export function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  data?: Record<string, unknown>,
  options: RequestOptions = {}
): Promise<T> {
  const { withToken = true, showError = true } = options

  return new Promise<T>((resolve, reject) => {
    /**
     * 401 的统一处理。
     *
     * <p><b>匿名与正式处理不同</b>：匿名令牌过期是「正常现象」（有效期短、设备长期活跃），
     * 静默重签并重试一次，用户无感；正式会员过期才是真的需要重新登录。</p>
     *
     * <p><b>只对幂等方法重试</b>：401 发生在鉴权层、业务方法没执行，理论上都可以重试；
     * 但「理论上」不值得赌 —— 宁可让用户看见一次失败，也不要重复提交一条档案。</p>
     */
    const handleUnauthorized = (err: ApiError): void => {
      const wasAnonymous = isAnonymousSession()
      clearMemberAuth()
      const canRetry = wasAnonymous && !options.retried
        && (method === 'GET' || method === 'DELETE')
      if (canRetry) {
        // 递归重试：这次会走 resolveToken → 重新签发匿名令牌
        request<T>(method, path, data, { ...options, retried: true }).then(resolve).catch(reject)
        return
      }
      if (!wasAnonymous) {
        goLogin({ toast: '登录已失效，请重新登录' })
      }
      reject(err)
    }

    void (async () => {
      let url: string
      try {
        // 后端地址可能来自运行时配置（H5 的 static/config.json、小程序的运行版本映射），
        // 首启时尚未解析完成 —— 所以必须先 await，而不是依赖生命周期时序
        url = `${await ensureApiBase()}${APP_API_PREFIX}${path}`
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error))
        if (showError) toast(err.message)
        reject(err)
        return
      }

      // 未登录时先尝试匿名身份；已登录是零开销判断（见 resolveToken）
      await resolveToken(withToken)

      uni.request({
        url,
        method,
        data,
        header: buildHeader(withToken),
        timeout: TIMEOUT,
        success: (res) => {
          const status = res.statusCode || 0
          const body = res.data as ApiResult<T> | undefined

          // 网关/容器层的错误（401 未登录、404 路径不对、502 后端没起来）
          if (status < 200 || status >= 300 || !body || typeof body.code !== 'number') {
            const err = new ApiError(status, `请求失败：HTTP ${status}`)
            if (status === 401) {
              // 网关直接挡下的 401：与业务码 401 同等处理
              handleUnauthorized(err)
              return
            }
            if (showError) {
              toast(err.message)
            }
            reject(err)
            return
          }

          // 业务错误
          if (body.code !== 0) {
            const err = new ApiError(body.code, body.msg || '请求失败')
            // 401：账号未登录 / 令牌失效 —— 匿名静默重签，正式会员提示重新登录
            if (body.code === 401) {
              handleUnauthorized(err)
              return
            }
            if (showError) {
              toast(err.message)
            }
            reject(err)
            return
          }

          resolve(body.data)
        },
        fail: (err) => {
          // 网络层失败：域名未配置、未联网、被安全策略拦截等
          const error = new ApiError(-1, err?.errMsg || '网络请求失败')
          if (showError) toast(error.message)
          reject(error)
        }
      })
    })()
  })
}

/** POST 快捷方法 */
export function post<T>(
  path: string,
  data?: Record<string, unknown>,
  options?: RequestOptions
): Promise<T> {
  return request<T>('POST', path, data, options)
}

/** GET 快捷方法 */
export function get<T>(
  path: string,
  params?: Record<string, unknown>,
  options?: RequestOptions
): Promise<T> {
  return request<T>('GET', path, params, options)
}

/** PUT 快捷方法（会员资料更新 {@code /member/user/update} 是 PUT，不是 POST） */
export function put<T>(
  path: string,
  data?: Record<string, unknown>,
  options?: RequestOptions
): Promise<T> {
  return request<T>('PUT', path, data, options)
}
