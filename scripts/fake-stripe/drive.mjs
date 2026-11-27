#!/usr/bin/env node
/**
 * 计费主链路驱动（配合 server.mjs 的本地 Stripe 存根）
 *
 * 走的是真实网关 + 真实 trade/pay：登录 → 套餐 → 下单 → 发起支付 → 存根结账
 * → Webhook → 权益发放 → 余额/订阅核对 → 迟到支付自动退款 → 自动续费（建渠道订阅、
 * 开关同步、到期扣款推进周期）。给了 `ADMIN_TOKEN` 时再跑最后一段：升终身（剩余天数
 * 折进钱包）→ 运营全额退款 → 档位/周期回滚 + 钱包折算扣回（design 10.6.3 第 4 步）。
 * 每一步打印 HTTP 码与业务码，任一步失败立即退出并打印响应体。
 *
 *   node scripts/fake-stripe/drive.mjs
 *
 * 每个会员只能跑一次：跑完他就有了生效中的月度订阅，再跑会在「创建订单」被
 * `1_060_003_001 当前已是该套餐` 拦住（这正是要守的行为）。换账号用
 * `E2E_MEMBER_LOGIN_NAME` / `E2E_MEMBER_PASSWORD`，或先把上一轮的订阅软删。
 *
 * 环境变量：
 *   E2E_MEMBER_LOGIN_NAME / E2E_MEMBER_PASSWORD  会员账号（默认 normal member / Test1234!）
 *   GATEWAY_ORIGIN     默认 http://127.0.0.1:38080
 *   FAKE_STRIPE_ORIGIN 默认 http://127.0.0.1:12111
 *   DRIVE_SKU          默认 monthly
 *   DRIVE_CURRENCY     默认 USD
 *   DRIVE_LIFETIME_SKU 默认 lifetime（升终身那一段的目标档位）
 *   ADMIN_TOKEN        管理员 access token；给了才跑「升终身 → 退款」那一段（运营入口要权限）
 */
import { createHash } from 'node:crypto'

const GATEWAY = process.env.GATEWAY_ORIGIN ?? 'http://127.0.0.1:38080'
const STRIPE = process.env.FAKE_STRIPE_ORIGIN ?? 'http://127.0.0.1:12111'
const LOGIN_NAME = process.env.E2E_MEMBER_LOGIN_NAME ?? 'normal member'
const PASSWORD = process.env.E2E_MEMBER_PASSWORD ?? 'Test1234!'
const SKU = process.env.DRIVE_SKU ?? 'monthly'
const CURRENCY = process.env.DRIVE_CURRENCY ?? 'USD'
const LIFETIME_SKU = process.env.DRIVE_LIFETIME_SKU ?? 'lifetime'
const ADMIN_TOKEN = process.env.ADMIN_TOKEN
/** 迟到支付用另一个档位：同一档位会撞「已有生效订阅」 */
const LATE_SKU = process.env.DRIVE_LATE_SKU ?? 'point_pack_100'

function deriveDigest(plain) {
  return createHash('sm3').update(Buffer.from(plain, 'utf8').toString('base64'), 'utf8').digest('hex')
}

let step = 0
const log = (...args) => console.log(...args)
function heading(text) {
  log(`\n=== ${++step}. ${text} ===`)
}
const failures = []
function fail(message, detail) {
  failures.push(message)
  console.error(`✗ ${message}`)
  if (detail !== undefined) console.error(JSON.stringify(detail, null, 2))
}

async function api(path, { method = 'GET', token, body, tenant = '1' } = {}) {
  const headers = { 'tenant-id': tenant }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(GATEWAY + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  })
  const text = await response.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = { raw: text }
  }
  return { http: response.status, ...parsed, _text: text }
}

