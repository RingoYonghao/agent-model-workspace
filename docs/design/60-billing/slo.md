# 计费域 SLO 采集口径（T117）

> 文档状态：draft
> 责任域：产品与架构
> 最后核对：2026-11-25
> 关联需求：PRD-001 ～ PRD-006（会员商业化需求，见 requirements.md）；域内编号 BILL-024 ～ BILL-029（对应 design.md §11.1 的 SLO 表与 §11.4 的埋点表）
> 代码证据：`agent-cloud-mini/yudao-module-trade/yudao-module-trade-server/src/main/java/cn/iocoder/yudao/module/trade/framework/metrics`、`agent-model-workspace/scripts/quality/load-test.ps1`
> 测试映射：口径本身不写用例；分子/分母的可测性由 `TradeMetricsAssertionTest`（T115）与本文末尾的「落地检查」覆盖

> 对应 design.md §11.1 的四项「月度可用性」。**本期只定义口径，不建告警**——阈值要等真实流量
> 基线，上线一个月后再定（tasks.md T117）。
>
> 数据源：`trade-server` 的 `/actuator/prometheus`（§11.4）。指标名按 Prometheus 规约书写
> （Micrometer 的 `trade.gate.blocked` → `trade_gate_blocked_total`）。
> `http_server_requests_seconds_count` 由 Spring Boot 的 Web 自动配置产出，标签为
> `method` / `uri` / `status` / `outcome` / `exception`。

## 通用口径（四项共用）

| 项 | 取值 |
|---|---|
| 统计窗口 | 自然月（UTC，与订单 `create_time` 的口径一致）；月初不足一月时按已过天数折算 |
| 「可用」定义 | HTTP 层 `status < 500` 且 `exception="none"`。**4xx 算可用**——那是调用方的问题，不是本能力不可用 |
| 「不可用」定义 | `status >= 500`，或 `exception!="none"`（含超时、连接被拒；被 Tomcat/Feign 记成 5xx 的也算） |
| 排除项 | `/actuator/**`、`/error`、健康检查与 Prometheus 抓取本身；网关层 4xx（鉴权失败、限流）不在本服务分母里 |
| 聚合 | 按分钟采样后累加出月的分子/分母，再相除；**不要**对分钟级百分比取平均（会被低流量时段拉偏） |

## 1. 浏览套餐 99.5%

| 项 | 口径 |
|---|---|
| 分母 | `sum(http_server_requests_seconds_count{uri=~"/app-api/trade/plan/(list\|.+)"})` |
| 分子 | 上述结果中 `status!~"5..", exception="none"` 的部分 |
| 为什么用 HTTP 层 | 这条 SLO 回答的是「会员打开套餐页能不能看到价格」，不是「价格算得对不对」；后者由 T39 的单测兜 |
| 备注 | 只读接口，允许缓存 5 分钟（§11.2）；缓存命中不影响口径，HTTP 层看到的就是用户感知 |

## 2. 下单与支付 99.9%

| 项 | 口径 |
|---|---|
| 分母 | `sum(http_server_requests_seconds_count{uri=~"/app-api/trade/order\|/app-api/trade/order/.+/pay\|/app-api/trade/channel/.+"})` |
| 分子 | 上述结果中 `status!~"5..", exception="none"` 的部分 |
| 为什么含 Webhook | 渠道回调失败意味着「钱到了但订单没变已支付」，用户视角与下单失败一样严重；且渠道重试会把同一条事件重复打进来，正是分母里要出现的样本 |
| 交叉验证（不作口径） | `trade_order_paid_total` ÷ (`trade_order_created_total` − `trade_order_canceled_total` − `trade_order_closed_total`)：这是**转化率**，不是可用性。它掉下来而 HTTP 可用性没掉，问题在用户放弃而不是服务挂了 |
| 不计入分母 | 限流拒绝（`POST /order` 10/min/user，§11.3）返回 4xx，按通用口径算可用 |

## 3. 权益判定 99.9%

