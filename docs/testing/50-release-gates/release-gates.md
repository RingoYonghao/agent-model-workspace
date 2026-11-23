# 发布门禁

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-22  
> 关联需求：发布准入  
> 代码证据：CI 工作流与质量脚本  
> 测试映射：PR、Merge、Nightly、Release Candidate

## PR Gate

目标 5–10 分钟。**实际步骤以 `scripts/quality/test-all.ps1` 的 `$prSteps` 为准**，本节只解释取舍：

- 门禁自检：`test-framework-check`（验证「改一个文件会选对测试」这套机制本身没坏）；
- 文档结构检查：`pnpm docs:check`；
- 测试目录、影响面、覆盖率、清单四项元检查；
- Lint、类型、单元测试（PC 门户 + 小程序 + 后端模块）；
- 界面守卫：主题、对比度、尺寸阶、提示词单一真源、i18n、模板；
- 小程序 H5 构建，以及依赖该产物的紫微盘面几何体检。

**不包含**：契约测试（`contracts:check`）、PC 前端完整构建、全栈 E2E、数据库迁移检查。
契约测试暂不可用 —— `agent-hlw-web/package.json` 里 `contracts:check` 存在，但
`packages/contracts/src/manual/*` 仍是手写契约，等后端 `v3/api-docs` 可订阅后才能启用；
CI 里那行也是注释状态。**不要把本节当契约测试已生效的证据。**

## Merge Gate

目标 15–20 分钟：

- 干净依赖；
- 完整后端 reactor；
- 真实网关/BFF 集成；
- P0 全栈 E2E；
- 同一测试 Host 的 `ADMIN_WEB_HOST` 与 `MEMBER_WEB_HOST` 渠道矩阵；
- 管理端/会员端认证方式门禁不得交叉授权；
- 数据库迁移检查。
- 需求追踪矩阵是否随 P0/P1 变更更新；
- **PC 前端完整构建**（`hlw-web-build`，不在 PR 档 —— 构建产物体积与耗时不适合 5–10 分钟档）。

## Nightly

- 五门全链路；
- 多身份和多租户；
- 真实浏览器 DNS 映射的 `*.hlw.test` Host 矩阵；
- 未知 Host、待分配 Host、同 Host 双渠道；
- Token、MFA 和撤权；
- fake LLM 故障；
- 真实模型冒烟；
- 档案和导出；
- 小程序构建；
- Sidecar golden/parity。

失败后允许使用 `-OnlyStep` 或 `-FromStep` 定向复验，但它只证明相关步骤恢复，
不能替代同一代码状态下的完整 Nightly。发布结论必须引用完整档位或明确记录未重跑的步骤。

## Release Candidate

必须：

- 使用同一 Commit 的所有制品；
- staging 全栈冒烟；
- 版本和 SHA-256 核对；
- 回滚演练；
- 监控和告警可用；
- 保存发布验证摘要。

## 发布后

- 5–15 分钟内完成首页、登录、菜单、排盘、受控 AI、档案和导出冒烟；
- 核对实际运行版本与候选制品；
- 检查错误率、401/403/429、SSE 中断和导出积压；
- 发现问题时优先关闭开关或回滚，不在生产直接试修。

## 停止发布

- P0 失败；
- 身份或租户串用；
- 运行版本与候选制品不一致；
- 迁移不可回滚；
- 测试通过但真实浏览器失败；
- 通过删除断言或 Mock 核心链路“变绿”。
