# 自动化测试维护规范

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-12  
> 关联需求：全部自动化测试  
> 代码证据：各工程测试目录与 `scripts/quality`  
> 测试映射：自动化执行入口

## 1. 脚本位置

- PC 单测：与源码同目录 `*.spec.ts`；
- PC E2E：`agent-hlw-web/apps/pc/e2e`；
- 全栈 E2E：`agent-hlw-web/apps/pc/e2e/fullstack`；
- 后端：`src/test/java`；
- Sidecar：`agent-miniapp/scripts`；
- 环境与质量脚本：`scripts/quality`。

## 2. 可执行命令

### 统一执行入口

根目录提供三个统一档位：

```powershell
pnpm test:pr
pnpm test:merge
pnpm test:nightly
pnpm quality:impact
pnpm quality:inventory
pnpm test:changed
```

`pr`、`merge`、`nightly` 不是三套测试代码，而是同一测试资产按风险和耗时划分的三个执行档位：

- `pr`：Pull Request 提交门禁。目标是几分钟内发现语法、类型、Lint、单元和构建问题。
- `merge`：合并门禁。增加完整后端 reactor、真实网关/BFF、真实数据库和全栈 E2E。
- `nightly`：夜间完整验证。在合并门禁上增加真实 LLM、微信小程序构建、Sidecar golden/parity 和其余控制台验证。

合并门禁的后端部分必须先停止本机后端并执行 `clean test`，再重新打包和恢复服务。增量 `target` 会混入旧 JDK、旧依赖生成的类，可能造成源码正确但测试出现 `Unresolved compilation problem` 的假失败；同时 Windows 会锁定正在运行的 JAR，使 `clean` 无法删除。脚本因此会自动记录测试前运行的服务，并在结束后恢复原服务集合及全栈测试必需服务。

### 定向重跑

查看某档位的固定步骤顺序：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -ListSteps
```

只执行一个或多个步骤：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -OnlyStep sidecar-verify
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -OnlyStep sidecar-verify,admin-web-lint
```

从某一步开始执行该档位后续步骤：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile merge -FromStep fullstack-e2e
```

兼容别名：

- `fullstack-e2e` → `fullstack-e2e-deterministic`；
- `real-llm` → `fullstack-e2e-with-real-llm`。

`OnlyStep` 和 `FromStep` 不能同时使用。全栈 E2E 会自动补齐后端、前端和 QA 数据；
自动补齐的步骤在 `summary.json` 中标记 `dependency: true`，手工选择的实际步骤记录在
`selectedSteps`。定向重跑适合失败恢复和专项验证，不能替代同版本完整 Nightly。

变更影响分析会读取需求映射、路径映射、测试标签以及功能登记的 API、表和路由。
`test:changed` 默认要求每个受影响功能都有测试文件变更；无行为变化的重构必须提供
审批声明。详细规则见 [change-impact-gating.md](change-impact-gating.md)。

### 按模块或功能定向测试

日常开发不要直接运行完整 Nightly。先选择最小测试范围，逐级扩大：

```text
PlanOnly
→ FastTestsOnly
→ BackendTestsOnly
→ 完整模块/功能
→ Merge 或 Nightly
```

查看功能、人工场景和当前可用模块：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -List
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -ListManual
Get-ChildItem agent-hlw-web/apps/pc/src/modules -Directory |
  Where-Object { Test-Path (Join-Path $_.FullName 'manifest.ts') } |
  Select-Object -ExpandProperty Name
```

`-Module` 只适用于 `agent-hlw-web/apps/pc/src/modules` 下存在 `manifest.ts` 的模块。
当前包括 `account`、`bazi`、`daliuren`、`home`、`liuyao`、`qimen`、`settings`、
`ziwei`。`archive` 是功能而不是源模块，必须使用 `-Feature archive`。

先查看执行计划，不运行测试：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi -PlanOnly
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive -PlanOnly
```

只运行登记的前端快速单测，不启动后端和浏览器：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi -FastTestsOnly
```

