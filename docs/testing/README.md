# 测试验证体系

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-12  
> 关联需求：全部  
> 代码证据：各工程测试目录与 `scripts/quality`  
> 测试映射：本目录全部测试文档

本目录是项目测试和发布验证的唯一入口。目标是证明真实用户任务可完成、可重复、可观测、可回滚，而不是只证明接口或页面“看起来成功”。

功能规则以 [功能设计基线](../design/README.md) 为准；本目录只描述如何验证，不复制完整业务设计。发生冲突时，先按 [文档维护规则](../design/90-governance/documentation-maintenance.md) 处理。

## 1. 目录职责

| 目录 | 中文职责 | 主要内容 |
|---|---|---|
| `00-strategy` | 测试策略 | 风险、优先级、质量目标和取舍 |
| `10-architecture` | 测试分层 | 单元、契约、集成、E2E、生产验证边界 |
| `20-environments-and-data` | 环境和数据 | 环境差异、QA 身份、fixture、清理规则 |
| `30-suites` | 测试套件 | 按用户任务组织的测试场景和用例规范 |
| `40-automation` | 自动化 | 脚本位置、命令、标签、Mock 和稳定性规则 |
| `50-release-gates` | 发布门禁 | PR、Merge、Nightly、发布候选的准入条件 |
| `60-observability` | 生产验证 | 指标、告警、发布后检查 |
| `70-evidence` | 测试证据 | Trace、报告、截图和发布摘要的保存政策 |
| `90-retros` | 缺陷复盘 | 逃逸缺陷、根因和“一缺陷一回归” |
| `99-traceability` | 追踪矩阵 | 需求 ID、测试、代码和门禁的对应关系 |

目录中的 `README.md` 只说明职责和文件索引。详细规则放在对应实质文档中，避免总入口和子文档各维护一份。

## 2. 权威关系

```text
代码、数据库迁移、OpenAPI/类型定义
> docs/design 当前功能基线
> docs/testing 测试与发布要求
> 历史评审、测试报告和实施记录
```

- 业务“应该怎样工作”查 `docs/design`。
- 测试“如何证明”查本目录。
- 真实命令和断言以测试代码为准。
- 一次发布的结果只写入 `70-evidence/releases`，不回写历史结果。

## 3. 必须长期坚持的原则

1. 以降级到真实用户任务为验收单位，不以单个接口返回 200 为完成。
2. 单元、契约、集成、E2E 和生产验证各司其职，任何一层都不能替代其他层。
3. 登录、租户、菜单授权、数据归属、AI/SSE、文件下载和数据库迁移不能只靠 Mock 自证。
4. 每个 P0/P1 缺陷必须有能复现问题的自动化回归；同类模块必须一起排查。
5. 测试必须能在干净环境重复执行，不依赖个人 Cookie、旧构建、旧缓存或执行顺序。
6. 测试通过后仍要检查真实浏览器、真实网关、真实身份和真实租户。
7. AI 测试断言协议、结构、必须章节和恢复行为，不断言真实模型逐字输出。
8. 预览身份只用于 E2E/UI 调试，不能作为全栈验收证据。
9. 真实 Host 测试使用 `*.hlw.test` 和浏览器 DNS 映射，不依赖修改操作系统 hosts；Node 请求上下文不能替代浏览器真实 Host 证据。

风险分级和覆盖取舍见 [质量策略](00-strategy/quality-strategy.md)。

## 4. 测试层次

| 层次 | 主要证明 |
|---|---|
| 静态检查与构建 | 类型、语法、边界、配置和制品可生成 |
| 单元测试 | 纯规则、算法、状态机和异常分支 |
| 契约测试 | API envelope、字段、错误码和 SSE 协议 |
| 集成测试 | 网关、BFF、数据库、Redis、租户和微服务协同 |
| 全栈 E2E | 真实身份、租户、后端和浏览器中的用户任务 |
| 生产验证 | 发布后真实流量、指标、告警和 Trace |

层级边界和 Mock 规则见 [测试分层架构](10-architecture/test-layers.md)。

## 5. 更新流程

```text
代码或产品行为变化
→ 更新受影响的功能设计
→ 修改或新增自动化测试
→ 更新需求测试映射
→ 更新环境、门禁或证据（如受影响）
→ 执行 pnpm docs:check
→ 责任域评审并合并
```

