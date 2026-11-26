# 质量脚本

本目录存放跨工程的轻量质量检查脚本。

| 文件 | 用途 |
|---|---|
| `docs-check.mjs` | 检查 `docs/design`、`docs/testing` 的链接、元数据、索引、需求 ID 和代码证据路径 |
| `test-catalog-check.mjs` | 校验功能、动作、影响映射、人工场景和 E2E 功能标签的一致性 |
| `test-coverage.mjs` | 生成功能、动作、API、数据表、路由与测试证据的覆盖和缺口报告 |
| `test-all.ps1` | 统一执行 `pr`、`merge`、`nightly` 三档门禁，并生成环境快照、步骤日志和 `summary.json` |
| `test-run-index.ps1` | 扫描历史 `summary.json`，生成 JSON 和 Markdown 运行索引 |
| `e2e-data.ps1` | 创建或清理隔离的全栈 QA 租户、管理员、会员、角色、凭据和 Host 渠道 |
| `test-feature.ps1` | 按功能、路由或变更路径选择测试，并在人工场景执行前检查用户前置条件 |
| `change-impact.mjs` | 分析变更文件、需求和代码影响，生成测试计划、缺口和待确认测试骨架 |
| `test-change.ps1` | 根据当前变更自动选择功能测试，并默认要求受影响功能存在测试变更 |
| `inventory.mjs` | 生成并检查路由、前端/后端 API 和菜单模块清单 |
| `test-framework-check.ps1` | 自检测试目录、功能选择、人工门禁、覆盖报告和失败后继续执行 |
| `load-test.ps1` | 计费域压测（PowerShell + Runspace）。**只适合 1~5 并发**：每 worker 一个 runspace、每请求 `ConvertFrom-Json`，10 并发即饱和，测到的是 PowerShell 不是服务端 |
| `load-test-lean.py` | 同上的精简客户端（`http.client`，长连接复用、不解析 body）。**10 并发以上必须用这个**，否则 P99 里混进客户端排队 |

执行：

```powershell
pnpm docs:check
pnpm quality:catalog
pnpm quality:coverage
pnpm quality:impact
pnpm test:pr
pnpm test:merge
pnpm test:nightly
pnpm test:changed
pnpm test:index
pnpm e2e:seed
pnpm e2e:cleanup
```

查看 Nightly 固定步骤：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -ListSteps
```

定向重跑：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -OnlyStep sidecar-verify
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile merge -FromStep fullstack-e2e
pwsh -NoProfile -File scripts/quality/test-framework-check.ps1
```

功能级测试默认先运行功能登记的 Vitest 快速回归，再运行 Maven/JUnit 后端测试，
最后运行带 `@feature:` 标签的真实全栈 E2E：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive -SkipFastTests
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature auth.email-code -BackendTestsOnly
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature auth.email-code -SkipBackendTests
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature divination.sidecar -NightlyTestsOnly
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature divination.sidecar -IncludeNightly
```

脚本失败时退出码为 `1`，可直接用于本地自检和 CI。测试证据写入
`artifacts/test-runs/<时间>-<档位>/`。CI 可通过 `AGENT_MAVEN_CMD` 指定 Maven
可执行文件；本地不设置时沿用项目约定的 Maven 路径。

后续新增脚本必须保持无交互、可在干净环境重复运行，并避免依赖个人浏览器状态或本机绝对路径。
