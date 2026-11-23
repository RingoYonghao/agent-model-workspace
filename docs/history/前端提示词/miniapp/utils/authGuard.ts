import { isMemberLogin } from './memberAuth'

/**
 * 登录守卫（全局唯一入口）。
 *
 * <p><b>解决什么问题</b>：此前每个页面自己写一份 {@code gotoLogin}，行为各不相同 ——
 * 有的 {@code navigateTo}、有的 {@code navigateBack}、有的只 toast 不跳。结果是同一个场景
 * （未登录进入需要身份的页面）在不同页面表现不一致，最糟的是「toast 一下就退回去」：
 * 用户被弹回上一页，看起来像点了没反应，也回不到想去的页面。</p>
 *
 * <p><b>统一后的规则</b>：</p>
 * <ol>
 *   <li>检测到未登录 → 一律 {@code navigateTo} 登录页，并用 {@code redirect} 带上当前页面，
 *       登录成功后由登录页 {@code navigateBack}（页面栈够深时）或按 redirect 直达；</li>
 *   <li>登录页已在栈顶时不再跳，避免叠加多层登录页；</li>
 *   <li>页面栈满（10 层）导致 {@code navigateTo} 失败时退回 {@code redirectTo}，
 *       保证「一定能离开当前页」，不会停在原地。</li>
 * </ol>
 */

const LOGIN_PAGE = '/pages/login/login'

/** 同一轮跳转只允许一次：onLoad 的检查与并发请求的 401 可能同时触发 */
let redirecting = false

/**
 * 已经为哪些页面自动跳过登录页。
 *
 * <p>为什么需要：{@code onShow} 型检查在用户「从登录页返回但没登录」时会再次触发，
 * 若每次都跳，用户就会陷入「返回 → 被弹回登录页 → 再返回 → 又被弹回」的死循环，
 * 反而比卡住更难受。规则改成：<b>同一页面自动跳一次就够了</b>，之后由页面显示
 * 「请先登录」的兜底文案，用户仍可继续返回上一页。</p>
 *
 * <p>登录成功后会清空（见 {@link resetLoginPrompt}），下次退出登录再进来仍会正常跳转。</p>
 */
const promptedPages = new Set<string>()

/** 登录成功后调用：清空「已提示」记录，让后续再次失效时能正常跳转 */
export function resetLoginPrompt(): void {
  promptedPages.clear()
}

/** 当前页面路径（含 query），用于登录后回跳 */
function currentPath(): string {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1] as unknown as
    | { route?: string; options?: Record<string, string> }
    | undefined
  if (!page?.route) return ''
  const query = Object.entries(page.options ?? {})
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')
  return `/${page.route}${query ? `?${query}` : ''}`
}

/** 当前是否就在登录页 —— 登录页自身不要再跳自己（否则会无限入栈） */
export function onLoginPage(): boolean {
  return currentPath().startsWith(LOGIN_PAGE)
}

/**
 * 跳转登录页。
 *
 * @param options.redirect 登录成功后回到的页面；默认当前页（含参数）
 * @param options.toast    提示文案；传空串表示静默跳转（如 401 已有自己的提示）
 */
export function goLogin(options: { redirect?: string; toast?: string; force?: boolean } = {}): void {
  const path = currentPath()
  if (redirecting || onLoginPage()) return
  // 同一页面已自动跳过就不再跳（force 用于用户主动点击登录入口的场景）
  if (!options.force && path && promptedPages.has(path)) return
  redirecting = true
  if (path) {
    promptedPages.add(path)
  }

  const target = options.redirect ?? path
  const query = target && !target.startsWith(LOGIN_PAGE) ? `?redirect=${encodeURIComponent(target)}` : ''
  const url = `${LOGIN_PAGE}${query}`
  const message = options.toast === undefined ? '请先登录' : options.toast

  if (message) {
    uni.showToast({ title: message, icon: 'none' })
  }

  const enter = (): void => {
    uni.navigateTo({
      url,
      // 栈满时 navigateTo 会失败：退回 replace，宁可丢掉当前页也不能让用户卡住
      fail: () => {
        uni.redirectTo({
          url,
          fail: () => uni.reLaunch({ url })
        })
      },
      complete: () => {
        // 留一个窗口期：登录页刚入栈时，原页的 onShow / 轮询请求可能再次触发跳转
        setTimeout(() => {
          redirecting = false
        }, 1000)
      }
    })
  }

  // 有提示时稍等一拍，让 toast 先被看到；静默跳转立即执行
  if (message) {
    setTimeout(enter, 200)
  } else {
    enter()
  }
}

/**
 * 需要登录的页面 / 操作入口。
 *
 * @returns 已登录返回 {@code true}（调用方继续）；未登录则跳登录页并返回 {@code false}
 */
export function requireLogin(): boolean {
  if (isMemberLogin()) return true
  goLogin()
  return false
}