只有 PR 格式调整时不需要更新全部文档。测试失败、缺陷复现和历史证据都必须追加记录，不能通过改写旧报告制造“从未失败”的结果。

## 6. 日常命令

文档结构检查：

```powershell
pnpm docs:check
```

各项目完整测试命令、标签和运行顺序见 [自动化测试维护规范](40-automation/automation-rules.md)。发布前必须使用 [发布门禁](50-release-gates/release-gates.md) 中的候选版本流程。

只测试某个模块或功能时，先查看计划，再从快速测试逐级扩大：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi -PlanOnly
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi -FastTestsOnly
```

完整选择器、模块清单、后端专项、全栈 E2E 和人工介入规则见
[按模块或功能定向测试](40-automation/automation-rules.md#按模块或功能定向测试)。

## 7. 测试完成定义

一个功能只有同时满足以下条件才算完成：

- 设计文档描述当前真实行为；
- 正常、空数据、错误、超时、取消和恢复路径有验收标准；
- P0/P1 用户任务有自动或明确的人工验证；
- 相关测试进入 PR、Merge、Nightly 或发布门禁；
- 需求到测试的映射已更新；
- 测试证据可追踪；
- 同类模块已排查；
- 发布后可通过指标、日志和 Trace 定位问题；
- 必要时可通过开关、降级或回滚控制风险。

## 8. 文档索引

| 文档 | 用途 |
|---|---|
| [00-strategy/quality-strategy.md](00-strategy/quality-strategy.md) | 质量目标、风险分级和测试取舍 |
| [10-architecture/test-layers.md](10-architecture/test-layers.md) | 单元、契约、集成和 E2E 分层 |
| [20-environments-and-data/environments-and-data.md](20-environments-and-data/environments-and-data.md) | 环境、QA 身份、fixture 和数据清理 |
| [30-suites/core-suites.md](30-suites/core-suites.md) | 身份、菜单、五门、AI、档案和客户端测试套件 |
| [40-automation/automation-rules.md](40-automation/automation-rules.md) | 测试命令、标签、fake provider 和 Flaky 规范 |
| [40-automation/change-impact-gating.md](40-automation/change-impact-gating.md) | 需求、代码变更到受影响功能和测试门禁的自动纳入口径 |
| [40-automation/web-quality-gates.md](40-automation/web-quality-gates.md) | 生产制品全栈、统一运行守卫、清单、视觉、无障碍和稳定性门禁 |
| [40-automation/business-repository-dispatch.yml](40-automation/business-repository-dispatch.yml) | 业务仓库变更触发集成仓库门禁的通知工作流模板 |
| [50-release-gates/release-gates.md](50-release-gates/release-gates.md) | PR、Merge、Nightly 和发布候选门禁 |
| [60-observability/production-verification.md](60-observability/production-verification.md) | 发布后验证、指标和告警 |
| [70-evidence/evidence-policy.md](70-evidence/evidence-policy.md) | Trace、报告、截图和保留周期 |
| [90-retros/defect-learning.md](90-retros/defect-learning.md) | 缺陷复盘和“一缺陷一回归” |
| [90-retros/2026-11-25-ai-single-turn-execution.md](90-retros/2026-11-25-ai-single-turn-execution.md) | AI 单轮长时执行的复盘与分批对策 |
| [99-traceability/requirement-test-map.md](99-traceability/requirement-test-map.md) | 需求 ID 到测试、代码和门禁的映射 |
| [100-catalog/test-catalog-governance.md](100-catalog/test-catalog-governance.md) | 功能、动作、影响映射和自动选择规则 |

最近全量测试复盘：

- [2026-11-10 全量自动测试复盘](70-evidence/releases/2026-11-10-full-nightly-retrospective.md)
- [2026-11-11 邮件/短信模板业务用途路由验证](70-evidence/releases/2026-11-11-template-usage-routing.md)
- [2026-11-11 测试体系加固记录](70-evidence/releases/2026-11-11-test-framework-hardening.md)
- [2026-11-13 会员密码管理验证记录](70-evidence/releases/2026-11-13-member-password-management.md)
- [2026-11-27 无真实 Stripe 账号下的计费主链路联调](70-evidence/releases/2026-11-27-stripe-simulation.md)
