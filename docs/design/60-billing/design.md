# 商业化域技术设计（套餐 / 积分 / 订单 / 支付 / 订阅 / 权益 / 对账）

> 文档状态：draft
> 责任域：产品与架构
> 最后核对：2026-11-26
> 关联需求：BILL-001 ～ BILL-030
> 代码证据：`agent-cloud-mini/yudao-module-pay`、`agent-cloud-mini/yudao-module-member`、`agent-cloud-mini/yudao-module-miniapp`、`agent-cloud-mini/yudao-gateway`、`agent-hlw-web/apps/pc/src/modules`、`agent-sys-web/src/views`
> 测试映射：待补（第 15 章给出分层与用例清单，第 17 章给出交付切片与用例的对应关系，套件尚未创建）

## 0. 一页纸结论

**要做的事**：在现有 yudao 微服务上从零补一条「套餐 → 订单 → 支付 → 订阅 → 权益 → 对账」的商业链路。客户端补 5 个会员页面（套餐与定价、购买与支付、积分与额度、会员中心、订单），服务端新建 1 个 `trade-server` 并扩 4 个已有模块，运营后台补 5 处界面（其中 1 处是复用既有配置页、只加数据）。

**九个关键结论**（前六条是架构决策，后三条是 2026-11-24 产品确认后新增的）：

| # | 结论 | 一句话理由 |
|---|---|---|
| 1 | 新建 `trade-server`，商品 / 订单 / 订阅放它，支付单仍留 `pay-server` | 网关已把 `/admin-api/trade/**` 路由到 `grayLb://trade-server`，注册服务名即生效；`PayOrderDO` 是「一笔支付」不是「一笔业务订单」 |
| 2 | 权益状态以**我方**为权威，渠道状态只作输入 | 渠道状态数量与命名都不同，且各有缺格（Stripe 无「已过期」、Waffo 无「续费失败」），照抄必然少一个对外状态 |
| 3 | 积分用「批次 + 流水 + 余额冗余」三件套，余额不实时求和 | 余额要随时可见（不能每次全表求和），每笔变动要可追溯到来源（不能只有余额） |
| 4 | 多币种价格独立成表，按「档位 + 币种」建唯一索引 | 一个档位要挂多个币种静态价且能按币种单独调价；塞进 SKU 一列就退回单币种 |
| 5 | 定时任务用 `@Scheduled`，能惰性过期的不用调度器 | 未部署 XXL-Job；`@Scheduled` 只在单实例正确，本期单实例可接受，多实例必须切回 |
| 6 | Webhook 幂等 = 事件表唯一索引 + 状态回查 | 渠道会重复投递且乱序，内存去重扛不住重启，按到达顺序推断必错 |
| 7 | **升级 = 叠加购买，不按比例补差** | 产品口径：升级就是再买一个套餐，原套餐剩余时长顺延到新周期之后；我方不再依赖渠道的 proration，只在一处（升到终身）做折算 |
| 8 | 拒付按滚动窗口计数，超阈值只触发「限制新增购买」，**不封号** | 拒付由持卡人发起，卡被盗刷时会员是受害者；自动封号不可逆，且已有权益是付过钱的 |
| 9 | 全部计费开关落 `infra_config`，复用运维后台既有的「参数配置」页 | 已有表、已有接口、已有界面，新增一张配置表只是重复实现 |

**工作量分布（本设计最需要提前说清的一条）**：订阅线（周期扣款、失败重试、降级、取消）与运营后台是两整块从零新建的能力，**不是「加个开关」**。核实现状：`pay` 模块 `subscription` / `recurring` 零命中，`PayChannelEnum` 只有微信与支付宝，`MemberPointRecordController` 只有 `GET /page`，对账全仓零命中。

**本设计不能解决的问题**：境外主体、KYB、固定 HTTPS 域名三项外部前置未就绪（需求文档 7.4）。没有它们，写出来的支付代码只能对着 Mock 跑。

## 1. 文档元信息

| 项 | 值 |
|---|---|
| 文档状态 | `draft` —— 方案已完成，产品侧 6 项已确认（见 [decisions.md](decisions.md)），剩余取值未定项见第 16 章，未进入开发 |
| 责任域 | 产品与架构（`documentation-maintenance.md` §4 封闭集合内的登记值） |
| 最后核对 | 2026-11-24（对照代码与运行配置完成核对，逐条证据见第 3 章） |
| 关联需求 | `BILL-001` ～ `BILL-030`，本文自定义编号，把设计决策钉到稳定 ID 上，清单见 4.1 |
| 代码证据 | 第 3 章与第 7 章逐条给出文件路径 |
| 测试映射 | 待补。第 15 章给出分层与用例清单，测试套件尚未创建 |

**为什么本文另立 `BILL-` 前缀**：`docs/design` 的编号空间按领域划分（`PRD-` / `AUTH-` / `AI-` / `ARC-` …），商业化是本期新增的领域，没有可复用的前缀。`BILL-` 已登记进 `docs/design/README.md` §6 与 `scripts/quality/docs-check.mjs` 的 `KNOWN_PREFIXES`，`collectRequirementHeadings` 的正则同步扩展。

**编号用途与边界**：`BILL-*` 描述**设计决策**，不是需求。需求编号在 [requirements.md](requirements.md)（`REQ-01` ～ `REQ-63`），验收编号是 `AC-*`。三套编号不互相替代：

- `AC-*` 说「用户看到什么」，改它要动需求文档；
- `REQ-*` 说「为什么要有这条」，是需求归属；
- `BILL-*` 说「怎么实现」，改它只动本文。

**本文的写法约束**：

1. **不抄验收条文**。引用一律写「见 AC-K10」，不复述条款内容——复述会形成第二份真相，改了一处忘另一处。
2. **不发明需求**。设计过程中发现需求没写清的地方，写进 [ambiguities.md](../90-governance/ambiguities.md) 并在正文标「待澄清，见 ambiguities #N」，不自行补规则。
3. **现状断言必带路径**。凡说「现在没有 X」「现在是 Y」，同一行或相邻行给出文件路径。

## 2. 背景与目标

### 2.1 背景

hlw-web 已有完整的「内容生产」链路（五门排盘 → AI 解读 → 存档 → 导出），但「内容变现」链路完全不存在：没有套餐、没有订单、没有支付、没有额度计量。现有的「积分」「等级」两个字段只用于展示，不参与任何判定。

需求文档 1.2 已逐项核实这个缺口。本节不重复，只补一件需求文档没写的事：**为什么这次要动服务端结构，而不是在 `miniapp` 模块里加几个接口。**

答案是三个约束同时成立：

1. **订单与订阅要跨端复用**（PC 门户、将来的 H5 / 小程序），不能挂在 `miniapp` 这个「小程序业务」模块下——那个模块的名字与它的职责会立刻不一致。
2. **支付单必须与业务订单分离**。`PayOrderDO` 表达的是「一次向渠道发起的收款」，业务订单表达的是「一次购买行为及其权益」。合并会让退款、拒付、对账全部落错层（详见 5.1）。
3. **网关已经预留了 `trade-server` 路由**，见 3.4。

### 2.2 目标

**服务端目标**：

| # | 目标 | 判据 |
|---|---|---|
| S1 | 商品、价格、权益模板可配置，新增档位不发版 | 新增一个档位只写数据，不改 Java |
| S2 | 一次支付确认后 1 分钟内权益到账 | 见 AC-E3；发放走事件驱动 + 同步补偿 |
| S3 | 订阅周期扣款、失败降级、取消三段可用 | 见 AC-F4 / F10 / F11；渠道托管扣款，我方维护状态副本 |
| S4 | 任何额度 / 积分变化都能定位到来源 | 见 AC-I4；流水表外键到订单、订阅周期或运营操作 |
| S5 | 渠道可替换：换渠道只换适配层 | 见 AC-K18；业务语义不出现渠道字段名 |
| S6 | 每日对账自动跑，差异有界面可处理 | 见 AC-I2 / I8 |

**客户端目标**：

| # | 目标 | 判据 |
|---|---|---|
| C1 | 五个页面全部可用，无占位、无死链 | 见 AC-A1、2.2 的商业入口必须可达 |
| C2 | 任何消耗动作前，用户能看到「这次花多少、我还剩多少」 | 见 AC-B1 / C2 |
| C3 | 拦截提示区分「权益不足」与「额度不足」，出口不同 | 见 AC-C7 / C8 |
| C4 | 支付后回到原会话，上下文不丢 | 见 AC-E7 |
| C5 | 游客登录后回到原频道页，盘面与输入不丢 | 见 AC-E8 |
| C6 | 移动端可用的布局（≥360px 不横向滚动） | 见第 11 章 |

### 2.3 非目标

与需求文档第 4 章一致，不重复。设计层面额外声明三条：

1. **不做通用电商**。没有购物车、没有多商品合并下单、没有优惠券引擎、没有发票。`trade` 这个命名只是沿用 yudao 的路由前缀习惯。
2. **不做多渠道并行收单**。本期只实现 Stripe 适配层；Waffo 的约束写进接口形状（幂等键 32 字符、Webhook 固定响应体），但不实现。
3. **不做实时报表**。成功指标（需求 1.5）只要求事件被记录、口径可算（AC-I7），报表界面后补。

## 3. 现状核对表

本节是全文的事实基础。**每条都带文件路径**，读者可逐条复核。凡「零命中」类结论，核对方式写在同一行。

### 3.1 十项必查

| # | 检查项 | 实测结论 | 证据 |
|---|---|---|---|
| 1 | 新表是否需登记 `yudao.tenant.ignore-tables` | **看基类，不看表名**。继承 `TenantBaseDO` 的表自动带租户过滤、不需要登记；继承 `BaseDO` 且表里**没有** `tenant_id` 列的表必须登记，否则拦截器拼 `tenant_id = ?` 直接报「列不存在」 | `agent-cloud-mini/yudao-framework/yudao-spring-boot-starter-biz-tenant/src/main/java/cn/iocoder/yudao/framework/tenant/core/db/TenantDatabaseInterceptor.java`（`computeIgnoreTable`：`TenantBaseDO` 子类不忽略；找不到 `TableInfo` 的表直接忽略） |
| 2 | 零小数币种 | 现有 `price` 一律按「分」存（`Integer`），**没有币种列、没有小数位概念**。JPY 收 500 日元传 `amount=500`，若照抄「分」的口径会差 100 倍 | `agent-cloud-mini/yudao-module-pay/yudao-module-pay-server/src/main/java/cn/iocoder/yudao/module/pay/dal/dataobject/order/PayOrderDO.java`（`private Integer price;`，无 currency 字段）；`grep -rn currency yudao-module-pay` 零命中 |
| 3 | `xxl-job` 是否可用 | **不可用**。`enabled: false`，`admin.addresses` 指向 `127.0.0.1:9090` 但该端口无监听，`services.conf` 无 9090 条目。可用的是 `@EnableScheduling` + `@Scheduled`（`SystemServerApplication`、`agent-platform` 的 `EngineConfiguration` 已开启，`RedisPendingMessageResendJob`、`FileCleanupJob` 已在跑） | `agent-cloud-mini/yudao-module-infra/yudao-module-infra-server/src/main/resources/application-local.yaml:100-104`；`agent-cloud-mini/yudao-module-system/yudao-module-system-server/src/main/java/cn/iocoder/yudao/module/system/SystemServerApplication.java`；`agent-platform/agent-api/src/main/java/com/agent/api/file/FileCleanupJob.java` |
| 4 | `trade-server` 路由是否存在 | **路由已配，服务不存在**。`/admin-api/trade/**` 与 `/app-api/trade/**` 已指向 `grayLb://trade-server`；`yudao-module-trade` 目录不存在 | `agent-cloud-mini/yudao-gateway/src/main/resources/application.yaml`（trade-admin-api / trade-app-api 两条）；`ls agent-cloud-mini` 无 `yudao-module-trade` |
| 5 | `pay` 服务是否默认启动 | **不启动**。`services.conf` 里 `pay` 标记为 `opt`；端口 38086 | `agent-model-workspace/scripts/services.conf` 的 `pay` 行：第 6 个字段为 `opt` |
| 6 | 两套 Jackson | HTTP 层是 Jackson 3（`tools.jackson`），文档域是 Jackson 2（`com.fasterxml`）。VO 里声明 Jackson 2 的 `JsonNode` 会 500，用 `Object` 接 | `agent-cloud-mini/yudao-module-miniapp/yudao-module-miniapp-server/src/main/java/cn/iocoder/yudao/module/miniapp/document/content/InsightPromptBuilder.java`（`com.fasterxml.jackson.databind.JsonNode`）；`.../service/archive/ArchiveAdminExportTaskService.java:151`（`tools.jackson.core.type.TypeReference`） |
| 7 | 导出当前是否免费 | **完全免费，无档位判定**。导出接口只校验登录与档案归属，不查任何权益 | `agent-cloud-mini/yudao-module-miniapp/yudao-module-miniapp-server/src/main/java/cn/iocoder/yudao/module/miniapp/document/controller/app/AppDocumentController.java`（`/miniapp/document/export`、`/archive/export-zip`、`/archive/export-xlsx`，无权益校验） |
| 8 | `MemberPointBizTypeEnum` 现有取值 | `SIGN(1)` / `ADMIN(2)` / `ORDER_USE(11)` / `ORDER_USE_CANCEL(12)` / `ORDER_USE_CANCEL_ITEM(13)` / `ORDER_GIVE(21)` / `ORDER_GIVE_CANCEL(22)` / `ORDER_GIVE_CANCEL_ITEM(23)`。**没有「套餐周期发放」「购买积分」「运营补发」** | `agent-cloud-mini/yudao-module-member/yudao-module-member-api/src/main/java/cn/iocoder/yudao/module/member/enums/point/MemberPointBizTypeEnum.java` |
| 9 | 上游 `trade` 表结构是否可用 | **不可直接引**。`TradeOrderDO` 53 字段含 `receiverName` / `logisticsNo` / `pickUpStoreId`；`TradeOrderStatusEnum` 有 `UNDELIVERED` / `DELIVERED`；`ProductSkuDO` 无币种 | `example/yudao-cloud/yudao-module-mall/yudao-module-trade-api/src/main/java/cn/iocoder/yudao/module/trade/enums/ErrorCodeConstants.java`（段号 1_011）与同模块 `dal/dataobject/order/TradeOrderDO.java` |
| 10 | 前端模块是否需改 `index.ts` | **不需要**。`import.meta.glob('./*/manifest.ts')` 自动聚合，新增 `modules/<domain>/manifest.ts` 即被发现 | `agent-hlw-web/apps/pc/src/modules/index.ts:12` |

### 3.2 支付底子的实测结论

| 结论 | 证据 | 对本设计的影响 |
|---|---|---|
| 只认微信与支付宝 | `PayChannelEnum`：`WX_*` 六种、`ALIPAY_*` 六种、`MOCK`、`WALLET` | 需新增 `STRIPE` 渠道码 + `StripePayClient` |
| 没有订阅 | `grep -rli subscription yudao-module-pay` 零命中 | 订阅状态机、周期表、重试降级全部新建 |
| 没有周期计费 | `grep -rli recurring yudao-module-pay` 零命中 | 周期表与周期推进逻辑全部新建 |
| 没有币种 | `PayOrderDO` 无 `currency` | 支付单需加币种（最小改动），业务订单自带币种 |
| 支付单状态只有四个 | `PayOrderStatusEnum`：`WAITING(0)` / `SUCCESS(10)` / `REFUND(20)` / `CLOSED(30)` | 业务订单状态独立建（五个），不复用这四个 |
| 退款状态只有三个 | `PayRefundStatusEnum`：`WAITING(0)` / `SUCCESS(10)` / `FAILURE(20)` | 拒付与退款在业务侧要能区分（AC-K8），需在业务退款单上加 `source` |
| 通知重试机制已有 | `pay_notify_task`（`PayNotifyTaskDO`：`status` / `nextNotifyTime` / `notifyTimes` / `maxNotifyTimes` / `notifyUrl`）+ `PayNotifyJob` | 出站通知复用；**入站**（渠道 → 我方）幂等需自建 |
| 钱包可复用为「账户余额」 | `pay_wallet`（`user_id` / `user_type` / `balance` / `freeze_price`）+ `PayWalletTransactionDO` | 负向补差转余额直接用它（AC-K15），不新建 |

### 3.3 会员与档案侧的实测结论

| 结论 | 证据 | 影响 |
|---|---|---|
| 会员积分只有流水与冗余余额 | `MemberPointRecordDO`（`member_point_record`：`user_id` / `biz_id` / `biz_type` / `title` / `description` / `point` / `total_point`）+ `MemberUserDO.point` | 可直接作为「流水表」，但**没有批次与有效期**，需新增批次表 |
| 积分只有读接口 | `MemberPointRecordController` 仅 `@GetMapping("/page")`；app 端 `AppMemberPointRecordController` 同样只有 `@GetMapping("/page")` | 补发积分的写接口与表单要从零建（AC-I8） |
| 会员表有 email | `MemberUserDO.email` | 到期邮件可直接发，不需新字段 |
| 会员表无时区 | `grep -rn timezone yudao-module-member` 零命中 | AC-C1 要求「按会员账户时区的自然日重置」，本期按 UTC 兜底，时区字段列入待确认 |
| 会员表带租户 | `MemberUserDO extends TenantBaseDO` | 新表若挂 `user_id` 且要跨租户读，需显式设计；见 8.1 的租户处理 |
| 档案表带 `user_id` | `ArchiveProfileDO`（`archive_record`） | 档案上限（AC-C9）可按 `user_id` 计数，不需新表 |
| 会话过期不用调度器 | `InsightSessionStore`：`TTL = Duration.ofHours(2)`，读时按 `expire_time` 过滤 | 这是「能惰性过期就别上调度器」的现成先例，本设计照此办理 |

### 3.4 网关与部署侧的实测结论

| 结论 | 证据 | 影响 |
|---|---|---|
| trade 路由已就绪 | 见 3.1 第 4 项 | 新建 `trade-server` 后注册服务名即可，网关零改动 |
| pay 路由已就绪 | `/admin-api/pay/**`、`/app-api/pay/**` → `grayLb://pay-server` | 支付单接口沿用 |
| pay 服务名已在 knife4j 聚合里 | `yudao-gateway/.../application.yaml` 的 `knife4j.gateway.routes` 有 `pay-server`，`trade-server` 也在列 | 新建服务后文档聚合自动生效 |
| 渠道回调地址可配 | `application-local.yaml`：`order-notify-url` / `refund-notify-url` / `transfer-notify-url` 三个键，当前指向 natapp 临时域名 | 生产必须换成固定 HTTPS 域名（需求 7.4 第 3 项） |
| 回调路径在 `/admin-api/pay/notify/**` 下 | `PayNotifyController`：`@RequestMapping("/pay/notify")` + `POST /order/{channelId}`、`/refund/{channelId}` | Stripe 的 Webhook 端点按同一形态新增，不改既有路径 |

### 3.5 前端侧的实测结论

| 结论 | 证据 | 影响 |
|---|---|---|
| 模块自动发现 | `modules/index.ts` 用 `import.meta.glob('./*/manifest.ts', { eager: true })` | 新增 5 个模块目录即可，不动 `index.ts` |
| 现有模块 | `modules/` 下 `account` / `bazi` / `daliuren` / `home` / `liuyao` / `qimen` / `settings` / `site` / `ziwei` | 商业化模块与它们同级 |
| 路由由清单驱动 + 后端菜单授权 | `router/index.ts` 的 `WHITE_LIST = ['Login','SocialCallback','Share']`，其余经 `resolveModules` 按菜单过滤 | 新模块的 `accessCode` 必须与后端菜单 code 对齐，否则路由不装配 |
| 登录续跑机制已存在 | `auth/action-gate.ts`：`AUTH_ACTION_STORAGE_KEY = 'hlw.auth.pending-action.v1'`，存 `path` / `module` / `insightDepth` / `createdAt`，`MAX_AGE_MS = 10min`，用 `sessionStorage` | AC-E8 的「登录后回到原入口」可复用该机制；但**盘面不在其中**，需扩展（见 6.3） |
| AI 启动意图是一次性 token | `ai/ai-start-intent.ts`：`hlw.ai-start-intent.v1`，10 分钟有效，消费后清除 | AC-E7 的「支付后回到原会话」可复用；购买流程不能清掉它 |
| HTTP 客户端有两套 | `session.ts` 的 `appHttp`（yudao 网关 + 租户头 + CSRF）与 `ai/api.ts` 里手写的 `fetch`（agent-platform 原生流） | 商业化接口全部走 `appHttp`；只有 SSE 走裸 `fetch` |
| 分享能力已存在且对全体登录会员开放 | `apps/pc/src/archive/share.ts` 调 `/miniapp/share/create`；后端 `AppShareController`（`@RequestMapping("/miniapp/share")`）提供 `create` / `revoke` / `list` / `view` | AC-A11 的「分享」维度有真实落点；免费档开放（BILL-027）意味着**当前行为不变**，只是把判定接上以便将来关 |
| 会员中心当前是占位 | `modules/site` 与门户「更多」菜单里的「套餐」「订阅与账单」为置灰项 | 本期要替换为真实入口（需求 2.2 第 6 条） |
| 运营后台页面清单 | `agent-sys-web/src/views/pay/`：`app` / `cashier` / `demo` / `notify` / `order` / `refund` / `transfer` / `wallet`；`views/member/`：`config` / `group` / `level` / `point` / `signin` / `tag` / `user` | 查单改 `pay/order`，退款改 `pay/refund`，补发积分新建，对账新建 |
| 运营后台接口层同构 | `agent-sys-web/src/api/pay/` 与 `views/pay/` 一一对应 | 新增页面按同一结构补 `api/<domain>/index.ts` |
## 4. 需求映射表

本节把需求文档的 **94 条验收**逐条落到本设计的实现位置上。**不合并同类项**——合并会让「这一条到底实现了没有」无法回答。

三列的含义：

- **覆盖状态**：`已覆盖`（本设计给出实现方案）/ `本期不做`（需求文档第 4 章已排除）/ `待澄清`（需求本身有歧义，见 ambiguities）。**94 条里没有一条是「本期不做」**——第 4 章的 19 项范围外内容不在验收清单里，所以不会出现。
- **落点**：`S` 服务端 / `C` 客户端 / `S+C` 两端 / `O` 运营后台。
- **实现要点**：具体到表、接口、组件或流程，不是复述验收条文。

### 4.1 设计决策编号（`BILL-*`）

本节列本文自定义的 30 条设计决策。其中 `BILL-025` ～ `BILL-030` 是 2026-11-24 产品确认后新增的，确认过程见 [decisions.md](decisions.md)。它们用独立编号而不是散在正文里，是为了让「这个决定在哪」可被引用、可被追踪——后面各章一律写「见 BILL-0NN」。

#### BILL-001 新建 `yudao-module-trade`

承载商品、价格、订单、订阅、权益五个域。理由与备选见 5.1，包结构见 6.2.1，部署见 7.1。

#### BILL-002 支付单与业务订单分离

支付单留在 `pay-server`，业务订单在 `trade-server`，两者通过 `trade_order.pay_order_id` / `pay_order.merchant_order_id` 双向可查。合并会让退款、拒付、对账全部落错层。见 5.1、8.1.5。

#### BILL-003 权益状态以我方为权威

`trade_subscription.status` 存五个对外语义；渠道原始状态只写入 `channel_status` 副本列，仅供排障。理由见 5.2，映射见 8.1.6 与 9.3。

#### BILL-004 积分三层模型

批次 `member_point_grant` + 流水 `member_point_record` + 余额冗余 `member_user.point`。理由与备选见 5.3，表结构见 8.1.7 / 8.1.8。

#### BILL-005 额度扣减写两段

`reserve()` 预扣 → 产出成功 `commit()` / 失败 `release()`。这是 AC-C5「只有成功产出才扣减」在并发下的唯一正确实现。见 6.4、10.2。

#### BILL-006 多币种价格独立成表

`trade_price`，唯一索引 `(sku_id, currency)`。理由与备选见 5.4，表结构见 8.1.3。

#### BILL-007 金额存最小单位整数

`bigint` + 独立 `currency` 列；零小数币种由 `CurrencyScale` 统一换算，`* 100` 只允许出现在那一个类里。见 5.4、8.4。

#### BILL-008 定时任务用 `@Scheduled`

单实例约束；能惰性过期的（订单超时、日额度重置）不用调度器。理由与备选见 5.5，任务清单见 7.1.1。

#### BILL-009 Webhook 幂等用事件表唯一索引

`trade_channel_event` 的 `(channel_code, event_id)` 唯一索引 + 处理前回查渠道。理由与备选见 5.6，处理顺序见 9.4.1。

#### BILL-010 渠道适配层只暴露我方语义

接口 `BillingChannelClient`，入参出参里不出现 `skuId` / `entitlement` / `userId`。见 6.2.2、9.1.5。

#### BILL-011 客户端六层分层

路由 → 容器组件 → 展示组件 → hooks → api → 类型，依赖只允许向下。见 6.3.1。

#### BILL-012 五个模块各自独立清单

`modules/<domain>/manifest.ts`，由 `import.meta.glob` 自动聚合，不改 `modules/index.ts` 与 `router/index.ts`。见 6.3.2、7.2。

#### BILL-013 登录续跑扩展盘面载荷

`auth/action-gate.ts` 的 `PendingAuthAction` 新增 `pendingChart`，承载盘面快照与表单字段。见 9.5.5。

#### BILL-014 支付后回原会话

`ai/ai-start-intent.ts` 新增 `purchaseReturn`，购买流程不清该 token。见 9.5.5。

#### BILL-015 拦截判定收敛到一处

`BillingGateService.check(action)` 返回唯一原因码；先判权益、后判额度，判定只读。见 6.2.2、9.3.5。

#### BILL-016 运营后台落在 `agent-sys-web`

AC-I8 的四项能力（查单 / 退款 / 补发积分 / 对账）的接口在 `trade-server` 的 admin 侧，页面在 `agent-sys-web`。**第五项（风控处置，BILL-028）是 2026-11-24 新增的**，它不属于 AC-I8 的四项，但同样落在 `agent-sys-web`。见 7.1.2、7.3。

#### BILL-017 新建会员通知表

`member_notice`（会员维度 + 已读 + 去重键 + 字符串主键 + 五列审计字段），不复用公告表 `system_notice`，也不复用通用通知表 `system_notify_message`——两者的理由逐条见 8.1.13。见 8.1.13。

#### BILL-018 对账两表且只标记不改单

`trade_reconcile_batch` + `trade_reconcile_diff`；差异是给人看的线索，不是自动修复的输入。见 8.1.14、10.7。

#### BILL-019 错误码 `1_060_xxx_xxx` 段

每条错误码必须同时给出「前端展示文案」与「用户可执行动作」。见 9.3。

#### BILL-020 幂等键统一 32 字符

按 Waffo 更严的口径；格式 `billing:{action}:{uuid-hex-12}`；客户端生成、服务端校验。见 9.1.4。

#### BILL-021 商品与权益是数据

`trade_sku` + `trade_entitlement_template`，新增档位只写数据不发版。见 8.1.2、8.1.4。

#### BILL-022 档案上限实时计数

复用现有 `GET /app-api/miniapp/archive/count`（`ArchiveService.countArchives`，`profileMapper.selectCountByUserId`），删除即释放，不建计数表。见 6.2.2、10.8。

#### BILL-023 退款与拒付共用一张表

`trade_refund`，用 `source` 区分 `APPLY` / `DISPUTE` / `OPS` / `AUTO_UNGRANTED`。见 8.1.10、10.6。

#### BILL-024 指标只记录不建报表

五个成功指标由 `trade_gate_trace` / `trade_entitlement_log` / `trade_subscription` 三表覆盖，不另建统计表。见 11.4。

#### BILL-025 升级 = 叠加购买，不做按比例补差

升级的语义是「再买一个套餐」，不是「把原套餐按剩余时间折价换新」。原套餐的剩余时长不折成钱，而是**顺延到新套餐之后**：新到期时间 = 原到期时间 + 新周期长度，权益立即切到新档位。唯一需要折算的场景是升到终身（终身没有周期可顺延），此时原套餐剩余时长按天折算为钱包余额，复用 AC-K15 的既有机制。

**额度按整周期重发、旧额度作废**（AC-F7，2026-11-24 产品确认）：升级支付成功当刻，新档位按整周期发放周期额度、有效期至顺延后的到期时间；原档位本周期的剩余额度同时作废，不结转、不折算。这样用户付款后立刻看到额度变大，不用等到顺延后的到期日——否则「叠加」会变成「钱先付、货后到」。代价是当期用掉的旧额度不补，这一点必须写在确认页与权益说明里。

本条与需求条文已一致：AC-F7 / AC-K13 / AC-K15 / 5.1 第 13 条 / 5.3.5 已于 2026-11-24 按叠加口径改写，16.4 的偏差记录随之清零。见 5.7、10.5。

#### BILL-026 主动中断默认不扣，扣减能力保留

AC-C5 末条要求「中断时的扣减规则在权益说明中写明」。本期规则是**不扣**（`release()` 全额退回），但 `commit` 分支保留并由配置项 `billing.interrupt.charge.enabled` 控制，默认 `false`。改成 `true` 即切换为「已产出即扣」，不改代码。见 8.5、10.2。

#### BILL-027 免费档可分享，且与导出分开判定

分享对免费档开放（默认 `value=1`），导出仍是付费权益。两者的 `EntitlementType` 不同（5 分享 / 4 导出），判定互不影响。

**判定点必须真的接上**：分享不是新功能，它已经存在——`agent-cloud-mini/.../document/controller/app/AppShareController.java` 的 `@RequestMapping("/miniapp/share")` 提供 `create` / `revoke` / `list` / `view`，前端在 `agent-hlw-web/apps/pc/src/archive/share.ts` 调用。设计只在 `create` 上接入 `check(SHARE)`，`revoke` / `list` / `view` **不接**——撤销自己的分享、看自己的分享列表、看别人的分享链接，这三件事都不该因为档位被拦。

**为什么「默认放行也要接判定」**：如果只在配置为「关闭」时才加代码，那么配置项就是一个不生效的开关。接上判定后，`billing.share.free=false` 才会真的拦住免费档——这才符合 AC-A11「分享能力是明确的档位差异项」。见 8.1.4、4.2 AC-A11、7.1.2。

#### BILL-028 拒付按滚动窗口计数，处置只限制新增购买

`trade_refund` 中 `source=DISPUTE` 的记录按会员做滚动窗口计数（日 / 周两个窗口），超过阈值触发**限制新增购买**，不封号、不下架已有权益。阈值与窗口长度全部走配置。处置有到期时间与人工解除入口。见 8.1.17、10.9。

#### BILL-029 计费配置集中落 `infra_config`

不新建配置表。复用 `infra_config` + `ConfigApi` + 运维后台既有的「参数配置」页（`agent-sys-web/src/views/infra/config/`），计费配置统一用 `billing.` 前缀作为分类。代价是 `ConfigServiceImpl.getConfigByKey` 当前**没有缓存**（每次调用一次 SQL），因此 `trade-server` 侧要加一层本地缓存 + 运营改配置后广播失效。见 8.5、11.2。

#### BILL-030 拦截留痕保留一年，可配

`trade_gate_trace` 默认保留 365 天，由 `billing.gate_trace.retain.days` 控制；到期搬到同构的 `trade_gate_trace_archive`，不直接 `DELETE`——AC-I7 的年度指标要跨年对比，一年就删会让第二年永远缺一半。归档表按 `billing.gate_trace.archive.retain.days`（默认 1095）再物理删除。见 8.1.16、8.1.20、11.4。

### 4.2 A 组：套餐与定价（11 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-A1 套餐页完整呈现全部在售档位 | 已覆盖 | S+C | `GET /app-api/trade/plan/list` 一次返回五类商品（免费/月/年/终身/积分包）及其权益清单；页面无占位分支 |
| AC-A2 套餐权益对比可一眼看出差异 | 已覆盖 | S+C | 权益模板 `trade_entitlement_template` 定义五个对比维度（周期额度/追问轮数/档案上限/导出/分享），接口返回结构化数组，前端渲染表格 |
| AC-A3 币种按多币种建模，按渠道能力降级 | 已覆盖 | S+C | `trade_price` 多行；`GET /plan/list?currency=` 返回可用币种集；前端按集合大小决定是否渲染切换器 |
| AC-A4 当前档位在套餐页被明确标出 | 已覆盖 | S+C | `plan/list` 顶层带 `currentSkuCode`（**与 9.2.3 契约同名字段**，不是 `currentSkuId`）；前端按 `skuCode` 比对渲染「当前套餐」与续费/升级/降级入口 |
| AC-A5 终身会员不再被引导重复购买 | 已覆盖 | S+C | 服务端在 `plan/list` 返回 `ownedLifetime=true`；前端把订阅与终身档标记「已拥有」并禁用下单 |
| AC-A6 价格调整只影响新订单 | 已覆盖 | S | 订单自带快照四件套：`currency` / `amount` / `price_version` / `period_type`+`period_count`（8.1.5）；订阅落 `trade_subscription.price_version`。调价只改 `trade_price`，不写回存量订单与订阅 |
| AC-A7 定价信息与实际扣款一致 | 已覆盖 | S+C | 币种在下单时写入 `trade_order.currency` 并锁定；支付页只读该值，无切换入口 |
| AC-A8 导出作为付费权益 | 已覆盖 | S+C | `BillingGateService.check(EXPORT)`；`AppDocumentController` 的三个导出入口前置该判定；前端入口可见但点击弹升级引导 |
| AC-A9 导出权益不回收已导出的文件 | 已覆盖 | S | 文件产物表 `document_generated_file` 与权益解耦，降级不动文件；无删除或失效动作 |
| AC-A10 渠道币种能力变化不影响存量 | 已覆盖 | S | `trade_price` 加 `enabled` 列；集合变化只翻 `enabled`，不删行；订单/订阅的币种来自快照，不受影响 |
| AC-A11 对比表每个维度都有真实规则 | 已覆盖 | S+C | 五个维度各自有服务端判定：周期额度→`BillingGateService`、追问轮数→`insight_session.round_count` 计数（**8.1.15(2)**，按会话计，会话过期即归零）、档案上限→实时计数（**全门类合计**，AMB-313 已确认）、导出→权益判定、分享→权益判定（**免费档默认开放**，BILL-027）；对比表由同一份模板数据渲染 |

### 4.3 B 组：积分（7 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-B1 积分余额随时可见 | 已覆盖 | S+C | `GET /app-api/trade/balance` 一次返回「可用积分 / 冻结积分 / 本周期剩余额度」；顶部余额条订阅该接口 |
| AC-B2 积分变动有完整明细 | 已覆盖 | S+C | `member_point_record` 已有字段够用（时间/正负/变动后余额/标题/描述/`biz_id`）；`biz_id` 可点跳订单或会话 |
| AC-B3 积分来源必须可区分 | 已覆盖 | S | 扩展 `MemberPointBizTypeEnum`：新增 `PLAN_GRANT`(31) / `PACK_PURCHASE`(32) / `OPS_GRANT`(33) 及对应冲正类型；`title` 由枚举生成 |
| AC-B4 两类积分的有效期规则 | 已覆盖 | S | 批次表 `member_point_grant.expire_time`：周期发放填周期结束时间，购买/补发为 `NULL`；扣减按批次到期时间升序先进先出 |
| AC-B5 积分明细只读 | 已覆盖 | S+C | 无写接口暴露给会员端；明细页无编辑控件；运营侧只有「补发」这一个新增动作 |
| AC-B6 余额不足就地给差额与出口 | 已覆盖 | S+C | **差额由服务端编进 `errorMessage`**：`BillingGateService.blocked` 算出 `required` / `available`，`TradeEntitlementApiImpl.blockedMessage()` 编成「本次需要 X 积分，你还差 Y 积分」（**没有 `shortfall` 字段**——它只在这句话里存在，`required - available` 在服务端算一次）。前端 `billing/quota-shortfall.ts` 按 `code=1_060_004_001` 接管，`billing/quota-shortfall.vue` 挂在 `App.vue` 上渲染差额 + 两个出口（购买积分包 / 升级套餐，分别带 `focus=point_pack` / `focus=upgrade` 落到 `/plans` 的不同卡片）。**第三条「关闭后输入与上下文不丢」**由 `ai/gate-recovery.ts` 实现：撤掉本轮空占位、把刚发的输入放回输入框、更早的对话原样保留。五个术数页共用同一份（同一处改五遍曾出过缺陷） |
| AC-B7 冻结积分单列展示 | 已覆盖 | S+C | 批次状态 `FROZEN`；余额接口返回 `frozenPoints`；明细标状态与关联订单 |

### 4.4 C 组：额度与扣减（9 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-C1 免费额度按自然日重置 | 已覆盖 | S | 免费档额度按 `date_key`（UTC 日）在 `member_quota_daily` 记一行，读时若 `date_key != 今日` 视为已重置，不跑定时任务 |
| AC-C2 每个动作的计量口径固定且公开 | 已覆盖 | S+C | `trade_entitlement_template` 存每个动作的消耗值；`GET /entitlement/spec` 公开该表；扣减代码读同一张表。**前端出口是 `/points` 的「权益说明」表**（`modules/points/ui/components/entitlement-spec.vue`）：五行动作各显示 `costLabel` 与 `valueLabel`，表格下方渲染 `interruptPolicy.label`——三处文案全部取服务端字段，前端不拼数字（否则配置一改就与扣减分叉） |
| AC-C3 扣减顺序固定 | 已覆盖 | S | `BillingLedgerService.consume()` 内部顺序：周期额度 → 购买积分；顺序硬编码在一处，不配置 |
| AC-C4 高价动作执行前二次确认 | **未覆盖（无触发条件）** | C | 条文的前提是「某动作的消耗高于一次普通解读」。当前种子数据里 `trade_entitlement_template.cost` 只有 INSIGHT 一列为 1，其余四列全是 0，**不存在任何 `cost > 1` 的动作**，二次确认框永远不会触发。原写「`useBillingConfirm()` 在 `cost > threshold` 时先弹」是**不存在的实现**（全仓无该 hook、无该文案）。不补的理由：造一个永远不出现的确认框等于给自己加一条无人走的分支（CLAUDE.md §7 第 3、5 条）。**将来真正出现高价动作时**（如批量导出、超长追问把 `cost` 配成 >1）再补，落点应是「`/points` 的权益说明已经告诉用户单价」+ 入口处按 `#3` 的 `cost` 比对阈值弹一次；阈值本身也需要产品给数，见 16.1 A1 |
| AC-C5 只有成功产出才扣减 | 已覆盖 | S | 两段式：`reserve()` 占位 → 产出成功 `commit()` / 失败 `release()`；`release` 写一条 `RESERVE_RELEASE` 流水。**主动中断默认走 `release` 全额退回**，`commit` 分支由 `billing.interrupt.charge.enabled` 控制（BILL-026） |
| AC-C6 额度耗尽不阻断已有内容 | 已覆盖 | S+C | 拦截只作用于「新增生成」入口；读接口不经过 `BillingGateService` |
| AC-C7 导出按档位放行，不重复扣积分 | 已覆盖 | S+C | 导出走权益判定（`EXPORT`），不走额度；两种拦截的 `reasonCode` 不同 |
| AC-C8 拦截原因唯一、可区分、无副作用 | 已覆盖 | S | `BillingGateService.check()` 先判权益后判额度，只返回一个 `reasonCode`；判定为只读，不写任何流水；每次拦截写 `trade_gate_trace`（按类型分列） |
| AC-C9 存档按档位放行并计入计量 | 已覆盖 | S+C | 存档前 `check(ARCHIVE)`；上限复用现有 `GET /miniapp/archive/count`（`ArchiveService.countArchives`，BILL-022）；**上限按 `user_id` 合计、不分门类**（2026-11-24 已确认）；达上限返回 `1_060_004_003` + 当前上限与升级后上限 |

### 4.5 D 组：订单（7 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-D1 下单生成唯一可查的订单 | 已覆盖 | S+C | `POST /app-api/trade/order` 返回 `orderNo`（雪花或 `日期+序列`）；同时返回价格明细供确认页渲染 |
| AC-D2 订单状态清晰且互斥 | 已覆盖 | S+C | `trade_order.status`：`UNPAID(0)` / `PAID(10)` / `CANCELED(20)` / `CLOSED(30)` / `REFUNDED(40)`；「部分已退」是 `refund_amount` 字段而非状态 |
| AC-D3 待支付订单超时自动关闭 | 已覆盖 | S | `expire_time = 创建 + 23h`；读时惰性关单 + `@Scheduled` 每小时兜底扫描（BILL-008）；渠道先判失败则以渠道为准 |
| AC-D4 重复提交不产生重复扣款 | 已覆盖 | S | 下单幂等键 `(user_id, sku_id, idempotency_key)`；同一业务订单复用同一 `merchant_order_id` 去重支付单 |
| AC-D5 会员可主动取消待支付订单 | 已覆盖 | S+C | `POST /order/{no}/cancel`；已发起渠道支付的，等渠道回调到账后自动发起退款 |
| AC-D6 订单列表可筛选可追溯 | 已覆盖 | S+C | `GET /order/page` 支持 `timeRange` / `type` / `status`；详情含支付渠道、支付时间、关联权益、开票（固定「不支持」） |
| AC-D7 订单与权益一一对应 | 已覆盖 | S | `trade_entitlement_log.order_id` 非空；反向从 `order` 详情聚合出权益发放清单 |

### 4.6 E 组：支付（8 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-E1 套餐页到支付完成路径短 | 已覆盖 | C | 套餐页「购买」直接 `POST /order` 并跳支付页（1 跳）；会话失效时 `action-gate` 记住目标页与订单号 |
| AC-E2 支付成功以渠道确认为准 | 已覆盖 | S+C | 浏览器回跳只展示「确认中」，权益发放只由 Webhook（或主动回查）触发；`trade_order.status` 的 `PAID` 迁移只有一条路径 |
| AC-E3 权益到账时延有上限 | 已覆盖 | S | Webhook 处理内同步发放（不排队），P99 目标 < 5s；`trade_entitlement_log` 记录 `channel_confirmed_at` 与 `granted_at` 两端时间 |
| AC-E4 支付失败或取消可安全重试 | 已覆盖 | S+C | 失败后订单回 `UNPAID`；重试用同一 `orderNo` 重新发起支付，不新建订单 |
| AC-E5 支付进行中不可重复发起 | 已覆盖 | S+C | 存在 `WAITING` 支付单时 `POST /order/{no}/pay` 返回既有支付单；前端按钮置 loading |
| AC-E6 只展示当前区域可用的支付方式 | 已覆盖 | S+C | `GET /pay-method/list?currency=` 由适配层向渠道实时查询（Stripe Payment Methods API）；前端不写死列表 |
| AC-E7 转化后回到原会话，上下文不丢 | 已覆盖 | C | `ai-start-intent` 增加 `purchaseReturn` 载荷（会话 ID + 未发送草稿）；购买链路不清该 token，回跳后消费 |
| AC-E8 游客登录后回到原入口且原输入不丢 | 已覆盖 | C | 扩展 `action-gate` 的 `PendingAuthAction` 增加 `pendingChart`（盘面快照 + 表单字段）；登录重载后按它复原 |

### 4.7 F 组：权益生效与到期（11 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-F1 开通即生效 | 已覆盖 | S+C | Webhook → `grant()` 写批次 + 更新 `trade_subscription` → 前端收到 SSE 或轮询到 `PAID` 即刷新余额 |
| AC-F2 到期降级不损伤已有内容 | 已覆盖 | S | 降级只改 `trade_subscription.status=EXPIRED`；不触碰 `archive_record` / `document_generated_file` / 分享链接 |
| AC-F3 到期前有续费提示 | 已覆盖 | S+C | `@Scheduled` 每日扫 `current_period_end BETWEEN now AND now+7d`，写 `member_notice` + 发邮件；`member_notice` 唯一键防重复打扰 |
| AC-F4 关闭自动续费不影响当前周期 | 已覆盖 | S+C | `POST /subscription/{id}/auto-renew` 只改 `auto_renew=false`，不改 `current_period_end`；同时调渠道关闭自动扣款 |
| AC-F5 重新订阅立即恢复 | 已覆盖 | S | 新订阅新建一行，`user_id` 不变，档案与会话按 `user_id` 关联，天然连续 |
| AC-F6 终身权益不因任何到期事件失效 | 已覆盖 | S | 终身档写 `trade_subscription.period_type=LIFETIME` 且 `current_period_end=NULL`；到期扫描按 `current_period_end IS NOT NULL` 过滤 |
| AC-F7 升级立即切档，计费周期顺延 | 已覆盖 | S+C | `POST /subscription/{id}/upgrade`：新建一笔**新档位的订单**，支付成功后权益立即切档，`current_period_end` = 原到期时间 + 新周期长度（叠加，BILL-025）；**新档位周期额度在支付当刻按整周期发放，原周期剩余额度作废**（与换档同一事务）。确认页并排展示「本次支付金额 / 原到期时间 / 顺延后到期时间」，不展示补差（补差恒为 0） |
| AC-F8 降级在下一周期生效 | 已覆盖 | S+C | 写 `pending_sku_id` + `pending_effective_at`；周期切换时生效，确认页展示生效日 |
| AC-F9 订阅订单退款后订阅立即终止 | 已覆盖 | S | 退款结论为终止时置 `status=CANCELED` + `cancel_reason=REFUND_TERMINATED`；发 `member_notice` |
| AC-F10 自动续费扣款失败有明确处置路径 | 已覆盖 | S+C+O | 渠道失败事件 → `status=PAST_DUE` + 立即停权益 + 通知（含更新支付方式入口）；会员中心展示「续费失败」；重试成功回 `ACTIVE` |
| AC-F11 到期前可手动续费同一档位 | 已覆盖 | S+C | `POST /subscription/{id}/renew` 校验 `sku_id` 相同且未到期，`current_period_end += 1 周期`（**不是 `expire_time`**——那是 `member_point_grant` 与 `trade_order` 的列，订阅表没有它），不新建订阅行。AC-F11 的三条 `And` 靠 `member_point_grant.effective_time` 同时满足：批次行在支付当刻写入（到期日立即更新），但 `effective_time = 顺延后的新周期开始日`，所以额度**在新周期开始时才可用**——见 8.1.7、10.4 |

### 4.8 G 组：会员中心（5 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-G1 关键信息一屏可见 | 已覆盖 | S+C | `GET /app-api/trade/overview` 聚合：当前档位、周期剩余额度、积分余额、下次扣费（含金额与日期） |
| AC-G2 可查订单、积分、权益 | 已覆盖 | S+C | 三个分区各自分页；权益清单每项带 `entryPath` 供前端直达 |
| AC-G3 可管理自动续费 | 已覆盖 | S+C | 开关即时生效并回显下次扣费；关闭后可再开 |
| AC-G4 未登录访问会员中心回到原页 | 已覆盖 | C | 复用 `action-gate` 的 `path` 续跑；会员中心路由 `requiresLogin: true` |
| AC-G5 支付成功后会员中心同步更新 | 已覆盖 | S+C | 支付结果页跳会员中心前先 `GET /overview`；页面不依赖缓存，进入即拉取 |

### 4.9 H 组：退款与异常（5 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-H1 异常可自助申诉 | 已覆盖 | S+C+O | `trade_appeal` 表（类型/订单/描述/状态/受理时间/结论时间）；4 小时回执与 48 小时结论由 `@Scheduled` 提醒运营，不是自动承诺 |
| AC-H2 数字商品退款政策购买前明示 | 已覆盖 | C+S | 支付页勾选组件，未勾选时提交按钮禁用；勾选含**两项法定同意**（立即履行 + 确认失去撤回权），勾选记录连同政策版本、订单号落 `trade_order` 相邻的留存字段，事后可举证；文案来自配置 |
| AC-H3 未开通订单原路退回 | 已覆盖 | S | 识别条件：订单 `PAID` 且 `trade_entitlement_log` 无发放记录超过 N 分钟 → 自动 `refund(source=AUTO_UNGRANTED)`。**落点**：`EntitlementCompensateJob` 步骤 ②，N = `RETRY_WINDOW` 24h（与 ① 的补发重试共用一条线，重试优先） |
| AC-H4 退款后权益回滚规则 | 已覆盖 | S | 按 `member_point_grant` 的批次 `remaining` 结算（10.6.1）；回滚置 `status=5` 并写冲正流水，不删档案。**「按已消费部分结算」是部分退款口径，不等于拒绝退款** |
| AC-H5 争议订单冻结权益变更 | 已覆盖 | S | 订单进争议时把关联批次置 `FROZEN`；冻结期间 `consume()` 跳过冻结批次，`grant()` 拒绝新增 |

### 4.10 I 组：通知与对账（8 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-I1 四类关键事件有站内通知 | 已覆盖 | S+C | `member_notice` 表 + 门户顶部角标；「即将到期」「已到期」同时调 `MailSendApi.sendSingleMailToMember` |
| AC-I2 每日与支付渠道对账 | 已覆盖 | S+O | `@Scheduled(cron="0 30 2 * * ?")` 拉渠道流水，写 `trade_reconcile_batch` + `trade_reconcile_diff`（四类）；后台页展示最后执行时间 |
| AC-I3 运营侧可查可处理 | 已覆盖 | O | `trade-server` admin 侧接口 + `agent-sys-web` 页面；查询覆盖订单全生命周期、积分发放、退款、申诉 |
| AC-I4 一切权益变更可追溯 | 已覆盖 | S | 唯一的写入口是 `BillingLedgerService`；每条流水必须有 `source_type` + `source_id`，缺一即抛异常 |
| AC-I5 支付之外的关键结果也有通知 | 已覆盖 | S+C | 退款完成、拒付成立、申诉结论、单方取消四类各一个模板；「权益减少」类用独立模板，措辞不与增加类共用 |
| AC-I6 周期额度到期前有提醒 | 已覆盖 | S+C | 与 AC-F3 同一次扫描合并成一条通知；按批次 `expire_time` 聚合 |
| AC-I7 五个成功指标都能算出来 | 已覆盖 | S | `trade_gate_trace`（拦截）+ `trade_entitlement_log`（到账两端时间）+ `trade_subscription`（到期与续费）三表覆盖五个指标，不另建统计表；`trade_gate_trace` 默认保留 365 天、可配，到期归档不直删（BILL-030） |
| AC-I8 运营后台四项能力都有可用界面 | 已覆盖 | O | 查单改 `pay/order`（补订阅维度，读 #24 / #25）、退款改 `pay/refund`（补申诉入口，写 #26）、补发积分新建页（写 #27）、对账新建页（读 #28 / #29、写 #30、导出 #35）；四项都写 `system_operate_log`。财务导出走独立的 `trade:reconcile:export`，不与查单共用权限码 |

### 4.11 J 组：合规与文案（5 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-J1 价格口径明确 | 已覆盖 | S+C | `trade_price` 带 `tax_inclusive` 布尔；页面按该值决定是否展示「不含税」并单列税额 |
| AC-J2 条款与政策可查 | 已覆盖 | C | 三个静态路由（条款/隐私/退款）；隐私政策文案由法务提供，前端只承载 |
| AC-J3 自动续费披露完整 | 已覆盖 | C | 确认页固定四行：每期金额、扣费周期、首次扣费时间、取消入口位置；数据来自 `plan` 详情 |
| AC-J4 年龄限制 | 已覆盖 | C | 与 AC-H2 同一个勾选区，两项独立勾选 |
| AC-J5 解读结果与导出保留免责语 | 已覆盖 | S | 免责语在 `InsightPromptBuilder` 的固定尾段与导出模板里；付费链路不经过也不修改它 |

### 4.12 K 组：支付渠道约束（18 条）

| 验收 | 覆盖状态 | 落点 | 实现要点 |
|---|---|---|---|
| AC-K1 账户验证先于功能上线 | 已覆盖 | 流程 | 不在代码里：开关 `billing.enabled=false` 直到 KYB 通过；无代码路径可绕过 |
| AC-K2 三国辖区关闭购买入口 | **已覆盖**（2026-11-27，A6 / AMB-317 已定） | S+C | 配置项 `billing.region.blocked`（逗号分隔的 ISO 3166-1 alpha-2 国别码，落 `infra_config`，见 8.5）。判定输入按 **渠道下发的支付账户所在国 → 账单地址 → IP** 降级：渠道国别由 `StripeChannelClient.queryPayment` 从 PaymentIntent 的 `payment_method_details.card.country` 取，支付成功时落 `trade_order.payer_country`，会员后续订单以它为准（`PurchaseRegionGate`）。接线：`#1` 顶层 `purchasable=false` + `blockReason=REGION_BLOCKED`，`#6` 拒绝新增购买（`1_060_000_003`）。**续费与升级不挡**（条文末条：存量会员续费照常）。首单在付款前拿不到渠道国别，只能按 IP 判——这是 A6 的物理边界，见 16.1 |
| AC-K3 支付方式来自渠道实时可用性 | 已覆盖 | S+C | 适配层 `listPaymentMethods(currency, region)` 直连渠道；不缓存超过 5 分钟 |
| AC-K4 计费周期用户视角与渠道一致 | 已覆盖 | S+C | 对外只有 `MONTHLY` / `YEARLY` / `LIFETIME`；适配层把年度换算成渠道要求的形式（Waffo 用 `MONTHLY`+`interval=12`） |
| AC-K5 订阅管理可自助且地址稳定 | 已覆盖 | C | 固定路由 `/membership/subscription`；渠道托管页作为内嵌跳转，`A0028` 类错误时降级为客服入口 |
| AC-K6 积分只能在本产品内消费 | 已覆盖 | S+C | **结构上就没有这条路**：`POST /order` 的请求体只有 `skuCode` / `currency` / `idempotencyKey` / `upgradeFromSubscriptionId`，没有任何「支付方式」或「用积分抵扣」的入参；支付一律走渠道跳转。积分只出现在消费侧（`BillingLedgerService.consume`）与运营补发（#27），没有兑换、转赠、提现接口。见 5.3.2 红线二与本节末的说明 |
| AC-K7 Webhook 重复投递不重复发权益 | 已覆盖 | S | `trade_channel_event` 唯一索引 `(channel_code, event_id)`；签名校验先于业务；应答固定 `200 + {"message":"success"}` |
| AC-K8 拒付与退款由事件驱动回滚 | 已覆盖 | S | 两类事件都写 `trade_refund`，`source` 区分；回滚由事件单独触发，不依赖人工。拒付额外触发**滚动窗口计数**，超阈值限制新增购买（BILL-028，见 10.9） |
| AC-K9 渠道失败不得表现为已收款 | 已覆盖 | S+C | 订单 `PAID` 只由「渠道确认」一条路径写入；未知状态持续回查，期间不发权益 |
| AC-K10 订阅状态穷尽映射到五个语义 | 已覆盖 | S | `SubscriptionStatusMapper` 把渠道状态映射到 `INACTIVE` / `ACTIVE` / `PAST_DUE` / `CANCELED` / `EXPIRED`；未覆盖的状态记告警并按不发放处理 |
| AC-K11 首期支付 23 小时窗口 | 已覆盖 | S | 见 AC-D3；渠道先超时以渠道为准 |
| AC-K12 3D Secure 是流程的一部分 | 已覆盖 | S+C | `trade_order.pay_state=1 待认证`（**不改 `status`，订单仍是待支付**）→ 前端展示「等待认证」；认证完成回调继续（`pay_state=3` 时 `status` 才转已支付），放弃则 `pay_state=5` 回可重试。`pay_fail_code` 区分认证未完成与支付被拒（8.1.5 表下说明） |
| AC-K13 升级的支付金额与顺延后到期时间提交前展示 | 已覆盖 | S+C | 按 BILL-025，确认页并排展示「本次支付金额 / 原到期时间 / 顺延后到期时间」三项 + `quotaNote`（额度怎么变）；周期档升级的补差恒为 0，页面写「无需补差」，但不允许只写补差而不写支付金额。**升到终身**是唯一有折算的路径，折算值由 `ProrationCalculator` 按天算出并展示，渠道返回不一致则中止 |
| AC-K14 降级不即时扣款 | 已覆盖 | S+C | 见 AC-F8；降级路径不产生任何支付单 |
| AC-K15 升终身时剩余时长折算为账户余额 | 已覆盖 | S | 周期档升级与降级都不产生负向金额（升级是顺延 BILL-025，降级下周期生效 AC-F8）；唯一产生负向金额的是**升级到终身档后的剩余时长折算**（`floor` 按天，尾差归我方），写 `pay_wallet` 充值流水（复用现有钱包），不发起原路退款 |
| AC-K16 税额由渠道计算 | 已覆盖 | S+C | 支付页金额来自渠道 `quote` 接口；前端不本地算税；`trade_order.tax_amount` 记录渠道返回 |
| AC-K17 禁止负选项营销 | 已覆盖 | C | 无默认勾选；续费条款与主按钮同屏；不做「首月低价」 |
| AC-K18 渠道可替换：业务语义不变 | 已覆盖 | S | 全部业务代码只依赖 `BillingChannelClient`；渠道名只出现在 `channel_code` 列与适配层内部 |

### 4.13 覆盖校验

| 组 | 条数 | 已覆盖 | 本期不做 | 待澄清 |
|---|---|---|---|---|
| A 套餐与定价 | 11 | 11 | 0 | 0 |
| B 积分 | 7 | 7 | 0 | 0 |
| C 额度与扣减 | 9 | 9 | 0 | 0 |
| D 订单 | 7 | 7 | 0 | 0 |
| E 支付 | 8 | 8 | 0 | 0 |
| F 权益生效与到期 | 11 | 11 | 0 | 0 |
| G 会员中心 | 5 | 5 | 0 | 0 |
| H 退款与异常 | 5 | 5 | 0 | 0 |
| I 通知与对账 | 8 | 8 | 0 | 0 |
| J 合规与文案 | 5 | 5 | 0 | 0 |
| K 支付渠道约束 | 18 | 17 | 0 | 1 |
| **合计** | **94** | **93** | **0** | **1** |

**原来唯一的「待澄清」AC-K2 已于 2026-11-27 落地**（`AMB-317`）：条文要求「支付账户所在国」，而渠道在**付款前**给不出这个值——现在的口径是「渠道什么时候给，就什么时候用」：付款成功后由渠道下发（Stripe 的 `payment_method_details.card.country`），落到 `trade_order.payer_country`，会员**后续**订单以它为准；首单退回「账单地址 → IP」，这是渠道能力决定的物理边界，不是实现取舍。94 条验收因此全部有结论；其余歧义只有**取值未定**（额度数值、价格数值），不影响实现结构——设计里用「读配置表」覆盖，配置填什么值是运营的事。

设计阶段发现的 6 条歧义（AMB-311 ～ AMB-316）已于 **2026-11-24 全部由产品确认**，结论见 [decisions.md](decisions.md)；本文对应章节已按确认结论改写（BILL-025 ～ BILL-030）。因此这 6 条不再计为「待澄清」——它们已经有了明确口径，只是口径写在本设计与需求文档之外的那份确认记录里。

**94 条全部满足，且条文已与设计对齐。** 此前有 4 条（AC-F7、AC-K13、AC-K15、AC-C5 末条）的产品确认结论与条文字面表述有偏差；2026-11-24 需求文档已按确认结论改写，四处全部消除，改写记录见 16.4。**验收按改后的条文判**——升级页不会出现非零的补差金额，升级后的到期日等于「原到期 + 一个周期」而不是「今天 + 一个周期」。

## 5. 方案对比

七个决策点。前六个是架构选择，第七个是产品确认后重写的计费口径。每个都给至少两个选项、各自的优点与代价、结论，以及**什么条件下这个选择会变**。

### 5.1 决策点一：商品与套餐域放哪

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 塞进 `yudao-module-miniapp` | 不动部署，复用现有模块 | 模块名与职责立刻不符；将来 H5 / 小程序 / 第三方要复用时无法独立发布 |
| B. 塞进 `yudao-module-pay` | 支付与订单同进程，少一次 RPC | `pay` 是 yudao 的通用支付模块，塞业务订单会污染它；`pay` 当前是 `opt`，默认不启动 |
| C. 新建 `yudao-module-trade`（**选定**） | 网关路由已就绪；职责单一；可独立发布与扩缩容 | 多一个进程要打包、要接网关、要进 `services.conf` |

**结论：C。** 理由不是「架构上更干净」，是**网关已经替我们做好了**：`/admin-api/trade/**` 与 `/app-api/trade/**` 已指向 `grayLb://trade-server`，`knife4j` 聚合里也已列 `trade-server`。选 A 或 B 反而要改网关，把一件已经就绪的事拆掉。

**分工边界（必须守住）**：

- `trade-server` 管**业务订单**（一次购买行为 + 权益）；
- `pay-server` 管**支付单**（一次向渠道发起的收款）。
- 两者用 `trade_order.pay_order_id` / `pay_order.merchant_order_id` 双向可查。

**什么条件下这个选择会变**：如果 `trade-server` 与 `pay-server` 之间的同步调用成为瓶颈（例如每秒数十次下单），或团队规模小到无法维护两个进程，就合并。当前预估下单 QPS < 5，不构成理由。

### 5.2 决策点二：订阅与权益状态以谁为准

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 以渠道状态为权威，我方只做缓存 | 不会与渠道不一致 | 渠道状态数不同、各有缺格（Stripe 无「已过期」、Waffo 无「续费失败」），对外必然少一个语义；换渠道时业务语义要重写 |
| B. 以我方为权威，渠道状态只作输入（**选定**） | 对外语义稳定；换渠道只换映射 | 需要一张映射表并处理未知状态；回查渠道成为必要动作 |

**结论：B。** 需求 AC-K10 已经把五个对外语义定死，AC-K18 要求「换渠道业务语义不变」——只有 B 能满足。A 的问题不是「不一致」，是**照抄渠道就无法对外只暴露五个词**。

**落地**：`trade_subscription.status` 存我方语义；`channel_status` 存渠道原始值（仅排障用）；`SubscriptionStatusMapper` 是唯一转换点；映射不到的状态记 `WARN` 日志并按「不发放」处理（AC-K10 末条）。

**什么条件下这个选择会变**：不会变。即使将来接 MoR，MoR 的状态集也不同，仍然需要映射。

### 5.3 决策点三：额度扣减怎么记

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 只存余额（`member_user.point` 一个数字） | 最简单，读最快 | 无法回答「这笔为什么少」；无法按有效期先进先出；退款冲正无法定位 |
| B. 只存流水，余额实时 `SUM` | 完全可追溯 | 每次读余额都要聚合；`member_point_record` 会随消费线性增长 |
| C. 批次 + 流水 + 余额冗余（**选定**） | 读快、可追溯、能按批次到期 | 三处要保证一致；余额与流水可能漂移，需对账校验 |

**结论：C。** 三个需求同时压过来：AC-B1（余额随时可见）、AC-B2（变动有完整明细）、AC-B4（两类积分有效期不同、先进先出）。A 满足第一条不满足后两条；B 满足后两条但第一条会随数据量退化。

**一致性保障**：余额的写只发生在 `BillingLedgerService` 一个类里，同一事务内更新 `member_point_grant.remaining` + 插 `member_point_record` + 更新 `member_user.point`。另有一条每日校验任务比对 `SUM(grant.remaining)` 与 `member_user.point`，不一致只告警不改数。

**预扣两段式**：生成类动作（解读/追问）耗时数十秒，必须 `reserve()` 先占位，避免并发超发；产出成功 `commit()`、失败 `release()`。占用期用 `grant.remaining` 扣减 + 一条 `PENDING` 流水，`release` 时反向。

**什么条件下这个选择会变**：如果积分改为「永不过期、无批次」，可以退化成 B（只留流水）。当前 AC-B4 明确要求两类有效期，不能退。

### 5.4 决策点四：多币种价格怎么存

| 选项 | 优点 | 代价 |
|---|---|---|
| A. SKU 表加 `price` + `currency` 两列 | 改动最小 | 一个档位只能有一个币种价格，第二个币种上线时要改结构（退回单币种） |
| B. SKU 表加 `price_json` 存 `{"USD":999,"JPY":1500}` | 不改表结构即可多币种 | 无法按币种建索引、无法按币种单独调价与停用；查询与校验都在应用层做 |
| C. 独立价格表 `trade_price(sku_id, currency, amount, ...)`（**选定**） | 天然多币种；可按币种单独启停与调价；唯一索引保证不重复 | 多一张表、多一次 join |

**结论：C。** AC-A3 要求「同一档位可同时配置多个币种的价格」且「调一个币种不影响其他币种」（AC-A6），AC-A10 要求「被移出可用集的币种价格保留不删除，仅停止对外展示」。B 做不到「按币种停用而不删数据」——`price_json` 里删一个键就等于丢配置。

**金额口径（BILL-007）**：`amount` 用 `bigint` 存**该币种最小单位**。零小数币种（JPY/KRW 等）的 `amount` 就是整数金额本身，不乘 100。换算集中在 `CurrencyScale`：`toMinor(amount, currency)` / `toMajor(amount, currency)`，两个方法之外任何地方不得出现 `* 100`。

**为什么不用现有 `price` 的「分」口径**：`PayOrderDO.price` 是 `Integer` 且隐含「分」，直接套到 JPY 会差 100 倍（3.1 第 2 项）。业务订单新建表，一开始就按正确口径来；支付单加 `currency` 列后由适配层负责换算。

**什么条件下这个选择会变**：不会变。即使只开一个币种，C 的代价只是一次 join。

### 5.5 决策点五：定时任务用什么

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 部署 XXL-Job | 多实例安全、有调度界面、有失败重试 | 要新增一个中间件进程与一套部署；当前磁盘上连安装包都没有 |
| B. `@Scheduled`（**选定**） | 零新增依赖；`@EnableScheduling` 已生效、`@Scheduled` 已在跑 | **只在单实例正确**，多实例会重复执行 |
| C. 完全不用调度器，全部惰性过期 | 最简单，无重复执行风险 | 「每日对账」「到期提醒」这类必须在某个时点主动做的事做不到 |

**结论：B + C 组合。** 能惰性过期的用 C（订单超时关单、会话过期、日额度重置），必须在时点主动做的用 B（每日对账、到期提醒、自动退款补偿）。

**为什么 C 优先**：`InsightSessionStore` 已经证明这条路可行——`TTL = Duration.ofHours(2)`，读时按 `expire_time` 过滤，写时顺手删，一个调度器都不需要。凡是「过期后行为只是查不到」的，都照此办理。

**单实例约束的落地**：`BillingScheduleProperties.singleInstance=true` 时启动；若检测到配置为多实例，`@Scheduled` 任务直接不注册并打 `WARN`。这不是「过度防御」，因为重复执行会导致同一订单被关两次、同一日对账跑两遍（需求 7.4 已点名）。

**什么条件下这个选择会变**：上多实例时。届时 AC-D3 关单与 AC-I2 对账必须切回 XXL-Job，这是需求文档 5.4.5 第 1 条已写明的约束。

### 5.6 决策点六：Webhook 幂等怎么做

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 内存 `Set` 去重 | 实现最简 | 重启即失效；多实例各存一份 |
| B. Redis `SETNX` 去重 | 跨实例、有 TTL | 依赖 Redis 可用性；键被逐出后重复事件会重新处理 |
| C. 事件表唯一索引（**选定**） | 持久、跨实例、可审计 | 多一次 insert；表会增长（需归档策略） |

**结论：C。** 渠道会重复投递且乱序（AC-K7），且「处理失败要能重试」意味着同一事件可能被处理多次——只有落库的唯一索引能同时满足「幂等」与「可审计」。

**实现**：`trade_channel_event(channel_code, event_id, event_type, payload, status, ...)`，唯一索引 `(channel_code, event_id)`。处理流程：

1. 验签（失败直接 4xx，不落业务数据）；
2. `INSERT ... ON CONFLICT DO NOTHING`，受影响行数为 0 说明重复 → 直接返回成功（幂等应答）；
3. 受影响行数为 1 → 处理业务 → 更新该行 `status=PROCESSED`；
4. 业务抛异常 → 该行 `status=FAILED`，应答非成功状态触发渠道重试。

**为什么还要「回查渠道」**：事件乱序到达时，不能按到达顺序推断状态（AC-K7）。处理每个事件时先按 `subscription_id` / `payment_intent_id` 回查渠道当前值，以回查结果为准。

**应答格式**：`200` + `{"message":"success"}`（按 Waffo 更严的口径，Stripe 也接受）。

**什么条件下这个选择会变**：不会变。Redis 只能作为前置快速失败层，不能替代持久去重。

### 5.7 决策点七：升级怎么计价

这条是 2026-11-24 产品确认后**重写**的。原设计的做法是「按比例补差」，产品给出的口径是「升级就是再买一个套餐，可以叠加」。

| 选项 | 优点 | 代价 |
|---|---|---|
| A. 按比例补差（渠道 proration） | 用户只为新档位剩余时间付钱，账面上最「公平」 | 依赖渠道算法，Stripe 与 Waffo 方向相反（Waffo 要求我方传 `remainingAmount`）；尾差、时区、跨月天数都会引起「展示值与扣款值不一致」的客诉；退订时剩余价值怎么算又变成第二个问题 |
| B. 升级 = 叠加购买，原周期顺延（**选定**） | 计价规则一句话说清：新到期时间 = 原到期时间 + 新周期；不依赖渠道 proration；退款时按「未使用周期数」退，可算 | 用户升级当期会感觉「多付了」——原套餐剩余时间没有折价，只是顺延 |
| C. 升级 = 立即失效重买，剩余时间作废 | 最简单 | 用户损失剩余时间，客诉与退款压力最大 |

**结论：B。** 产品口径是「升级相当于购买套餐，可以叠加原来套餐」。选 B 之后：

- 升级路径**不调渠道的 proration**，只调「创建一个新订阅并设置 `current_period_end`」；
- 确认页并排展示「本次支付金额 / 原到期时间 / 顺延后到期时间」三行（AC-K13 已按此改写）；
- 周期档升级的补差恒为 `0`，页面可写「无需补差」，但**不得只写补差而不写支付金额**——条文明确禁止这一种写法；
- 新档位周期额度在支付当刻按整周期发放，原周期剩余额度作废（AC-F7 已按此改写）。

**唯一的折算场景是升到终身。** 终身没有周期可顺延，原套餐剩余时长按天折算成钱包余额（复用 AC-K15 的 `pay_wallet`）。这是全系统唯一还用到 `ProrationCalculator` 的地方，也是它保留的理由。

**折算粒度：按天。** 公式 `floor(剩余天数 / 周期总天数 × 原周期金额)`，向下取整到最小单位——**尾差归我方**（用户拿到的余额不会多于他付过的钱）。选向下取整而不是四舍五入的理由：四舍五入在 JPY 这类零小数币种上会让 1 日元级别的差异随机出现，而向下取整是单调的、可解释的。

**什么条件下这个选择会变**：如果将来产品要求「升级按比例折价」，改的是 `UpgradeService` 的一个分支（`billing.upgrade.mode=PRORATION|STACK`），不动表结构。B 之所以是默认值，是因为它不需要渠道配合，而 A 需要两个渠道都支持同一套口径。

### 5.8 综合评分

六项打分 1–5（5 最好）。**客户端与服务端分开评**，因为两者的瓶颈不同。

| 维度 | 服务端方案 | 客户端方案 |
|---|---|---|
| 实现成本 | 3 —— 新建一个服务 + 17 张表 + 适配层，是本期最大的一块。升级改叠加后省掉 proration 对接（少一个渠道能力），但多了风控计数与留痕归档 | 4 —— 五个模块按现有 manifest 模式扩展，无框架改动 |
| 性能上限 | 4 —— 下单 QPS < 5，读多写少；余额读走冗余列，不聚合 | 4 —— 五个页面均为首屏直出 + 局部刷新，无重计算 |
| 可维护性 | 4 —— 状态机集中、写入口唯一；代价是多一个进程 | 3 —— 六层分层需要自律，容易出现展示组件直接调 api |
| 上线风险 | 2 —— 依赖渠道开户与域名，且订阅线从零建 | 4 —— 可先上线只读页面，写操作按开关逐步打开 |
| 团队熟悉度 | 4 —— 沿用 yudao 分层与命名，无新框架 | 4 —— 沿用现有 manifest + appHttp |
| 演进空间 | 5 —— 渠道适配层可加；商品与权益是数据；升级口径可切（`billing.upgrade.mode`） | 5 —— 新模块自动发现；H5 可复用 api 层 |
| **合计** | **22 / 30** | **24 / 30** |

**读法**：服务端的最低分是「上线风险」（2 分），原因是外部前置未就绪，不是设计缺陷。客户端的短板是「可维护性」（3 分）——分层靠约定，需要 code review 守住。

**2026-11-24 确认后的变化**：升级改「叠加购买」（BILL-025）让服务端少对接一个渠道能力（proration），但确认页要展示「顺延后到期时间」而不是补差，客户端的计价展示逻辑要重写——这是本期唯一一处「服务端变简单、客户端变复杂」的改动。

## 6. 总体设计

### 6.1 架构总览

```mermaid
flowchart TB
    subgraph Browser["浏览器"]
        PC["hlw-web PC 门户<br/>5 个会员模块"]
        ADMIN["agent-sys-web<br/>运营后台"]
        CHANNEL_PAGE["渠道托管收银台<br/>（Stripe Checkout）"]
    end

    subgraph Edge["接入层"]
        GW["yudao-gateway :38080<br/>路由 + BFF 会话 + 租户解析"]
    end

    subgraph Services["服务"]
        TRADE["trade-server :38091<br/>商品 / 订单 / 订阅 / 权益"]
        PAY["pay-server :38086<br/>支付单 / 退款单 / 出站通知"]
        MEMBER["member-server :38085<br/>会员 / 积分"]
        MINIAPP["miniapp-server :38088<br/>档案 / 导出 / 解读会话"]
        SYSTEM["system-server :38081<br/>菜单 / 权限 / 通知公告"]
        MAIL["agent-mail-sender :38090"]
    end

    subgraph Storage["存储"]
        PG[("PostgreSQL<br/>agent-sys")]
        REDIS[("Redis<br/>会话 / 缓存")]
        OSS[("MinIO<br/>导出文件")]
    end

    subgraph External["外部依赖"]
        STRIPE["Stripe<br/>PSP"]
        WAFFO["Waffo Pancake<br/>MoR（未接）"]
    end

    PC -->|HTTPS /app-api/trade/**| GW
    ADMIN -->|HTTPS /admin-api/trade/**| GW
    GW --> TRADE
    GW --> PAY
    GW --> MEMBER
    GW --> MINIAPP
    GW --> SYSTEM
    TRADE -->|下单后创建支付单| PAY
    TRADE -->|扣减 / 发放积分| MEMBER
    TRADE -->|读档案计数| MINIAPP
    TRADE -->|发通知| SYSTEM
    TRADE -->|到期邮件| MAIL
    TRADE -->|创建 Checkout / 变更订阅| STRIPE
    STRIPE -->|Webhook| GW
    GW -->|/admin-api/pay/notify/stripe| PAY
    PAY -->|支付结果事件| TRADE
    PC -->|跳转支付| CHANNEL_PAGE
    CHANNEL_PAGE -->|完成 / 取消| PC
    TRADE --> PG
    PAY --> PG
    MEMBER --> PG
    MINIAPP --> PG
    TRADE --> REDIS
    MINIAPP --> OSS
    TRADE -.->|本期不实现| WAFFO
```

**三条要读出来的信息**：

1. **浏览器只与网关说话**，除了跳转渠道收银台。渠道回调也落在网关（`/admin-api/pay/notify/stripe`），因为 Stripe 只认一个公网地址。
2. **`trade-server` 不直接与渠道对话之外的模块耦合**：它调 `pay`（建支付单）、`member`（积分）、`miniapp`（档案计数）、`system`（通知）。这些都是既有 API，不新增跨服务依赖方向。
3. **`WAFFO` 用虚线**：本期不实现，只在接口形状上兼容。

### 6.2 服务端分层与模块职责

#### 6.2.1 `trade-server` 包结构

沿用 yudao 的 `api` / `server` 两模块拆分：

```text
yudao-module-trade/
├── yudao-module-trade-api/          # 对外暴露的 RPC 接口与 DTO（供 pay / member / 其他模块调用）
│   └── src/main/java/cn/iocoder/yudao/module/trade/
│       ├── api/order/TradeOrderApi.java
│       ├── api/subscription/TradeSubscriptionApi.java
│       ├── api/entitlement/TradeEntitlementApi.java
│       ├── api/risk/TradeRiskApi.java            # 供 pay 回调调用（BILL-028）
│       ├── enums/ErrorCodeConstants.java        # 1_060_xxx_xxx 段
│       └── enums/*.java                          # 状态枚举
└── yudao-module-trade-server/       # 实现
    └── src/main/java/cn/iocoder/yudao/module/trade/
        ├── controller/
        │   ├── app/                # 会员端：/app-api/trade/**
        │   └── admin/              # 运营端：/admin-api/trade/**
        ├── service/
        │   ├── plan/               # 商品与价格
        │   ├── order/              # 业务订单
        │   ├── subscription/       # 订阅生命周期
        │   │   └── UpgradeService  # 叠加升级计算（BILL-025）
        │   ├── entitlement/        # 权益发放与扣减
        │   ├── ledger/             # 积分账本（唯一写入口）
        │   ├── channel/            # 渠道适配层
        │   ├── reconcile/          # 对账
        │   ├── risk/               # 拒付计数与处置（BILL-028）
        │   ├── config/             # BillingConfigCache（BILL-029）
        │   ├── overview/           # 会员中心聚合（#17，跨订阅/余额/通知读）
        │   └── appeal/             # 申诉
        ├── dal/dataobject/         # DO
        ├── dal/mysql/              # Mapper
        ├── convert/                # DO ↔ VO
        └── job/                    # @Scheduled 任务
```

#### 6.2.2 模块职责与边界

| 包 | 职责 | 不做什么 |
|---|---|---|
| `plan` | 商品（SKU）、多币种价格、权益模板的读写与对外查询 | 不判断会员能不能买（那是 `entitlement/BillingGateService`） |
| `order` | 业务订单的创建、状态迁移、查询 | 不直接调渠道（委托 `channel`） |
| `subscription` | 订阅创建、周期推进、升级降级、取消、自动续费开关 | 不扣款（渠道托管）；升级的叠加计算在 `UpgradeService`，本包只落状态 |
| `entitlement` | 权益判定（`BillingGateService`）、发放、额度计算 | 不写积分流水（委托 `ledger`） |
| `ledger` | 积分批次、流水、余额的**唯一写入口** | 不做业务判断，只记账 |
| `channel` | 渠道适配：创建支付、查状态、变更订阅、退款、对账拉单 | 不知道「档位」「权益」这些业务概念 |
| `reconcile` | 每日比对、差异落库、差异处理 | 不自动改订单状态（AC-I2 明确要求） |
| `appeal` | 申诉受理、时限计时、结论落库 | 不直接退款（调 `refund`） |
| `risk` | 拒付滚动窗口计数、处置写入与解除、阈值判定 | 不改订单与权益（回滚由 `refund` / `entitlement` 做）；**不封号** |
| `config` | 读 `infra_config` 的 `billing.*` 快照并缓存 | 不写配置（运营在 `agent-sys-web` 的既有配置页写）；不判断业务 |
| `overview` | 会员中心聚合：按 `#17` 一次返回订阅、余额、通知三块（9.2.4） | 不持有任何表；三块都委托给 `subscription` / `ledger` / 通知写入方，自己只做并行查询与组装。**通知服务超时时降级为「订阅 + 余额」两块**（partial-failure，10.x） |

**四条硬边界**：

1. **`ledger` 是积分的唯一写入口。** 任何模块要改余额都调它，不许直接 update `member_user.point`。这是 AC-I4「不存在无来源的余额变化」的实现方式。
2. **`channel` 不认识业务。** 它的入参是「金额 + 币种 + 描述 + 幂等键 + 回调地址」，出参是「渠道单号 + 状态」。`skuId`、`entitlement` 这些词不出现在这个包里。
3. **`entitlement` 不做账。** 它算「该发多少」，发多少由 `ledger` 落库。
4. **`risk` 只管「能不能买新的」。** 它不改任何已有权益、不改订单状态；权益回滚是 `refund` 的职责，`risk` 只在回滚完成后读 `trade_refund` 做计数。这条边界保证「处置」永远是加法（加一条限制记录），不是减法（扣东西）。

#### 6.2.3 与既有模块的交互

| 调用方 | 被调方 | 接口 | 时机 |
|---|---|---|---|
| `trade.order` | `pay.PayOrderApi` | `createOrder(PayOrderCreateReqDTO)` | 会员点「去支付」 |
| `trade.entitlement` | `member.MemberPointApi` | 复用现有积分服务（新增业务类型） | 发放 / 扣减 |
| `trade.entitlement` | `miniapp.ArchiveApi` | `countArchives(userId)`（**新建**——`yudao-module-miniapp-api` 目前只有 `package-info.java`，无任何对外接口） | 存档前判上限 |
| `trade.entitlement` | `miniapp.InsightSessionApi` | `getRoundCount(sessionId, userId)`（**新建**，同批） | 追问前判轮数（AC-A11，8.1.15） |
| `trade.notice` | **无 RPC** | 直接写 `member_notice`（8.1.13） | 四类事件 + 四类结果。**不调 `NotifyMessageSendApi`**，理由见 8.1.13 |
| `trade.notice` | `system.MailSendApi` | `sendSingleMailToMember` | 到期两类（AC-I1 要求邮件兜底，站内通知不能替代） |
| `pay.notify` | `trade.TradeOrderApi` | `notifyPaid(payOrderId, ...)` | 渠道回调确认 |
| `pay.notify` | `trade.TradeOrderApi` | `notifyPayProgress(payOrderId, payState, failCode)` | 3DS / 处理中 / 失败 / 放弃四种中间态（10.3.1） |
| `pay.notify` | `trade.TradeSubscriptionApi` | `notifyChannelStatus(...)` | 订阅状态变更事件 |
| `pay.notify` | `trade.TradeRiskApi` | `notifyDispute(DisputeNotifyReqDTO)` | 拒付事件（BILL-028） |
| `pay.notify` | `trade.TradeRiskApi` | `notifyDisputeClosed(DisputeClosedReqDTO)` | 拒付结论（维持 / 退款），解冻或冲正（10.9.1） |
| `trade.*` | `infra.ConfigApi` | `getConfigValueByKey(key)`（**既有**）+ **新建** `getConfigValueByKeys(List<String>)` | 计费配置读取。单键接口已存在但 13 个键要 13 次 Feign，缓存刷新时新建批量接口（BILL-029，见 8.5） |

**四个对外 RPC 接口的签名**（`yudao-module-trade-api`，供 `pay` 与将来的 `miniapp` 调用）：

```java
public interface TradeOrderApi {
    void notifyPaid(String payOrderId, String channelTransactionId, Instant paidAt);

    /** 渠道侧支付尝试的进展（不涉及钱是否到账）。payState 取值见 8.1.5；failCode 为渠道原始码，可空。 */
    void notifyPayProgress(String payOrderId, int payState, String failCode);
}

public interface TradeSubscriptionApi {
    void notifyChannelStatus(String channelSubscriptionId, String channelStatus,
                             Instant periodStart, Instant periodEnd);
}

public interface TradeRiskApi {
    void notifyDispute(DisputeNotifyReqDTO req);   // pay 收到 charge.dispute.created 后调

    /** 拒付结论：won → 解冻（AC-B7「维持」）；lost → 转已冲正（10.9.1）。 */
    void notifyDisputeClosed(DisputeClosedReqDTO req);
}

public interface TradeEntitlementApi {
    EntitlementSnapshotDTO snapshot(String userId);  // 只读：当前档位 + 五维权益取值
}
```

**`TradeRiskApi` 为什么必须单独存在，不能塞进 `TradeOrderApi`**：拒付与支付成功是两类事件，`pay` 侧是两个不同的 Webhook 分支。`notifyPaid` 的前提是「这笔钱到了」，`notifyDispute` 的前提是「这笔钱被退回了」，两者对 `trade` 的要求相反（一个发权益、一个回滚权益），放同一个接口会让人以为可以合并调用。它也不能塞进 `TradeSubscriptionApi`——拒付可以发生在一笔一次性购买上，没有订阅。

**`evaluateDispute` 与 `notifyDispute` 是两层，不是一个名字的两种写法**：`notifyDispute` 是跨服务的入口（`pay` → `trade`），它先按 AC-K8 回滚权益（10.6），再调 `RiskService.evaluate(userId, disputeAt)` 做窗口计数（10.9）。10.9 时序图里的 `T->>R: evaluate(userId, disputeAt)` 是 `trade` **进程内**的方法调用，不是 RPC。**写错的表现**：把 6.2.3 那一行写成 `evaluateDispute` 等于把进程内方法当成了对外接口——`pay` 编译期就会找不到这个方法，不会静默，但会让人误以为「拒付计数由 pay 触发」。

### 6.3 客户端分层

#### 6.3.1 六层与依赖方向

```text
modules/<domain>/
├── manifest.ts              ← 路由与菜单声明（第 1 层）
├── ui/
│   ├── pages/               ← 容器组件（第 2 层）：取数、编排状态
│   └── components/          ← 展示组件（第 3 层）：只接 props、只发事件
├── composables/             ← hooks（第 4 层）：可复用的状态逻辑
├── api/                     ← 接口层（第 5 层）：只做 HTTP，不碰 UI 状态
└── types.ts                 ← 类型（第 6 层）：或从 @hlw/contracts 引
```

**依赖只允许向下**：`pages → components → composables → api → types`。反向依赖（api 引组件、components 直接调 api）一律 review 打回。

**为什么这条要写成硬规则**：现有代码里 `modules/account/api/member.ts` 已经在做正确的事（只封装 HTTP），但 `ai/api.ts` 里有注释解释「为什么不用 appHttp」——说明边界不清时会被绕过。商业化模块的接口更多（9.1 共 38 个，会员端 24 个），边界一松就会变成「组件里直接 fetch」。

#### 6.3.2 五个模块与路由

| 模块目录 | 路由 | 页面 | `accessCode` |
|---|---|---|---|
| `modules/plans` | `/plans` | 套餐与定价（含权益对比、币种切换） | `plans` |
| `modules/checkout` | `/checkout/:orderNo`、`/checkout/result` | 购买与支付、支付结果 | `checkout` |
| `modules/points` | `/points` | 积分与额度（余额、明细） | `points` |
| `modules/membership` | `/membership`、`/membership/subscription` | 会员中心、订阅管理 | `membership` |
| `modules/orders` | `/orders`、`/orders/:orderNo` | 订单列表、订单详情（含申诉） | `orders` |

**`accessCode` 必须与后端菜单 code 对齐**：`router/index.ts` 的 `resolveModules` 按后端菜单过滤，`code` 对不上路由就不会装配（3.5 已核实这个机制）。菜单种子数据要在同一批迁移里写。

#### 6.3.3 共享层

| 位置 | 内容 | 为什么放这里 |
|---|---|---|
| `packages/contracts` | `Plan` / `Sku` / `Price` / `Order` / `Subscription` / `Entitlement` / `PointGrant` 等类型 | 前后端共用一份类型定义，避免字段名漂移 |
| `apps/pc/src/billing/` | `formatMoney()` / `blockReasonText()` / `analytics.ts` / `api-error.ts` / `http.ts`（`billingHttp`） | 跨 5 个模块复用（超过 2 处才抽，见 CLAUDE.md §7 第 5 条）。**原设计还列了 `useBillingGate()` / `useBillingConfirm()` 两个 hook，两者都未落地**：门禁判定在服务端（`BillingGateService`），前端只消费 `reasonCode`，没有客户端复用的「判一遍再放行」逻辑；二次确认的触发条件不存在（见 4.4 AC-C4）。写成两个空 hook 只会多两层无调用方的间接 |
| `apps/pc/src/modules/<domain>/api/` | 各域接口 | 按域隔离，不建大一统的 `billing-api.ts` |

**`formatMoney` 必须处理零小数币种**：`Intl.NumberFormat(locale, { style:'currency', currency, minimumFractionDigits: scale })`，`scale` 由 `currency` 查表得出，不能硬编码 2。

### 6.4 主链路数据流

以「免费会员额度耗尽 → 购买月度套餐 → 回到原会话继续」为例。这是需求 1.5 转化闭环的完整路径，也是本期最长的一条链路。

```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器（会员）
    participant GW as 网关
    participant T as trade-server
    participant M as member-server
    participant P as pay-server
    participant S as Stripe
    participant DB as PostgreSQL

    U->>GW: POST /app-api/miniapp/insight/chat（追问）
    GW->>M: 解析会话与会员
    GW->>T: 权益判定（BillingGateService）
    T->>DB: 读周期额度 + 积分批次
    T-->>U: 403 ENTITLEMENT_EXCEEDED（追问轮数用尽）
    Note over U: 弹出升级引导，记 trade_gate_trace
    U->>GW: GET /app-api/trade/plan/list?currency=USD
    GW->>T: 查在售档位 + 多币种价格 + 当前档位
    T-->>U: 五类商品 + currentSkuCode + 币种集合
    U->>GW: POST /app-api/trade/order {skuId, currency, idempotencyKey}
    GW->>T: 创建业务订单
    T->>DB: INSERT trade_order（UNPAID，23h 过期，价格快照）
    T-->>U: {orderNo, price, currency}
    U->>GW: POST /app-api/trade/order/{orderNo}/pay
    GW->>T: 发起支付
    T->>P: PayOrderApi.createOrder（金额=最小单位，币种，幂等键）
    P->>S: 创建 Checkout Session
    S-->>P: {sessionId, redirectUrl}
    P-->>T: 支付单 ID + 跳转地址
    T-->>U: {redirectUrl}
    U->>S: 跳转收银台并完成支付
    S-->>U: 回跳 /checkout/result?orderNo=...
    Note over U: 页面显示「正在确认」，轮询订单状态
    S->>GW: POST /admin-api/pay/notify/stripe（Webhook）
    GW->>P: 转发
    P->>P: 验签 → trade_channel_event 唯一索引去重 → 回查渠道
    P->>T: TradeOrderApi.notifyPaid(payOrderId, channelTxnNo)
    T->>DB: UPDATE trade_order SET status=PAID
    T->>M: 发放周期额度（ledger 写批次 + 流水）
    T->>DB: INSERT trade_subscription（ACTIVE，expire=+1月）
    T->>DB: INSERT trade_entitlement_log（channel_confirmed_at, granted_at）
    T-->>P: 200 {"message":"success"}
    U->>GW: GET /app-api/trade/order/{orderNo}（轮询命中）
    GW->>T: 查订单
    T-->>U: {status: PAID}
    Note over U: 按 purchaseReturn 载荷回到原会话，草稿与盘面复原
    U->>GW: POST /app-api/miniapp/insight/chat（继续追问）
    GW->>T: 权益判定通过
    GW->>M: 转发到 agent-platform
```

**每一步的失败行为**：

| 步 | 失败点 | 后果 | 处理 |
|---|---|---|---|
| 1 | 权益判定服务不可用 | 无法判断能否追问 | **拒绝执行**（fail-closed），返回「服务繁忙请重试」，不扣额度。理由是放行会绕过计费 |
| 3 | 拦截判定异常 | 无法判断能否执行 | 与第 1 步同：fail-closed，拒绝并提示重试 |
| 6 | 下单时价格已下架 | 无法下单 | 返回 `SKU_OFF_SALE`，前端刷新套餐页 |
| 9 | `pay` 服务不可用 | 拿不到跳转地址 | 订单保持 `UNPAID`，可重试；不产生孤儿订单（订单先落库） |
| 10 | 渠道创建失败 | 拿不到跳转地址 | 返回渠道错误码映射后的我方错误（9.3.3）；订单保持 `UNPAID` 可重试 |
| 14 | 用户未完成支付 | 订单 23h 后关闭 | 惰性关单 + 定时兜底 |
| 16 | 浏览器回跳但 Webhook 未到 | 页面停在「正在确认」 | 前端轮询 + 主动回查渠道；**不凭回跳发权益** |
| 18 | Webhook 验签失败 | 拒收 | 返回 4xx，不落业务数据，渠道会重试 |
| 19 | Webhook 重复 | 已处理过 | 唯一索引命中，直接返回成功 |
| 21 | 发放失败（DB 异常） | 订单已 `PAID` 但无权益 | 该事件行置 `FAILED`，返回非成功触发渠道重试；同时进补偿队列（`@Scheduled` 每 5 分钟扫 `PAID` 但无 `entitlement_log` 的订单） |
| 28 | 回跳后找不到 `purchaseReturn` | 无法复原会话 | 降级到「最近会话」入口；不报错、不丢已购权益 |

**为什么第 1、3 步要 fail-closed**：AC-C5 要求「只有成功产出才扣减」，AC-C8 要求「拦截不产生副作用」。判定服务不可用时，放行会让免费会员无限使用（收入损失且不可追溯），拒绝只是让用户重试一次。这是唯一一处「宁可挡住也不放过」的地方。

## 7. 模块与文件级影响清单

### 7.1 服务端

#### 7.1.1 新增模块 `yudao-module-trade`

| 类别 | 文件 / 包 | 说明 |
|---|---|---|
| 模块骨架 | `yudao-module-trade/pom.xml`、`-api/pom.xml`、`-server/pom.xml` | 照 `yudao-module-pay` 的两模块结构 |
| 启动类 | `TradeServerApplication.java` | `@SpringBootApplication` + `@EnableScheduling` |
| 配置 | `application.yaml` / `application-local.yaml` | 端口 38091、数据源 `agent-sys`、`yudao.tenant.ignore-tables` 见 8.1.18 |
| RPC 装配 | `server/framework/rpc/config/RpcConfiguration.java`，`@EnableFeignClients(clients = {ConfigApi.class, PayOrderApi.class, PayRefundApi.class, PayWalletApi.class, MemberPointApi.class, MemberUserApi.class, MailSendApi.class, ArchiveApi.class, InsightSessionApi.class})` | 照 `yudao-module-system/.../framework/rpc/config/RpcConfiguration.java` 的形态写；**漏配一个 Feign 客户端会在启动时注入失败**，不会静默。**不含 `NotifyMessageSendApi`**——会员通知直接写 `member_notice`（8.1.13） |
| 依赖 | `yudao-module-trade-server/pom.xml` 加 `yudao-module-infra-api` / `-pay-api` / `-member-api` / `-system-api` / `-miniapp-api` | 只依赖 `-api` 模块，不依赖任何 `-server`（`trade` 不能反向依赖 `miniapp-server`，3.1 第 4 项相关） |
| 错误码 | `api/enums/ErrorCodeConstants.java` | `1_060_xxx_xxx` 段 |
| 状态枚举 | `api/enums/OrderStatusEnum` / `SubscriptionStatusEnum` / `EntitlementTypeEnum` / `PointGrantStatusEnum` | 见 8.1.4 |
| 业务服务 | `server/service/plan/PlanQueryService`、`EntitlementSpecService`；`order/OrderService`、`QuoteService`；`subscription/SubscriptionService`、`UpgradeService`；`entitlement/BillingGateService`；`ledger/BillingLedgerService`；`appeal/AppealService`；`overview/OverviewService` | 与 6.2.2 的包职责一一对应。**`OverviewService` 归 `service/overview/` 而不是 `service/entitlement/`**：它聚合订阅、余额、通知三块（9.2.4），跨三个包读，放进任何单一包都会造成反向依赖 |
| 渠道适配 | `server/service/channel/BillingChannelClient`（接口）+ `impl/StripeChannelClient` | 见 9.1.5 |
| 风控 | `server/service/risk/RiskService` + `RiskServiceImpl` | 拒付计数与处置（BILL-028，见 10.9） |
| 配置 | `server/service/config/BillingConfigCache` | `infra_config` 快照 + 60s 刷新（BILL-029，见 8.5） |
| DO 命名 | `dal/dataobject/` 下按表名转驼峰 + `DO`：`TradeSkuDO` / `TradePriceDO` / `TradeEntitlementTemplateDO` / `TradeOrderDO` 等 | **与上游 yudao-mall 的同名类冲突**：上游 `TradeOrderDO` 有 53 字段（3.1 第 9 项）。本期新建的是独立模块的独立类，包路径不同（`cn.iocoder.yudao.module.trade`），不引用上游；若将来两个模块同时装配，需改包名而非类名 |
| 定时任务 | `server/job/`：`OrderExpireJob` / `SubscriptionRenewalRemindJob` / `ReconcileJob` / `EntitlementCompensateJob` / `RiskActionExpireJob` / `GateTraceArchiveJob` / `DisputeFreezeExpireJob` | 全部 `@Scheduled`，单实例约束 |

**七个任务的职责与频率**（BILL-008 / 028 / 030）：

| 任务 | 频率 | 做什么 | 失败影响 |
|---|---|---|---|
| `OrderExpireJob` | 每小时 | 扫 `status=UNPAID AND expire_time < now()` 关单（读时惰性关单是第一道） | 垃圾单堆积，无资金影响 |
| `SubscriptionRenewalRemindJob` | 每日 09:00 + 每小时 | 每日扫 7 天内到期；每小时扫「申诉超 4 小时未回执 / 超 48 小时未出结论」提醒运营（AC-H1 的时限）；待通知项由 `member_notice` 写入点消费 + 邮件 | 少一次提醒 |
| `ReconcileJob` | 每日 02:30 | 拉渠道流水对账（AC-I2） | 当日差异次日补跑 |
| `EntitlementCompensateJob` | 每 5 分钟 | 扫五类：① 「已支付未发放」→ 重跑发放；② 「已支付满 24h 仍未发放」→ 自动全额退款（AC-H3）；③ 「`PENDING` 超 10 分钟」→ 释放预扣；④ 「`current_period_end` 已过但仍 `ACTIVE`」（10.4 的 Webhook 未到达兜底，主动回查渠道）→ 置过期；⑤ 「`ACTIVE` 但本周期无发放日志」→ 补发本期额度（R4） | 权益延迟到账 |
| `RiskActionExpireJob` | 每小时 | 扫 `trade_risk_action` 到期置 `status=2` | 处置不会自动解除（判定侧已按 `expire_at` 过滤，所以不会误限制） |
| `GateTraceArchiveJob` | 每周日 03:00 | 把超保留期的 `trade_gate_trace` 搬到归档表（BILL-030）；顺带清 `trade_channel_event.payload` 超 90 天的内容（8.1.12，只清列不删行） | 主表膨胀 |
| `DisputeFreezeExpireJob` | 每日 | 扫「`status=2` 且 `trade_refund.dispute_at` 超 120 天」的冻结批次，转人工核查（10.9 末，**不自动解冻**） | 冻结批次长期占着 `frozenPoints`，会员看到不可用余额却无处置 |

**为什么「读时惰性」是第一道、定时任务是第二道**：`OrderExpireJob` 与 `RiskActionExpireJob` 的正确性都不依赖定时任务跑成功——前者在查订单时判 `expire_time`，后者在判定时判 `expire_at`。定时任务只做「让数据看起来干净」的收尾。这样即使任务因为重启错过窗口，业务判定依然正确（5.5 的 C 类做法）。

#### 7.1.2 改动既有模块

| 模块 | 改动 | 原因 |
|---|---|---|
| `yudao-module-pay` | 新增 `STRIPE("stripe")` 到 `PayChannelEnum`；新增 `StripePayClient`；`PayOrderDO` 加 `currency` 列 | 3.1 第 2 项：支付单无币种 |
| `yudao-module-pay` | 新增 `PayNotifyController` 的 Stripe 分支（`POST /pay/notify/stripe`） | 渠道回调入口 |
| `yudao-module-member` | `MemberPointBizTypeEnum` 新增 `PLAN_GRANT(31)` / `PACK_PURCHASE(32)` / `OPS_GRANT(33)` / `PLAN_GRANT_REVOKE(34)` | 3.1 第 8 项：现有枚举无套餐与购买来源 |
| `yudao-module-member` | **不加写接口**。只加枚举值、`member_point_record` 两列，读接口（`/member/point/record/page`）保持不动 | 3.3：现有只有读接口。补发积分的 HTTP 入口落 `trade`（9.1 #27），理由见 9.2.5「为什么不在 member 建写接口」 |
| `yudao-module-miniapp` | **新建** `api/archive/ArchiveApi.java`（`countArchives`）+ `api/insight/InsightSessionApi.java`（`getRoundCount`）；`yudao-module-miniapp-api` 目前只有 `package-info.java`，两个接口都要从零建，各配一个 `Impl` 包装现有 `ArchiveService.countArchives` 与 `InsightSessionStore` | 档案上限判定 + 追问轮数读取（8.1.15）；`trade` 不能直接依赖 `miniapp-server` |
| `yudao-module-miniapp` | `AppDocumentController` 三个导出入口前置 `BillingGateService.check(EXPORT)` | AC-A8 / AC-C7 |
| `yudao-module-miniapp` | `AppShareController.create`（`POST /app-api/miniapp/share/create`，`@RequestMapping("/miniapp/share")`）前置 `BillingGateService.check(SHARE)` | AC-A11 的「分享是明确的档位差异项」；**免费档默认放行**（BILL-027），但判定必须存在，否则配置改成关闭后无处生效 |
| `yudao-module-infra` | `ConfigApi` 新增 `getConfigValueByKeys(List<String>)` + `ConfigApiImpl` 实现（一次 `selectList`） | 8.5 的配置缓存要一次拉 13 个键；既有 `getConfigValueByKey` 单键调用会让刷新变成 13 次 Feign |
| `yudao-module-member` | `member_point_record` 加 `grant_id` / `frozen_point` 两列（8.1.8） | 批次追溯与冻结快照 |
| `yudao-gateway` | **零改动**（`/trade/**` 路由与 `knife4j` 聚合已就绪） | 3.1 第 4 项 |
| `yudao-server` | `pom.xml` 引入 `yudao-module-trade-server`（若走单体） | 当前 `pay` 的依赖是注释掉的，`trade` 按需决定 |

#### 7.1.3 `services.conf` 新增一行

```text
trade|backend|38091|/actuator/health|java|opt|agent-cloud-mini\yudao-module-trade\yudao-module-trade-server\target\yudao-module-trade-server.jar|--spring.profiles.active=local|-
```

**注意**：注释必须是纯 ASCII（`services.conf` 被 cmd 按 GBK 读取，UTF-8 中文会吞掉行尾换行）。这一行没有注释，符合要求。

### 7.2 客户端（hlw-web）

| 路径 | 新增/改动 | 说明 |
|---|---|---|
| `apps/pc/src/modules/plans/` | 新增 | `manifest.ts` + `ui/pages/index.vue` + `ui/components/{plan-card,compare-table,currency-switch}.vue` + `api/plans.ts` |
| `apps/pc/src/modules/checkout/` | 新增 | `manifest.ts` + `ui/pages/{index,result}.vue` + `ui/components/{price-summary,terms-checkbox}.vue` + `api/checkout.ts` |
| `apps/pc/src/modules/points/` | 新增 | `manifest.ts` + `ui/pages/index.vue` + `ui/components/{balance-bar,record-list}.vue` + `api/points.ts` |
| `apps/pc/src/modules/membership/` | 新增 | `manifest.ts` + `ui/pages/{index,subscription}.vue` + `ui/components/{overview-card,entitlement-list,auto-renew-switch,notice-list,upgrade-confirm}.vue` + `api/membership.ts` |
| `apps/pc/src/modules/orders/` | 新增 | `manifest.ts` + `ui/pages/{index,detail}.vue` + `ui/components/{order-filter,appeal-dialog}.vue` + `api/orders.ts` |
| `apps/pc/src/billing/` | 新增 | `use-billing-gate.ts` / `use-billing-confirm.ts` / `format-money.ts` / `entitlement-spec.ts` |
| `apps/pc/src/auth/action-gate.ts` | 改动 | `PendingAuthAction` 加 `pendingChart?: ChartSnapshot` |
| `apps/pc/src/ai/ai-start-intent.ts` | 改动 | `StoredIntent` 加 `purchaseReturn?: { sessionId, draft }` |
| `apps/pc/src/modules/index.ts` | **不改** | `import.meta.glob` 自动发现 |
| `apps/pc/src/router/index.ts` | **不改** | 路由来自 manifest |
| `packages/contracts/src/app/` | 新增 | `billing.ts` 类型定义，从 `index.ts` 导出 |
| `apps/pc/src/modules/site/` | 改动 | 「套餐」「订阅与账单」两个置灰项换成真实链接 |

**`upgrade-confirm.vue` 是本轮唯一新增的展示组件**（BILL-025）：升级确认页要三行并排展示「新购金额 / 原到期日 / 顺延后到期日」，第四行渲染 `quotaNote`（额度怎么变），并在 `walletCredit` 非 0 时多一行「已转入账户余额」。它接 `POST /subscription/{id}/upgrade` 的预检响应（9.2.6），不自己算金额——`prorationLabel` 与 `quotaNote` 都由服务端生成，前端只渲染。

**为什么不改 `modules/index.ts` 与 `router/index.ts`**：3.5 已核实 `import.meta.glob('./*/manifest.ts')` 自动聚合，路由由清单驱动。改这两个文件是「不知道机制」的表现。

### 7.3 运营后台（agent-sys-web）

| 路径 | 新增/改动 | 说明 |
|---|---|---|
| `src/views/pay/order/` | 改动 | 补「业务订单视角」：订阅周期块、权益发放块、申诉记录块；筛选加 `subscriptionId` / `skuId` |
| `src/views/pay/refund/` | 改动 | 补「从申诉结论发起」入口 + 理由必填校验 |
| `src/views/trade/point-grant/` | 新增 | 补发积分表单（数量、来源、关联订单、理由）+ 二次确认 |
| `src/views/trade/reconcile/` | 新增 | 四类差异列表 + 差异详情 + 标记已处理 + 导出 |
| `src/views/trade/risk/` | 新增 | 风控处置记录列表（按会员/状态/触发规则筛）+ 人工解除（理由必填） |
| `src/views/infra/config/` | **不改代码，只加数据** | 计费配置项以 `category=billing` 落在既有页面；阈值调整即在此页（BILL-029） |
| `src/api/trade/` | 新增 | 与 `views/trade/` 一一对应 |
| `src/api/pay/order.ts` | 改动 | 补订阅维度字段 |

**为什么新建 `views/trade/` 而不是塞进 `views/pay/`**：`pay` 是 yudao 的通用支付模块页面，业务订单与对账不属于它。分成两个目录后，将来 `pay` 升级不会覆盖我们的改动。

## 8. 数据模型

### 8.1 表结构

#### 8.1.1 通用约定

| 约定 | 取值 | 依据 |
|---|---|---|
| 主键 | **`varchar(32)`，雪花 ID 字符串**，`@TableId` 不带自增 | DATA-001；2026-11-24 确认（见 [decisions.md](decisions.md) #10） |
| 审计字段 | **每张新表都必须有全部六列**，见下方清单 | DATA-002；2026-11-24 确认 |
| 金额 | `bigint`，存**最小单位** | BILL-007 |
| 币种 | 独立 `varchar(3)` 列（ISO 4217） | AC-A3 |
| 时区 | 全部 `timestamp without time zone`，应用层按 UTC 写 | 与现有表一致 |
| 逻辑删除 | `deleted smallint DEFAULT 0` | 与现有表一致 |
| 索引命名 | `idx_<表>_<列>` / `uk_<表>_<列>` | 便于 grep |

**每张新表必须带的列**（`BaseDO` / `TenantBaseDO` 已提供，DO 里不要再声明一遍）：

| 列 | 类型 | 填充方式 | 说明 |
|---|---|---|---|
| `id` | `varchar(32)` | 应用生成雪花 ID | 主键，不用自增 |
| `creator` | `varchar(64)` | `DefaultDBFieldHandler.insertFill` | 创建人；定时任务与渠道回调无登录上下文，写 `system` |
| `create_time` | `timestamp` | `DefaultDBFieldHandler.insertFill` | |
| `updater` | `varchar(64)` | `insertFill` + `updateFill` | 更新人 |
| `update_time` | `timestamp` | `insertFill` + `updateFill` | |
| `deleted` | `smallint` | `@TableLogic` | 逻辑删除，默认 0 |
| `tenant_id` | `varchar(32)` | 租户拦截器自动填 | **仅 `TenantBaseDO` 子类有**；`BaseDO` 子类没有这一列，必须登记 `ignore-tables`（8.1.18） |

**为什么主键必须是字符型而不是自增**：跨库、跨渠道、跨系统要能引用同一个 ID（`trade_order.id` 会出现在 `pay_order.merchant_order_id`、`trade_channel_event.payload`、运营后台 URL、以及将来可能的第三方回调里）。自增 ID 在分库与数据迁移时会重号，且会泄露业务量。

**为什么审计字段不能省**：订单与积分的争议处理要回答「谁在什么时候改了这一行」。`DefaultDBFieldHandler` 只在 `BaseDO` 上生效（`insertFill` 判断 `instanceof BaseDO`），所以只要 DO 继承 `BaseDO` 或 `TenantBaseDO`，五列会自动填；**唯一会漏的是定时任务**——它们没有登录用户，`creator` / `updater` 会留空，所以任务类里显式 `setCreator("system")`。这一点在 8.1.20 的迁移清单里有对应校验项。

**`trade_reconcile_batch` / `trade_reconcile_diff` / `trade_channel_event` 这三张表也必须有全部审计列**，不要因为「反正是机器写的」就省掉——它们正是出问题时唯一能回溯的证据。

**金额为什么不用 `decimal`**：渠道侧一律以最小单位整数交互（Stripe 的 `amount` 是整数、Waffo 的字符串最终也落整数），用 `decimal` 会引入一次无意义的缩放，并在浮点边界上出错。零小数币种的差异由 `CurrencyScale` 在边界处理。

#### 8.1.2 `trade_sku`（商品 / 档位）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `code` | varchar(32) | 业务码：`free` / `monthly` / `yearly` / `lifetime` / `point_pack_100` |
| `name` | varchar(64) | 展示名 |
| `type` | smallint | 1 免费 / 2 订阅 / 3 终身 / 4 积分包 |
| `period_type` | smallint | 0 无 / 1 月 / 2 年 / 3 终身 |
| `period_count` | int | 周期数（订阅=1；渠道需要时换算成间隔月数） |
| `sort` | int | 展示顺序 |
| `status` | smallint | 0 下架 / 1 上架 |
| 审计字段 | | |

**索引**：`uk_trade_sku_code(code)`；`idx_trade_sku_status_sort(status, sort)`。

**为什么 `period_type` 用枚举而不是直接存「间隔月数」**：AC-K4 要求用户视角是「月 / 年 / 终身」，渠道视角可能是「月 + 间隔 12」。存语义、由适配层换算，比存渠道表达更能抵御换渠道。

**本期一共五个档位（`trade_sku` 五行种子）**，这是全部在售商品，没有第六个：

| `code` | `type` | `period_type` | 卖的是什么 | 权益来源 | 不包含 |
|---|---|---|---|---|---|
| `free` | 1 免费 | 0 无 | 免费档本身**不是商品、不下单**，它只是「没有付费档」时的默认档位 | 每日额度（`member_quota_daily`，AC-C1）+ 模板里 1～5 的取值 | 导出（AC-A8 可见不可执行）；无周期额度 |
| `monthly` | 2 订阅 | 1 月 | 一个月的周期权益，可自动续费 | 周期额度 + 追问轮数 + 档案上限 + 导出 + 分享，五维各一行（`entitlement_type` 1～5） | 不产生购买积分；到期后本周期剩余额度失效 |
| `yearly` | 2 订阅 | 2 年 | 与月度同结构，周期为一年（`period_count` 存 1，渠道侧换算成 12 个月间隔） | 同月度 | 同上 |
| `lifetime` | 3 终身 | 3 终身 | 一次性买断，不随任何到期事件失效（AC-F6） | 同付费档五维；`expire_time` 恒 `NULL` | 不产生购买积分；不可重复购买（AC-A5） |
| `point_pack_100` | 4 积分包 | 0 无 | 一次性买 N 点积分，长期有效 | **只有一行** `entitlement_type=6`（发放量），没有 1～5 | 不产生订阅、不产生周期额度、不进套餐对比表 |

**五个档位里只有四个能下单**：`free` 是默认态而不是商品——它没有 `trade_price` 行，`#1 /plan/list` 把它列出来只为让对比表有五列（AC-A1「同时呈现免费版」），`#6` 对 `skuCode=free` 直接拒绝（`1_060_000_001` 档位已下架/不可购）。

**`point_pack_100` 是一个 SKU 还是多个，取决于运营**：`uk_trade_sku_code` 只保证 code 唯一，不做数量约束。上多少个积分包档位（100 点 / 500 点 / 1000 点）是运营决策，每加一个就多一行 `trade_sku` + 多行 `trade_price` + 一行 `entitlement_type=6`，**不改代码**（5.2 第 9 条「商品与权益的关系是数据」）。表里写 `point_pack_100` 只是给 `code` 一个合法示例（9.2.3 的路径参数示例用到它）。

**五个档位共 5 类商品，不是 5 个套餐页**：AC-A1 要求一页呈现全部五类，`#1 /plan/list` 一次返回，前端不按档位分页。

#### 8.1.3 `trade_price`（多币种价格）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `sku_id` | varchar(32) | 外键 → `trade_sku.id` |
| `currency` | varchar(3) | ISO 4217 |
| `amount` | bigint | 最小单位 |
| `tax_inclusive` | smallint | 0 不含税 / 1 含税（AC-J1） |
| `enabled` | smallint | 0 停止对外展示 / 1 正常（AC-A10 要求保留不删） |
| `version` | int | 调价时 +1，订单快照记该值（AC-A6） |
| 审计字段 | | |

**索引**：`uk_trade_price_sku_currency(sku_id, currency)`；`idx_trade_price_currency_enabled(currency, enabled)`。

**这条唯一索引是 AC-A3 的落地**：同一档位同一币种只能有一个价格，多币种靠多行。`enabled=0` 而不是删行，是 AC-A10 的直接要求。

#### 8.1.4 `trade_entitlement_template`（权益模板）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `sku_id` | varchar(32) | 外键 |
| `entitlement_type` | smallint | 1 周期额度 / 2 追问轮数 / 3 档案上限 / 4 导出 / 5 分享 / **6 积分包发放量** |
| `value` | bigint | 数值；`-1` 表示不限（AC-A11 要求「不限」显式写出） |
| `cost` | int | 该档位下这个动作的消耗值（AC-C2 的公开口径） |
| 审计字段 | | |

**索引**：`uk_trade_entitlement_sku_type(sku_id, entitlement_type)`。

**为什么 `value = -1` 表示不限而不是 `NULL`**：AC-A11 明确要求对比表写「不限」不写空白。`NULL` 在 SQL 与前端都会退化成「没有这一项」，`-1` 是显式值。

**`entitlement_type = 6` 是 2026-11-24 补的一行，它只出现在 `sku.type=4`（积分包）的行上**：积分包要发多少点，在此之前**没有位置可存**——五个维度里没有一个是「发 N 点积分」，`trade_sku` 也没有数量列。少了这一行，积分包订单支付成功后无处可发（见 10.3 的发放分派表）。

**它不进套餐对比表**：AC-A2 的对比表固定五个维度（1～5），`#1 /plan/list` 的 `entitlements` 数组按 `entitlement_type IN (1,2,3,4,5)` 过滤。第 6 行只被 `notifyPaid` 的发放逻辑读，不被 `#1` / `#3` 读——**同表不同读者**，这是它有别于前五行的唯一之处。

**为什么复用模板表而不是在 `trade_sku` 加 `point_amount` 列**：积分包的「发多少点」在语义上就是「这个档位的一项权益取值」，与周期额度同构；放进 `trade_sku` 会让 `trade_sku` 出现一列只对 `type=4` 有意义的字段，其余四类恒为 0。复用模板表则五类商品共用一套「档位 → 权益取值」模型，`uk_trade_entitlement_sku_type` 天然保证一个积分包只有一行发放量。

#### 8.1.5 `trade_order`（业务订单）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `no` | varchar(32) | 对用户可见的订单号 |
| `user_id` | varchar(32) | 会员 ID |
| `sku_id` | varchar(32) | |
| `sku_name` | varchar(64) | 快照 |
| `currency` | varchar(3) | **下单时锁定**（AC-A7） |
| `amount` | bigint | 应付（最小单位） |
| `tax_amount` | bigint | 渠道算出的税额（AC-K16） |
| `price_version` | int | 下单时的 `trade_price.version`（AC-A6） |
| `period_type` | smallint | 下单时的周期类型快照（0 无 / 1 月 / 2 年 / 3 终身），**叠加与退款都要用它** |
| `period_count` | int | 下单时购买的周期数快照（1 或 12） |
| `status` | smallint | 0 待支付 / 10 已支付 / 20 已取消 / 30 已关闭 / 40 已退款 |
| `pay_state` | smallint | 渠道侧支付进展：0 未发起 / 1 待认证 / 2 渠道处理中 / 3 成功 / 4 失败 / 5 **已放弃**（**不是订单状态**，见下方说明） |
| `pay_fail_code` | varchar(64) | 渠道原始失败码（`authentication_required` / `card_declined` / …），空表示无失败。只用于决定文案与排障，不参与状态迁移 |
| `refund_amount` | bigint | 已退金额（「部分已退」的载体，不是状态） |
| `wallet_amount` | bigint | 本单用钱包余额抵扣的金额（最小单位）；`0` 表示未用。**2026-11-24 新增**，见 10.5.1 |
| `wallet_currency` | varchar(3) | 抵扣所用币种，与 `currency` 相同（钱包按币种分账户，10.5.1） |
| `pay_order_id` | varchar(32) | → `pay_order.id` |
| `subscription_id` | varchar(32) | 订阅类订单关联（本单产生的订阅） |
| `upgrade_from_subscription_id` | varchar(32) | **升级单专用**：被升级的原订阅 ID；为空表示普通购买（BILL-025） |
| `order_kind` | smallint | 1 新购 / 2 续费 / 3 升级 / 4 补购积分包（用于列表筛选与对账分类） |
| `expire_time` | timestamp | 创建 + 23h（AC-D3） |
| `paid_time` | timestamp | 渠道确认时间 |
| `idempotency_key` | varchar(32) | 下单幂等（BILL-020） |
| `policy_version` | varchar(32) | 下单时勾选确认的条款版本（AC-H2 的举证依据） |
| `policy_agreed_time` | timestamp | 勾选「立即开通 + 确认失去撤回权」的时刻（AC-H2） |
| 审计字段 | | |

**索引**：`uk_trade_order_no(no)`；`uk_trade_order_idem(user_id, idempotency_key)`；`idx_trade_order_user_status(user_id, status, create_time)`；`idx_trade_order_expire(status, expire_time)`（关单扫描用）；`idx_trade_order_subscription(subscription_id)`；`uk_trade_order_upgrade(upgrade_from_subscription_id, sku_id) WHERE status = 10 AND deleted = 0`（**部分唯一索引**，只约束已支付的升级单，防止同一原订阅对同一目标档位重复顺延；未支付与已退款的单不参与，因为用户可能先取消再重试）。

```sql
CREATE UNIQUE INDEX uk_trade_order_upgrade
  ON trade_order (upgrade_from_subscription_id, sku_id)
  WHERE status = 10 AND deleted = 0 AND upgrade_from_subscription_id IS NOT NULL;
```

**为什么订单自带 `sku_name` / `currency` / `amount` / `period_*` 快照**：AC-A6 要求「调价前已创建的订单按创建时的价格结算」。若订单只存 `sku_id`，调价后历史订单的金额会跟着变。

**`period_type` / `period_count` 是 2026-11-24 新增的两列**，因为升级改「叠加购买」（BILL-025）后，两个地方要用它：升级时把 `trade_subscription.current_period_end` 往后推「这个订单买了多久」，退款时按「这个订单还剩几个周期」计算应退金额。没有这两列就只能去 join `trade_sku`，而 `trade_sku` 会被运营改动。

**`pay_state` 为什么不能塞进 `status`（AC-K12 的落点）**：`status` 是**订单生命周期**（待支付 → 已支付 / 已取消 / 已关闭 / 已退款），五个值互斥且是用户能理解的业务阶段；`pay_state` 是**同一次支付尝试的进展**，它会在「待支付」这一个状态内部反复变化。把 3DS 认证做成第六个 `status` 会破坏 AC-D2「任一时刻只处于一种状态」的语义——「等待认证」的订单在业务上仍然是「待支付」，用户仍可取消、仍会被 23 小时关单。

两个字段的关系是**一对多**：`status=0` 时可以经历 `pay_state` 的 0 → 1 → 2 → 3（成功则 `status` 变 10）或 0 → 1 → 4（失败回 0，可重试）或 0 → 1 → 5（用户放弃认证）。**`status` 只由 `pay_state=3` 或渠道明确失败/取消驱动**，`pay_state` 的中间值一律不改 `status`。

**`pay_state=5` 叫「已放弃」而不是「已取消」，是为了不和 `status=20 已取消` 撞名**：两者含义相反——`status=20` 是终态，不可再支付（AC-D5 的显式取消）；`pay_state=5` 时订单仍是待支付（`status=0`），会员可以用同一 `orderNo` 重新支付（AC-E4）。同名会让写文案和写测试的人各自理解成另一半。

**为什么不用 `PayOrderStatusEnum` 加值**：它是 yudao 的通用枚举（`WAITING` / `SUCCESS` / `REFUND` / `CLOSED`），被 `pay` 模块全部渠道共用。给它加 `REQUIRES_ACTION` 等于要求微信、支付宝两个 `PayClient` 也处理这个值，而它们永远不会返回。**渠道特有的中间态落在业务侧，不进通用枚举**——这也是 14.3 第 3 项「新增枚举值不影响既有分支」的反面应用：能加的是「新增渠道码」，不能加的是「改变既有状态机形状」。

#### 8.1.6 `trade_subscription`（订阅）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | |
| `sku_id` | varchar(32) | 当前档位 |
| `status` | smallint | 1 未生效 / 2 生效中 / 3 续费失败 / 4 已取消 / 5 已过期（BILL-003） |
| `channel_code` | varchar(16) | `stripe` / `waffo` |
| `channel_subscription_id` | varchar(64) | 渠道订阅号 |
| `channel_status` | varchar(32) | 渠道原始状态（仅排障） |
| `currency` | varchar(3) | |
| `amount` | bigint | 每期金额快照 |
| `auto_renew` | smallint | 0 关 / 1 开（AC-F4） |
| `current_period_start` | timestamp | |
| `current_period_end` | timestamp | 到期扫描依据（AC-F3） |
| `pending_sku_id` | varchar(32) | 降级目标（AC-F8） |
| `pending_effective_at` | timestamp | 降级生效时间 |
| `cancel_reason` | varchar(32) | `USER` / `MERCHANT` / `CHANNEL` / `PLATFORM` / `REFUND_TERMINATED`（AC-K10 / F9） |
| `price_version` | int | |
| 审计字段 | | |

**索引**：`uk_trade_subscription_channel(channel_code, channel_subscription_id)`；`idx_trade_subscription_user(user_id, status)`；`idx_trade_subscription_expire(status, current_period_end)`。

**终身档的处理**：`period_type=LIFETIME` 的 SKU 也写一行订阅，但 `current_period_end = NULL`。到期扫描按 `current_period_end IS NOT NULL` 过滤，天然跳过终身（AC-F6）。

#### 8.1.7 `member_point_grant`（积分批次）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | |
| `source_type` | smallint | 1 套餐周期 / 2 购买 / 3 运营补发（AC-B3） |
| `source_id` | varchar(32) | 套餐周期发放填**订阅 ID**；购买填订单 ID；运营补发填操作 ID（AC-I4） |
| `total` | int | 发放总量 |
| `remaining` | int | 剩余可用 |
| `effective_time` | timestamp | **可用起点，同时是该周期的去重键**。周期发放一律填「这一周期的开始日」：自动续费时 = 支付确认时刻（新周期即刻开始），提前续费时 = 原 `current_period_end`（顺延后的新周期开始日）。购买 / 补发为 `NULL`（立即可用，且不参与周期去重），见 10.4 |
| `expire_time` | timestamp | 周期发放填周期结束；购买/补发为 `NULL`（AC-B4） |
| `status` | smallint | 1 可用 / 2 冻结 / 3 已耗尽 / 4 已过期 / 5 已冲正 |
| 审计字段 | | |

**索引**：`idx_point_grant_fifo(user_id, status, effective_time, expire_time)`（扣减先按生效时间、再按到期时间升序）；`idx_point_grant_source(source_type, source_id)`（追溯用）；`uk_point_grant_period(source_type, source_id, effective_time)`（**同一来源的同一周期只发一次**，10.4 的重复投递防护依赖它；`source_id` 为购买订单 ID 时 `effective_time` 为 `NULL`，此时该索引不约束——PostgreSQL 的唯一索引允许多个 `NULL`，正好符合「同一订单可以发多个批次」）

**`effective_time` 是 2026-11-24 补的一列，它解决的是 AC-F11 的一个实现空档。** 条文要求「新周期额度在新周期开始时发放」，同时又要求「支付成功即确认续期生效」——两条并不矛盾，但**没有这一列就实现不出来**：若支付当刻就发放，提前 30 天续费的用户会同时持有两个周期的额度，直接违反 AC-B4「周期额度不跨周期累积」；若等周期到了再发，就需要一个调度器（而 5.5 的结论是能惰性就别上调度器）。加一列 `effective_time` 之后两条都成立：**行在支付当刻就写入（有记录、可追溯、可补偿，到期日也立即更新），但要到 `effective_time` 之后才参与扣减**。扣减查询的过滤条件是 `status=1 AND (effective_time IS NULL OR effective_time <= now()) AND (expire_time IS NULL OR expire_time > now())`，一行 WHERE 完成，不需要定时任务。

**为什么 `effective_time` 不给购买/补发积分填值（留 `NULL` 而不是填 `create_time`）**：填 `create_time` 会让「立即可用」和「某个具体时刻生效」两种语义混在一个值里，判 `<= now()` 时还要额外考虑时钟偏差与写入延迟。`NULL` 是显式的「无生效约束」，与 `expire_time IS NULL` 表示「永不过期」是同一套约定。

**为什么批次与流水分开**：AC-B4 要求两类积分有效期不同、且周期额度不跨周期累积。只有批次能表达「这一百点是哪次发放的、什么时候过期、还剩多少」。流水只记录「变了多少」，不承载有效期。

#### 8.1.8 `member_point_record`（积分流水，复用现有表）

现有字段（`user_id` / `biz_id` / `biz_type` / `title` / `description` / `point` / `total_point`）已够用，**不改表**。新增两列：

| 字段 | 类型 | 说明 |
|---|---|---|
| `grant_id` | varchar(32) | 关联批次，便于从流水定位批次 |
| `frozen_point` | int | 变动时的冻结量快照（AC-B7 明细展示） |

**索引**：新增 `idx_point_record_grant(grant_id)`。

**为什么加 `grant_id`**：AC-I4 要求「任何变化都能定位到来源」。只有 `biz_id`（订单号）不够——一次订单可能发多个批次。

#### 8.1.9 `trade_entitlement_log`（权益发放日志）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | |
| `order_id` | varchar(32) | 来源订单（AC-D7 反向追溯） |
| `subscription_id` | varchar(32) | |
| `entitlement_type` | smallint | |
| `amount` | bigint | 发放量 |
| `channel_confirmed_at` | timestamp | 渠道确认时刻（AC-I7 时延指标左端） |
| `granted_at` | timestamp | 实际发放时刻（右端） |
| 审计字段 | | |

**索引**：`idx_entitlement_log_user(user_id, create_time)`；`idx_entitlement_log_order(order_id)`。

**为什么单独一张表而不复用流水**：权益不只有积分（还有追问轮数、档案上限、导出开关），这些不进积分流水。且 AC-I7 的「到账时延」需要两端时间，积分流水没有这个概念。

#### 8.1.10 `trade_refund`（退款 / 拒付）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `order_id` | varchar(32) | |
| `user_id` | varchar(32) | **冗余会员 ID**，拒付按会员做窗口计数（BILL-028）时不 join 订单 |
| `pay_refund_id` | varchar(32) | → `pay_refund.id` |
| `channel_dispute_id` | varchar(64) | 拒付时渠道给的争议号；唯一索引防同一争议重复落库 |
| `source` | smallint | 1 会员申请 / 2 拒付 / 3 运营操作 / 4 自动（未开通） |
| `amount` | bigint | |
| `currency` | varchar(3) | 与订单一致，退款也要带币种 |
| `reason` | varchar(255) | 运营发起时必填（AC-I8） |
| `dispute_at` | timestamp | 拒付发生时刻（渠道事件时间，不是落库时间）；窗口计数用它 |
| `status` | smallint | 1 处理中 / 2 成功 / 3 失败 |
| 审计字段 | | |

**索引**：`idx_trade_refund_order(order_id)`；`idx_trade_refund_status(status, create_time)`；`idx_trade_refund_dispute(user_id, source, dispute_at)`（**拒付窗口计数的唯一索引**，见 10.9）；`uk_trade_refund_dispute(channel_dispute_id)`（同一争议只落一行，`NULL` 不参与唯一）。

**为什么 `user_id` 与 `dispute_at` 是冗余**：窗口计数是「这个会员在过去 24 小时 / 7 天内被拒付了几次」。若只存 `order_id`，每次计数都要 `join trade_order`，而拒付处置发生在支付回调的同步链路里（9.4.1 第 5 步），多一次 join 就是多一次锁等待。`dispute_at` 不能用 `create_time` 代替——渠道事件可能延迟投递，`create_time` 是「我方收到的时间」，会让窗口边界失真。

#### 8.1.11 `trade_appeal`（申诉）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `order_id` | varchar(32) | |
| `user_id` | varchar(32) | |
| `type` | smallint | 1 重复扣款 / 2 未到账 / 3 未生效 |
| `description` | varchar(1000) | |
| `status` | smallint | 1 已提交 / 2 已受理 / 3 已结论 |
| `accepted_at` | timestamp | 4 小时回执时刻（AC-H1） |
| `concluded_at` | timestamp | 48 小时结论时刻 |
| `conclusion` | smallint | 1 维持 / 2 退款 / 3 补发 |
| `conclusion_note` | varchar(500) | **2026-11-24 新增**：结论说明，必填。AC-H1 要求「结果通知会员」，只给一个枚举值会员看不懂为什么 |
| `grant_id` | varchar(32) | **2026-11-24 新增**：结论为「补发」时指向 `member_point_grant.id`，供 `#21` 让会员点到具体那笔发放 |
| 审计字段 | | |

**索引**：`idx_trade_appeal_user(user_id, status)`；`idx_trade_appeal_sla(status, create_time)`（超时扫描用）。

**`conclusion_note` / `grant_id` 为什么是 2026-11-24 补的**：`conclusion` 三选一此前**只有「退款」有执行路径**（`#26` 回填结论），「维持」与「补发」既没有执行代码，也没有让会员知道结果的载体。两个字段把「结论」从「一个枚举值」变成「一句能读懂的话 + 一笔可点的发放」。

#### 8.1.12 `trade_channel_event`（渠道事件，幂等）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `channel_code` | varchar(16) | |
| `event_id` | varchar(128) | 渠道事件 ID |
| `event_type` | varchar(64) | |
| `payload` | text | 原始报文（排障用） |
| `status` | smallint | 1 已接收 / 2 已处理 / 3 失败 |
| `processed_at` | timestamp | |
| 审计字段 | | |

**索引**：`uk_trade_channel_event(channel_code, event_id)`（BILL-009 的核心）。

**表增长处理**：`payload` 保留 90 天后清空（只留 `status` 与时间），由 `@Scheduled` 每周执行。不删行——AC-I4 要求可追溯。

#### 8.1.13 `member_notice`（会员通知）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | **字符串主键**，`UUID` 去掉横线（与 `member_point_grant` / `trade_*` 一致；不用自增 `bigint`，因为通知会跨环境导出与合并） |
| `user_id` | varchar(32) | |
| `type` | smallint | 1 支付成功 / 2 续费成功 / 3 即将到期 / 4 已到期 / 5 退款 / 6 拒付 / 7 申诉结论 / 8 单方取消 |
| `title` | varchar(128) | |
| `content` | varchar(1000) | |
| `action_path` | varchar(255) | 可点击的去处（AC-I1） |
| `read_at` | timestamp | 已读时刻 |
| `dedupe_key` | varchar(64) | 防重复打扰（AC-F3「同周期不重复」） |
| 审计字段 | | `creator` / `create_time` / `updater` / `update_time` / `deleted` 五列，继承 `TenantBaseDO`（同时带 `tenant_id`） |

**索引**：`uk_member_notice_dedupe(user_id, dedupe_key)`；`idx_member_notice_user(user_id, read_at, create_time)`。

**为什么不复用 `system_notice`**：3.3 已核实它是**公告表**——`NoticeDO` 只有 `id` / `title` / `type` / `content` / `status`，没有 `user_id`、没有已读状态、只有 admin 端接口，`/push` 通过 websocket 推给在线的**后台用户**。它承载的是「管理员/租户」的公告，与「发给某个会员、他能查历史、他知道自己读过没有」是两种对象。

**为什么也不复用 `system_notify_message`（这是更接近的一个，必须单独说清）**：`system_notify_message` 确实有 `user_id` / `user_type` / `read_status` / `read_time` / `tenant_id`，也有 `NotifyMessageSendApi.sendSingleMessageToMember` 这个现成的会员发送入口——从字段看它比 `system_notice` 接近得多。不复用有四条理由，每条都能落到代码：

1. **`user_type` 是二值枚举，不是会员专属。** 该表同时承载 admin 与 member 两类接收者（`user_type` 区分），而 `trade` 的通知**只发给会员**。复用它意味着每一条查询都要带 `user_type = 2`，一旦漏写就会把后台通知混进会员的列表。
2. **模板表是它的必要前提，本期不建模板。** `system_notify_message` 的 `template_id` / `template_code` / `template_content` 三列指向 `system_notify_template`，发送时必须先有模板行。本期的八类通知文案由 `trade` 侧直接生成（金额、日期、订单号都在文案里，见 AC-I1 的「可直接操作的去处」），建一套模板等于多维护一份「文案在数据库里」的间接层，而运营改文案的需求并不存在。
3. **去重键无处安放。** AC-F3 要求「同一周期内不重复打扰」，落地靠 `dedupe_key`（如 `renew_remind:{subscriptionId}:{periodEnd}`）。`system_notify_message` 没有这一列，加列等于改 yudao 的通用通知表——那张表被 admin 侧多条链路使用，加列的风险面远大于新建一张表。
4. **它没有会员端接口。** 3.3 已核实 `NotifyMessageController` 只有 `controller/admin/notify/` 一份（`/system/notify-message/my-page`、`/update-read`、`/update-all-read`、`/get-unread-count`），`controller/app/` 下只有 dict / ip / tenant。要在会员端用它，得新建会员端控制器；既然控制器要新建，表也就没必要硬套。

**结论与用户 2026-11-24 的裁定一致**：`system_notice` 归管理员与租户，会员通知单独建 `member_notice`，字符串主键 + 五列审计字段。`NotifyMessageSendApi` 因此**不在 `trade` 的 Feign 列表里**（7.1.1 的 `RpcConfiguration` 不含它），`trade` 自己写 `member_notice`。

#### 8.1.14 `trade_reconcile_batch` / `trade_reconcile_diff`（对账）

| 表 | 关键字段 |
|---|---|
| `trade_reconcile_batch` | `id` / `biz_date` / `channel_code` / `status`（1 运行中 / 2 完成 / 3 失败）/ `total_count` / `diff_count` / `started_at` / `finished_at` |
| `trade_reconcile_diff` | `id` / `batch_id` / `diff_type`（1 金额不符 / 2 状态不符 / 3 渠道有本站无 / 4 本站有渠道无）/ `local_id` / `channel_id` / `detail`（json）/ `handled` / `handle_note` |

**索引**：`uk_reconcile_batch_date(biz_date, channel_code)`；`idx_reconcile_diff_batch(batch_id, diff_type, handled)`。

**为什么差异表不自动改单**：AC-I2 明确要求「不自动修改订单状态」。差异是给人看的线索，不是自动修复的输入。

#### 8.1.15 两个额度计数器：`member_quota_daily` 与 `insight_session.round_count`

AC-C8 的判定表把「AI 解读」与「AI 追问」拆成两行，两者的额度维度不同：解读按**天**计（AC-C1），追问按**会话**计（AC-A11）。两个计数器生命周期完全不同，因此一个新建表、一个加列。

**(1) `member_quota_daily`（免费档每日额度，新建表）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | |
| `date_key` | varchar(10) | `YYYY-MM-DD`（UTC） |
| `used` | int | 当日已用 |
| `quota_limit` | int | 当日上限（快照） |

**列名是 `quota_limit` 而不是 `limit`（2026-11-24 修正）**：`LIMIT` 是 PostgreSQL 的完全保留字，`CREATE TABLE ... (used int, limit int)` 直接报「语法错误 在 limit 或附近」；加双引号能建表，但 MyBatis-Plus 生成的 `SELECT` / `UPDATE` 不给列名加引号，运行期一样会炸。改名是唯一能同时满足「建表成功」与「MP 自动 SQL 可执行」的方案，语义不变。

**索引**：`uk_member_quota_daily(user_id, date_key)`。

**为什么用表而不是 Redis 计数**：AC-C1 要求「前一日未用完的额度不累积」且「按会员时区重置」。表能保留历史（用于 AC-I7 的指标），Redis 过期即丢。读时 `date_key != 今日` 视为已重置，不需要定时清理。

**谁写 `used`（这是本表唯一的写入点，写错会导致免费档额度永不耗尽）**：

| 环节 | 位置 | 行为 |
|---|---|---|
| 读 | `BillingGateService.check(INSIGHT)` | `SELECT used, quota_limit WHERE user_id=? AND date_key=今日`。**无行视为 `used=0`**，`quota_limit` 取当前档位模板值——不预先建行 |
| 预扣 | **不写本表** | 预扣只动 `member_point_record`（`PENDING`）与 `member_point_grant.remaining` |
| 确认 | `BillingLedgerService.commit(reserveId)` | 若本次扣减落在日额度桶：`INSERT ... ON CONFLICT (user_id, date_key) DO UPDATE SET used = member_quota_daily.used + 1`，`quota_limit` 只在 INSERT 分支写（快照） |
| 释放 | **不写本表** | 中断 / 失败 / 连接断开都不消耗日额度（AC-C5「只有成功产出才扣减」） |
| 重置 | **无写入** | `date_key != 今日` 的行不被读，新的一天从 `used=0` 重新开始。不删旧行、不改旧行 |

**为什么在 `commit` 而不是 `reserve` 加**：AC-C5 明确「只有成功产出才扣减」。在预扣时加，一次模型超时就会白烧掉一个免费额度——这正是 AC-C5 要禁止的。这也与积分扣减同一时刻、同一事务，两条计数不会分叉。

**为什么用 `ON CONFLICT DO UPDATE` 而不是先查后改**：每天第一次消耗时行不存在，需要 INSERT；之后每次都是 UPDATE。写成「查不到就插、查到就改」在两请求并发时会产生唯一索引冲突（第二个 INSERT 失败）。`ON CONFLICT` 一条语句同时覆盖两种情况，且 `used = used + 1` 是数据库侧自增，不存在丢更新。

**`quota_limit` 是快照，不在每次读取时重算**：运营当天改了 `trade_entitlement_template.value`，已建的当日行不改。理由是「当天把上限调低会让已经用过的人立刻超限」，那是追溯性惩罚。次日新行取新值。同理，会员当天从免费档升到付费档后，日额度桶不再参与判定（付费档走周期额度），这张表的当日行原样留着、不再被读写；次日若仍在付费档，就不会再建行。

**日额度与积分的扣减顺序**：日额度是免费档的「周期额度」等价物，所以 AC-C3 的顺序对免费档同样成立——**先日额度，后积分余额**。免费档会员若通过积分包获得了积分，日额度用完后仍可继续用积分，不会出现「有积分却用不了」。判定在 `BillingLedgerService.consume()` 里按桶顺序走，与 AC-C3 同一处代码。

**并发不处理**：两个并发请求都读到 `used = quota_limit-1`，都会通过判定、都会 +1，结果是 `used = quota_limit+1`，多给一次。概率与后果与 8.1.15(2) 的 `round_count` 同源（前端流式期间禁用输入框，本项目未发生过；后果是多给一次免费解读，不是资损）。按 CLAUDE.md §7 第 3 条不为此加锁。要收紧时把判定改成 `UPDATE ... WHERE used < quota_limit` 并看受影响行数，一行 WHERE 即可。

**(2) `insight_session.round_count`（会话轮数，复用现有表，加一列）**

`insight_session` 是 `miniapp` 模块的现有表（`ArchiveInsightSessionDO`，落 `agent-sys` 库，与 `member` / `pay` 同库），现有列：`id` / `module` / `chart_json` / `context_json` / `user_id` / `record_id` / `conversation_id` / `chart_schema_version` / `client_type` / `create_time` / `last_access_time` / `expire_time`。**加一列**：

| 字段 | 类型 | 说明 |
|---|---|---|
| `round_count` | int | 本会话已产生的轮数（含首轮），`NOT NULL DEFAULT 0` |

**列名用 `round_count` 而不是 `follow_up_used`**：存「总轮数」比存「追问数」少一个概念。追问轮数 = `max(0, round_count - 1)`，这个减法只在 `BillingGateService` 里做一次；若存 `follow_up_used`，`miniapp` 加计数时就得先判断「这是不是首轮」才能决定加不加，把判定分散到两个模块。**存事实、把解释放在用它的那一处**，与 AC-C2「口径与扣减同源」是同一条原则。

**为什么是一列而不是一张新表**：这个计数器的生命周期**就是**会话的生命周期——AC-A11 明确「按会话计，不按天计」，会话 2 小时过期（`InsightSessionStore.TTL`）后计数归零，正是要求的行为。新建一张 `trade_follow_up` 表要自带 TTL 清理、租户列、审计列、与 `insight_session` 的对齐逻辑，而这四件事全都能由「跟着会话行一起过期」免费得到。**这是「第二处真实出现才抽象」的反向应用**：不是「以后可能要单独统计追问」就提前建表。

**计数在哪里加、在哪里读**：

| 环节 | 位置 | 行为 |
|---|---|---|
| 判定 | `BillingGateService.check(FOLLOW_UP)` | 先判权益（`max(0, round_count-1) < 模板 value`），后判额度（AC-C8 顺序）；`value = -1` 时不限 |
| 读计数 | 新增 `miniapp.InsightSessionApi.getRoundCount(sessionId, userId)` | `trade → miniapp`，与 `ArchiveApi` 同批（`yudao-module-miniapp-api` 目前只有 `package-info.java`，7.1.2 已列） |
| 加计数 | `AppInsightController.chat` 在 **SSE 正常结束**后 `round_count += 1` | 只有 `miniapp` 知道一轮真的产出了；`trade` 不写这张表 |

**为什么由 `miniapp` 加计数而不是 `trade`**：计数的语义是「这一轮真的产出了」，判据是 SSE 流正常结束（`DONE` 帧），这个信号只存在于 `miniapp` 的转发循环里。若让 `trade` 加，`trade` 就得知道流什么时候结束——那等于把 SSE 的转发职责搬进计费模块。**并且这样保持了依赖方向单向**：`trade → miniapp`（读计数、数档案），`miniapp` 不依赖 `trade`（6.2.3、7.1.2 的既有约定）。

**首轮怎么算**：`round_count` 从 0 起，**首轮产出后变 1**。首轮消耗的是「解读额度」（AC-C1 的日额度或周期额度），追问额度从第二轮起生效——判定式 `max(0, round_count - 1) < limit` 在 `round_count=0`（首轮）与 `round_count=1`（已聊完首轮）时都成立，所以首轮永远不被追问上限拦住。

**不能用 `conversationId` 是否为空来区分首轮**：3.5 已核实前端在**进入页面时**就生成了 `conversationId`（`agent-chat.vue:271`，`newConversationId()`），首轮请求就带着它。**按 `conversationId` 判首轮会让首轮被算成追问**：付费档少一轮、免费档直接打不开。`round_count` 是唯一可靠的依据。

**并发的实际风险与不处理的理由**：同一会话内并发两个追问请求，可能都读到 `round_count = 10`（上限 10 → 已用 9 次追问）后各加一次，变成 12。按 CLAUDE.md §7 第 3 条先看概率：前端在流式输出期间禁用输入框（`agent-chat.vue` 的单飞约束），用户要触发并发只能开两个标签页且都在同一会话内——这在本项目没有发生过，且后果是「多给一轮」，不是资损。**因此不加锁、不做 CAS**。真要收紧时改成 `UPDATE insight_session SET round_count = round_count + 1 WHERE id = ? AND round_count < ?`，受影响 0 行即拒绝，一行 WHERE 就能关掉这个窗口。

**会话过期后追问上限会重置，这是既定行为不是漏洞**：`InsightSessionStore` 的 TTL 是 2 小时，每次读取都顺延（`touch`）。超过 2 小时没有交互后会话行过期，`getRoundCount` 查不到行、返回 0，追问额度重新可用。**这正是 AC-A11「按会话计」的字面含义**——新会话就是新额度，与「开新会话」这个次出口是同一件事。要写清楚的原因是：测试时若按「一个会员一天内追问次数有限」去测，会把这个行为判成缺陷。同时它也是这套设计的真实上限：**「按会话计」的追问限制只能约束一次连续对话的深度，不能约束一个会员的总用量**——总量由周期额度（`PERIOD_QUOTA`）约束，两者是两个维度（requirements.md 的术语表已写明）。

#### 8.1.16 `trade_gate_trace`（拦截留痕）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | |
| `action` | varchar(32) | 动作码 |
| `reason` | smallint | 1 权益不足 / 2 额度不足 |
| `required` / `available` | bigint | 差额计算依据 |
| 审计字段 | | |

**索引**：`idx_gate_trace_user_reason(user_id, reason, create_time)`。

**用途**：AC-I7 的「触发过额度不足提示」与「区分档位/额度两类」全靠这张表。它是**唯一**的指标数据来源，不另建统计表（BILL-024）。

**保留与归档（BILL-030）**：默认保留 `billing.gate_trace.retain.days`（365）天。到期数据**不直接删**，而是搬到同构的 `trade_gate_trace_archive`（字段完全相同，多一列 `archived_at`），再由 `@Scheduled` 每季度把归档表中超过 `billing.gate_trace.archive.retain.days`（默认 1095，三年）的行删除。

**为什么不直接删**：AC-I7 的「到期流失率」需要跨年度对比；如果一年就删，第二年的对比永远缺一半。归档表与主表同构，是因为查询代码可以只换表名复用——不需要为「查历史指标」写第二套 SQL。

#### 8.1.17 `trade_risk_action`（风控处置记录）

拒付计数本身不建表——它是对 `trade_refund` 的滚动窗口查询（`source=2 AND user_id=? AND dispute_at >= ?`）。**处置结果**要落表，因为它是「有开始、有到期、可人工解除」的状态。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | varchar(32) PK | |
| `user_id` | varchar(32) | 被处置的会员 |
| `action_type` | smallint | 1 限制新增购买 / 2 限制新增解读（预留） |
| `trigger_code` | varchar(32) | 触发规则码：`DISPUTE_DAILY` / `DISPUTE_WEEKLY` / `OPS_MANUAL` |
| `trigger_count` | int | 触发时的窗口内拒付次数（审计与申诉举证） |
| `window_start` / `window_end` | timestamp | 触发窗口 |
| `effective_at` | timestamp | 处置开始 |
| `expire_at` | timestamp | 处置到期；**必填**，不允许「永久」 |
| `released_at` | timestamp | 人工解除时刻（为空表示未解除） |
| `released_by` | varchar(32) | 解除人（运营账号 ID） |
| `release_reason` | varchar(255) | 解除理由 |
| `status` | smallint | 1 生效中 / 2 已到期 / 3 已人工解除 |
| 审计字段 | | |

**索引**：`idx_risk_action_user(user_id, status, expire_at)`（判定「当前是否被限制」的唯一查询）；`idx_risk_action_expire(status, expire_at)`（到期自动转 `已到期` 的扫描）。

**为什么 `expire_at` 必填**：自动处置一旦允许「永久」，就等于允许系统封号，而拒付的成因里包含「卡被盗刷」——此时会员是受害者。到期时间强制存在，保证任何自动处置都会自己解除；需要长期处置的走人工，人工记录 `released_by` 与理由。

**为什么处置只有「限制新增购买」一种**：BILL-028 的口径是「不封号、不下架已有权益」。已购权益是付过钱的，回收它会把一个计费问题升级成消费纠纷；而「不能再买」足以阻断「用拒付反复套取权益」这条路径。

#### 8.1.18 租户处理（最容易踩的一条）

**新表是否要进 `yudao.tenant.ignore-tables`，取决于基类而不是表名**（3.1 第 1 项）：

| 表 | 基类 | 有 `tenant_id` 列 | 是否需登记 |
|---|---|---|---|
| `trade_sku` / `trade_price` / `trade_entitlement_template` | `BaseDO` | 否 | **是**（站点级共享配置，跨租户） |
| `trade_order` / `trade_subscription` / `trade_refund` / `trade_appeal` | `TenantBaseDO` | 是 | 否（按租户隔离） |
| `member_point_grant` / `trade_entitlement_log` / `member_notice` | `TenantBaseDO` | 是 | 否 |
| `trade_channel_event` | `BaseDO` | 否 | **是**（渠道回调无租户上下文） |
| `trade_reconcile_batch` / `trade_reconcile_diff` | `BaseDO` | 否 | **是**（财务全局视角） |
| `member_quota_daily` | `TenantBaseDO` | 是 | 否 |
| `trade_gate_trace` / `trade_gate_trace_archive` | `TenantBaseDO` | 是 | 否 |
| `trade_risk_action` | `TenantBaseDO` | 是 | 否（按租户隔离，运营在自己的租户内处置） |

**2026-11-24 补充**：`infra_config` **已带 `@TenantIgnore`**（`ConfigDO` 类上有该注解，`TenantDatabaseInterceptor.computeIgnoreTable` 第 79 行读它），所以计费配置项落它不需要额外登记——这是选它而不新建配置表的又一个理由（BILL-029）。但要注意：`infra_config` 是**全局共享**的，计费配置改一次对所有租户生效。

**这张表必须与迁移脚本一起提交**，否则表现为「Mapper 单测通过、真机 500」——`TenantDatabaseInterceptor` 给 `BaseDO` 且无 `tenant_id` 列的表拼 `tenant_id = ?`，直接报列不存在。3.1 第 1 项已核实这个机制。

**`agent-sys` 库还是 `agent_platform` 库**：全部新表落 **`agent-sys`**。理由：订单、订阅、积分、通知都要与 `member_user`、`pay_order` 同库做事务；跨库无法保证一致性。`agent_platform` 只存解读会话与平台数据（CLAUDE.md §3 第 3 条）。

#### 8.1.19 数据量预估

| 表 | 首年预估行数 | 增长驱动 |
|---|---|---|
| `trade_order` | 5 万 | 付费转化 |
| `trade_subscription` | 1 万 | 订阅用户 |
| `trade_entitlement_log` | 30 万 | 每次发放一行 |
| `member_point_record` | 100 万 | 每次消耗一行 |
| `member_point_grant` | 30 万 | 每次发放一行 |
| `trade_channel_event` | 20 万 | 渠道回调 |
| `member_notice` | 20 万 | 四类 + 四类事件 |
| `trade_gate_trace` | 200 万 | **每次拦截一行**，量最大 |
| `member_quota_daily` | 20 万 | 每会员每天一行 |
| `trade_risk_action` | < 1000 | 只在触发处置时写，量可忽略 |

**`trade_gate_trace` 是最大的表**，200 万行/年不算大，但写入频次高（每次拦截一次 insert）。设计上：只写必要字段、不写 JSON、按 `create_time` 月分区（可选，首年不必）。按 BILL-030 保留 365 天，稳态在线行数约 200 万（一年窗口），归档表累计三年约 600 万。

**`trade_risk_action` 行数极少但索引要准**：`idx_risk_action_user(user_id, status, expire_at)` 是每次下单前都要查的（判断是否被限制），必须有索引；它的行数少到可以忽略，但没有索引会让每次下单多一次全表扫。

#### 8.1.20 迁移顺序

```text
 1. trade_sku / trade_price / trade_entitlement_template（配置，无依赖）
 2. member_point_grant（依赖 member_user，无外键约束）
 3. trade_order（依赖 sku）
 4. trade_subscription（依赖 order / sku）
 5. trade_entitlement_log（依赖 order / subscription）
 6. trade_refund / trade_appeal（依赖 order）
 7. trade_channel_event / trade_reconcile_batch / trade_reconcile_diff
 8. member_notice / member_quota_daily / trade_gate_trace / trade_gate_trace_archive
 9. trade_risk_action（无依赖，但要在第 6 步之后，因为它读 trade_refund 判定）
10. pay_order 加 currency 列（默认 'CNY' 回填，新单必填）
11. member_point_record 加 grant_id / frozen_point 列；insight_session 加 round_count 列（默认 0，8.1.15(2)）
12. yudao.tenant.ignore-tables 配置更新（与第 1、7 步同批）
13. 菜单种子数据（5 个会员端 accessCode + 14 个运营端权限码，见 6.3.2 与 12.1）
14. infra_config 计费配置种子（8.5 的 13 个键，含默认值）
15. 校验：每张新表的 5 个审计列存在（见下方 SQL；`tenant_id` 只有 `TenantBaseDO` 子类才有，不在校验范围）
```

**第 15 步的校验 SQL**（迁移后必须跑，缺列会表现为「写入时 creator 为 null」而不是报错）：

```sql
-- 期望返回 0 行；返回的每一行都是一个缺审计列的表
SELECT t.tablename, missing.col
FROM pg_tables t
CROSS JOIN (VALUES ('creator'),('create_time'),('updater'),('update_time'),('deleted')) AS missing(col)
WHERE t.schemaname = 'public'
  AND t.tablename IN ('trade_sku','trade_price','trade_entitlement_template','trade_order',
                      'trade_subscription','member_point_grant','trade_entitlement_log',
                      'trade_refund','trade_appeal','trade_channel_event','member_notice',
                      'trade_reconcile_batch','trade_reconcile_diff','member_quota_daily',
                      'trade_gate_trace','trade_gate_trace_archive','trade_risk_action')
  AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = t.tablename AND c.column_name = missing.col
  );
```

**第 10 步的回填值为什么是 `CNY`**：现有支付单全是微信/支付宝，历史数据只有人民币。这是唯一一次可以「猜」的地方，且只影响历史行，新单强制写入。

**第 12 步必须与第 1、7 步同批**：否则从第 1 步执行完到第 12 步之间的任何一次真机访问都会 500。

**第 11 步的三列都必须能直接加到存量表上**：`member_point_record.grant_id` 可空（历史流水没有批次），`frozen_point` 默认 0，`insight_session.round_count` 默认 0（历史会话视为还没产出过一轮）。三张表虽然分属 `member` 与 `miniapp` 两个模块，但**同落 `agent-sys` 库**（`miniapp` 的 `application-local.yaml:60` 注释明写「与 system / member 共用同一个库」），所以第 10 ～ 12 步在一个库上执行，不需要跨库协调。

### 8.2 DTO 与序列化约定

| 约定 | 规则 | 理由 |
|---|---|---|
| 金额传输 | `string`（最小单位的十进制字符串） | 避免 JS `Number` 精度问题；`bigint` 超过 `2^53` 会失真 |
| 币种 | 独立字段 `currency`，与金额同级 | 不能拼进金额字符串，否则前端要解析 |
| 时间 | ISO 8601 带 `Z`（UTC） | 与现有接口一致 |
| 枚举 | 数字 + 文字两字段（`status` + `statusLabel`） | 前端不维护枚举映射表 |
| 空值 | 数组返回 `[]` 不返回 `null`；可选对象可为 `null` | DATA-003 |
| Jackson | HTTP 层用 Jackson 3；**不在 VO 里声明 `JsonNode`** | 3.1 第 6 项：两套 Jackson，混用会 500 |
| 分页 | `{ list, total, pageNo, pageSize }` | 与 yudao `PageResult` 一致 |

**金额用 `string` 的具体形态**：`{"amount":"9900","currency":"USD"}` 表示 99.00 美元；`{"amount":"500","currency":"JPY"}` 表示 500 日元。前端用 `CurrencyScale` 决定展示几位小数。

### 8.3 客户端视图模型与缓存

| 对象 | 视图模型 | 缓存键 | 失效时机 |
|---|---|---|---|
| 套餐列表 | `PlanView { sku, prices[], entitlements[], isCurrent, owned }` | `billing:plans:{currency}` | 币种切换、下单成功 |
| 余额 | `BalanceView { availablePoints, frozenPoints, periodQuota, periodEnd }` | `billing:balance` | 任何消耗后、支付成功后 |
| 会员中心总览 | `OverviewView { plan, balance, nextCharge, notices[] }` | `billing:overview` | 进入页面强制刷新（AC-G5） |
| 订单列表 | `OrderListView { items[], total, filters }` | 不缓存 | 每次进入拉取 |
| 订阅详情 | `SubscriptionView { status, autoRenew, periodStart, periodEnd, pendingSku }` | `billing:subscription` | 开关变更后 |

**缓存策略：一律「内存 + 短 TTL」，不用 `localStorage`**。理由：

1. 余额与权益是强一致敏感数据，本地持久化会在多标签、多设备下显示过期值（AC-B1 要求「随时可见」的准确性）。
2. AC-C8 要求「拦截判定在点击瞬间实时进行，不使用页面加载时缓存的快照」——本地缓存与之直接冲突。

**本地持久化的唯一例外**：`pendingChart`（登录前的盘面快照）与 `purchaseReturn`（支付返回载荷）。这两者本质是「用户输入」，不是「服务端状态」，且必须跨整页重载存活。它们放 `sessionStorage`（不是 `localStorage`），键名与现有约定一致：`hlw.auth.pending-action.v1`、`hlw.ai-start-intent.v1`。

**增量更新**：支付成功后不重新拉全量套餐列表，只 `GET /balance` 与 `GET /overview` 两个轻接口。套餐列表在下次进入页面时刷新。

### 8.4 零小数币种的处理

这是最容易出错的一处，单独成节。

| 层 | 处理 | 代码位置 |
|---|---|---|
| 数据库 | 存最小单位整数，无小数 | 全部金额列 `bigint` |
| 服务端计算 | 只做整数加减乘除 | `BigDecimal` 仅用于补差比例计算，结果 `setScale(0, HALF_UP)` |
| 传输 | 十进制字符串 | 8.2 |
| 前端展示 | `Intl.NumberFormat` 按 `currency` 查小数位 | `formatMoney()` |
| 渠道适配 | `CurrencyScale.toMinor()` / `toMajor()` | `channel/CurrencyScale` |

**零小数币种清单**（Stripe 口径，与需求 5.6.1 第 3 条一致）：`BIF` / `CLP` / `DJF` / `GNF` / `JPY` / `KMF` / `KRW` / `MGA` / `PYG` / `RWF` / `UGX` / `VND` / `VUV` / `XAF` / `XOF` / `XPF`。

**这条清单必须硬编码在 `CurrencyScale` 里，不从渠道 API 拉取**。理由：拉取意味着网络依赖与启动时序问题，而这份清单十年内不会变；且它是「换算规则」不是「业务配置」，不该随配置漂移。

**测试要求**：`CurrencyScale` 必须有参数化单测覆盖全部 16 个零小数币种 + 3 个两位小数币种（USD/EUR/GBP），断言 `toMinor(500, "JPY") == 500` 且 `toMinor(BigDecimal("9.99"), "USD") == 999`。

### 8.5 计费配置项（BILL-029）

**全部落 `infra_config`，不新建配置表。** 复用现有链路：

| 环节 | 现状 | 证据 |
|---|---|---|
| 表 | `infra_config`：`category` / `name` / `config_key` / `value` / `type` / `visible` / `remark` | `agent-cloud-mini/yudao-module-infra/.../dal/dataobject/config/ConfigDO.java` |
| 读接口 | `ConfigApi.getConfigValueByKey(key)`（Feign，`GET /rpc-api/infra/config/get-value-by-key`） | `agent-cloud-mini/yudao-module-infra/yudao-module-infra-api/.../api/config/ConfigApi.java` |
| 后台界面 | 参数配置页（增删改查 + 导出 + 按名称/键名筛选） | `agent-sys-web/src/views/infra/config/index.vue`、`src/api/infra/config/index.ts` |
| 租户 | `ConfigDO` 类上有 `@TenantIgnore`，表不带 `tenant_id` | `TenantDatabaseInterceptor.computeIgnoreTable` 第 79 行 |
| 缓存 | **没有缓存**。`ConfigServiceImpl.getConfigByKey` 直接 `configMapper.selectByKey`，无 `@Cacheable` | `.../service/config/ConfigServiceImpl.java:88-90` |

**计费配置键清单**（`category = 'billing'`，全部 `type = 2`（自定义）、`visible = false`）：

| 键 | 默认值 | 类型 | 用途 | 改动影响 |
|---|---|---|---|---|
| `billing.enabled` | `false` | boolean | 付费功能总开关（AC-K1：KYB 通过前保持 false） | 关闭时五个页面只读，已有权益照常可用 |
| `billing.share.free` | `true` | boolean | 免费档能否分享（BILL-027） | 只影响 `BillingGateService` 的 `SHARE` 判定与对比表文案 |
| `billing.interrupt.charge.enabled` | `false` | boolean | 主动中断是否扣减（BILL-026） | `true` 时中断走 `commit`，否则走 `release` |
| `billing.interrupt.charge.ratio` | `100` | int(0-100) | 中断时按百分比扣（仅在上一项为 `true` 时生效） | 预留给「部分扣」策略，`100` = 全额 |
| `billing.risk.dispute.daily.threshold` | `5` | int | 滚动 24 小时内拒付次数阈值（BILL-028） | 0 或负数 = 关闭日窗口判定 |
| `billing.risk.dispute.weekly.threshold` | `10` | int | 滚动 7 天内拒付次数阈值 | 0 或负数 = 关闭周窗口判定 |
| `billing.risk.dispute.action.expire.days` | `30` | int | 自动处置的到期天数（`trade_risk_action.expire_at`） | 到期自动解除 |
| `billing.gate_trace.retain.days` | `365` | int | 拦截留痕在线保留天数（BILL-030） | 影响归档任务扫描范围 |
| `billing.gate_trace.archive.retain.days` | `1095` | int | 归档表保留天数 | 到期物理删除 |
| `billing.region.blocked` | 空字符串 | string | 禁止购买的国别码，逗号分隔（AC-K2） | 空 = 不限制 |
| `billing.order.expire.hours` | `23` | int | 订单支付窗口（AC-D3 / K11） | 渠道更短的以其为准 |
| `billing.upgrade.mode` | `STACK` | string | `STACK` = 叠加购买 / `PRORATION` = 按比例补差（5.7） | 切 `PRORATION` 需要渠道支持，本期不实现 |
| `billing.policy.version` | `2026-11-24` | string | 当前生效的条款版本（AC-H2） | 运营改条款时必须同步改它；`#2` 返回该值，`#6` 校验回传值一致并落 `trade_order.policy_version` |
| `billing.notice.remind.days` | `7` | int | 到期提醒提前天数，订阅到期与周期额度到期共用同一窗口（T88，AC-F3 / AC-I6） | `0` 或负数 = 关闭「到期前提醒」；「已到期」通知由每日 00:10 的任务独立负责，不受影响 |

**为什么不新建 `trade_config` 表**：`infra_config` 已经解决了「表 + 读接口 + 后台界面 + 租户豁免」四件事，新建表等于把这四件事各做一遍，还要多一个后台页面（需求没有要求「配置页」这个功能，要求的是「可配置」）。

**但 `ConfigApi` 没有缓存，必须补一层。** 读配置的频率：每次 `BillingGateService.check()` 要读 `billing.enabled` 与 `billing.share.free`，判定 QPS 目标 50（11.1）。每次判定一次 Feign 调用 + 一次 SQL 是不可接受的。

补法（`trade-server` 侧，不动 `infra` 模块）：

```java
public class BillingConfigCache {
    // 本地缓存 + 定时刷新；不做跨实例广播（本期单实例，见 5.5）
    private volatile Map<String, String> snapshot = Map.of();
    private volatile long loadedAt = 0;

    String get(String key);        // 命中返回，未加载或过期则 reload
    void reload();                 // 全量拉 billing.* 前缀
    long loadedAt();
}
```

- 刷新周期 60 秒（配置改动最迟 1 分钟生效）；每次刷新一次 Feign 调用拉全部键（14 个，不是 14 次调用）；
- `infra` 侧需要新增一个批量读方法：`ConfigApi.getConfigValueByKeys(List<String> keys)` + `ConfigApiImpl` 里 `selectList` 一次查完。**这是 `infra` 模块唯一的改动**，纯新增，不影响既有 `getConfigValueByKey`；
- **启动时同步加载一次**，加载失败直接启动失败（fail-closed：不知道开关状态就不该对外提供服务）；
- 运营改配置后，后台页面点「保存」即生效于下一次刷新，不需要手动重启；
- 不做「改配置 → 广播 → 主动失效」，因为本期单实例（5.5 的约束）。上多实例时与定时任务一起改（见 5.5「什么条件下这个选择会变」）。

**为什么不做成 `@Value` 注入**：`@Value` 是启动时求值，改配置要重启——那就不是「可配置」而是「可编译期配置」。需求要的是运营能改。

**为什么 `visible = false`**：这些是内部开关，不是给会员看的参数。`infra_config` 的 `visible` 列正是这个语义（`ConfigDO` 注释：「不可见的参数，一般是敏感参数，前端不可获取」）。

## 9. 接口契约

### 9.1 接口清单

#### 9.1.1 会员端（`/app-api/trade/**`）

| # | 方法 | 路径 | 用途 | 幂等键 | 限流 | 超时 |
|---|---|---|---|---|---|---|
| 1 | GET | `/plan/list` | 套餐列表 + 权益对比 + 当前档位 | — | 60/min | 3s |
| 2 | GET | `/plan/{code}` | 单个档位详情（购买确认页用） | — | 60/min | 3s |
| 3 | GET | `/entitlement/spec` | 计量口径公开表（AC-C2） | — | 60/min | 3s |
| 4 | GET | `/balance` | 可用积分 / 冻结 / 周期剩余 | — | 120/min | 2s |
| 5 | GET | `/point/record/page` | 积分明细（转发 `member` 现有接口） | — | 60/min | 3s |
| 6 | POST | `/order` | 创建业务订单 | **必填** | 10/min | 5s |
| 7 | GET | `/order/page` | 订单列表（筛选 + 分页） | — | 60/min | 3s |
| 8 | GET | `/order/{no}` | 订单详情 | — | 60/min | 3s |
| 9 | POST | `/order/{no}/pay` | 发起支付，返回渠道跳转地址 | **必填** | 10/min | 10s |
| 10 | POST | `/order/{no}/cancel` | 取消待支付订单 | 可选 | 10/min | 3s |
| 11 | GET | `/subscription/current` | 当前订阅详情 | — | 60/min | 3s |
| 12 | POST | `/subscription/{id}/auto-renew` | 开关自动续费 | **必填** | 10/min | 8s |
| 13 | POST | `/subscription/{id}/renew` | 手动续期同档位（AC-F11） | **必填** | 10/min | 10s |
| 14 | POST | `/subscription/{id}/upgrade` | 升级**预检**：只算不写，返回「新购金额 + 顺延后到期时间」（BILL-025；升终身时额外返回折算余额）。下单走 #6 | — | 10/min | 3s |
| 15 | POST | `/subscription/{id}/downgrade` | 降级（下周期生效） | **必填** | 10/min | 8s |
| 16 | GET | `/subscription/management-entry` | 订阅管理入口（渠道托管页地址或降级说明） | — | 30/min | 5s |
| 17 | GET | `/overview` | 会员中心聚合（AC-G1） | — | 60/min | 3s |
| 18 | GET | `/notice/page` | 通知列表 | — | 60/min | 3s |
| 19 | POST | `/notice/{id}/read` | 标记已读 | 可选 | 60/min | 2s |
| 20 | POST | `/appeal` | 提交申诉 | **必填** | 5/min | 5s |
| 21 | GET | `/appeal/page` | 申诉列表与进度 | — | 60/min | 3s |
| 22 | GET | `/pay-method/list` | 当前区域可用支付方式（AC-E6） | — | 30/min | 8s |
| 23 | POST | `/quote` | 含税报价（AC-K16） | 可选 | 30/min | 8s |
| 37 | POST | `/subscription/{id}/downgrade/cancel` | 撤销待生效的降级（AC-K14） | **必填** | 10/min | 3s |
| 39 | GET | `/wallet/record/page` | 账户余额明细，每行带来源订单号（AC-K15） | — | 60/min | 3s |

**为什么升级预检是 `POST` 而不是 `GET`**：它带业务语义参数（`targetSkuCode`）且结果依赖当前订阅状态，`GET` 会被中间层与浏览器缓存。它**不写任何数据**，所以不需要幂等键——真正的写操作是 #6 下单。

**`#37` 是 2026-11-24 新增的第 37 个接口**，AC-K14 第三条「在生效前可撤销降级」此前没有任何接口能实现。它只清 `pending_sku_id` / `pending_effective_at` 两列，不调渠道、不产生订单——降级本身也没调渠道（#15 的约束），所以撤销是纯本地操作。

**`#39` 是 2026-11-26 新增的第 39 个接口**，补 AC-K15 的后半句「余额明细中每一笔都能追溯到产生它的订单」。原设计以为 `pay` 的既有流水页够用，实测不够（原因见 9.2.4 的更正），契约见 9.2.7。**它是只读接口**：钱包行不存在时返回空页，不建行（10.5.1「未持有余额的会员不建钱包行」）。

#### 9.1.2 运营端（`/admin-api/trade/**`）

| # | 方法 | 路径 | 用途 | 权限码 | 敏感码 |
|---|---|---|---|---|---|
| 24 | GET | `/order/page` | 业务订单视角列表（补订阅维度） | `trade:order:query` | — |
| 25 | GET | `/order/{id}` | 业务订单详情（支付单 + 订阅 + 权益 + 申诉四块） | `trade:order:query` | — |
| 26 | POST | `/refund` | 发起退款（理由必填，AC-I8） | `trade:refund:create` | `trade:sensitive:refund` |
| 27 | POST | `/point/grant` | 补发积分 | `trade:point:grant` | `trade:sensitive:grant` |
| 28 | GET | `/reconcile/batch/page` | 对账批次列表（含最后执行时间） | `trade:reconcile:query` | — |
| 29 | GET | `/reconcile/diff/page` | 差异明细（四类分列可筛） | `trade:reconcile:query` | — |
| 30 | POST | `/reconcile/diff/{id}/handle` | 标记已处理 + 填说明 | `trade:reconcile:handle` | — |
| 31 | GET | `/appeal/page` | 申诉列表（含 SLA 超时标记） | `trade:appeal:query` | — |
| 38 | POST | `/appeal/{id}/conclude` | 提交申诉结论（维持 / 退款 / 补发） | `trade:appeal:handle` | `trade:sensitive:appeal` |
| 32 | GET | `/risk/action/page` | 风控处置记录（含生效中/已到期/已解除） | `trade:risk:query` | — |
| 33 | POST | `/risk/action/{id}/release` | 人工解除处置（理由必填） | `trade:risk:release` | `trade:sensitive:risk` |
| 34 | GET | `/risk/dispute/count` | 查某会员当前窗口内拒付次数（下单前诊断用） | `trade:risk:query` | — |
| 35 | GET | `/reconcile/diff/export-excel` | 导出差异明细（AC-I8「财务角色可导出」，筛选条件同 #29） | `trade:reconcile:export` | — |

**13 行接口、10 个普通权限码、4 个敏感码**，全表见 12.1。敏感码是「能看这个页面」与「能按下这个提交」的分界：客服主管可以进补发页核对记录，但只有持有 `trade:sensitive:grant` 的角色能提交。

**`#38` 是 2026-11-24 新增的第 38 个接口**，它解决 C4：`conclusion` 三选一此前只有「退款」有执行路径（借 `#26` 回填），「维持」与「补发」没有任何接口能落地。`#38` 是三种结论的唯一入口，三种都能走完。

**为什么导出单独一个权限码，而不是复用 `trade:reconcile:query`**：AC-I8 把导出限定给财务角色（「财务角色的对账页可导出差异明细」），而查单要开给运营与客服。若合成一个码，要么客服也能把全量差异导成文件带走，要么财务看不到列表。这与 12.1 敏感码的分层理由同源：**「能看」与「能带走」是两件事**，只是这里用普通码表达（导出不写数据，不构成资金风险，不需要敏感码那一道）。

#### 9.1.3 渠道回调

| # | 方法 | 路径 | 用途 |
|---|---|---|---|
| 36 | POST | `/admin-api/pay/notify/stripe` | Stripe Webhook（验签 → 幂等 → 回查 → 分发） |

**为什么回调落在 `pay` 而不是 `trade`**：3.4 已核实 `PayNotifyController` 的既有形态是 `/pay/notify/**`，且 `order-notify-url` 等配置键都在 `pay` 的 `application.yaml` 里。新增渠道沿用同一入口，`pay` 收到后通过 `TradeOrderApi` 转给 `trade`。这样回调地址只有一处、证书配置只有一份。

#### 9.1.4 幂等键规则（BILL-020）

| 项 | 规则 |
|---|---|
| 长度 | ≤ 32 字符（按 Waffo 更严的口径，Stripe 的 255 也满足） |
| 格式 | `billing:{action}:{uuid-hex-12}`，例：`billing:order:a1b2c3d4e5f6` |
| 生成方 | **客户端**生成并随请求发送；服务端校验存在性与长度 |
| 服务端行为 | 落库前先查 `uk_trade_order_idem(user_id, idempotency_key)`；命中则返回既有资源，不重复执行 |
| 重试 | 复用原键，不重新生成 |
| 为什么客户端生成 | 服务端生成等于每次请求都是新键，网络重试会产生两笔订单（AC-D4 明确禁止） |

#### 9.1.5 渠道适配层接口（BILL-010）

```java
public interface BillingChannelClient {
    String code();                                   // "stripe" / "waffo"

    CheckoutResult createCheckout(CheckoutRequest req);   // 返回跳转地址 + 渠道单号
    PaymentStatus queryPayment(String channelPaymentId);   // 回查，不信任事件顺序

    SubscriptionResult createSubscription(SubscriptionRequest req);
    SubscriptionResult changeSubscription(String channelSubId, ChangeRequest req);  // 升级/降级
    SubscriptionStatus querySubscription(String channelSubId);
    void cancelSubscription(String channelSubId);

    RefundResult refund(RefundRequest req);
    List<ChannelTxn> fetchSettlements(LocalDate bizDate);  // 对账拉单

    List<PayMethod> listPaymentMethods(String currency, String region);
    TaxQuote quoteTax(long amountMinor, String currency, String region);
    boolean verifySignature(String rawBody, Map<String,String> headers);
}
```

**边界**：接口里没有 `skuId`、`entitlement`、`userId` 这些业务词。`ChangeRequest` 带的是 `newAmountMinor` / `newCurrency` / `effectiveAt` / `prorationAmountMinor`，渠道不知道「档位」是什么。

**`prorationAmountMinor` 在 `STACK` 模式下恒为 `0`**（BILL-025）：升级走「普通下单 + 普通支付」，不调 `changeSubscription`。这个字段保留在接口上，是为了 `billing.upgrade.mode=PRORATION` 时不用改接口——但本期不实现那个分支，所以实际调用点只有一处（升终身的金额校验）。

### 9.2 接口的参数与报文

**39 个接口全部有契约**：9.2.1 ～ 9.2.6 是六个核心接口（给全量 JSON 示例），9.2.7 ～ 9.2.9 是其余 33 个（给字段表，共用约定集中在 9.2.7 开头）。编号与 9.1 一一对应，`#n` 即 9.1 的序号。**新增接口时必须同时改 9.1 的清单与本节的一条契约**——只有清单没有契约，前端只能猜字段名。

#### 9.2.1 `POST /app-api/trade/order`

**请求**：

```json
{
  "skuCode": "monthly",
  "currency": "USD",
  "idempotencyKey": "billing:order:a1b2c3d4e5f6",
  "upgradeFromSubscriptionId": null,
  "useWallet": false,
  "policyVersion": "2026-11-24",
  "agreeImmediatePerformance": true,
  "acknowledgeWithdrawalLoss": true
}
```

**`upgradeFromSubscriptionId` 只在升级时非空**（BILL-025）。非空时服务端额外做三件事：校验原订阅属于当前会员且状态为 `ACTIVE`、校验目标档位高于当前档位、把 `order_kind` 记为 `3 升级`。普通购买传 `null` 或省略。

**`policyVersion` / `agreeImmediatePerformance` / `acknowledgeWithdrawalLoss` 三个字段是 AC-H2 的法定同意（2026-11-24 新增）**：`policyVersion` 必须是当前生效的条款版本（与 `#2 /plan/{code}` 返回的 `policyVersion` 一致），两个布尔值必须**都为 `true`**——它们对应「同意权益付款后立即开通」与「确认因此失去撤回权」两项。任一为 `false` 或缺失时返回 `1_060_000_004`，**订单不落库**。服务端把三者写入 `trade_order.policy_version` / `policy_agreed_time`（取服务端时间，不取客户端）。

**为什么同意必须两项、且由服务端落库**：欧盟 2011/83/EU 第 16(m) 条（经 2019/2161 改写）要求商家**同时**取得「明示同意立即履行」与「确认丧失撤回权」，且**举证责任在商家**。合成一个「我已阅读并同意」的勾选框，等于两项都没单独取得；只存在前端 localStorage 里，等于没有证据。`policy_agreed_time` 取服务端时间也是同一原因——客户端时间可伪造。

**`useWallet` 是 2026-11-24 新增的唯一「非渠道支付」入口（AC-K15）**：`true` 时服务端读同币种钱包余额并抵扣（10.5.1），`false` 或省略时完全走渠道。它**不是 `payWith`**——没有 `POINTS` 这个取值，也不接受客户端传金额。积分仍然不能付套餐（AC-K6）。

**请求体里为什么没有 `payWith` / `usePoints` 这类字段（AC-K6）**：积分**不能**付套餐，这一点没有变。`useWallet` 抵扣的是**钱**（`pay_wallet` 余额，来自 AC-K15 的折算），不是积分——两者是两套账，`useWallet` 的存在不构成「积分买套餐」。写一个通用 `payWith` 再在服务端拒绝 `POINTS` 是「先开后门再上锁」：后门只要被绕过一次就是合规事故，而不开门的实现根本不需要校验。

三条理由，从强到弱：

1. **合规**：需求 5.3.2 红线二写明，积分可兑换商品会构成「储值可循环」，落进 Stripe 禁止区间。这不是「产品上不想做」，是「做了可能被封号」。
2. **结构**：积分与钱是两套账。`member_point_grant` 有有效期、有先进先出、有冻结状态；`pay_order` 走渠道、有渠道单号、有拒付。让积分付套餐等于要求这两套账做双向兑换，而兑换率一旦写进代码，就等于给积分定了一个对法币的价——**这正是「储值」的定义**。
3. **产品**：套餐是「买权益」，积分是「消耗权益」。让积分买套餐，等于允许用户「用消耗品换生产工具」，把套餐的价值锚定在积分上，套餐页的定价体系立刻失效（用户会算「一次解读值多少积分，套餐值多少积分」）。

**积分在本期只有两个入口，都不涉及购买**：消费侧 `BillingLedgerService.consume()`（解读 / 追问 / 存档），发放侧 `POST /admin-api/trade/point/grant`（运营补发）与周期发放（订阅到账）。没有兑换、转赠、提现的接口，也没有对应的表字段——**不是「没做」，是「结构上没有位置」**。

**响应**：

```json
{
  "code": 0,
  "data": {
    "orderNo": "T20261124000001",
    "skuName": "月度会员",
    "currency": "USD",
    "amount": "990",
    "taxAmount": "0",
    "taxInclusive": false,
    "periodType": "MONTHLY",
    "orderKind": "NEW",
    "expireTime": "2026-11-25T08:00:00Z",
    "walletAmount": "0",
    "payableAmount": "990",
    "status": "UNPAID",
    "statusLabel": "待支付"
  },
  "msg": ""
}
```

**`walletAmount` / `payableAmount` 是 2026-11-24 新增的两个字段（10.5.1）**：前者是本单用余额抵扣的金额，后者是还需走渠道支付的金额（`payableAmount = amount - walletAmount`）。`useWallet=false` 时前者恒 `"0"`、后者等于 `amount`。**`payableAmount == "0"` 时订单直接为 `PAID`**，响应里的 `status` 就是 `"PAID"` 而不是 `"UNPAID"`——前端据此决定是跳收银台还是直接跳结果页。

**升级单的响应多两个字段**（`orderKind=UPGRADE` 时）：`newExpireAt`（顺延后到期时间）与 `walletCredit`（升终身时的折算余额，其余为 `"0"`）。这两个字段与 `POST /subscription/{id}/upgrade` 的预检响应一致，确认页与结果页读同一组字段。

**`GET /plan/list` 里同样返回 `purchasable` 与 `blockReason`**（见 9.2.3），这样被风控限制的会员在套餐页就能看到提示，而不是点了「购买」才知道。

**错误响应示例**（被风控限制，`billing.risk.dispute.daily.threshold` 触发）：

```json
{
  "code": 1060008000,
  "data": null,
  "msg": "你的账户暂不可发起新的购买，已有权益不受影响"
}
```

**字段约定**：`amount` / `taxAmount` 是最小单位的十进制字符串（8.2）；`currency` 与金额同级；`status` 数字 + `statusLabel` 文字双字段。

**错误码**：

| 码 | 触发 |
|---|---|
| `1_060_000_000` | `skuCode` 不存在 |
| `1_060_000_001` | 档位已下架（`trade_sku.status=0`） |
| `1_060_000_002` | 该币种无价格（`trade_price` 无对应行或 `enabled=0`） |
| `1_060_000_003` | 该区域不可购买（AC-K2，`blockReason=REGION_BLOCKED`） |
| `1_060_000_004` | 退款政策未确认（AC-H2：两项法定同意未勾选，`policyVersion` 缺失或不匹配） |
| `1_060_001_003` | 幂等键重复但参数不同（BILL-020） |
| `1_060_003_000` | 升级单的原订阅不存在或不属于当前会员 |
| `1_060_003_005` | 升级目标档位不高于当前档位（BILL-025） |
| `1_060_003_006` | 升级目标档位不存在或已下架 |
| `1_060_008_000` | 会员因拒付被限制新增购买（BILL-028） |

#### 9.2.2 `POST /app-api/trade/order/{no}/pay`

**请求**：

```json
{
  "payMethod": "card",
  "returnPath": "/bazi/insight?session=abc123",
  "idempotencyKey": "billing:pay:a1b2c3d4e5f7"
}
```

**响应**：

```json
{
  "code": 0,
  "data": {
    "payOrderId": "1800000000000000001",
    "redirectUrl": "https://checkout.stripe.com/c/pay/cs_test_...",
    "expiresAt": "2026-11-25T08:00:00Z",
    "payState": 1,
    "payStateLabel": "等待认证",
    "payFailCode": "authentication_required",
    "reused": true
  }
}
```

**`returnPath` 的作用**：AC-E7 要求支付后回到原会话。服务端把它写进渠道的 `success_url`，渠道回跳时原样带回；前端再用 `purchaseReturn` 载荷复原草稿。

**`payState` / `payStateLabel` / `payFailCode` 为什么也在这里返回**：本接口是「重新支付」的唯一入口（AC-E4 要求同一 `orderNo` 可重试），而重试前用户可能正停在认证中或处理中。只靠 #8 订单详情拿状态会多一次请求，且中间那段时间按钮不知道该显示什么。**三个字段与 #8 同源同义**（同一份 `payStateLabel` 映射表，前端不解析 `payFailCode`），这里多返回一次不是第二套语义。

**`reused` 的含义**：`true` 表示命中了 AC-E5 的「存在 `WAITING` 支付单，返回既有支付单」——`redirectUrl` 是之前那次跳转地址，不是新建的。前端据此决定是「继续上次的支付」还是「新发起一笔」，文案不同（「继续支付」vs「去支付」）。

**`payState=1` 时的 `redirectUrl`**：仍返回渠道地址。用户在 3DS 挑战中关闭了窗口，回到本站点「继续认证」时重新打开同一个 Checkout 页面即可，**不需要重新下单**（AC-E5）。只有当 `payState=4` 或 `5` 时，服务端才会新建 PaymentIntent 并返回新的 `redirectUrl`。

**错误码**：

| 码 | 触发 |
|---|---|
| `1_060_001_000` | 订单不存在，或不属于当前会员（不区分，避免枚举） |
| `1_060_001_001` | 订单状态不允许发起支付（已支付 / 已取消 / 已关闭 / 已退款） |
| `1_060_001_002` | 订单已超时关闭（AC-D3） |
| `1_060_002_000` | 支付单创建失败，渠道调用异常 |
| `1_060_002_001` | 已有 `WAITING` 支付单且**未**命中复用（正常情况走 `reused=true` 的 200，此码只在渠道侧明确「处理中」且拒绝复用跳转时返回） |
| `1_060_002_004` | 渠道状态未知，需等待回查（AC-K9） |
| `1_060_002_005` | `payMethod` 不在当前区域可用列表里（AC-E6） |
| `1_060_008_000` | 会员因拒付被限制新增购买（BILL-028） |

**安全约束**：`returnPath` 只接受站内绝对路径（`/` 开头且不以 `//` 开头），否则拒绝。这与 `AGENT.md` §11 对 `returnPath` 的既有要求一致。

#### 9.2.3 `GET /app-api/trade/plan/list`

**请求**：`?currency=USD`

**响应**（截取一个档位）：

```json
{
  "code": 0,
  "data": {
    "availableCurrencies": ["USD", "EUR", "JPY"],
    "displayCurrency": "USD",
    "currentSkuCode": "monthly",
    "ownedLifetime": false,
    "purchasable": true,
    "blockReason": null,
    "plans": [
      {
        "skuCode": "monthly",
        "name": "月度会员",
        "type": "SUBSCRIPTION",
        "periodType": "MONTHLY",
        "prices": [
          { "currency": "USD", "amount": "990", "taxInclusive": false },
          { "currency": "EUR", "amount": "890", "taxInclusive": false },
          { "currency": "JPY", "amount": "1500", "taxInclusive": false }
        ],
        "purchasable": true,
        "entitlements": [
          { "type": "PERIOD_QUOTA", "value": 300, "cost": 1, "label": "每周期 300 次解读" },
          { "type": "FOLLOW_UP_ROUNDS", "value": 10, "cost": 0, "label": "单次会话可追问 10 轮" },
          { "type": "ARCHIVE_LIMIT", "value": 200, "cost": 0, "label": "可存档 200 份" },
          { "type": "EXPORT", "value": 1, "cost": 0, "label": "可导出" },
          { "type": "SHARE", "value": 1, "cost": 0, "label": "可分享" }
        ]
      }
    ]
  }
}
```

**`availableCurrencies` 只有一个元素时前端不渲染切换器**（AC-A3）。

**`purchasable` 与 `blockReason` 是三层判定合并后的结果**，放在顶层而不是每个档位里——因为它与档位无关：

| `blockReason` | 触发条件 | 前端表现 |
|---|---|---|
| `null` | 全部通过 | 正常购买 |
| `REGION_BLOCKED` | `billing.region.blocked` 含当前国别（AC-K2）。国别取 `PurchaseRegionGate`：**渠道下发的支付账户所在国**（`trade_order.payer_country`，付款成功后才有）→ 账单地址 → IP；首单没有渠道国别，只能按 IP | 全部档位「暂不可购买」，说明文案「你所在地区暂不提供购买」 |
| `RISK_BLOCKED` | 存在生效中的 `trade_risk_action`（BILL-028） | 全部档位「暂不可购买」，说明文案「你的账户暂不可发起新的购买，已有权益不受影响」+ 客服入口 |
| `BILLING_DISABLED` | `billing.enabled=false`（AC-K1） | 页面只读，购买按钮全部隐藏 |

**档位级的 `purchasable` 仍然保留**，它只表达「这个档位自身」的原因（已下架、当前币种无价、已拥有终身）。两层是叠加关系：顶层 `false` 时所有档位都不可买，顶层 `true` 时再看档位自身的值。这样前端不需要拼装两个来源的判定。

**错误码**：无专属码——不可购买的原因是**数据**（`purchasable` / `blockReason`），不是异常。这也是本接口不返回 `1_060_000_003` / `1_060_008_000` 的原因：那两个码属于「用户点了购买」的 #6，套餐页只展示原因、不报错。`currency` 传了不支持的币种时降级为 `displayCurrency` 并在 `availableCurrencies` 里体现，同样不报错。

**`#2 /plan/{code}` 必须返回 `policyVersion`**（AC-H2）：支付页的勾选组件要显示「当前条款版本」，并把该值原样回传给 `#6`。版本号取 `infra_config` 的 `billing.policy.version`（运营改条款时同步改它），**不由前端硬编码**——前端硬编码会让「用户同意的版本」与「实际生效的版本」分叉，而这正是举证时最容易被击穿的一环。

#### 9.2.4 `GET /app-api/trade/overview`

```json
{
  "code": 0,
  "data": {
    "plan": { "skuCode": "monthly", "name": "月度会员", "status": "ACTIVE", "statusLabel": "生效中" },
    "balance": {
      "periodQuota": 187,
      "periodEnd": "2026-12-24T08:00:00Z",
      "availablePoints": 500,
      "frozenPoints": 0,
      "wallets": [{ "currency": "USD", "balance": "495", "balanceLabel": "4.95" }]
    },
    "nextCharge": { "date": "2026-12-24T08:00:00Z", "amount": "990", "currency": "USD", "autoRenew": true },
    "unreadNotices": 2
  }
}
```

终身会员的 `nextCharge` 为 `null`，前端显示「无，终身有效」（AC-G1）。

**`wallets` 是 AC-K15「会员可在会员中心看到该笔余额及其来源订单」的落点（10.5.1）**：`[]` 表示没有余额，前端不渲染该区块。来源订单不在本接口返回——它在 `pay_wallet_transaction.biz_id` 里，会员点「余额明细」时由 **#39** 另取。

**2026-11-26 更正一处错误设计**：本节原先写「本期复用 `pay` 的既有钱包流水页，不新建接口」，**这句话做不到**。`pay` 的会员端流水接口是 `AppPayWalletTransactionController` 的 `/app-api/pay/wallet-transaction/page`，它经 `getOrCreateWallet` 写死 `userType=UserTypeEnum.MEMBER`（=1，主钱包），而币种余额在 11/12/13（10.5.1 方案 A）；它的响应 `AppPayWalletTransactionRespVO` 只有 `bizType` / `price` / `title` / `createTime`，**没有 `bizId`**——拿不到 `biz_id` 就答不出「这笔钱是哪一单的」，AC-K15 的后半句无从实现。改它等于改动一条不属于本项目的链路（且会让它在读余额时建行）。故新增 #39（见 9.2.7），`pay` 侧只加一条只读 RPC。

**错误码**：无专属码。`periodQuota` 为 `null`（免费档无周期批次）不是错误，是正常态——前端据此显示「每日 N 次」。未登录由网关返 401，不走业务码。

#### 9.2.5 `POST /admin-api/trade/point/grant`

**请求**：

```json
{
  "userId": "1800000000000000002",
  "point": 100,
  "reason": "客服补偿：支付成功未到账",
  "orderId": "1800000000000000001"
}
```

**响应**：`{"code":0,"data":{"grantId":"...","balanceAfter":600}}`

**约束**：`reason` 必填且 ≥ 5 字；`point` 必须 > 0（扣减走退款流程，不从这里走）；`orderId` 可空。

**错误码**：

| 码 | 触发 |
|---|---|
| `1_060_005_000` | `point` ≤ 0 或超过单次上限 |
| `1_060_005_001` | `reason` 为空或不足 5 字 |
| `1_060_005_002` | `userId` 对应的会员不存在 |
| `1_060_001_000` | `orderId` 非空但订单不存在 |

缺 `trade:sensitive:grant` 权限时由 `@PreAuthorize` 返 403，不走业务码（12.1 的两道码）。

**为什么不在 `member` 建写接口（两条路径只能留一条）**：本节早期草稿在 7.1.2 同时写了 `POST /admin-api/member/point/record/grant` 与 `POST /admin-api/trade/point/grant`，这是两条能达成同一件事的路径。核过代码后只保留 `trade` 这一条，四条理由：

1. **批次表在 `trade` 的写入模型里。** `member_point_grant` 是 `trade` 的数据模型（8.1.7），`BillingLedgerService` 被定成积分唯一写入口（6.2.2 第 1 条）。若入口放 `member`，`member` 就得直接写 `trade` 的表，或者 `member` 反过来依赖 `trade-api`——而 6.2.3 定的依赖方向是 `trade → member`，反向依赖会成环。
2. **现有 `member` 侧没有可复用的写能力。** `MemberPointApi` 只有 `addPoint` / `reducePoint`，入参是 `(userId, point, bizType, bizId)`，**没有批次、没有有效期**（`MemberPointApiImpl` 直接转 `createPointRecord`，只插一条 `member_point_record` 并改 `member_user.point`）。要在 `member` 建补发接口，等于把批次的整套语义（`member_point_grant` 的 total/remaining/expire_time、FIFO、作废）搬进 `member`，`trade` 再反向读它。
3. **运营权限码只在 `trade` 侧成体系。** 14 个权限码（10 个普通 + 4 个敏感）全部是 `trade:*`，`trade:point:grant` 与 `trade:refund:create`、`trade:sensitive:grant` 同属一套（12.1 有全表）。放到 `member` 会出现「同一个运营后台页面上的四个按钮分属两套权限码」。
4. **审计与幂等落在同库同事务。** 补发要同时写批次、流水、余额、`trade_entitlement_log`（AC-I4 的「任何变化可定位来源」）。四张表里三张在 `trade`，跨模块 RPC 写会把这四步拆成两个服务的事务。

**因此 `member` 侧的改动只剩三项**：枚举加 4 个值、`member_point_record` 加两列、保留既有读接口。补发积分的写路径是 `POST /admin-api/trade/point/grant` → `BillingLedgerService.grantByOps()` → 同事务写 `member_point_grant` + `member_point_record` + `member_user.point`。**跨服务写 `member_user.point` 这一点是真实的代价**：`trade` 与 `member` 是两个进程（38091 / 38085），`BillingLedgerService` 的「同一事务」只覆盖 `trade` 侧的三张表，`member_user.point` 的更新是 RPC 调用，不在事务内。补偿方式是 5.3 已写的每日校验任务（比对 `SUM(grant.remaining)` 与 `member_user.point`，不一致告警），以及 AC-H3 的「已支付未到账」补偿。这条代价在「入口放 `member`」方案下同样存在，只是换了一个方向——**只要 `trade` 与 `member` 是两个服务，余额与批次就不可能同事务**。

#### 9.2.6 `POST /app-api/trade/subscription/{id}/upgrade`（预检）

按 BILL-025，这个接口**不产生订单**，只返回计价结果供确认页渲染。真正的下单走 9.2.1。

**请求**：`{"targetSkuCode": "yearly"}`

**响应（月度 → 年度，叠加）**：

```json
{
  "code": 0,
  "data": {
    "mode": "STACK",
    "currentSkuCode": "monthly",
    "targetSkuCode": "yearly",
    "currency": "USD",
    "amount": "9900",
    "prorationAmount": "0",
    "prorationLabel": "无需补差",
    "originalExpireAt": "2026-12-01T00:00:00Z",
    "newExpireAt": "2027-12-01T00:00:00Z",
    "walletCredit": "0",
    "quotaNote": "升级后按年度档发放 1200 积分；本周期剩余 34 积分将作废",
    "effectiveAt": "2026-11-24T10:00:00Z"
  }
}
```

**响应（月度 → 终身，含折算）**：

```json
{
  "code": 0,
  "data": {
    "mode": "STACK",
    "currentSkuCode": "monthly",
    "targetSkuCode": "lifetime",
    "currency": "USD",
    "amount": "29900",
    "prorationAmount": "-495",
    "prorationLabel": "剩余 15 天折算为账户余额 4.95 USD",
    "originalExpireAt": "2026-12-01T00:00:00Z",
    "newExpireAt": null,
    "walletCredit": "495",
    "quotaNote": "终身档按终身额度发放；本周期剩余 34 积分将作废",
    "effectiveAt": "2026-11-24T10:00:00Z"
  }
}
```

**字段语义**：

| 字段 | 含义 | 前端用法 |
|---|---|---|
| `amount` | 本次新购金额（**用户实付**） | 确认页主金额 |
| `prorationAmount` | 补差：周期档升级恒 `"0"`；升终身时为负（我方应退） | 仅在非 0 时展示一行 |
| `prorationLabel` | 补差的自然语言说明，由服务端生成 | 直接渲染，**前端不拼文案** |
| `originalExpireAt` | 原到期时间 | 确认页第二行 |
| `newExpireAt` | 顺延后到期时间；升终身时为 `null` | 确认页第三行；`null` 时显示「永久」 |
| `walletCredit` | 折算到钱包的金额（最小单位字符串）；无折算时 `"0"` | 非 0 时展示「已转入账户余额」 |
| `quotaNote` | 额度变化的自然语言说明（新档位发多少、原周期剩余多少作废），由服务端生成 | 确认页第四行；**必须出现**，因为「旧额度作废」是用户最容易事后投诉的一点（AC-F7） |

**为什么 `prorationLabel` 由服务端生成**：文案里要嵌金额与天数，前端拼装会在零小数币种上出错（JPY 不该有小数）。服务端已经知道 `CurrencyScale`，让它一次算完。

**为什么 `mode` 也返回**：将来切 `PRORATION` 时，前端只需按 `mode` 分支渲染，不需要发版。本期恒为 `"STACK"`。

**错误码**：

| 码 | 触发 |
|---|---|
| `1_060_003_000` | 订阅不存在，或不属于当前会员 |
| `1_060_003_001` | 目标档位与当前档位相同（应走 #13 续费） |
| `1_060_003_005` | 目标档位低于当前档位（应走 #15 降级） |
| `1_060_003_006` | 目标档位不存在或已下架 |
| `1_060_003_002` | 升终身的折算值与渠道报价不一致（AC-K13）——**本接口不调渠道**，此码在 #6 下单时返回；列在这里是为了让前端知道「预检通过不等于下单一定通过」 |

#### 9.2.7 其余 20 个会员端接口

以下按 9.1.1 的编号补齐会员端剩余 20 个（#2、#3、#4、#5、#7、#8、#10 ～ #13、#15、#16、#18 ～ #23、#37、#39）。**共用约定**（本节所有接口都适用，不再逐条重复）：

- 响应外层一律 `{code, data, msg}`；`code=0` 为成功，非 0 见 9.3 对应码段。
- 金额一律最小单位十进制**字符串**，与 `currency` 同级（8.2）。
- 时间一律 ISO-8601 UTC（`2026-12-24T08:00:00Z`）。
- 会员身份取自网关注入的登录态，**不接受请求体里的 `userId`**（越权防线，12.1）。
- 列表接口的分页字段见 9.5.2，四态见 9.5.1。

**#2 `GET /app-api/trade/plan/{code}`** — 单个档位详情（购买确认页用）

| 项 | 内容 |
|---|---|
| 路径参数 | `code`：`trade_sku.code`（`monthly` / `yearly` / `lifetime` / `point_pack_100`） |
| 查询参数 | `currency`（可选，缺省取套餐页当前展示币种） |
| 响应 `data` | `{skuCode, name, type, periodType, periodLabel, price:{currency,amount,taxInclusive,taxAmount,totalAmount}, entitlements:[{type,value,cost,label}], purchasable, blockReason, terms:[{code,title,version,url}]}` |
| 约束 | `purchasable=false` 时仍返回完整数据（前端要能渲染「为什么不能买」）；`terms` 为 AC-J2 的三份条款引用，只给 URL 不给正文 |
| 错误码 | `1_060_000_000` 档位不存在 / `1_060_000_001` 已下架 / `1_060_000_002` 该币种无价格 |

**#3 `GET /app-api/trade/entitlement/spec`** — 计量口径公开表（AC-C2）

| 项 | 内容 |
|---|---|
| 响应 `data` | `{skuCode, actions:[{action, actionLabel, entitlementType, cost, costLabel, quotaWindow}], interruptPolicy:{chargeOnInterrupt, ratio, label}}` |
| `quotaWindow` | `DAY`（免费档解读）/ `SESSION`（追问）/ `PERIOD`（付费档解读）/ `NONE`（不计量） |
| `interruptPolicy` | 由 `billing.interrupt.charge.enabled` 与 `ratio` 现算，**前端不写死文案**（10.2 末） |
| 约束 | 会员未登录也能取（免费档口径），登录后返回其实际档位；`cost` 必须与 `BillingGateService` 实际扣减值同源——都读 `trade_entitlement_template.cost`，不许两处各写一份 |
| 错误码 | 无专属码 |

**#4 `GET /app-api/trade/balance`** — 可用积分 / 冻结 / 周期剩余（AC-B1、AC-B7）

| 项 | 内容 |
|---|---|
| 响应 `data` | `{availablePoints, frozenPoints, periodQuota:{total,remaining,endAt,effectiveAt}, wallets:[{currency,balance,balanceLabel}]}` |
| `frozenPoints` | `member_point_grant.status=2` 的 `SUM(remaining)`，与 `availablePoints` **不重叠**（AC-B7） |
| `periodQuota` | `effective_time <= now()` 且未过期的周期批次之和；免费档无周期批次时为 `null` |
| `wallets` | **2026-11-24 新增（AC-K15、10.5.1）**：按币种的钱包余额，`[]` 表示从未有过折算。只有升终身折算过的会员才有元素；`balance` 是最小单位字符串 |
| 约束 | 只读；读的是三处（`member_user.point` / 冻结批次 / 周期批次），不做跨表事务——AC-B7 要求的是「两个数字不重叠」，不是「一次查询」 |
| 错误码 | 未登录 → 网关 401，不返回业务码 |

**#5 `GET /app-api/trade/point/record/page`** — 积分明细

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo`（默认 1）/ `pageSize`（默认 20，上限 100）/ `bizType`（可选）/ `startTime` / `endTime`（可选） |
| 响应 `data` | `{list:[{id, bizId, bizType, bizTypeLabel, title, description, point, totalPoint, frozenPoint, grantId, createTime}], total}` |
| 实现 | **转发 `member` 现有 `/app-api/member/point/record/page`**（9.1.1 #5 已注明），本接口只做两件事：补 `grantId` / `frozenPoint`（8.1.8 新增两列）、把 `bizType` 映射成 31–34 的文案 |
| 约束 | 只读；**不在这里做积分计算**——`totalPoint` 用 `member` 侧的既有值，不重算 |
| 错误码 | 无专属码 |

**#7 `GET /app-api/trade/order/page`** — 订单列表

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize`（默认 10，上限 50）/ `status`（可多值）/ `orderKind`（1 新购 / 2 续费 / 3 升级 / 4 积分包）/ `startTime` / `endTime` |
| 响应 `data` | `{list:[{orderNo, skuName, orderKind, orderKindLabel, currency, amount, status, statusLabel, createTime, paidTime, canPay, canCancel, canAppeal}], total}` |
| `canPay` / `canCancel` | 服务端算，不由前端按状态推断——**待支付且未超时**才 `canPay=true`；超时判定与 `OrderExpireJob` 同源（读时惰性，9.1.1 #10） |
| 约束 | 只返回当前会员自己的订单；`deleted=1` 的不返回 |
| 错误码 | 无专属码 |

**#8 `GET /app-api/trade/order/{no}`** — 订单详情

| 项 | 内容 |
|---|---|
| 路径参数 | `no`：`trade_order.no`（**不是 `id`**——用户可见的是 `no`，`id` 不外露） |
| 响应 `data` | `{orderNo, skuName, orderKind, currency, amount, taxAmount, taxInclusive, priceVersion, status, statusLabel, payState, payStateLabel, payFailCode, createTime, paidTime, expireTime, subscriptionId, upgradeFrom:{skuName, expireAt}\|null, payOrder:{payOrderId, channelCode, channelOrderNo}\|null, entitlements:[{type,label,value,grantedAt}], refund:{status,amount,reason}\|null, appeal:{id,status,statusLabel}\|null}` |
| `payState` / `payFailCode` | AC-K12 的落地：`payState=1` 时前端渲染 `payStateLabel`「等待认证」并**不显示失败**；`payFailCode` 由服务端映射成文案，前端不解析渠道原始码（9.3.3 的 `1_060_002_002` 与 `1_060_002_003` 由它区分）。**文案里不写「新窗口」**——3DS 挑战在渠道收银台内完成（A5 / 12.2 整页跳转），用户不会回到我方页面看到新窗口 |
| 用途 | AC-D7 的双向追溯（订单→权益/退款/申诉）；AC-I3 的运营侧查单读同一份数据（9.2.8 #25 多一层） |
| 约束 | `no` 与当前会员不匹配时返回 `1_060_001_000`（不区分「不存在」与「不属于你」，避免枚举他人订单号） |
| 错误码 | `1_060_001_000` 订单不存在 |

**#10 `POST /app-api/trade/order/{no}/cancel`** — 取消待支付订单

| 项 | 内容 |
|---|---|
| 请求 | `{reason?: string}`（可选，≤ 100 字） |
| 响应 `data` | `{orderNo, status:"CANCELED", statusLabel:"已取消"}` |
| 约束 | 只有 `status=UNPAID` 且未超时可取消；幂等键**可选**（9.1.1 #10）——重复取消返回同一结果而不是报错；已支付的订单不能取消（走退款，9.2.8 #26） |
| 错误码 | `1_060_001_000` 订单不存在 / `1_060_001_001` 状态不允许该操作 |

**#11 `GET /app-api/trade/subscription/current`** — 当前订阅详情

| 项 | 内容 |
|---|---|
| 响应 `data` | `{id, skuCode, skuName, status, statusLabel, currency, amount, autoRenew, currentPeriodStart, currentPeriodEnd, pendingChange:{skuCode, skuName, effectiveAt}\|null, cancelReason, canRenew, canUpgrade, canDowngrade, managementEntry:{mode:"CHANNEL_PORTAL"\|"IN_APP", url, label}}` |
| `canRenew` | `status=ACTIVE` 且 `autoRenew=false` 时为 `true`（AC-F11 的前提：自动续费开启时不提供手动续费入口，10.4 末） |
| `canDowngrade` | 目标档位低于当前档位且无 `pendingChange` |
| 无订阅时 | 返回 `data: null` + `code: 0`（**不报错**——免费会员进会员中心是正常路径，AC-G1） |
| 错误码 | 无专属码（`1_060_003_000` 只在明确要求订阅的写接口上用） |

**#12 `POST /app-api/trade/subscription/{id}/auto-renew`** — 开关自动续费（AC-G3、AC-F4）

| 项 | 内容 |
|---|---|
| 请求 | `{enabled: boolean, idempotencyKey: string}` |
| 响应 `data` | `{autoRenew, nextCharge:{date, amount, currency}\|null, channelSynced: boolean}` |
| 约束 | 必须**先调渠道**再改我方状态（`BillingChannelClient.changeSubscription` 或渠道的开关接口）；渠道失败返回 `1_060_003_004`，我方状态不变。`channelSynced=false` 时前端要提示「已提交，渠道侧生效可能延迟」 |
| 幂等 | 键必填；重复提交同一键返回同一结果 |
| 错误码 | `1_060_003_000` 无有效订阅 / `1_060_003_004` 渠道变更失败 |

**#13 `POST /app-api/trade/subscription/{id}/renew`** — 手动续期同档位（AC-F11）

| 项 | 内容 |
|---|---|
| 请求 | `{idempotencyKey: string, returnPath?: string}` |
| 响应 `data` | 与 9.2.2 同形：`{payOrderId, redirectUrl, expiresAt}`——**续费也是一次下单 + 一次支付**，不是直接改订阅 |
| 约束 | 校验 `sku_id` 与当前订阅相同（不同则报 `1_060_003_001` 引导用升级）；校验 `autoRenew=false`（为 `true` 时返回 `1_060_003_007`，见下）；校验 `status=ACTIVE` 且未过期 |
| 支付成功后 | `current_period_end += 1 周期`；新批次 `effective_time = 原 current_period_end`（8.1.7、10.4 末） |
| 新增错误码 | `1_060_003_007` 自动续费已开启，无需手动续费 → 文案「已开启自动续费，将按期自动扣款」，动作：关闭自动续费（AC-G3）或等待扣款 |
| 错误码 | `1_060_003_000` / `1_060_003_001` / `1_060_003_007` |

**#15 `POST /app-api/trade/subscription/{id}/downgrade`** — 降级（下周期生效，AC-F8）

| 项 | 内容 |
|---|---|
| 请求 | `{targetSkuCode: string, idempotencyKey: string}` |
| 响应 `data` | `{pendingSkuCode, pendingSkuName, effectiveAt, lostEntitlements:[{type,label,from,to}], currentPeriodEnd}` |
| 约束 | 目标档位必须**低于**当前档位（不低于则 `1_060_003_005`）；不产生订单、不调渠道收款——只在 `trade_subscription` 写 `pending_sku_id` / `pending_effective_at`；`lostEntitlements` 是 AC-F8「确认页明确写出届时将失去的权益」的数据来源，**由服务端算**（前端拿不到旧档位模板） |
| 生效方式 | 下一个周期扣款成功时（10.4）把 `pending_sku_id` 落成 `sku_id`；不额外上调度器 |
| 错误码 | `1_060_003_000` / `1_060_003_005` / `1_060_003_006` 目标档位不存在或已下架 |

**#37 `POST /app-api/trade/subscription/{id}/downgrade/cancel`** — 撤销待生效的降级（AC-K14）

| 项 | 内容 |
|---|---|
| 请求 | `{idempotencyKey: string}` |
| 响应 `data` | `{pendingSkuCode: null, currentSkuCode, currentPeriodEnd}` |
| 约束 | 只在 `pending_sku_id IS NOT NULL` 时有意义：清空 `pending_sku_id` / `pending_effective_at`，**不调渠道、不产生订单、不退款**；无待生效降级时返回 `1_060_003_008` |
| 幂等 | 键必填；重复提交同一键返回同一结果 |
| 错误码 | `1_060_003_000` 订阅不存在 / `1_060_003_008` 当前没有待生效的降级 |

**为什么撤销必须单独一个接口，而不是让 #15 传 `targetSkuCode: null`**：`#15` 的语义是「设置降级目标」，允许 `null` 会让「不传」与「传 null」两种写法含义不同（一个报参数缺失、一个撤销），接口的入参校验会失去意义。单开一个接口，动作名即语义。

**`#6` 与 `#14` 的升级路径必须清 `pending_sku_id`**——这是 V6 的核心修复。会员「降级到月度 → 再升级到年度」时，若升级不清 pending，下一个周期扣款成功会把 `pending_sku_id` 落成 `sku_id`，把刚升级的年度打回月度。规则写在这里，实现点有两处：

| 位置 | 动作 |
|---|---|
| `POST /app-api/trade/order`（`upgradeFromSubscriptionId` 非空时） | 校验通过后**不在此清**——下单不是生效点，清了会与「支付失败则订阅完全不动」矛盾（10.5 失败表第一行） |
| `notifyPaid` 的升级分支（10.5 支付成功后） | **在同一事务内** `UPDATE trade_subscription SET sku_id=?, current_period_end=?, pending_sku_id=NULL, pending_effective_at=NULL` |

**为什么清理点必须在 `notifyPaid` 而不是下单时**：AC-F7 的语义是「支付成功当刻切档」。若下单就清 pending，用户下单后放弃支付，降级也一并消失了——这是两个独立意图的相互污染。`notifyPaid` 是唯一的生效点，清理与切档同事务，才不会出现「档位换了但 pending 还在」。

**`#37` 与 `#15` 都需要在响应里带上 `pendingSkuCode`**：会员中心据此渲染「将于 X 日降为 Y，[撤销]」。`#11 /subscription/current` 的 `pendingSku` 字段是同一份数据（8.3 的 `SubscriptionView`）。

**#16 `GET /app-api/trade/subscription/management-entry`** — 订阅管理入口（AC-K5）

| 项 | 内容 |
|---|---|
| 响应 `data` | `{mode:"CHANNEL_PORTAL"\|"IN_APP", url, label, fallbackReason}` |
| `mode=CHANNEL_PORTAL` | 渠道托管页（如 Stripe Billing Portal），`url` 由渠道现取，**带签名且有有效期**，前端不可缓存 |
| `mode=IN_APP` | 渠道不提供托管页时降级：`url` 指向我方会员中心订阅页，`fallbackReason` 说明「部分操作需联系客服」 |
| 约束 | 渠道取 URL 失败时返回 `1_060_003_003`，前端显示「该订阅当前无法在渠道侧管理」+ 客服入口，**不显示死链** |
| 错误码 | `1_060_003_000` / `1_060_003_003` |

**#18 `GET /app-api/trade/notice/page`** — 通知列表（AC-I1）

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize`（默认 20，上限 100）/ `unreadOnly`（bool，默认 false）/ `type`（可选，多值） |
| 响应 `data` | `{list:[{id, type, typeLabel, title, content, actionPath, readAt, createTime}], total, unreadCount}` |
| `actionPath` | 站内绝对路径（`/orders/xxx`、`/membership`），前端据此渲染「去查看 / 去续费 / 管理自动续费」按钮（AC-I1「可直接操作的去处」） |
| 约束 | 只返回当前会员的 `member_notice`；`deleted=1` 不返回 |
| 错误码 | 无专属码 |

**#19 `POST /app-api/trade/notice/{id}/read`** — 标记已读

| 项 | 内容 |
|---|---|
| 路径参数 | `id`：`member_notice.id`（字符串） |
| 请求 | 空体 |
| 响应 `data` | `{id, readAt, unreadCount}` |
| 约束 | 幂等（已读再标返回同一 `readAt`，不刷新时间）；`id` 不属于当前会员时返回 `1_060_009_000`（见下） |
| 新增错误码 | `1_060_009_000` 通知不存在 → 文案「通知不存在或已删除」，动作：刷新列表（9.3.9a） |
| 错误码 | `1_060_009_000` |

**#20 `POST /app-api/trade/appeal`** — 提交申诉（AC-H1）

| 项 | 内容 |
|---|---|
| 请求 | `{orderId: string, type: 1\|2\|3, description: string, idempotencyKey: string}`（`type`：1 重复扣款 / 2 支付成功未到账 / 3 权益未生效） |
| 响应 `data` | `{appealId, status:"SUBMITTED", statusLabel:"已提交", acceptedDeadline, conclusionDeadline}` |
| 时限 | `acceptedDeadline = 提交时刻 + 4h`，`conclusionDeadline = 提交时刻 + 48h`——**从会员提交时刻起算，连续计时，不排除非工作时段**（AC-H1）。这两个时间点直接展示给用户，不是内部 SLA |
| 约束 | `description` ≥ 10 字；同一订单同类型已有「处理中」申诉时返回 `1_060_006_001`；`orderId` 必须属于当前会员（否则 `1_060_001_000`） |
| 错误码 | `1_060_001_000` / `1_060_006_001` |

**#21 `GET /app-api/trade/appeal/page`** — 申诉列表与进度

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize`（默认 20）/ `status`（可选） |
| 响应 `data` | `{list:[{appealId, orderNo, type, typeLabel, description, status, statusLabel, acceptedAt, concludedAt, conclusion, conclusionLabel, conclusionNote, grantId, slaBreached, nextDeadline}], total}` |
| `conclusionNote` / `grantId` | **2026-11-24 新增（8.1.11）**：结论说明与「补发」时对应的批次 ID。AC-H1 要求「结果通知会员」，只给枚举值会员看不懂；`grantId` 让会员点进 `#5` 积分明细看到具体那一笔 |
| `slaBreached` | 当前时刻已过 `acceptedDeadline` 或 `conclusionDeadline` 且状态未推进时为 `true`；**由服务端算**，用于前端显示「处理超时，已升级」 |
| `nextDeadline` | 下一个必须给出结论的时间点；AC-H1 允许「依赖渠道确认时给阶段性结论 + 新预计时间」，此时 `nextDeadline` 取最新的预计时间 |
| 错误码 | `1_060_006_000` 申诉不存在（详情路由 `/orders/:orderNo` 带 `appealId` 时查不到） |

**#22 `GET /app-api/trade/pay-method/list`** — 当前区域可用支付方式（AC-E6）

| 项 | 内容 |
|---|---|
| 查询参数 | `currency`（必填）/ `region`（可选，缺省按 IP 判国别） |
| 响应 `data` | `{region, currency, methods:[{code, name, iconUrl, extraAuth: boolean}], taxInclusive}` |
| 约束 | 数据源是 `BillingChannelClient.listPaymentMethods(currency, region)`；**不可用的方式不返回**（AC-E6 明确「不显示为可选项，也不显示为置灰项」）；`extraAuth=true` 表示需要 3DS 等额外验证（对应 `1_060_002_002`） |
| 错误码 | `1_060_002_005` 支付方式不可用（整组为空时） |

**#23 `POST /app-api/trade/quote`** — 含税报价（AC-K16）

| 项 | 内容 |
|---|---|
| 请求 | `{skuCode: string, currency: string, region?: string}` |
| 响应 `data` | `{currency, amount, taxAmount, totalAmount, taxInclusive, taxLabel, quoteExpiresAt}` |
| 约束 | 调 `BillingChannelClient.quoteTax(amountMinor, currency, region)`；**报价有时效**（渠道返回的 `quoteExpiresAt`，通常几分钟），下单时重新算并校验差额（AC-K13 的「价格已变化，请重新确认」正是这条的落地）；幂等键**可选**（9.1.1 #23）——它是计算，不写数据 |
| 错误码 | `1_060_000_000` / `1_060_000_002` |

**#39 `GET /app-api/trade/wallet/record/page`** — 账户余额明细（AC-K15 后半句）

| 项 | 内容 |
|---|---|
| 查询参数 | `currency`（**必填**）/ `pageNo`（默认 1）/ `pageSize`（默认 10，上限 50） |
| 响应 `data` | `{list:[{id, currency, bizType, bizTypeLabel, title, price, balance, orderNo, createTime}], total}` |
| `bizType` / `bizTypeLabel` | `3` 余额抵扣 / `4` 退款回补 / `5` 升级折算（`1` 充值、`2` 充值退款、`6` 转账在本期不会出现，出现则 `bizTypeLabel` 给数字，不猜文案） |
| `price` | 最小单位字符串，**带符号**：正入账、负出账（`"-990"`）。前端据此决定要不要显示 `-`，不由 `bizType` 推断——退款回补是正数，但同一 `bizType` 将来也可能有负数调整 |
| `orderNo` | **来源订单号，可为 `null`**。`null` 只有一种成因：来源行已被删除——订单（`PAYMENT` / `UPDATE_BALANCE` 行）或退款记录（`PAYMENT_REFUND` 行）。**逻辑删除也算**：`TradeOrderDO` / `TradeRefundDO` 走 `@TableLogic`，`selectByIds` 查不到 `deleted=1` 的行，与物理删除同效。前端对 `null` 不渲染链接，流水行照常显示——把「订单没了」渲染成「没有来源」会让人以为这条流水是凭空产生的 |
| 实现 | pay 侧只读 RPC `PayWalletApi.getWalletTransactionPage(userId, userType, page)` → 按 `BillingCurrencyWalletType` 把币种翻成 `userType` → `trade` 侧把 `biz_id` 解成订单号：`PAYMENT` / `UPDATE_BALANCE` 的 `biz_id` 是 `trade_order.id`，`PAYMENT_REFUND` 的是 `trade_refund.id`（先查退款行拿到 `order_id`），两类 ID 批量 `selectByIds` 一次取全 |
| 约束 | 只读，**不建钱包行**（钱包行不存在返回空页，不是 404）；`currency` 不在 `BillingCurrencyWalletType` 内返回 `1_060_001_004`（与下单时「该币种没有账户」同一个码）；只返回当前会员自己的流水 |
| 错误码 | `1_060_001_004` 该币种不支持余额 |

**为什么这条链路必须在 trade 里拼，pay 不能自己给订单号**：`biz_id` 里存的是 trade 的主键，pay 拿到它什么也答不出来；反过来 trade 的 DAL 不碰 pay 的表（`grep pay_wallet dal/` 零命中），只能走 RPC。跨模块读的既有形态是 `OperateLogApi` 那类分页 RPC（`@SpringQueryMap` + `PageParam` + `PageResult`），这里沿用。

**为什么退款行要过一层**：`PAYMENT_REFUND` 的 `biz_id` 是 `trade_refund.id` 而不是订单 ID（10.6.1 的退款回补写的是退款记录）。不认这一层，退款行的 `orderNo` 会永远为空——而退款恰恰是用户最想追溯的那一笔。

**为什么 `price` 带符号而不是给一个 `direction` 字段**：符号已经是最短的正负表达，再加一个方向字段就有两个真源，二者不一致时没人知道该信哪个。

#### 9.2.8 其余 12 个运营端接口

运营端与会员端的差别只有三处，其余字段同形：**身份取自后台登录态**（`system_users`，不是 `member_user`）、**每个接口一个 `trade:*` 权限码**（9.1.2 已列，12.1 有校验方式）、**写操作都要求 `trade:sensitive:*`** 用于补发与退款。

**#24 `GET /admin-api/trade/order/page`** — 业务订单视角列表

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize`（默认 10，上限 100）/ `userId` / `orderNo` / `status` / `orderKind` / `subscriptionId` / `skuCode` / `startTime` / `endTime` |
| 响应 `data` | `{list:[{orderNo, userId, nickname, skuName, orderKind, currency, amount, status, statusLabel, subscriptionId, payChannelCode, createTime, paidTime}], total}` |
| 与会员端 #7 的差别 | 多 `userId` / `nickname` / `subscriptionId` / `payChannelCode` 四个字段；筛选多 `userId` 与 `subscriptionId`（AC-I8「补订阅维度」） |
| 权限 | `trade:order:query` |
| 错误码 | 无专属码 |

**#25 `GET /admin-api/trade/order/{id}`** — 业务订单详情（四块）

| 项 | 内容 |
|---|---|
| 路径参数 | `id`：`trade_order.id`（**运营端用 `id`**，因为运营可能拿到的是内部系统给的 ID；会员端 #8 用 `no`） |
| 响应 `data` | `{order:{...同 #8 全部字段, userId, nickname}, payOrder:{...}, subscription:{...}, entitlements:[{type,label,value,grantedAt,channelConfirmedAt}], refunds:[...], appeals:[...], gateTraces:[{action,reason,createTime}]}` |
| 用途 | AC-I3「可看到订单全生命周期、积分发放记录、退款记录、申诉记录」——**四块缺一不可**；`gateTraces` 是额外的一块（AC-I7 的两条转化路径指标要能落到具体订单） |
| 权限 | `trade:order:query` |
| 错误码 | `1_060_001_000` |

**#26 `POST /admin-api/trade/refund`** — 发起退款（AC-I8）

| 项 | 内容 |
|---|---|
| 请求 | `{orderId: string, amount: string, currency: string, reason: string, appealId?: string, idempotencyKey: string}` |
| 响应 `data` | `{refundId, status:"PROCESSING", statusLabel:"处理中", channelRefundId}` |
| 约束 | `reason` 必填 ≥ 5 字（`1_060_006_003`）；`amount` ≤ 订单可退金额（`1_060_006_002`）；订单状态必须可退（`1_060_006_004`）；`appealId` 非空时把申诉结论置为「退款」并回填 `concluded_at`（AC-H1 的三选一） |
| 权限 | `trade:refund:create` + `trade:sensitive:refund` |
| 错误码 | `1_060_001_000` / `1_060_006_002` / `1_060_006_003` / `1_060_006_004` |

**#28 `GET /admin-api/trade/reconcile/batch/page`** — 对账批次列表（AC-I2）

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize` / `channelCode` / `startDate` / `endDate` / `status` |
| 响应 `data` | `{list:[{batchId, bizDate, channelCode, status, statusLabel, totalCount, diffCount, startedAt, finishedAt}], total, lastExecutedAt}` |
| `lastExecutedAt` | **跨批次取最大 `biz_date`**，放在顶层——AC-I2 要求「漏执行时能看出来」，前端用它判断「今天还没跑」并标红 |
| 权限 | `trade:reconcile:query` |
| 错误码 | 无专属码 |

**#29 `GET /admin-api/trade/reconcile/diff/page`** — 差异明细（四类分列可筛）

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize` / `batchId`（可选）/ `diffType`（1 金额不符 / 2 状态不符 / 3 渠道有本站无 / 4 本站有渠道无）/ `handled`（bool） |
| 响应 `data` | `{list:[{id, batchId, diffType, diffTypeLabel, localId, localOrderNo, channelId, detail, handled, handleNote, handledBy, handledAt}], total, countsByType:{1:n,2:n,3:n,4:n}}` |
| `countsByType` | 四类各多少条，放在顶层让列表页直接渲染分列标签，不必发四次请求 |
| 权限 | `trade:reconcile:query` |
| 错误码 | 无专属码 |

**#30 `POST /admin-api/trade/reconcile/diff/{id}/handle`** — 标记已处理

| 项 | 内容 |
|---|---|
| 请求 | `{handleNote: string}` |
| 响应 `data` | `{id, handled:true, handledAt}` |
| 约束 | **只标记，不改订单状态**（AC-I2 明确「不自动修改订单状态」，这条对人工也一样：要改单走退款或补发，走业务事件）；已处理再提交返回 `1_060_007_002` |
| 权限 | `trade:reconcile:handle` |
| 错误码 | `1_060_007_002` |

**#31 `GET /admin-api/trade/appeal/page`** — 申诉列表（含 SLA 超时标记）

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize` / `status` / `slaBreached`（bool）/ `userId` / `startTime` / `endTime` |
| 响应 `data` | `{list:[{appealId, orderNo, userId, nickname, type, description, status, acceptedAt, concludedAt, conclusion, slaBreached, waitingHours, nextDeadline}], total, breachedCount}` |
| `waitingHours` | 从提交时刻起算的连续小时数（AC-H1 的「连续计时」），服务端算 |
| `breachedCount` | 已超时未结论的条数，供页面顶部显示待办数 |
| 权限 | `trade:appeal:query` |
| 错误码 | 无专属码 |

**#38 `POST /admin-api/trade/appeal/{id}/conclude`** — 提交申诉结论（AC-H1 的「三选一」）

| 项 | 内容 |
|---|---|
| 请求 | `{conclusion: 1\|2\|3, note: string, grantPoint?: int, idempotencyKey: string}` |
| 响应 `data` | `{appealId, status:"CONCLUDED", conclusion, conclusionLabel, concludedAt, executed:{refundId?, grantId?}}` |
| `conclusion=1 维持` | 不改订单、不改权益；只写 `conclusion_note` + 发 `member_notice(type=7)` |
| `conclusion=2 退款` | **转调 `#26` 的内部方法**（不重复实现退款），`appealId` 作为 `#26` 的入参回填；本接口不直接调渠道 |
| `conclusion=3 补发` | 调 `BillingLedgerService.grantByOps()`（与 `#27` 同一条路径），`source_id=appeal.id`；`grantPoint` 必填且 > 0；回填 `grant_id` |
| 约束 | `note` 必填 ≥ 5 字；只有 `status=2 已受理` 可结论（`status=1 已提交` 需先受理，`status=3` 再提交返回 `1_060_006_005`）；`conclusion=3` 时 `grantPoint` 必填 |
| 权限 | `trade:appeal:handle` + `trade:sensitive:appeal` |
| 错误码 | `1_060_006_000` 申诉不存在 / `1_060_006_005` 申诉状态不允许结论 / `1_060_006_006` 结论参数非法（`grantPoint` 缺失或 ≤ 0）/ `1_060_005_002` 会员不存在 |

**为什么三种结论必须共用一个接口**：AC-H1 的条文是「三选一」，一个申诉只能有一个结论。拆成三个接口（`/uphold`、`/refund`、`/regrant`）会让「先点了维持、又想改退款」变成两次调用，而 `status=3 已结论` 是终态——第二个调用必然失败，运营会以为是 bug。一个接口 + 一个 `conclusion` 枚举，语义就是「给这个申诉定一个结论」。

**为什么「退款」要转调 `#26` 而不是自己实现**：`#26` 已经处理了金额上限、订单状态校验、渠道调用、`trade_refund` 落库。在 `#38` 里重写一遍，两条退款路径的校验迟早会分叉（`#26` 加了新校验，`#38` 没加）。**`#38` 的 `conclusion=2` 只是一次内部方法调用**，不产生新的渠道交互。

**「维持」为什么不改任何数据**：AC-H5 的语义是「结论为维持 → 权益回到可用」，而那是**争议（dispute）** 的结论，不是**申诉（appeal）** 的结论——两者是不同的表（`trade_refund` vs `trade_appeal`）。申诉的「维持原状」就是「会员说的问题不存在」，订单与权益本就没错，改反而是错的。**这一点在 10.9.1 与本节必须分开读**：解冻由 `charge.dispute.closed` 驱动，不由申诉结论驱动。

**`#21` 会员端要能看到结论说明**：`conclusion_note` 与 `grant_id` 一并返回，会员点「补发」那一笔能跳到积分明细（`#5` 的 `grantId` 过滤）。

**#32 `GET /admin-api/trade/risk/action/page`** — 风控处置记录

| 项 | 内容 |
|---|---|
| 查询参数 | `pageNo` / `pageSize` / `userId` / `status`（1 生效中 / 2 已到期 / 3 已解除）/ `triggerCode` |
| 响应 `data` | `{list:[{id, userId, nickname, type, triggerCode, triggerCodeLabel, triggerCount, windowLabel, createdAt, expireAt, status, statusLabel, releasedBy, releaseReason, releasedAt}], total}` |
| 权限 | `trade:risk:query` |
| 错误码 | 无专属码 |

**#33 `POST /admin-api/trade/risk/action/{id}/release`** — 人工解除处置

| 项 | 内容 |
|---|---|
| 请求 | `{reason: string}`（必填 ≥ 5 字） |
| 响应 `data` | `{id, status:3, statusLabel:"已解除", releasedAt}` |
| 约束 | 已到期或已解除再解除返回 `1_060_008_002`；`reason` 缺失返回 `1_060_008_003`；解除只置 `status=3` + 记录人，**不删行**——处置记录是审计证据（13.2.1） |
| 权限 | `trade:risk:release` + `trade:sensitive:risk` |
| 错误码 | `1_060_008_001` / `1_060_008_002` / `1_060_008_003` |

**#34 `GET /admin-api/trade/risk/dispute/count`** — 查某会员当前窗口内拒付次数

| 项 | 内容 |
|---|---|
| 查询参数 | `userId`（必填） |
| 响应 `data` | `{userId, dailyCount, dailyThreshold, weeklyCount, weeklyThreshold, restricted, actions:[{id, triggerCode, expireAt}]}` |
| 用途 | 下单前诊断——运营遇到「这个会员为什么买不了」时，一次请求看到计数与阈值和生效中的处置，不必翻两张表 |
| 权限 | `trade:risk:query` |
| 错误码 | 无专属码 |

**#35 `GET /admin-api/trade/reconcile/diff/export-excel`** — 导出差异明细（AC-I8「财务角色的对账页可导出差异明细」）

| 项 | 内容 |
|---|---|
| 查询参数 | 与 #29 **完全一致**：`batchId` / `diffType` / `handled`。**没有 `pageNo` / `pageSize`**——导出即全量，`PageParam.PAGE_SIZE_NONE` |
| 响应 | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`，文件名 `对账差异-{bizDate或batchId}-{yyyyMMddHHmm}.xlsx`，**不是 `CommonResult` 包 JSON** |
| 列 | `差异类型` / `业务订单号` / `渠道单号` / `本侧金额` / `渠道金额` / `本侧状态` / `渠道状态` / `双方原始数据` / `是否已处理` / `处理说明` / `处理人` / `处理时间`。金额按该币种最小单位换算成可读值并在列头标注币种（JPY 无小数位，AC-K18 的「金额对外表达只有一套」） |
| 空结果 | 仍返回表头 + 空表体的文件，**不返回 404 或空 JSON**——财务拿到空文件才知道「今天没有差异」，拿到错误页无法判断是没差异还是导出坏了 |
| 留痕 | 写 `system_operate_log`（`operateType=EXPORT`，yudao `@ApiAccessLog` 既有能力），记录筛选条件与导出行数。导出的是全量差异，属于 AC-I8「四项操作全部留痕」的范围——**导出也是操作**，否则无法回答「谁在什么时候把差异明细带走过」 |
| 实现 | 与 yudao 既有导出同构：`ExcelUtils.write(response, ...)`，见 `ConfigController#exportConfig`。差异量小（8.1.19：差异是异常行，首年预估远小于订单数），一次性内存导出即可，不做分片流式 |
| 权限 | `trade:reconcile:export`（**独立于 `trade:reconcile:query`**，理由见 9.1.2 表下说明） |
| 错误码 | 无专属码；`batchId` 不存在时返回空文件（与空结果同处理，不区分） |

**为什么单独一个接口而不是给 #29 加 `export=true`**：导出返回二进制流、分页接口返回 JSON，两者的 `Content-Type`、错误处理、前端调用方式（`a[download]` vs `fetch`）全不同。合并后每个调用点都要按 `Accept` 分支，而这类「同一个 URL 两种响应类型」的接口在网关日志、限流、缓存三处都会出问题。

#### 9.2.9 渠道回调 #36

**#36 `POST /admin-api/pay/notify/stripe`** — 完整契约见 **9.4.1（处理顺序）与 9.4.2（应答格式）**，此处只补三件它们没写的事：

| 项 | 内容 |
|---|---|
| 请求头 | `Stripe-Signature`（必校验）、`Content-Type: application/json` |
| 请求体 | 渠道原始报文，**原样保留进 `trade_channel_event.payload`**（8.1.12），用于排障与重放 |
| 应答 | 处理成功返回 `200` + `{"code":0}`；验签失败 `400`；已知但不关心的事件类型返回 `200`（**不是 4xx**——返回 4xx 会让渠道无限重试无关事件） |
| 幂等 | `trade_channel_event` 的 `uk(channel_code, event_id)`（BILL-009）；命中直接返回 `200` |
| 回查 | **不信任事件顺序**，收到任何事件后按 `queryPayment` / `querySubscription` 回查渠道再落状态（9.4.1 第 4 步） |
| 超时 | 渠道要求 20s 内应答；超时前未处理完的落 `status=1 已接收`，由补偿任务续做（9.1.3 的 10s 限流不适用于本接口——渠道调用不受我方限流约束） |

### 9.3 错误码

段号 `1_060_xxx_xxx`（`trade` 域，未被占用——3.1 已核实现有模块用 `1_001` / `1_002` / `1_007` / `1_040` / `1_050`）。

**每一条都必须有「前端展示文案」与「用户可执行动作」两列**。缺这两列的码表等于让前端自己编文案，最终会出现「操作失败」四个字。

#### 9.3.1 商品与价格（`1_060_000_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_000_000 | 档位不存在 | 「该套餐已下架」 | 返回套餐页 |
| 1_060_000_001 | 档位已下架 | 「该套餐暂不可购买」 | 返回套餐页，选择其他档位 |
| 1_060_000_002 | 该币种无价格 | 「该币种暂不支持此套餐」 | 切换币种 |
| 1_060_000_003 | 该区域不可购买 | 「你所在地区暂不提供购买」 | 无（只可浏览） |
| 1_060_000_004 | 退款政策未确认（AC-H2 的两项法定同意未勾选） | 「请先阅读并确认退款政策」 | 勾选后重新提交 |

#### 9.3.2 订单（`1_060_001_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_001_000 | 订单不存在 | 「订单不存在或已删除」 | 返回订单列表 |
| 1_060_001_001 | 订单状态不允许该操作 | 「当前订单状态不支持此操作」 | 刷新订单详情 |
| 1_060_001_002 | 订单已超时关闭 | 「本次支付已超时」 | 重新下单（AC-D3） |
| 1_060_001_003 | 幂等键重复但参数不同 | 「请求冲突，请刷新后重试」 | 刷新页面 |

#### 9.3.3 支付（`1_060_002_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_002_000 | 支付单创建失败 | 「支付发起失败，请稍后重试」 | 重试支付（订单不丢失） |
| 1_060_002_001 | 支付进行中 | 「支付正在处理中」 | 等待，不重复点击（AC-E5） |
| 1_060_002_002 | 渠道要求额外认证 | 「等待认证」 | 继续认证（AC-K12） |
| 1_060_002_003 | 渠道返回失败 | 「支付未成功」 | 更换支付方式重试 |
| 1_060_002_004 | 渠道状态未知 | 「正在确认支付结果」 | 等待，页面自动刷新（AC-K9） |
| 1_060_002_005 | 支付方式不可用 | 「该支付方式当前不可用」 | 选择其他支付方式 |

#### 9.3.4 订阅（`1_060_003_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_003_000 | 无有效订阅 | 「你当前没有生效中的订阅」 | 前往套餐页 |
| 1_060_003_001 | 已是同档位 | 「当前已是该套餐」 | 使用续费入口（AC-F11） |
| 1_060_003_002 | 升级折算值与渠道不一致（**仅升终身**） | 「价格已变化，请重新确认」 | 重新进入升级页（AC-K13） |
| 1_060_003_003 | 渠道拒绝提供管理页 | 「该订阅当前无法在渠道侧管理」 | 联系客服（AC-K5） |
| 1_060_003_004 | 渠道订阅变更失败 | 「变更未成功，权益保持不变」 | 重试或联系客服 |
| 1_060_003_005 | 升级目标档位不高于当前档位 | 「目标套餐不低于当前套餐」 | 改用续费或降级入口 |
| 1_060_003_006 | 升级目标档位不存在或已下架 | 「该套餐暂不可购买」 | 返回套餐页 |
| 1_060_003_007 | 自动续费已开启，无需手动续费 | 「已开启自动续费，将按期自动扣款」 | 关闭自动续费（AC-G3），或等待扣款（AC-F11） |
| 1_060_003_008 | 当前没有待生效的降级 | 「当前没有待生效的降级」 | 无需操作（幂等语义，前端直接刷新订阅详情） |

#### 9.3.5 权益与额度（`1_060_004_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_004_000 | 权益不足（档位） | 「该功能需要升级套餐」 | **主**：升级套餐；**次**：查看权益对比（AC-C8） |
| 1_060_004_001 | 额度不足 | 「本次需要 X，你还差 Y」 | **主**：购买积分包；**次**：升级套餐（AC-B6） |
| 1_060_004_002 | 追问轮数用尽 | 「本次会话的追问次数已用完」 | **主**：升级套餐；**次**：开新会话（AC-A11） |
| 1_060_004_003 | 档案数量达上限 | 「已存档 N 份，上限 M 份」 | **主**：升级套餐；**次**：删除旧档案（AC-C9） |
| 1_060_004_004 | 积分冻结中 | 「该部分积分正在处理中」 | 查看申诉进度（AC-B7） |

**`1_060_004_000` 与 `1_060_004_001` 必须是两个码**。这是 AC-C8 的核心：合并成一个「当前不可用」，两条转化路径同时失效。

**`1_060_004_xxx` 这一组不由 `trade` 的接口返回，而是由被拦截的既有入口返回**——这是它与其余八组最大的不同，也是它们不进 9.1 / 9.2 契约的原因：

| 码 | 由谁返回 | 拦截点 |
|---|---|---|
| `_000` / `_001` / `_004` | `AppDocumentController` 的三个导出入口（7.1.2）、`POST /app-api/miniapp/insight/chat` 的计费前置 | `BillingGateService.check(EXPORT / INSIGHT)` |
| `_002` | `POST /app-api/miniapp/insight/chat`（追问轮） | `check(FOLLOW_UP)`，读 `insight_session.round_count`（8.1.15(2)） |
| `_003` | `POST /app-api/miniapp/archive/*`（存档） | `check(ARCHIVE)` |

**这五个码是 9.1 之外唯一的「既有接口新增错误码」**，14.1 的「API（改动）」一行说的就是这件事。写契约时不必在 9.2 里再列一遍——但**测试必须覆盖**（15.3 的「拦截」一行），否则「拦截返回哪个码」只存在于这张表里。

#### 9.3.6 积分（`1_060_005_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_005_000 | 补发数量非法 | 「发放数量必须大于 0」 | 修改数量（运营） |
| 1_060_005_001 | 理由缺失 | 「请填写补发理由」 | 填写理由（运营） |
| 1_060_005_002 | 会员不存在 | 「该会员不存在」 | 核对会员 ID（运营） |

#### 9.3.7 退款与申诉（`1_060_006_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_006_000 | 申诉不存在 | 「申诉记录不存在」 | 返回申诉列表 |
| 1_060_006_001 | 该订单已有处理中的申诉 | 「该订单正在处理中」 | 查看进度 |
| 1_060_006_002 | 退款金额超限 | 「退款金额不能超过订单金额」 | 修改金额（运营） |
| 1_060_006_003 | 退款理由缺失 | 「请填写退款理由」 | 填写理由（运营，AC-I8） |
| 1_060_006_004 | 订单不满足退款条件 | 「该订单当前不可退款」 | 核对订单状态（运营） |
| 1_060_006_005 | 申诉状态不允许结论 | 「该申诉已结论或尚未受理」 | 刷新列表（运营，`#38`） |
| 1_060_006_006 | 结论参数非法 | 「请填写结论说明；选择补发时需填写积分数量」 | 补齐参数（运营，`#38`） |

#### 9.3.8 对账（`1_060_007_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_007_000 | 当日对账已执行 | 「今日对账已完成」 | 查看结果 |
| 1_060_007_001 | 渠道拉单失败 | 「渠道数据获取失败」 | 稍后重试（运营） |
| 1_060_007_002 | 差异已处理 | 「该差异已标记处理」 | 刷新列表 |

**`_000` 与 `_001` 本期没有调用方，是预留码**：AC-I2 只要求「每日自动执行一次」，没有手工触发对账的需求，因此 9.1.2 里没有「立即对账」接口。这两个码留给将来加手工触发时用，**现在不实现、不测试**。与 `_002`（#30 返回）不同，后者有真实调用方。若到 S8 落地时仍无手工触发需求，删掉这两行比留着更干净——留着会让人以为有个没找到的接口。

#### 9.3.9 风控（`1_060_008_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_008_000 | 因拒付被限制新增购买 | 「你的账户暂不可发起新的购买，已有权益不受影响」 | **主**：联系客服解除；**次**：查看已有权益（BILL-028） |
| 1_060_008_001 | 处置记录不存在 | 「该处置记录不存在」 | 刷新列表（运营） |
| 1_060_008_002 | 处置已解除或已到期 | 「该处置已失效」 | 刷新列表（运营） |
| 1_060_008_003 | 解除理由缺失 | 「请填写解除理由」 | 填写理由（运营） |
| 1_060_008_004 | 风控配置非法（阈值为负等） | 运营侧：「配置值必须为 0 或正整数」 | 修改配置（运营） |

**`_004` 由配置保存链路返回，不由 `trade` 接口返回**：阈值落在 `infra_config`（8.5），运营在「参数配置」页保存时由 `BillingConfigCache` 的校验拦下并抛出此码。它出现在本表里，是因为前端要能显示一句人话；它的调用方是 `infra` 的配置更新，不是 9.1.2 的任何一个接口。

#### 9.3.9a 通知（`1_060_009_xxx`）

| 码 | 含义 | 前端展示文案 | 用户可执行动作 |
|---|---|---|---|
| 1_060_009_000 | 通知不存在或不属于当前会员 | 「通知不存在或已删除」 | 刷新列表 |

**`1_060_008_000` 的文案必须说清「已有权益不受影响」**。这是 BILL-028 的核心：被限制的是「新增购买」，不是「已购权益」。文案里不写这一句，会员会以为套餐被停，直接转申诉或拒付——把风控问题变成客服问题。

#### 9.3.10 错误码的客户端处理约定

| 场景 | 约定 |
|---|---|
| `1_060_004_001` | 由 `billing/quota-shortfall.ts` 统一接管（全局面板挂在 `App.vue`），渲染服务端给的差额句 + 两个出口，不在页面内各自处理（AC-B6） |
| `1_060_004_000` / `_002` / `_003` | 目前只有 `_000` 有专门引导（导出升级引导，`archive/export-upgrade-guide.ts`）；`_002` / `_003` 按下方「其余 `1_060_*`」显示 `msg`。**原先这里写「四个码都由 `useBillingGate()` 接管」是错的**——该 hook 从未存在（见 6.3.3） |
| `1_060_008_000` | 下单页顶部常驻提示条（不是 toast），并在「购买」按钮上禁用；不弹模态——模态会让用户以为是偶发错误 |
| 其余 `1_060_*` | 统一 toast + 展示 `msg`；不弹模态 |
| 渠道错误 | 适配层映射为我方码，**不把渠道错误码透给前端**（AC-K18） |
| 未知码 | 展示「操作失败，请稍后重试」并上报 |

### 9.4 Webhook 与实时通道

#### 9.4.1 处理顺序（顺序不可调换）

```text
1. 读取原始 body（不先反序列化，签名基于原文）
2. verifySignature(rawBody, headers)  → 失败：401，不落任何数据
3. 解析事件，取 event_id / event_type
4. INSERT trade_channel_event ON CONFLICT DO NOTHING
   → 受影响 0 行：重复事件，直接 200
   → 受影响 1 行：继续
5. 回查渠道当前状态（不按事件内容推断）
6. 按回查结果分发：订单确认 / 订阅状态变更 / 退款 / 拒付
7. UPDATE trade_channel_event SET status=PROCESSED, processed_at=now()
8. 200 + {"message":"success"}
```

**第 6 步失败时**：`status=FAILED`，返回 500（非成功），渠道会重试。**不返回 200 假装成功**（AC-K7 末条）。

**为什么第 5 步必须回查**：事件可能乱序（AC-K7 明确「不按通知到达顺序推断订阅状态」）。例：`subscription.updated(active)` 与 `subscription.updated(past_due)` 同时到达，按到达顺序处理会得出错误状态。

#### 9.4.2 应答格式

| 情形 | HTTP | Body |
|---|---|---|
| 处理成功 | 200 | `{"message":"success"}` |
| 重复事件 | 200 | `{"message":"success"}` |
| 验签失败 | 401 | `{"message":"invalid signature"}` |
| 处理失败（可重试） | 500 | `{"message":"retry"}` |
| 事件类型未知 | 200 | `{"message":"success"}`（记录日志，不重试） |

**为什么未知类型返回 200**：返回 500 会让渠道无限重试一个我方永远处理不了的事件。记日志 + 200 是「明确表示不处理」，比「假装失败」更准确。

#### 9.4.3 实时通道选择

| 场景 | 通道 | 理由 |
|---|---|---|
| 支付结果页等待确认 | **轮询** `GET /order/{no}`，间隔 1s → 2s → 3s，最多 60s | 结果通常 3~10 秒内到达，轮询实现简单、无连接管理成本；SSE 需要额外维护长连接与重连 |
| 权益到账后刷新余额 | 轮询命中 `PAID` 后主动 `GET /balance` | 一次性动作，不需要推送 |
| 站内通知未读数 | **进入页面时拉取**，不做实时推送 | AC-I1 只要求「未读数量在门户顶部可见」，不要求实时 |

**为什么不用 WebSocket**：现有 `/push` 只推给在线后台用户（3.3 已核实），会员端没有 WS 通道。为了一条低频通知建一套会员 WS 通道，成本与收益不成比例。

### 9.5 四种页面状态与前端交互约定

#### 9.5.1 四态

| 状态 | 触发 | 表现 |
|---|---|---|
| **loading** | 首次加载 | 骨架屏，不显示空白；按钮禁用 |
| **empty** | 请求成功但无数据 | 说明性空态 + 主行动按钮（如「查看套餐」），不留白 |
| **error** | 请求失败 | 错误文案（来自 9.3 的码表）+ 重试按钮；不显示技术错误 |
| **partial-failure** | 聚合接口部分失败 | 成功部分照常展示，失败部分显示局部重试，**不整页报错** |

**partial-failure 的典型场景**：`GET /overview` 内部要查订阅、余额、通知三块。若通知服务超时，订阅与余额仍应展示——AC-G1 的「一屏可见」不能因为通知挂了就整页空。

#### 9.5.2 分页

| 接口 | 默认页大小 | 上限 | 游标 |
|---|---|---|---|
| `/order/page` | 10 | 50 | `pageNo`（offset） |
| `/point/record/page` | 20 | 100 | `pageNo` |
| `/notice/page` | 20 | 100 | `pageNo` |

**为什么用 offset 不用游标**：数据量与翻页深度都不大（个人订单最多数百条），游标分页的实现与测试成本高于收益。

#### 9.5.3 乐观更新

| 操作 | 是否乐观 | 理由 |
|---|---|---|
| 自动续费开关 | **是** | 用户预期即时；失败时回滚并 toast（AC-G3「立即生效」） |
| 标记通知已读 | **是** | 纯本地语义，失败重试无副作用 |
| 取消订单 | 否 | 涉及金额与状态机，必须等确认 |
| 升级 / 降级 | 否 | 涉及渠道调用，必须等结果 |

#### 9.5.4 去重

| 场景 | 手段 |
|---|---|
| 重复点击「购买」 | 按钮 loading + 幂等键（`idempotencyKey` 在点击时生成一次，重试复用） |
| 支付结果页重复轮询 | 单例 timer，命中 `PAID` / `CLOSED` / 超时即停 |
| 通知重复渲染 | 按 `noticeId` 去重（后端已有 `dedupe_key` 唯一索引） |

#### 9.5.5 登录续跑的载荷扩展（BILL-013 / BILL-014）

现有 `PendingAuthAction`（3.5 已核实）只有 `path` / `module` / `insightDepth` / `createdAt`。AC-E8 要求「盘面与输入不丢」，这些不在 URL 里，必须扩展：

```typescript
export interface PendingAuthAction {
  readonly path: string
  readonly module: string
  readonly insightDepth?: InsightDepth
  readonly createdAt: number
  /** AC-E8：登录前的盘面快照与表单输入，登录重载后按它复原 */
  readonly pendingChart?: {
    readonly chartJson: string      // 盘面（与 insight_session 同格式）
    readonly formFields: Record<string, string>
    readonly action: 'insight' | 'archive' | 'export' | 'purchase'
  }
}
```

```typescript
interface StoredIntent {
  module: string
  profile: InsightDepth
  createdAt: number
  /** AC-E7：支付途中记下会话与草稿，回跳后复原 */
  purchaseReturn?: {
    sessionId: string
    draft: string
    chartJson: string
  }
}
```

**容量约束**：`sessionStorage` 通常有 5MB 上限，盘面 JSON 约几十 KB，安全。但仍要加长度检查：超过 256KB 时只存 `sessionId`（会话已在后端暂存，可由 ID 取回），不存全量盘面。

**生命周期**：`pendingChart` 在登录成功并复原后立即清除；`purchaseReturn` 在回到原会话后立即清除。两者都有 10 分钟过期（与现有 `MAX_AGE_MS` 一致）。

## 10. 关键流程

七个流程。每个都画到「浏览器/客户端 + 接入层 + 服务 + 存储」四层，并以「这一步失败会怎样」收尾。

### 10.1 浏览套餐页并切换币种

```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器
    participant GW as 网关
    participant T as trade-server
    participant DB as PostgreSQL

    U->>GW: GET /app-api/trade/plan/list
    GW->>GW: 解析租户 + 会员（可匿名）
    GW->>T: 转发
    T->>DB: SELECT trade_sku WHERE status=1
    T->>DB: SELECT trade_price WHERE enabled=1
    T->>DB: SELECT trade_entitlement_template
    T->>T: 按币种分组，计算 availableCurrencies
    T->>T: 读会员当前订阅（有则标 currentSkuCode）
    T-->>U: plans + availableCurrencies + displayCurrency
    Note over U: availableCurrencies.length > 1 时渲染切换器
    U->>GW: GET /plan/list?currency=JPY
    GW->>T: 转发
    T-->>U: 同一份 plans，displayCurrency=JPY
```

**这一步失败会怎样**：

- 读配置超时 → 返回 `1_060_000_000`，页面显示「套餐暂不可用」+ 重试按钮，**不显示空白套餐页**（AC-A1 禁止占位）。
- 会员订阅查询失败 → 降级为 `currentSkuCode=null`，页面不标「当前套餐」，其余照常展示。**不因一次附带查询失败就整页报错**（9.5.1 partial-failure）。

### 10.2 额度扣减（预扣 → 确认 / 释放）

```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器
    participant GW as 网关
    participant T as trade-server
    participant M as member-server
    participant DB as PostgreSQL

    U->>GW: POST /app-api/miniapp/insight/chat
    GW->>T: BillingGateService.check(INSIGHT)
    T->>DB: 读 member_quota_daily + member_point_grant
    alt 余额充足
        T->>DB: INSERT member_point_record(PENDING, -N)
        T->>DB: UPDATE grant SET remaining=remaining-N
        T-->>GW: OK + reserveId
        GW->>M: 转发到 agent-platform（SSE）
        M-->>U: 流式输出
        alt 产出成功
            U->>GW: 流结束
            GW->>T: commit(reserveId)
            T->>DB: UPDATE record SET status=CONFIRMED
            T->>DB: UPSERT member_quota_daily SET used = used + 1（仅当日额度桶，8.1.15(1)）
            T->>M: 同步 member_user.point
        else 产出失败 / 中断
            GW->>T: release(reserveId)
            T->>DB: UPDATE record SET status=RELEASED
            T->>DB: UPDATE grant SET remaining=remaining+N
            T->>M: 回滚 member_user.point
        end
    else 余额不足
        T->>DB: INSERT trade_gate_trace(reason)
        T-->>U: 403 + 差额 + 两个出口
    end
```

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| `check` 服务不可用 | 无法判断 | **拒绝**（fail-closed，6.4 已说明） |
| `reserve` 后 SSE 连接断开 | 有预扣、无产出 | 连接断开视为 `release`；另有一条 `@Scheduled` 扫超过 10 分钟仍 `PENDING` 的记录自动释放 |
| `commit` 失败（DB 异常） | 有产出、未确认 | 记录保持 `PENDING`，由同一条扫描任务重试 commit；因为产出已发生，**重试方向是 commit 不是 release** |
| 会员主动中断生成 | 部分产出 | **默认 `release()` 全额退回**（BILL-026）。`commit` 分支保留，由 `billing.interrupt.charge.enabled` 与 `billing.interrupt.charge.ratio` 控制；开启后按比例扣（`100` = 全额） |

**为什么 commit / release 都要幂等**：网络重试可能导致同一 `reserveId` 被处理两次。两个操作都按 `WHERE status='PENDING'` 条件更新，受影响 0 行即视为已完成。

**中断为什么默认不扣（BILL-026 的产品口径）**：中断是用户主动行为，但「用户为什么中断」不可知——可能是看到答案已够用，也可能是网络卡住了 10 秒以为死机。前者扣是合理的，后者扣就是惩罚用户。在无法区分的情况下，**默认站在用户一边**（不扣）。

**「保留扣减能力」的具体形态**：

| 配置 | 行为 |
|---|---|
| `billing.interrupt.charge.enabled=false`（默认） | 中断 → `release()` 全额退回，流水写 `RESERVE_RELEASE` |
| `=true` 且 `ratio=100` | 中断 → `commit()` 全额扣，流水写 `CONFIRMED`（`biz_type=INTERRUPT_CHARGE`） |
| `=true` 且 `ratio` 在 1..99 | 中断 → 按 `floor(原价 × ratio / 100)` 扣，差额退回；两条流水（`CONFIRMED` + `RESERVE_RELEASE`） |

**这个开关不要求重启**：走 8.5 的 `BillingConfigCache`，改完 60 秒内生效。**也不要求改代码**——三种行为在同一个 `commitInterrupted(reserveId, producedLength)` 方法里分支，`producedLength` 是已产出的 token 数（用于将来做「按产出比例」的精确策略，当前不用）。

**为什么用「按百分比」而不是「按产出 token 比例」**：token 数与「用户感知的价值」不成正比（一段 200 字的结论可能比 2000 字的排盘细节更有用）。百分比简单、可解释、可预测。真正需要精细计价时再改，那时 `producedLength` 已经在库里。

**权益说明里怎么写**：`GET /app-api/trade/entitlement/spec` 返回的 `interruptPolicy` 字段由服务端按当前配置生成，前端直接渲染，不写死文案。这样配置一改，页面文案跟着变，不会出现「页面写不扣、实际在扣」。

**落点（2026-11-26 已实现）**：`BillingLedgerService.commitInterrupted(reserveId)` 就是上表的三个分支；`ratio <= 0` 按关闭处理（写成 0 不该变成「扣满」）。入口链 `TradeEntitlementApi.commitInterrupted` → `TradeEntitlementApiImpl` → 账本；miniapp 侧由 `AppInsightController.settle()` 在「出过字但没跑完」时调用，判据是 `InsightPlatformClient.copy` 返回的 `CopyOutcome(completed, produced)`：完整产出走 `commit`、出过字未完成走 `commitInterrupted`、一个字节都没出走 `release`。**签名与本节写的 `commitInterrupted(reserveId, producedLength)` 差一个参数**：本期按百分比计价，`producedLength` 没有消费方，等做「按产出比例」时再加。三种分支的流水仍按本节：全额退 → 一条 `POINT_RELEASE`；全额扣 → 不写新流水（预扣时已落负数行）；部分扣 → 一条 `POINT_RELEASE` 写差额。

#### 10.2.1 积分与套餐的完整使用路径（一张表说清「怎么用」）

AC-C3 只定了顺序（先周期额度、后购买积分），没有把「一次动作从判定到扣减走完哪几步」串起来。这一节是那条链路的全貌，**实现时按这个顺序写，测试按这个顺序验**。

**一次消耗动作的六个环节**（以「点一次 AI 解读」为例，其余动作同构）：

| # | 环节 | 代码位置 | 读/写 | 关键约束 |
|---|---|---|---|---|
| 1 | 判定 | `BillingGateService.check(action)` | 只读 | 先判**权益**（这个档位能不能做这件事），后判**额度**（余额够不够）；只返回一个原因码（AC-C8）；不产生任何副作用 |
| 2 | 预扣 | `BillingLedgerService.reserve()` | 写 `member_point_record`（`PENDING`，负数）+ `member_point_grant.remaining -= N` | 按桶顺序扣：**日额度桶（免费档）→ 周期额度批次（付费档）→ 购买积分批次**；批次内部按 `effective_time`、`expire_time` 升序（FIFO，8.1.7 的 `idx_point_grant_fifo`）；跳过 `status=2 冻结` 与已过期批次 |
| 3 | 转发 | 网关 → `agent-platform` | — | 预扣成功才转发，失败直接 403 + 差额 + 两个出口 |
| 4 | 产出 | SSE 流式输出 | — | 这一段不碰账 |
| 5 | 确认 | `commit(reserveId)` | `record.status=CONFIRMED`；日额度桶 `used += 1`；`member_user.point` 同步 | 只有**成功产出**才确认（AC-C5） |
| 6 | 或释放 | `release(reserveId)` | `record.status=RELEASED`；`grant.remaining += N` | 失败 / 中断 / 连接断开都走这里，全额退回（BILL-026） |

**「套餐怎么用」不是另一条链路，它就是第 2 步的第一个桶**：付费档的「周期额度」在库里是 `member_point_grant` 中 `source_type=1`（套餐周期）的批次，与 `source_type=2`（购买）的批次**同表、同扣减代码**，区别只在 `expire_time` 是否有值、以及判定时先被扫到。所以「用套餐」= 扣到 `source_type=1` 的批次；这批扣完了才轮到买的积分。**没有两套余额，也没有两次请求**。

**四个动作各自的消耗口径**（AC-C2 要求公开且与实际一致，这里是权威取值）：

| 动作 | 消耗什么 | 判定维度 | 扣哪个桶 |
|---|---|---|---|
| AI 解读（发起新会话） | 1 点 | 日额度（免费档）/ 周期额度（付费档）+ 购买积分兜底 | 按第 2 步顺序 |
| AI 追问（同一会话内） | 1 点 | 追问轮数（权益，按会话）+ 额度 | 同上；轮数超限是**权益**拦截，买积分解不开 |
| 存档 | 按档位，可能为 0 | 档案数量上限（权益，按会员合计）+ 额度 | 同上；删除档案释放占用但不退已扣额度（AC-C9） |
| 导出 | 0（不扣积分） | 仅档位（权益） | 不扣；免费档被权益拦截（AC-C7） |

**为什么导出不扣而存档可能扣**：导出是「同一份内容换个格式带走」，边际成本低，它的价值在于「开不开放」；存档是「长期占用存储与服务」，按量计价合理。这不是随意区分——AC-C7 明确「导出不重复扣积分」，AC-C9 明确「若该档位把存档设为不扣，口径里必须写明」。**两者都在模板表里各占一行（`entitlement_type` 4 / 3），改配置即改行为，不改代码。**

**「用积分」的三个反例，必须能明确拒绝**（这也是 AC-K6 的落地检查项）：

| 想做的事 | 结果 | 依据 |
|---|---|---|
| 用积分买套餐 | **不存在这个入口**——`#6` 的请求体没有 `payWith` / `usePoints`，服务端也不接受客户端传金额 | AC-K6、5.3.2 红线二 |
| 用积分买积分包 | 同上，`#6` 对 `type=4` 的 SKU 只接受渠道支付或钱包余额（`useWallet`） | AC-K6、AC-K15 |
| 把积分提现 / 转让 / 赠与他人 | **没有任何接口与表字段**，不是「没做」而是「结构上没有位置」 | AC-K6 |

**唯一能与「钱」互通的通道是 `pay_wallet`，且它是单向的**（10.5.1）：钱包余额只能来自「升终身时的剩余时长折算」（AC-K15）与退款，只能用于抵扣**同币种套餐订单金额**，不可提现、不可买积分包。**积分与钱包是两套账，两者之间没有兑换率**——一旦有兑换率，积分就成了「储值」，落进 Stripe 的禁止区间（5.3.2）。

### 10.3 下单到支付完成

已在 6.4 完整画出（含每一步的失败行为），此处不重复。补充两点：

**支付方式查询与下单是两次调用**：`GET /pay-method/list` 在进入支付页时调用，`POST /order` 在点击「购买」时调用。合并会让「先看有哪些支付方式」也产生订单，产生大量 `UNPAID` 垃圾单。

**为什么下单与发起支付分两步**：AC-D1 要求「下单生成唯一可查的订单」，AC-E5 要求「支付进行中不可重复发起」。合并成一步时，用户取消支付后就没有订单可查，也无法重试。

#### 10.3.0 `notifyPaid` 按 SKU 类型分派（**先判类型，再发放**）

`notifyPaid` 拿到的只是 `payOrderId`，它必须先从 `trade_order.sku_id` 读出 `trade_sku.type`，再决定发什么。**这一步在 6.4 的图里没有画**（那张图只画了订阅单），漏了它会让积分包订单支付成功后什么都不发。

| `trade_sku.type` | 发放动作 | 读哪张表 | 订单侧回写 |
|---|---|---|---|
| 2 订阅 | 建订阅 + 发本周期额度 | `trade_entitlement_template` 的 1～5 行 | `trade_order.subscription_id` |
| 3 终身 | 建订阅（`period_type=LIFETIME`、`current_period_end=NULL`）+ 发终身额度 | 同上 | 同上 |
| 4 积分包 | 发一次性积分批次（`source_type=2 购买`、`expire_time=NULL`） | `trade_entitlement_template` 的 **`entitlement_type=6`** 行 | 不建订阅、`subscription_id` 留空 |
| 1 免费 | **不可能下单**（免费档无价格，`POST /order` 在 `1_060_000_002` 处拒绝） | — | — |

**`order_kind` 与 `trade_sku.type` 是两个维度，分派只看后者**：`order_kind` 是「这笔订单的业务性质」（新购 / 续费 / 升级 / 补购积分包），`trade_sku.type` 是「买的是什么」。用 `order_kind` 分派会在「升级到终身」上出错——那是 `order_kind=3`、`type=3`，要走订阅分支而不是积分包分支。**`order_kind=4` 只用于列表筛选与对账分类**（8.1.5），它不是分派依据。

**积分包分支的三条约束**：

1. **批次 `effective_time = NULL`**：购买积分立即可用（8.1.7「购买/补发留 `NULL`」）。不能填支付时刻——那会让它与周期批次的去重键语义混在一起。
2. **幂等靠 `uk_point_grant_period(source_type, source_id, effective_time)`**：`source_type=2`、`source_id=order.id`、`effective_time=NULL`。**PostgreSQL 的唯一索引把 `NULL` 视为互不相等**，因此这条索引对积分包**不生效**——所以积分包的幂等必须靠另一条：`notifyPaid` 先按 `trade_order.status=0 → 10` 做条件更新，受影响 0 行即视为已处理，直接返回。这是本分支与订阅分支的幂等机制不同之处，写实现时最容易漏。
3. **发放量与 `trade_price` 无关**：数量只读模板第 6 行，价格只读 `trade_price`。运营改价不影响已发数量，改模板 `value` 不影响已发批次。

**为什么这一节必须单列**：V1 这个漏洞的形态不是「写错了」，而是「看起来都写了」——`type=4`、`order_kind=4`、`source_type=2` 三处都建了位，唯独没有一处回答「谁按这三个值发积分」。`trade_entitlement_template` 缺第 6 行是同一件事的另一面：枚举建了位，但没有对应的取值行。

#### 10.3.1 3D Secure 与渠道中间态（AC-K12）

**两家渠道的状态集不同，但「需要会员做点什么」这件事在两家都存在**——这是本节要抽象掉的部分：

| 渠道 | 中间态叫什么 | 我方怎么读 | 用户看到什么 |
|---|---|---|---|
| Stripe | `PaymentIntent.status = requires_action`（3DS 挑战）；另有 `requires_payment_method`（需要换卡）、`processing`（处理中） | `queryPayment` 映射：`requires_action` → `pay_state=1`；`processing` → `pay_state=2`；`requires_payment_method` → `pay_state=4` 且 `pay_fail_code` 保留原始值 | 「等待认证」（1）/「处理中」（2）/「支付未成功」（4） |
| Waffo | 订单 `PAY_IN_PROGRESS`；订阅 `AUTHORIZATION_REQUIRED`（含义是「用户需要选择支付方式或完成授权」，电子钱包场景） | 同映射：`AUTHORIZATION_REQUIRED` / `PAY_IN_PROGRESS` → `pay_state=1` | 「等待认证」——**与 Stripe 同一句文案**，因为对会员而言都是「去渠道那边完成一步」 |

**三种中间态必须分开，不能合并成一个「失败」**（AC-K12 末条）：

| `pay_state` | `pay_fail_code` 样例 | 文案 | 主出口 | 能否用同一订单重试 |
|---|---|---|---|---|
| 1 待认证 | `authentication_required` | 「等待认证」 | 「继续认证」（重新打开同一个 Checkout 页） | 能 |
| 2 渠道处理中 | — | 「支付正在处理中」 | 无按钮，自动轮询 | 能（但不要点，AC-E5） |
| 4 失败 | `card_declined` / `expired_card` | 「支付未成功」 | 「更换支付方式」 | 能，但引导换方式 |
| 5 已放弃 | `user_abandoned` | 「你取消了支付」 | 「重新支付」 | 能 |

**为什么 1 和 4 必须可区分**：前者重试同一张卡是对的（用户只是没完成验证），后者重试同一张卡是白费（卡被拒）。若合并成「支付失败」，用户会一直点重试，而真正该做的是换卡——这是 AC-K12 末条的字面要求。

**认证完成后的路径**：3DS 完成后渠道推 `payment_intent.succeeded`（或 Waffo 的 `PAY_SUCCESS`），走 9.4.1 的正常链路——**回查 → `pay_state=3` → `status=PAID` → 发权益**。**认证完成不直接发权益**：与 9.4.1 第 5 步同一个理由，事件内容不作为发放依据，只作为「去回查」的触发。这样「重复投递」「乱序到达」两种情况都不会多发（AC-K7）。

**放弃认证时**：渠道推 `payment_intent.payment_failed`（`last_payment_error.code=authentication_failure`）或用户在渠道页直接关闭。两种都落 `pay_state=5`，`status` 保持 0（待支付），**不发放权益**。用户回到我方页面时看到「你取消了支付」+「重新支付」，用同一 `orderNo` 重新 `POST /order/{no}/pay`——渠道会生成新的 PaymentIntent，旧的自动作废。

**为什么不在 `trade_order` 上直接加「等待认证」这个 `status`**：见 8.1.5 表下「`pay_state` 为什么不能塞进 `status`」。一句话：`status` 是用户能理解的业务阶段，`pay_state` 是同一次支付尝试的进展，后者会在前者内部反复变化。

**`pay_state` 与 `status` 的写入口是两个方法，不是一个**：`notifyPaid` 同时写 `pay_state=3` 与 `status=PAID`；`notifyPayProgress` 只写 `pay_state` / `pay_fail_code`，**永不改 `status`**。这个切分是 8.1.5「`pay_state` 不污染 `status`」在接口层的落点——把两个值塞进一个方法，调用方迟早会传一个「成功」进来。**前端不写、不推断**——它只渲染服务端返回的 `payState` 与 `payStateLabel`。

**`pay_state` 的写入时机表**（哪一步写哪个值，按 `pay_state` 而非按事件组织）：

| `pay_state` | 写入时机 | 由谁调 | `pay_fail_code` | `status` 变化 |
|---|---|---|---|---|
| 0 未发起 | 创建 `trade_order` 时的默认值；**重试时也回到 0** | `POST /order`、`POST /order/{no}/pay` 新建支付单时 | 清空 | 无 |
| 1 待认证 | 回查得到 `requires_action` / `AUTHORIZATION_REQUIRED` | `pay` 收到 `payment_intent.requires_action` 等事件后回查 | `authentication_required` | **不变**（仍 0） |
| 2 渠道处理中 | 回查得到 `processing` / `PAY_IN_PROGRESS` | 同上 | 空 | **不变** |
| 3 成功 | 回查得到 `succeeded` / `PAY_SUCCESS` | `notifyPaid`（走 9.4.1 完整链路） | 清空 | 0 → 10 已支付 |
| 4 失败 | 回查得到 `requires_payment_method` / 明确失败 | `notifyPayProgress` | 渠道原始码（`card_declined` 等） | **不变**（仍 0，可重试） |
| 5 已放弃 | 回查得到认证失败或用户关闭渠道页 | `notifyPayProgress` | `user_abandoned` / `authentication_failure` | **不变**（仍 0，可重试） |

**这张表里最容易写错的两格**：`4` 与 `5` 都**不**把 `status` 改成「已取消」——AC-E4 要求「失败或取消后订单保持待支付**或**变为已取消」，本设计选前者，理由是同一 `orderNo` 还能重试（AC-D5 的「已取消」是终态，不可再支付）。真要取消是会员显式点 #10，那是另一条路径。

#### 10.3.2 终态订单收到支付成功（迟到支付）

`notifyPaid` 的前提是「这笔钱到了」，而**钱到的时候订单可能已经不是待支付了**。三种情形都会发生，且都不是异常：

| 订单当前 `status` | 怎么来的 | 处理 |
|---|---|---|
| `0` 待支付 | 正常路径 | 正常发放（10.3.0 分派） |
| `30` 已关闭 | 23h 超时关单（AC-D3），但渠道在窗口边缘完成扣款 | **原路全额退款**，`trade_refund(source=4 自动, 原因=ORDER_CLOSED_AFTER_PAID)`，订单置 `40 已退款`，通知会员「订单已超时关闭，款项已原路退回」 |
| `20` 已取消 | 会员点了 #10，但渠道侧扣款已发起 | **原路全额退款**（AC-D5 明文「若支付已在渠道侧发起，取消后到账的款项自动原路退回」），`trade_refund(source=4)`，订单置 `40 已退款` |

**发放前必须先做状态守卫，不能直接 `UPDATE ... SET status=10`**：终态不可回退是 AC-D2 的第 2 条性质（requirements 2.4.1「已取消 / 已关闭 / 已退款都不能重新变成已支付」）。写成无条件 `UPDATE` 会把一条已关闭的订单改成已支付并发出权益——钱和权益同时给出去，且订单状态与事实相反。

**守卫的写法**：

```sql
-- 发放路径：只有 status=0 才能进
UPDATE trade_order SET status = 10, paid_time = ?, pay_state = 3
 WHERE id = ? AND status = 0 AND deleted = 0;
-- 受影响 0 行 → 不进发放分支，转 10.3.2 的退款分支
```

**退款分支的幂等**：用 `(order_id, source=4)` 查 `trade_refund` 是否已有记录，有则跳过。不能用 `pay_refund_id` 去重——迟到支付是先退款后建单，第一次退款时还没有 `pay_refund_id`。

**为什么要独立一段而不是写进「这一步失败会怎样」表**：那张表描述的是「发放失败」，迟到支付不是失败——**支付成功了，是订单先关了**。两者要走的代码路径不同（一个重试发放、一个必须退款），混在一张表里实现时会被写成同一个分支。

**这个窗口有多大**：23h 关单是惰性 + 每小时兜底，所以最坏情况下订单关闭发生在 `expire_time` 之后 1 小时内；而 Stripe Checkout 的 session 有效期是 24h。**两者的差就是迟到支付的窗口**，最大约 1 小时。这不是理论边界——用户在第 22 小时 59 分打开收银台、第 23 小时 30 分完成支付，就会命中。

**我方订阅哪些渠道事件**（`PayNotifyController` 的 Stripe 分支据此分发；清单之外的事件按 9.4.2「事件类型未知」返回 200）：

| 事件 | 分发目标 | 写入 |
|---|---|---|
| `payment_intent.requires_action` | 回查 → `notifyPayProgress` | `pay_state=1` |
| `payment_intent.processing` | 回查 → `notifyPayProgress` | `pay_state=2` |
| `payment_intent.succeeded` | 回查 → `notifyPaid` | `pay_state=3` + `status=PAID` |
| `payment_intent.payment_failed` | 回查 → `notifyPayProgress` | `pay_state=4` 或 `5`（看 `last_payment_error.code`） |
| `checkout.session.completed` / `.async_payment_failed` | 回查 → 同上（**不按 session 状态直接发放**） | 同对应 `payment_intent.*` |
| `invoice.paid` / `invoice.payment_failed` | `notifyChannelStatus` | 订阅周期推进 / 降级（10.4） |
| `customer.subscription.updated` / `.deleted` | `notifyChannelStatus` | 订阅状态映射（AC-K10） |
| `charge.refunded` | 退款链路（10.6） | `trade_refund` |
| `charge.dispute.created` | `notifyDispute` | 回滚 + 风控计数（10.9） |
| `charge.dispute.closed` | `notifyDisputeClosed` | 解冻或冲正（10.9.1） |

**为什么 `charge.dispute.created` 与 `charge.dispute.closed` 是两个分支**：前者是「钱被扣回去了」，要回滚权益；后者是「争议有结论了」，要按结论决定那批积分回到可用还是转为已冲正。**只订阅 created 会让冻结变成单向门**——AC-B7 的「维持则解冻」永远执行不到。Stripe 的 `dispute.closed` 带 `status=won|lost`，`won` 对应 AC-B7 的「维持」（我方胜诉、款项退回），`lost` 对应「退款」。Waffo 侧无等价事件，走人工兜底（10.9.1 末段）。

**为什么 `checkout.session.*` 与 `payment_intent.*` 都订阅**：Stripe Checkout 模式下两者都会到，且 `session.status` 有 `complete` 但 `payment_status=unpaid` 的组合（异步支付方式）。只订阅其中一组，要么漏掉异步到账，要么把「表单填完」误当「钱到了」。**两组的处理都只做「触发回查」，不直接落状态**——这是 9.4.1 第 5 步在事件层的应用。

### 10.4 订阅周期扣款与失败降级

```mermaid
sequenceDiagram
    autonumber
    participant S as Stripe
    participant GW as 网关
    participant P as pay-server
    participant T as trade-server
    participant M as member-server
    participant DB as PostgreSQL

    Note over S: 周期到达，渠道自动扣款
    S->>GW: POST /admin-api/pay/notify/stripe（invoice.paid）
    GW->>P: 转发
    P->>P: 验签 → trade_channel_event 去重 → 回查订阅
    P->>T: TradeSubscriptionApi.notifyChannelStatus(subId, ACTIVE, period)
    T->>DB: UPDATE trade_subscription SET status=ACTIVE,<br/>current_period_start/end
    T->>DB: INSERT member_point_grant（新周期额度，expire=新周期结束）
    T->>M: 发放积分
    T->>DB: INSERT member_notice（续费成功）+ mail
    T-->>P: OK

    Note over S: 另一周期扣款失败
    S->>GW: POST /admin-api/pay/notify/stripe（invoice.payment_failed）
    GW->>P: 转发
    P->>T: notifyChannelStatus(subId, PAST_DUE)
    T->>DB: UPDATE trade_subscription SET status=PAST_DUE
    T->>T: 立即停权益（5.3.4 首次失败即停）
    T->>DB: INSERT member_notice（续费失败 + 更新支付方式入口）+ mail
    Note over T: 渠道继续重试；每次失败都幂等处理

    Note over S: 重试成功
    S->>GW: POST .../stripe（invoice.paid）
    GW->>P: 转发
    P->>T: notifyChannelStatus(subId, ACTIVE)
    T->>DB: UPDATE status=ACTIVE
    T->>M: 发放新周期额度
    T->>DB: INSERT member_notice（权益恢复）
```

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| Webhook 未到达 | 权益该发未发 | `@Scheduled` 每 5 分钟扫「`current_period_end` 已过但状态仍 `ACTIVE`」的订阅，主动回查渠道 |
| 发放中途失败 | 订阅已 `ACTIVE`、额度未发 | 事件行 `FAILED`，渠道重试；同时补偿任务扫「`ACTIVE` 但本周期无 `entitlement_log`」 |
| 重复投递 | 重复发放 | `trade_channel_event` 唯一索引 + `member_point_grant` 按 `uk_point_grant_period(source_type, source_id, effective_time)` 唯一约束双重防护（`source_id` = 订阅 ID，`effective_time` = 该周期的开始日） |
| 会员同时手动续费与自动扣款 | 两个周期 | 手动续期（AC-F11）在自动续费开启时**不提供入口**，从源头避免 |

**为什么「首次失败即停权益」不是「重试期间继续服务」**：需求 5.3.4 已定口径——命理类目争议率高，宽限期会显著抬高「已服务但被拒付」的敞口。这是需求决策，设计只负责实现。

**手动续费（AC-F11）与自动续费的区别**：自动续费的周期推进是渠道驱动的（`invoice.paid` → `current_period_start/end` 由渠道给的周期覆盖），额度发放不涉及生效时间。手动续费是**我方驱动**的：用户在周期结束前 30 天就付了下一期的钱，`current_period_end` 往后推一个周期，但新周期的额度**不能立即生效**（否则两个周期的额度同时可用，违反 AC-B4）。处理方式是写一行 `member_point_grant`，`effective_time = 原 current_period_end`、`expire_time = 顺延后的 current_period_end`：

```text
原订阅：current_period_end = 2026-12-24，本周期额度 300 点（remaining=187）
手动续费：支付成功 →
  trade_subscription.current_period_end = 2027-01-24
  member_point_grant 新行：total=300, remaining=300,
                          effective_time = 2026-12-24（= 顺延后新周期开始日，也是去重键）,
                          expire_time    = 2027-01-24
  trade_entitlement_log：channel_confirmed_at = 支付确认时刻, granted_at = 支付确认时刻
  member_notice：续费成功（AC-I1）
```

**为什么 `granted_at` 记支付时刻而不是生效时刻**：AC-I7 的到账时延指标问的是「钱到账后多久用户看到权益记录」，不是「额度什么时候能扣」。若记生效时刻，一次提前 30 天的续费会算出 30 天的时延，把指标彻底污染。权益记录在支付当刻就存在、会员中心就能看到（AC-F11「下次到期日立即更新」），这是用户感知的「到账」。

**为什么不用「等周期到了再发额度」**：那就需要一个「扫 `current_period_end` 已到但本周期无 `member_point_grant`」的定时任务，而 5.5 的结论是**能惰性判定就别上调度器**。`effective_time` 让判定发生在每次扣减时，一行 WHERE 解决，且没有「任务漏跑 → 用户该有的额度没到」这类故障模式。这也与 `OrderExpireJob` / `RiskActionExpireJob` 的「读时惰性是第一道、定时任务是第二道」一致。

**`current_period_end` 与 `expire_time` 不是一回事，写错会导致静默的错误行为**：`trade_subscription` 的列叫 `current_period_end`（8.1.6），`trade_order.expire_time` 是订单支付窗口（创建 + 23h），`member_point_grant.expire_time` 是批次失效时刻。三个「到期」含义完全不同，同名不同表。**在 AC-F11 的落点写 `expire_time += 1 周期` 是在改订阅表上一个不存在的列**——不会报错（MyBatis-Plus 的 update 按 DO 字段生成 SQL，DO 里没有这个字段就静默忽略），只会表现为「续费成功但到期日没变」。**这是本期唯一一处「写错列名不报错」的地方**，测试必须断言 `current_period_end` 的具体值，不能只断言接口返回成功。

**自动续费与手动续费写 `effective_time` 的规则必须一致，否则 `uk_point_grant_period` 拦不住重复发放**：两条路径都以「这一周期的开始日」为值——自动续费取 `current_period_start`（= 渠道给的周期起点），手动续费取原 `current_period_end`（= 顺延后新周期的起点）。这样「同一订阅的同一周期」在两个路径下算出的键相同，唯一索引才生效。**若一条填开始日、另一条填结束日，同一个周期会得到两个不同的键**，唯一索引形同虚设——这是比写错列名更隐蔽的一类错误：不报错、不冲突，只是额度发了两遍。

### 10.5 升级（叠加购买）

按 BILL-025，升级不是「按比例补差换档」，而是「再买一个套餐，原周期顺延」。

```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器
    participant GW as 网关
    participant T as trade-server
    participant C as 渠道
    participant DB as PostgreSQL

    U->>GW: POST /subscription/{id}/upgrade {targetSkuCode, idempotencyKey}
    GW->>T: 转发
    T->>DB: 读当前订阅（sku / 到期时间 / 剩余周期）
    T->>DB: 读目标档位价格（currency 取当前订阅的币种）
    alt 目标档位不高于当前档位
        T-->>U: 1_060_003_005（改用续费或降级入口）
    else 目标档位更高
        T->>T: 计算「新购金额」与「顺延后到期时间」
        Note over T: 周期档：newEnd = currentEnd + 目标周期长度<br/>升终身：newEnd = NULL，原剩余时长按天折算为钱包余额
        T-->>U: {amount, currency, newExpireAt, walletCredit, effectiveAt}
        Note over U: 确认页展示「新购金额 + 顺延后到期时间」，<br/>补差恒为 0 时明确写「无需补差」（AC-K13）
        U->>GW: POST /order（正常下单，skuCode=目标档位）
        GW->>T: 创建业务订单（关联 upgradeFromSubscriptionId）
        T-->>U: {orderNo}
        U->>GW: POST /order/{no}/pay（走正常支付）
        GW->>T: 创建支付单
        T->>C: 渠道收银台
        C-->>U: 支付页
        Note over C: 支付成功由 Webhook 确认（9.4.1），不在此图内
    end
```

**支付成功后的权益切换**（由 Webhook 触发，不在上图内）：

```mermaid
sequenceDiagram
    autonumber
    participant C as 渠道
    participant P as pay-server
    participant T as trade-server
    participant DB as PostgreSQL

    C->>P: charge.succeeded（webhook）
    P->>T: notifyPaid(payOrderId)
    T->>DB: 读订单，发现 upgradeFromSubscriptionId 非空
    T->>DB: UPDATE subscription SET sku=target, status=ACTIVE,<br/>current_period_start=now, current_period_end=原到期时间+目标周期
    T->>DB: 若目标为终身：current_period_end=NULL + INSERT pay_wallet 充值流水（原剩余时长折算）
    T->>DB: 原档位本周期的 member_point_grant 置为作废（不结转）
    T->>DB: INSERT member_point_grant（新档位整周期额度，expire=顺延后到期时间）
    T->>DB: INSERT trade_entitlement_log（换档发放）
    T->>DB: INSERT member_notice（档位变更类）
```

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| 用户看到「顺延后到期时间」但支付失败 | 订阅不变 | 订单回 `UNPAID`；订阅完全不动，因为换档只在 `notifyPaid` 里发生 |
| 支付成功但换档事务失败 | 已收款、未换档 | `trade_entitlement_log` 无记录 → 触发 AC-H3 的「已支付未开通」补偿：超 N 分钟自动退款或重试换档（重试优先） |
| 重复支付同一升级订单 | 重复顺延 | 订单幂等 + `upgradeFromSubscriptionId` 唯一约束：同一原订阅的同一目标档位只允许一个「已支付」升级单 |
| 升终身时钱包折算失败 | 已收款、未折余额 | 钱包充值在同一事务内；失败则整个换档回滚，订单停在「已支付未开通」，走补偿 |
| 新档位额度发放失败 | 已换档、无新额度 | 与换档同一事务：任一步失败整笔回滚，订阅保持原档位，订单停「已支付未开通」走补偿。**不允许出现「档位已换但额度未发」的中间态** |
| 原周期剩余额度作废后用户来问 | 额度少了 | 这是 AC-F7 的既定行为（原周期剩余额度不结转），确认页与权益说明必须提前写明；客服话术同批交付 |
| 用户升级后又想降回 | 不即时生效 | 按 AC-F8 走降级：`pending_sku_id`，下周期生效。**已顺延的时长不会缩短**——这是叠加口径的必然结果，确认页必须写明 |

**为什么这个口径比按比例补差简单**：

| 环节 | 按比例补差 | 叠加购买 |
|---|---|---|
| 依赖渠道能力 | Stripe 算 proration、Waffo 要求我方传 `remainingAmount` | **零依赖**，走普通下单 + 普通支付 |
| 尾差处理 | 跨月天数、时区、零小数币种三处都要取整 | 只有「升终身折算」一处 |
| 退款时算「应退多少」 | 剩余价值 = 补差后的余额，难还原 | 剩余价值 = 未使用周期数 × 周期单价，可算 |
| 确认页文案 | 「补差 ¥X」需要解释什么是补差 | 「新购 ¥Y，到期日变为 Z」一句话 |
| 渠道对账 | 补差金额是第三种金额类型，对账要单独分类 | 只有「订单金额」，与普通购买同构 |

**「用户升级当期会多付」这件事要正面处理**：叠加口径下，用户在月中升级，原套餐剩余半个月不折价。这不是设计缺陷，是产品选择（原套餐剩余时长顺延到新档位之后，用户并没有损失时间，只是这段时间在新档位上）。**确认页必须同时展示三行**：新购金额、顺延后的到期日、原到期日。三行并排，用户能自己看出「我多买了一个周期」。只写「新购金额」会让用户以为是在付补差。

**AC-K13 的满足方式**：条文要求「并排展示本次支付金额、原到期时间、顺延后的到期时间，三项齐全才允许提交」，并明确「不得只写『补差 0』而不写支付金额」。本设计的确认页正是这三行，外加第四行 `quotaNote`（额度怎么变）。升终身时再多一行「剩余时长折算为账户余额 ¥X」与该笔余额的去向。**这几行不是装饰**：只写新购金额，用户会以为在付补差；只写到期日，用户算不出多付了多少；不写额度变化，用户会在升级后发现「额度没涨反而少了」——那是 AC-F7「原周期剩余额度作废」的必然结果，事前不说就是客诉。见 9.2.6。

#### 10.5.1 账户余额的消费路径（AC-K15 的出口）

**AC-K15 说折算余额「用于抵扣后续消费」，但此前设计只写了「入账」，没写「怎么花」。** 这是 V2 的修复：钱进了一个没有出口、没有币种、会员也看不见的账户。

**三条必须一起补，缺一条余额就是死的**：

| # | 缺什么 | 补法 |
|---|---|---|
| 1 | 钱包没有币种 | 余额按**币种分账户**：一个会员一个币种一个 `pay_wallet` 行（`pay_wallet` 无 `currency` 列，见下） |
| 2 | 没有扣减接口 | `PayWalletApi` 只有 `addWalletBalance` / `getOrCreateWallet`（实测 `PayWalletApi.java:24-35`），需新建 `reduceWalletBalance` RPC——**内部能力已有**，`PayWalletService.reduceWalletBalance` 与 `freezePrice` / `unfreezePrice` 都在 pay-server 内部（`PayWalletService.java:68/89/97`），只是没暴露成 Feign |
| 3 | 下单不能用余额 | `POST /order` 请求体加 `useWallet: boolean`；响应加 `walletAmount` / `payableAmount` |

**余额能买什么——只有同币种套餐，不能买积分包**：

| 场景 | 允许 | 理由 |
|---|---|---|
| 用余额抵扣同币种套餐订单 | ✅ | AC-K15 的原文就是「抵扣后续消费」；套餐是唯一的「钱」出口 |
| 用余额抵扣不同币种订单 | ❌ | 跨币种要换算率，而本设计明确「价格是运营设定的静态值，不随汇率浮动」（5.1 第 9 条）。折算会引入一个文档里不存在的汇率来源 |
| 用余额买积分包 | ❌ | 钱 → 积分的单向兑换会构成「储值可循环」（5.3.2 红线二）。余额只能「钱 → 权益」，不能「钱 → 储值」 |
| 余额提现 / 转赠 | ❌ | 与 AC-K6 同一条红线，且 Stripe 禁止 |

**`pay_wallet` 没有 `currency` 列，怎么办**：实测 `PayWalletDO` 只有 `userId` / `userType` / `balance` / `freezePrice`（`PayWalletDO.java:30-55`）。两种补法：

| 方案 | 做法 | 代价 |
|---|---|---|
| **A（采用）** | 用 `userType` 区分币种：`userType = 1 + 币种序号`（USD=11 / EUR=12 / JPY=13） | 零改表，但 `userType` 的原语义（会员/管理员）被挪用，`UserTypeEnum` 需要新增值 |
| B | 给 `pay_wallet` 加 `currency` 列 + 改唯一索引 | 改上游表；`getOrCreateWallet(userId, userType)` 的签名要跟着改，影响既有充值链路 |

**选 A 的理由**：`pay_wallet` 的既有充值链路（`PayWalletRechargeServiceImpl`）依赖 `(userId, userType)` 唯一，加 `currency` 列要同时改索引与所有调用点，而本期余额只有一个来源（升终身折算），充值链路根本没启用。**A 的代价是 `UserTypeEnum` 加 3 个值，B 的代价是改上游唯一索引**——前者是新增枚举（14.3 第 3 项允许），后者是改既有结构。

**但 A 有一个必须写明的约束**：`userType` 的币种映射要有一张**唯一对照表**（`BillingCurrencyWalletType`），不能散在各处 `if` 里。且**免费档 / 未持有余额的会员不建钱包行**——钱包是惰性创建的（`getOrCreateWallet`），只在升终身折算时建。

**下单时的抵扣流程**：

```text
POST /order { skuCode, currency, useWallet: true }
  → 读该会员该币种的钱包余额 B
  → payable = max(0, amount - B)
  → walletAmount = min(B, amount)
  → trade_order.wallet_amount = walletAmount, wallet_currency = currency
  → 若 payable == 0：订单直接置 PAID（纯余额支付），走 notifyPaid 的发放分派（10.3.0）
  → 若 payable > 0：正常走渠道支付，payable 是渠道金额
```

**纯余额支付（`payable == 0`）是本期唯一「不经渠道」的支付路径**，它需要三个额外约束：

1. **扣余额与置 PAID 必须同事务**，否则会出现「余额扣了但订单没付」或反之；
2. **不进 `pay_order`**——没有渠道单号。`trade_order.pay_order_id` 留空，`pay_state` 直接置 3；
3. **不触发渠道事件**，但**要走同一套发放分派与幂等守卫**（10.3.0 / 10.3.2 的 `status=0` 条件更新）。

**退款时余额抵扣部分怎么退**：AC-H4 说「未消费部分退回」，退到哪？**退回到钱包，不退到渠道**——因为那部分钱本来就没走渠道。

```text
退款金额 R = 按 10.6.1 算出的应退
若 wallet_amount > 0：
  walletRefund = min(R, wallet_amount)
  渠道退款 = R - walletRefund
  → PayWalletApi.addWalletBalance(walletRefund, bizType=PAYMENT_REFUND)
```

**为什么不能只退渠道**：`pay_refund` 的金额不能超过 `pay_order` 的金额，而 `pay_order` 只收了 `payable`。让渠道退 `R`（含钱包部分）会直接失败。

**会员中心必须展示余额**：`#17 /overview` 的 `balance` 块加两个字段（见 9.2.4），`#4 /balance` 同样。**AC-K15 要求「会员可在会员中心看到该笔余额及其来源订单」**，来源订单靠 `pay_wallet_transaction.biz_id` 存 `trade_order.id` 实现。

**「及其来源订单」是一条独立要求，不能靠 `wallets` 满足**（2026-11-26 补）：`wallets` 只给「USD 还有 4.95」，答不出「这 4.95 是哪一单折算的」。而 AC-K15 的第二句写得更死——**「余额明细中每一笔都能追溯到产生它的订单」**，这是对**流水行**的要求，不是对余额数字的要求。落点是 `#39 /wallet/record/page`（9.2.7），每行带 `orderNo`；PC 页面 `/membership/wallet` 渲染它，会员中心与积分页的钱包行各有一个入口链过去。

**为什么 `biz_id` 的三种含义必须逐一对上**：同一列在不同 `biz_type` 下指向不同的表，漏认一种就有一类流水永远追溯不到。

| `biz_type` | `biz_id` 存的是 | 怎么解成订单号 |
|---|---|---|
| 3 `PAYMENT`（余额抵扣） | `trade_order.id` | 直接查单 |
| 4 `PAYMENT_REFUND`（退款回补） | `trade_refund.id` | 先查退款行拿 `order_id`，再查单 |
| 5 `UPDATE_BALANCE`（升终身折算） | `trade_order.id`（升级单） | 直接查单 |

**为什么这条链路跨了三个服务而不是加在 pay 上**：`biz_id` 是 trade 的主键，pay 拿到它答不出任何东西；而 trade 的 DAL 不碰 pay 的表，只能走 RPC。所以 pay 侧新增一条**只读** RPC `PayWalletApi.getWalletTransactionPage`（按 `(userId, userType)` 取，不建行），trade 侧 `WalletRecordQueryService` 把 `biz_id` 批量解成订单号。**不能复用 pay 会员端既有的 `/app-api/pay/wallet-transaction/page`**：它写死 `userType=1`（主钱包，而币种余额在 11/12/13）且响应里没有 `bizId`——改它要动一条不属于本项目的链路，还会让它在读余额时建行。

**落点（2026-11-26 已实现，任务行 T68b / T75b / T68c / T75c）**：本节四条逐条对上（第 4 条是 AC-K15 后半句的余额明细），另附四处实现口径与两处上游 pay 修复。

| # | 本节要求 | 实现落点 |
|---|---|---|
| 1 | 余额按币种分账户 | `trade/service/wallet/BillingCurrencyWalletType`：`USD=11` / `EUR=12` / `JPY=13`（`BASE=10`），是「币种 → `pay_wallet.user_type`」的**唯一**对照表，入账 / 扣减 / 读取三处都只从它取 |
| 2 | `reduceWalletBalance` RPC | `PayWalletApi.reduceWalletBalance(PayWalletReduceBalanceReqDTO)` + 同批的 `PayWalletApi.listWallets(userId, userTypes)`（**只读、不建行**） |
| 3 | `POST /order` 加 `useWallet` | `AppOrderCreateReqVO.useWallet` → `OrderServiceImpl.resolveWalletAmount`，响应 `walletAmount` / `payableAmount` 见 9.2.x |
| 4 | 余额明细可追溯来源订单（AC-K15 后半句，**2026-11-26 补，任务行 T68c / T75c**） | pay：`PayWalletApi.getWalletTransactionPage`（只读、不建行）→ trade：`WalletRecordQueryService` 解 `biz_id` → `#39 GET /trade/wallet/record/page` → PC：`/membership/wallet`。契约见 9.2.7 |

**四处实现口径**（本节写的是结论，这里是「代码为什么这么写」）：

1. **`listWallets` 与 `getOrCreateWallet` 分开**：`#4` / `#17` 每次都要按币种列余额，复用 `getOrCreateWallet` 会让一个从没升过终身的会员点一下余额页就多出三个 0 元钱包行，与本节「未持有余额的会员不建钱包行」直接冲突。批量而不是逐个：会员中心一屏要显示全部币种，逐个是 3 次 RPC 往返。
2. **扣减幂等按 `(bizId, PAYMENT)` 在 pay 侧判重**：`trade` 的「扣余额 + 置已支付」跨两个服务，`notifyPaid` 重试会再调一次。判重放 pay 侧而不是给 `pay_wallet_transaction` 加唯一索引——与本节选方案 A 而不用 B 是同一条理由：不动上游表结构。
3. **钱包行不存在抛 `WALLET_NOT_FOUND`（`1_007_007_000`）业务码**，不用 `Assert.notNull`。走扣减说明调用方认为有余额可扣，惰性建一个 0 元钱包再报「余额不足」会把「账户类型映射错了」掩盖成一个金额问题；而断言异常到 Feign 那头只剩一个 500，调用方没法按码给文案。
4. **扣减时机在 `notifyPaid`，不在下单**：本节只写了「扣余额与置 PAID 必须同事务」，没写扣在哪一步。放下单时扣，用户放弃支付就是「钱扣了、订单没付」；放 `notifyPaid` 时，渠道付了多少与余额扣了多少是同一笔业务的两半。纯余额单（`payable == 0`）在下单当刻调 `notifyPaid(orderNo, null, paidTime)` 结算，且必须经 `ObjectProvider<OrderService>` 取**事务代理**调用——类内 `this.notifyPaid` 绕过代理，事务与「`status=0` 条件更新」那道唯一幂等闸门会一起失效。

**两处上游 `pay` 缺陷（只有真机跑得出来，单测发现不了）**：

1. `RedisKeyConstants.PAY_WALLET_LOCK` 原为 `pay_wallet:lock:%d`，而 `PayWalletLockRedisDAO.formatKey` 传的是 `String` 主键（`pay_wallet.id` 是 `varchar(64)`），**每一次余额变更**都抛 `IllegalFormatConversionException: d != java.lang.String`。此前从未暴露，是因为钱包链路（充值 / 钱包支付）在本项目里从未被真正调用过、`pay_wallet` 一直是 0 行。已改为 `%s`。
2. 扣减要能区分「没有账户」与「余额不足」，而 `PayWalletApi` 原来只有 `getOrCreateWallet`（会建行）。新增的读方法走 `selectByUserIdAndType`，扣减入口先读后判，不建行。

**真机验证（2026-11-26，gateway + pay + trade 重启后）**：`GET /balance` 返回 USD 钱包与服务端算的 `balanceLabel`；部分抵扣单 `walletAmount=500` / `payableAmount=490` 且当刻未扣；纯余额单当刻 `status=PAID`、`pay_order_id` 为空、订阅行已建、`pay_wallet.balance` 2000→1010、`pay_wallet_transaction` 恰好一行（`biz_id = trade_order.id`、`price=-990`）；同幂等键重放不重复建单也不重复扣；积分包 → `1_060_001_005`；只有 USD 账户时下 EUR 单 `walletAmount=0`；CNY → 既有 `1_060_000_002`；不传 `useWallet` → `walletAmount=0` / `payableAmount=990`；纯余额单退款后钱包 1010→2000、`biz_type=4` 行以 `refundId` 为键、订单 `status=40`、`trade_refund.status=2`、`channelRefundId: null`；JPY 账户 `balanceLabel="1500"`、`wallets` 顺序 USD→JPY。**未验证**：真实 Stripe 渠道退款与钱包拆分同时发生（本机无 `STRIPE_SECRET_KEY`，`RefundServiceTest` 用 `@MockitoBean` 给渠道）；同一账户的并发余额竞争（单实例，靠 pay 侧 Redisson 锁，未压测）；小程序端没有确认页，本期 AC-K15 的用户入口只在 PC。

**余额明细的真机验证（2026-11-26，同一次重启后）**：种一张 `status=40` 的订单、一条退款、一个 USD 钱包与三条流水（`biz_type` 5 / 3 / 4），`GET /app-api/trade/wallet/record/page?currency=USD` 返回 3 行且三种 `biz_id` 全部解对——退款那一行以 `trade_refund.id` 为键也解出同一个订单号。边界：无钱包行的币种返回空页且**不建行**、CNY 报 `1_060_001_004`、无 token 报 401、`pageSize` 超 200 被参数校验挡下。**这一轮抓到本节一处写错的口径**：原先写「`deleted=1` 仍可解，只有物理删除解不出」——实测不对，`TradeOrderDO` / `TradeRefundDO` 走 `@TableLogic`，`selectByIds` 本来就过滤逻辑删除的行。9.2.7 的 `orderNo` 一行已按实测改正。

### 10.6 退款与拒付回滚

```mermaid
sequenceDiagram
    autonumber
    participant U as 会员/运营
    participant GW as 网关
    participant T as trade-server
    participant P as pay-server
    participant C as 渠道
    participant DB as PostgreSQL

    alt 主动退款（会员申诉 / 运营发起）
        U->>GW: POST /admin-api/trade/refund {orderId, amount, reason}
        GW->>T: 转发
        T->>DB: 校验订单状态 + 金额上限
        T->>DB: INSERT trade_refund(source=APPLY|OPS, status=处理中)
        T->>P: PayRefundApi.createRefund
        P->>C: 发起退款
        C-->>P: 受理
        C->>GW: POST /pay/notify/stripe（charge.refunded）
        GW->>P: 转发
        P->>T: notifyRefundResult
    else 拒付（渠道主动）
        C->>GW: POST /pay/notify/stripe（charge.dispute.created）
        GW->>P: 转发
        P->>T: notifyDispute
        T->>DB: INSERT trade_refund(source=DISPUTE)
    end

    T->>DB: UPDATE trade_order SET status=REFUNDED 或 refund_amount+=X
    T->>DB: 按 member_point_grant.remaining 计算已消费部分
    T->>DB: INSERT member_point_grant（负数，source_type=冲正）或 UPDATE 批次 status=已冲正
    T->>DB: INSERT member_notice（权益减少类，独立模板）
    Note over T: 档案 / 解读 / 分享链接一律不动
```

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| 渠道退款受理但回调未到 | 本地状态未变 | 补偿任务扫「`trade_refund` 处理中超过 1 小时」的记录，主动回查 |
| 回滚时积分已被消费 | 余额不足 | 按 10.6.1 的公式结算（只退未消费部分）；拒付场景不追偿、记损失（10.6.2） |
| 拒付与退款同时发生 | 双重回滚 | 按 `order_id + amount` 去重，`trade_refund` 加唯一索引 `(order_id, pay_refund_id)` |
| 争议期间用户继续消费 | **允许**（10.9.1 已澄清） | 争议开始时把**该订单关联的**批次置 `FROZEN`，`consume()` 跳过冻结批次；其他批次照常可用。**申诉不冻结**（C2） |

**为什么退款与拒付共用一张表**：两者对权益的影响完全相同（AC-K8「回滚可由事件单独触发」），只在「谁发起」与「是否要应诉」上不同。分两张表会让回滚逻辑写两遍。`source` 字段满足 AC-K8「记录上可区分」。

#### 10.6.1 「已消费部分」的定义（AC-H4 的公式）

AC-H4 要求「按已消费部分结算」，但**条文没给公式**。此前设计写的是「按 `trade_entitlement_log` 计算」，而那张表只有 `amount`（发放量）与两个时间戳（8.1.9）——**它记的是「发了多少」，不是「用了多少」**，拿它算已消费部分是错的。真正记录消耗的是批次表。

**公式（按批次逐个算，再求和）**：

```text
某批次已消费 = total - remaining                    // remaining 是批次当前剩余
某批次未消费 = remaining
订单应回滚量 = Σ(该订单发放的所有批次的 remaining)   // 不含已过期、已冲正的批次
订单已消费量 = Σ(该订单发放的所有批次的 total - remaining)
```

**为什么按批次而不是按订单总量**：一个订单可能发多个批次（如升级单同时发新档位周期额度），且各批次 `expire_time` 不同。按订单总量算会把「已过期失效」的部分误算成「已消费」——那部分既没用掉，也不该退款，它是 AC-B4 的既定失效。

**已过期批次不计入回滚**：`expire_time < now()` 的批次 `remaining` 虽然还在，但会员已经用不到了。回滚它等于「退了一笔本来就不存在的东西」，账上会凭空少一块。**已过期部分单列，既不回滚也不计欠款**。

**金额与点数的关系**：AC-H4 说的是「按已消费部分结算」，但**没有定义「一点积分折多少钱」**——因为积分与钱不是同一种计量（AC-K6：积分不能兑换现金）。因此本设计的做法是：

| 退款类型 | 结算口径 |
|---|---|
| **全额退款**（AC-H3 未开通 / 迟到支付 / 运营全额） | 不看积分，直接退全额。这些场景的权益根本没发放或已全部作废 |
| **部分退款**（运营按比例退） | 退 `订单金额 × 未消费批次量 / 订单总发放量`，向下取整到最小货币单位 |
| **拒付** | 渠道已扣全额，我方只能回滚权益；金额不由我方决定 |

**部分退款的取整方向归我方**（向下取整），与 AC-K15 升终身折算同一口径（5.7「尾差归我方」）。

**这条公式解决的是什么**：AC-H4 的「未消费部分退回」在实现上必须能算出「未消费是多少」。此前的设计指向一张算不出来的表，实现时只有两个结果——要么实现者自己发明一个算法（各人不同），要么跳过回滚（钱退了权益不退）。**这是 S6 开工前必须定的口径**，不是实现细节。

#### 10.6.2 「欠款」这个概念为什么不存在（原表述已废止）

10.6 原先写「已消费的记为欠款从下次发放抵扣」，但**全文只有这一句**——没有表、没有列、没有流程。这一节说明为什么它不能成立，以及替代口径。

**「欠款」原本要解决的问题**：部分退款时，该订单发放的积分已被用掉一部分，而退款金额里若包含这部分对应的价值，就等于会员既用了服务又拿回了钱。

```text
场景：月付 990，发 300 点；会员用了 200 点，剩 100 点
运营决定按「未消费部分」退：990 × 100/300 = 330
此时我方退了 330，但会员已经享用了 200 点的服务 —— 这 200 点没有对应的钱被扣回
```

**这不是「欠钱」**，因为积分不能兑换现金（AC-K6）。它是**「超发」**：会员手里已经用掉了本该被退款覆盖的那部分权益。文档此前用「欠款」这个词，容易让人以为要建一张应收表、要从余额里扣负数——**那会直接违反 AC-B4「购买积分长期有效、不设失效时间」与 AC-B5「余额只由业务事件触发」**。

**本设计的处理：不建欠款表，改为「按已消费比例退款」**：

| 场景 | 退多少 | 需要「追回」吗 |
|---|---|---|
| 未消费（`remaining == total`） | 全额 | 否 |
| 部分消费 | `订单金额 × remaining / total` | 否——已消费部分的钱**不退**，这就是「按已消费部分结算」 |
| 全部消费（`remaining == 0`） | 0 | 否——按 5.1 第 11 条「权益开通后不支持无理由退款」 |

**为什么这样就不需要「欠款」**：退款金额与已消费量同比例，会员不会「既用了服务又拿回全款」。此前那句「已消费的记为欠款」隐含的是「先退全款、再把用掉的追回来」，那条路在本项目走不通——积分不可提现、不可为负、购买积分永不过期，没有任何机制能把负数追回。

**拒付是唯一无法按比例处理的场景**：渠道强制扣回全额，我方无法决定退多少（钱已经被划走）。此时：

- 已消费的部分**收不回来**，这是拒付的真实损失，记在 `trade_refund` 的 `amount` 里，由对账与财务承担；
- **不向会员追偿**。拒付可能是盗刷（BILL-028 已定「拒付时会员可能是受害者」），向受害者追钱既不成立也不合规；
- 该会员的**新增购买**按 AC-K8 的风控处置限制（10.9），这是唯一的后续动作。

**因此 10.6 表格里那一行应读作**：「回滚时积分已被消费 → 按 10.6.1 公式只退未消费部分；**拒付场景不追偿，记损失**」。全文不再使用「欠款」一词作为数据模型——它没有对应的表、列或流程，留着会让实现者去找一张不存在的表。

#### 10.6.3 升级单的退款回滚（还原档位与周期）

10.5 的升级做两件事：**原档位本周期的批次置作废** + **`current_period_end` 顺延一个目标周期**。10.6 的通用回滚只描述「回滚该订单发放的权益」，**没有「把周期缩回去、把档位改回来」这一步**——照通用回滚做，会员会既拿到退款又留着顺延的时长与新档位。

**升级单退款必须做四件事，且在同一事务内**：

| 步骤 | 动作 | 依据 |
|---|---|---|
| 1 | 订阅 `sku_id` 改回 `upgrade_from_subscription_id` 对应订阅的**原档位**，`current_period_end` **减去** `订单.period_count × 目标周期长度` | `trade_order.period_type` / `period_count` 是下单时快照（8.1.5），用它算，不读 `trade_sku`（会被运营改） |
| 2 | 冲正该升级单发放的新档位周期批次（`status=5`，未消费部分） | 10.6.1 |
| 3 | **原档位本周期的批次不可恢复**——它已被 10.5 置为作废 | 见下 |
| 4 | 若原为「升终身」（`current_period_end` 曾置 `NULL` 且折算了钱包），需**回滚钱包充值** | 见下 |

**第 3 步是这个回滚里唯一不可逆的地方，必须在退款前告诉运营**：升级时原周期批次被作废（AC-F7「原周期剩余额度不结转」），退款时**不能把它恢复**——那批额度的 `expire_time` 早已被改，且期间可能有新的周期批次插入。**因此升级单的部分退款，只能退「新档位批次未消费的部分」，原档位那部分额度永久损失**。

**这不是设计缺陷，是 AC-F7 的直接后果**：产品选了「升级即作废旧额度」，就没有「退款时把旧额度还回来」的可能。**确认页与退款页都要写明这一点**——`quotaNote` 已在升级确认页写了「本周期剩余 N 积分将作废」（9.2.6），退款页需要补一句「升级时已作废的原周期额度不会因退款恢复」。

**运营退款入口的约束**：#26 的 `amount` 上限在升级单上**必须按第 1 步算出的「缩回后的订阅状态」重新校验**，而不是只校验 `订单金额`。否则会出现「退了升级款、订阅还停在年度」的状态。

**第 4 步（升终身退款）的处理**：

- 钱包折算金额已入账（10.5「INSERT pay_wallet 充值流水」），退款时必须**扣回**该笔。用 `PayWalletService.reduceWalletBalance`（pay-server 内部已有，见 3.2 结论）——但**RPC 未暴露**，需按 6.2.3 新建一个 `PayWalletApi.reduceWalletBalance`。
- 若钱包余额已被消费（会员把折算的钱花掉了），**不追偿**，按 10.6.2 的同一口径处理：记为损失，不向会员追钱。
- 扣回后若钱包为负——**不允许**。`reduceWalletBalance` 前先查余额，不足则只扣到 0，差额记损失。

**为什么不用「重开一笔反向升级单」**：反向升级单要走渠道退款 + 重新计算，且 `uk_trade_order_upgrade` 会挡住（同一原订阅 + 同一目标档位的已支付单只能有一条）。**回滚必须在订阅表上直接做，不产生新订单**。

**升级单退款的验收断言**（补进 15.3）：

```text
月度(原到期 12-01) → 升级年度(到期 2027-12-01) → 退款
断言：subscription.sku_id == monthly；current_period_end == 2026-12-01；
     新档位批次 status=5；原月度批次仍为作废态（不恢复）；
     订单 status=40；trade_refund 一行
```

### 10.7 每日对账

```mermaid
sequenceDiagram
    autonumber
    participant SCH as @Scheduled
    participant T as trade-server
    participant C as 渠道
    participant DB as PostgreSQL
    participant O as 运营后台

    SCH->>T: 每日 02:30 触发 ReconcileJob
    T->>DB: INSERT trade_reconcile_batch(biz_date=昨日, status=运行中)
    T->>DB: SELECT trade_order WHERE paid_time IN 昨日
    T->>C: fetchSettlements(昨日)
    C-->>T: 渠道流水列表
    T->>T: 比对：金额 / 状态 / 双方有无
    T->>DB: INSERT trade_reconcile_diff × 4 类
    T->>DB: UPDATE batch SET status=完成, diff_count=N
    O->>T: GET /reconcile/batch/page
    T-->>O: 批次列表（含最后执行时间）
    O->>T: GET /reconcile/diff/page?diffType=1
    T-->>O: 差异明细
    O->>T: POST /reconcile/diff/{id}/handle {note}
    T->>DB: UPDATE diff SET handled=1, handle_note=?
```

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| 渠道拉单失败 | 当日无对账结果 | batch 置 `失败`；**不重试当日**（渠道数据可能仍在变），次日人工触发 |
| 对账进程崩溃 | batch 卡在「运行中」 | 后台页展示「最后执行时间」，超过 26 小时即提示异常（AC-I2「漏执行时能看出来」） |
| 差异量大 | 人工队列积压 | 差异只标记不改单（AC-I2），运营按类型批量处理 |
| 多实例重复执行 | 同一日跑两遍 | `uk_reconcile_batch_date(biz_date, channel_code)` 唯一索引挡住；`@Scheduled` 单实例约束（BILL-008） |

**为什么对账不自动改单**：AC-I2 明确「不自动修改订单状态」。差异可能是渠道延迟、我方漏记、或真实差错，自动修复会把「渠道延迟」误判为「我方错账」，造成二次错误。

### 10.8 存档与档案上限

```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器
    participant GW as 网关
    participant T as trade-server
    participant N as miniapp-server
    participant DB as PostgreSQL

    U->>GW: POST /app-api/miniapp/archive（存档）
    GW->>T: BillingGateService.check(ARCHIVE)
    T->>DB: 读 trade_entitlement_template（档案上限、消耗值）
    T->>N: ArchiveApi.countArchives(userId)
    N-->>T: 当前档案数
    alt 未达上限且余额足够
        T->>DB: reserve（若该档位存档消耗 > 0）
        T-->>GW: OK
        GW->>N: 执行存档
        N->>DB: INSERT archive_record
        N-->>U: 存档成功
        U->>T: commit
    else 达上限
        T->>DB: INSERT trade_gate_trace(reason=权益不足)
        T-->>U: 1_060_004_003 + 当前上限与升级后上限
    end
```

**这一步失败会怎样**：

- **计数查询失败** → 拒绝存档（fail-closed），提示「稍后重试」。放行会突破上限。
- **存档成功但 commit 失败** → 档案已存、额度未扣。记录保持 `PENDING`，补偿任务重试 commit（方向是扣，不是退）。
- **删除档案后立即再存** → `countArchives` 实时查 `deleted=0`，天然释放（AC-C9「删除后占用立即释放」，BILL-022 不建计数表就是为了这个）。

**上限按 `user_id` 合计、不分门类（2026-11-24 已确认）**：`ArchiveService.countArchives(userId)` 的 SQL 不带 `divination_type` 条件，一个会员的八字档案 + 紫微档案 + 六爻档案共用一个上限。因此上限展示文案不能写「八字档案上限」，只能写「可存档档案数」。

**为什么不分门类**：分门类要回答「某个门类满了但另一个没满，算不算超限」，而会员在套餐页看到的是一个数字。一个数字对五个门类的展示是矛盾的——用户在套餐页看到「200 份」，进到八字页面却被告知「八字已满 50 份」，这是文案无法自洽的。合计数与套餐页的单一数字一致。

### 10.9 拒付风控处置

AC-K8 只要求「回滚权益、订单状态变更、记录可区分」，没有提账户处置。2026-11-24 产品补充：**拒付要计数，超阈值触发处置，阈值可配置**（BILL-028）。

```mermaid
sequenceDiagram
    autonumber
    participant C as 渠道
    participant P as pay-server
    participant T as trade-server
    participant R as RiskService
    participant DB as PostgreSQL

    C->>P: charge.dispute.created（webhook）
    P->>T: notifyDispute(...)
    T->>DB: INSERT trade_refund(source=DISPUTE, user_id, dispute_at, channel_dispute_id)
    Note over T: 唯一索引 channel_dispute_id 保证同一争议只落一行
    T->>DB: UPDATE member_point_grant SET status=2（仅该订单关联批次）<br/>不立即回滚、不改余额（AC-H5）
    Note over T: 其他批次不受影响，会员可继续使用至用完
    T->>R: evaluate(userId, disputeAt)
    R->>DB: SELECT count(*) FROM trade_refund<br/>WHERE user_id=? AND source=2 AND dispute_at >= now()-24h
    R->>DB: SELECT count(*) 同表同条件，窗口改为 7 天
    alt 超过日阈值 或 超过周阈值
        R->>DB: INSERT trade_risk_action(type=1, trigger_code, trigger_count,<br/>expire_at=now()+billing.risk.dispute.action.expire.days)
        R->>T: 写 member_notice（处置告知类）
        Note over R: 已有权益不动，只限制新增购买
    else 未超阈值
        Note over R: 只记数，不处置
    end
```

**争议开始时只冻结、不回滚——这是 2026-11-24 确认的口径（C1）**：AC-H5 写「处理未结束 → 该订单关联的权益不新增、不回滚；处理结束后按结论一次性执行」。因此 `charge.dispute.created` 只做两件事：落 `trade_refund` 一行、把该订单关联的批次置 `2 冻结`。

**「冻结」的实际效果是「这部分积分不能再花」，不是「已经收回了」**：会员手里还有其他批次（购买积分、其他周期的额度）照常可用，可以一直用到没有可用余额为止。这一点在 AC-B7 里已经写明（「冻结部分不计入可用余额，但单列展示」），此前 10.9 的时序图写成「按 AC-K8 回滚权益」，与 AC-H5 直接冲突——**那一行已删除**。

**为什么不能「立即回滚」**：争议可能是盗刷（BILL-028 已定「会员可能是受害者」）。若一收到 `dispute.created` 就扣积分，一个被盗刷的会员会在几小时内发现自己的额度凭空消失，而争议结果 60～90 天后才出来。冻结是可逆的，回滚不是。

**回滚的唯一时点**：`charge.dispute.closed` 且 `status=lost`（10.9.1）。此时才按 10.6.1 的公式冲正那批积分。

**判定与阈值的实现**：

| 项 | 值 | 来源 |
|---|---|---|
| 日窗口 | 滚动 24 小时（`dispute_at >= now() - 24h`） | 固定 |
| 周窗口 | 滚动 7 天（`dispute_at >= now() - 7d`） | 固定 |
| 日阈值 | `billing.risk.dispute.daily.threshold`，默认 5 | 8.5 |
| 周阈值 | `billing.risk.dispute.weekly.threshold`，默认 10 | 8.5 |
| 处置时长 | `billing.risk.dispute.action.expire.days`，默认 30 | 8.5 |
| 处置类型 | 只有「限制新增购买」（`action_type=1`） | BILL-028 |
| 关闭方式 | 阈值配 `0` 或负数 | 8.5 |

**为什么用滚动窗口而不是自然日 / 自然周**：自然窗口有两个可利用的边界——在周一 23:59 和周二 00:01 各来一次，自然日计数永远到不了 2；在月末与月初同理。滚动窗口没有边界可利用。代价是每次判定要一次范围查询，靠 `idx_trade_refund_dispute(user_id, source, dispute_at)` 覆盖。

**「超过 5 次」与「超过 10 次」的语义**：产品原话是「每天超过 5 次，每周超过 10 等触发处置」。按字面实现为 `count > threshold`（严格大于），即第 6 次才触发。配置项的语义与文案必须一致，所以 `billing.risk.dispute.daily.threshold=5` 的注释写「**超过**这个数才处置」。这一点在测试里要有明确断言（`count=5` 不处置、`count=6` 处置），否则实现者很容易写成 `>=`。

**为什么处置不能是封号**：

1. **拒付可能是盗刷**。持卡人发现卡被盗刷后向发卡行发起拒付，此时会员是受害者。自动封号等于对受害者二次处罚。
2. **不可逆**。自动封号若误判，恢复需要人工介入，而处置本身是为了「阻断套利」这种可逆目标——手段应当与目标匹配。
3. **已有权益是付过钱的**。回收它会把计费问题升级为消费纠纷，进而引发更多拒付。

**因此 `trade_risk_action` 的 `expire_at` 是必填**（8.1.17）：自动处置一定会自己解除。需要长期处置的走人工，人工记录 `released_by` 与 `release_reason`。

**处置的生效点只有一个**：`POST /app-api/trade/order` 与 `GET /app-api/trade/plan/list` 在返回前查 `trade_risk_action`（`status=1 AND expire_at > now()`）。**不在权益判定里查**——`BillingGateService.check()` 是每次解读都走的路径（QPS 50），加一次查询不划算，且「限制新增购买」与「能不能用已购权益」是两件事。

**运营侧**：

| 界面 | 位置 | 能力 |
|---|---|---|
| 处置记录列表 | `agent-sys-web/src/views/trade/risk/`（新增） | 按会员 / 状态 / 触发规则筛；显示触发时的窗口计数（举证用） |
| 人工解除 | 处置记录列表的行内操作 | 填理由后置 `status=3` + `released_at` / `released_by` |
| 阈值配置 | `agent-sys-web/src/views/infra/config/`（**既有页面**） | 与其它计费配置项一起，按 `category=billing` 筛 |

**为什么阈值配置不单独做页面**：产品要求「建议与其他配置项一起提供配置界面」。`infra_config` 的既有页面已经是「所有配置项在一起」的形态，按 `category` 或 `config_key` 前缀筛就能找到，不需要新页面（BILL-029）。

**阈值改动不需要重启**：走 `BillingConfigCache`，60 秒内生效。改阈值不回溯已产生的处置——`trade_risk_action` 是快照（`trigger_count` / `window_start` / `window_end` 都记了），事后改阈值不会让历史处置「变得不合法」。

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| 计数查询失败 | 无法判定 | **放行**（fail-open）。与权益判定相反：这里放行的代价是「少限制一次」，拒绝的代价是「正常用户买不了东西」 |
| 处置写入失败 | 未限制 | 记 `ERROR` 日志 + 告警；下一个拒付事件会再次触发判定 |
| 会员已有生效中处置 | 重复写 | 判定前先查 `status=1 AND expire_at > now()`，存在则不重复写，只更新 `trigger_count` |
| 处置到期 | 未解除 | `@Scheduled` 每小时扫 `status=1 AND expire_at <= now()` 置 `status=2`；**同时**判定时按 `expire_at > now()` 过滤，即使扫描没跑也不会误限制 |
| 渠道重复投递同一争议 | 重复计数 | `uk_trade_refund_dispute(channel_dispute_id)` 保证一行；计数基于 `trade_refund` 行数，天然不重复 |

**为什么这里是 fail-open 而权益判定是 fail-closed**：权益判定失败时放行会让用户白拿（成本直接落到我方），而风控判定失败时放行只是「少拦一个可能套利的人」。前者的损失确定且即时，后者的损失概率性且已被其它层（`trade_refund` 本身已回滚权益）削减。**两个方向相反的决定都写在代码注释里**，避免后人「统一一下」。

#### 10.9.1 争议结论：解冻与冲正

**`charge.dispute.created` 只解决「冻结」，不解决「解冻」。** 冻结是单向的：批次 `status=2`，`consume()` 跳过它，会员看到「该部分积分正在处理中」。但 AC-B7 与 2.4.3 都要求「结论为维持 → 回到可用」，而全文此前没有任何一条路径写 `status 2 → 1`——**冻结一旦发生就是永久的**。这一节补上出口。

**两种结论，两个动作**：

| 渠道结论（Stripe `dispute.status`） | 我方动作 | 批次状态 | 流水 |
|---|---|---|---|
| `won`（我方胜诉，款项退回） | 解冻 | `2 冻结` → `1 可用` | 写一条 `UNFREEZE`，数量为冻结量，**余额不变**（AC-B7 末条「冻结与解冻不改变总量」） |
| `lost`（我方败诉，款项被扣） | 冲正 | `2 冻结` → `5 已冲正` | 写一条 `REVERSAL`（负数），`member_user.point` 相应减少 |

**为什么 `won` 只改状态、不写金额**：冻结时 `remaining` 从未被扣过（`consume()` 只是跳过它，8.1.7）。解冻只是把「不可用」改回「可用」，若再写一笔正数流水，余额会凭空多出一份。**这是本节最容易写错的地方**——`UNFREEZE` 流水的 `point` 字段填 0、`frozen_point` 字段填解冻量，用后者表达「冻结量减少」，而不是用 `point`。

**为什么 `lost` 要真扣余额**：AC-B7 说「结论为退款时转为已冲正，可用余额不变」——注意这里说的是「可用余额不变」，因为那批积分**本来就不在可用余额里**（冻结时已从可用中排除，8.1.7 / 2088 行的 `frozenPoints` 定义）。冲正只是让它从「冻结」这个筐里消失，不再计入任何余额。

**Waffo 侧没有等价事件**：Waffo 的争议由其出面应诉，我方拿不到逐笔结论。因此 **Waffo 渠道的冻结批次走人工兜底**：运营在申诉/争议处理页看到「已冻结超过 N 天」的批次，按渠道给出的最终结果手工执行解冻或冲正（`trade:sensitive:refund` 权限 + 理由必填）。这是渠道能力差异，不是设计遗漏——Stripe 由 `charge.dispute.closed` 自动解冻，Waffo 恒为人工。**刻意不做成配置项**：8.5 的 13 个键里没有它，因为「Stripe 自动解冻」不是可运营的开关（关掉它只会让 Stripe 渠道也退化成人工，没有业务价值）。

**兜底扫描**：`DisputeFreezeExpireJob` 每日扫「`status=2` 且关联 `trade_refund.dispute_at` 超过 120 天」的批次。Stripe 的争议举证期最长约 90 天，超过 120 天仍未收到 `dispute.closed` 视为事件丢失，转人工核查。**不做自动解冻**——没有结论就解冻等于把可能败诉的钱先还给会员。

**申诉（appeal）不冻结权益——这是 2026-11-24 确认的口径（C2）**：AC-H5 的条文写「某订单进入**争议处理**」，指的是渠道侧发起的 dispute（`trade_refund.source=2`），**不是会员在站内提交的申诉**（`trade_appeal`）。两者要分清：

| | 争议（dispute） | 申诉（appeal） |
|---|---|---|
| 谁发起 | 持卡人向发卡行发起，钱已被扣回 | 会员在站内提交，钱还在我方账上 |
| 表 | `trade_refund`（`source=2`） | `trade_appeal` |
| 是否冻结批次 | **是**（钱已经不在我方，权益必须同步止住） | **否**（钱还在，冻结没有依据） |
| 结论动作 | `won` 解冻 / `lost` 冲正（10.9.1） | 维持 / 退款 / 补发（`#38`） |

**为什么申诉不冻结**：申诉是「会员怀疑出了问题」，此时还没有任何事实表明权益应当被收回。若申诉即冻结，任何一个想试探的会员都能用一次申诉把某笔订单的额度锁住（自己也不能用），而 48 小时内运营必须处理——这会被滥用成「免费冻结自己额度换客服响应」。**申诉期间该会员照常消费**，若结论为退款，再按 10.6 回滚。

**AC-H1 末条「申诉在处理中时，关联订单的权益变更被冻结」的准确读法**：它约束的是**我方侧的人工变更**——申诉未结论前，运营不得对该订单再发起退款或补发（避免「结论还没出，钱已经动过」）。它**不约束会员的消费**。这一句此前容易被读成「冻结会员的积分」，10.6 表格里「争议期间用户继续消费 → 违反 AC-H5」那一行已按此改写。

**这一步失败会怎样**：

| 失败点 | 后果 | 处理 |
|---|---|---|
| `dispute.closed` 事件丢失 | 批次永久冻结 | 120 天兜底扫描转人工（上表） |
| 解冻时批次已被其他路径改动 | 状态不符预期 | 按 `WHERE status=2` 条件更新，受影响 0 行则记日志跳过，不覆盖 |
| 同一争议重复推送 `closed` | 重复解冻 | `trade_refund.status` 从 `1 处理中` 置 `2 成功`，条件更新挡重复 |

## 11. 非功能设计

### 11.1 服务端性能与容量

| 指标 | 目标 | 依据 / 说明 |
|---|---|---|
| 下单 QPS | 5 | 付费转化率 < 1%，DAU 峰值按 5000 估 |
| 权益判定 QPS | 50 | 每次解读 / 追问 / 存档 / 导出都要判定 |
| `GET /balance` P99 | < 100ms | 只读冗余列，不聚合 |
| `GET /plan/list` P99 | < 300ms | 三次查询 + 内存组装；配置类数据可缓存 5 分钟 |
| `POST /order` P99 | < 500ms | 一次 insert + 一次 pay 调用（异步化则更快） |
| Webhook 处理 P99 | < 2s | 验签 + 唯一索引 + 回查 + 一次事务 |
| 权益到账（渠道确认 → 可见） | P99 < 60s | AC-E3 要求 ≤ 1 分钟；正常路径 < 5s |
| 风控判定（下单 / 套餐页） | P99 < 20ms | 两次索引查询（日/周窗口）+ 一次 `trade_risk_action` 查询；均为覆盖索引 |

**SLO**：

| 能力 | 月度可用性 | 说明 |
|---|---|---|
| 浏览套餐 | 99.5% | 只读，降级友好 |
| 下单与支付 | 99.9% | 涉及钱，优先级最高 |
| 权益判定 | 99.9% | 判定不可用会阻断所有消费 |
| 对账 | 99%（按日） | 允许补跑 |

采集口径（分子/分母取自哪个指标、窗口与排除项）见 `slo.md`。

### 11.2 缓存

| 数据 | 缓存位置 | TTL | 失效 |
|---|---|---|---|
| 商品 + 价格 + 权益模板 | 应用内存（Caffeine） | 5 分钟 | 运营改配置时主动 evict |
| 会员当前订阅 | Redis，键 `billing:sub:{userId}` | 60s | 订阅状态变更时删键 |
| 支付方式列表 | 应用内存 | 5 分钟 | 到期自然失效 |
| **计费配置项**（`billing.*`） | 应用内存（`BillingConfigCache` 全量快照） | 60s | 到期 reload；运营改配置无需手动失效（8.5） |
| 风控处置状态 | **不缓存** | — | 处置生效/解除要即时；一次索引查询成本极低（8.1.17） |
| 余额 | **不缓存** | — | AC-B1 要求随时准确，且读成本极低 |

**为什么余额不缓存**：一次 `SELECT` 主键查询的成本远低于缓存失效逻辑的复杂度，而缓存带来的不一致会直接违反 AC-B1 与 AC-C8（拦截判定不能用缓存快照）。

### 11.3 限流

| 接口 | 限流 | 手段 |
|---|---|---|
| `POST /order` | 10/min/user | Redis 令牌桶 |
| `POST /order/{no}/pay` | 10/min/user | Redis 令牌桶 |
| `POST /appeal` | 5/min/user | Redis 令牌桶 |
| `POST /admin-api/trade/point/grant` | 30/min/operator | Redis 令牌桶 |
| Webhook | 不限流 | 渠道侧已有重试上限；限流会丢事件 |

**为什么 Webhook 不限流**：渠道的事件必须全部处理，限流会导致事件丢失且渠道以为成功。防护靠验签与幂等，不靠限流。

### 11.4 可观测性

**服务端**：

| 埋点 | 用途 |
|---|---|
| `trade_order.created` / `.paid` / `.canceled` / `.closed` | 转化漏斗 |
| `trade_gate.blocked{reason}` | AC-I7「因档位 / 因额度」两条路径 |
| `trade_gate.error` | 判定本身不可用（fail-closed 抛出）。HTTP 层是 200 + body `code=500`，指标层只能靠它，用于 §11.1「权益判定 99.9%」的分子（见 `slo.md`） |
| `trade.entitlement.granted{latencyMs}` | AC-I7「权益到账时延」 |
| `trade.subscription.state{from,to}` | 订阅状态迁移分布 |
| `trade.channel.webhook{type,duplicate,failed}` | 渠道回调健康度 |
| `trade.reconcile.diff{type}` | 差异类型分布 |
| `billing.currency_scale.error` | 零小数币种换算异常（应为 0） |
| `trade.risk.dispute_count{window}` | 拒付计数分布（日 / 周），用于事后校准阈值 |
| `trade.risk.action{trigger_code}` | 处置触发次数与规则分布 |
| `trade.interrupt{charged}` | 中断是否扣减（BILL-026 生效情况，`charged=false` 应占绝大多数） |
| `billing.config.reload{failed}` | 配置刷新失败（应为 0；失败意味着用旧快照） |

**五个成功指标与埋点的对应**（AC-I7 / BILL-024）：

| 指标 | 数据来源 |
|---|---|
| 套餐页到达率 | `trade_gate.blocked` 的 user 集合 ∩ `trade_order.created` 的 user 集合 |
| 支付成功率 | `trade_order.created` 数 ÷ `trade_order.paid` 数 |
| 权益到账时延 | `trade.entitlement.granted.latencyMs` 的 P50 / P95 |
| 额度耗尽后续费率 | `trade_gate.blocked{reason=QUOTA}` 后 7 日内 `trade_order.paid` |
| 到期流失率 | `trade_subscription.state{to=EXPIRED}` ÷ 本周期应到期数 |

**客户端**：

| 埋点 | 用途 |
|---|---|
| 页面级 PV / UV | 五个页面的实际到达 |
| `billing.gate.shown{reason}` | 升级引导的实际展示次数（与后端埋点交叉验证） |
| `billing.checkout.redirect` / `.returned` | 跳转与回跳的匹配率 |
| `billing.api.error{code}` | 前端错误分布，用于发现未覆盖的错误码 |

**采集与暴露**：服务端指标走 Micrometer，暴露在 `trade-server` 的 `/actuator/prometheus`。

- **不新建监控栈**：`yudao-spring-boot-starter-monitor` 已经依赖 `micrometer-registry-prometheus`，`trade-server` 引该 starter 即可，不额外引 `spring-boot-starter-actuator` 之外的包。
- **暴露范围**：`management.endpoints.web.exposure.include` 只加 `prometheus`；该路径**不进网关的 `/app-api/**` 路由**，只在运维网段可访问。
- **压测**：`§11.1` 的 QPS 与 P99 由 `agent-model-workspace/scripts/quality/` 下的脚本跑（本机 k6 或 `wrk` 任一，不引第三方平台），结果留在脚本输出里，不落库、不建指标表。

### 11.5 客户端性能

| 指标 | 目标 | 说明 |
|---|---|---|
| LCP（套餐页） | < 2.5s（4G） | 首屏只渲染档位卡片，权益对比表懒加载 |
| INP | < 200ms | 币种切换是纯前端过滤，不发请求 |
| CLS | < 0.1 | 骨架屏尺寸与最终内容一致 |
| 首屏 JS（增量） | < 60KB gzip | 五个模块按路由懒加载，不打包进主包 |
| 弱网（Slow 3G） | 骨架屏 < 1s 出现 | 不阻塞渲染等待数据 |
| 白屏 | 不允许 | 每个模块有 `errorCaptured` 兜底 |

**低端机**：套餐对比表在窄屏改为「逐档展开」而不是横向滚动表格，避免小屏上的横向滚动条与渲染压力。

### 11.6 客户端弱网与降级

| 场景 | 行为 |
|---|---|
| 套餐列表请求失败 | 展示上次成功结果（内存）+ 顶部提示「数据可能不是最新」+ 重试 |
| 支付页请求失败 | **不降级**：支付必须实时，失败即报错 |
| 余额请求失败 | 显示「--」而不是 0（0 会被误读为「没额度了」） |
| 轮询超时（60s） | 提示「支付结果确认中，稍后可在订单页查看」，给订单页入口 |

**「显示 `--` 而不是 0」是一个具体的取舍**：余额请求失败时显示 0，用户会以为额度被清空，直接触发客诉；显示 `--` 至少表达「未知」。

## 12. 安全设计

### 12.1 服务端

| 面 | 措施 |
|---|---|
| 认证 | 沿用网关 BFF 会话（HttpOnly Cookie + CSRF）；会员端全部接口 `@PreAuthorize` 或登录校验 |
| 授权 | 会员只能访问自己的订单 / 订阅 / 申诉：所有查询强制带 `user_id = 当前登录用户`，**不信任入参里的 userId** |
| 运营授权 | 运营接口按 `trade:*` 权限码校验。9.1.2 的 13 行接口用到 **10 个权限码**，另有 4 个敏感操作码（下表） |
| 注入 | 全部走 MyBatis-Plus 参数绑定；对账的 `detail` 用 JSON 字符串存，不拼 SQL |
| 越权读 | 订单详情按 `id` 查时必须同时校验 `user_id`（运营端除外） |
| 金额篡改 | 金额一律服务端按 `sku_id + currency` 从 `trade_price` 取，**不接受客户端传金额** |
| 幂等键伪造 | 幂等键与 `user_id` 组成唯一索引，他人无法用同一键影响你的订单 |
| 审计 | 运营四个动作写 `system_operate_log`（yudao 既有）：谁、何时、对哪个订单/会员、做了什么、理由 |
| 敏感数据 | 后台不展示完整卡号，只展示后四位与渠道流水号（AC-I8）；日志不打印 `payload` 全文中的卡信息 |
| 密钥 | **只写环境变量名**：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY`。配置文件中只出现 `${STRIPE_SECRET_KEY}` 占位，不出现任何明文 |
| 风控处置 | 只有运营可解除，解除必填理由；会员侧只能看到「暂不可购买」与客服入口，**看不到自己被拒付了几次**（避免教唆规避） |
| 配置项 | `billing.*` 全部 `visible=false`，会员端接口不暴露；运营改配置写 `system_operate_log`（`infra_config` 的既有更新路径已含审计字段） |

**权限码全表**（14 个，落 `system_menu.permission`，菜单种子同批写入，8.1.20 第 13 步）：

| 权限码 | 覆盖接口 | 类别 |
|---|---|---|
| `trade:order:query` | #24 / #25 | 查询 |
| `trade:refund:create` | #26 | 写 |
| `trade:point:grant` | #27 | 写 |
| `trade:reconcile:query` | #28 / #29 | 查询 |
| `trade:reconcile:export` | #35 | 导出（**只给财务角色**，见 9.1.2 表下说明） |
| `trade:reconcile:handle` | #30 | 写 |
| `trade:appeal:query` | #31 | 查询 |
| `trade:appeal:handle` | #38 | 写 |
| `trade:risk:query` | #32 / #34 | 查询 |
| `trade:risk:release` | #33 | 写 |
| `trade:sensitive:grant` | #27 的额外要求 | 敏感 |
| `trade:sensitive:refund` | #26 的额外要求 | 敏感 |
| `trade:sensitive:risk` | #33 的额外要求 | 敏感 |
| `trade:sensitive:appeal` | #38 的额外要求 | 敏感 |

**为什么敏感操作要「普通码 + 敏感码」两道**：`trade:point:grant` 决定「这个角色能进补发页」，`trade:sensitive:grant` 决定「这个角色真的能按提交」。客服主管可以看补发页（了解流程、核对记录），但只有财务/风控角色持有敏感码才能执行。合成一个码就只能二选一：要么所有人都能发积分，要么客服看不到这个页面。四个敏感码的语义边界见 `用户权限安全维护手册`，本期新增角色按该手册登记。

**`#38` 为什么也要敏感码**：它的 `conclusion=2` 会发起退款、`conclusion=3` 会凭空发积分——两个都是资金动作，只是入口从 `#26` / `#27` 换成了「申诉结论」。若只给 `trade:appeal:handle`，等于给「能处理申诉」的人开了退款与补发的后门。

**为什么金额必须服务端取**：AC-A7 要求「定价信息与实际扣款一致」。若接受客户端传金额，攻击者可以 1 分钱买终身会员，且对账时无法分辨是「渠道错误」还是「我方错误」。

### 12.2 客户端

| 面 | 措施 |
|---|---|
| XSS | 全部模板插值，不用 `v-html` 渲染任何服务端文本（通知内容、申诉描述、订单备注） |
| CSRF | 沿用网关 BFF 的 CSRF Token；写操作必须带 |
| Token 存储 | **不存 Token**。浏览器只有非敏感登录标记与 CSRF Token，OAuth Token 在网关 Redis（3.5 已核实 `session.ts` 的现状） |
| 刷新 | 沿用现有单飞刷新机制（`AUTH-060` 已有测试覆盖） |
| 脱敏 | 订单详情不展示完整卡号；会员中心不展示渠道交易号全文 |
| 开放重定向 | `returnPath` 只接受 `/` 开头且不以 `//` 开头的站内路径（与 `AGENT.md` §11 一致） |
| 第三方脚本 | 渠道收银台是整页跳转，不在本站内嵌 iframe；本站不加载渠道 JS |
| 支付页防篡改 | 展示金额来自服务端订单，前端不重新计算 |

**为什么支付用整页跳转而不是内嵌 iframe**：内嵌 iframe 会让渠道的 JS 在「我方域名下的上下文」运行，PCI 与 XSS 的边界都变模糊。整页跳转后，卡片信息只在渠道域名下输入，我方零接触（需求 4 章第 14 项已明确不自研卡片表单）。

### 12.3 密钥与配置清单

| 环境变量 | 用途 | 出现位置 |
|---|---|---|
| `STRIPE_SECRET_KEY` | 服务端调渠道 API | `trade-server` 与 `pay-server` 的 `application-local.yaml` 只写占位 |
| `STRIPE_WEBHOOK_SECRET` | Webhook 验签 | `trade-server` 与 `pay-server` 的 `application-local.yaml` 只写占位 |
| `STRIPE_PUBLISHABLE_KEY` | 前端初始化（若需） | 前端构建期注入，非机密 |
| `BILLING_ENABLED` | 付费功能总开关（AC-K1 前保持 `false`） | **`infra_config` 的 `billing.enabled`**（8.5），不是环境变量——运营要能改 |

**注意**：上一版把总开关写成环境变量 `BILLING_ENABLED`，与 8.5 的 `infra_config` 方案冲突。以 8.5 为准：**开关是配置项，不是环境变量**。环境变量只用于密钥。

**这一节只写变量名，不写任何值。** `环境.md` 里有明文密钥，不得复制到本文件或任何代码、注释、测试数据中。

## 13. 风险与回滚

### 13.1 风险表

| # | 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|---|
| R1 | Stripe 开户未通过或类目被拒 | 中 | 致命：无法收款 | AC-K1 已定「未通过则四项整体不上线」；`billing.enabled=false` 时页面只读 |
| R2 | 订阅线工作量被低估 | **高** | 延期 | 需求 7.3 已点名；本设计把它拆成 4 段（创建 / 周期 / 失败 / 取消）分别估 |
| R3 | 零小数币种换算错误 | 中 | 100 倍金额错误 | `CurrencyScale` 单一实现 + 参数化单测覆盖 16 个零小数币种 |
| R4 | Webhook 漏处理导致权益未发 | 中 | 客诉 + 退款 | 唯一索引 + 补偿任务（每 5 分钟扫「已支付无权益」） |
| R5 | 多实例部署后定时任务重复执行 | 低（本期单实例） | 重复关单 / 重复对账 | `@Scheduled` 单实例约束显式声明；上多实例前切 XXL-Job。**本期不承接**（单实例是 A4 假设），切多实例时随 XXL-Job 一起改 |
| R6 | 新表未登记 `ignore-tables` | 中 | 真机 500 | 8.1.18 给出逐表清单，与迁移同批提交；上线前真机验证 |
| R7 | 对账差异量超出人工处理能力 | 中 | 队列积压 | 差异按类型批量处理（`#30` 支持批量标记）；先上线「只记录不处理」观察一周——观察期是**运营动作**，不是任务，不拆 T |
| R8 | 客户端分层被绕过，组件直接调 api | 中 | 维护成本上升 | code review 硬规则（6.3.1）；模块内目录结构固定。**本期不单拆任务**——它由 S2/S4/S5/S6/S9 各片的 code review 承担 |
| R9 | 归档表（`trade_gate_trace`）写入量超预期 | 低 | 写放大 | 只写必要字段；按月分区预留。**本期只留设计余地、不建分区**——建分区要定分区键与维护脚本，而当前量级（日增万级）远未到阈值 |
| R10 | 渠道条款变化（三国名单、零小数清单） | 低 | 合规风险 | 辖区黑名单走配置项 `billing.region.blocked`（8.5）；零小数清单随 SDK 升级复核 |
| R11 | 风控阈值配置不当（过松=套利、过紧=误伤正常用户） | 中 | 客诉或资损 | 默认值取保守侧（日 5 / 周 10）；处置只限制新增购买且必带到期时间；上线首月人工复核每条处置记录 |
| R12 | 叠加升级口径被用户误解为「多收钱」，或误解为「额度被吞」 | **中** | 客诉 + 退款 | 确认页三行并排（新购金额 / 原到期日 / 顺延后到期日）+ 第四行 `quotaNote`（新档位发多少、原周期剩余多少作废）；客服话术与页面文案同批交付（15.2 AC-F7 用例覆盖） |
| R13 | `BillingConfigCache` 刷新失败后长期用旧快照 | 低 | 开关失效 | 刷新失败记 `billing.config.reload{failed}` 并告警；启动时加载失败直接启动失败（fail-closed，8.5） |

### 13.2 四类回滚

#### 13.2.1 服务端功能回滚

| 手段 | 粒度 | 代价 |
|---|---|---|
| `billing.enabled=false` | 全站 | 所有付费入口变只读，已购权益照常可用 |
| 单能力开关：`billing.share.free` / `billing.interrupt.charge.enabled` / `billing.risk.dispute.*.threshold=0` | 单能力 | 只影响该能力，其余照常。**能单独关的只有这三个**，见下方说明 |
| 关闭风控处置（`billing.risk.dispute.daily.threshold=0` 与 `weekly.threshold=0`） | 单能力 | 不再自动限制新增购买；**已写入的 `trade_risk_action` 仍生效到到期**，需运营逐条解除 |
| 服务下线（`agent.cmd stop trade`） | 全站 | 五个页面全部不可用；订单与订阅数据保留 |

**为什么没有 `billing.subscription.enabled`**：它看起来像一个该有的开关（「关掉订阅、一次性购买照常」），但 8.5 的 13 个键里没有它，也不该有。两条理由：

1. **它没有可回滚的对象。** 回滚一个能力的前提是「这个能力能单独出错」。订阅与一次性购买走的是同一条链路：同一个 `POST /order`、同一个 `POST /order/{no}/pay`、同一个 `PayNotifyController`、同一个 `BillingGateService`、同一个 `UpgradeService`（BILL-025 后升级就是「普通下单 + 普通支付」）。真正会单独出错的是**渠道的订阅能力**（Stripe 的 `createSubscription` / `changeSubscription`），那属于 `channel` 包（9.1.5），出错时的处置是换渠道适配实现或把该渠道从 `pay` 的启用列表里摘掉（`pay` 侧既有能力，不改本设计），不是关掉订阅商品。
2. **关掉订阅会让已有订阅失去出口。** 订阅的会员中心（AC-G3 自动续费开关）、续费（AC-F11）、降级（AC-F8）、到期提示（AC-F3）都挂在订阅上。开关一关，这些入口同时消失，而**已有订阅仍在扣款**——渠道侧的周期扣款不因为我方隐藏入口而停止。结果是最坏的一种：钱在扣，会员看不到也管不了。

**如果将来真的需要「暂停售卖订阅」**，正确的做法是数据而不是开关：把订阅类 SKU 的 `trade_sku.status` 置 0（下架）。这样套餐页不再展示（9.2.3 的档位级 `purchasable=false`），已有订阅完全不受影响，续费入口仍在（AC-F11 的续期走同档位 SKU，需要它保持上架——所以准确说法是「停止**新购**」而非「停止订阅」，若要连新购也停，得给 `trade_sku` 加一个 `renewable` 标志，本期不做）。**这也是「配置项要能单独关掉一个能力」这条原则的边界**：能关的是「判定逻辑」，不是「已经卖出去的商品」。

**风控回滚要单独说清**：改阈值为 0 只停止「新触发」，不会撤销已经写入的处置记录。这是有意的——处置记录是审计证据，自动撤销会让「谁在什么时候被限制过」无法回答。撤销只能走人工（`POST /admin-api/trade/risk/action/{id}/release`），并在理由里写明「阈值配置回滚」。

**回滚顺序**：先关开关，观察 10 分钟，再决定是否下线服务。直接下线会让正在支付的用户拿不到回跳结果。

#### 13.2.2 数据回滚

**原则：不回滚已发生的业务数据，只回滚配置。**

- 商品 / 价格 / 权益模板：`trade_price` 有 `version`，回滚 = 把旧版本置 `enabled=1`、新版本置 `0`。
- 订单 / 订阅 / 积分：**不回滚**。这些是已发生的事实，回滚等于篡改账目。
- 错误数据修复：走「反向业务事件」（退款、冲正、补发），不直接改库。这与 AC-I4「不存在无来源的余额变化」一致。

**唯一允许直接改库的情形**：新表上线后发现结构错误（如缺列），且该表尚无业务数据。此时直接改 DDL，不走业务事件。

#### 13.2.3 已收款订单的回滚

这是最需要写清楚的一类。

| 情形 | 处理 |
|---|---|
| 功能回滚但订单已支付 | **权益照常发放**。回滚的是「新购买入口」，不是「已售出的服务」 |
| 发放逻辑有 bug 导致多发 | 通过「冲正」事件追回多出部分，**不直接改余额**；追回前先通知会员并说明 |
| 发放逻辑有 bug 导致少发 | 通过「补发」事件补足，记 `OPS_GRANT` 来源 |
| 定价错误（价格标错） | 已支付订单按标价履行，**不追讨差额**；立即修正 `trade_price` 并对未支付订单失效 |
| 渠道侧批量退款 | 按 AC-K8 事件驱动回滚；无事件时以对账差异发现，人工确认后发起 |

**为什么定价错误不追讨**：追讨的法律与客诉成本远高于差额本身，且 AC-A6 已规定「调价只影响新订单」。

#### 13.2.4 客户端回滚

| 手段 | 粒度 | 说明 |
|---|---|---|
| 移除模块 manifest | 单页面 | 删除 `modules/<domain>/manifest.ts` 即该模块消失，路由不装配 |
| 后端菜单停用 | 单页面 | 停用 `accessCode` 对应菜单，前端自动不装配（3.5 已核实） |
| 版本回退（重新部署上一版 dist） | 全站 | 静态资源带 hash，回退即生效 |
| 功能降级 | 单功能 | 保留页面，写操作按钮隐藏 |

**客户端回滚不需要考虑「已打开页面的旧 JS」**：SPA 刷新即加载新版；用户停留在旧页面时，旧代码调新接口会因为新增字段而正常工作（只加不改，见 14.2）。

## 14. 兼容性影响

### 14.1 服务端兼容性

| 面 | 影响 | 处理 |
|---|---|---|
| API | 全部新增接口，无既有接口签名变更 | 零破坏 |
| API（改动） | `AppDocumentController` 三个导出入口加权益判定 | **行为变更**：免费会员导出从「成功」变为「403 + 升级引导」。这是需求 5.1 第 15 条明确要改的，且 AC-A8 要求入口仍可见 |
| DB | 新增 17 张表；既有表加列 4 处（`pay_order.currency`、`member_point_record.grant_id` / `frozen_point`、`insight_session.round_count`） | 加列有默认值或可空，旧代码不受影响；新代码写新列 |
| 配置 | `services.conf` 加一行；`trade-server` 新增 `application*.yaml`；`pay` 加 Stripe 渠道配置 | 无既有键变更 |
| 消息 | 无 MQ 依赖（通知走同步调用 + `@Scheduled`） | 零影响 |
| 缓存 | 新增 Redis 键 `billing:*`，与既有键空间不重叠 | 零影响 |
| 部署 | 新增一个 Java 进程（38091） | 内存占用 +512MB 估 |

### 14.2 客户端兼容性

| 面 | 影响 | 处理 |
|---|---|---|
| 浏览器下限 | 沿用现有 PC 门户的支持范围（现代浏览器） | 无额外要求 |
| 旧客户端 + 新 API | 旧版前端不知道 `plan/list` 等接口，行为不变 | 零影响 |
| 新客户端 + 旧 API | 不可能：前端与后端同批发布 | — |
| 共享类型 | `packages/contracts` 新增 `billing.ts`，只加不改 | 零破坏 |
| 组件库 | 不改 `packages/ui-pc` | 零影响 |
| 埋点 schema | 新增 `billing.*` 事件，不改既有 | 零影响 |
| 多端 | 本期只做 PC；`api/` 层不依赖 DOM，H5 可复用 | 预留 |

### 14.3 十二处已知冲突

这十二处是「现有实现与新需求相反」的地方。每一处都必须回答「不改会怎样」与「改了会破坏谁」。第 11、12 处是 2026-11-24 确认「配置落 `infra_config`」后新增的。

| # | 冲突 | 不改会怎样 | 改了会破坏谁 | 结论 |
|---|---|---|---|---|
| 1 | **导出从免费变付费** | AC-A8 / C7 无法验收；付费档与免费档无差异，套餐卖不动 | 现有依赖「导出免费」的用户；`WEB-RECORDS-004` 的既有测试会失败 | **改**。入口保留可见（AC-A8），只拦执行；测试需同步更新期望 |
| 2 | **`price` 按「分」存，无币种** | 上 JPY 差 100 倍 | 现有微信/支付宝支付单（历史数据） | **新增表按正确口径**，`pay_order` 加 `currency` 并回填 `CNY`；不改现有 `price` 语义 |
| 3 | **`PayChannelEnum` 无 Stripe** | 无法收款 | 无（新增枚举值不影响既有分支） | **新增** `STRIPE("stripe")`；`PayClientFactoryImpl` 按 code 分发，未命中走 `NonePayClient` |
| 4 | **会员表无时区字段** | AC-C1「按会员时区重置」无法完全实现 | 加字段需迁移 + 前端设置项 | **本期按 UTC 兜底**，时区字段列入待确认（第 16 章 A3）；这是「降级但不违约」 |
| 5 | **`system_notice` 是公告表、`system_notify_message` 是通用双身份通知表** | AC-I1「按会员维度存留、可查历史、可标已读」在两处都无法直接落地：前者没有 `user_id`，后者没有去重键、没有会员端接口、且必须建模板行 | 硬改公告表会让公告与个人通知混表；硬改通用通知表要动被 admin 多条链路使用的表 | **新建 `member_notice`**（BILL-017），两张既有表都不动。逐条理由见 8.1.13 |
| 6 | **两套 Jackson** | VO 里用错会 500 | 无（新代码按规则写） | **新 VO 一律不声明 `JsonNode`**，复杂结构用 `Object` 或 `Map`（3.1 第 6 项） |
| 7 | **`@Scheduled` 单实例** | 多实例重复关单、重复对账 | 未来多实例部署 | **本期单实例可用**，配置项显式声明；上多实例前切 XXL-Job（5.5） |
| 8 | **`pay` 服务默认不启动** | 支付不可用 | 无（`opt` 是有意为之） | **本期必须启动**；`trade` 同理标 `opt`，但上线时两者都要起 |
| 9 | **前端模块靠后端菜单装配** | 菜单种子没写，路由不出现 | 无 | **菜单种子与表结构同批迁移**（8.1.20 第 13 步） |
| 10 | **`MemberPointBizTypeEnum` 现有类型是电商语义** | 复用 `ORDER_USE` 等会让明细文案变成「下单使用积分」，与实际不符 | 现有签到、后台调整的明细 | **新增 4 个业务类型**（31–34），不改既有值；`title` 由枚举生成，历史数据文案不变 |
| 11 | **`ConfigServiceImpl.getConfigByKey` 无缓存**（`.../service/config/ConfigServiceImpl.java:88-90` 直接 `selectByKey`） | 权益判定 QPS 50 时每次判定一次 Feign + 一次 SQL，P99 会破 11.1 的目标 | 无（不改既有方法，只加缓存层） | **在 `trade-server` 侧加 `BillingConfigCache`**（8.5）；`infra` 只新增一个批量读方法，既有单键方法不动 |
| 12 | **`infra_config` 是全局表**（`ConfigDO` 带 `@TenantIgnore`） | 计费开关对全部租户同时生效，无法「只给 A 租户开付费」 | 若将来要做租户级灰度 | **本期接受全局**；需要租户级灰度时把该键改为按 `tenant_id` 前缀（`billing.<tenantId>.enabled`）查，不改表结构 |

**第 1 处需要单独说明**：这是本期唯一一处「会改变现有用户可见行为」的改动。AC-A8 已定「免费档仍能看到导出入口但不可执行」，所以体验上是「点了才知道要付费」而不是「入口消失」——这比隐藏更符合转化目标，也避免了「用户不知道有这个能力」。

### 14.4 对既有测试的影响

| 现有测试 | 影响 | 处理 |
|---|---|---|
| `WEB-RECORDS-004`（批量 ZIP/XLSX） | 免费会员导出会 403 | 测试需以付费身份运行，或断言 403 + 引导 |
| `AppDocumentController` 相关集成测试 | 免费会员导出会 403 | 以付费身份运行，或断言 403 + 引导 |
| `member` 模块积分测试 | 新增业务类型不影响既有断言 | 无需改 |
| `pay` 模块测试 | 新增枚举值与 `currency` 列 | 需补 `StripePayClient` 的单测 |

**这一节不写「应该没问题」**：上表四项都需要在开发阶段实际跑一遍并记录结果。未执行的验证会在第 15 章标为「待验证」。

## 15. 测试与验收

### 15.1 分层

| 层 | 范围 | 工具 | 数量估 |
|---|---|---|---|
| 单元 | `CurrencyScale` / `ProrationCalculator`（仅升终身用）/ `UpgradeService` 叠加计算 / `SubscriptionStatusMapper` / `BillingGateService` 判定 / `RiskService` 窗口计数 / `BillingConfigCache` 刷新 | JUnit 5 | ~78 |
| 仓储 | Mapper 的租户过滤、唯一索引冲突、分页 | `@MybatisTest` + H2 或真库 | ~25 |
| 契约 | 39 个接口的入参校验、错误码、幂等 | Spring MockMvc | ~49 |
| 集成 | 下单 → 支付 → 权益到账全链路（Mock 渠道） | SpringBootTest + WireMock | ~12 |
| 端到端 | 五个页面的主路径（含登录续跑、支付回跳） | Playwright（`--browser=msedge`） | ~15 |
| 真机 | 租户过滤、渠道回调、定时任务 | 手工 + 真实 Stripe 测试模式 | ~10 |

### 15.2 必测用例（按验收组）

| 验收 | 必测点 | 层 |
|---|---|---|
| AC-A1 / A2 / A11 | 五类商品全渲染；对比表五个维度都有值；「不限」显式显示 | E2E |
| AC-A3 / A10 | 单币种无切换器、多币种有；停用币种不展示但数据保留 | 契约 + 集成 |
| AC-A4 / A5 | 当前档位标识；终身会员不可再购 | E2E |
| AC-A6 / A7 | 调价后旧订单金额不变；币种下单后锁定 | 集成 |
| AC-A8 / A9 / C7 | 免费档导出被拦且入口可见；付费档正常；降级后已下载文件不受影响 | E2E + 集成 |
| AC-B1 / B2 / B3 / B4 / B5 / B7 | 余额三数并存；明细六要素；来源可区分；两类有效期；无编辑入口；冻结单列 | 单元 + E2E |
| AC-B6 / C8 | 差额与两出口；两种拦截码不同；拦截无副作用（**B6 已补：`TradeEntitlementApiImplTest` 2 条断言差额句、`quota-shortfall.spec.ts` 4 条、`gate-recovery.spec.ts` 4 条、`quota-shortfall.spec.ts` e2e 3 条、真栈 `quota-shortfall-real.spec.ts` 1 条**） | 单元 + 契约 + E2E + 真栈 |
| AC-C1 / C2 / C3 / C5 | 日重置；口径一致；扣减顺序；失败必退 | 单元 + 集成 |
| **日额度写入** | 免费档第一次解读成功 → `member_quota_daily` 新增一行 `used=1`；第二次 → 同一行 `used=2`（**不是两行**，`uk_member_quota_daily` 拦住）；产出失败/中断 → `used` 不变；跨 UTC 日 → 新行 `used=1`，旧行原样保留（8.1.15(1)） | 单元 + 集成 |
| AC-C2 / C4 / C6 / C9 | 口径公开且与扣减一致（`/points` 权益说明表，`points-page.spec.ts` 2 条 mock；真栈 `fullstack/entitlement-spec-real.spec.ts` 1 条：页面逐格 = `#3` 原文，`interruptPolicy.label` 随 `billing.interrupt.charge.enabled` 在约 60s 内翻转）；二次确认**无触发条件不测**（见 4.4）；额度耗尽不阻断读；档案上限与删除释放 | E2E + 真栈 E2E + 集成 |
| AC-D1 ～ D7 | 订单号唯一；状态互斥；23h 关单；幂等；取消；筛选；订单↔权益双向 | 契约 + 集成 |
| AC-E1 ～ E6 | 跳转次数；渠道确认才发权益；1 分钟到账；重试；防重复；支付方式来自渠道 | 集成 + E2E |
| AC-E7 / E8 | 支付回原会话；登录回原入口，盘面与输入不丢 | E2E（**最容易被漏测，必须单独用例**） |
| AC-F1 ～ F11 | 生效；降级不伤内容；到期提示；关自动续费；重新订阅；终身；升级；降级；退款终止；失败降级；手动续期 | 集成 + E2E |
| AC-G1 ～ G5 | 一屏四要素；三查；开关；未登录回原页；支付后同步 | E2E |
| AC-H1 ～ H5 | 申诉时限；政策勾选；未开通退回；回滚规则；争议冻结 | 集成 + 手工 |
| AC-I1 ～ I8 | 四类通知 + 邮件；每日对账；运营可查可处理；可追溯；四类结果通知；额度提醒；指标可算；四项界面（**第五项风控页见 BILL-028 用例**） | 集成 + 手工 |
| AC-J1 ～ J5 | 含税标注；三份条款；自动续费披露；年龄；免责语 | E2E |
| AC-K1 ～ K18 | 逐条对应 9.3 的错误码与 requirements.md 2.4.2 的渠道状态映射表（`SubscriptionStatusMapper` 的输入即那张表；design.md 不复制它，见 BILL-003） | 单元 + 集成 + 手工 |
| BILL-025 叠加升级 | 升级后 `current_period_end` = 原到期 + 新周期；补差恒 0；新档位额度整周期重发、原周期剩余额度作废（同一事务）；确认页三行 + `quotaNote` | 单元 + E2E |
| BILL-026 中断不扣 | 中断后余额复原；`trade.interrupt{charged=false}` 埋点；配置切 `true` 后全额扣 | 单元 + 集成 |
| BILL-027 免费档可分享 | 免费档 `SHARE` 判定通过、`EXPORT` 仍拦截；两码不同 | 单元 + 契约 |
| BILL-028 拒付计数 | `count=5` 不处置、`count=6` 处置（严格大于）；日/周窗口各自独立；处置不影响已有权益 | 单元 + 集成 |
| BILL-029 配置缓存 | 改 `infra_config` 后 60 秒内生效；刷新失败用旧快照并告警；启动加载失败则启动失败 | 单元 + 集成 |
| BILL-030 留痕归档 | 超 365 天搬归档表；主表行数下降；归档表可查历史指标 | 单元 + 手工 |

### 15.3 关键测试断言

| 用例 | 断言 |
|---|---|
| `CurrencyScale` | `toMinor(500, "JPY") == 500`；`toMinor(BigDecimal("9.99"), "USD") == 999`；覆盖 16 个零小数币种 |
| 幂等 | 同一 `idempotencyKey` 连续调用 `POST /order` 两次，只产生一条 `trade_order` |
| Webhook 重复 | 同一 `event_id` 投递两次，`member_point_grant` 只新增一行 |
| 拦截 | 免费档导出：返回 `1_060_004_000`，且 `trade_gate_trace` 恰好一行，`member_point_record` 无新增 |
| 预扣释放 | 模拟 SSE 中断，`PENDING` 记录 10 分钟后被扫描任务置为 `RELEASED`，余额复原 |
| 租户 | 用租户 A 的 token 查租户 B 的订单 → 404（不是 403，避免泄露存在性） |
| 零小数 | 用 JPY 下单，`trade_order.amount` 与 `pay_order` 传给渠道的值相等 |
| 到期扫描 | 终身订阅（`current_period_end IS NULL`）不出现在扫描结果里 |
| 叠加升级 | 月度订阅（原到期 12-01）升级到年度：`current_period_end == 次年 12-01`，`trade_order.amount == 年度价`，`trade_refund` 无记录 |
| 升终身折算 | 月度订阅剩 15 天（周期 30 天，月费 990）：钱包增加 `floor(15/30*990)=495`；`current_period_end IS NULL` |
| **余额能花掉** | 折算 495 后，`POST /order {useWallet:true}` 买同币种月付 990 → `walletAmount=495`、`payableAmount=495`；买 400 的档位 → `walletAmount=400`、`payableAmount=0` 且订单直接 `status=10`、`pay_order_id` 为空、权益已发（10.5.1）。**这一行存在的理由是余额曾是一条「只进不出」的路径** |
| **余额跨币种不可用** | USD 余额 495 时用 `currency=EUR` 下单 → `walletAmount=0`，`payableAmount` 等于全额（AC-K15「按币种记账」） |
| **余额不退到渠道** | 订单 `wallet_amount=495`、`payable=495`，全额退款后断言渠道退款额 == 495（不是 990），钱包回补 495 |
| **积分包会发积分** | `sku.type=4` 下单支付成功 → `member_point_grant` 新增一行：`source_type=2`、`source_id=订单ID`、`effective_time IS NULL`、`expire_time IS NULL`、`total == trade_entitlement_template` 第 6 行的 `value`；`trade_order.subscription_id` 为空（10.3.0） |
| **积分包幂等** | 同一 `payOrderId` 的 `notifyPaid` 调用两次 → 只发一个批次（`uk_point_grant_period` 对 `NULL` 不生效，靠 `status=0→10` 的条件更新挡住） |
| **迟到支付** | 订单 `status=30 已关闭` 后收到 `payment_intent.succeeded` → 订单置 `40 已退款`、`trade_refund(source=4)` 一行、`member_point_grant` **无新增**；`status=20 已取消` 同理（10.3.2） |
| **拒付只冻结不回滚** | `charge.dispute.created` 后：该订单批次 `status=2`，`member_user.point` **不变**，`trade_order.status` **不变**；会员另有的购买积分批次仍可用（10.9） |
| **拒付解冻** | 上一条之后推 `charge.dispute.closed{status:won}` → 批次回 `status=1`，`member_user.point` **不变**，流水 `point=0`、`frozen_point=原冻结量`（10.9.1） |
| **拒付冲正** | 推 `charge.dispute.closed{status:lost}` → 批次 `status=5`，`frozenPoints` 减、`availablePoints` 不变 |
| **升级单退款回滚** | 月度（到期 12-01）→ 升级年度（到期 2027-12-01）→ 退款：`sku_id` 回 `monthly`、`current_period_end == 2026-12-01`、新批次 `status=5`、原月度批次仍为作废态（10.6.3） |
| **升级清 pending** | 降级到月度（写 `pending_sku_id`）→ 再升级到年度并支付成功 → `pending_sku_id IS NULL`；下个周期扣款后 `sku_id` 仍是 `yearly`（10.9 前的 V6） |
| **撤销降级** | `#15` 写入 pending → `#37` → `pending_sku_id IS NULL`、`current_period_end` 不变；再调 `#37` 返回 `1_060_003_008` |
| **申诉三结论都能落地** | `#38` 分别以 1/2/3 结一个申诉：1 → 订单与批次全不变、`member_notice(type=7)` 一行；2 → `trade_refund` 一行且 `appeal.conclusion=2`；3 → `member_point_grant` 一行且 `appeal.grant_id` 非空 |
| **申诉不冻结** | 提交申诉后该会员的 `availablePoints` 与 `BillingGateService.check()` **都不变**（C2） |
| **已消费部分可算** | 订单发 300 点、用掉 200（`remaining=100`）→ 部分退款额 == `floor(990*100/300)`；全部用掉 → 退款额 0（10.6.1） |
| 中断默认不扣 | 预扣 10 点 → 中断 → `member_point_record` 有 `PENDING` 与 `RESERVE_RELEASE` 两条，`grant.remaining` 复原；`member_quota_daily.used` **不变**（AC-C5）。**实现口径**：`member_point_record` 没有 status 列（8.1.8 明确不改表），两条流水落成 `POINT_CONSUME`（预扣时负数）与 `POINT_RELEASE`（退回时正数），`PENDING` 就是 Redis 里那条占位 |
| **3DS 三种中间态** | `pay_state=1` 时 `trade_order.status` 仍为 0（待支付）、`member_point_grant` 无新增、`GET /order/{no}` 的 `canPay=true`；`pay_state=4` 与 `pay_state=5` 返回**不同** `payFailCode` 与不同文案；认证完成后 `pay_state=3` 且 `status=10`，`member_point_grant` 恰好一行 |
| **`pay_state` 有写入口** | 逐个值断言可被写入：构造 `payment_intent.requires_action` / `.processing` / `.payment_failed` 三种事件，断言 `pay_state` 依次为 1 / 2 / 4，且**三次的 `trade_order.status` 都是 0**；用户关闭收银台时回查得到 `authentication_failure` → `pay_state=5`。**这一行存在的理由是 `pay_state` 曾是一列「有取值、无写入口」的字段**（6.2.3 / 10.3.1 补 `notifyPayProgress` 之前） |
| **事件订阅清单齐全** | 10.3.1 的事件清单里每一条都有一条用例：至少覆盖 `payment_intent.requires_action`、`.processing`、`.succeeded`、`.payment_failed`、`checkout.session.completed`、`invoice.paid`、`invoice.payment_failed`、`charge.refunded`、`charge.dispute.created`、`charge.dispute.closed` 十条。清单外的事件返回 200 且不落业务数据（9.4.2） |
| **`#9` 返回 `payState`** | `POST /order/{no}/pay` 的响应含 `payState` / `payStateLabel` / `payFailCode` / `reused` 四字段；第二次调用时 `reused=true` 且 `redirectUrl` 与第一次相同（AC-E5）；`payState=1` 时 `reused=true` 且 `redirectUrl` 非空（继续认证不需要重新下单） |
| **`pay_state` 不污染 `status`** | 走完 `0→1→2→3` 全流程，`trade_order.status` 只在最后一次变化；断言中间每一步查库都是 0（AC-D2「任一时刻只处于一种状态」） |
| **积分无支付路径** | `POST /order` 的 `@RequestBody` 反序列化后不存在 `payWith` / `usePoints` 等字段（未知字段被忽略）；用 `sku.type=2`（订阅）下单只可能返回渠道 `redirectUrl`，不存在「积分已扣、订单已付」的分支（AC-K6） |
| 拒付阈值边界 | 日阈值 5：第 5 次拒付后 `trade_risk_action` 仍为空；第 6 次后恰好一行 |
| 拒付不封号 | 触发处置后 `member_user.status` 不变；已购权益的 `BillingGateService.check()` 仍通过 |
| 审计列 | 17 张新表逐表断言 `creator` / `create_time` / `updater` / `update_time` / `deleted` 五列存在（定时任务写入的行 `creator='system'`）；断言的是**列存在**，不要求 `creator` 非空——定时任务与渠道回调本就没有登录上下文 |
| 主键类型 | 全部新表 `id` 为 `varchar(32)`，插入时不依赖数据库序列 |
| **手动续费落点** | 订阅 `current_period_end = 2026-12-24`，`POST /renew` 支付成功后断言 `current_period_end == 2027-01-24`。**必须断言这一列的具体值**——写成 `expire_time` 不会报错（DO 无该字段则静默忽略），只会表现为「续费成功但到期日没变」（10.4 末） |
| **续费额度不提前生效** | 续费后 `member_point_grant` 新增一行且 `effective_time == 原 current_period_end`；`GET /balance` 的 `periodQuota.remaining` **不变**（旧额度仍在用）；把时间推进到 `effective_time` 后同一断言变为「只剩新周期额度」 |
| **追问轮数按会话** | 上限 10：第 10 次追问通过、第 11 次返回 `1_060_004_002`；**同一会员开新会话后计数从 0 开始**（证明按会话不按会员）；会话 `expire_time` 过后再追问，`round_count` 归零 |
| **追问不污染解读** | 首轮消耗解读额度，但首轮之后 `round_count == 1` 且追问判定 `max(0,1-1)=0 < limit` 仍成立（**不能用 `conversationId` 是否为空判定首轮**，它进入页面时就有值） |
| **`member_notice` 主键** | 插入两行，`id` 均为 32 位字符串且不相等；`creator` / `updater` 五列自动填充（继承 `TenantBaseDO`） |
| **通知去重** | 同一 `dedupe_key` 第二次写入被 `uk_member_notice_dedupe` 拒绝，会员端列表只有一行（AC-F3「同周期不重复打扰」） |
| **单能力开关边界** | `billing.subscription.enabled` 这个键**不存在**——配置表里查不到它，代码里也没有读取点（13.2.1 的说明） |
| **对账导出** | 无差异时导出返回一个只有表头的 xlsx（HTTP 200、`Content-Length > 0`），**不是 404 也不是空 JSON**；筛选条件与 #29 一致时，导出行数 == `#29` 的 `total`；导出后 `system_operate_log` 恰好一行 `operateType=EXPORT`；只有 `trade:reconcile:export` 的角色能调，持 `trade:reconcile:query` 而无 export 码的角色返回 403 |
| **退款政策同意可举证**（AC-H2） | 下单成功后 `trade_order.policy_version` 非空且等于当前条款版本、`policy_agreed_time` 非空且不晚于 `create_time`；不勾选时 `#6` 返回 `1_060_000_004`，订单不落库；**只勾「已阅读」不够**——必须两项法定同意都勾（前端两个独立 checkbox，后端两个布尔字段都校验） |
| **购买积分不因不活跃失效**（AC-B4） | 造一条 `source_type=2` 且 `expire_time IS NULL` 的批次，把 `create_time` 改到 3 年前，`GET /balance` 仍把它计入 `availablePoints`；不存在任何把该批次置 `status=4` 的代码路径（`grep` 结果为空即通过） |
| **部分退款 ≠ 拒绝退款**（AC-H4） | 发 300 点、用掉 200 点后部分退款：`trade_refund.amount == 订单金额 × 100 / 300`（向下取整），**不是 0**；同一订单在「服务未开通」场景下 `amount == 订单金额`（AC-H3 全额） |
| **积分与钱包无兑换率** | `trade` 模块内不存在任何以积分为输入、以 `pay_wallet.balance` 为输出的方法（`grep` 断言）；`#6` 的请求体反序列化后没有 `payWith` / `usePoints` 字段 |

### 15.4 执行命令与门禁

| 范围 | 命令 |
|---|---|
| 服务端单测 | `cd agent-cloud-mini && mvn -pl yudao-module-trade/yudao-module-trade-server test` |
| 服务端按功能（PR 门禁） | `cd agent-model-workspace && pwsh -File scripts/quality/test-feature.ps1 -Feature billing.points`（五个 `billing.*` 均已登记 `backendTests`，见 15.4.1） |
| 服务端全部（受影响） | `cd agent-model-workspace && pnpm test:changed` |
| PC 门户 | `cd agent-hlw-web && pnpm verify` |
| 运营后台 | `cd agent-sys-web && pnpm ts:check && pnpm lint` |
| 文档门禁 | `cd agent-model-workspace && node scripts/quality/docs-check.mjs` |
| 审计列校验 | 迁移后跑 8.1.20 第 15 步的 SQL，期望 0 行 |

**验证执行情况（2026-11-26 更新）**：

| 项 | 状态 |
|---|---|
| 上述全部测试 | **已执行**：trade 全模块 **701 条**、pay 全模块 **206 条**（35 skipped 为既有）全绿；PC `pnpm verify` **55 文件 457 条**全绿；Playwright e2e **26 条**（msedge）全绿（含 `wallet-records.spec.ts` 4 条与 `points-page.spec.ts` 的钱包入口 1 条） |
| `docs-check` | 见 15.5 |
| 真机租户验证 | **已执行**（S1 建表后逐片真机验，记录在各任务行的 ✅ 段）；未覆盖的项逐条写在该段「未执行」里 |
| 真实 Stripe 测试模式联调 | **未执行**，依赖 KYB（渠道侧一律 `@MockitoBean` / WireMock） |

#### 15.4.1 `billing.*` 的 `backendTests` 登记（2026-11-26 补）

**问题**：`test-catalog.json` 里五个 `billing.*` 功能的 `backendTests` 一直是空数组（当时全仓只有 `auth.email-code` 与 `auth.member-password` 有）。后果是 **PR 门禁从不跑 trade 的验收类**——改计费后端时 `test:changed` 只报「缺测试改动」，而真正该跑的 8 个验收类一条都不执行。

**补法**：按功能归属把 trade 的测试类分组，每组一条 `mvn`（形状照抄 `auth.email-code`：`-o -B -pl yudao-module-trade/yudao-module-trade-server -am -Dtest=<逗号分隔> -Dsurefire.failIfNoSpecifiedTests=false test`）。

| 功能 | 命令名 | 覆盖的类 |
|---|---|---|
| `billing.plans` | `trade-plan-query` | `S2PlanAcceptanceTest`、`PlanQueryServiceTest`、`EntitlementSpecServiceTest`、`TradePlanMapperTest` |
| `billing.checkout` | `trade-order-pay` | `S3OrderPayAcceptanceTest`、`S3GrantLatencyAcceptanceTest`、`OrderServiceTest`、`QuoteServiceTest`、`PayServiceImplTest`、`OrderPayStateTest`、`OrderExpireJobTest`、`CurrencyScaleTest`、`StripeChannelClientTest` |
| `billing.membership` | `trade-subscription-overview` | `S5SubscriptionAcceptanceTest`、`SubscriptionAppServiceTest`、`SubscriptionStatusMapperTest`、`AutoRenewServiceTest`、`UpgradeServiceTest`、`DowngradeServiceTest`、`SubscriptionRenewServiceTest`、`SubscriptionRenewalServiceTest`、`OverviewServiceTest`、`WalletRecordQueryServiceTest`、`AppSubscriptionControllerTest`、`AppOverviewControllerTest` |
| `billing.orders` | `trade-order-detail-appeal` | `AppOrderControllerTest`、`TradeOrderMapperTest`、`AppAppealControllerTest`、`AppealServiceTest`、`S6RefundAppealAcceptanceTest`、`RefundServiceTest` |
| `billing.points` | `trade-points-quota` | `S4PointsQuotaAcceptanceTest`、`BillingGateServiceTest`、`BillingLedgerServiceTest`、`BillingLedgerWriteEntryTest`、`MemberQuotaDailyMapperTest`、`MemberPointGrantMapperTest`、`PointRecordQueryServiceTest`、`AppBalanceControllerTest`、`AppPointRecordControllerTest`、`TradeEntitlementApiImplTest` |

**实测（2026-11-27 五条全部真跑）**：`billing.plans` `Tests run: 27`、`billing.checkout` `139`、`billing.membership` `117`、`billing.orders` `81`、`billing.points` `55`，五条均 `Failures: 0, Errors: 0, Skipped: 0` + `BUILD SUCCESS`。合计 **419 条**。

> 上一版这里写的是「只真跑了 `billing.plans`，其余四条只核过类名存在」。留一句说明为什么当时不能算数：`-Dtest=` 里写错一个类名时 `failIfNoSpecifiedTests=false` 会让它静默通过，所以「类存在」不等于「跑到了」。五条都跑过之后，「静默通过」这个风险才算排掉 —— 每条都给出了非零的 `Tests run` 数。

**没有登记的两组，各有理由**：① `S7NoticeAcceptanceTest` / `S8ReconcileRiskAcceptanceTest` / `TradeMetricsAssertionTest` / `MemberNotice*` / `Admin*` —— 它们对应的是通知、对账、风控与运营后台，而 `test-catalog.json` 里没有对应功能（`admin.console` 是运维后台整体的功能项，挂在它下面会让「改一个计费通知」把整后台的测试拉起来）。② `BillingConfigCacheTest` / `GateTraceArchiveJobTest` / `RegionResolverTest` / `TradeEnumsTest` 是横切工具类，随各自功能一起跑到的机会更高，单独登记只会重复执行。

### 15.5 本文的文档门禁结果

```text
node scripts/quality/docs-check.mjs
```

```text
WARN 235 个已定义需求未出现在追踪矩阵（设计文档新增需求后请补矩阵）：PRD-002、PRD-004、PRD-Q-001、PRD-Q-002、AI-003、…
docs-check OK: 72 Markdown files, 44 substantive docs, 378 unique requirement IDs, 1 warning(s)
```

（**2026-11-26 复跑**：`72 Markdown files, 44 substantive docs`——比上次多 3 篇、2 篇实质文档，是本轮之外其他人新增的文档；`378` 个需求编号与告警数 `235` 未变。下行的 `69 / 41` 是 11-24 写本文时的数字，留作对照。）

（2026-11-24 新增 [tasks.md](tasks.md) 后同一命令输出为 `70 Markdown files, 42 substantive docs`，其余两项不变。本行数字为 4147 行版本时执行的结果。）

**本文新增 `BILL-001` ～ `BILL-030` 共 30 个需求编号，会让「未出现在追踪矩阵」的警告数字从 211 增加到 241**（2026-11-24 确认后又加了 BILL-025 ～ BILL-030 六条，同时 `decisions.md` 也定义了编号）。这是预期的：追踪矩阵在编码阶段随测试一起补，不在设计阶段填。**2026-11-24 已在矩阵第 2.1 节补了按验收组的 12 行（`AC-*` 十一组 + `BILL-025~030`），`BILL-*` 30 条里 6 条进入矩阵，警告数字随之从 241 降到 235**；剩余 24 条 `BILL-*` 与全部 `AC-*` / `REQ-*` 仍不在矩阵里（前两者不是 `docs-check` 的前缀，见 [design/README.md](../README.md) 第 6.1 节）。

**除这一条外没有新增任何 ERROR 或告警。** 判定方式：改动前后各跑一次 `docs-check`，对比 ERROR 数与 WARN 条数；本文的 `BILL-*` 编号全部登记进 `docs/design/README.md` §6 与 `scripts/quality/docs-check.mjs` 的三个正则（`collectRequirementHeadings` / `collectRequirementReferences` / `KNOWN_PREFIXES`），因此不产生「未登记前缀」错误。

## 16. 假设与待确认

### 16.1 六条设计假设

「不要因信息缺失而停止产出」——以下六条是设计过程中的假设。每条都给出「若不成立时怎么办」。

| # | 假设内容 | 影响范围 | 若假设不成立时的替代方案 |
|---|---|---|---|
| A1 | 免费档与各付费档的**具体额度数值**由运营在配置表填，设计不依赖具体数字 | `trade_entitlement_template` 的 `value` 列；AC-A2 / A11 的对比表 | 无论数值是多少，表结构与判定逻辑不变；只是种子数据不同。**零影响** |
| A2 | 各币种的**具体价格数值**同样由运营填 | `trade_price.amount` | 与 A1 同理：表结构与判定逻辑不变，只换种子数据。**零影响** |
| A3 | 会员**时区**暂按 UTC 处理（会员表无该字段） | AC-C1「按会员时区重置」的严格实现 | 若必须按本地时区，需在 `member_user` 加 `timezone` 列 + 前端设置项。这是**一处行为差异**，需产品确认是否接受 UTC |
| A4 | 本期部署**单实例**，`@Scheduled` 不重复执行 | 全部定时任务（关单、到期提醒、对账、补偿） | 上多实例前必须切 XXL-Job。这是需求 5.4.5 已写明的约束 |
| A5 | 渠道侧（Stripe）**支持 Checkout Session 整页跳转**，不需要自研卡片表单 | 支付流程形态（12.2） | **已核实（2026-11-24）：成立。** Checkout 承接卡支付的 3DS 挑战（挑战在收银台内以弹层呈现，不跳走）；整页跳转只发生在「进入收银台」与「支付后回跳」两处。**例外**：`redirect` 类支付方式（银行转账、部分钱包）仍会整页跳走再返回，这类方式由 `#22` 的 `extraAuth` 标出，不在 3DS 讨论范围内。若渠道改为一律自研表单，PCI 合规责任转移到我方，本期不做（需求第 4 章第 14 项已排除） |
| A6 | 三国辖区判定依据是**支付账户所在国**，由渠道下发 | AC-K2 的判定输入 | **已定（2026-11-27）**：渠道确实只在付款后才给得出（Stripe 的 `payment_method_details.card.country`），所以不追求「首单付款前就知道」——首单按「账单地址 → IP」判，付款成功后把国别落到 `trade_order.payer_country`，会员后续订单以渠道国别为准。退化到「下单前收地址」是流程变更（多一步表单），本期不采用。落地：`PurchaseRegionGate` + `#1` 的 `REGION_BLOCKED` + `#6` 的 `1_060_000_003`（续费/升级豁免） |

### 16.2 设计阶段发现的六条歧义（已于 2026-11-24 确认）

这六条在设计阶段**不是设计能决定的**，当时按规则记入 [ambiguities.md](../90-governance/ambiguities.md)（AMB-311 ～ AMB-316）。**2026-11-24 产品已逐条确认**，结论如下；完整确认记录见 [decisions.md](decisions.md)。

| # | 歧义 | 产品结论 | 落地位置 |
|---|---|---|---|
| 1 | 免费档能否分享 | **能**。与导出分开判定，分享对免费档开放 | BILL-027；`billing.share.free=true`；8.1.4 |
| 2 | 会员主动中断生成时怎么扣 | **暂不扣**，但保留启用扣减的能力（可配） | BILL-026；`billing.interrupt.charge.*`；10.2 |
| 3 | 档案上限是否分门类 | **不分**，按 `user_id` 合计 | 10.8；BILL-022 |
| 4 | 升级补差的折算粒度 | **升级 = 叠加购买**（原套餐顺延），补差恒为 0；仅升终身时按天折算 | BILL-025；5.7；10.5 |
| 5 | 拒付后是否处置账户 | **要处置**：滚动窗口计数，日超 5 / 周超 10 触发，次数可配；处置 = 限制新增购买，不封号 | BILL-028；8.1.17；10.9 |
| 6 | 拦截留痕保留多久 | **暂留一年**，可配 | BILL-030；`billing.gate_trace.retain.days` |

**六条全部已有明确口径，因此不再计为「待澄清」。** 每条都落在配置项或一个方法分支上：若产品后续改主意，改配置或改一个分支，不动表结构与接口形状。

### 16.3 与需求文档 5.5 未定项的关系

需求文档 5.5 有 5 条「需产品拍板」，与本设计的对应关系：

| 5.5 项 | 本设计如何处理 |
|---|---|
| 1（额度与上限数值） | 见 16.1 A1；配置表承载 |
| 3（终身档是否限量） | 不实现限量；若要做，`trade_sku` 加 `stock` 列即可，不改结构 |
| 7（各币种价格数值） | 见 16.1 A2 |
| 9（是否启用 Stripe Tax 自动注册） | 不影响代码：税额一律来自渠道 `quote`（AC-K16）；是否代办注册是财务决策 |
| 17（各币种价格关系谁维护） | 不影响代码：每个币种是独立静态值（AC-A3），无换算逻辑 |

**这五条没有一条会让本设计返工。** 这正是需求文档 7.3「只剩数值未定」的具体含义。

**16.1 的 A6 已于 2026-11-27 落地，不需要再等结论。** 它问的是「三国辖区的判定依据（支付账户所在国）付款前拿不拿得到」——渠道明确拿不到（Stripe 只给 IP 与用户填写的地址，发卡国要等卡被确认）。取「渠道什么时候给就什么时候用」：付款成功后取 `payment_method_details.card.country` 落到 `trade_order.payer_country`，会员后续订单以它为准；首单按 IP 判。判定逻辑（`billing.region.blocked` 匹配、`RegionResolver` 的降级链）与接口形状都没变，`#1` / `#6` 各接一行 `PurchaseRegionGate`（`#6` 对续费/升级豁免）。原登记 [AMB-317](../90-governance/ambiguities.md) 已按此结论关闭。上面五条与 A1～A4 都只是「读配置还是读常量」的差别，A6 不是。

### 16.4 需求条文修订记录（原「四处偏差」已清零）

本节原来登记「产品确认与需求条文不一致的四处」。**2026-11-24 需求文档已按产品确认改写，四处全部消除**，本节改为记录改了什么，供复核。

| # | 原条文 | 现在写的 | 对应设计 |
|---|---|---|---|
| 1 | AC-F7「新档位立即生效，**新计费周期从升级时刻起算**」 | 「新到期时间 = 原到期时间 + 新档位一个周期的长度」；并新增「新档位周期额度在支付当刻按整周期发放，原周期剩余额度同时作废」 | BILL-025、10.5 |
| 2 | AC-K13「明确展示本次将产生的**补差金额**（或『无需补差』）」 | 「并排展示本次支付金额、原到期时间、顺延后的到期时间，三项齐全才允许提交」；补差只允许作为「无需补差」出现，不得只写「补差 0」而不写支付金额 | 10.5、9.2.6 |
| 3 | AC-K15「负向补差转账户余额，不自动退款」 | 触发场景收窄到「升级到终身档」；明确周期档升级与降级都不产生应退金额；折算公式写明「按天、向下取整到最小货币单位」 | BILL-025、5.7 |
| 4 | AC-C5 末条「会员手动中断时……扣减规则在权益说明中写明」 | 「本期不扣减已预扣的额度」+ 启用扣减时的公式 + 「页面文案与后端判定必须同源」 | BILL-026、10.2 |

**同步改写的还有六处**：2.4.2 订阅状态机（升级那一格）、5.1 第 13 条（业务假设）、5.3.5（整节从按比例计费改写为叠加）、5.6.2 第 9 行（「升级补差的计算方」→「本期不涉及」）、REQ-17 / REQ-18（描述与分级，两条均由 P1 升 P0）、术语表「升级」「补差」。逐条对照见 [requirement-revisions.md](requirement-revisions.md) §3。

**验收时按改后的条文判，不按记忆中的旧版判**。两条最容易搞错：

- 升级页**不会出现**一个非零的补差金额——出现「无需补差」是对的；
- 升级后的到期日**不等于**「今天 + 一个周期」，等于「原到期 + 一个周期」。按旧条文测会判成超额发放。

**另外两条不属于偏差、属新增能力**（需求文档已同步补条文，不改原有验收项）：

- AC-K8 补了「拒付计数 + 超阈值限制新增购买」三条 `And`——这是新增能力，不是对原条文的另一种解释。见 BILL-028、10.9。
- AC-A11 / AC-C9 / AC-I7 各补一条取值或口径（免费档可分享、档案上限不分门类、留痕保留一年可配）。见 BILL-027、BILL-022、BILL-030。

## 17. 交付切片

**本文前 16 章回答「做成什么样」，本章回答「按什么顺序做」。** 没有这一章，94 条验收与 17 张表是一整块，排期时只能按「表 / 接口 / 页面」横切——那是**最坏的切法**：横切之后每一片都只完成三分之一，没有任何一片能端到端跑通，也就没有任何一片能被验收。本章按**纵向切片**给顺序：每片自带表、服务、接口、页面与可验收的行为。

### 17.1 切片原则

| 原则 | 具体含义 | 反例 |
|---|---|---|
| **纵向切，不横向切** | 一片 = 一条能走完的用户路径（表 → 服务 → 接口 → 页面 → 验收） | 「先做完所有表」是横切：做完之后什么也演示不了 |
| **每片能独立上线** | 靠 `billing.enabled=false` 做灰度：功能进了代码但入口不可见，配置一开就生效 | 让 S2 依赖 S5 才可见，等于两片合成一片 |
| **每片能独立回滚** | 每片只新增，不改前一片的行为；回滚 = 关该片的配置项 | S3 改 S2 的接口签名，回滚 S3 会打回 S2 |
| **验收跟着片走** | 每片列出它让哪几组 `AC-*` 从「不可验收」变成「可验收」 | 「最后统一验收」会让缺陷定位跨十个模块 |
| **先打通一条最窄的链路** | S2 ～ S4 合起来就是「看套餐 → 下单 → 支付 → 到账」的最小闭环，先把这条跑通，再长功能 | 先把五档套餐、三币种、积分包、升级全做完再试支付 |

**为什么「每片能独立上线」这条不能省**：`billing.enabled=false` 是 AC-K1 的硬要求（KYB 通过前不得开放付费）。它顺带成了一个天然的灰度开关——只要每片的新增能力都受它约束，代码可以先上、入口后开。**但如果某一片引入了不可回退的数据变更（比如改既有表结构），这个性质就没了**。全部 DDL 集中在 S1，其中动既有表的有三处：`pay_order` 加 `currency`、`member_point_record` 加 `grant_id` / `frozen_point`、`insight_session` 加 `round_count`。三处都**必须与 S1 同批**，不能拖到用得上它们的 S3 / S4——否则那两片就变成「带 DDL 的业务片」，回滚时要么留列要么删列。

### 17.2 九个切片

**交付物列里的 `#n` 是 9.1 的接口序号，39 个接口全部有归属**——这一列不写接口号，拆任务时就只能靠「交付物」那串名词猜，猜漏一个（如 `#22 pay-method/list`）在验收时才会暴露。**验收列覆盖全部 94 条**，每一片认领的条目在它落地时就从「不可验收」变成「可验收」。

| # | 切片 | 交付物（含接口号） | 让哪些验收可验收 | 依赖 | 可否独立上线 |
|---|---|---|---|---|---|
| **S1** | 地基 | 17 张表 DDL（`trade_order` 含 `pay_state` / `pay_fail_code` 两列）+ `yudao.tenant.ignore-tables` + `trade` 模块骨架（能起、能读配置）+ `ErrorCodeConstants` + `BillingConfigCache` + `BillingChannelClient` 接口定义 + 菜单种子（5 个会员端 accessCode + 14 个运营端权限码）+ `infra_config` 13 键种子 + 三处既有表加列 | AC-K1（开关就位）、AC-K6（结构上无积分支付路径）、AC-K18（业务只依赖适配层接口） | — | 可（纯新增，无入口） |
| **S2** | 商品与套餐页 | `trade_sku` / `trade_price` / `trade_entitlement_template` 的运营数据与查询；`#1 /plan/list`、`#2 /plan/{code}`、`#3 /entitlement/spec`；PC `modules/plans` | AC-A1 ～ A7、A10、A11（读侧）；AC-K2（读侧：`purchasable=false` + `blockReason=REGION_BLOCKED`，输入由 `PurchaseRegionGate` 提供）；AC-J1 / J2（含税标注与三份条款引用由 `#2` 返回） | S1 | **可**：`billing.enabled=false` 时页面只读，购买按钮隐藏 |
| **S3** | 订单与支付 | `#6 POST /order`、`#7 /order/page`、`#8 /order/{no}`、`#9 /order/{no}/pay`、`#10 /order/{no}/cancel`、`#22 /pay-method/list`、`#23 /quote`；`pay` 加 `STRIPE` 枚举 + `StripePayClient` + `#36 POST /admin-api/pay/notify/stripe`（`PayNotifyController` Stripe 分支）；`trade_channel_event` 幂等；`pay_state` 的写入与回查（10.3.1，含 `TradeOrderApi.notifyPayProgress` 与 9.4 的事件订阅清单）；区域判定与税额落库（区域判定走 `PurchaseRegionGate`，续费/升级豁免） | AC-D1 ～ D7、AC-E1 ～ E6；AC-K2（写侧：下单拒绝 `1_060_000_003`）、AC-K3、AC-K7、AC-K9、AC-K11、AC-K12、AC-K16 | S2 | 可（开关控制） |
| **S4** | 权益与积分 | `BillingLedgerService`（批次 / 流水 / 余额三件套）、`BillingGateService`（五维判定）、`member_quota_daily`（**含 `used` 的 UPSERT 写入点**，8.1.15(1)）、`insight_session.round_count`、三处前置判定（导出 / 分享 / 解读）、`#4 /balance`、`#5 /point/record/page`；**PC 端配套**：导出入口「可见但拦截 + 升级引导」、`purchaseReturn` 登录续跑载荷（BILL-013 / 014） | AC-B1 ～ B7、AC-C1 ～ C9、AC-A8 / A9、AC-E7 / E8、AC-I4（`ledger` 是唯一写入口）、AC-I7（`trade_gate_trace` 的留痕与归档） | S3 | 可（开关控制） |
| **S5** | 订阅 | `trade_subscription` 全生命周期、周期推进与额度发放（含手动续费 `effective_time` 落点）、`#11 /subscription/current`、`#12 /auto-renew`、`#13 /renew`、`#14 /upgrade`（预检，含 `UpgradeService`）、`#15 /downgrade`、`#16 /management-entry`、`#37 /downgrade/cancel`、`#39 /wallet/record/page` | AC-F1 ～ F11；AC-K4、K5、K10、K13、K14、K15 | S4 | 可（开关控制） |
| **S6** | 退款与申诉 | `#26 POST /refund`（运营）、`#20 POST /appeal`、`#21 /appeal/page`、`#31 /admin-api/trade/appeal/page`、`#38 POST /appeal/{id}/conclude`；`trade_refund`、`trade_appeal`、回滚链路（10.6，含 10.6.1 已消费公式与 10.6.3 升级单回滚） | AC-H1 ～ H5、AC-K8（回滚部分） | S3、S4 | 可（开关控制） |
| **S7** | 通知 | `member_notice` 八类通知写入（含 AC-I5 的四类结果与 AC-I6 的额度到期提醒）、邮件兜底、`#18 /notice/page`、`#19 /notice/{id}/read`、到期提醒任务 | AC-I1、AC-I5、AC-I6；AC-F3 / F4（展示部分） | S5、S6 | 可（开关控制） |
| **S8** | 对账与风控 | `trade_reconcile_batch` / `_diff`、`ReconcileJob`、`#28 /reconcile/batch/page`、`#29 /reconcile/diff/page`、`#30 /reconcile/diff/{id}/handle`、`#35 /reconcile/diff/export-excel`；`trade_risk_action`、`RiskService`、`TradeRiskApi.notifyDispute` / `notifyDisputeClosed`（10.9.1 解冻与冲正）、`#32 /risk/action/page`、`#33 /risk/action/{id}/release`、`#34 /risk/dispute/count` | AC-I2、AC-I7（对账侧）；AC-K8（处置部分）、BILL-028 | S3、S6 | 可（开关控制） |
| **S9** | 会员中心与运营后台补齐 | `#17 /overview`、`#24 /admin-api/trade/order/page`、`#25 /admin-api/trade/order/{id}`、`#27 POST /point/grant`、`member_notice` 角标、`views/trade/*` 三个页面（补发 / 对账 / 风控）、`pay/order` 补四块、`pay/refund` 补申诉入口 | AC-G1 ～ G5、AC-I3、AC-I8；AC-J3 / J4 / J5（续费披露、年龄、免责语）；AC-K17 | S2 ～ S8 | 可（开关控制） |

**`#24` / `#25` 与 `#27` 放在 S9 而不是各自的后端切片**：它们是**运营视角的读/写接口**，没有页面就无从验收（AC-I8 的判据是「不停在只有接口」）。放进 S3 / S6 会让那两片多出一块无法演示的交付物；放进 S9 则与页面同批、同一次验收。

**`#35` 导出归 S8 而不是 S9**：导出没有独立页面（它是 #29 页面上的一个按钮），与对账接口同一批数据源，拆开会变成「接口在 S8、按钮在 S9」的两片耦合。权限码 `trade:reconcile:export` 在 S1 的菜单种子里就位，S8 只管实现。

**对账与风控的「接口在 S8、页面在 S9」是有意的，不是漏写**：S8 的全部验收（AC-I2 每日对账跑通、BILL-028 处置落库）都能用接口 + 单测验证，不需要界面；S9 的 `views/trade/reconcile/` 与 `views/trade/risk/` 只负责把 S8 的接口接上。这样拆的好处是 S8 可以在对账数据还没积累够（上线首日无差异）时就完成验收——**若把页面绑进 S8，那一片就卡在「等有差异数据才能演示」**。代价是 S8 落地后有一段时间只有接口没有页面，运营看不到——这一段靠 S9 紧跟着补，且 `billing.enabled=false` 期间本来就没有运营流量。

### 17.3 四处必须说明的顺序约束

**S1 不可跳过、不可拆分。** 17 张表必须一次建齐，理由是 8.1.18：`yudao.tenant.ignore-tables` 的登记与表结构必须同批（否则真机 500），而 `ignore-tables` 是一个整体配置项。分三次建表就要改三次该配置并重启三次，每次中间都有一段「表在、登记没跟上」的窗口。**S1 的工作量最小、风险最高**，它适合作为第一片来暴露环境问题。

**S3 必须在 S4 之前。** 权益发放的触发点是支付成功（`notifyPaid`）。没有 S3 的 Webhook 链路，S4 的 `BillingLedgerService` 只能靠单测验证，而 AC-B4「支付后额度到账」这条真实路径根本跑不到。反过来 S4 在 S3 之后，S4 可以直接用 S3 产生的真实订单做端到端验证，不必造假数据。

**S6 与 S8 的顺序可以互换，但都不能早于 S3 + S4。** 退款要按 `trade_entitlement_log` 算已消费部分（10.6），对账要按 `pay_order` 拉渠道流水——两者都读 S3 / S4 的产出。

**S7 必须晚于 S5 与 S6，不能提前。** 八类通知里有六类（支付成功 / 续费成功 / 已到期 / 退款 / 拒付 / 申诉结论）由 S5 与 S6 的业务事件触发，只有「即将到期」与「额度到期提醒」两类来自 S5 的定时任务。**S7 先做等于只做两张空表加一个列表页**：没有任何事件会往里写，验收时只能靠手工插数据，测不出「通知与业务事件是否同源」。这是本表里唯一一处「依赖关系看起来只是数据依赖、实际是事件依赖」的切片，容易误判成可以先做。

### 17.4 切片之外的三件并行工作

这三件不属于任何一片，但要跟着每一片一起做，否则最后会集中爆发：

| 工作 | 跟着哪片做 | 为什么不能拖 |
|---|---|---|
| 测试用例 | 每片落地时同步补 15.2 对应用例组 | 15.2 是按验收组列的，切片也是按验收组列的——两者天然对齐；拖到最后补等于重新读一遍需求 |
| 运营数据种子 | S2（商品 / 价格 / 权益模板）、S1（配置）、S1（菜单） | 没有种子数据，S2 的页面是空表，验收不了 AC-A1 |
| 客服话术与页面文案 | S5（升级 `quotaNote`）、S6（退款）、S8（风控限制） | AC-F7 / BILL-028 都要求「事前说清」，文案与功能必须同批交付（13.1 的 R12） |

### 17.5 这一节不能替代什么

**它不能替代排期。** 本章只定顺序与边界，不定人力与工时——每片的实际工作量取决于团队对 yudao 的熟悉程度，那不是我能在文档里判断的。**任务拆分已在 [tasks.md](tasks.md)**：124 个任务、614h、关键路径 96h（含统一验收 102h），逐片按「基础设施 / 数据层 / 服务层 / 接口层 / 前端层 / 测试」六层列出，每行带端、工时、依赖、并行与完成标准。本章只定切片顺序与边界，任务级顺序以 tasks.md 的 `依赖：` 为准。

**判定「可以开始排期」的条件**：S1 的 DDL 评审通过、S2 的接口形状（9.2.3）评审通过、以及 16.1 的六条假设逐条有结论。三者缺一，排出来的期会在中途返工。

**这三条当前的状态（2026-11-27 复核）**：S1 的 17 张表 DDL 与 S2 的接口形状在本文内自洽（表 → 列 → 接口 → 验收无断链），两份文档的验收与接口覆盖完整（94/94 条 AC、39/39 个接口有切片归属）。**16.1 六条全部有结论**：A5 已核实成立（2026-11-24），A6 已落地（2026-11-27，AMB-317 关闭）。原先写的「S3 及以后要等 A6」把范围说大了——三种落地方式的差异只在「国别从哪来」，不在「命中后怎么判」；最终按「渠道什么时候给就什么时候用」实现，判定逻辑与下单主链路都没改。

**还有一条自检，比上面三条更容易漏**：**每一张新表、每一个新增的枚举列都要能回答「谁写它、谁读它」**。`member_quota_daily.used` 曾是一张「只被读、没人写」的表——DDL 评审能过、接口形状评审能过、假设也有结论，但照着做出来的免费档额度永远不会耗尽。**`trade_order.pay_state` 犯过同一类错**：8.1.5 给了六个取值、10.3.1 给了映射表，但 `TradeOrderApi` 里只有 `notifyPaid`，没有写 `1/2/4/5` 的入口，且没有「我方订阅哪些渠道事件」的清单——照原稿实现，`pay_state` 永远停在 0。现在补了 `notifyPayProgress` 与事件清单（6.2.3、10.3.1）。拆任务时对 17 张表**逐张、逐列**过一遍这个问题，比评审文档更可靠：表级自检会放过列级缺陷。
