# 当前功能设计基线

> 建立日期：2026-11-10
>
> 适用范围：`agent-model` 当前仓库中的产品专属功能。
>
> 文档性质：从当前代码、运行配置和实际数据库结构重新整理的可测试功能设计，不替代历史评审与实施记录。

## 0. 当前暂停的身份能力

匿名会员和预览身份的实现均保留，但普通使用暂停：

| 能力 | 当前状态 | 用户影响 | 恢复条件 |
|---|---|---|---|
| 匿名会员 | 暂停，默认 `false` | 未登录仍可纯前端排盘；档案和 AI 等写操作要求登录 | 产品确认并显式设置 `MEMBER_ANONYMOUS_ENABLED=true`，完成全链路回归 |
| 预览身份 | 暂停，默认 `false` | 普通开发、staging、生产进入真实登录流程 | 仅 E2E 或无后端 UI 调试显式设置 `VITE_PREVIEW_IDENTITY_ENABLED=true` |

功能正文见 [身份、认证、租户与权限](10-capabilities/identity-auth-tenant-permissions.md)，验证要求见 [测试验证体系](../testing/README.md)。

## 1. 为什么新建这套文档

旧文档数量多、价值高，但同时包含产品设想、历史评审、实施记录、问题复盘和已失效方案。新人很难仅凭旧文档判断“今天线上到底怎样工作”。

本目录采用以下原则：

1. **代码是当前行为的第一事实源。**
2. **运行配置决定部署后的开关和入口。**
3. **实际数据库结构决定当前持久化模型。**
4. **旧文档只用于补充设计意图、历史原因和被否决方案。**
5. **代码与旧文档冲突时，不直接认定谁对；进入 `90-governance/ambiguities.md`。**
6. **每个 P0/P1 行为必须能映射到验收标准和测试追踪矩阵。**

## 2. 权威顺序

发生冲突时按以下顺序核对：

```text
当前运行代码与前端/后端路由
> 当前部署配置和数据库实际结构
> OpenAPI、类型定义和数据库迁移脚本
> 本目录当前功能设计基线
> ADR 和模块详细设计
> 历史评审稿、实施记录和测试报告
> PRD、聊天记录和截图
```

本目录描述的是“当前实现承诺的行为”，不是产品未来规划。未来需求必须通过变更记录和 ADR 更新，不能直接混入当前流程。

## 3. 文档边界

本目录重点覆盖：

- PC 门户 `agent-hlw-web`；
- 小程序/H5 `agent-miniapp`；
- 业务后端 `agent-cloud-mini` 中的 miniapp、member、system、gateway 产品专属能力；
- Agent 平台 `agent-platform` 与平台控制台 `agent-ai-web`；
- 管理后台 `agent-sys-web` 中与菜单、租户、会员、安全、档案相关的功能；
- 五个术数模块；
- AI 解读、档案、导出、偏好、身份和租户。

以下内容不在这里重复定义：

- yudao 上游标准 CRUD 的全部字段和通用组件；
- Spring、Vue、MyBatis-Plus 等框架自身文档；
- 历史竞品分析；
- 具体算法推导全文，只在模块文档中定义输入、输出、口径和验收边界。

## 4. 目录结构与含义

| 目录 | 中文含义 | 放什么 | 不放什么 |
|---|---|---|---|
| `00-product` | 产品定义 | 范围、角色、用户旅程、非功能目标 | 页面实现、算法和测试命令 |
| `10-capabilities` | 横切功能能力 | 认证、租户、菜单、AI、档案、偏好 | 某一门算法、单个页面排版 |
| `20-surfaces` | 用户界面入口 | PC、小程序、管理后台、Agent 控制台 | 重新定义底层业务规则 |
| `30-domains` | 术数业务领域 | 五门输入、口径、输出和领域验收 | Cookie、后台配置和测试环境 |
| `40-contracts` | 接口与数据契约 | API、表结构、字段、错误码、幂等 | 产品动机和界面交互 |
| `50-ui` | 前端界面设计规范 | 令牌分层、排版、对比度、状态、无障碍、禁止项 | 具体页面功能与路由 |
| `90-governance` | 设计治理 | 歧义、待确认、废弃和权威规则 | 当前功能正文副本 |

每个子目录都有独立 `README.md`，说明文件职责、边界和维护方式。

## 5. 文档索引

