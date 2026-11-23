# 2026-11-11 测试体系加固记录

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-11  
> 关联需求：测试目录、真实 Host、覆盖报告、持续集成  
> 代码证据：`scripts/quality/test-catalog-check.mjs`、`scripts/quality/test-coverage.mjs`、`scripts/quality/change-impact.mjs`、`scripts/quality/test-change.ps1`、`scripts/quality/test-framework-check.ps1`、`scripts/quality/test-all.ps1`  
> 测试映射：功能、动作、路由、人工场景和真实全栈链路

## 1. 本次目标

继续落实测试体系，重点回答：

- 新功能是否自动进入测试目录；
- 修改共享代码后应运行哪些测试；
- 哪些页面、动作和路由仍没有测试证据；
- 门禁失败后能否继续收集其他独立问题；
- 真实 Host 测试能否在不修改系统 hosts 的情况下重复运行；
- 人工验证码等外部输入能否被错误预填或伪装通过。

## 2. 已实现

### 功能与动作证据

`test-catalog.json` 和 `action-catalog.json` 现在都受机器检查：

- P0 动作必须声明测试标签、`coverageState` 和缺口原因；
- 声明为自动化的动作必须存在对应的 `@action:<动作ID>` 测试证据；
- 人工动作必须引用已登记的人工场景；
- 功能测试文件、标签、影响映射路径和人工输入要求必须存在。

### 覆盖与缺口报告

`pnpm quality:coverage -- --check` 生成：

- `artifacts/test-coverage/coverage.md`；
- `artifacts/test-coverage/coverage.json`。

报告从代码发现功能路由，并列出尚未登记的功能、API/表证据不足、未覆盖动作和待实现人工动作。

### 测试框架自检

`scripts/quality/test-framework-check.ps1` 会验证：

- 目录检查；
- 覆盖报告；
- Feature、Route、ChangedPath 三种选择方式；
- 按功能选择 Vitest 快速测试并只运行目标文件；
- 人工场景前置说明；
- Nightly 的完整功能 E2E 与 `@real-llm` 专项保持隔离；
- 故意失败时，`-ContinueOnError` 仍执行后续独立步骤，且最终汇总保持 `FAILED`。

该自检已接入 PR 工作流。

### 变更影响自动纳入

新增 `change-impact.mjs` 和 `test-change.ps1`：

- 从命令参数、变更文件清单、环境变量、Git diff 或文件哈希基线读取变更；
- 将需求 ID 映射到功能，将代码路径映射到功能；
- 同时识别测试 `@feature:`、登记 API、数据库表、页面路由和模块路径；
- 生成受影响功能、测试计划、缺口、映射依据和待确认测试骨架；
- `pnpm test:changed` 默认要求受影响功能存在新增或修改测试；
- 无行为变化的重构必须提供原因和审批人，不能无记录绕过；
- 自动生成的骨架只写入 `artifacts/test-impact/scaffolds` 并使用 `test.fixme`，不计入覆盖。

`requirement-map.json` 已覆盖现有 276 个需求 ID。新增需求使用新前缀但没有登记映射时，
`test-catalog-check` 会失败；影响映射从 3 组扩展到 23 组，并保留按功能登记内容进行
二次识别的能力。

完整规则见 `docs/testing/40-automation/change-impact-gating.md`。

### 真实 Host 与数据隔离

- 全栈 E2E 使用 `e2e-auth.hlw.test`、`e2e-tenant-b.hlw.test`；
- Chromium/Edge 使用 `--host-resolver-rules=MAP *.hlw.test 127.0.0.1`；
- 不修改 Windows hosts；
- 不再依赖固定租户 `123`、`yunshu:3100` 或 `X-Forwarded-Host` 伪装；
- 认证、渠道和档案请求均由页面同源 `fetch` 发出；
- QA 数据在测试前创建、测试后清理。

### UI 完成态

“我的记录”页面增加 `data-test-state=loading|error|empty|ready`。测试只有在真实列表接口完成且数据进入 `ready` 后才操作行，避免把加载中误判为“数据丢失”。

### 术数模块真实页面

八字、六爻、奇门、紫微、大六壬已分别登记为功能：

- 快速测试覆盖四柱、卦象、基础常量、运限推导和档案还原；
- 真实浏览器覆盖公开排盘/起局/起课页；
- 覆盖各 AI 解读公开页；
- 覆盖历史页未登录时跳转登录，并保留 `redirect`；
- 运行期间出现页面异常、`console.error` 或非预期 5xx 时测试失败。

### 邮箱验证码确定性登录

QA fixture 预置邮箱登录绑定和已知验证码摘要：

- 第一个浏览器上下文通过真实登录页完成邮箱验证码登录，并回到 `/bazi`；
- 第二个浏览器上下文重复提交同一验证码，页面显示“邮箱验证码已使用，请重新获取”；
- 不发送真实邮件，不读取个人邮箱；
- 真实 SMTP 投递仍保留为需要用户授权的人工场景。

