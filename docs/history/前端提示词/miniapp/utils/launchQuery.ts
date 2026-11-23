/**
 * 读取「启动参数 / URL 参数」（跨端统一）。
 *
 * <p><b>为什么需要它</b>：本项目的会员登录默认<b>不做任何自动动作</b> —— 不自动登录、
 * 不自动绑定 openid。要自动化必须由外部显式指定，而「外部指定」在各端的形态不同：</p>
 * <ul>
 *   <li><b>微信小程序</b>：扫码 / 分享 / 开发者工具的「自定义编译条件」带来的 query，
 *       通过 {@code uni.getLaunchOptionsSync().query} 或页面 {@code onLoad(options)} 拿到；</li>
 *   <li><b>H5</b>：{@code location.search}，而本项目用 hash 路由，参数常跟在 {@code #} 之后
 *       （形如 {@code /h5/#/pages/login/login?memberAuto=1}），所以两处都要解析；</li>
 *   <li><b>App</b>：同小程序（uni 提供同一套 API）。</li>
 * </ul>
 *
 * <p><b>约定（当前唯一使用的参数）</b>：{@code memberAuto}</p>
 * <ul>
 *   <li>缺省 / 为空 / 其它值 → <b>不自动登录</b>（默认行为，绝不隐式绑定）；</li>
 *   <li>{@code 1} / {@code true} / {@code silent} / {@code wechat} → 允许走一次
 *       「微信静默登录」（只用 openid 换登录态，不弹授权框）。</li>
 * </ul>
 */

/** 是否显式要求「会员静默登录」的参数名 */
export const MEMBER_AUTO_PARAM = 'memberAuto'

/** 视为「开启」的取值（兼容多种写法，避免调用方记不住） */
const TRUTHY_VALUES = ['1', 'true', 'silent', 'wechat']

/** 手写解析 query 字符串：小程序端不保证有 URLSearchParams，故不依赖它 */
function parseQueryString(raw: string): Record<string, string> {
  const result: Record<string, string> = {}
  const text = raw.startsWith('?') ? raw.slice(1) : raw
  if (!text) {
    return result
  }
  for (const pair of text.split('&')) {
    if (!pair) {
      continue
    }
    const index = pair.indexOf('=')
    const key = index >= 0 ? pair.slice(0, index) : pair
    const value = index >= 0 ? pair.slice(index + 1) : ''
    if (!key) {
      continue
    }
    try {
      result[decodeURIComponent(key)] = decodeURIComponent(value)
    } catch {
      // 非法百分号编码：保留原始文本，别因为一个参数让整个页面挂掉
      result[key] = value
    }
  }
  return result
}

/** 统一成 string 值（页面 options 里可能出现 number） */
function normalize(options: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const key of Object.keys(options)) {
    const value = options[key]
    if (value !== undefined && value !== null) {
      result[key] = String(value)
    }
  }
  return result
}

/**
 * 读取参数。
 *
 * @param options 页面 {@code onLoad(options)} 收到的参数；传了就优先用它
 *                （它比启动参数更精确，代表「本次进入本页」的意图）
 */
export function launchQuery(options?: Record<string, unknown>): Record<string, string> {
  if (options && Object.keys(options).length > 0) {
    return normalize(options)
  }

  // #ifndef H5
  try {
    const launch = uni.getLaunchOptionsSync()
    if (launch?.query && Object.keys(launch.query).length > 0) {
      return normalize(launch.query as Record<string, unknown>)
    }
  } catch {
    // 取不到就继续往下，不影响任何既有功能
  }
  // #endif

  // #ifdef H5
  try {
    const fromSearch = parseQueryString(window.location.search)
    if (Object.keys(fromSearch).length > 0) {
      return fromSearch
    }
    const hash = window.location.hash || ''
    const hashQueryIndex = hash.indexOf('?')
    if (hashQueryIndex >= 0) {
      return parseQueryString(hash.slice(hashQueryIndex))
    }
  } catch {
    // 同上
  }
  // #endif

  return {}
}

/** 读取单个参数（不存在时返回空串） */
export function launchQueryValue(key: string, options?: Record<string, unknown>): string {
  return launchQuery(options)[key] ?? ''
}

/**
 * 是否显式开启了「会员静默登录」。
 *
 * <p>默认返回 {@code false} —— 调用方必须按此短路，保证「不带参数时一切照旧」。</p>
 */
export function isMemberAutoEnabled(options?: Record<string, unknown>): boolean {
  const value = launchQueryValue(MEMBER_AUTO_PARAM, options).trim().toLowerCase()
  return TRUTHY_VALUES.includes(value)
}
