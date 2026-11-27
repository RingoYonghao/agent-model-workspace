# 本地 Stripe 存根（无真实 Stripe 账号时跑通计费主链路）

本目录让 trade/pay 走**真实的**下单 → 建支付单 → 建结账会话 → 回调 → 发权益 → 退款链路，
只把 Stripe 那一侧换成本地 Node 进程（`server.mjs`，端口 12111，零依赖）。

**存根故意不宽容**：它照着 Stripe 的真实行为写（见下），联调时暴露的是真缺口，
不是「本地能过、上线就炸」。

## 三个文件

| 文件 | 作用 |
|---|---|
| `seed.sql` | 往 `agent-sys` 库写 pay 应用 / stripe 渠道 / 打开 `billing.enabled`，并补 `pay_order.body` 的 DEFAULT |
| `server.mjs` | Stripe API 存根 + 一个可点的假收银台；`/_pay` 触发支付并给 `#36` 投递已签名 Webhook |
| `drive.mjs` | 驱动：登录 → 套餐 → 下单 → 支付 → 收银台 → Webhook → 权益 → 幂等 → 重复下单被拒 → 迟到支付退款 → 自动续费 |

## 跑法

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
node scripts/fake-stripe/server.mjs                                  # 终端 A，常驻
```

```powershell
$env:STRIPE_SECRET_KEY='sk_test_fake_local'; $env:STRIPE_WEBHOOK_SECRET='whsec_fake_local'
$env:STRIPE_PUBLISHABLE_KEY='pk_test_fake_local'; $env:STRIPE_API_BASE_URL='http://127.0.0.1:12111'
$env:BILLING_STRIPE_API_BASE_URL='http://127.0.0.1:12111'; $env:BILLING_PAY_APP_KEY='local_billing_app'
.\scripts\agent.cmd start pay trade
```

```powershell
# 先跑 seed.sql（见文件头），等 BillingConfigCache 60s 重载后
node scripts/fake-stripe/drive.mjs
```

跑完把 `billing.enabled` 改回 `false`，并删掉 `ch_fake_stripe_1` / `app_fake_stripe_1`（`seed.sql` 末尾）。

存根默认把 Webhook 直投 pay（`38086`），省掉一跳。想把网关也一起走（生产路径）时，
用 `FAKE_STRIPE_NOTIFY_URL=http://127.0.0.1:38080/admin-api/pay/notify/stripe` 起 `server.mjs`；
这条路径已验证：错误签名 401、正确签名 200。

## 存根复刻的 Stripe 行为（别改成"更宽松"）

- **Session 的 `metadata` 不会复制到 PaymentIntent**：只有 `payment_intent_data[metadata][k]` 会。
  `metadata[out_trade_no]` 因此必须在两处都写。
- **PaymentIntent 没有 `client_reference_id`**：它是 Checkout Session 的字段。
- 退款只能对 PaymentIntent 发起；`POST /v1/refunds` 按 `Idempotency-Key` 幂等。
- Webhook 签名：`Stripe-Signature: t=<epoch>,v1=HMAC-SHA256(secret, "<t>.<原始 body>")`，300s 容差。
- `GET /v1/subscriptions/{id}` 对不存在的订阅回 404（本期不建渠道订阅）。

## 控制端点（只有存根有，Stripe 没有）

| 端点 | 作用 |
|---|---|
| `GET /_state` | 当前会话 / PaymentIntent / 退款列表 |
| `POST /_pay {sessionId}` | 把会话标记为已支付、建 PaymentIntent，并投递 `payment_intent.succeeded` |
| `POST /_webhook {type, object}` | 手工投递任意事件（验签与线上一致） |
| `POST /_reset` | 清空存根状态 |

## 联调结论

`docs/testing/70-evidence/releases/2026-11-27-stripe-simulation.md`：主链路全绿，
同时暴露并修掉 5 个会让真实收款失败/钱财不对账的缺陷。