### 支撑路由与第三方回调

新增 `portal.support` 和 `auth.oauth` 两个功能：

- 首页、登录页、无权限入口、不可用提示、404、账号资料、账号设置和偏好设置全部登记；
- 未登录打开会员专属页面时验证跳转登录且保留 `redirect`；
- 第三方 OAuth 回调缺少 `code/state` 时显示可恢复错误和返回登录页入口；
- 真实微信、Google 等第三方授权仍保留为人工场景。

这一步触发并修复了一个真实启动缺陷：侧栏设置入口使用了命名路由
`{ name: 'Settings' }`，公开提示页尚未装配 Settings 路由时，Vue Router 在渲染
`RouterLink` 阶段抛出 `No match for Settings`，整个应用进入启动失败页。现改为
稳定字符串路径 `/settings`，由路由守卫决定登录、未开通或正常访问。

### 功能级后端测试

`test-catalog.json` 新增 `backendTests` 命令数组。功能执行器现在按以下顺序运行：

1. Vitest 快速测试；
2. Maven/JUnit 后端测试；
3. 真实全栈 E2E。

`auth.email-code` 已登记：

- 网关 `BffAuthControllerTest`，5 项通过；
- 邮箱验证码 `AuthEmailCodeServiceTest`，5 项通过。

后端测试使用离线 Maven、显式参数数组和独立日志；已验证统一入口
`-BackendTestsOnly` 不会因 PowerShell 引号或点号拆分参数。热缓存下两项测试约 33 秒，
冷缓存首次运行因 reactor 编译约 2–4 分钟，因此提供 `-SkipBackendTests`。

### 人工场景默认排除

修复了一个可能误调用真实外部能力的门禁漏洞：

- 真实 LLM 用例增加 `@manual:ai.skill.real-llm`；
- 未使用 `-IncludeManual` 时，人工标签通过 Playwright `--grep-invert` 默认排除；
- `ai.skill` 标记为 `deterministicE2E=false`；
- 单独选择 `ai.skill` 时只运行 15 项快速测试，明确跳过浏览器测试，不调用真实模型；
- 人工场景仍需 `-IncludeManual -ApproveManual`、输入文件和用户实时交互。

#### 真实邮箱人工运行器

真实邮箱场景已从“仅登记”升级为可执行入口：

- 用户提供 `TEST_EMAIL` 并批准本次发送；
- 浏览器真实点击“获取验证码”；
- 程序暂停，用户在交互终端实时输入收到的验证码；
- 运行时验证码禁止预填到 JSON 文件；
- 登录成功后回到 `/bazi`；
- 本轮未发送真实邮件，未读取任何个人邮箱。

运行命令必须由用户确认后再执行：

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 `
  -Feature auth.email-code `
  -IncludeManual `
  -ApproveManual `
  -ManualInputFile artifacts/test-inputs/auth-email-code.json
