import { SOCIAL_TYPE_WECHAT_MINI_PROGRAM, socialLogin } from '@/api/member/auth'
import { isMemberAutoEnabled } from '@/utils/launchQuery'
import { isMemberLogin, setMemberAuth } from '@/utils/memberAuth'

/**
 * 会员「微信静默登录」。
 *
 * <p><b>它是什么</b>：用 {@code uni.login()} 拿到 code → 后端换 openid → 找到已绑定的会员并签发令牌。
 * 全程<b>不弹授权框</b>，因此拿不到手机号（{@code setMemberAuth} 的手机号留空）。</p>
 *
 * <p><b>为什么不默认执行</b>：后端在这条链路上有隐式副作用 —— openid 未绑定时会
 * <b>自动创建会员并绑定</b>（{@code MemberAuthServiceImpl#socialLogin} 的「情况二」）。
 * 也就是说「打开小程序就静默登录」会悄悄产生用户数据。因此本函数<b>只由显式参数触发</b>，
 * 判定集中在 {@link trySilentMemberLoginByParam}。</p>
 */

/** 是否运行在微信小程序端（其它端没有 {@code uni.login} 的能力） */
function isWeixinMiniProgram(): boolean {
  let result = false
  // #ifdef MP-WEIXIN
  result = true
  // #endif
  return result
}

/**
 * 取微信登录 code。
 *
 * <p><b>为什么用回调形式而不是 {@code await uni.login()}</b>：不同 uni-app 版本的 Promise
 * 返回值形态不一致（有的给 {@code {code}}、有的给 {@code [err, res]}），
 * 回调形式的参数形态是稳定的。</p>
 */
export function getWeixinLoginCode(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    uni.login({
      provider: 'weixin',
      success: (res) => {
        if (res?.code) {
          resolve(res.code)
        } else {
          reject(new Error('微信登录失败：未返回 code'))
        }
      },
      fail: (err) => reject(new Error(err?.errMsg || '微信登录失败'))
    })
  })
}

/**
 * 执行一次静默登录（成功后写入登录态）。
 *
 * @returns 真的完成了登录返回 {@code true}；端不支持 / 无 code 时返回 {@code false}
 * @throws 后端拒绝（如未配置小程序、openid 未绑定且被风控）时抛出，由调用方决定怎么提示
 */
export async function silentMemberLogin(): Promise<boolean> {
  if (!isWeixinMiniProgram()) {
    return false
  }
  const code = await getWeixinLoginCode()
  const result = await socialLogin(SOCIAL_TYPE_WECHAT_MINI_PROGRAM, code)
  // 静默登录拿不到手机号：电话是展示信息，不是鉴权依据，故留空
  setMemberAuth(result)
  return true
}

/**
 * 按 URL 参数决定是否静默登录 —— <b>唯一</b>的触发判据。
 *
 * <p>三个前置条件全满足才会执行，缺一即返回 {@code false}（什么都不做）：</p>
 * <ol>
 *   <li>URL / 启动参数里显式带了 {@code memberAuto}（见 {@code utils/launchQuery.ts}）；</li>
 *   <li>当前<b>还没有</b>登录态 —— 已登录时静默登录会覆盖用户身份，绝不能做；</li>
 *   <li>运行在微信小程序端。</li>
 * </ol>
 *
 * @param options 页面 {@code onLoad(options)} 收到的参数；传了则以它为准
 */
export async function trySilentMemberLoginByParam(
  options?: Record<string, unknown>
): Promise<boolean> {
  if (!isMemberAutoEnabled(options)) {
    return false
  }
  if (isMemberLogin()) {
    return false
  }
  return silentMemberLogin()
}
