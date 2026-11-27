# 测试追踪矩阵

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-24  
> 关联需求：全部  
> 代码证据：`docs/design` 中全部需求 ID  
> 测试映射：本文件即需求到测试的权威映射

**覆盖范围**：本矩阵收录**有独立回归价值**的需求，不是 `docs/design` 全部编号的镜像。
截至 2026-11-24，设计文档定义 378 个编号，本矩阵覆盖 143 个；未覆盖的多是已由实现天然满足、
不必单独回归的细分约束，或尚未开工的界面缺口。**`AC-*` / `REQ-*` 不计入这两个数字**——
它们不在 `docs-check` 的前缀表里，引用它们既不会被校验存在性，也不会进入「未覆盖」统计。

`pnpm docs:check` 会把未覆盖项汇总成一条警告 —— **新增需求后请补矩阵，或确认它确实不需要独立回归**。
此前没有这条反向检查（只查「矩阵引用的 ID 存在」），六成编号从未进矩阵也无人发现。

## 1. 目的

将当前功能设计映射到已有测试和建议新增测试，防止“文档有设计但没有验证”。

状态：

- `已有`：当前仓库已有相关覆盖；
- `部分`：有单层测试，但缺真实链路；
- `缺失`：需要新增；
- `人工`：必须人工或环境验证。

## 2. 核心矩阵

