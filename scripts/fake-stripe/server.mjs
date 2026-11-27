#!/usr/bin/env node
/**
 * 本地 Stripe 存根（离线联调用，不连任何真实账户）
 *
 * 目的：在没有 Stripe 账号的情况下，把「下单 → 结账会话 → 支付 → Webhook → 权益发放」
 * 这条链在真实 Java 服务上跑通。它只实现本项目实际用到的那些端点，响应形状照 Stripe
 * 官方文档裁剪，**不模仿官方没承诺的行为**：
 *
 *   - Checkout Session 的 `metadata` 不会自动复制到 PaymentIntent，只有
 *     `payment_intent_data[metadata][k]` 才会（这是本项目最容易踩的一处真实差异）；
 *   - `client_reference_id` 只存在于 Session 上，PaymentIntent 没有这个字段。
 *
 * 因此它能把「Webhook 报文里到底有没有我方订单号」这类问题如实暴露出来，
 * 而不是像随手写的 mock 一样把缺陷补齐。
 *
 * 用法：
 *   node scripts/fake-stripe/server.mjs
 *
 * 环境变量：
 *   FAKE_STRIPE_PORT            监听端口，默认 12111
 *   FAKE_STRIPE_WEBHOOK_SECRET  与 pay/trade 的 STRIPE_WEBHOOK_SECRET 一致，默认 whsec_fake_local
 *   FAKE_STRIPE_NOTIFY_URL      回调地址，默认 http://127.0.0.1:38086/admin-api/pay/notify/stripe
 */
import { createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.FAKE_STRIPE_PORT ?? 12111)
const WEBHOOK_SECRET = process.env.FAKE_STRIPE_WEBHOOK_SECRET ?? 'whsec_fake_local'
const NOTIFY_URL =
  process.env.FAKE_STRIPE_NOTIFY_URL ?? 'http://127.0.0.1:38086/admin-api/pay/notify/stripe'
const ORIGIN = process.env.FAKE_STRIPE_ORIGIN ?? `http://127.0.0.1:${PORT}`

/** 内存态；重启即清空，联调用足够 */
const state = {
  sessions: new Map(),
  intents: new Map(),
  refunds: new Map(),
  transactions: [],
  events: [],
  /** Idempotency-Key → sessionId，模拟 Stripe 的幂等重放 */
  idempotency: new Map(),
}

const rid = (prefix) => `${prefix}_test_${randomBytes(9).toString('hex')}`
const now = () => Math.floor(Date.now() / 1000)

// ---------- 表单解析：Stripe 用 `a=1&line_items[0][x]=2` 这种嵌套键 ----------

function parseForm(raw) {
  const flat = {}
  for (const [key, value] of new URLSearchParams(raw)) {
    flat[key] = value
  }
  return flat
}

/** `metadata[out_trade_no]` → `{ metadata: { out_trade_no } }` */
function nested(flat, prefix) {
  const out = {}
  const head = `${prefix}[`
  for (const [key, value] of Object.entries(flat)) {
    if (!key.startsWith(head)) continue
    const path = key.slice(head.length, -1).split('][')
    let node = out
    path.slice(0, -1).forEach((seg) => (node = node[seg] ??= {}))
    node[path[path.length - 1]] = value
  }
  return out
}

// ---------- Webhook ----------

function sign(body) {
  const t = now()
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex')
  return `t=${t},v1=${v1}`
}

async function sendEvent(type, object) {
  const event = { id: rid('evt'), object: 'event', api_version: '2024-06-20', created: now(), type, data: { object } }
  const body = JSON.stringify(event)
  const startedAt = Date.now()
  let result
  try {
    const response = await fetch(NOTIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sign(body) },
      body,
    })
    result = {
      eventId: event.id,
      type,
      httpStatus: response.status,
      body: await response.text(),
      elapsedMs: Date.now() - startedAt,
    }
  } catch (error) {
    result = { eventId: event.id, type, httpStatus: 0, body: String(error), elapsedMs: Date.now() - startedAt }
  }
  state.events.push(result)
  return result
}

// ---------- 结账：Session → PaymentIntent ----------

function toSession(flat) {
  const unitAmount = Number(flat['line_items[0][price_data][unit_amount]'] ?? 0)
  const quantity = Number(flat['line_items[0][quantity]'] ?? 1)
  return {
    id: rid('cs'),
    object: 'checkout.session',
    mode: flat.mode ?? 'payment',
    status: 'open',
    payment_status: 'unpaid',
    payment_intent: null,
    client_reference_id: flat.client_reference_id ?? null,
    // 只保留 Session 自己的 metadata，与官方一致
    metadata: nested(flat, 'metadata'),
    // PaymentIntent 将来会带哪些 metadata，官方要求显式写在 payment_intent_data 下
    pending_intent_metadata: nested(flat, 'payment_intent_data[metadata]'),
    amount_total: unitAmount * quantity,
    currency: String(flat['line_items[0][price_data][currency]'] ?? '').toLowerCase(),
    success_url: flat.success_url ?? null,
    cancel_url: flat.cancel_url ?? null,
    expires_at: Number(flat.expires_at ?? 0),
    created: now(),
    url: null,
  }
}

