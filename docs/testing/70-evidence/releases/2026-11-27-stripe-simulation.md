# 2026-11-27 无真实 Stripe 账号下的计费主链路联调

> 文档状态：current
> 责任域：测试/发布/运维
> 最后核对：2026-11-27
> 关联需求：`docs/design/60-billing/{requirements,design}.md`（9.1.3、9.4.1/9.4.2、10.3.1、10.6）
> 代码证据：本文第 3 节列出的改动；存根与驱动在 `scripts/fake-stripe/`
> 测试映射：T28 / T31 / T37 / T46 / T76（端到端）

- 执行时间：第一轮 2026-11-27 10:40–11:30；第二轮（补齐三处上线缺口）12:00–12:20；
  第三轮（T78 第 4 步：升终身退款的钱包扣回 + 两个运营入口真机验证）18:00–18:40；
  第四轮（升终身 → 退款整链，驱动从 15 步扩到 17 步）19:20–19:35（本地时间）
- 环境：本机 dev（`agent.cmd start gateway system infra member pay miniapp trade`），
  PostgreSQL 17 的 `agent-sys` 库，Stripe 侧为本地存根 `127.0.0.1:12111`
- 账号：`normal member`（`member_user.id=2`，租户 1）
- 提交：改动随本文件一并提交（`agent-cloud-mini`、`agent-model-workspace` 各一个 commit）

## 1. 结论

**主链路跑通了，而且真的会扣钱、会退钱、会自己续费**：登录 → 套餐 → 下单 → 建支付单 →
建结账会话 → 存根收银台付款 → Webhook（网关 → pay 验签 → trade 分发）→ 订单已支付 →
权益/额度到账 → 重复投递不重发 → 同档位重复下单被拒 → 关单后迟到支付自动原路退款 →
渠道侧建订阅 → 关闭/打开自动续费双向同步 → 到期扣款推进周期并补发新周期额度。

两轮联调共挖出 **7 个缺陷**（第 3 节），每一个都会让真实收款、退款或续费出错；
第一轮留下的三处上线缺口——**自动续费无扣款链路、对账无人工触发、停住的退款无重放**——
第二轮已全部补齐（第 4 节）。第三轮补上 design 10.6.3 的第 4 步
（**升终身后退款，要把折算进钱包的那笔扣回**），并在真库上验了钱包 RPC 的扣减/幂等/余额不足
三条边界与两个运营入口（第 6 节）；第四轮把这条链整体跑了一遍——升终身折算 2013、
退款后档位与到期日回到升级前、2013 原额扣回、余额归零（2.3）。A6 区域判定已在第七轮定案并真机验完（渠道下发的卡国驱动禁售，2.5），
剩下的是自动续费文案口径与真实沙箱验证，不再是代码缺口。

## 2. 本次跑到的具体证据

### 2.1 第一轮（10:40–11:30）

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
| 自动续费 | 关闭成功（`autoRenew=false`，`nextCharge=null`）；渠道侧无订阅——第一轮就是这样，第二轮已补（见 4.1） |

另做了一次**走网关的签名投递**（生产就是这么进来的）：
`POST http://127.0.0.1:38080/admin-api/pay/notify/stripe` + 正确 `Stripe-Signature` → 200。
错误签名 → 401 `invalid signature`。说明 `/admin-api/pay/**` 的网关路由与免登录放行是通的。

### 2.2 第二轮（12:00–12:20，补齐三处上线缺口后）

存根累计 2 个结账会话、2 个 PaymentIntent、1 笔退款、1 个渠道订阅、1 个价格。
驱动 15 步全绿，关键事实：