| 需求 ID | 验收行为 | 当前覆盖 | 证据/建议位置 |
|---|---|---|---|
| PRD-001 | 菜单、manifest、部署开关取交集 | 已有/部分 | `module-registry.spec.ts` |
| PRD-006 | 同一模块在 PC/小程序/菜单使用规范 code | 已有/部分 | `manifests.spec.ts` + 运行库核对；小端到端菜单回归待补 |
| PRD-003 | 下架显示未开通而非 404 | 部分 | PC routing E2E |
| PRD-005 | 历史门类名称稳定 | 部分 | registry tests + archive E2E |
| PRD-Q-003 | 小程序占位菜单可见并显示“建设中”，不产生路由/404 | 部分 | miniapp i18n check + H5/微信 UI 回归 |
| AUTH-001 | admin/member API 和 Cookie 分离 | 部分 | 新增全栈 auth E2E |
| AUTH-002 | 双身份 Cookie 共存 | 已有/部分 | `multi-tab-auth.spec.ts` |
| AUTH-000 | 匿名会员默认关闭、旧会话清理、显式恢复 | 缺失 | member auth 集成 + miniapp/H5 E2E |
| WEB-001 | 普通环境默认关闭预览身份，E2E 显式开启 | 已有/部分 | `env.spec.ts` + E2E 启动冒烟 |
| AUTH-012 | 登录后继续 AI 且不丢数据 | 已有 | `ai-login-resume.spec.ts` |
| AUTH-031 | 请求租户等于会话租户 | 部分 | 新增真实 BFF tenant E2E |
| AUTH-030 | Host 解析、未匹配 Host、同 Host 双渠道 | 部分 | `BffAuthControllerTest` + `tenant-channel-auth.spec.ts`；真实 `*.hlw.test` Host 待补 |
| AUTH-032 | 管理/会员 BFF 分别使用 `ADMIN_WEB_HOST` / `MEMBER_WEB_HOST`，同 Host 双渠道不交叉授权 | 已有 | `BffAuthControllerTest` + `tenant-channel-auth.spec.ts` |
| AUTH-041/042 | 待分配会员权限 | 缺失 | gateway 集成 + E2E |
| AUTH-050/051 | 角色菜单 | 部分 | 管理后台/会员菜单集成 |
| AUTH-060 | CSRF、401、刷新单飞 | 已有/部分 | gateway/auth tests |
| AUTH-062 | 改密、停用撤销会话 | 部分 | security integration |
| WEB-002 | 菜单 null/空/未授权 | 已有/部分 | `module-registry.spec.ts` |
| WEB-HOME-002 | 频道卡随模块下架 | 部分 | manifest + E2E |
| WEB-LOGIN-003 | 点击 AI 后登录续跑 | 已有 | `ai-login-resume.spec.ts` |
| WEB-TAB-001/002 | 多标签盘面隔离 | 已有/部分 | `multi-tab-auth.spec.ts` + 盘面 E2E |
| WEB-RECORDS-001 | 排盘记录/我的档案 tab | 已有 | `account-records-merged.spec.ts` |
| WEB-RECORDS-004 | 批量 ZIP/XLSX | 部分 | API tests + full-stack export |
| DIV-010/011 | 五门路径和 path 覆盖 body | 已有/部分 | Pan controller tests |
| DIV-013/014 | cast envelope/null warnings | 部分 | `safe-value.spec`, pan API tests |
| DIV-020 | PC/小程序 golden/parity | 已有 | sidecar golden/parity |
| DIV-022 | 下架模块 cast/derive 拦截 | 部分 | PanModuleRegistry tests |
| BAZI-030/031 | 保存后回看使用快照 | 部分 | bazi archive/unit + E2E |
| BAZI-040/041 | 八字反查约束 | 已有 | pillar reverse tests/E2E |
| ZIWEI-003 | 流派口径 | 已有 | constants/derivation/horoscope tests |
| ZIWEI-021/022 | 运限派生不落库 | 已有/部分 | horoscope specs |
| LY-002/003 | 四种起卦和爻状态 | 已有/部分 | `liuyao/chart.spec.ts` |
| LY-030/031 | 历史与回看 | 部分 | full-stack history E2E |
| QM-010/011 | 奇门互斥归一化 | 已有 | `qimen/constants.spec.ts` |
| QM-020 | 九宫字段 | 部分 | sidecar golden + render E2E |
| DLR-005 | 大六壬流派 | 已有 | `daliuren/constants.spec.ts` |
| DLR-010–014 | 四课三传/天地盘 | 已有/部分 | golden/parity |
| AI-001/002 | admin/member AI 路由 | 已有/部分 | `skill-chat.spec.ts` + full-stack |
| AI-010–013 | session 和 owner | 已有 | controller owner + session tests |
| AI-030–033 | SSE 协议/错误 | 已有 | `skill-chat.spec.ts`, `chat-truncation.spec.ts` |
| AI-040–043 | 模型降级边界 | 已有 | `insight-chat.spec.ts` |
| AI-061 | 刷新不自动调用 | 已有 | `ai-refresh-no-rerun.spec.ts` |
| ARC-001–004 | 草稿、保存、上限 | 已有 | ArchiveService tests |
| ARC-010/011 | 草稿幂等和并发 | 已有 | lifecycle tests |
| ARC-030–032 | 标签/分组 | 已有/部分 | archive API tests |
| ARC-050–052 | AI 历史幂等和完整性 | 已有 | ArchiveServiceNoteTest |
| ARC-060–064 | 单份导出 | 已有 | document tests |
| ARC-070/071 | ZIP/管理导出 | 已有/部分 | export tests |
| ARC-080–082 | 会员/管理 XLSX 差异 | 部分 | ArchiveXlsxWriter tests |
| ARC-090–092 | 产物缓存/过期/越权 | 已有/部分 | DocumentArtifactServiceTest |
| DATA-100/101/102 | envelope、二进制、SSE | 部分 | `@hlw/http` tests + gateway tests |
| DATA-103 | 幂等 | 已有/部分 | service tests |
| UI-001/002 | 令牌三层、新增皮肤只改数据文件 | 部分 | `miniapp-theme`（硬编码色值守卫）；分层靠评审 |
| UI-004/005 | 品牌色不当正文色、品牌底文字用 `--app-on-brand` | 部分 | `miniapp-contrast` 间接覆盖；语义靠评审 |
| UI-011 | 盘面数字等宽对齐 | 缺失 | 五门结果页 `tabular-nums` 仅八字已有 |
| UI-020/021/022 | 正文/次要/弱化/按钮字对比度 | 已有 | `miniapp-contrast`（18 套皮肤 × 4 项，基线 11 项老债） |
| UI-024 | 深色主题声明 `color-scheme` | 部分 | PC 10/10 达标；小程序端 0，待补脚本 |
| UI-030/031/032/033/034 | 加载/空/错误/密集四态、破坏性确认、列表边界 | 部分 | `archive/index.vue` 为参考实现；无统一自动化 |
| UI-040 | 禁止禁用浏览器缩放 | 缺失 | `agent-miniapp/index.html` 当前违规 |
| UI-041/042/043 | 表单 label、图标按钮 aria、焦点可见 | 部分 | PC `accessibility.spec.ts`（axe，3 条路由）；小程序端 0 覆盖 |
| UI-044 | 尊重减少动效 | 部分 | PC 2 个组件有 `prefers-reduced-motion`（`chat-waiting`、`records`），其余动画未覆盖；小程序 0 |
| UI-045/046 | 禁止 `transition: all`、只动合成层属性 | 部分 | 小程序 0 违规；PC 2 处、运维后台 16 行 / 13 文件（均已排除 `.bak`） |
| UI-006/066 | 尺寸阶：新代码无半像素值，老代码不新增 | 已有 | `miniapp-scale`（小程序 131 处 / 22 文件，PC 279 处 / 56 文件，均入基线） |
| UI-060–065 | 装饰渐变、emoji 图标、彩虹图表、营销腔、全胶囊化 | 缺失 | 人工评审，见 ui-design-spec.md 第 10 节 |
| UI-070–075 | 新前端接入：令牌层、脚本注册、门禁、文档登记、首 PR 带基线 | 人工 | 接入清单逐项核对，见 ui-design-spec.md 第 13 节 |
| UI-080/086 | 像素快照、视觉决策与已批准截图 | 部分 | PC `visual.spec.ts`（3 个用例，nightly）；小程序 0 覆盖 |
| UI-081/082 | 几何断言九项、检测器自检 | 部分 | `miniapp-ziwei-layout`（PR 门禁，含 `--self-test`，41 次采样 0 问题）；其余四门与档案/聊天未推广 |
| UI-083 | 采样时机可重复（不等固定 sleep） | 已有 | `waitForStableChart`（等覆盖层消失 + 布局两帧稳定）；修前 96 条假阳性已清零 |
| UI-084 | 布局合理的可判定项（溢出/裁切/热区/对齐/断点） | 部分 | PC `auth-layout`、`channel-navigation`、`bazi-chart` 有；小程序仅紫微 |
| UI-085 | 渲染后对比度（非令牌值） | 部分 | `check-ziwei-layout.mjs` 边框对比度一处，未抽公共函数 |