只运行功能登记的后端测试：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature auth.email-code `
  -BackendTestsOnly
```

运行模块或功能的完整确定性链路。完整链路按“快速测试 → 后端测试 → 全栈 E2E”执行，
并自动补齐服务、QA 数据和清理步骤：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive
```

只查看某个路由关联的功能：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Route /account/records -PlanOnly
```

路由可能同时归多个功能所有。例如 `/bazi` 会匹配八字、认证、门户和 AI 等多个功能；
只测八字源模块时应使用 `-Module bazi` 或 `-Feature bazi.core`，不要用宽泛路由代替模块。

根据改动文件自动映射：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -ChangedPath agent-hlw-web/apps/pc/src/modules/bazi/ui/pages/index.vue `
  -PlanOnly
```

人工介入场景必须先预检，再取得用户批准和资料：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature auth.email-code `
  -IncludeManual `
  -PreflightOnly
```

一次性验证码等运行时信息不能在测试前写入输入文件；只能在实际发送后由测试暂停并向用户
请求。真实邮件、短信、真实 LLM、OAuth、支付等场景不得因普通自动化失败而自动启用。

定向测试产物写入：

```text
artifacts/test-feature/<时间>-fast-tests/
artifacts/test-feature/<时间>-backend-tests/
artifacts/test-feature/<时间>-nightly-tests/
```

在 Codex 或其他智能代理中执行时：

- 默认先运行 `-PlanOnly`；
- 日常修改优先 `-FastTestsOnly`，必要时再运行 `BackendTestsOnly`；
- 只有涉及真实页面、身份、租户、BFF 或数据库时才运行完整模块；
- 完整 Nightly 交给 CI 或明确的后台任务，模型只读取 `summary.json`；
- 不把 300 KB 以上的 Maven、Vite 和 Playwright 全量输出直接送入模型上下文；
- 定向测试必须如实报告范围，不能表述为“完整 Nightly 已通过”。

常用目标与执行方式：

| 目标 | 推荐入口 |
|---|---|
| 查看功能、动作、人工场景 | `test-feature.ps1 -List` / `-ListManual` |
| 看某个模块将运行什么 | `test-feature.ps1 -Module <name> -PlanOnly` |
| 日常快速单测 | `test-feature.ps1 -Module <name> -FastTestsOnly` |
| 后端接口/服务专项 | `test-feature.ps1 -Feature <feature> -BackendTestsOnly` |
| 模块完整确定性链路 | `test-feature.ps1 -Module <name>` |
| 功能完整确定性链路 | `test-feature.ps1 -Feature <feature>` |
| 按路由定位功能 | `test-feature.ps1 -Route <path> -PlanOnly` |
| 按变更文件定位功能 | `test-feature.ps1 -ChangedPath <path> -PlanOnly` |
| 单个总门禁步骤 | `test-all.ps1 -Profile <profile> -OnlyStep <step>` |
| PC 预览 E2E | `pnpm --filter @hlw/pc e2e` |
| 真实 BFF/数据库全栈 E2E | `pnpm --filter @hlw/pc e2e:fullstack` |
| 生产构建全栈 E2E | `pnpm --filter @hlw/pc e2e:fullstack:prod` |
| 视觉、axe、soak | `pnpm --filter @hlw/pc e2e:quality` |
| PR/Merge/Nightly | `pnpm test:pr` / `pnpm test:merge` / `pnpm test:nightly` |
| 人工真实邮件/短信/LLM | `-IncludeManual -PreflightOnly`，批准后再执行 |

生产制品全栈、统一运行守卫、路由/API/菜单清单、视觉回归、无障碍和稳定性测试见
[web-quality-gates.md](web-quality-gates.md)。

每次执行生成：

```text
artifacts/test-runs/<时间>-<档位>/
  environment.json
  summary.json
  *.log
  playwright-test-results/