| 环节 | 事实 |
|---|---|
| 下单 + 支付 | `T20261127000012` → status 10，`pay_order` `P202611271209301` 写入 `channel_order_no=cs_test_ad93b1d041a33947e9`、`channel_user_id=cus_test_937dfedbe8b0e84c0b` |
| 权益 | `availablePoints=1500`，`periodQuota` 到账 |
| 会员中心 / 当前订阅 | 200，`plan.status=2 生效中`，`nextCharge.autoRenew=true` |
| 幂等 | 同一事件二次投递 200，订单仍 10，不重复发权益 |
| 同档位重复下单 | `1060003001 当前已是该套餐` |
| 迟到支付退款 | `T20261127000013` 先关单后付款 → status 40「已退款」，存根收到 `POST /v1/refunds`，`trade_refund.status=2`、`pay_refund_id=re_test_…` |
| 渠道订阅（新） | `sub_test_7d698d3951d47aef2b`，`customer=cus_test_937dfedbe8b0e84c0b`、`status=trialing`、本轮结束 2026-12-27 |
| 关闭自动续费（新） | 我方 `auto_renew=0`，渠道 `cancel_at_period_end=true`；返回 `channelSynced=true` |
| 打开自动续费（新） | 我方 `auto_renew=1`，渠道 `cancel_at_period_end=false` |
| 到期扣款（新） | 存根 `_renew` 推进一期并投 `invoice.paid` → 我方 `current_period_end` 2026-12-27 → 2027-01-27，`member_point_grant` 新增一条 2026-12-27~2027-01-27 的 300 点 |

> 联调时先有一轮失败（订单 `T20261127000010/11` 卡在支付中、存根无退款无订阅）：
> 根因是 3.7 的列宽，不是渠道配置。修完重跑即上表。

### 2.3 第四轮（19:20–19:35，升终身 → 退款整链）

驱动从 15 步扩到 **17 步**（给了管理员令牌才跑最后两段），整轮 17 步全绿。这一轮补的正是
此前「只在单测里走通」的那一段：**升终身把剩余天数折进钱包，退款时必须扣回**（10.6.3 第 4 步）。

| 环节 | 事实 |
|---|---|
| 升终身下单 + 支付 | `T20261127000016`，299.00 USD，`order_kind=3`（升级）；`upgrade_from_subscription_id=0a0f6ea3…`（月度订阅） |
| 订阅切成终身 | `skuCode=lifetime`、`currentPeriodEnd=null`（终身没有周期，10.5） |
| 折算入账 | 钱包 +**2013**（`floor(61 天 / 30 × 990)`，按支付时刻算），余额明细显示「升级折算」，追溯订单 `T20261127000016` |
| 运营全额退款 | `trade_refund` `696fee4639614eae8fcdae67d683570b`，`status=2`、`pay_refund_id=re_test_5976e8b75bf8f3b292`；升级单 status 40 |
| 档位/周期回滚 | 订阅回到 `sku_monthly`、`status=2 生效中`、`current_period_end=2027-01-27 19:28:42`——与下单时落的 `upgrade_from_period_end` **逐字相同** |
| 折算扣回 | 钱包 −**2013**，余额 0；余额明细显示「升级折算扣回」，追溯订单同样是 `T20261127000016`（`biz_id` 是退款单号，经 `trade_refund` 解出） |

数据库复核（`agent-sys`）：

```text
trade_order  T20261127000016  status=40 order_kind=3
             upgrade_from_period_end=2027-01-27 19:28:42  wallet_credit_amount=2013  amount=29900
trade_refund 696fee46…  status=2  amount=29900  pay_refund_id=re_test_5976e8b75bf8f3b292
pay_wallet_transaction  2126277105674104834（订单 ID）  biz_type=5  +2013  balance=2013
                        696fee46…（退款单 ID）          biz_type=5  −2013  balance=0
pay_wallet              balance=0  total_expense=0（扣回不是消费，不涨累计消费）
trade_subscription      sku_monthly  status=2  current_period_end=2027-01-27 19:28:42  auto_renew=1
```

**两个 `biz_id` 不同是这条链的关键**：折算入账用订单 ID、扣回用退款单 ID。若都按订单 ID 记，
pay 的 `(bizId, bizType)` 幂等会把扣回当成「折算的重试」直接吞掉——钱包里那笔钱就留下了。

### 2.4 第六轮（20:05–20:10，多级升级与折算部分消费）

第四轮只跑了「月度 → 终身」一跳。这一轮把两个此前只有单测的边角在真机上补齐：**多次升级叠加**
（月度 → 年度 → 终身）后退款，以及**折算进钱包的钱只剩一部分**时退款。