/** 模拟用户在收银台完成支付 */
function settle(session) {
  if (session.payment_intent) {
    return state.intents.get(session.payment_intent)
  }
  const intent = {
    id: rid('pi'),
    object: 'payment_intent',
    status: 'succeeded',
    amount: session.amount_total,
    amount_received: session.amount_total,
    currency: session.currency,
    created: now(),
    client_secret: `${rid('pi')}_secret`,
    payment_method_types: ['card'],
    // 关键：只带 payment_intent_data 下显式声明的那部分，Session 的 metadata 不复制
    metadata: session.pending_intent_metadata,
    last_payment_error: null,
  }
  state.intents.set(intent.id, intent)
  session.status = 'complete'
  session.payment_status = 'paid'
  session.payment_intent = intent.id
  state.transactions.push({
    id: rid('txn'),
    object: 'balance_transaction',
    type: 'charge',
    status: 'available',
    amount: intent.amount_received,
    fee: Math.round(intent.amount_received * 0.029) + 30,
    currency: intent.currency,
    created: intent.created,
    source: {
      id: rid('ch'),
      object: 'charge',
      status: 'succeeded',
      amount: intent.amount_received,
      currency: intent.currency,
      metadata: intent.metadata,
      client_reference_id: session.client_reference_id,
    },
  })
  return intent
}

// ---------- HTTP ----------

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) })
  res.end(payload)
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  })
}

