/**
 * 会员登录态的本地存储与读写。
 *
 * <p><b>为什么不用 Pinia</b>：本项目目前没有引入状态管理（页面少、状态简单），
 * 而登录态天然要跨页面、跨启动存在 —— 所以直接落 {@code uni.setStorageSync}，
 * 由 {@link isMemberLogin} 之类的小函数按需读取。这样 H5 / 小程序 / App 三端行为一致
 * （小程序没有 localStorage，只能用 uni 的存储 API）。</p>
 *
 * <p><b>存的是「原始」令牌，不存带前缀的</b>：{@code Authorization} 头需要 {@code Bearer } 前缀，
 * 而前缀属于「怎么发请求」的知识，放在 {@code utils/request.ts} 里拼更合适 ——
 * 存原始值可以让以后换前缀、换鉴权方式时不必迁移本地数据。</p>
 *
 * <p><b>为什么要单独记身份类型</b>：匿名（游客）与正式会员拿到的 token 长得完全一样，
 * 但 401 时的处理必须不同 —— 匿名是「静默重签」，正式是「提示登录已失效」。
 * 不能靠「有没有手机号」判断：静默微信登录的正式会员也可能没有手机号。</p>
 */

/** 访问令牌 */
const TOKEN_KEY = 'member-access-token'
/** 刷新令牌 */
const REFRESH_KEY = 'member-refresh-token'
/** 会员基本信息（仅用于界面展示，不作为鉴权依据） */
const INFO_KEY = 'member-info'
/** 身份类型（anonymous / registered）—— 决定 401 时是重签还是提示登录 */
const IDENTITY_KEY = 'member-identity-type'

/** 身份类型：匿名设备（游客） / 正式会员 */
export type MemberIdentity = 'anonymous' | 'registered'

/** 登录成功返回的令牌信息（对应后端 AppAuthLoginRespVO） */
export interface MemberAuthLoginResult {
  userId: number
  accessToken: string
  refreshToken: string
  /** 过期时间（毫秒时间戳） */
  expiresTime: number
  /** 微信小程序登录时返回的 openid，其它登录方式为空 */
  openid?: string
  /** 是否匿名身份（仅匿名登录接口会返回 true） */
  anonymous?: boolean
  /** 服务端最终使用的设备标识（匿名登录返回，客户端应覆盖本地值） */
  resolvedDeviceId?: string
}

/** 会员展示信息 */
export interface MemberInfo {
  userId: number
  mobile: string
  /** 登录时刻（毫秒时间戳），便于排查「为什么又要重登」 */
  loginTime: number
}

/** 获得访问令牌（原始值，不含 Bearer 前缀） */
export function getMemberToken(): string {
  return uni.getStorageSync(TOKEN_KEY) || ''
}

/** 获得刷新令牌 */
export function getMemberRefreshToken(): string {
  return uni.getStorageSync(REFRESH_KEY) || ''
}

/** 是否已登录（匿名身份也算已登录：它有 token、能调需要身份的接口） */
export function isMemberLogin(): boolean {
  return !!getMemberToken()
}

/**
 * 当前身份类型。
 *
 * @returns 无 token 时返回 {@code null}；历史数据（有 token 但没有该标记）按
 *          {@code registered} 处理 —— 那时候还没有匿名身份
 */
export function getMemberIdentity(): MemberIdentity | null {
  if (!getMemberToken()) {
    return null
  }
  return uni.getStorageSync(IDENTITY_KEY) === 'anonymous' ? 'anonymous' : 'registered'
}

/** 当前是否为匿名（游客）身份 */
export function isAnonymousSession(): boolean {
  return getMemberIdentity() === 'anonymous'
}

/** 获得会员展示信息 */
export function getMemberInfo(): MemberInfo | null {
  const info = uni.getStorageSync(INFO_KEY)
  return info && typeof info === 'object' ? (info as MemberInfo) : null
}

/**
 * 保存登录结果。
 *
 * <p>登录成功的判定不在这里做 —— 调用方拿到 0 码的结果再调用本函数，
 * 避免「存了半截」（例如只有 token 没有 refreshToken）这种难以排查的状态。</p>
 *
 * <p><b>手机号可以是空的</b>：微信静默登录（只换 openid、不弹授权）拿不到手机号，
 * 匿名登录更是必然没有 —— 此时存空串即可，它是<b>展示用</b>信息，不是鉴权依据。</p>
 *
 * @param identity 身份类型，默认 {@code registered}（现有登录调用方无需改动）
 */
export function setMemberAuth(
  result: MemberAuthLoginResult,
  mobile = '',
  identity: MemberIdentity = 'registered'
): void {
  uni.setStorageSync(TOKEN_KEY, result.accessToken)
  if (result.refreshToken) {
    uni.setStorageSync(REFRESH_KEY, result.refreshToken)
  }
  uni.setStorageSync(IDENTITY_KEY, identity)
  uni.setStorageSync(INFO_KEY, {
    userId: result.userId,
    mobile,
    loginTime: Date.now()
  } satisfies MemberInfo)
}

/** 清空登录态（退出登录、令牌失效时调用） */
export function clearMemberAuth(): void {
  uni.removeStorageSync(TOKEN_KEY)
  uni.removeStorageSync(REFRESH_KEY)
  uni.removeStorageSync(INFO_KEY)
  uni.removeStorageSync(IDENTITY_KEY)
}