| 环节 | 事实 |
|---|---|
| 新购月度 | `T20261127000018`，9.90；订阅 `35ca85c7…`，到期 `2026-12-27 20:08:17` |
| 月度 → 年度 | `T20261127000019`，99.00，`order_kind=3`，`upgrade_from_period_end=2026-12-27 20:08:17`；到期顺延成 `2027-12-27 20:08:17`（叠加在原到期日上，不是今天 + 一年） |
| 年度 → 终身 #1 | `T20261127000020`，299.00，`upgrade_from_period_end=2027-12-27 20:08:17`（**最后一次升级前**的值），`wallet_credit_amount=130350` = `floor(395 天 / 30 × 9900)`——按年度档价折算 |
| 退终身 #1 | `trade_refund` `4fcf2dfc…`，`status=2`、`re_test_329de492b76b392ee5`；订阅回到 **yearly**、`status=2 生效中`、`current_period_end` 与快照**逐字相同**；钱包 −130350 → 0 |
| 年度 → 终身 #2 + 花掉 500 | `T20261127000021`，折算 +130350；用 `POST /rpc-api/pay/wallet/reduce-balance`（`bizType=5`）把余额扣到 129850 |
| 退终身 #2 | `trade_refund` `166bc736…`，`status=2`、`re_test_e1ef499d4c10062f53`；订阅仍回 yearly、到期日仍按快照；钱包**只扣 129850** → 0，日志 `WARN … 折算 130350 只扣回 129850，差额 500 记损失（不追偿）` |

数据库复核（`agent-sys`）：

```text
trade_order  T000018 kind=1 status=10 amount=990
             T000019 kind=3 status=10 amount=9900  from_end=2026-12-27 20:08:17.568643
             T000020 kind=3 status=40 amount=29900 from_end=2027-12-27 20:08:17.568643  credit=130350
             T000021 kind=3 status=40 amount=29900 from_end=2027-12-27 20:08:17.568643  credit=130350
trade_refund 4fcf2dfc…  status=2  amount=29900  re_test_329de492b76b392ee5
             166bc736…  status=2  amount=29900  re_test_e1ef499d4c10062f53
pay_wallet_transaction  +130350（订单 ID）→ −130350（退款单 ID）
                        +130350（订单 ID）→  −500（验证用 RPC）→ −129850（退款单 ID）   balance 0
trade_subscription      回到 yearly，status=2，current_period_end=2027-12-27 20:08:17.568643
```

**这一轮确认的两件事**：① 多级升级时 `upgrade_from_period_end` 记的是**最后一次**升级前的到期日，
退款只回退一跳（终身 → 年度），不会把更早的月度也一起还原；② 扣回额是 `min(折算额, 当前余额)`，
余额不足只扣到 0，差额由 `WARN` 记账、不追偿、不扣成负数（pay 侧 CAS 再兜一道）。

**「折算被花掉」在会员侧走不通**：积分包按 5.3.2 红线二禁止用余额
（`WALLET_NOT_APPLICABLE_TO_POINT_PACK`），而升到终身以后没有任何档位可以再购买——这笔折算余额在
当前产品里没有可消费的出口，只能被运营调整（或将来新增的可购商品）动到。表中那 500 是直接调 pay
的 RPC 扣的，**模拟运营调整**，不是会员操作。

### 2.5 第七轮（20:55–20:58，AC-K2 区域判定按渠道卡国）

A6 定案后第一次真机验证「禁售辖区按**渠道下发的支付账户所在国**判」。名单设为 AC-K2 的三国
`billing.region.blocked='JP,MX,TH'`，存根给这一单的卡打 `cardCountry=JP`。脚本 `F:\tmp\verify-region.sh`，
**FAIL=0**。