function expectOk(label, result) {
  if (result.http !== 200 || result.code !== 0) {
    throw new Error(`${label} 失败（HTTP ${result.http}，code=${result.code} ${result.msg ?? ''}）：${result._text.slice(0, 600)}`)
  }
  return result.data
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pollOrder(token, no, predicate, label) {
  let detail
  for (let i = 0; i < 30; i += 1) {
    detail = expectOk('订单详情', await api(`/app-api/trade/order/${no}`, { token }))
    if (predicate(detail)) return detail
    await sleep(2000)
  }
  throw new Error(`${label}：60s 内订单仍是 ${detail.status} / ${detail.statusLabel ?? ''}`)
}

const statusOf = (detail) => String(detail.status ?? detail.statusLabel ?? '')

async function pollSubscription(token, predicate, label) {
  let sub
  for (let i = 0; i < 15; i += 1) {
    sub = expectOk('当前订阅', await api('/app-api/trade/subscription/current', { token }))
    if (predicate(sub)) return sub
    await sleep(2000)
  }
  throw new Error(`${label}：60s 内订阅仍是 ${JSON.stringify(sub).slice(0, 400)}`)
}

/** 余额明细（AC-K15 的会员可见形态）：每一行都带 bizTypeLabel / price / balance / orderNo */
async function walletRecords(token) {
  const page = expectOk('余额明细', await api(
    `/app-api/trade/wallet/record/page?pageNo=1&pageSize=20&currency=${CURRENCY}`, { token }))
  return page.list ?? []
}

const adminApi = (path, options = {}) => api(path, { ...options, token: ADMIN_TOKEN })

async function createOrder(token, skuCode, currency) {
  const idempotencyKey = `billing:order:${Date.now().toString(16).slice(-12)}${Math.floor(Math.random() * 16).toString(16)}`
  return expectOk('创建订单', await api('/app-api/trade/order', {
    method: 'POST',
    token,
    body: {
      skuCode,
      currency,
      idempotencyKey,
      policyVersion: '2026-11-24',
      agreeImmediatePerformance: true,
      acknowledgeWithdrawalLoss: true,
    },
  }))
}

async function startPayment(token, orderNo) {
  const pay = expectOk('发起支付', await api(`/app-api/trade/order/${orderNo}/pay`, {
    method: 'POST',
    token,
    body: { payMethod: 'card' },
  }))
  if (!String(pay.redirectUrl ?? '').startsWith(`${STRIPE}/fake/checkout/`)) {
    throw new Error(`跳转地址不是存根收银台（${pay.redirectUrl}）——检查 pay 的 STRIPE_API_BASE_URL`)
  }
  return { pay, sessionId: pay.redirectUrl.split('/').pop() }
}

async function settle(sessionId) {
  const response = await fetch(`${STRIPE}/_pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  })
  return response.json()
}

// ---------- 主流程 ----------

heading('会员登录')
const login = await api('/app-api/member/auth/username-login', {
  method: 'POST',
  body: { loginName: LOGIN_NAME, password: deriveDigest(PASSWORD) },
})
const token = expectOk('登录', login).accessToken
log(`✓ 已登录，token 长度 ${token.length}`)

heading(`套餐列表（${CURRENCY}）`)
const plans = expectOk('套餐列表', await api(`/app-api/trade/plan/list?currency=${CURRENCY}`))
const planList = Array.isArray(plans) ? plans : plans.plans ?? plans.list ?? []
const plan = planList.find((item) => (item.skuCode ?? item.code) === SKU)
if (!plan) throw new Error(`套餐列表里没有 ${SKU}：${JSON.stringify(planList).slice(0, 400)}`)
log(`✓ ${plan.skuCode ?? plan.code}：purchasable=${plan.purchasable} blockReason=${plan.blockReason} prices=${JSON.stringify(plan.prices).slice(0, 200)}`)
if (plans.blockReason) log(`✓ 站点级 blockReason=${plans.blockReason}（billing.enabled=${plans.blockReason === 'BILLING_DISABLED' ? 'false' : 'true'}）`)
if (plan.purchasable === false) throw new Error(`档位不可购买：blockReason=${plan.blockReason}`)

heading('创建订单（主单）')
const order = await createOrder(token, SKU, CURRENCY)
log(`✓ 订单 ${order.orderNo}，金额 ${order.amount} ${order.currency}，状态 ${order.status}`)

heading('发起支付（trade → pay → 存根 Stripe）')
const { pay, sessionId } = await startPayment(token, order.orderNo)
log(`✓ payOrderId=${pay.payOrderId} payState=${pay.payState} reused=${pay.reused}`)
log(`✓ 跳转地址 ${pay.redirectUrl}`)
const retry = expectOk('重复发起支付', await api(`/app-api/trade/order/${order.orderNo}/pay`, {
  method: 'POST',
  token,
  body: { payMethod: 'card' },
}))
log(`✓ 重复点击支付：reused=${retry.reused} 地址不变=${retry.redirectUrl === pay.redirectUrl}（AC-E5）`)

heading('存根收银台完成支付并投递 Webhook')
const settled = await settle(sessionId)
log(`✓ PaymentIntent ${settled.paymentIntentId}`)
log(`✓ Webhook HTTP ${settled.webhook.httpStatus}：${settled.webhook.body}（${settled.webhook.elapsedMs}ms）`)

heading('订单转已支付')
const paidDetail = await pollOrder(token, order.orderNo, (d) => ['10', 'PAID', '已支付'].includes(statusOf(d)), '订单未转已支付')
log(`✓ 订单 ${paidDetail.orderNo}：status=${paidDetail.status} payState=${paidDetail.payState} ${paidDetail.statusLabel ?? ''}`)

heading('权益与余额')
const balance = expectOk('余额', await api('/app-api/trade/balance', { token }))
log(`✓ 余额 ${JSON.stringify(balance)}`)

heading('重复投递同一个成功事件（幂等）')
const replay = await settle(sessionId)
log(`✓ 第二次 Webhook HTTP ${replay.webhook.httpStatus}：${replay.webhook.body}`)
const replayDetail = expectOk('订单详情', await api(`/app-api/trade/order/${order.orderNo}`, { token }))
const replayBalance = expectOk('余额', await api('/app-api/trade/balance', { token }))
const stillPaid = ['10', 'PAID', '已支付'].includes(statusOf(replayDetail))
log(`✓ 订单仍为 ${replayDetail.status}（不重复发权益）`)
if (!stillPaid) fail('重复事件把订单状态改了')
if (JSON.stringify(replayBalance) !== JSON.stringify(balance)) {
  fail('重复事件导致余额变化（重复发放）', { before: balance, after: replayBalance })
}
const overview = await api('/app-api/trade/overview', { token })
log(`✓ 会员中心 HTTP ${overview.http} code=${overview.code}：${JSON.stringify(overview.data ?? overview.msg).slice(0, 500)}`)
const current = await api('/app-api/trade/subscription/current', { token })
log(`✓ 当前订阅 HTTP ${current.http} code=${current.code}：${JSON.stringify(current.data ?? current.msg).slice(0, 500)}`)
const subscription = current.data
if (!subscription) {
  fail('支付成功后没有订阅——权益发放没走到')
}

heading('同档位重复下单被拒（不能叠加成两个并行订阅）')
// requirements.md 1.5：同一周期套餐不能叠加。放行会造出两条生效订阅，
// 而 `getActiveSubscription` 是 selectOne——会员中心与订阅页从此永久 500。
const duplicate = await api('/app-api/trade/order', {
  method: 'POST',
  token,
  body: {
    skuCode: SKU,
    currency: CURRENCY,
    idempotencyKey: `billing:dup:${Date.now().toString(16).slice(-12)}`,
    policyVersion: '2026-11-24',
    agreeImmediatePerformance: true,
    acknowledgeWithdrawalLoss: true,
  },
})
if (duplicate.code === 1060003001) {
  log(`✓ 第二次新购同档位被拒（code=${duplicate.code} ${duplicate.msg}）`)
} else {
  fail('同档位重复下单没有被拒——会造出两条并行订阅', duplicate)
}

heading('退款链路：关单后钱才到账（迟到支付自动原路退）')
const lateOrder = await createOrder(token, LATE_SKU, CURRENCY)
log(`✓ 订单 ${lateOrder.orderNo}，金额 ${lateOrder.amount} ${lateOrder.currency}`)
const latePay = await startPayment(token, lateOrder.orderNo)
log(`✓ payOrderId=${latePay.pay.payOrderId} 跳转 ${latePay.pay.redirectUrl}`)
expectOk('取消订单', await api(`/app-api/trade/order/${lateOrder.orderNo}/cancel`, { method: 'POST', token }))
log('✓ 已在支付前关单')
const lateSettled = await settle(latePay.sessionId)
log(`✓ 存根支付完成，Webhook HTTP ${lateSettled.webhook.httpStatus}：${lateSettled.webhook.body}`)
let lateDetail
try {
  lateDetail = await pollOrder(token, lateOrder.orderNo, (d) => ['40', 'REFUNDED', '已退款'].includes(statusOf(d)), '迟到支付没有自动退款')
  log(`✓ 订单转已退款：status=${lateDetail.status} ${lateDetail.statusLabel ?? ''}`)
} catch (error) {
  fail(error.message)
  lateDetail = expectOk('订单详情', await api(`/app-api/trade/order/${lateOrder.orderNo}`, { token }))
  log(`  ！实际状态：${JSON.stringify(lateDetail).slice(0, 500)}`)
}
const state = await (await fetch(`${STRIPE}/_state`)).json()
log(`✓ 存根侧累计：会话 ${state.sessions.length}、PaymentIntent ${state.intents.length}、退款 ${state.refunds.length}`)
if (lateDetail && ['40', 'REFUNDED', '已退款'].includes(statusOf(lateDetail)) && state.refunds.length === 0) {
  fail('订单标了已退款，但存根侧没收到退款请求——钱没真退')
}

heading('自动续费：渠道订阅已建（下一期会真的扣款）')
const stateAfterPay = await (await fetch(`${STRIPE}/_state`)).json()
const channelSub = stateAfterPay.subscriptions[0]
if (!channelSub) {
  fail('支付成功后没有渠道订阅——界面上写着「下次 X 日扣款」，但那天什么都不会发生',
    stateAfterPay.subscriptions)
} else {
  log(`✓ 渠道订阅 ${channelSub.id}：customer=${channelSub.customer} status=${channelSub.status} 本轮结束=${new Date(channelSub.current_period_end * 1000).toISOString()}`)
  if (!channelSub.customer) fail('渠道订阅没有客户号——首单没有把卡存下来，到期扣不了款')
}

heading('关闭自动续费：渠道与本库一起停（AC-F4）')
const autoRenewPath = `/app-api/trade/subscription/${subscription?.id ?? subscription?.subscriptionId}/auto-renew`
const toggled = await api(autoRenewPath, {
  method: 'POST',
  token,
  body: { enabled: false, idempotencyKey: `billing:autorenew:${Date.now().toString(16).slice(-8)}` },
})
log(`✓ 关闭自动续费 HTTP ${toggled.http} code=${toggled.code}：${JSON.stringify(toggled.data ?? toggled.msg).slice(0, 300)}`)
const afterOff = expectOk('当前订阅', await api('/app-api/trade/subscription/current', { token }))
const offState = await (await fetch(`${STRIPE}/_state`)).json()
log(`✓ 我方 auto_renew=${afterOff.autoRenew} / 渠道 cancel_at_period_end=${offState.subscriptions[0]?.cancel_at_period_end}`)
if (afterOff.autoRenew !== false) fail('我方 auto_renew 没关')
if (channelSub && !offState.subscriptions[0]?.cancel_at_period_end) {
  fail('关闭后渠道侧仍会按期扣款——「会员看到已关闭、渠道照样扣款」')
}

heading('重新打开自动续费：渠道恢复扣款')
const reopened = await api(autoRenewPath, {
  method: 'POST',
  token,
  body: { enabled: true, idempotencyKey: `billing:autorenew:${Date.now().toString(16).slice(-8)}` },
})
const onState = await (await fetch(`${STRIPE}/_state`)).json()
log(`✓ 重新打开 HTTP ${reopened.http} code=${reopened.code} / 渠道 cancel_at_period_end=${onState.subscriptions[0]?.cancel_at_period_end}`)
if (channelSub && onState.subscriptions[0]?.cancel_at_period_end !== false) {
  fail('重新打开后渠道侧仍是「到期停止」，不会续费')
}

heading('到期扣款：invoice.paid → 周期推进 + 新周期额度')
if (channelSub) {
  const beforeEnd = afterOff.currentPeriodEnd
  const renewed = await (await fetch(`${STRIPE}/_renew`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscriptionId: channelSub.id }),
  })).json()
  log(`✓ 存根推进一期：${new Date(renewed.periodStart * 1000).toISOString()} → ${new Date(renewed.periodEnd * 1000).toISOString()}`)
  log(`✓ invoice.paid Webhook HTTP ${renewed.webhook.httpStatus}：${renewed.webhook.body}`)
  let renewedSub
  for (let i = 0; i < 15; i += 1) {
    renewedSub = expectOk('当前订阅', await api('/app-api/trade/subscription/current', { token }))
    if (new Date(renewedSub.currentPeriodEnd).getTime() === renewed.periodEnd * 1000) break
    await sleep(2000)
  }
  log(`✓ 我方到期日 ${renewedSub?.currentPeriodEnd}（原 ${beforeEnd}）`)
  if (new Date(renewedSub?.currentPeriodEnd ?? 0).getTime() !== renewed.periodEnd * 1000) {
    fail('渠道扣款成功但我方周期没推进——`invoice.paid` 的落点没生效',
      { our: renewedSub?.currentPeriodEnd, channel: renewed.periodEnd * 1000 })
  }
  if (renewedSub?.autoRenew !== true) fail('续费后自动续费开关被改掉了')
} else {
  log('  ！没有渠道订阅，跳过到期扣款验证')
}

// ---------- 升终身 → 退款：折进钱包的那笔要被扣回（design 10.6.3 第 4 步）----------
// 只在给了管理员令牌时跑：退款入口在运营侧（#26），会员侧没有。
if (ADMIN_TOKEN) {
  heading('升级到终身：剩余天数折进钱包（10.5）')
  const beforeUpgrade = expectOk('当前订阅', await api('/app-api/trade/subscription/current', { token }))
  const periodEndBefore = beforeUpgrade.currentPeriodEnd
  const upgrade = expectOk('创建升级订单', await api('/app-api/trade/order', {
    method: 'POST',
    token,
    body: {
      skuCode: LIFETIME_SKU,
      currency: CURRENCY,
      idempotencyKey: `billing:order:${Date.now().toString(16).slice(-12)}`,
      upgradeFromSubscriptionId: beforeUpgrade.id,
      policyVersion: '2026-11-24',
      agreeImmediatePerformance: true,
      acknowledgeWithdrawalLoss: true,
    },
  }))
  log(`✓ 升级单 ${upgrade.orderNo}，金额 ${upgrade.amount} ${upgrade.currency}（${upgrade.orderKindLabel}）`)
  const upgradePay = await startPayment(token, upgrade.orderNo)
  const upgradeSettled = await settle(upgradePay.sessionId)
  log(`✓ 存根支付完成，Webhook HTTP ${upgradeSettled.webhook.httpStatus}：${upgradeSettled.webhook.body}`)
  await pollOrder(token, upgrade.orderNo, (d) => ['10', 'PAID', '已支付'].includes(statusOf(d)), '升级单未转已支付')

  const lifetimeSub = await pollSubscription(token,
    (s) => s.skuCode === LIFETIME_SKU && !s.currentPeriodEnd, '订阅没切成终身（currentPeriodEnd 应为 null）')
  log(`✓ 订阅 ${lifetimeSub.id}：skuCode=${lifetimeSub.skuCode} currentPeriodEnd=${lifetimeSub.currentPeriodEnd ?? 'null'}（终身没有周期）`)

  const creditRow = (await walletRecords(token))
    .find((r) => r.orderNo === upgrade.orderNo && r.bizTypeLabel === '升级折算')
  if (!creditRow) {
    fail('钱包里没有「升级折算」这一笔——剩余天数没折进去')
  } else {
    log(`✓ 钱包折算入账 ${creditRow.price}，余额 ${creditRow.balance}，追溯订单 ${creditRow.orderNo}`)
  }

  heading('运营全额退款：档位/周期回滚 + 钱包折算扣回（10.6.3 第 4 步）')
  const adminPage = expectOk('运营查订单', await adminApi(
    `/admin-api/trade/order/page?pageNo=1&pageSize=1&orderNo=${upgrade.orderNo}`))
  const orderId = (adminPage.list ?? [])[0]?.orderId
  if (!orderId) throw new Error('运营订单分页里查不到刚建的升级单')
  const refund = expectOk('发起退款', await adminApi('/admin-api/trade/refund', {
    method: 'POST',
    body: {
      orderId,
      amount: String(upgrade.amount),
      reason: '升终身后全额退款（联调）',
      idempotencyKey: `billing:refund:${Date.now().toString(16).slice(-10)}`,
    },
  }))
  log(`✓ 退款 ${refund.refundId}：status=${refund.status} ${refund.statusLabel} 渠道退款号=${refund.channelRefundId ?? '（无）'}`)
  if (refund.status !== 2) fail('退款没有一次成功——停在处理中说明渠道那一步没拿到结果', refund)

  const refundedOrder = await pollOrder(token, upgrade.orderNo,
    (d) => ['40', 'REFUNDED', '已退款'].includes(statusOf(d)), '升级单没转已退款')
  log(`✓ 升级单 ${refundedOrder.orderNo}：status=${refundedOrder.status} ${refundedOrder.statusLabel}`)

  const restored = await pollSubscription(token, (s) => s.skuCode === SKU, '退款后档位没回到升级前')
  log(`✓ 订阅回到 ${restored.skuCode}，到期日 ${restored.currentPeriodEnd}（升级前 ${periodEndBefore}）`)
  if (new Date(restored.currentPeriodEnd).getTime() !== new Date(periodEndBefore).getTime()) {
    fail('到期日没有按升级前的快照还原', { now: restored.currentPeriodEnd, before: periodEndBefore })
  }
  // SubscriptionStatusEnum.ACTIVE = 2：回滚是「还原」不是「终止」（10.6.3 第 1 步）
  if (restored.status !== 2) fail('回滚后的订阅不是「生效中」', restored)

  const clawbackRow = (await walletRecords(token))
    .find((r) => r.orderNo === upgrade.orderNo && r.bizTypeLabel === '升级折算扣回')
  if (!clawbackRow) {
    fail('钱包里没有「升级折算扣回」这一笔——折算的钱留在了会员账上')
  } else {
    log(`✓ 钱包扣回 ${clawbackRow.price}，余额 ${clawbackRow.balance}，追溯订单 ${clawbackRow.orderNo}`
      + '（biz_id 是退款单号，经 trade_refund 解出）')
    if (creditRow && clawbackRow.price !== `-${creditRow.price}`) {
      fail('扣回金额与折算金额不一致', { credit: creditRow.price, clawback: clawbackRow.price })
    }
  }
}

heading('结果')
if (failures.length > 0) {
  console.error(`✗ ${failures.length} 步未通过：\n  - ${failures.join('\n  - ')}`)
  process.exit(1)
}
log('✓ 主链路全部通过')
log(`  主单 ${order.orderNo}，迟到支付单 ${lateOrder.orderNo}`)