```

每次运行结束后会自动刷新跨运行索引：

```text
artifacts/test-runs/index.json
artifacts/test-runs/index.md
```

索引包含运行时间、档位、状态、耗时、失败步骤、选择方式和摘要入口。也可以手工
重新生成：

```powershell
pnpm test:index
```

E2E 是 End-to-End 的缩写，即“端到端测试”：从真实浏览器入口开始，经前端路由、BFF、网关、后端服务、数据库和对象存储完成用户任务，再验证页面结果。它不同于只验证函数的单元测试，也不同于只验证接口协议的契约测试。

当前门禁由 `.github/workflows/verify.yml` 触发：

- `pull_request` 执行 `pr`，使用 GitHub 托管的 Windows Runner；
- `main`/`master` 分支 `push` 执行 `merge`，使用带 `agent-model` 标签的 Windows self-hosted Runner；
- 每天北京时间 02:00 执行 `nightly`，同样使用 self-hosted Runner；
- 手工触发时可选择 `pr`、`merge` 或 `nightly`。

PR Runner 没有本项目数据库、Redis 和 MinIO，因此不运行全栈 E2E。Merge/Nightly
Runner 必须已有 PostgreSQL、Redis、MinIO、Maven、JDK 25、Node.js 22、pnpm、
浏览器，以及该项目约定的本地服务和对象存储配置。真实 Host 测试不得依赖可写 hosts 文件。

### 全栈 QA 数据

```powershell
pnpm e2e:seed
pnpm e2e:cleanup
```

seed 会创建两个隔离租户、租户管理员、同一自然人跨租户的两个会员、角色、凭据和 Host 渠道；该步骤本身就是自动测试的一部分。目标基线使用 `*.hlw.test` 测试域名，不修改操作系统 hosts。

### Playwright 真实 Host

全栈 E2E 的 Chromium/Edge 使用浏览器级 DNS 映射：

```ts
use: {
  launchOptions: {
    args: ['--host-resolver-rules=MAP *.hlw.test 127.0.0.1'],
  },
}
```

测试域名示例：

```text
e2e-auth.hlw.test
e2e-tenant-b.hlw.test
unknown-host.hlw.test
```

规则：

- 浏览器页面必须使用测试域名导航，不能只访问 `127.0.0.1` 后伪造 Host。
- Vite 代理必须设置 `changeOrigin=false`，保留真实 Host。
- 在页面内调用 `fetch` 验证 BFF、网关和渠道解析；Node `request` fixture 不作为真实 Host 证据。
- 测试租户必须分别创建 `ADMIN_WEB_HOST` 与 `MEMBER_WEB_HOST`，允许同一入口标识同时存在。
- 测试结束后清理渠道、账号、会话、验证码、档案和对象存储产物。
- 当前 fixture 使用 `e2e-auth.hlw.test`、`e2e-tenant-b.hlw.test`。测试通过浏览器启动参数完成 DNS 映射，不修改系统 hosts。

以下命令在 PowerShell 中执行。

### 服务状态

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
.\scripts\agent.cmd status
.\scripts\agent.cmd status backend
```

端口存在不等于功能可用，仍需真实浏览器完成页面任务。

### PC 门户

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-hlw-web
pnpm lint
pnpm boundary
pnpm typecheck
pnpm test
pnpm build
pnpm e2e
pnpm e2e:fullstack
pnpm verify
```

`pnpm verify` 是本地快速门禁；`pnpm e2e` 是快速 UI E2E；`pnpm e2e:fullstack` 才经过真实 BFF、服务和数据库。

### 小程序、H5 与 Sidecar

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-miniapp
npm run type-check
npm run i18n:check
npm run tpl:check
npm run theme:check
npm run aiNote:check
npm run liuyao:check
npm run ziwei:check
npm run dlr:check
npm run build:h5
npm run build:mp-weixin
npm run sidecar:verify
```

涉及时区/DST 时增加 `npm run verify:dst`、`npm run verify:tz`。

### 管理与平台控制台

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-ai-web
npm run type-check
npm run build
npm run e2e