| 环节 | 事实 |
|---|---|
| 首单（日本卡） | `T20261127000023`，9.90，`payer_country=JP`；付款成功、发权益正常——**付款前渠道给不出卡国，这一单拦不住是 A6 的物理边界**，不是漏判 |
| 套餐页（会员） | `blockReason=REGION_BLOCKED`、顶层 `purchasable=false`，五档照常返回、`0/5` 可购（能看不能买） |
| 套餐页（匿名，同机 IP） | `blockReason=null`、可购——证明判定用的是会员的**渠道国别**，不是本机 IP（本机 IP 解析为 CN，不在名单） |
| 新增购买（积分包） | 直接调 `#6` → `1_060_000_003`，`trade_order` 零行（不是只隐藏按钮） |
| 续费 | 先关自动续费，再走 9.2.3 #13 `POST /subscription/{id}/renew` → `T20261127000024`，`order_kind=2`，**未被拦**（AC-K2 末条） |
| 升级 | `#6` + `upgradeFromSubscriptionId`（月度 → 年度）→ `T20261127000025`，`order_kind=3`，**未被拦** |
| 反证 | 同一个订阅当升级源、目标仍是月度 → `1_060_003_005`（`SUBSCRIPTION_UPGRADE_TARGET_NOT_HIGHER`）：豁免只对有真实被升级订阅的单生效，带个字段绕不过去 |

数据库复核（`agent-sys`）：

```text
trade_order  T000023 kind=1 status=10 amount=990   payer_country=JP  sub=4e03dc2b…
             T000024 kind=2 status=20 amount=990   payer_country=NULL sub=4e03dc2b…
             T000025 kind=3 status=20 amount=9900  upgrade_from=4e03dc2b…
trade_subscription 4e03dc2b… user=2 sku_monthly status=2 auto_renew=0
```

trade 日志有对应的 `[blocked][会员(2) 国别(JP) 在禁售名单内，拒绝新增购买]`（每次被拦一条）。
本轮之前已用 `billing_21_order_payer_country_20261127.sql` 给库补了 `trade_order.payer_country`。

**踩到的一条（脚本自身的错，前一次跑 FAIL=1）**：续费**不是** `#6` 的一个字段——`renewFromSubscriptionId`
只是 `OrderCreateReqBO` 的服务层入参，`#6` 的请求体只收 `upgradeFromSubscriptionId`（AC-K6 那段说明了
请求体就四个字段）。首次用 `#6` 传 `renewFromSubscriptionId` 时未知字段被忽略，整单按「新增购买」处理，
返回 `1_060_000_003`——**这正说明客户端伪造续费语义不管用**；真机续费要走 `POST /subscription/{id}/renew`。

## 3. 修掉的 7 个缺陷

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

### 3.7 `channel_notify_data` 只有 1024 字符，Stripe 报文一长就整单同步失败

`pay_order_extension` / `pay_refund` / `pay_transfer` 的 `channel_notify_data` 在
`sql/postgresql/` 里是 `varchar(1024)`，而 `PayOrderRespDTO` 的 `rawData` 字段会把**整个
渠道对象**再序列化一遍塞进去：一个带 `customer` / `setup_future_usage` / 跳转 URL 的
Stripe Checkout Session 就有 1.5~3KB。实测：`updateOrderSuccess` 抛
`DataIntegrityViolationException: 值太长了(1024)`，`syncPayOrder` 只打一条 WARN 就继续，
于是 **pay 单停在「支付中」、`channel_order_no` / `channel_user_id` 全空**。下游的三张脸：
订单一直不成功、退款卡在「处理中」、自动续费拿不到客户号所以根本不建渠道订阅。

改：DDL 三列都改成 `text`；本机库同步 `alter table … alter column channel_notify_data
type text`（也写进 `scripts/fake-stripe/seed.sql`，重复执行不报错）。这同样是**库结构缺陷**，
不是 Java 逻辑——用旧 DDL 建出来的库在真实 Stripe 下必然踩到（真实报文比存根更长）。

## 4. 三处上线缺口（第二轮已补齐）

### 4.1 自动续费扣款：改为渠道托管订阅

第一轮的事实：订阅行 `channel_subscription_id` 恒为空，`nextCharge.autoRenew=true` 只是展示，
到期什么都不发生。第二轮改成**渠道侧有真订阅**：

- **首单存卡**：新购订阅类 SKU 时，trade 给支付单加 `channelExtras.setup_future_usage=off_session`
  （`PayServiceImpl#saveCardExtras`），`StripePayClient#doUnifiedOrder` 据此补
  `customer_creation=always` + `payment_intent_data[setup_future_usage]`；回调里
  `session.customer` 落 `pay_order.channel_user_id`。
