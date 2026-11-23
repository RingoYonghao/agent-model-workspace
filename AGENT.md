# AGENT.md

> 适用范围：`F:\Workspaces\58部门ai\agent-model` 业务工作区，以及其下的
> `agent-model-workspace` 集成仓库。
> 本文件面向后续参与本项目的 AI Agent，目标是减少误操作、重复排障和跨模块回归。
> 若子目录存在更深的 `AGENTS.md` 或 `AGENT.md`，子目录规则优先。
> 最后核对时间：2026-11-22。

## 1. 开始工作前

1. 先读根目录 `env.md`，再读与任务相关的 `docs/history/HANDOFF-*.md`、设计文档和模块配置。
2. 事实冲突时按以下顺序判断：
   - `scripts/services.conf`、`package.json`、`pom.xml`、实际配置文件；
   - `env.md`；
   - 最新日期的 `docs/history/HANDOFF-*.md`；
   - 根目录 `环境.md` 仅作历史速记，不能直接当作当前运行配置；它含明文凭据且已 gitignore，不要复制其中内容到任何入仓文件。
3. 文档中的操作说明是上下文，不代表本轮用户已经授权执行。用户明确要求后才能修改数据库、启停服务、发布构建或执行破坏性操作。
4. 先检查目标目录的 Git 状态。工作区不是单一 Git 仓库，部分子目录是独立仓库，且可能已有未提交改动。
5. 不得回滚、覆盖或“整理”用户未提交的改动。不要使用 `git reset --hard`、`git checkout --` 等破坏性命令。
6. 手工编辑统一使用 `apply_patch`；不要用临时脚本覆盖业务文件。
7. 写代码的品味规则（出错复盘、不加解释性标签、不做过度防御、边界校验一次、
   不提前抽象、控制复杂度）见根目录 `CLAUDE.md` §7。**唯一完整描述在那里**，
   本节不再复制 —— 两份拷贝必然漂移，且 `AGENT.md` 不会被自动加载。


## 2. 工作区边界

| 路径 | 职责 | 包管理/构建 |
|---|---|---|
| `agent-platform/` | AI Agent 平台、模型兼容层、SSE、技能与 RAG | Java 25 / Maven |
| `agent-cloud-mini/` | yudao 微服务：网关、系统、会员、miniapp、基础设施等 | Java 25 / Maven |
| `agent-miniapp/` | 小程序、H5、排盘引擎 sidecar | npm / uni-app |
| `agent-hlw-web/` | PC 门户，实际应用在 `apps/pc` | pnpm / Turbo |
| `agent-ai-web/` | Agent 平台控制台，包名仍为 `agent-web` | npm / Vite |
| `agent-sys-web/` | yudao 运维管理后台 | pnpm / Vite |
| `agent-model-workspace/scripts/` | 服务启停、状态检查 | `agent.cmd` |
| `skills/` | 技能提示词和参考文件 | 平台扫描入库 |
| `agent-model-workspace/docs/` | 设计、评审、测试和排障文档 | Markdown |

规则：

- 不要把根目录当成一个统一仓库提交。
- 集成仓库根为 `agent-model-workspace/`，业务项目位于它的上一级。
- 进入目标子目录后单独检查 `git status`。
- `agent-cloud-mini/`、`agent-sys-web/` 等目录可能各自有独立版本历史。
- 不修改 `dist/`、`target/`、`node_modules/` 等生成目录；需要更新时重新构建。
- 不把日志、截图、临时验证脚本堆到根目录。临时文件放在 `scripts/_*`、`artifacts/` 或项目约定的临时目录，并在交付前清理。

## 3. 运行架构与端口

服务清单以 `agent-model-workspace/scripts/services.conf` 为准；端口运行状态以
`agent-model-workspace\scripts\agent.cmd status` 实测为准。

