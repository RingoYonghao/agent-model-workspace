import type { MemberUser } from '@hlw/contracts'

import { appHttp } from '@/session'

/** 会员资料（/app-api/member/user/get），账户页展示昵称、手机号、等级与积分 */
export function fetchMemberProfile(): Promise<MemberUser> {
  return appHttp.request<MemberUser>({ url: '/member/user/get' })
}