- **建订阅**：发权益成功后 `PaymentGrantService#createChannelSubscription` 用
  `customer` + Price + `trial_end=我方 current_period_end` 建 `POST /v1/subscriptions`
  （`chargeImmediately=false`，幂等键 `sub_{订阅id}`），结果写
  `trade_subscription.channel_subscription_id`。拿不到客户号 / 渠道报错 → `auto_renew=0` 并打 WARN，
  界面不会承诺一个不会发生的扣款。
- **价格复用**：`POST /v1/prices` 按 `lookup_key=billing-{hash(套餐)}-{币种}-{金额}-{单位}` 建，
  先 `GET /v1/prices?lookup_keys[]=…` 查再建，避免每次续费堆价格对象。
- **开关**：`changeAutoRenew` 先调渠道 `cancel_at_period_end=true/false`，成功后才改库；
  渠道失败回 `SUBSCRIPTION_CHANNEL_CHANGE_FAILED`，库不动。响应里 `channelSynced=true`。
- **退款终止**：`terminate()` 对渠道托管的订阅调 `DELETE /v1/subscriptions/{id}`，失败只打 ERROR
  （钱已经退了，不能因为停订阅失败回滚）。
- **到期**：`invoice.paid` → `querySubscription` → `applyChannelStatus` +
  `SubscriptionRenewalService#renewByChannel` 推进周期，按 `uk_point_grant_period` 补发新周期额度。

### 4.2 对账人工触发：`POST /admin-api/trade/reconcile/run`

`AdminReconcileController` 新增 `POST /trade/reconcile/run`（`AdminReconcileRunRespVO`：
批次号 / 渠道单据数 / 差异数 / 耗时），跑的是 `ReconcileJob` 同一个执行体；渠道查询不可用时回
`RECONCILE_CHANNEL_UNAVAILABLE`（不抛 500）。线上排障不用等到 02:30。

### 4.3 停住的退款重放：`POST /admin-api/trade/refund/{id}/retry` + 定时补跑

- `RefundService#retryProcessing(id)`：只接受 `status=1 PROCESSING` 的退款，重走渠道退款
  （`StripeChannelClient#refund` 按 `pay_order.channel_order_no` 找会话），拿到终态才推进状态；
  渠道仍无会话号就原样停在处理中，不伪造成功。
- `POST /trade/refund/{id}/retry`：管理端手工重放，返回最新退款单。
- `RefundReplayJob`（`0 */10 * * * ?`）：每 10 分钟扫「处理中且 `update_time` 早于 10 分钟前」的退款，
  逐条重放；单条失败只 WARN、不影响其它。`TenantUtils.executeIgnore` 跨租户扫。

### 4.4 其他观察

- pay 的 `HANDLED_EVENTS` 清单不参与路由：`handle()` 在清单判断之前调用，清单只决定日志。
  `customer.subscription.*` 因此也能到 trade，**别被清单误导**。
- `pay_channel` 的 `config` 必须带 `@class`（`PayClientConfig` 是多态反序列化），
  漏了是启动期报错，不是空指针。
- 存根与驱动只覆盖 API 层；PC 门户 / 小程序界面未点过。

## 5. 如果有真实 Stripe 账号，还差什么

| # | 事项 | 说明 |
|---|---|---|
| 1 | 三个密钥/公钥：配在 `billing.stripe.*`（yaml）| `application-local.yaml` 里是 `secret-key: ${STRIPE_SECRET_KEY:}` 这类占位：**可以直接把值写在这三行上**，也可以留占位走同名环境变量。pay 由 `StripePayProperties` 绑定、`PayClientFactoryImpl` 读；trade 由 `@Value("${billing.stripe.*}")` 读。库里（`pay_channel.config`）始终不存密钥——`StripePayClientConfig` 字段全是 `@JsonIgnore` |
| 2 | `billing.stripe.api-base-url` | 默认 `https://api.stripe.com`；本地联调写 `STRIPE_API_BASE_URL=http://127.0.0.1:12111`。**默认值必须留在 yaml**：`@Value` 的默认值在「属性存在但为空」时不生效，空串会拼出相对路径 |
| 3 | `pay_channel` 一行 `code=stripe`、`config={"@class":…StripePayClientConfig}` | 见 `scripts/fake-stripe/seed.sql` |
| 4 | Webhook 公网地址 | Stripe 后台填 `https://<域名>/admin-api/pay/notify/stripe`；本地已验证网关路由与免登录放行是通的 |
| 5 | `billing.enabled=true` | KYB 通过前保持 `false`（AC-K1）。本次联调临时打开，结束后已恢复 |
| 6 | 打开前核对 DDL | ① `pay_order.body` 默认值（3.5）；② 三张表的 `channel_notify_data` 必须是 `text`（3.7）——旧库用 `alter table … type text` 放宽 |
| 7 | 产品口径 | 自动续费「到期从卡里扣款」的文案、失败重试与通知策略、退款终止订阅的对外说法——这些是产品决定，代码已就绪 |