cd F:\Workspaces\58部门ai\agent-model\agent-sys-web
pnpm icons:check
pnpm ts:check
pnpm lint
pnpm build:local
```

### 后端与 Agent 平台

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-cloud-mini
F:\maven\maven-3.9.16_agent\bin\mvn.cmd -B -pl yudao-module-miniapp/yudao-module-miniapp-server test

cd F:\Workspaces\58部门ai\agent-model\agent-platform
F:\maven\maven-3.9.16_agent\bin\mvn.cmd -B test
```

发布候选必须做完整 reactor 干净构建，单模块测试不能证明依赖版本一致。

## 3. 维护规则

- 测试和生产代码同 PR 评审；
- 不使用固定 sleep；
- 不依赖用例执行顺序；
- 不共享浏览器上下文；
- 不硬编码本机路径、账号和 IP；
- 选择器优先使用 role、label 和可见文本；
- 每个失败保留 Trace；
- Flaky 必须修复或有负责人和期限的隔离。

## 4. Fake Provider

Fake LLM 必须可控产生：

- THINKING；
- PROGRESS；
- TEXT；
- DONE；
- ERROR；
- 慢响应；
- 断流；
- JSON 错误。

真实模型只用于 Nightly 和发布候选冒烟。

## 5. 测试标签

所有 E2E 用例至少带一个优先级标签和执行环境标签：

- `@p0`
- `@p1`
- `@preview`
- `@ui`
- `@merge`
- `@nightly`
- `@fullstack`
- `@requires-tenant`
- `@auth`
- `@member`
- `@bazi`
- `@fake-llm`
- `@real-llm`

标签意义：

- `@p0`：关键业务链路，失败必须停止发布；
- `@p1`：重要但可降级的回归；
- `@preview`：使用浏览器和确定性 Mock 验证页面，不代表真实后端链路已通过；
- `@ui`：页面布局、交互、可访问性和浏览器行为；
- `@merge`：只在 Merge 门禁运行的确定性全栈用例；
- `@nightly`：只在 Nightly 运行的耗时、外部依赖或完整控制台用例；
- `@fullstack`：必须经过真实前后端链路，不允许 Mock 核心接口；
- `@requires-tenant`：依赖固定租户和身份；
- `@auth`：认证、会话、Cookie 或多标签隔离；
- `@member`：会员身份、租户归属或会员数据隔离；
- `@bazi`：八字模块专项回归；
- `@fake-llm`：可控模型故障与流式事件；
- `@real-llm`：真实供应商模型调用，只进入 nightly 或发布候选。

执行档位由统一脚本选择对应套件；标签用于风险分级、定向重跑和报告追踪。全栈
确定性门禁使用 `--grep-invert "@real-llm"` 排除外部模型，Nightly 不加排除条件。

## 6. CI 与证据

CI 是 Continuous Integration，持续集成。每次提交后由流水线自动执行安装、静态检查、测试和构建，避免依赖开发者本机偶然通过。

轻量 PR 使用 GitHub 托管的 Windows Runner；Merge/Nightly 的真实网关、数据库、
MinIO 和浏览器全栈门禁使用带 `agent-model` 标签的 Windows self-hosted Runner。
Playwright 输出 JSON、JUnit、截图和失败 Trace，并作为 CI Artifact 保存。

Tekton 原有的 Daliuren CI 曾混用 Linux shell 语法与 Windows Runner，且引用了未提交的
Pact 文件，导致流水线必然失败。现改为 PowerShell、等待 Mock 服务就绪、按脚本退出码
逐项失败，并在 Pact 文件缺失时明确告警而不是伪造通过。Pact 契约真正提交后，同一任务会
自动执行验证。

## 7. 删除标准

允许删除：

- 没有需求的重复用例；
- 已替代且无回归价值的旧用例；
- 永远无法运行且无人维护的脚本。

不得删除：

- 历史缺陷的回归用例；
- 关键安全和租户隔离用例；
- 发布 P0 冒烟。