### 2.1 60-billing（本期新增，已开工）

商业化域的需求与验收在 [60-billing/requirements.md](../../design/60-billing/requirements.md)，用例设计在 [60-billing/design.md](../../design/60-billing/design.md) 第 15.2 节（按验收组列出必测点与测试层），任务拆解在 [60-billing/tasks.md](../../design/60-billing/tasks.md)。

**2026-11-26 复核（本行取代 11-25 的结论）：代码已基本完成，先前记的七处「未覆盖 / 未实现」有六处已不成立。** 当前状态：

- `agent-cloud-mini/yudao-module-trade` 已建，模块测试 **701 条全绿**（`mvn -o -pl yudao-module-trade/yudao-module-trade-server -am test`；测试类 82 个）。pay 全模块 **206 条**（35 skipped 为既有）同时绿；
- 八个验收类已落地：`S2PlanAcceptanceTest`（5）、`S3OrderPayAcceptanceTest`（15）、`S3GrantLatencyAcceptanceTest`（2）、`S4PointsQuotaAcceptanceTest`（13）、`S5SubscriptionAcceptanceTest`（14）、`S6RefundAppealAcceptanceTest`（13）、`S7NoticeAcceptanceTest`（7）、`S8ReconcileRiskAcceptanceTest`（10）；
- 前端 `agent-hlw-web/apps/pc/src/modules/` 下五个模块齐全：`plans` / `checkout` / `points` / `membership` / **`orders`**（T83 已完成，不再是缺口）；
- PC 侧带 `@feature:billing.*` 的 e2e **39 条**（`billing.checkout` 13 = `checkout-consent` 5 + `checkout-wallet` 5 + `checkout-result` 3；`billing.membership` 12 = `membership-page` 7 + `wallet-records` 4 + `membership-login-resume` 1；`billing.orders` 6；`billing.points` 6；`billing.plans` 2）。E8 的用例在 `ai-login-resume.spec.ts`，走的是既有 `@feature:ai.*` 标签，不计入这 39；
- `agent-sys-web/e2e/` 四个运营页（`business-order` / `point-grant` / `reconcile` / `risk`）各有 Playwright 主路径用例。

本节按**验收组**收录，不按单条 `AC-*` 铺开——94 行会让矩阵从「有回归价值的清单」退化成编号镜像，与本文件第 10 行的定位冲突。逐条必测点见 design.md 15.2。