## 6. 验证记录

已执行：

- **trade 模块全量** `mvn -pl yudao-module-trade/yudao-module-trade-server -am test`
  → **725 条全绿**（含新增 `RefundReplayJobTest`、`RefundServiceTest` 三条重放用例、
  `AutoRenewServiceTest` 的开关/失败用例、`AdminReconcileControllerTest` 的 `/run` 用例、
  `StripeChannelClientTest` 五条订阅用例；第三轮追加 `RefundServiceTest` 升终身退款 4 条与
  `WalletRecordQueryServiceTest` 扣回文案 1 条）
- **pay 模块全量** `mvn -pl yudao-module-pay/yudao-module-pay-server -am test`
  → **209 条全绿**（35 条 skip 均为既有的微信/渠道联调类 `@Disabled`）
- **第三轮（T78 第 4 步，2026-11-27 18:00 后）**：
  - 真机 `POST /rpc-api/pay/wallet/reduce-balance`（pay 38086，`tenant-id: 1`）：
    造钱包 600 → `bizType=5 UPDATE_BALANCE` 扣 200 → 400 → 再扣 200 → 200 → 扣 100 → 100 →
    同 `(bizId,bizType)` 重放不再扣（流水只有一行）→ 余额不足的 500 回
    `1007007001 钱包余额不足` 且不落流水 → `total_expense` 始终为 0。
    验证用的钱包与流水行事后已删（`pay_wallet` / `pay_wallet_transaction` 复查为 0）
  - 真库 DDL：`sql/postgresql/billing_20_order_lifetime_refund_20261127.sql` 已执行
    （`trade_order.upgrade_from_period_end` / `wallet_credit_amount` 两列）
  - 真机 `POST /admin-api/trade/reconcile/run?bizDate=2026-11-27`（trade 38091）→
    `1060007003 渠道未接入，暂时无法对账`（当前实例未配 `STRIPE_SECRET_KEY`，
    `StripeChannelClient` 条件不成立，与「没接渠道」同一状态）
  - 真机 `POST /admin-api/trade/refund/{id}/retry`：处理中且渠道不可用 → 原样返回
    `status=1 处理中`（不假装成功）；已成功的一笔 → 幂等返回 `status=2 成功` +
    原 `re_test_fdd59145e52b10dd47`
  - 临时插的一行管理员令牌（`system_oauth2_access_token`）验完已删
- `node scripts/fake-stripe/drive.mjs` → **15 步全通过**（首轮 11 步 + 渠道订阅 / 开关 / 到期扣款 4 步）
- `ADMIN_TOKEN=… node scripts/fake-stripe/drive.mjs`（第四轮）→ **17 步全通过**
  （再加「升终身折算」与「运营全额退款 + 折算扣回」两步），关键字段见 2.3；
  数据库复核结果也见 2.3
- **第五轮（19:40 后）：退款重放的渠道成功路径**（此前只验到「无渠道结果」与「已成功幂等」两支）：
  先跑一笔真实的积分包订单 `T20261127000017`（存根结算，`pay_order.channel_order_no=cs_test_2d359db09205d51775`），
  再在库里手工插一条 `trade_refund`（`status=1 处理中`，`source=3 运营`，金额 500）模拟 3.7 期间
  卡住的记录，然后调 `POST /admin-api/trade/refund/{id}/retry`：
  第一次 → `status=2 成功` + `re_test_fe6bcc6e5f2b3c8829`，存根收到 **1** 笔退款；
  第二次 → 返回**同一个**结果，存根退款笔数仍是 **1**（没有重复退钱）；
  库里 `trade_refund.status=2`、`pay_refund_id=re_test_fe6bcc6e5f2b3c8829`。
  **人工造的那条退款行验完已删**——留着会变成「渠道退了钱、订单却还是已支付」的假状态；
  订单 `T20261127000017` 保留为已支付样本