function searchSessions(query) {
  const match = /metadata\['([^']+)'\]\s*:\s*'([^']*)'/.exec(query ?? '')
  if (!match) return [...state.sessions.values()]
  const [, key, value] = match
  return [...state.sessions.values()].filter((session) => session.metadata?.[key] === value)
}

function notFound(res, message) {
  json(res, 404, {
    error: { type: 'invalid_request_error', code: 'resource_missing', message },
  })
}

async function handle(req, res) {
  const url = new URL(req.url, ORIGIN)
  const path = url.pathname

  // —— 浏览器侧：存根收银台 ——
  if (req.method === 'GET' && path.startsWith('/fake/checkout/')) {
    const session = state.sessions.get(path.slice('/fake/checkout/'.length))
    if (!session) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('session not found')
      return
    }
    const amount = (session.amount_total / 100).toFixed(2)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><meta charset="utf-8"><title>Stripe 存根收银台</title>
<body style="font-family:system-ui;max-width:420px;margin:64px auto;padding:0 16px">
<h2>Stripe 存根收银台</h2>
<p style="color:#666">这是本地存根，不会产生任何真实扣款。</p>
<dl><dt>会话</dt><dd><code>${session.id}</code></dd>
<dt>金额</dt><dd>${amount} ${session.currency.toUpperCase()}</dd>
<dt>订单</dt><dd><code>${session.metadata.merchant_order_id ?? '-'}</code></dd></dl>
<form method="post" action="/fake/checkout/${session.id}/pay">
  <button type="submit" style="padding:10px 18px;font-size:16px">支付（模拟成功）</button>
</form></body>`)
    return
  }

  if (req.method === 'POST' && /^\/fake\/checkout\/[^/]+\/pay$/.test(path)) {
    const session = state.sessions.get(path.split('/')[3])
    if (!session) {
      notFound(res, 'session not found')
      return
    }
    const intent = settle(session)
    const webhook = await sendEvent('payment_intent.succeeded', intent)
    res.writeHead(303, { Location: session.success_url ?? ORIGIN })
    res.end()
    console.log(`[fake-stripe] 支付完成 ${session.id} → ${intent.id}，webhook ${webhook.httpStatus} ${webhook.body}`)
    return
  }

  // —— 控制面：驱动脚本用 ——
  if (path === '/_state' && req.method === 'GET') {
    json(res, 200, {
      sessions: [...state.sessions.values()],
      intents: [...state.intents.values()],
      refunds: [...state.refunds.values()],
      transactions: state.transactions,
      events: state.events,
    })
    return
  }
  if (path === '/_reset' && req.method === 'POST') {
    state.sessions.clear()
    state.intents.clear()
    state.refunds.clear()
    state.idempotency.clear()
    state.transactions.length = 0
    state.events.length = 0
    json(res, 200, { ok: true })
    return
  }
  if (path === '/_pay' && req.method === 'POST') {
    const { sessionId } = JSON.parse((await readBody(req)) || '{}')
    const session = state.sessions.get(sessionId)
    if (!session) {
      notFound(res, 'session not found')
      return
    }
    const intent = settle(session)
    const webhook = await sendEvent('payment_intent.succeeded', intent)
    json(res, 200, { paymentIntentId: intent.id, redirectUrl: session.success_url, webhook })
    return
  }
  if (path === '/_webhook' && req.method === 'POST') {
    const { type, object } = JSON.parse((await readBody(req)) || '{}')
    json(res, 200, await sendEvent(type, object))
    return
  }

  // —— Stripe REST ——
  if (path === '/v1/checkout/sessions' && req.method === 'POST') {
    const flat = parseForm(await readBody(req))
    const key = req.headers['idempotency-key']
    if (key && state.idempotency.has(key)) {
      json(res, 200, state.sessions.get(state.idempotency.get(key)))
      return
    }
    const session = toSession(flat)
    session.url = `${ORIGIN}/fake/checkout/${session.id}`
    state.sessions.set(session.id, session)
    if (key) state.idempotency.set(key, session.id)
    console.log(`[fake-stripe] 建会话 ${session.id} amount=${session.amount_total} ${session.currency} order=${session.metadata.merchant_order_id ?? session.client_reference_id}`)
    json(res, 200, session)
    return
  }

  if (path === '/v1/checkout/sessions/search' && req.method === 'GET') {
    const data = searchSessions(url.searchParams.get('query'))
    json(res, 200, { object: 'search_result', data, has_more: false, next_page: null })
    return
  }

  const sessionMatch = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path)
  if (sessionMatch && req.method === 'GET') {
    const session = state.sessions.get(sessionMatch[1])
    session ? json(res, 200, session) : notFound(res, `No such checkout.session: ${sessionMatch[1]}`)
    return
  }

  const intentMatch = /^\/v1\/payment_intents\/([^/]+)$/.exec(path)
  if (intentMatch && req.method === 'GET') {
    const intent = state.intents.get(intentMatch[1])
    intent ? json(res, 200, intent) : notFound(res, `No such payment_intent: ${intentMatch[1]}`)
    return
  }

  if (path === '/v1/refunds' && req.method === 'POST') {
    const flat = parseForm(await readBody(req))
    const key = req.headers['idempotency-key']
    if (key && state.refunds.has(key)) {
      json(res, 200, state.refunds.get(key))
      return
    }
    const intent = state.intents.get(flat.payment_intent)
    if (!intent) {
      notFound(res, `No such payment_intent: ${flat.payment_intent}`)
      return
    }
    const refund = {
      id: rid('re'),
      object: 'refund',
      status: 'succeeded',
      payment_intent: intent.id,
      amount: Number(flat.amount ?? intent.amount_received),
      currency: intent.currency,
      created: now(),
      reason: flat.reason ?? null,
      metadata: nested(flat, 'metadata'),
    }
    state.refunds.set(key ?? refund.id, refund)
    state.transactions.push({
      id: rid('txn'),
      object: 'balance_transaction',
      type: 'refund',
      status: 'available',
      amount: -refund.amount,
      fee: 0,
      currency: refund.currency,
      created: refund.created,
      source: { id: refund.id, object: 'refund', status: 'succeeded', metadata: refund.metadata },
    })
    console.log(`[fake-stripe] 退款 ${refund.id} amount=${refund.amount} ${refund.currency}`)
    json(res, 200, refund)
    return
  }

  if (path === '/v1/refunds/search' && req.method === 'GET') {
    const match = /metadata\['([^']+)'\]\s*:\s*'([^']*)'/.exec(url.searchParams.get('query') ?? '')
    const data = match
      ? [...state.refunds.values()].filter((refund) => refund.metadata?.[match[1]] === match[2])
      : [...state.refunds.values()]
    json(res, 200, { object: 'search_result', data, has_more: false, next_page: null })
    return
  }

  if (path === '/v1/balance_transactions' && req.method === 'GET') {
    const from = Number(url.searchParams.get('created[gte]') ?? 0)
    const to = Number(url.searchParams.get('created[lt]') ?? Number.MAX_SAFE_INTEGER)
    const data = state.transactions.filter((txn) => txn.created >= from && txn.created < to)
    json(res, 200, { object: 'list', data, has_more: false })
    return
  }

  const subscriptionMatch = /^\/v1\/subscriptions\/([^/]+)$/.exec(path)
  if (subscriptionMatch && req.method === 'GET') {
    // 本期 STACK 模式不建渠道订阅：存根如实地「查无此订阅」
    notFound(res, `No such subscription: ${subscriptionMatch[1]}`)
    return
  }

  console.warn(`[fake-stripe] 未实现 ${req.method} ${path}`)
  json(res, 404, { error: { type: 'invalid_request_error', message: `stub 未实现 ${req.method} ${path}` } })
}

createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error('[fake-stripe] 处理失败', error)
    json(res, 500, { error: { type: 'api_error', message: String(error) } })
  })
}).listen(PORT, '127.0.0.1', () => {
  console.log(`[fake-stripe] 监听 ${ORIGIN}，webhook → ${NOTIFY_URL}`)
})