| 需求 ID | 验收行为 | 当前覆盖 | 证据/建议位置 |
|---|---|---|---|
| AC-A1–A11 | 套餐页呈现五类商品、对比维度完整、当前档位、多币种、调价只影响新单 | 已有 | 后端 `S2PlanAcceptanceTest`（A1/A2/A11、A3/A10、A4/A5、A6/A7、J1/J2 五组）；前端 `plans-page.spec.ts` 2 条（五档卡片 + 对比表 + 币种原地换价、顶层不可购买时给原因） |
| AC-B1–B7 | 余额三数并存、明细六要素、来源可区分、两类有效期、冻结单列、余额不足给差额与两个出口 | 已有 | `S4PointsQuotaAcceptanceTest.testAcB1B7_*` / `testAcB2_*`；`AppBalanceControllerTest`；`points-page.spec.ts` 6 条。**B6**：`TradeEntitlementApiImplTest` 2 条（差额句、`_000` 不带数字）+ `quota-shortfall.spec.ts` 4 条 + `gate-recovery.spec.ts` 4 条 + e2e `quota-shortfall.spec.ts` 3 条 + 真栈 `fullstack/quota-shortfall-real.spec.ts` 1 条；**B1 真栈**：`fullstack/entitlement-spec-real.spec.ts` 第 2 条（余额三数逐格等于 `GET /trade/balance`，免费档 `periodQuota=null` 渲染「—」） |
| AC-C1–C9 | 日重置、口径一致、扣减顺序、失败必退、额度耗尽不阻断读 | 已有（C4 除外） | `S4PointsQuotaAcceptanceTest`（日额度三句 + C2/C3/C5/C7）；C2 的前端出口 `points-page.spec.ts` 2 条（权益说明表逐行服务端文案 + `#3` 失败不拖垮余额）与真栈 `fullstack/entitlement-spec-real.spec.ts` 1 条（页面逐格等于服务端原文；`interruptPolicy.label` 实测随 `billing.interrupt.charge.enabled` 变化）。**C4 二次确认无触发条件**：种子数据里没有 `cost > 1` 的动作，见 design 4.4 |
| AC-D1–D7 | 订单号唯一、状态互斥、23h 关单、幂等、取消、双向追溯 | 已有 | `S3OrderPayAcceptanceTest`（D1～D6）；**D7 由 `S3GrantLatencyAcceptanceTest`（订单↔权益双向）+ `AppOrderControllerTest.testGetOrder_mapsDetailBlocks`（详情四块）+ `TradeEntitlementLogMapperTest`（一单五维一次取齐）覆盖**；迟到支付由 `S3OrderPayAcceptanceTest` 的 `status=30/20 后收到 succeeded` 用例覆盖；前端 `orders-page.spec.ts` 6 条 |
| AC-E1–E8 | 跳转次数、渠道确认才发权益、重试防重复、支付回原会话 | 已有 | `S3OrderPayAcceptanceTest`（E1/E2/E4/E5/E6）；**E3 由 `S3GrantLatencyAcceptanceTest.testAcE3_entitlementIsGrantedWithinTheLatencyBudget` 覆盖**（两端时间落库 + 60 秒上限）；**E7 由 `checkout-result.spec.ts` 的 `purchaseReturn` 用例覆盖**（回跳后消费 `sessionId` 并搬草稿、搬完即删）；**E8 由 `ai-login-resume.spec.ts` 覆盖**（登录后续跑原动作、盘面与输入不丢） |
| AC-F1–F11 | 生效、降级不伤内容、到期提示、关自动续费、升级顺延、退款终止 | 已有 | `S5SubscriptionAcceptanceTest`（14 条，含 BILL-025）；**F9 已实现并被两处断言**：`RefundServiceTest`（`cancel_reason=REFUND_TERMINATED`）与 `S6RefundAppealAcceptanceTest`（同断言 + 通知） |
| AC-G1–G5 | 会员中心一屏四要素、三查、开关、未登录回原页、支付后同步 | 已有 | `membership-page.spec.ts` 7 条（G1～G3、G5 四要素与乐观更新）+ `membership-login-resume.spec.ts`（**G4 专门用例：未登录访客访问 `/membership` → 登录 → 回原页而不是「已下线」**） |
| AC-H1–H5 | 申诉时限、政策勾选、未开通退回、回滚规则、争议冻结 | 已有 | `S6RefundAppealAcceptanceTest`（13 条，H1～H5 全覆盖，含三结论与不冻结）；H2 的下单侧在 `checkout-consent.spec.ts`（两个独立法定同意 + 年龄） |
| AC-I1–I8 | 四类通知 + 邮件、每日对账、运营四项能力、可追溯、指标可算 | 已有 | `S7NoticeAcceptanceTest`、`S8ReconcileRiskAcceptanceTest`、`TradeMetricsAssertionTest`；I8 的四项界面由 `agent-sys-web/e2e/` 四条（`business-order` / `point-grant` / `reconcile` / `risk`）+ 后端 `Admin*ControllerTest` 覆盖 |
| AC-J1–J5 | 含税标注、三份条款、自动续费披露、年龄、免责语 | 已有 | `checkout-consent.spec.ts` 5 条：J1（含税/未含税两种摘要）、J2（三份条款引用）、**J3（续费披露四行：每期金额 / 周期 / 首次扣费 / 取消入口可点）**、**J4（年龄独立于两项法定同意）**、终身档不披露续费 |
| AC-K1–K18 | 渠道准入、辖区、五态映射、幂等键、Webhook、税、换渠道只换适配层 | 部分 | `S3OrderPayAcceptanceTest`（K3/K7/K9/K11/K12/K16）、`SubscriptionStatusMapperTest`（K4/K5）、`checkout-wallet.spec.ts` + `wallet-records.spec.ts`（**K15：钱包按币种记账、每笔可追溯到订单**）、`membership-page.spec.ts`（K1）、**K2：`RegionResolverTest` + `PurchaseRegionGateTest` + `PlanQueryServiceTest.testGetPlanList_blockedRegionMakesAllUnpurchasable` + `OrderServiceTest`（新购拒/续费豁免）+ `StripeChannelClientTest`（取卡国），2026-11-27 真机复核见证据 §2.5**。**仍缺**：依赖真实渠道的条目（`BillingChannelClient` 无实现） |
| BILL-025–030 | 叠加升级、中断不扣、免费档可分享、拒付窗口、配置缓存、留痕归档 | 已有 | `S5SubscriptionAcceptanceTest`（025）、`S4PointsQuotaAcceptanceTest`（026/027）、`S8RiskTest`（028）、`BillingConfigCacheTest`（029）、`GateTraceArchiveJobTest`（030） |