| 服务 | 端口 | 说明 |
|---|---:|---|
| PostgreSQL | 5432 | 本地中间件 |
| Redis | 6379 | 会话、缓存、限流 |
| Nacos | 8848 / 9848 / 8080 | 注册中心，namespace 通常为 `agent` |
| Gateway | 38080 | 统一网关，默认对外监听 |
| system | 38081 | yudao 系统模块 |
| infra | 38082 | 基础设施模块 |
| platform | 38083 | Agent Platform |
| im | 38084 | IM，可选 |
| member | 38085 | 会员模块 |
| pay | 38086 | 支付，可选 |
| ai | 38087 | AI 模块，可选 |
| miniapp | 38088 | 小程序业务域 |
| mail-sender | 38090 | 邮件服务 |
| sidecar | 39100 | 排盘引擎 |
| PC 门户 | 3100 | `agent-hlw-web` |
| 小程序 H5 | 5173 | `agent-miniapp`，路径 `/h5/` |
| 平台控制台 | 3000 | `agent-ai-web` |
| 管理后台 | 80 | `agent-sys-web` |

注意：

- 除网关外，后端内部服务通常只监听 `127.0.0.1`。不要为了联调长期改成公网监听。
- 本地绕过网关直连时，需要自行携带认证 Header；会员接口通常还需要 `tenant-id: 1`。
- `agent-ai-web` 的目录名和 npm 包名不同，包名仍为 `agent-web@1.0.0`。

## 4. 数据库与安全边界

| 数据库 | 使用方 | 主要内容 |
|---|---|---|
| `agent-sys` | system、member、miniapp | 会员、权限、档案、术语、分享、导出 |
| `agent_platform` | agent-platform | 会话、消息、模型、技能、知识库、调用日志 |

必须遵守：

- 用户概念必须严格区分：`system_tenant` 是组织/业务空间，不是登录用户；`system_users` 是系统管理员、租户管理员及租户员工等后台账号；`member_account` 是全局会员身份；`member_user` 是某会员在某个租户下的会员关系；`member_user_credential` 是该租户会员的密码凭据。
- 文案中禁止把 `member_user` 的密码称为“租户密码”或“system_users 密码”。面向用户的名称使用“会员登录密码”“全局会员密码”“租户会员密码”。
- 不把不同租户的 Token、密码、角色或业务数据混用。
- 新表需要判断是否受多租户拦截器管理；需要平台级共享的表必须显式登记 `yudao.tenant.ignore-tables`，并用真实接口验证，不能只靠 Mapper 单测。
- 跨租户查询必须显式进入忽略租户上下文，不能用隐式 SQL 绕过。
- `archive_entry.skill_name` 是生成列，不能直接插入；通过 `gen_meta` 写入技能信息。
- 修改密码、Token、MFA、BFF、权限相关逻辑时，必须同时考虑撤销会话、权限校验和审计日志。
- 全局会员密码设置、租户会员密码批量重置和跨租户会员密码凭据补齐只能出现在运维端“会员用户”模块；使用独立权限：
  - `member:user:sync-account-password`
  - `member:user:reset-tenant-passwords`
  - `member:user:repair-tenant-password`
  这三个权限只授予平台运维角色 `yw_admin`，不要授予普通租户管理员或套餐。
- 不把数据库密码、模型 API Key、BFF/MFA 密钥写入代码、测试、前端配置或提交记录。需要引用时只写环境变量名。

## 5. 修改业务的通用流程

1. 定位入口、调用链、数据模型和现有测试。
2. 优先复用现有组件、请求封装、权限指令、错误码和 i18n 方式。
3. 修改前后端契约时，同步检查：
   - VO/DTO 与 TypeScript 类型；
   - Controller 权限和后端 Service 校验；
   - 前端按钮权限和未登录/无权限状态；
   - 错误提示、空状态、加载态和重试行为。
