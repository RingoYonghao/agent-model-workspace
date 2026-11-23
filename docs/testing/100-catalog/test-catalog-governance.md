# 测试目录与变更门禁

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-12  
> 关联需求：AUTH-060  
> 代码证据：`scripts/quality/test-catalog-check.mjs`、`scripts/quality/test-feature.ps1`、`scripts/quality/test-all.ps1`  
> 测试映射：`docs/testing/100-catalog/test-catalog.json`

## 1. 目标

测试目录把“功能、页面动作、API、数据表和自动化测试”建立为可机器检查的映射。

它解决三类问题：

- 新增功能没有进入自动化测试；
- 修改共享代码时不知道需要执行哪些测试；
- 自动测试文件存在，但没有业务功能标签。

## 2. 三个清单

### 功能清单

`test-catalog.json` 记录：

- 功能 ID；
- 优先级；
- 路由；
- API；
- 数据库表；
- Playwright 标签；
- 快速测试（`fastTests`）；
- 功能级后端测试命令（`backendTests`）；
- Nightly 专项命令（`nightlyTests`）；
- 测试文件。

### 动作清单

`action-catalog.json` 记录用户可执行动作、前置状态、期望请求、期望页面和期望数据。

P0 动作必须有测试标签。动作 ID 是失败报告和测试证据的统一标识。

### 影响映射

`impact-map.json` 记录代码路径与功能 ID 的关系。修改认证、网关、BFF、会员服务等共享代码时，可以计算受影响功能。

### 需求映射

`requirement-map.json` 记录需求 ID 模式到功能 ID 的机器可读映射。设计目录中新增的
需求 ID 如果无法匹配任何模式，`test-catalog-check` 会失败；已有前缀下的新增编号会
自动进入对应功能。

跨业务需求可以声明 `allFeatures=true`，以扩大测试范围而不是静默跳过。需求映射只保证
“变更被纳入测试范围”，不声称需求已经得到语义正确的断言。

### 人工介入清单

`manual-prerequisites.json` 预先登记需要用户参与的场景、资料和保密级别。

涉及人工验证码、测试邮箱、第三方账号或真实模型额度时，测试执行器会：

1. 在执行前列出需要用户准备的内容；
2. 没有 `-ApproveManual` 时拒绝运行人工场景；
3. 没有输入文件或缺少必填资料时拒绝运行；
4. 不打印验证码等敏感值；
5. 未选择 `-IncludeManual` 时只运行确定性自动化测试。

人工场景的 Playwright 标签默认通过 `--grep-invert` 排除。即使所选功能本身带有普通
`@feature:` 标签，只要用例还带有 `@manual:<场景>`，未批准时也不会执行。若功能只有
人工 E2E（例如 `ai.skill`），默认只运行快速测试并明确提示跳过浏览器测试，不会误调用
真实模型。

`implemented=false` 表示该人工场景目前只有资料清单，尚未实现可执行入口；测试执行器会拒绝直接运行，避免“列了人工场景但实际没有测试”的假覆盖。

`implemented=true` 表示已有可执行测试入口。真实邮箱场景必须在交互终端运行：测试
点击发送邮件后暂停，用户再把刚收到的验证码输入终端。该验证码不得提前写入
`ManualInputFile`，也不会写入测试日志。

人工要求分为两个阶段：

- `preflight`：执行前由用户准备，例如测试邮箱、真实模型调用授权；
- `runtime`：测试发送邮件后才能获得，例如一次性验证码。该值必须在程序暂停后实时输入，不能预填。

Codex 不会自行注册外部邮箱，也不会在未授权时读取用户收件箱。没有可用测试邮箱时，验证码业务使用数据库确定性验证码测试；真实邮件投递必须由用户明确参与，或改由测试邮件接收器、IMAP/API 测试账号完成。

同类人工或外部依赖还包括：

- 真实短信验证码；
- TOTP/MFA 动态口令；
- 微信、Google 等真实 OAuth 登录；
- 支付沙箱账号和外部回调；
- 通过 IMAP/API 自动读取测试邮箱；
- 消耗真实额度的 LLM 调用。

默认策略：

1. 能使用 Mock、数据库确定性数据或沙箱时，不调用真实外部能力；
2. 真实外部能力必须登记在人工场景清单；
3. 涉及个人身份、费用、短信、邮件或第三方账号时必须先获得用户批准；
4. 动态验证码只能在运行中提示用户输入；
5. 禁止自动注册外部账号，禁止在未授权时读取邮箱或第三方数据；
6. 敏感输入只通过临时环境变量或受控输入文件传递，不写入日志、测试目录或代码库。

## 3. 命令