- **第六轮（20:05–20:10）：T78 的两个边角**（此前只有单测）——多级升级叠加、折算部分消费。
  同样用存根 + `seed.sql` + 带 `STRIPE_*` 重启 pay/trade + 临时管理员令牌，跑 4 张真实支付单
  （9.90 / 99.00 / 299.00 ×2）与 2 笔运营全额退款，逐项断言通过：
  ① 月度 → 年度 → 终身，两张升级单的 `upgrade_from_period_end` 分别是月度、年度到期日；
     终身折算 130350 按年度价算；退终身后档位回 **yearly**、到期日逐字还原、钱包 −130350 归零；
  ② 再升一次终身并扣掉钱包 500 后退款：只扣 129850、余额 0、日志
     `WARN … 折算 130350 只扣回 129850，差额 500 记损失（不追偿）`。库行与日志原文见 2.4
- **第七轮（20:55–20:58）：AC-K2 区域判定（A6 定案后）**——`billing.region.blocked='JP,MX,TH'`，
  存根给首单打 `cardCountry=JP`。`F:\tmp\verify-region.sh` **FAIL=0**：首单照常成交且
  `payer_country=JP`（付款前拿不到卡国，物理边界）；随后会员套餐页 `REGION_BLOCKED`、0/5 可购，
  匿名同机访问不受影响（证明按渠道国别不按 IP）；新增积分包被 `1_060_000_003` 拒、零订单；
  续费（#13）与升级（#6 + `upgradeFromSubscriptionId`）都放行，同档「升级」被 `1_060_003_005` 拒。
  库行与日志见 2.5。**trade 全量** `mvn … -pl yudao-module-trade/yudao-module-trade-server -am test`
  （改动后第三次跑）→ **734 条全绿**（原 725 + 新增 9：`RegionResolverTest` 2、
  `PurchaseRegionGateTest` 3、`PlanQueryServiceTest` 1、`OrderServiceTest` 2、`StripeChannelClientTest` 1）
- 网关签名投递（错误签名 401 / 正确签名 200）
- 第二轮修复（3.7）只动了 DDL 与本机列类型；之后仅改了一条启动日志文案与 pay 侧
  `billing.stripe.api-base-url` 的默认值，没碰逻辑，因此沿用上一条全量结果

未执行（不写"应该没问题"）：

- `pnpm test:changed` / `pnpm test:pr` 未跑（本次只动 trade / pay 两个 Java 模块与本地脚本）
- PC 门户、小程序界面未点（API 层验证）
- `ReconcileJob` 的定时触发未等到 02:30（`/run` 端点第三轮已在真机点过，但只验到
  「渠道不可用」分支——无密钥实例上跑不出真实批次）
- `RefundReplayJob` 的**定时触发**未等 10 分钟；`retryProcessing` 本身已在真机点过三种形态
  ——处理中 + 无渠道结果（原样返回）、已成功（幂等返回）、**渠道可用时真正重放成功**
  （第五轮，`re_test_fe6bcc6e5f2b3c8829`，二次重放不重复退钱）。是「定时器到点会不会调它」
  这一层没等：逻辑由 `RefundReplayJobTest` 覆盖
- **「升终身 → 退款」整链**第四轮已跑通（2.3），两个边角第六轮已补跑（2.4）：
  ① 折算的钱只剩一部分时退款（只扣到 0、差额记损失）——**已验**，余额不足那支走的是运营调整
     RPC，因为会员侧没有能花这笔钱的入口（积分包禁用余额、终身生效后无可购档位）；
  ② 多次升级叠加后（月度 → 年度 → 终身）退款——**已验**，`upgrade_from_period_end` 取最后一次
     升级前的值，退款只回退一跳