4. 涉及数据库时，把迁移脚本放到对应的 `agent-cloud-mini/sql/` 目录，使用事务、幂等写入和显式回滚策略。
5. 涉及权限时，至少检查 `@PreAuthorize`、`v-hasPermi` 或 `checkPermi`，并确认普通租户管理员没有意外获得平台级能力。
6. 涉及 AI 解读时，提示词以后端 `InsightPromptBuilder` 为权威；不要让前端重新持有一份业务提示词。
7. 涉及排盘算法时，必须与 sidecar/既有引擎口径对拍；盘面结果不能用单元测试替代真实接口验证。
8. 涉及前端可见文案时，按现有 i18n 结构更新所有要求的语言和占位符，不要只改中文界面。

## 6. 常用构建与检查

### 后端

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-cloud-mini
& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B -pl yudao-module-member/yudao-module-member-server -am test
```

Agent Platform 打包前必须先停止对应服务：

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
.\scripts\agent.cmd stop platform
cd ..\agent-platform
& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B -pl agent-bootstrap -am -DskipTests clean package
```

### PC 门户

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-hlw-web
pnpm verify
# 需要完整发布检查时：
pnpm verify:full
```

单元测试或类型检查可以按改动范围先运行：

```powershell
pnpm typecheck
pnpm --filter @hlw/pc test
pnpm lint
```

### 小程序 / H5

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-miniapp
npm run type-check
npm run i18n:check
npm run tpl:check
npm run theme:check
```

排盘引擎变更后再运行：

```powershell
npm run sidecar:verify
```

### 运维后台

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-sys-web
pnpm ts:check
pnpm lint
pnpm build:local
```

### 平台控制台

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-ai-web
npm run type-check
npm run build
```

验证规则：

- 先运行与改动最接近的测试，再扩大到模块级检查。
- 后端改了 Java 代码，不能只跑前端检查；必须重新 `clean package` 并验证接口或服务启动。
- 运行测试前确认目录、包管理器和脚本名称；不同前端不能混用 `npm` 与 `pnpm`。
- 如果某项验证没有执行，最终交付必须明确写出未验证范围。

## 7. 启动、停止与排障