| 项 | 口径 |
|---|---|
| 分母 | `sum(http_server_requests_seconds_count{uri="/rpc-api/trade/entitlement/check"})` |
| 分子 | 分母 − `trade_gate_error_total` |
| 为什么是 RPC 接口 | 判定是 miniapp 经 Feign 调 trade 的 `POST /rpc-api/trade/entitlement/check`（T55）。判定的唯一 HTTP 入口就是它，`/app-api/**` 下没有判定接口 |
| 为什么不能只看 HTTP status | **实测**：判定 fail-closed 抛出的 `ServiceException` 被 yudao 全局异常处理包成 `{"code":500,…}`，HTTP 仍是 **200**（`curl -i` 验证）。`http_server_requests` 的 `status` 因此永远是 200，只能拿它当分母（调用量），分子必须靠 `trade.gate.error`：`TradeEntitlementApiImpl.check` 在整段调用外 catch 一次，抛之前计数（含 API 层取轮数/档案数的 Feign 失败，因为它们同样阻断用户） |
| 与 §11.4 的关系 | `trade.gate.error` 是 T117 的定义过程中补的第 12 个埋点：原 11 个里没有任何一个能区分「业务拦截」与「判定不可用」，这条 SLO 原本不可测 |
| 不计入不可用 | `trade_gate_blocked_total{reason}`：拦截是**业务结论**（权益不足 / 额度不足），HTTP 仍是 200。它服务于 AC-I7 的转化分析，不是可用性 |
| 备注 | 判定只读、无副作用（AC-C8），失败重试成本低；本条 SLO 盯的是「用户能不能继续用」，不是「判定结果对不对」 |

## 4. 对账 99%（按日）

| 项 | 口径 |
|---|---|
| 分母 | 当月已过营业日数（月初至昨日，UTC） |
| 分子 | 其中「全部启用渠道的当日批次都不为失败」的天数 |
| 数据源 | **表而不是埋点**：`trade_reconcile_batch`（`biz_date` + `channel_code` + `status`）。一个营业日要所有启用渠道都跑完（`status=完成`）才算成功；补跑成功仍算当天成功（按「日」计，不按「次」计，§11.1「允许补跑」） |
| 为什么不给指标 | 对账是每日一次的任务，用 0/1 的日结果算月可用性比用计数器更贴近「今天到底对没对上」；`trade_reconcile_diff_total{type}` 只说明差异数量，不说明任务成败 |
| 差异不等于失败 | 跑完且记下差异（`trade_reconcile_diff_total` > 0）仍算成功——对账的职责就是发现差异；只有「没跑完 / 跑挂了」才算不可用 |
| 备注 | 对账任务在 `agent-cloud-mini` 的定时任务里，Prometheus 指标不含任务成败，故以表为准；等上多实例或需要分钟级告警时再补 `trade.reconcile.batch{status}` 计数器 |

## 落地检查（本期已可验证的部分）

| 检查 | 命令 | 期望 |
|---|---|---|
| 指标端点 | `curl -s localhost:38091/actuator/prometheus \| grep -c 'trade_'` | ≥ 9 |
| HTTP 层标签 | `curl -s localhost:38091/actuator/prometheus \| grep 'http_server_requests_seconds_count'` | 能看到 `uri` / `status` / `outcome` / `exception` 四个标签 |
| 判定接口的 uri | 触发一次判定后，应出现 `uri="/rpc-api/trade/entitlement/check"` | 该样本存在才说明第 3 条口径可用 |

> 前两项在 T112/T114 的验证中已确认；第三项已用一次真实调用验证：`curl -X POST 'localhost:38091/rpc-api/trade/entitlement/check?userId=1001&action=SHARE'`
> 返回 HTTP 200 + `{"code":500,…}`，Prometheus 里出现 `uri="/rpc-api/trade/entitlement/check"` 的样本——
> 这正是「HTTP 200 掩盖判定失败」的现场，也是本条必须补 `trade.gate.error` 的原因。