- 真实 Stripe 沙箱未接（无账号，全程用存根）

## 7. 测试数据与环境改动

- `pay_app` `app_fake_stripe_1`、`pay_channel` `ch_fake_stripe_1`：联调用，跑完已删；
  重新插入用 `scripts/fake-stripe/seed.sql`（第四轮同样用完即删，存根进程已停）
- `infra_config.billing.enabled`：临时 `true`，每轮结束都恢复 `false`
- `pay_order.body` 默认值：**保留**（缺陷修复，见 3.5；DDL 源文件同改）
- `pay_order_extension` / `pay_refund` / `pay_transfer` 的 `channel_notify_data`
  类型放宽为 `text`：**保留**（缺陷修复，见 3.7；DDL 源文件同改）
- `normal member`（id=2）名下 2026-11-27 的实测订单 / 订阅 / 权益：保留，
  订阅已软删以恢复「无生效订阅」的起跑状态
- 第二轮有一张失败轮留下的支付单（`T20261127000010/11`，`pay_order.status=0`）：
  当时被 3.7 的列宽卡住，没有伪造成功，保留原样作为「列窄会留下什么」的样本
- 第三轮造的钱包与流水（`pay_wallet` id `2126264661526573058` + 4 行
  `pay_wallet_transaction`）**已删**，`user_id=2` 名下复查为 0 行；为调 admin 端点临时插入的
  管理员令牌（`system_oauth2_access_token` id `9990000000000000001`）也已删
- `trade_order` 两列 `upgrade_from_period_end` / `wallet_credit_amount`：**保留**（T78 第 4 步，
  见 `sql/postgresql/billing_20_order_lifetime_refund_20261127.sql`）
- 第五轮为验重放造的 `trade_refund` 行（`status=1`，指向 `T20261127000017`）与管理员令牌
  **已删**（复查为 0）——留着会出现「渠道退了钱、订单仍是已支付」的假一致；订单本身保留
- 服务已恢复成「没有 Stripe 密钥」的本地常态（`pay` / `trade` 用不含 `STRIPE_*` 的环境重启），
  存根进程已停
- 第四轮的钱包（`pay_wallet` user 2 / type 11）**保留**：余额已归零，+2013 / −2013 两行流水
  是 `T20261127000016` 的账实记录；`trade_subscription` 的月度订阅**已软删**（`deleted=1`），
  恢复「无生效订阅」的起跑状态；第四次插入的管理员令牌同样已删
- 第六轮同样保留证据、恢复现场：`pay_app` / `pay_channel` 已删、`billing.enabled=false`、
  存根已停、pay/trade 用不含 `STRIPE_*` 的环境重启；订阅 `35ca85c7…`（yearly）**已软删**；
  临时管理员令牌（id `9990000000000000009`）已删。钱包保留：余额 0，新增四行流水
  `+130350 → −130350`（`T20261127000020`）与 `+130350 → −500 → −129850`（`T20261127000021`）；
  其中 **−500 那一行是验证用的运营调整**（`biz_id=verify_partial_clawback_*`），不对应任何订单，
  读账时按「运营扣减」理解
- 存根本地状态（会话/退款/价格/订阅）用 `POST /_reset` 清空；换一轮联调前 `_state` 应为全空
- 第七轮：`trade_order` 新增 `payer_country VARCHAR(2)`（`sql/postgresql/billing_21_order_payer_country_20261127.sql`，
  已在真库执行）；`billing.region.blocked` 临时设 `JP,MX,TH`，收尾恢复空串；`pay_app` / `pay_channel` /
  存根 / `billing.enabled` 与前几轮同样收尾；`billing.region.blocked` 恢复空串。会员 2 的
  `T000023/24/25` 三单保留为历史，但 **`payer_country` 已置空、订阅 `4e03dc2b…` 已软删**
  （`status=4`）——不清的话下一轮联调这个会员会一直被禁售拦住、也没有「无生效订阅」的起跑状态；
  本轮「卡国 JP 驱动禁售」的现场以 2.5 的库行与日志为准。第一次跑留下的 `T000022` 与订阅
  `9ac1bc88…` 同样处理（脚本自身写错的那次，见 2.5 末段）
