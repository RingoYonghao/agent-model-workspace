# 本地 Stripe 存根（无真实 Stripe 账号时跑通计费主链路）

本目录让 trade/pay 走**真实的**下单 → 建支付单 → 建结账会话 → 回调 → 发权益 → 退款链路，
只把 Stripe 那一侧换成本地 Node 进程（`server.mjs`，端口 12111，零依赖）。

**存根故意不宽容**：它照着 Stripe 的真实行为写（见下），联调时暴露的是真缺口，
不是「本地能过、上线就炸」。

## 三个文件

| 文件 | 作用 |
|---|---|
| `seed.sql` | 往 `agent-sys` 库写 pay 应用 / stripe 渠道 / 打开 `billing.enabled`，并补 `pay_order.body` 的 DEFAULT |
| `server.mjs` | Stripe API 存根 + 一个可点的假收银台；`/_pay` 触发支付并给 `#36` 投递已签名 Webhook；`/_renew` 模拟到期扣款 |
| `drive.mjs` | 驱动：登录 → 套餐 → 下单 → 支付 → 收银台 → Webhook → 权益 → 幂等 → 重复下单被拒 → 迟到支付退款 → 自动续费（建渠道订阅 / 开关同步 / 到期推进周期）；有 `ADMIN_TOKEN` 时再加「升终身 → 运营退款 → 折算扣回」 |

## 跑法

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
node scripts/fake-stripe/server.mjs                                  # 终端 A，常驻
```

```powershell
# 五个值也可以直接写在两个服务的 application-local.yaml 的 billing.* 那几行上
# （那几行默认是 ${同名环境变量:} 占位）。改了 yaml 就不用下面这串环境变量。
$env:STRIPE_SECRET_KEY='sk_test_fake_local'; $env:STRIPE_WEBHOOK_SECRET='whsec_fake_local'
$env:STRIPE_PUBLISHABLE_KEY='pk_test_fake_local'; $env:STRIPE_API_BASE_URL='http://127.0.0.1:12111'
$env:BILLING_PAY_APP_KEY='local_billing_app'
.\scripts\agent.cmd start pay trade
```

```powershell
# 先跑 seed.sql（见文件头），等 BillingConfigCache 60s 重载后
node scripts/fake-stripe/drive.mjs
```

给了 `ADMIN_TOKEN` 才会跑最后一段「升终身 → 运营全额退款 → 折算扣回」——退款入口在
运营侧（`#26`），会员令牌进不去。本地拿一个令牌：往 `system_oauth2_access_token` 插一行
（库里存的是令牌的 SHA-256，不是明文），`user_id=1`、`user_type=2`、`tenant_id=1`，
`expires_time` 给未来即可；把明文当 `ADMIN_TOKEN` 传进来，跑完删掉那行。

```powershell
$env:ADMIN_TOKEN='<明文令牌>'; node scripts/fake-stripe/drive.mjs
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
- **只有 `customer_creation=always` 才建客户**：订阅首单靠它把卡存到客户上，
  下一次扣款才有卡可用（自动续费的前提）。
- **支付账户所在国只在付款之后才有**：PI 的 `payment_method_details.card.country` 在
  会话创建时不存在，付款成功后才出现——存根照此实现，所以 AC-K2 的首单只能靠 IP 判，
  后续订单才用得上渠道给的发卡国。
- **订阅条目要 Price ID**，不接行内金额：`POST /v1/prices` 按 `lookup_key` 建/复用，
  `POST /v1/subscriptions` 收 `customer` + `items[0][price]` + `trial_end`（首扣推到本周期结束）。
- 关闭自动续费是 `cancel_at_period_end=true`（本周期照常），不是 `canceled_at`。

## 控制端点（只有存根有，Stripe 没有）

| 端点 | 作用 |
|---|---|
| `GET /_state` | 当前会话 / PaymentIntent / 退款 / 价格 / 渠道订阅列表 |
| `POST /_pay {sessionId, cardCountry?}` | 把会话标记为已支付、建 PaymentIntent，并投递 `payment_intent.succeeded`；`cardCountry` 覆盖卡组织发卡国（默认 `FAKE_CARD_COUNTRY` 或 `US`），用来验 AC-K2 的辖区判定 |
| `POST /_renew {subscriptionId}` | 模拟到期：渠道订阅推进一个周期并投递 `invoice.paid` |
| `POST /_webhook {type, object}` | 手工投递任意事件（验签与线上一致） |
| `POST /_reset` | 清空存根状态 |

## 联调结论

`docs/testing/70-evidence/releases/2026-11-27-stripe-simulation.md`：主链路全绿，
同时暴露并修掉 7 个会让真实收款失败/钱财不对账的缺陷；三处上线缺口
（自动续费扣款、对账人工触发、停住退款的重放）已在第二轮补齐；
「升终身 → 退款 → 折算扣回」整链（design 10.6.3 第 4 步）在第四轮 17 步跑通；
第六轮又补了它的两个边角（多级升级叠加、折算只剩一部分），见证据 2.4。

**折算余额在会员侧没有出口**：积分包不能用余额（5.3.2 红线二），升到终身以后也没有可购档位，
所以「折算被花掉」只能靠运营调整制造——验证时直接调 pay 的
`POST /rpc-api/pay/wallet/reduce-balance`（`bizType=5`）。