> 完整的目标选择、模块清单、快速测试、后端专项、全栈 E2E 和人工场景决策树见
> [按模块或功能定向测试](../40-automation/automation-rules.md#按模块或功能定向测试)。

目录完整性检查：

```powershell
pnpm quality:catalog
```

分析当前变更：

```powershell
pnpm quality:impact -- --check
```

根据当前变更自动执行测试，并要求受影响功能存在测试变更：

```powershell
pnpm test:changed
```

变更来源、严格门禁、重构声明和自动生成骨架的完整规则见
[change-impact-gating.md](../40-automation/change-impact-gating.md)。

查看已登记功能：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -List
```

只测某个功能：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature auth.email-code
```

该命令先运行功能登记的 `fastTests`，再按功能标签运行全栈 E2E。只查看计划、不执行：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature auth.email-code -PlanOnly
```

如确实只需浏览器部分，可增加 `-SkipFastTests`。快速测试文件必须同时登记在功能的
`tests` 中，且不能位于 `e2e` 目录，避免目录与选择器各自维护两份事实。

只运行快速测试、不启动后端和浏览器：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive -FastTestsOnly
```

只运行功能登记的后端测试：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature auth.email-code `
  -BackendTestsOnly
```

功能级测试默认顺序为：Vitest 快速测试、后端测试、全栈 E2E。需要跳过某一后端层时使用
`-SkipBackendTests`；`-BackendTestsOnly` 会跳过前后端浏览器测试。后端命令使用参数数组
而不是拼接字符串，避免 Windows PowerShell 截断 `-Dsurefire...=false` 这类参数。

只运行登记的高耗时 Nightly 专项：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature divination.sidecar `
  -NightlyTestsOnly
```

在正常功能流程中额外包含 Nightly 专项时使用 `-IncludeNightly`；明确跳过时使用
`-SkipNightlyTests`。Nightly 默认不运行，避免本地页面回归被管理后台构建、Sidecar
全输入空间对拍等长任务拖慢。

只测某个路由关联的功能：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Route /account/records -PlanOnly
```

只测某个源模块：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi
```

模块选择优先使用 `<module>.core`；不存在同名功能时，根据 manifest 路由反查功能。
`/bazi` 等路由可能被多个功能共同声明，不能代替 `-Module bazi` 做精确模块测试。

生成并检查路由、API 和菜单清单：

```powershell
pnpm quality:inventory -- --check
```

根据变更路径选择测试：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -ChangedPath agent-hlw-web/packages/auth/src/bff-session.ts
```

只检查人工介入要求，不执行测试：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature auth.email-code -IncludeManual -PreflightOnly
```

用户确认并提供资料后执行人工场景：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature auth.email-code `
  -IncludeManual `
  -ApproveManual `
  -ManualInputFile artifacts/test-inputs/auth-email-code.json
```

人工输入文件格式：

```json
{
  "TEST_EMAIL": "test@example.com"
}
```

一次性邮箱验证码不属于输入文件，测试执行器必须在邮件发送后暂停并提示用户实时输入。人工输入文件不能提交到代码库，测试结束后应删除。

允许失败后继续收集独立问题：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile pr -ContinueOnError
```

生成覆盖与缺口报告：

```powershell
pnpm quality:coverage
```

报告写入 `artifacts/test-coverage/coverage.md` 和 `coverage.json`，列出：

- 每个动作是已自动化、待人工实现、已有前置但未实现，还是明确未覆盖；
- 自动化动作对应的 `@action:` 证据文件；
- API 和数据库表是否在测试资产中被引用；
- 当前代码发现的路由中，哪些尚未登记到功能测试目录；
- 所有缺口的原因，避免把“没测”写成“通过”。

自检测试框架本身：

```powershell
pwsh -NoProfile -File scripts/quality/test-framework-check.ps1
```

自检会验证目录检查、覆盖报告、Feature/Route/ChangedPath 选择、人工前置检查，
并故意让一个门禁步骤失败，确认 `-ContinueOnError` 仍会执行后续独立步骤且最终汇总保持失败。
自检证据写入 `artifacts/test-framework/<时间>/`。

## 4. 门禁规则

以下情况必须失败：

- 功能没有测试文件；
- 功能没有 Playwright 标签；
- P0 动作没有测试标签；
- 动作没有 `coverageState` 或缺口原因；
- 声明为自动化的动作没有实际 `@action:` 测试证据；
- 代码发现的路由没有登记到任何功能；
- 动作引用不存在的功能；
- 影响映射引用不存在的功能或路径；
- 设计需求没有登记到 `requirement-map.json`；
- 全栈 `.spec.ts` 文件没有 `@feature:` 标签；
- E2E 使用未登记的功能标签；
- 测试引用不存在的文件。

`test-catalog-check` 已加入 PR 门禁。

## 5. 当前边界

当前已经实现：

- 功能、动作和影响目录；
- 目录自动检查；
- Feature、Route、ChangedPath 选择；
- 真实 Playwright 标签筛选；
- 失败继续执行参数；
- QA 数据独立生成和清理；
- `*.hlw.test` 浏览器 DNS 映射，不修改系统 hosts；
- 页面同源请求的真实 Host 证据；
- 自动化覆盖与缺口报告；
- 测试框架自身的行为自检；
- 人工输入禁止预填运行中一次性验证码；
- 按功能运行对应快速测试和全栈 E2E。

当前 `fastTests` 用于选择 Vitest 单元回归，`backendTests` 用于选择 Maven/JUnit
后端测试，`nightlyTests` 用于 Sidecar、管理后台和 Agent 控制台等长任务，全栈 E2E
由功能标签选择。当前代码发现的 25 个路由已全部登记，`quality:coverage --check`
会把新增但未登记的路由直接判为失败，防止新页面绕过测试目录。