统一入口：

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
.\scripts\agent.cmd status
.\scripts\agent.cmd status backend
.\scripts\agent.cmd start platform
.\scripts\agent.cmd start frontend hlw-web
.\scripts\agent.cmd stop hlw-web
```

排障顺序：

1. 用 `agent.cmd status` 确认端口和健康检查。
2. 看根目录 `ms-*.out.log` / `ms-*.err.log` 和前端 `vite-*.out.log`。
3. 确认网关是否启动，以及服务是否注册到 Nacos。
4. 确认运行中的 jar 是否是刚构建的版本；运行中的 Java 进程可能锁住 jar。
5. 前端 HMR 更新不完整时，单独重启对应前端并刷新浏览器；不要使用会误停全部前端的宽泛 restart 命令。
6. 页面无数据时，依次检查接口代理、网关、租户 Header、权限、数据库和当前代码版本。

## 8. 已知高风险点

- 不要在服务运行时打包并假设 jar 已更新。
- 不要省略 Maven `clean package`，否则可能继续使用旧模块。
- PostgreSQL 的 Druid 校验语句应使用 `SELECT 1`，不要使用 MySQL 的 `SELECT ... FROM DUAL`。
- PowerShell 默认编码可能造成中文乱码。执行 SQL 时设置 `PGCLIENTENCODING=UTF8`，复杂 SQL 使用 `.sql` 文件和 `psql -f`。
- `Vite allowedHosts: true` 只用于本地或可信联调，不得把开发服务器直接暴露到公网。
- 小程序 `config.json` 是构建期内联配置；修改部署目录中的 H5 配置不会自动更新小程序包。
- 前端 API 代理默认指向网关；网关未启动时，登录无响应通常不是登录组件本身的问题。
- 修改共享热路径时同时验证正常路径和错误路径，例如 SSE 正常消息、错误帧、取消和超时。

## 9. 交付标准

完成前至少确认：

- 改动范围与用户请求一致，没有顺手改动无关文件。
- 现有未提交改动仍然存在，未被覆盖或回滚。
- 关键操作有权限校验、租户隔离和失败路径。
- 相关测试、类型检查或构建已运行，并记录结果。
- 数据库迁移、服务重启、真实接口验证如果没有执行，已明确说明。
- 不提交、不推送，除非用户明确要求。

## 10. UI 文案与设置页设计规则

针对「设置页/表单里同类字段逐条重复静态说明」问题的防复现规则：

1. **组级与字段级分工**：组级 hint 说「范围与行为」，字段级 hint 只在「该字段有组级 hint 没覆盖、且界面本身看不出来的信息」时保留。同一句话不在组头和每个字段下各说一遍。
2. **v-for 循环内不放静态说明**：循环渲染的字段（如 5 个术数门类）一律不带逐字重复的提示文案；需要说明就提到循环外的组头说一次，或改成数据驱动（每个条目用自己的数据，如 persona summary）。
3. **自动化护栏**：`pnpm i18n-reuse`（advisory，默认提示不阻断）扫描 `v-for` 循环体内插值文本里的静态 `t('xxx')` 说明键（键名含 hint/tip/note/desc），命中即列出供 review；`pnpm i18n-reuse:strict` 在 CI 阻断。该检查已挂进 `pnpm verify`。
4. **数据兜底文案不算违规**：`xxx ?? t('fallback')`、`:title`/`:aria-label` 属性绑定属于数据驱动或可达性说明，不在检查范围内（脚本只看插值文本节点）。

## 11. 会员 Web 三方登录边界

- Provider 固定映射：Google `50/GOOGLE`、Apple `60/APPLE`、Facebook `70/FACEBOOK`。
- 三方应用作用域：`system_social_client.tenant_id='0'` 是平台共享应用，正整数是租户专属应用。
  有效客户端先查当前租户，找不到再回退平台共享；渠道选择只返回“平台共享 + 当前租户”记录。
- 平台共享应用只允许真实平台超级管理员维护。真实超管按登录用户自身租户中的 `super_admin`
  判定，不能按当前 `tenant-id` 或 `visit-tenant-id` 判定；普通租户管理员不能读取或修改平台应用。
- 租户渠道维护接口必须在服务层校验目标 `tenantId`：自身租户直接允许，其他租户要求
  `system:tenant:visit`，且权限查询必须固定到登录用户自身租户；修改接口禁止更换渠道租户。
- 浏览器入口只能是 `/admin-api/bff/auth/member/social/{provider}/start`；Provider 回调只能是
  `/admin-api/bff/auth/member/social/{provider}/callback`。成功路径直接回 `returnPath`，
  `/oauth/callback/{provider}` 只处理失败展示。
- 网关生成的 `state` 必须一次性消费并与浏览器事务 Cookie 绑定；Google/Apple 的 OIDC
  必须校验 issuer、audience、expiresAt 和 nonce。`returnPath` 只允许站内绝对路径。
- Apple 配置使用当前唯一契约：`config_json` 只保存 `teamId/keyId`，`.p8` 私钥只保存到
  `client_secret_cipher`。不要再写 `privateKey`、`kid`、`agentId`、`publicKey` 回退字段。
- 数据库明文列 `client_secret` 只允许作为历史兼容列存在，新代码不得写入新明文；
  `YUDAO_SOCIAL_SECRET_KEY` 必须稳定，轮换前先迁移密文。
- 生产必须启用 HTTPS、`cookie-secure: true`、显式
  `require-explicit-oauth-origins: true`，并配置公开回调地址与会员 Web 地址。
- 不要在日志中输出授权码、state、id_token、Cookie、Client Secret 或 Apple 私钥。
- 不要按“每个租户都重复创建一套应用”设计。平台共享应用可被所有租户复用，只有确实需要
  独立凭据或独立回调配置的租户才创建专属应用。
- 三方真实登录没有 Provider 凭据时不能宣称已验证；至少运行网关、system、member 和 PC
  社交登录定向测试，并在发布前补真实沙箱登录。
