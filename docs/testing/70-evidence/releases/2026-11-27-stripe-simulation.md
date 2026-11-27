# 2026-11-27 无真实 Stripe 账号下的计费主链路联调

> 文档状态：current
> 责任域：计费 / 支付
> 关联需求：`docs/design/60-billing/{requirements,design}.md`（9.1.3、9.4.1/9.4.2、10.3.1、10.6）
> 代码证据：本文第 3 节列出的改动；存根与驱动在 `scripts/fake-stripe/`
> 测试映射：T28 / T31 / T37 / T46 / T76（端到端）

- 执行时间：2026-11-27 10:40–11:30（本地时间）
- 环境：本机 dev（`agent.cmd start gateway system infra member pay miniapp trade`），
  PostgreSQL 17 的 `agent-sys` 库，Stripe 侧为本地存根 `127.0.0.1:12111`
- 账号：`normal member`（`member_user.id=2`，租户 1）
- 提交：改动随本文件一并提交（`agent-cloud-mini`、`agent-model-workspace` 各一个 commit）

## 1. 结论

**主链路跑通了**：登录 → 套餐 → 下单 → 建支付单 → 建结账会话 → 存根收银台付款 →
Webhook（网关 → pay 验签 → trade 分发）→ 订单已支付 → 权益/额度到账 → 重复投递不重发 →
同档位重复下单被拒 → 关单后迟到支付自动原路退款 → 关闭自动续费。

**但这不是「填个 Stripe 账号就能上线」**：本次联调在链路里挖出 6 个缺陷，
其中 3 个会让真实收款直接失败或钱财不一致（见第 3 节）。同时确认了两处**设计缺口**
（自动续费无扣款链路、对账无人工触发），它们不是 bug，是**上线前必须定的产品口径**（第 4 节）。

## 2. 本次跑到的具体证据

存根累计 7 个结账会话、7 个 PaymentIntent、2 笔退款。最终一轮（11:27–11:29）：

| 环节 | 事实 |
|---|---|
| 套餐 | `monthly` USD 990、`purchasable=true`、站点级无 `blockReason` |
| 下单 | `T20261127000008`，9.90 USD，status 0 |
| 建支付单 | `payOrderId=2126154194502103041`，payState 0 |
| 结账会话 | `cs_test_a2dab6ad1e3dc6c202`（跳转地址指向存根收银台） |
| 重复点支付（AC-E5） | `reused=true`、地址不变 |
| Webhook | HTTP 200 `{"code":0,"data":"success"}`，366ms |
| 订单 | `T20261127000008` → status 10 / payState 3「已支付」 |
| 权益 | `periodQuota` 到账；会员中心与订阅页 200，`plan.status=2 生效中` |
| 幂等 | 同一事件二次投递 200，订单与余额都不变 |
| 同档位重复下单 | `1060003001 当前已是该套餐` |
| 迟到支付 | `T20261127000009` 先关单后付款 → 订单 40「已退款」，存根侧收到 `POST /v1/refunds` |
| 自动续费 | 关闭成功（`autoRenew=false`，`nextCharge=null`）；渠道侧无订阅（见 4.1） |

另做了一次**走网关的签名投递**（生产就是这么进来的）：
`POST http://127.0.0.1:38080/admin-api/pay/notify/stripe` + 正确 `Stripe-Signature` → 200。
错误签名 → 401 `invalid signature`。说明 `/admin-api/pay/**` 的网关路由与免登录放行是通的。

## 3. 修掉的 6 个缺陷

### 3.1 `client_reference_id` 带的是支付扩展单号，PaymentIntent 上没有订单号

`StripePayClient#doUnifiedOrder` 把 pay 的扩展单号（`P2026…`）写进 `client_reference_id`，
且从不写 `metadata[merchant_order_id]`；而 Stripe 的 Session `metadata` **不会**复制到
PaymentIntent。结果：成功事件的报文里没有任何能对上 `trade_order.no` 的字段，
`ChannelEventDispatcher#extractOrderNo` 只能拿到 `P…`，`selectByNo` 必然查不到——
**钱收了、订单永远待支付**。

改：`client_reference_id=merchantOrderId`，同时写 `metadata[merchant_order_id]`、
`metadata[out_trade_no]` 与 `payment_intent_data[metadata][…]`；分发侧按
`merchant_order_id → client_reference_id → out_trade_no` 取值。