**仍为「部分」的只剩一类，且有明确的阻塞来源**：K 组里依赖真实渠道的条目（`BillingChannelClient` 无实现，真实 Stripe 联调等 KYB）。K2 的 `REGION_BLOCKED` 接线已随 A6 定案完成（2026-11-27，判定依据为渠道下发的支付账户所在国）。**AC-C4 不是缺口而是无触发条件**：条文前提是「某动作消耗高于一次普通解读」，而 `trade_entitlement_template.cost` 目前只有 INSIGHT=1、其余四列为 0，确认框永远不会弹；造一条无人走的分支不如等真有高价动作时再补（理由写在 design 4.4）。`AC-*` / `REQ-*` 仍不受 `docs:check` 约束（不在前缀表里），理由见 [design/README.md](../../design/README.md) 第 6.1 节。

**「部分」只剩渠道相关两条，且已登记为待确认事项，不会让第 7 节的完成标准意外变红。**

## 3. 必补的全栈 E2E

现有 Playwright 大量覆盖 UI 和网络 Mock，不能替代真实网关。新增：

1. `admin-login-menu.fullstack.spec.ts`
2. `admin-ai.fullstack.spec.ts`
3. `member-ai-archive.fullstack.spec.ts`
4. `tenant-isolation.fullstack.spec.ts`
5. `pending-member.fullstack.spec.ts`
6. `archive-export.fullstack.spec.ts`
7. `five-modules-smoke.fullstack.spec.ts`
8. `token-expiry-recovery.fullstack.spec.ts`

## 4. 必补的集成测试

- 菜单 `children=null` 经网关后前端不白屏；
- HTTP 200 + code401 的前后端行为；
- admin AI 使用 admin Cookie；
- member AI 使用 member Cookie；
- 请求 tenant-id 与会话不一致；
- 角色套餐同步；
- 档案 SQL/唯一索引/逻辑删除；
- MinIO artifact 下载和过期；
- Refresh Token Family 重放。

## 5. 必补的单元测试

- 所有列表 API 的 null/非数组元素；
- 本地缓存版本和结构损坏；
- 登录渠道数组异常；
- SSE 预检 JSON 错误；
- 页面 widget 与模块上下架；
- 紫微日期格式；
- 奇门非法组合；
- 八字时区和回看优先级。

## 6. 发布证据

发布候选必须归档：

- 构建命令和结果；
- 测试命令和结果；
- Playwright Trace；
- 版本号和制品 SHA-256；
- 数据库迁移执行记录；
- staging P0 冒烟截图/日志；
- 实际 AI 请求 Trace ID；
- 回滚版本和演练结果。

## 7. 测试完成标准

- 所有 P0 行状态不为“缺失”；
- “部分”只能是已有 UI 测试且已有对应真实链路测试；
- 任何本轮缺陷都有回归位置；
- AI、档案和导出至少完成一次真实模型和真实 MinIO 验证；
- 测试失败不是通过增大重试次数掩盖。