```

#### 真实 LLM 人工运行器

真实 LLM 场景也已从“仅登记”升级为可执行入口：

- 必须先通过 `-IncludeManual -ApproveManual`；
- 输入文件必须显式包含 `REAL_LLM_APPROVED=true`；
- 测试同时校验 `E2E_MANUAL_APPROVED` 和专项授权，缺少任一条件都会跳过；
- 专项 `@real-llm` 用例在本轮完整 Nightly 中因缺少人工授权而跳过；
- 完整 Nightly 末尾的 Agent 控制台生产链路按既定档位使用了真实模型，成功调用
  `calculator` 工具并核对结果 `124`。

#### 真实短信人工运行器

新增 `auth.sms` 功能和 `manual-sms-real.spec.ts`：

- 用户批准并提供测试手机号；
- 页面真实点击“获取验证码”；
- 程序暂停，由用户在终端实时输入短信验证码；
- 登录成功后回到 `/bazi`；
- 本轮未发送短信，未产生短信费用。

### 功能级 Nightly 专项

新增 `nightlyTests` 命令层，高耗时专项默认不进入页面回归：

- `-NightlyTestsOnly` 只运行登记专项；
- `-IncludeNightly` 在正常功能流程后追加专项；
- `-SkipNightlyTests` 明确跳过；
- 支持 `npm`、`pnpm` 和 Maven 工具；
- 每个命令独立日志和退出码。

已登记三个功能：

- `divination.sidecar`：五门术数 Sidecar 构建、冒烟、对拍、金样本和敏感性验证；
- `admin.console`：YuDao 管理后台图标、类型、Lint 和构建；
- `agent.console`：Agent 管理控制台类型检查和构建。

`divination.sidecar` 已通过统一入口实际执行，覆盖大六壬 8640 局、奇门 60 组、紫微
60 组、六爻四种起卦方式和八字 18 组节气边界。

Sidecar 功能级日志：

```text
artifacts/test-feature/20261111-101925-nightly-tests/sidecar-five-modules.log
```

`admin.console` 和 `agent.console` 也已通过统一入口实际执行：

- 管理后台：162 个离线图标、类型检查、ESLint/Stylelint/Prettier 和生产构建通过；
- Agent 控制台：类型检查和生产构建通过；
- 管理后台构建中历史 `.clearfix { *zoom: 1 }` 的 CSS 压缩告警已移除；
- 管理后台日志：`artifacts/test-feature/20261111-102119-nightly-tests/`；
- Agent 控制台日志：`artifacts/test-feature/20261111-102842-nightly-tests/`。

### 人工输入保护

运行中人工输入（一次性邮箱验证码、短信验证码、TOTP）不能被写入 `ManualInputFile`。执行器发现预填值会立即拒绝；这类值只能在测试暂停后按提示实时提供。

## 3. 本轮发现并修复

| 问题 | 根因 | 防回归 |
|---|---|---|
| 测试域名与文档不一致 | 代码仍用 `qa-a.localhost`，文档已要求 `*.hlw.test` | 统一迁移到 `*.hlw.test` 并移除 hosts 写入 |
| 全栈渠道测试依赖固定租户 | 用例硬编码 `yunshu`、租户 `123` | 改为 QA 租户和浏览器真实 Host |
| 页面拦截配置后再次走 Node DNS | `route.fetch()` 不经过浏览器 DNS 映射 | 从本地 `config.json` 读取并注入 |
| 档案列表等待条件过弱 | 只等元素出现，无法区分加载、空数据和错误 | 增加明确结果状态，并先等待列表接口完成 |
| 失败后继续执行没有自检 | 只实现了参数，没有验证调度行为 | 增加受控失败注入和框架自检 |
| 没有覆盖缺口视图 | 只校验已写进目录的内容 | 自动扫描路由并生成缺口报告 |
| 功能变量覆盖 PowerShell 参数 | 局部变量名不区分大小写，误覆盖 `-Feature` 参数 | 改用独立变量名并验证五种功能同时选择 |
| 登录辅助页断言依赖不存在的 heading | 登录页没有语义化标题，但按钮和表单正常 | 改为断言可见登录按钮 |
| 公开提示页触发整个应用启动失败 | `RouterLink` 固定解析尚未装配的 Settings 命名路由 | 改为字符串路径并增加五个公开支撑路由回归 |
| 管理后台构建出现 CSS 压缩告警 | 遗留 IE 专用 `*zoom:1` hack | 移除后重新通过 Stylelint 和生产构建 |
| Nightly 重复运行有状态全栈套件 | 完整功能 E2E 后，“真实模型”步骤又无筛选地重跑了整套用例，邮箱一次性验证码因此被第二次消费 | 真实模型步骤只运行 `@real-llm`，完整功能仍由确定性步骤独立负责 |

## 4. 验证结果

框架自检：

```text
artifacts/test-framework/20261111-132914/summary.json
```

2026-11-11 第二次完整 Nightly：

```text
artifacts/test-runs/20261111-111535-nightly/summary.json
```

- 42 个记录步骤全部退出码为 0，运行状态 `PASSED`，总耗时 1363 秒；
- 前端预览 E2E：51/51 通过；
- 全栈确定性 E2E：12 项通过、2 项真实邮箱/短信人工场景按规则跳过；
- 真实模型专项：1 项因未提供本次人工授权而跳过；
- 微信小程序构建、Sidecar 五模块构建/冒烟/对拍/金样本/敏感性验证全部通过；
- Agent 控制台、管理后台类型检查和生产构建通过；管理后台只有一条自动生成文件中的
  ESLint warning，退出码仍为 0；
- Agent 控制台真实浏览器链路通过，`calculator` 工具成功返回 `124`；
- 首次失败运行保留在 `artifacts/test-runs/20261111-105415-nightly/`，用于证明修复前
  的根因和失败证据。

变更影响专项自检：

- 已知认证路径正确映射到 `auth.email-code`；
- Web 设计需求文档正确映射到 6 个相关 Web 功能；
- 受影响 P0 功能没有测试变更时，严格门禁按预期失败；
- 同时修改实现和登记测试时，严格门禁按预期通过；
- 经过审批的无行为变化声明可以仅用于明确的重构场景。

增量接入后的完整 PR 门禁：

```text
artifacts/test-runs/20261111-120448-pr/summary.json
```

- 19 个登记步骤全部退出码为 0；
- 新增 `change-impact-check` 后，原有的 lint、类型、单元、小程序和后端测试继续通过；
- 需求映射覆盖 276 个现有需求，影响映射扩展为 23 组。

PR 整合门禁：

```text
artifacts/test-runs/20261111-093954-pr/summary.json
```

真实全栈定向测试：

```text
artifacts/test-runs/20261111-094554-merge/summary.json
artifacts/test-runs/20261111-095343-merge/summary.json
artifacts/test-runs/20261111-095741-merge/summary.json
artifacts/test-runs/20261111-100159-merge/summary.json
```

全栈结果：

- 55 项功能快速测试通过：认证 BFF 16 项、档案 API 4 项、页面注册与清单 35 项；
- `auth.channel`：通过；
- `auth.email-code`：通过；
- `portal.public`：通过；
- `archive`：通过；
- 4 项真实浏览器用例全部通过，使用 1 个 worker。
- 五门术数：79 项快速测试和 5 项真实浏览器用例通过；
- 邮箱验证码：16 项快速测试和 3 项真实浏览器用例通过；
- 当前 7 个动作中 5 个已自动化，真实邮件和真实短信各有 1 个受控人工入口。
- 支撑路由：44 项快速测试和 2 项真实浏览器用例通过；
- 后端：网关 BFF 5 项、邮箱验证码服务 5 项通过；
- 当前 17 个功能覆盖代码发现的全部 25 个路由，未登记路由为 0；
- 新增 3 个 Nightly 专项功能，Sidecar 统一入口执行通过。

后端功能级执行日志：

```text
artifacts/test-feature/20261111-101148-backend-tests/
```

### 上线可信四项补齐

1. 生产构建产物全栈 E2E

   - `vite build` 后由独立 3103 端口 preview 服务真实静态产物；
   - 经同一 `/admin-api`、`/app-api`、`/open` 代理进入真实 BFF；
   - 定向结果：12 项通过，证据
     `artifacts/test-runs/20261111-130127-nightly/summary.json`。

2. 全部页面运行守卫

   - 预览与全栈 E2E 共用 `e2e/runtime-guard.ts`；
   - 自动检查 `pageerror`、`console.error`、非预期请求失败和 5xx；
   - 提供 `expectRequestOrder`，档案列表与收藏写操作已使用顺序断言；
   - 预览 E2E 51/51 通过。

3. 路由、API、菜单清单与模块选择

   - `inventory.mjs` 发现 25 个路由、1050 个前后端 API、8 个前端模块和菜单码；
   - 未登记路由、目录中失效 API 会阻断；
   - `test-feature.ps1` 新增 `-Module`，`bazi` 精确选择 `bazi.core`；
   - 清单检查 0 error。

4. 视觉、无障碍和稳定性

   - 首页桌面、首页手机、八字桌面视觉基线已建立；
   - `/home`、`/login`、`/bazi` axe WCAG A/AA 扫描通过；
   - 修复全局弱文字对比度、时区下拉无名称、时间输入非法 ARIA；
   - 默认 60 秒、可持续切页和周期刷新的 soak 测试可配置运行；
   - 质量套件 7/7 通过。

最终完整 Nightly：

```text
artifacts/test-runs/20261111-133347-nightly/summary.json
```

- 46 个选定步骤、47 个含依赖记录步骤全部退出码为 0；
- 预览 E2E 51/51 通过；
- 开发服务器全栈 E2E 12 项通过、2 项人工场景跳过；
- 生产构建产物全栈 E2E 12/12 通过；
- 视觉、无障碍和稳定性 7/7 通过；
- 路由、API、菜单清单检查 0 error；
- Sidecar、管理后台、Agent 控制台和真实模型链路继续通过。

## 5. 当前明确缺口

覆盖报告不会把未测项目写成通过。真实邮件和真实短信专项本轮未执行，需要用户提供
资料并明确批准后再运行；`@real-llm` 全栈专项也因缺少专项人工授权而跳过。Agent
控制台的真实模型生产链路已按完整 Nightly 档位单独通过。当前仍缺少可执行入口的外部场景：

- MFA/TOTP；
- 真实 OAuth；
- 支付沙箱；
- IMAP/API 自动读取邮箱。

仍需继续建设的工程能力：

- API 清单已从 Controller 和前端调用生成，但尚未校验完整 OpenAPI schema；
- 视觉基线当前只覆盖 Windows Edge/Chromium，跨操作系统需单独基线；
- 当前 Nightly 默认运行 60 秒 soak，正式发布前可按需配置小时级时长；
- axe 自动扫描不能替代键盘、读屏和人工无障碍验收。

## 6. 下次执行

```powershell
pnpm test:pr
pwsh -NoProfile -File scripts/quality/test-framework-check.ps1
pnpm quality:coverage
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Feature archive
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Route /bazi
```

涉及真实邮箱、短信、OAuth、支付或模型额度时，必须先向用户列出运行前准备和运行中交互，获得明确批准后再执行。
