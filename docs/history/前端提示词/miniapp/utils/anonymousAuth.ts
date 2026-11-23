import { ensureApiBase, memberTenantId, terminal } from '@/config/runtime'
import { applyResolvedDeviceId, collectFingerprint, getOrCreateDeviceId } from '@/utils/deviceId'
import {
  clearMemberAuth,
  getMemberToken,
  setMemberAuth,
  type MemberAuthLoginResult
} from '@/utils/memberAuth'

/**
 * 匿名（游客）身份。
 *
 * <p><b>核心思路</b>：匿名身份拿到的 token 与正式登录<b>完全一样</b>（同一条 OAuth2 链路），
 * 所以档案、埋点、偏好这些业务代码一行都不用改 —— 它们只认 {@code getLoginUserId()}。</p>
 *
 * <p><b>为什么不复用 utils/request.ts</b>：那边在 401 时会调 {@code goLogin}，
 * 而匿名登录本身就是在「没有 token」的前提下发出的；复用会形成
 * {@code request → anonymousAuth → request} 的循环依赖，且语义上也不是一回事
 * （这是签发身份，不是调用业务接口）。这里直接用 {@code uni.request}，与
 * {@code config/runtime.ts} 里加载 config.json 的做法一致。</p>
 *
 * <p>设计细节见 {@code docs/匿名设备身份与AI配额设计.md} §3.1.3。</p>
 */

/** app-api 前缀（与 utils/request.ts 保持一致；网关按前缀路由） */
const APP_API_PREFIX = '/app-api'

/** 业务码：游客模式未开启（后端 ErrorCodeConstants.AUTH_ANONYMOUS_DISABLED） */
export const CODE_ANONYMOUS_DISABLED = 1_004_003_010

/** 业务码：该设备的游客身份已升级为正式账号 */
export const CODE_ANONYMOUS_MERGED = 1_004_003_011

/** 匿名登录返回（在标准登录结果上多了两个字段） */
interface AnonymousLoginData extends MemberAuthLoginResult {
  anonymous?: boolean
  resolvedDeviceId?: string
}

interface ApiEnvelope<T> {
  code: number
  msg?: string
  data?: T
}

/** 匿名登录错误：带业务码，调用方据此区分「未开启」与「网络问题」 */
export class AnonymousLoginError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'AnonymousLoginError'
    this.code = code
  }
}

/** 解析中的 Promise：并发调用共享，保证只签发一次 */
let pending: Promise<string> | null = null

/**
 * 后端明确关闭游客模式 —— 本次会话不再尝试。
 *
 * <p><b>必须缓存</b>：否则关掉开关后，每个「未登录请求」都会先打一次匿名登录、
 * 拿到「未启用」再发业务请求，首屏多出两倍往返。配置不会在会话中途变，缓存安全。</p>
 */
let disabledByServer = false

/**
 * 网络类失败的冷却截止时间。
 *
 * <p>断网 / 后端未起时，不能让每个请求都重试一次签发 —— 那会把「网络慢」放大成
 * 「每个请求都慢」。冷却 60 秒，期间直接按未登录处理。</p>
 */
let cooldownUntil = 0
const COOLDOWN_MS = 60_000

/** 游客模式是否已被后端关闭（供 UI 决定是否显示「登录后可用」） */
export function isAnonymousDisabled(): boolean {
  return disabledByServer
}

/** 标记游客模式不可用（例如配置接口已明确返回关闭） */
export function markAnonymousDisabled(): void {
  disabledByServer = true
}

/**
 * 确保拿到可用的匿名令牌。
 *
 * <p>已有 token（可能是正式登录的）直接返回，不覆盖 —— 是否要匿名由调用方决定，
 * 这里只负责「没有身份时补一个」。</p>
 *
 * @throws AnonymousLoginError 游客模式未启用 / 设备已被合并 / 网络失败
 */
export function ensureAnonymousToken(): Promise<string> {
  const existed = getMemberToken()
  if (existed) {
    return Promise.resolve(existed)
  }
  if (disabledByServer) {
    return Promise.reject(new AnonymousLoginError(CODE_ANONYMOUS_DISABLED, '游客模式未启用，请先登录'))
  }
  if (Date.now() < cooldownUntil) {
    return Promise.reject(new AnonymousLoginError(-1, '游客登录暂不可用，请稍后重试'))
  }
  if (pending) {
    return pending
  }
  pending = login()
    .catch((error: unknown) => {
      applyFailurePolicy(error)
      throw error
    })
    .finally(() => {
      // 无论成败都清掉：冷却结束后仍允许重试
      pending = null
    })
  return pending
}