| 文档 | 内容 |
|---|---|
| [00-product/scope-and-navigation.md](00-product/scope-and-navigation.md) | 当前产品能力、用户角色、菜单和占位模块 |
| [10-capabilities/identity-auth-tenant-permissions.md](10-capabilities/identity-auth-tenant-permissions.md) | admin/member、登录、Cookie、租户、会员账户、角色权限 |
| [10-capabilities/ai-insight-sse.md](10-capabilities/ai-insight-sse.md) | session、sections、SSE、模型降级、精读和恢复 |
| [10-capabilities/archive-export.md](10-capabilities/archive-export.md) | 草稿/已保存、历史解读、分组标签和 Word/PDF/ZIP/XLSX |
| [20-surfaces/web/portal.md](20-surfaces/web/portal.md) | PC 首页、登录、五门、账户、记录和设置 |
| [20-surfaces/web/home-blocks-redesign.md](20-surfaces/web/home-blocks-redesign.md) | 首页区块、门户壳和页脚的可配置设计 |
| [20-surfaces/miniapp/miniapp-h5.md](20-surfaces/miniapp/miniapp-h5.md) | 小程序/H5 页面、菜单、登录和移动端用户任务 |
| [20-surfaces/admin/admin-console.md](20-surfaces/admin/admin-console.md) | 菜单、用户、会员、租户、安全和档案管理 |
| [20-surfaces/agent-console/agent-console.md](20-surfaces/agent-console/agent-console.md) | Agent、模型、技能、知识库、会话和日志 |
| [30-domains/common.md](30-domains/common.md) | 五门共用请求、响应、上下架和档案规则 |
| [30-domains/bazi.md](30-domains/bazi.md) | 八字 |
| [30-domains/ziwei.md](30-domains/ziwei.md) | 紫微斗数 |
| [30-domains/liuyao.md](30-domains/liuyao.md) | 六爻 |
| [30-domains/qimen.md](30-domains/qimen.md) | 奇门遁甲 |
| [30-domains/daliuren.md](30-domains/daliuren.md) | 大六壬 |
| [40-contracts/data-and-api.md](40-contracts/data-and-api.md) | 核心表、API 和通用契约 |
| [40-contracts/database-relationships.md](40-contracts/database-relationships.md) | 两个数据库的完整业务表关系、关联字段和跨库数据地图 |
| [50-ui/ui-design-spec.md](50-ui/ui-design-spec.md) | 令牌分层、排版、对比度、状态设计、无障碍与禁止项 |
| [90-governance/ambiguities.md](90-governance/ambiguities.md) | 冲突和待确认事项 |
| [90-governance/documentation-maintenance.md](90-governance/documentation-maintenance.md) | 文档责任、状态、更新触发和自动检查 |

测试验证不在本目录，入口见 [../testing/README.md](../testing/README.md)。需求到测试的映射见 [../testing/99-traceability/requirement-test-map.md](../testing/99-traceability/requirement-test-map.md)。

## 6. 需求编号

每份文档内使用稳定编号：

| 前缀 | 领域 |
|---|---|
| `PRD-` | 产品范围和导航 |
| `AUTH-` | 身份、认证、租户与权限 |
| `WEB-` | PC 门户 |
| `MP-` | 小程序/H5 |
| `ADM-` | 管理后台 |
| `AGT-` | Agent 平台 |
| `DIV-` | 术数模块通用能力 |
| `BAZI-` | 八字 |
| `ZIWEI-` | 紫微 |
| `LY-` | 六爻 |
| `QM-` | 奇门 |
| `DLR-` | 大六壬 |
| `AI-` | AI 解读 |
| `ARC-` | 档案与导出 |
| `DATA-` | 数据和 API |
| `UI-` | 界面约束（令牌、排版、状态、无障碍、布局判定） |

编号一旦被测试引用，不随文案排序改变。

`UI-` 前缀由 [50-ui/ui-design-spec.md](50-ui/ui-design-spec.md) 独占使用，编号段划分见该文第 1 节。其他文档引用 UI 编号时只引用、不新开。

## 7. 每份功能设计的必填内容

- 目标和非目标；
- 用户身份、租户和权限前置；
- 页面、路由或 API 入口；
- 功能流程；
- 加载、空、错误、无权限、超限、成功等状态；
- 输入、输出和持久化；
- 失败恢复；
- 可执行验收标准；
- 代码证据；
- 与旧文档的冲突或待确认项。

## 8. 文档维护规则

完整规则见 [文档维护规则](90-governance/documentation-maintenance.md)。最低要求：

1. 实质文档必须记录状态、责任域、最后核对日期、关联需求、代码证据和测试映射。
2. 只更新受变更影响的权威文档，不在多篇文档复制同一规则。
3. 需求编号保持稳定，测试追踪矩阵引用对应 ID。
4. 历史文档和发布证据不删除、不改写；过期文档标记替代关系。
5. 每次提交相关文档变更时执行 `pnpm docs:check`。

## 9. 当前代码快照约束

本基线建立时重点核对了：

- `agent-hlw-web/apps/pc/src/modules/*/manifest.ts`
- `agent-hlw-web/apps/pc/src/session.ts`、`auth/`、`ai/`、`archive/`
- `agent-miniapp/src/pages.json`、`static/config.json`、各业务页面和工具
- `agent-cloud-mini/yudao-gateway` 的 BFF 过滤器
- `agent-cloud-mini/yudao-module-miniapp` 的 app/admin controllers
- `agent-cloud-mini/yudao-module-member` 和 `system` 的登录、租户、菜单、会员 API
- `agent-platform/agent-api` 的开放对话、Agent、模型、技能、知识和文件接口
- `agent-ai-web/src/router/index.ts`
- `agent-sys-web/src/views` 中的产品专属页面
- `agent-sys` 数据库中的 `system_menu`、身份表、档案和导出表

代码变更后必须重新核对，不能把本文件当作永久不变的实现证明。