### 3.2 pay 收不到支付成功，`pay_order.channel_order_no` 永远为空 → 退款发不出去

支付结果只由 trade 落库，pay 自己不知道。`StripeChannelClient#refund` 要拿
`pay_order.id` 反查结账会话号才能调 `/v1/refunds`，这一列空着就只会返回
「处理中」，`channel_order_not_ready`。实测第一轮：订单标了「已退款」，
存根一笔退款请求都没收到——**账面上退了，钱没退**。

改：新增 `PayOrderService#syncFromChannel(outTradeNo)`，回调处理时按
`metadata[out_trade_no]` 回查渠道并补写 `pay_order`。

### 3.3 同步顺序反了：退款发生在同步之前

第一版把 `syncFromChannel` 放在 trade 分发**之后**。而「关单后迟到支付」的退款是在
trade 分发**过程中**发起的，那一刻 `channel_order_no` 还是空的——3.2 的现象换个位置复现。
改：`PayStripeNotifyController` 里先同步 `pay_order`，再落库去重、交给 trade 分发
（同时放在去重之前，重复投递能补一次同步）。

### 3.4 渠道事件 RPC 没有租户上下文，分发第一步就 NPE

`#36` 是全局地址，pay 侧 `@TenantIgnore` 收下再 Feign 转给 trade，一路上没有租户信息；
`trade_channel_event` 在 `yudao.tenant.ignore-tables` 里所以能落库，但
`trade_order` / `trade_subscription` 是租户过滤表，`notifyPaid` 的 `selectByNo` 抛
`TenantContextHolder 不存在租户编号`。表象极具迷惑性：**Webhook 200 + 订单仍待支付**，
pay 收到的是 `{"code":500,"msg":"系统异常"}`（yudao 把业务失败包成 HTTP 200）。

改：`TradeChannelEventApiImpl#dispatchInEventTenant` 先按业务单号反查租户
（`ChannelEventDispatcher#resolveTenantId`，`TenantUtils.executeIgnore` 查行），
再 `TenantUtils.execute(tenantId, …)` 分发；反查不到（报文里没有我方单号 / 推的是别家的）
按「已处理」返回，不让渠道无限重试。

### 3.5 `pay_order.body` 在本机 PG 上 NOT NULL 且无默认值

`sql/postgresql/module-im-member-pay-ai.sql` 里写的是 `body varchar(128) NOT NULL`，
没有默认值；而建支付单的入参 `PayOrderCreateReqDTO.body` 是可空的（trade 只填
`subject`）。于是**每一次**建支付单都是 `null value in column "body"` → 500，
trade 侧只看到 `1_060_002_000 支付发起失败`。

改：DDL 源文件补 `DEFAULT ''`，本机库同步 `alter table pay_order alter column body
set default ''`（也写进 `scripts/fake-stripe/seed.sql`）。这条不是 Java 缺陷，是
**库结构缺默认值**——用这份 `sql/postgresql/` 建出来的库都会有，上线前必须在目标库核对。

### 3.6 同一档位重复新购会造出两条并行订阅，之后会员中心永久 500

`createOrder` 的新购路径不查「是否已有生效订阅」。第二次买 `monthly` 成功后，
`trade_subscription` 出现两行 `status=2`，而 `SubscriptionService#getActiveSubscription`
是 `selectOne` → `TooManyResultsException`，**会员中心与订阅页对这个账号永久 500**；
退款也得拆两笔（`requirements.md` 1.5 明确禁止并行订阅）。

改：新购订阅类 SKU 时若已有同档位生效订阅，回
`1_060_003_001 当前已是该套餐`（续期走 `#13`，换档走升级/降级）。

> 未覆盖的同类路径：新购**不同**档位（例如月度生效中再买年度）同样会造出第二条并行订阅。
> 设计上换档应走 `#12` 升级 / `#11` 降级，这条没做拦截——见 4.4。

## 4. 上线前必须定的口径 / 已知缺口

### 4.1 自动续费没有扣款链路（STACK 模式的设计取舍）

订阅行 `channel_subscription_id` 恒为空，不建渠道订阅；`nextCharge.autoRenew=true`
只是展示。**到期不会真的扣款**，也收不到 `invoice.paid`。上线前必须明确：
要么产品上说清「本期只做站内续费」，要么补渠道订阅（会牵动取消、改档、退款三处）。