/**
 * 失败策略。
 *
 * <p>三类错误处理完全不同，混在一起会导致「关了开关还在重试」或「设备已转正还在重签」：</p>
 * <ul>
 *   <li>未启用 —— 本次会话彻底放弃；</li>
 *   <li>设备已被认领（MERGED）—— 清掉本地残留，让调用方走登录；</li>
 *   <li>其它（网络 / 5xx）—— 冷却 60 秒。</li>
 * </ul>
 */
function applyFailurePolicy(error: unknown): void {
  if (!(error instanceof AnonymousLoginError)) {
    cooldownUntil = Date.now() + COOLDOWN_MS
    return
  }
  if (error.code === CODE_ANONYMOUS_DISABLED) {
    disabledByServer = true
    return
  }
  if (error.code === CODE_ANONYMOUS_MERGED) {
    // 该设备已被正式账号认领：本地 token 已失效，清干净避免后续请求反复 401
    clearMemberAuth()
    return
  }
  cooldownUntil = Date.now() + COOLDOWN_MS
}

/** 远端配置：游客模式是否开启（失败按 false，避免无谓请求） */
export async function fetchAnonymousEnabled(): Promise<boolean> {
  try {
    const base = await ensureApiBase()
    const data = await requestConfig(`${base}${APP_API_PREFIX}/member/auth/config`)
    return data?.anonymousEnabled === true
  } catch {
    return false
  }
}

async function login(): Promise<string> {
  const base = await ensureApiBase()
  const fingerprint = collectFingerprint()
  const data: Record<string, unknown> = {
    deviceId: getOrCreateDeviceId()
  }
  if (fingerprint) {
    data.fpStable = fingerprint.fpStable
    data.fpFull = fingerprint.fpFull
    data.fingerprintVersion = fingerprint.fingerprintVersion
    data.platform = fingerprint.platform
    data.brand = fingerprint.brand
    data.model = fingerprint.model
  }
  const result = await postLogin(`${base}${APP_API_PREFIX}/member/auth/anonymous-login`, data)
  // 必须在存 token 时一并记下「匿名」身份：401 时靠它区分「静默重签」还是「提示登录」
  setMemberAuth(result, '', 'anonymous')
  // 服务端可能返回「原 deviceId」（指纹找回命中），覆盖本地值后下次不再依赖猜测
  applyResolvedDeviceId(result.resolvedDeviceId)
  return result.accessToken
}

function authHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    // 网关的租户过滤器要求每个请求都带；匿名身份也不例外
    'tenant-id': memberTenantId(),
    terminal: String(terminal())
  }
}

function postLogin(url: string, data: Record<string, unknown>): Promise<AnonymousLoginData> {
  return new Promise<AnonymousLoginData>((resolve, reject) => {
    uni.request({
      url,
      method: 'POST',
      header: authHeaders(),
      data,
      timeout: 15000,
      success: (res) => {
        const body = res.data as ApiEnvelope<AnonymousLoginData> | undefined
        if (!body || typeof body.code !== 'number') {
          reject(new AnonymousLoginError(-1, `匿名登录失败：HTTP ${res.statusCode || 0}`))
          return
        }
        if (body.code !== 0 || !body.data?.accessToken) {
          reject(new AnonymousLoginError(body.code, body.msg || '匿名登录失败'))
          return
        }
        resolve(body.data)
      },
      fail: (error) => {
        reject(new AnonymousLoginError(-1, error?.errMsg || '匿名登录失败，请检查网络'))
      }
    })
  })
}

interface AuthConfigData {
  anonymousEnabled?: boolean
  fingerprintEnabled?: boolean
  anonymousTokenTtlDays?: number
  fingerprintVersion?: number
}

function requestConfig(url: string): Promise<AuthConfigData | null> {
  return new Promise<AuthConfigData | null>((resolve) => {
    uni.request({
      url,
      method: 'GET',
      header: authHeaders(),
      timeout: 8000,
      success: (res) => {
        const body = res.data as ApiEnvelope<AuthConfigData> | undefined
        resolve(body?.code === 0 ? body.data ?? null : null)
      },
      // 配置拉不到是小事：回退到「不尝试匿名」，不影响任何主流程
      fail: () => resolve(null)
    })
  })
}