### 4.2 对账没有人工触发入口

`ReconcileJob` 只有 `@Scheduled(cron = "0 30 2 * * ?")`，没有 admin 触发端点。
联调/事故时要等到次日凌晨，或手工改 cron。建议加一个 `POST /admin-api/trade/reconcile/{date}`。

### 4.3 停住的退款没有重放工具

`RefundResult.status=1`（`channel_order_not_ready`）的记录只能等补偿任务。本次在修复 3.2/3.3
之前产生的 `T20261127000005` 就是这种状态（`trade_refund.status=1`），修好后**没有工具
把它推成已退款**，只能重新发起或人工退款。

### 4.4 其他观察

- pay 的 `HANDLED_EVENTS` 清单不参与路由：`handle()` 在清单判断之前调用，清单只决定日志。
  `customer.subscription.*` 因此也能到 trade，**别被清单误导**。
- `pay_channel` 的 `config` 必须带 `@class`（`PayClientConfig` 是多态反序列化），
  漏了是启动期报错，不是空指针。
- 存根与驱动只覆盖 API 层；PC 门户 / 小程序界面未点过。

## 5. 如果有真实 Stripe 账号，还差什么

| # | 事项 | 说明 |
|---|---|---|
| 1 | `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY` | 只放环境变量；`StripePayClientConfig` 的字段都是 `@JsonIgnore`，库里不存密钥 |
| 2 | 不设 `STRIPE_API_BASE_URL` | 留空走官方 `https://api.stripe.com`（本次加这个变量只为离线联调） |
| 3 | `pay_channel` 一行 `code=stripe`、`config={"@class":…StripePayClientConfig}` | 见 `scripts/fake-stripe/seed.sql` |
| 4 | Webhook 公网地址 | Stripe 后台填 `https://<域名>/admin-api/pay/notify/stripe`；本地已验证网关路由与免登录放行是通的 |
| 5 | `billing.enabled=true` | KYB 通过前保持 `false`（AC-K1）。本次联调临时打开，结束后已恢复 |
| 6 | 打开前核对 DDL | 至少确认 3.5 那条 `pay_order.body` 默认值在目标库存在 |
| 7 | 产品口径 | 4.1（自动续费）与 4.2（对账触发）先定，再对用户承诺 |

## 6. 验证记录

已执行：

- `mvn -pl yudao-module-trade/yudao-module-trade-server -am test -Dtest=OrderServiceTest,OrderPayStateTest,S3OrderPayAcceptanceTest,S3GrantLatencyAcceptanceTest,PayServiceImplTest`
  → **76 条全绿**（OrderPayStateTest 9 / OrderServiceTest 35 / PayServiceImplTest 15 /
  S3GrantLatencyAcceptanceTest 2 / S3OrderPayAcceptanceTest 15）
- `mvn -pl yudao-module-pay/yudao-module-pay-server -am test -Dtest=StripePayClientTest,PayStripeNotifyControllerTest`
  → **19 条全绿**（StripePayClientTest 11 / PayStripeNotifyControllerTest 8）
- `node scripts/fake-stripe/drive.mjs` → 11 步全通过（无失败项）
- 网关签名投递（错误签名 401 / 正确签名 200）

未执行（不写"应该没问题"）：

- `pnpm test:changed` / `pnpm test:pr` 未跑（本次只动 trade / pay 两个 Java 模块与本地脚本）
- PC 门户、小程序界面未点（API 层验证）
- `ReconcileJob` 未跑（要等 02:30，无触发端点）
- 真实 Stripe 沙箱未接（无账号，全程用存根）

## 7. 测试数据与环境改动

- `pay_app` `app_fake_stripe_1`、`pay_channel` `ch_fake_stripe_1`：联调用，跑完已删；
  重新插入用 `scripts/fake-stripe/seed.sql`
- `infra_config.billing.enabled`：临时 `true`，联调结束已恢复 `false`
- `pay_order.body` 默认值：**保留**（缺陷修复，见 3.5；DDL 源文件同改）
- `normal member`（id=2）名下 2026-11-27 的实测订单 / 订阅 / 权益：保留，
  订阅已软删以恢复「无生效订阅」的起跑状态
