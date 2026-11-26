# ENV.md · agent-model 工程环境与运维手册

> **读者**：完全不了解本项目的新会话 / 新同事。
> **目标**：读完这一份，能判断「哪个目录是什么、服务怎么起、数据在哪、改完怎么验、哪里会踩坑」，不必翻聊天记录。
> **权威顺序**：`scripts/services.conf`（服务与端口，单一事实源） > 本文 > `docs/history/HANDOFF-*.md`（某次任务的交接） > `环境.md`（原始速记，含密钥明文，**已 gitignore，只在本机**）。
> **最后核对时间**：2026-11-21。（端口运行状态会变，以 `scripts\agent.cmd status` 实测为准）

---

## 1. 这是什么项目

一套 **AI 命理 / 术数在线平台**：用户输入生辰或起卦条件 → 前端本地排盘（八字、紫微、奇门、大六壬、六爻、梅花）→ 盘面交给 AI 生成解读 → 解读可存档、可导出 Word。

两代后端并存：

- **agent-platform**（自研 AI Agent 平台）：技能/智能体对话、SSE 流式、多模型兼容、RAG、会话记忆。端口 **38083**。
- **agent-cloud-mini**（yudao 5.x / Spring Cloud 微服务）：会员、权限、字典、档案、术语词典、文档导出。网关 **38080**，各业务模块 38081~38088。

前端四个入口 + 一个排盘引擎 sidecar（详见第 2 节表格）。

---

## 2. 仓库全景

业务根为 `f:\Workspaces\58部门ai\agent-model\`，集成仓库为
`f:\Workspaces\58部门ai\agent-model\agent-model-workspace\`。业务项目在业务根下，
跨项目脚本、CI、测试编排和文档在集成仓库中。

| 目录 | 是什么 | 技术栈 | 端口 | 可启动 |
|---|---|---|---|---|
| `agent-platform/` | AI Agent 平台后端（技能/智能体对话、LLM 兼容层、RAG、记忆） | **Java 25** + Spring Boot 3 + MyBatis-Plus + PG + Redis | **38083** | ✅ 后端 |
| `agent-cloud-mini/` | yudao 微服务后端（会员/系统/基础设施/IM/支付/AI/**miniapp 业务域**） | **Java 25** + Spring Cloud + Nacos + PG + Redis | 网关 **38080**、system 38081、infra 38082、im 38084、member 38085、pay 38086、ai 38087、**miniapp 38088** | ✅ 后端 |
| `agent-miniapp/` | 小程序 + H5 前端（主战场，含 13 语种 i18n、术语词典、每日一卦、档案） | uni-app + Vue3 + TS + Vite + lunar-typescript | H5 dev **3100**（路径 `/h5/`）、mp-weixin 构建产物 `dist/build/mp-weixin` | ✅ 前端 |
| `agent-miniapp/sidecar/` | **排盘引擎**（八字/紫微/奇门/大六壬/六爻 的算盘服务） | Node + TS（`npm run sidecar:build` 打包） | **39100**（`/healthz`） | ✅ 外部管理，手工起 |
| `agent-hlw-web/` | PC 门户前端（monorepo，包名 `@hlw/pc`，含 AI 解读、档案、导出） | pnpm workspace + Turbo + Vue3 + Vite | dev **3200** | ✅ 前端 |
| `agent-ai-web/` | Agent Platform **控制台**（平台管理后台，package.json 里 name 仍叫 `agent-web`） | Vue3 + Element Plus + Vite | dev **3000**（代理 `/api` → 38083） | ✅ 前端 |
| `agent-sys-web/` | yudao 官方管理后台（账号 admin/admin123） | pnpm + Vue3 + Vite | dev **80**（`.env` 的 `VITE_PORT`） | ✅ 前端 |
| `skills/` | 技能提示词（SKILL.md + 参考文件），平台从 `agent.skills.root` 扫描入库 | Markdown | — | — |
| `agent-model-workspace/scripts/` | **启停/检查脚本**（`agent.cmd` 唯一入口 + `services.conf`） | cmd / PowerShell | — | — |
| `agent-model-workspace/docs/` | 设计与评审文档（`AI解读结果存储与文档导出-评审稿.md` 是当前主设计） | Markdown | — | — |
| `wxminiapp/` | 早期原生微信小程序（历史实现，已被 agent-miniapp 取代） | 原生小程序 | — | 参考 |
| `ziwei-doushu/` | 紫微斗数**参考实现**（引入的第三方/移植工程，用于对拍） | JS | — | 参考 |
| `yudao-cloud/` | yudao 官方源码（参考，非运行物） | Java | — | 参考 |
| `_skilltest/` | 技能测试沙盒（历史） | Node | — | 参考 |
| `.codebuddy/` | IDE 工程数据，**不可删除** | — | — | — |

> 🧹 **根目录只应有以下三类文件**（2026-11-06 已清理过一轮）：
> 1. 文档：`env.md`（入仓）、`环境.md`（本机速记，不入仓）；历史交接与旧评审在 `docs/history/`；
> 2. **活日志**：`ms-<service>.{out,err}.log`、`vite-*.out.log` —— 由运行中的服务写入，**占用中删不掉**；停服务后可删，或直接忽略；
> 3. 根级 npm 包：`package.json` / `pnpm-lock.yaml`（无运行时依赖，只承载 `scripts/quality` 的 pnpm 脚本入口；锁文件统一用 pnpm，CI 走 `pnpm install --frozen-lockfile`）。
>
> 一次性脚本（`stage*.ps1`、`verify-group*.ps1`、`rebuild-miniapp.ps1`、`reinstall.ps1`、`_xf_ws3.mjs`）与 playwright 页面快照（`*.yaml`）已清空。**新产生的一次性脚本请放 `scripts/_*.{ps1,mjs,py}`，用完即删**；数据/参考资料放 `docs/data/`、`docs/reference/`，别再堆在根目录。
> 🧹 参考资料：`docs/reference/i-java-vue3-dev.md`、`docs/reference/metisziwei更新日志.*`（紫微斗数资料）。
> 行政区划底稿 `area.csv` 已于 2026-11-23 移出仓库（运行时数据源是 `system_region` 表），备份在业务根 `backups/workspace-docs-data/`。
>
> ⚠️ **目录名、npm 包名和数据库名是三个不同概念，别混用**：
> - **目录名**：平台控制台为 `agent-ai-web/`，yudao 运维管理后台为 `agent-sys-web/`。
> - **npm 包名**：平台控制台仍为 `agent-web@1.0.0`（见 `agent-ai-web/package.json`），目录改名不改变包名。
> - **PostgreSQL 数据库名**：仍为 `agent-sys`，不会随前端目录改名。JDBC URL 和 `psql -d agent-sys` 保持不变。

---

## 3. 运行架构（一图流）

```
            ┌─ 小程序 / H5 ── agent-miniapp (H5 3100, dist/build/mp-weixin)
用户端 ─────┼─ PC 门户 ────── agent-hlw-web (3200)
            └─ 平台控制台 ─── agent-ai-web (3000)

  agent-miniapp / agent-hlw-web
        │  /app-api/**（会员、档案、术语、导出）
        │  /admin-api/**（管理接口）
        ▼
   yudao-gateway 38080  ──► system 38081 / infra 38082 / member 38085 / miniapp 38088 …
        │                        └── 共用库 agent-sys（PG）
        │  /insight/chat（后端代理 SSE）
        ▼
   agent-platform 38083  ──► LLM（qianwen MaaS / anthropic 兼容，模型 deepseek-v4.1-flash）
        │                     PG 库 agent_platform（会话、技能、模型、日志、RAG）
        │                     Redis 6379（会话/限流）
        ▼
   排盘引擎 sidecar 39100（八字/紫微/奇门/大六壬/六爻算盘，前端 /pan-api 代理到它）

中间件：PostgreSQL 5432 · Redis 6379（密码 123456）· MinIO 9000（桶 agent）· Nacos 8848/9848（namespace=agent）
```

**关键分工（容易搞混）**：
- **排盘在本地/引擎算**（前端算法或 sidecar），**AI 只负责写解读**，不参与计算。
- **提示词在后端拼**（`InsightPromptBuilder`，五门逐字对齐），前端不再持有 prompt（agent-miniapp 里仍有旧的 `prompt.ts`，属待收敛的债务）。
- **档案写 `agent-sys` 库**（`archive_record` / `archive_entry`），**会话写 `agent_platform` 库**（`conversation` / `message`）。

---

## 4. 端口总表（`services.conf` 为源，2026-11-06 实测状态）

| 服务 | 名称 | 端口 | 实测 | 启动方式 |
|---|---|---|---|---|
| PostgreSQL | postgres | 5432 | UP | Windows 服务 / 独立安装（外部管理） |
| Redis | redis | 6379 | UP | 同上（`requirepass 123456`） |
| MinIO | minio | 9000 | — | 同上（桶 `agent`，minioadmin/minioadmin） |
| Nacos | nacos | 8848 / 9848(grpc) / 8080(控制台) | UP | 同上（nacos/nacos，namespace **agent**） |
| 排盘引擎 | sidecar | 39100 | UP | `cd agent-miniapp && npm run sidecar:build && npm run sidecar:start` |
| AI 平台 | platform | 38083 | UP | `agent.cmd start platform` |
| 网关 | gateway | 38080 | UP | `agent.cmd start gateway` |
| 系统模块 | system | 38081 | — | `agent.cmd start system` |
| 基础设施 | infra | 38082 | — | 可选 |
| IM | im | 38084 | — | 可选（opt） |
| 会员 | member | 38085 | — | `agent.cmd start member` |
| 支付 | pay | 38086 | — | 可选（opt） |
| AI 模块 | ai | 38087 | — | 可选（opt） |
| **小程序业务域** | miniapp | 38088 | UP | `agent.cmd start miniapp` |
| 小程序 H5 dev | miniapp-h5 | 3100 | DOWN | `agent.cmd start frontend miniapp-h5` |
| PC 门户 dev | hlw-web | 3200 | UP | `agent.cmd start frontend hlw-web` |
| 平台控制台 dev | ai-web | 3000 | DOWN | `agent.cmd start frontend ai-web` |
| 管理后台 dev | sys-web | 80 | DOWN | `agent.cmd start frontend sys-web` |

> 网络边界：只有 gateway 默认监听 `0.0.0.0:38080`；其余后端服务默认只监听
> `127.0.0.1`。容器或跨机部署时通过 `SERVER_ADDRESS` 与
> `NACOS_DISCOVERY_IP` 显式覆盖，不能把内部服务直接暴露到公网。

#### 本地绕过网关直连服务（仅联调）

测试程序与后端在同一台机器时，不需要修改配置。内部服务虽然不对外监听，但仍可
通过回环地址直接访问：

```text
member  http://127.0.0.1:38085/app-api/member/...
system  http://127.0.0.1:38081/admin-api/system/...
infra   http://127.0.0.1:38082/admin-api/infra/...
miniapp http://127.0.0.1:38088/app-api/miniapp/...
```

受保护接口仍需带 `Authorization: Bearer <accessToken>`；会员接口还要带
`tenant-id: 1`。直连服务使用普通 Bearer Token，不走网关的 BFF HttpOnly Cookie。
示例：

```powershell
curl.exe -H "tenant-id: 1" `
  -H "Authorization: Bearer <accessToken>" `
  "http://127.0.0.1:38085/app-api/member/user/get"
```

如果测试程序在另一台机器，或需要从局域网直接访问，只临时放开目标服务：

```powershell
.\scripts\agent.cmd stop member
$env:SERVER_ADDRESS = '0.0.0.0'
$env:NACOS_DISCOVERY_IP = '10.1.6.35'
.\scripts\agent.cmd start member
```

此时可通过 `http://10.1.6.35:38085/app-api/member/...` 测试。只有网关仍需发现
该服务时才需要 `NACOS_DISCOVERY_IP`；仅由客户端直连时，`SERVER_ADDRESS` 是必须项。
`SERVER_ADDRESS` 只对本次启动进程生效，不会修改仓库或 Nacos 默认值。

测试完成后必须恢复：

```powershell
.\scripts\agent.cmd stop member
Remove-Item Env:SERVER_ADDRESS -ErrorAction SilentlyContinue
Remove-Item Env:NACOS_DISCOVERY_IP -ErrorAction SilentlyContinue
.\scripts\agent.cmd start member
Get-NetTCPConnection -LocalPort 38085 -State Listen
```

最后一行应显示 `127.0.0.1`。直连仅供本地排障，会绕过网关的 CORS、BFF Cookie、
统一限流和外部 Header 清理等能力；生产、测试共享环境和公网不得长期启用。

---

## 5. 中间件详情

| 中间件 | 连接 | 凭据 | 用途要点 |
|---|---|---|---|
| **PostgreSQL 17** | `127.0.0.1:5432` | postgres / postgres | 两个核心库，见下 |
| **Redis** | `127.0.0.1:6379` | 密码 `123456` | 会话、缓存、限流 |
| **MinIO** | `http://10.1.6.35:9000`（本机亦可） | minioadmin / minioadmin | 桶 `agent`（文件上传、语音、图片） |
| **Nacos 3.2.2** | `127.0.0.1:8848`，控制台 `:8080` | nacos / nacos | 命名空间 **agent**；平台注册需 `--spring.profiles.active=dev,nacos` |

**数据库分工（重要）**：

| 库 | 谁在用 | 核心表 |
|---|---|---|
| `agent_platform` | agent-platform | `conversation` `message` `agent_config` `llm_provider` `llm_model` `llm_credential` `llm_call_log` `api_call_log` `knowledge` `file_object` `skill*`（技能扫描表） |
| `agent-sys` | yudao system / member / **miniapp** 共用 | `archive_record`（占档案）`archive_entry`（AI 解读）`archive_tag`（占事类型字典）`miniapp_terminology`（术数术语词典 + 翻译表 + 作用域表）`insight_session`（AI 会话盘面暂存，TTL 2h）`miniapp_insight_persona`（虚拟身份）`miniapp_share`（分享）`miniapp_share_access`（分享访问日志）`miniapp_parse_agent`（智能解析降级链）`document_generated_file`（用户可下载 Word/PDF 目录）`document_export_log`（渲染操作日志） |
查库示例（PowerShell 有编码坑，见第 12 节）：

```powershell
$env:PGCLIENTENCODING='UTF8'
& 'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe' -U postgres -h 127.0.0.1 -d agent-sys -c "select count(*) from archive_record"
```

---

## 6. 开发环境（Windows 单机）

| 组件 | 路径 / 版本 | 备注 |
|---|---|---|
| 工作目录 | `f:\Workspaces\58部门ai\agent-model\` | 所有相对路径以此为根 |
| JDK | **`F:\ProgramFiles\Java\jdk-25.0.2`** | 项目要求 **JDK 25**（`agent-platform/pom.xml` 的 `java.version=25`；`scripts/env.ps1` 的 `$JavaExe` 同为 25。**两者必须一致**，否则报 `class file major version`）。机器上还有 jdk-21，但**只被 Nacos 使用**（`nacos-server.jar`），与业务服务无关。`环境.md` 里「jdk-21 启动 agent-platform」是过时示例，别照抄 |
| Maven | `F:\maven\maven-3.9.16_agent\bin\mvn.cmd` | settings.xml 放行内网 HTTP 仓库；手工装的 yudao BOM 在 `F:\maven\repository\agent\cn\iocoder\cloud\` |
| Node | `F:\ProgramFiles\nvm\nodejs\node.exe`（v22） | 全局 `npx` 同目录 |
| pnpm | 已装（agent-hlw-web / 管理台用） | `npm` 用于 agent-miniapp / agent-ai-web |
| Python | `F:\Python\Python314\python.exe` | 数据脚本、对拍脚本（装了 psycopg2、opencc） |
| PostgreSQL | `F:\ProgramFiles\PostgreSQL\17` | psql 在 `bin\` |
| 浏览器 | Microsoft Edge（自动化用 playwright-core 指定 msedge 路径） | **本机没装 Chrome** |
| 终端编码 | PowerShell 默认 GBK | 中文输出易乱码，见第 12 节 |
| PowerShell | **7.6.10（MSI，`C:\Program Files\PowerShell\7\pwsh.exe`）** + 系统自带 5.1 | 测试脚本要求 pwsh 7：`package.json` 的 `test:*` 与 `scripts/quality/*.ps1` 内部都用 `pwsh` 起子进程，`Get-Content` 按 UTF-8 读中文 JSON，且用到 `[System.IO.Path]::GetRelativePath`。运维脚本（`agent.cmd` → `start/stop/status.ps1`）走 5.1，保持任何 Windows 开箱可跑。**别用 winget 装 MSIX 版**：GitHub 发的 msixbundle 没有 Store 许可，启动报 `0xC0EA0001 找不到可用的应用程序许可证`（本机 `EnableLUA=0`，侧载策略也为空）；要装就用 7.6.10 的 MSI。详见第 12 节 |

---

## 7. 各工程详解

### 7.1 agent-platform（AI 平台，38083）

模块职责（`agent-platform/` 下）：

| 模块 | 职责 |
|---|---|
| `agent-api` | 对外接口：`ChatService`（对话主流程/语言规则/SSE）、`OpenChatController`（`/open/v1/skills/{skill}/chat`、`/open/v1/agents/{agent}/chat`）、技能管理 |
| `agent-core` | Agent 内核：`AbstractAgent`、`CotAgent`、`FunctionCallingAgent`、`MultiAgentOrchestrator`、`AgentEnv` |
| `agent-llm` | 多模型兼容层：`compat/openai` `anthropic` `dashscope` `doubao` `ollama` `volcengine` |
| `agent-tools` | 内置工具：`WebSearchTool` `HttpTool` `CalculatorTool` `CurrentTimeTool` `AskUserQuestionTool` `BusinessQueryTool`（`implements Tool` + `@Component` 即自动注册） |
| `agent-memory` | 会话记忆（短期/摘要） |
| `agent-persistence` | MyBatis-Plus 实体与 Mapper（表见第 5 节） |
| `agent-rag` | 知识库检索 |
| `agent-common` | 公共类型/异常/工具 |
| `agent-bootstrap` | 启动模块，产物 **`agent-bootstrap/target/agent-platform.jar`** |

启动参数：`--spring.profiles.active=dev`（单体，不注册 Nacos）或 `dev,nacos`（注册，供网关路由）。
技能：`agent.skills.root=F:\Workspaces\58部门ai\agent-model\skills`（可 `SKILLS_ROOT` 覆盖），`enabled=true`；改 SKILL.md 后要触发**扫描入库**（控制台/`SkillController` 的 scan 接口），不是自动生效。
语言：`ChatService` 按请求 `locale` 生成「语言要求」段（系统提示词首尾 + 当轮消息尾），支持 13 语种；产物语言名固定用英文（`German` 而非 `Deutsch`）。

### 7.2 agent-cloud-mini（yudao 微服务）

- 模块：`yudao-gateway` + `yudao-module-{system,infra,member,miniapp,im,pay,ai}` + `yudao-framework` + `yudao-dependencies`。
- **本次业务改动集中在 `yudao-module-miniapp`**：占档案、术语词典、AI 解读会话代理（`/app-api/miniapp/insight/*`）、Word 导出（`document/**`）、章节清单/内容画像（`resources/templates/export/*.yaml`）。
- 配置：`application-local.yaml`（Nacos 127.0.0.1:8848 namespace=agent、库 `agent-sys`、Redis）。
- 启动：`--spring.profiles.active=local`（脚本已带）。
- 匿名会员能力保留但当前暂停：`MEMBER_ANONYMOUS_ENABLED` 缺省为 `false`，设备指纹也缺省关闭；未登录纯前端排盘不受影响。
- 打包产物：各模块 `target/*.jar`；**agent-platform 的是 `agent-platform.jar`（放在 agent-bootstrap）**，别混。

### 7.3 agent-miniapp（小程序 / H5，主战场）

- 技术：uni-app + Vue3 + TS + Vite；`lunar-typescript` 做历法；13 语种 i18n（`src/i18n/locales/*.ts`，基准 569 key）；**术数术语词典**（`src/utils/terminology.ts`，前端兜底 + 后端 `miniapp_terminology` 下发）。
- 脚本（`package.json`）：
  - 开发：`npm run dev:h5`（3100，`/h5/` 路径）、`npm run dev:mp-weixin`
  - 构建：`npm run build:h5`、`npm run build:mp-weixin`（产物 `dist/build/mp-weixin`，用微信开发者工具导入）
  - **检查门禁**：`type-check`(vue-tsc) / `i18n:check` / `tpl:check` / `theme:check` / `liuyao:check` / `ziwei:check` / `dlr:check` / `aiNote:check`
  - 引擎：`sidecar:build` / `sidecar:start` / `sidecar:verify`（smoke+parity+golden+sensitivity 全跑）
- **运行时配置 `src/static/config.json`**（H5 可直接改部署目录的这份；小程序是**构建期内联**，改完必须重编）：
  - `apiBaseUrl`：仅 H5/App，网关地址（当前 `http://10.1.6.35:38080`）
  - `mpEndpoints`：仅小程序，按 `develop/trial/release` 区分后端地址，必须 HTTPS 合法域名
  - `memberTenantId: 1`（会员接口的租户号，缺了会被网关拦）
  - `chat` / `bazi` / `liuyao`：技能与智能体名 + `configs` 多组降级
- 页面骨架：`pages/index`（首页，三 tab：命理/六爻/风水，六爻 tab 直跳起卦页）、`pages/liuyao/*`（index 起卦表单 / manual 指定爻 / coin 摇卦 / time 时间 / number 报数 / result 排盘 / daily 每日一卦 / chat AI 解卦 / history）、`pages/bazi/*`、`pages/archive/index`（我的档案/历史记录，含六爻回看）、`pages/community/*`、`pages/login`。
- 上下文传参：**页面间用 storage**（`src/utils/liuyao/context.ts` 的 `liuyao-form` / `liuyao-result` / `liuyao-review`），不用 URL query（盘面 10~30KB）。

### 7.4 agent-hlw-web（PC 门户，3200）

- pnpm + Turbo monorepo，实际应用在 `apps/pc`，共享包 `@hlw/contracts` `@hlw/domain` `@hlw/ui-pc`。
- 脚本：`pnpm dev`（→ `--filter @hlw/pc dev`）、`pnpm build`、`pnpm verify`（lint + boundary + typecheck + test，`test` 单测 334 个）。
- 代理（`apps/pc/vite.config.ts`）：`/admin-api`、`/app-api` → **38080**；`/pan-api` → **39100**（sidecar，去掉前缀）；`/api/files`、`/open` → **38083**。
- 首页导航：`portal-nav.vue` 顶栏为 `1fr auto 1fr` 三列，频道菜单固定中列；不渲染假搜索框，
  未登录右侧显示“登录”，已登录显示昵称并链接 `/account/profile`。
  首页文案与卡片来自 `agent-sys.miniapp_home_block`（如 `code = home.channel-cards` 的
  `payload.title` / `payload.sub`），后台在 系统维护 → 内容管理 → 首页区块 维护。
- AI 解读链路：`ai/insight-chat.ts` → 后端 `/app-api/miniapp/insight/chat`（建会话 → 逐组降级 → SSE）；章节清单从 `/insight-sections` 拉取。
- 虚拟身份：`ai/insight-persona.ts` 拉 `/app-api/miniapp/insight/personas?module=xxx`（`miniapp_insight_persona`，
  每门类 `is_default` 一个默认）；选择器 `ai/insight-persona-picker.vue` 在统一结果态入口与解读页出现，
  选择记在 `localStorage`（`hlw.persona.<module>`）。5 个门类统一使用 `ai/insight-launch.vue`：
  只有盘面结果存在时显示「解读视角 + 标准/深度 + 开始解读」，未排盘不显示 AI 操作。
  点击解读只使用当前盘面，禁止隐式重排；表单变化导致 `isResultStale` 时入口禁用，
  用户显式重新排盘后才恢复。
- 智能解析填充（文本）：`ai/parse-text.ts` 取 `/app-api/miniapp/insight/parse-agents?module=xxx` 的降级链
  （`miniapp_parse_agent`，按 sort 升序），依次 POST `/open/v1/agents/{agentName}/chat`（SSE）；
  前端入口 `ai/parse-intake.vue`，5 个起盘表单均已接入并位于表单顶部，解析结果只回填表单、不自动排盘。
  解析中只显示本地化状态文案，不展示模型原始流；取消会中止降级链查询和模型请求，旧请求晚到也不能回填。
  结构化契约支持姓名、性别、出生/起局地、历法、闰月、日期时间、所问之事和分类候选；
  缺字段时保留表单原值，八字/紫微只在日期完整时覆盖生日，六爻/奇门/大六壬只在日期和
  时间完整时覆盖起局时刻。`bazi-voice*` 的超集契约由平台迁移 `V45` 固化。
- 预览身份能力保留但当前暂停：普通开发、staging、生产默认关闭，不再因 dev 模式自动开启。
- e2e 构建模式 `.env.e2e` 显式带 `VITE_PREVIEW_IDENTITY_ENABLED=true`（否则页面交互用例会停在登录页）；该值仅用于 E2E。

### 7.5 agent-ai-web（平台控制台，3000）

- Vue3 + Element Plus；`VITE_BACKEND_URL=http://localhost:38083`，代理 `/api` `/actuator` `/v3/api-docs` `/swagger-ui`。
- 打包：`npm run build`（`vue-tsc --noEmit && vite build`）；e2e：`npm run e2e`。
- 部署在子路径时用 `VITE_BASE_PATH`（vite 里会归一为 `/xxx/`，并把每个路由复制一份 `index.html` 做深链回退）。

### 7.6 sidecar（排盘引擎，39100）

- 位置 `agent-miniapp/sidecar`，`npm run sidecar:build` 用 esbuild 打包到 `sidecar/dist/sidecar.mjs`。
- **由 `agent.cmd` 托管**（`services.conf` 里 `type=backend`、`runtime=node`）：`agent.cmd start sidecar` 会在产物缺失或比 `sidecar/src`、`src/utils` 旧时自动重打包，然后以 `TZ=Asia/Shanghai`、`SIDECAR_PORT=39100` 直接起 `node sidecar/dist/sidecar.mjs`；`stop` / `restart` / `status sidecar` 同样可用。手工起仍是 `npm run sidecar:start`（记得自己设 `TZ`）。
- 提供 `/healthz`、`/modules`、`/modules/{id}/enabled`、`/cast`、`/derive`；PC 端经 `/pan-api` 代理，小程序端直连（配置在 `config.json` 或代码常量）。
- 引擎没起时前端表现为**排盘全部 500「排盘服务不可用」**（vite 代理连不上上游），先 `agent.cmd status` 看 39100。
- **进程必须设 `TZ=Asia/Shanghai`**：入参按东八区墙钟解释，容器默认 UTC 会整盘偏 8 小时（`/healthz` 会回显 tz 便于核对）。
- 2026-11-22 该目录源码曾整体缺失（从未入 git），已按 Java `RemoteSidecarEngine` 契约 + 设计文档重建，并用 `sidecar:verify` 四层校验（smoke / parity / golden / sensitivity）确认五门结果与前端页面直调逐字段一致。

### 7.7 skills（技能提示词）

当前：`bazi-skill` `bazi-mbtifenxi-skill` `ziwei-skill` `ziwei-sihua-skill` `ziwei-pattern-skill` `qimen*`（5 个奇门变体）`daliuren-skill` `liuyao-skill` `mingpan-skill` `horosa-skill` `chart-caption` `autodev-skill` `pdf-extract`。
规则：平台扫描 `agent.skills.root` **增量同步进库**，对话时按 `skillName` 命中；**奇门目前未部署到平台**（能导出、不能对话，见 `docs/history/HANDOFF-20261106.md` §5）。

---

## 8. 命令速查

### 8.1 服务（唯一入口 `scripts\agent.cmd`）

```bat
cd /d f:\Workspaces\58部门ai\agent-model

scripts\agent.cmd status                  :: 全部服务（端口 + HTTP 健康）
scripts\agent.cmd status backend           :: 只看后端
scripts\agent.cmd status --no-health       :: 只探端口（快）
scripts\agent.cmd start                    :: 起全部后端（gateway/system/infra/member/miniapp/platform…）
scripts\agent.cmd start platform           :: 起单个
scripts\agent.cmd start system,gateway     :: 起多个（逗号或空格）
scripts\agent.cmd start frontend hlw-web   :: 起前端 dev
scripts\agent.cmd build all                :: 构建全部前端
scripts\agent.cmd stop all                 :: 停后端 + 前端（不减中间件）
scripts\agent.cmd restart platform         :: 停再起
scripts\agent.cmd start platform -Rebuild  :: 带打包再起（-DryRun 只看不做）
```

### 8.2 后端打包（改 Java 后必须）

```bat
cd /d f:\Workspaces\58部门ai\agent-model\agent-platform
F:\maven\maven-3.9.16_agent\bin\mvn.cmd -B -pl agent-bootstrap -am -DskipTests clean package
:: 产物：agent-bootstrap\target\agent-platform.jar
```

**三条铁律**（都是实测踩过的）：
1. 先 `scripts\agent.cmd stop platform` 再打包——运行中的进程锁住 jar，`package` 会静默不更新。
2. 必须带 **`clean`**：`agent-bootstrap` 自身源码没变时，maven-jar-plugin 会跳过重打，jar 里嵌的仍是旧 `agent-api`。
3. 起服务用脚本（带 `--spring.profiles.active=dev`），别裸 `java -jar`。

`agent-cloud-mini` 的 Spring Boot 服务同理：必须先
`scripts\agent.cmd stop system`，再在 `agent-cloud-mini` 下执行
`mvn -B -pl yudao-module-system/yudao-module-system-server -am -DskipTests clean package`，
最后 `scripts\agent.cmd start system`。Windows 会锁住运行中的可执行 jar：
若在服务未停止时打包，Maven 可能已生成薄 jar，却在 `repackage` 改名阶段失败，
留下没有 `BOOT-INF/lib` 和 `Main-Class` 的半成品。旧进程随后懒加载类时会出现
“静态资源映射 / Tomcat 打包突然异常”的假象。遇到构建失败时不得启动该 jar；
应停止进程、执行 `clean package`，并确认 `BOOT-INF/lib` 非空后再启动。

### 8.3 前端

```bat
:: 小程序 H5
cd /d f:\Workspaces\58部门ai\agent-model\agent-miniapp
npm run dev:h5                    :: http://localhost:3100/h5/
npm run type-check & npm run i18n:check & npm run tpl:check
npx uni build -p mp-weixin        :: 产物 dist/build/mp-weixin

:: PC 门户
cd /d f:\Workspaces\58部门ai\agent-model\agent-hlw-web
pnpm dev                          :: http://localhost:3200
pnpm verify                       :: lint + boundary + typecheck + test

:: 平台控制台
cd /d f:\Workspaces\58部门ai\agent-model\agent-ai-web
npm run dev                       :: http://localhost:3000
```

---

## 9. 配置与密钥

| 位置 | 内容 |
|---|---|
| `agent-platform/agent-bootstrap/src/main/resources/application.yml` | 端口 38083、PG `agent_platform`、Redis、Nacos 默认关 |
| `…/application-dev.yml` | Nacos 连接默认值（8848/namespace agent）、技能 root、开关 |
| `…/application-nacos.yml` | 开启注册（只写开关，单一来源）；启动带 `dev,nacos` 才生效 |
| `agent-cloud-mini/**/application-local.yaml` | 库 `agent-sys`、Nacos、Redis |
| `agent-miniapp/src/static/config.json` | 前端运行时：apiBaseUrl / mpEndpoints / memberTenantId / 技能降级组 |
| `agent-hlw-web/apps/pc/vite.config.ts` | 开发代理表（改后端地址只改这里） |
| `agent-ai-web/.env.development` | `VITE_BACKEND_URL=http://localhost:38083` |
| 模型接入 | qianwen MaaS：OpenAI 兼容 `https://maas.qianwenaiapi.com/compatible-mode/v1`、Anthropic 兼容 `.../apps/anthropic`；模型 **deepseek-v4.1-flash**；API Key 读环境变量 `QIANWEN_API_KEY`（本机明文见 `环境.md`，该文件不入仓） |
| 账号 | 管理台 admin/admin123；Nacos nacos/nacos；PG postgres/postgres |
| 会员登录 | 短信验证码一次性，先 `send-sms-code`，2 秒后用 `9999`；token 约 2 小时过期 |

### 9.1 安全密钥管理

`scripts/start.ps1` 启动前会调用 `scripts/security-keys.ps1`：

- 优先读取环境变量 `YUDAO_SECURITY_MFA_ENCRYPTION_KEY`、`YUDAO_SECURITY_BFF_ENCRYPTION_KEY`、`YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET`、`YUDAO_SOCIAL_SECRET_KEY`。
- 本地 Windows 开发环境在变量缺失时，将旧 `services.conf` 密钥迁移一次，并用 DPAPI CurrentUser 写入 `scripts/.secrets/`。
- 生产不得使用 `scripts/.secrets/`，必须由密钥管理系统或部署平台注入环境变量。
- `application.yaml` 与 `application-local.yaml` 只保留环境变量占位符，不再保留可预测的默认密钥；绕过 `start.ps1` 手工启动会因密钥缺失而 fail-fast。
- 任一密钥缺失或少于 32 字符时启动失败，不允许回退到源码默认密钥。

认证告警默认每分钟扫描一次；Webhook 地址由
`YUDAO_SECURITY_ALERTS_WEBHOOK_URL` 提供。本机可使用
`scripts/start-auth-webhook-test-receiver.ps1` 启动本地接收器，日志写入
`logs/auth-webhook-test.jsonl`，用于验证 UTF-8 JSON、告警类型和 HMAC 签名。
管理端入口为“系统日志 → 登录日志 → 安全告警”。

### 9.2 PC 门户身份模式、Host 与动态公网 IP

#### `portalIdentityMode`

`portalIdentityMode` 只属于 `agent-hlw-web` PC 门户，不是后端登录开关。它决定同一套页面
使用哪类身份：

| 值 | 身份来源 | 接口前缀 | 典型用途 |
|---|---|---|---|
| `admin` | `system_users` + ADMIN 角色/菜单 | `/admin-api` | 运维后台、管理端 |
| `member` | `member_user` + MEMBER 角色/菜单 | `/app-api` | 面向普通会员的门户 |

优先级从高到低：

1. 部署目录中的运行时文件 `agent-hlw-web/apps/pc/public/config.json`；构建后位于
   `dist/config.json`。修改后刷新页面即可生效，不需要重新构建。
2. 构建期变量 `VITE_PORTAL_IDENTITY_MODE`。
3. 代码缺省值 `member`。

源码中的当前值是：

```json
{
  "portalIdentityMode": "admin"
}
```

运行时值非法（不是 `admin` / `member`）会明确报错；`config.json` 下载或解析失败时
回落到构建期值。管理员和会员分别使用 `hlw_bff_session_admin` 与
`hlw_bff_session_member`，同一浏览器可以同时保留两套会话。切换模式会自动使用
对应身份；目标身份尚未登录时才需要登录，不需要手工清理 Cookie。

#### `server.allowedHosts`

项目中的 `server.allowedHosts` 是 **Vite 开发服务器**参数，见：

- `agent-hlw-web/apps/pc/vite.config.ts`
- `agent-sys-web/vite.config.ts`

当前两处均设置为 `true`。这是为了在家用电脑的公网 IP、机器名（如 `yunshua`）
和临时域名发生变化时，不让 Vite 报 `Blocked request. This host is not allowed`。
它不会进入生产 `dist`，生产静态站点也不读取它。

使用边界：

1. `allowedHosts: true` 只允许用于本机、可信局域网或临时联调。不要把 Vite
   dev server 直接暴露到公网。
2. 生产必须发布 `pnpm build` 的静态产物，由 Nginx、Caddy 或云负载均衡托管。
3. 动态公网 IP **不需要**写进前端代码。Nginx 可用 `server_name _;`（或明确的
   域名列表），并把站点的 `/admin-api`、`/app-api` 同源转发到网关 38080。
4. 反向代理必须保留浏览器的 `Host`；有条件时显式设置
   `X-Forwarded-Host $host`、`X-Forwarded-Proto $scheme`。前端请求 `/admin-api`
   时，`host: true` 只负责监听地址，不应把 API 改成另一个域名或端口，否则浏览器
   会把 Cookie 请求判为跨站。
5. BFF 默认只接受显式白名单 Origin，或 **Origin 与当前请求 Host 完全相同**的
   同源请求。动态 IP/机器名靠这条同源规则访问；跨站 Origin 仍返回 403。
   若外层反向代理会改写 Host，必须把最终用户访问的完整 Origin 加入
   `yudao.security.bff.allowed-origins`，不能要求用户逐个改前端配置。
6. 租户渠道解析顺序为：`host:port` 精确匹配 → 同主机不带端口匹配
   （适配 `yunshua:3200` 对应已配置的 `yunshua`）→ 当前 `tenant-id` 的默认 PC
   渠道。端口级渠道仍优先，不会被主机级配置覆盖。

本地地址示例：

```text
http://localhost:3200       PC 门户
http://yunshua:3200         hosts 指向本机时的机器名访问
http://<当前公网IP>:3200    仅可信临时联调，禁止直接开放 dev server
```

若出现 Host 被拒，先确认访问的是 Vite dev server 还是生产静态站点；生产环境
应检查外层 Web 服务器和网关的 Host/Origin 转发，而不是修改 `vite.config.ts`。

---

## 10. 数据表速查（写代码前先确认表名）

**agent_platform**：`conversation` `message` `message_file` `agent_config` `agent_model_binding` `llm_provider` `llm_model` `llm_credential` `llm_call_log` `api_call_log` `app_client` `generation_task` `file_object` `knowledge` + 技能表。

**agent-ai-web**：
- `archive_record`（占档案主表：`divination_type` 1命理/5六爻/6梅花…、`chart_input` 输入原文、`chart_snapshot` 盘面快照、`chart_time`、`group_id`）
- `archive_entry`（AI 解读；`conversation_id/turn_index/client_message_id/content_hash` 记录生成身份与幂等，`skill_name` 是**生成列**，别直接 insert，写 `gen_meta`）
- `archive_tag`（占事类型字典，type=1 且 id 前缀 `ly-` 是六爻）
- `miniapp_terminology` / `_translation` / `_scope`（术语词典：卦名、干支、六亲、六神、十神…，`code` 如 `gua.qian-kun`）
- `insight_session`（盘面暂存，TTL 2h）、`document_generated_file`（历史文件目录）、`document_export_log`（渲染操作日志）

---

## 11. 质量门禁与自测

| 范围 | 命令 | 当前基线 |
|---|---|---|
| 小程序类型 | `cd agent-miniapp && npm run type-check` | 0 error |
| 小程序 i18n | `npm run i18n:check` | 13 语种 / 569 key 占位符一致 |
| 小程序模板 | `npm run tpl:check` | 43 组件 |
| 小程序构建 | `npx uni build -p mp-weixin` | Build complete |
| PC 门户 | `cd agent-hlw-web && pnpm verify` | 334 单测 / lint 0 / typecheck 0 / boundary 通过 |
| 后端单测 | `cd agent-cloud-mini && mvn -pl yudao-module-miniapp/yudao-module-miniapp-server test` | 文档域 99 通过 |
| 引擎 | `cd agent-miniapp && npm run sidecar:verify` | smoke+parity+golden+sensitivity |

改前端文案/模板后**至少跑** `type-check + i18n:check + tpl:check`；改后端必须 `clean package` 重启并实测接口；改盘面算法必须与在线平台对拍（历史上用元亨利贞 `p.china95.com` 做 44 案例逐字段对拍）。

---

## 12. 已知坑（按踩中频率）

1. **运行中进程锁 jar**：不停服务就打包，jar 不更新且无报错。→ 先 `stop`。
2. **必须 `clean package`**：否则 maven 跳过重打，jar 里是旧模块（现象：改了代码行为没变）。
3. **多租户拦截器自动加 `tenant_id`**：新建表不登记 `yudao.tenant.ignore-tables` 会 500；单元测试（Mapper mock）发现不了，必须真机验证。
4. **两套 Jackson**：HTTP 层 Jackson 3（`tools.jackson`），文档域 Jackson 2（`com.fasterxml`）。VO 里直接写 `com.fasterxml...JsonNode` 会 500，用 `Object` 接再转。
5. **PowerShell 编码**：终端 GBK，中文输出/中文 SQL 易乱码或引号报错。→ 脚本输出写 UTF-8 文件再读；SQL 写成 `.sql` 文件 `psql -f` 并设 `PGCLIENTENCODING=UTF8`；`$pid` 是只读变量。**5.1 的 `Get-Content -Raw` 按 GBK 解码 UTF-8 文件**，读 `docs/testing/100-catalog/*.json` 会 `ConvertFrom-Json` 失败（报错位置在几千字符之后，看不出是编码问题）；5.1 写 `-Encoding utf8` 还带 BOM，Node 侧读要 `utf-8-sig`。
5b. **别用 winget 装 PowerShell 的 MSIX 版**：`winget install Microsoft.PowerShell` 装的是 GitHub 的 msixbundle，本机没有对应 Store 许可，启动报 `0xC0EA0001 找不到可用的应用程序许可证`（`EnableLUA=0` + 侧载策略为空时必现）。装 7.6.10 的 MSI（`/qn /norestart ADD_PATH=1`），装到 `C:\Program Files\PowerShell\7`，不走 MSIX 许可。卸载坏包用 `Get-AppxPackage -Name Microsoft.PowerShell | Remove-AppxPackage`，否则残留别名会抢先命中。
6. **`playwright-cli` 默认找 Chrome**（本机没有）→ `--browser=msedge`；playwright-core 需显式 `executablePath`。
7. **dev 代理指向 gateway**：gateway 没起时「登录点了没反应」，vite 日志是 `ECONNREFUSED /app-api`。
8. **`skill_name` 是生成列**：`insert into archive_entry(... skill_name ...)` 报错，写 `gen_meta = jsonb_build_object('skill','bazi')`。
9. **SSE 必须关代理缓冲**：nginx/网关加 `proxy_buffering off`，否则「打字机效果」失效。
10. **时间起卦年支口径**：农历年（正月初一分界），不是八字立春；闰月按本月序数取数；公历口径是「年+月+日+时(+分)数字直加」。改动必须与 china95 对拍。
11. **小程序 config.json 是构建期内联**：改部署目录里的只对 H5 生效，小程序要重编。
12. **`.codebuddy/` 不可删**（IDE 工程数据）。
13. **`services.conf` 增删服务只改这一行**，start/stop/status 自动生效；字段不能留空（用 `-`）。
14. **改共享热路径要验「没被改的那条路」**（例：SSE 转发改按行处理后，既要验 ERROR 帧也要验正常 TEXT 帧）。
15. **PostgreSQL 不能使用 MySQL 校验语句**：Druid 的 `validation-query` 必须是 `SELECT 1`，写成 `SELECT 1 FROM DUAL` 会造成连接校验失败和连接池耗尽。
16. **Nacos 远端配置必须与仓库同步且保存为纯 YAML**：不能把 Nacos 接口响应对象或带 `@{...}` 文本直接发布为配置；修改监听、Actuator、Druid 后，仓库 YAML 与 namespace `agent` 下的 `<服务名>-local.yaml` 都要核对。

---

## 13. 常见任务怎么做

| 任务 | 步骤 |
|---|---|
| 加一个前端页面 | agent-miniapp：`src/pages/...` + `src/pages.json` 注册 + i18n 三语（zh-CN/zh-TW/zh-yue 真文案，其余英文兜底）+ 跑三项检查 |
| 加一个术数术语 | 后端 `miniapp_terminology` 插主表 + `_translation` + `_scope`（或用后台），前端 `src/utils/terminology.ts` 兜底表同步；`code` 用 `类型.标识`（如 `gua.qian-kun`） |
| 改 AI 解读提示词 | 后端 `InsightPromptBuilder`（唯一权威），跑 golden 测试；agent-miniapp 里旧 `prompt.ts` 是待收敛债务 |
| 加一个技能 | `skills/<name>/SKILL.md` → 平台扫描接口入库 → `config.json` 的 `configs` 里配 `skillName` |
| 新增后端服务 | `services.conf` 加一行（name\|type\|port\|health\|image\|optional\|jar\|args\|workdir）→ `agent.cmd status` 立即可见 |
| 排查「页面没数据」 | ① `agent.cmd status` ② 网关 38080 是否 UP ③ 该模块 jar 是否最新（clean package）④ `C:\Users\Administrator\logs\<app>.log` 与仓库根 `ms-*.out.log` |

---

## 14. 会员 Web 三方登录（Google / Apple / Facebook）

会员 PC 登录使用网关 BFF 全页 OAuth，不依赖第三方 JS SDK：

```text
/admin-api/bff/auth/member/social/{provider}/start
  -> Provider
  -> /admin-api/bff/auth/member/social/{provider}/callback
  -> member-server /app-api/member/auth/social-login
  -> 网关建立 HttpOnly BFF 会话
  -> 返回 returnPath
```

固定值：

| Provider | socialType | providerCode |
|---|---:|---|
| Google | 50 | `GOOGLE` |
| Apple | 60 | `APPLE` |
| Facebook | 70 | `FACEBOOK` |

生产回调地址必须与 Provider 控制台完全一致：

```text
https://<public-domain>/admin-api/bff/auth/member/social/google/callback
https://<public-domain>/admin-api/bff/auth/member/social/apple/callback
https://<public-domain>/admin-api/bff/auth/member/social/facebook/callback
```

网关生产环境必须显式配置：

```text
YUDAO_SECURITY_BFF_ENCRYPTION_KEY
YUDAO_SECURITY_BFF_OAUTH_CALLBACK_BASE_URL
YUDAO_SECURITY_BFF_MEMBER_WEB_BASE_URL
```

并设置 `yudao.security.bff.require-explicit-oauth-origins: true`。本机 HTTP 联调才允许
`cookie-secure: false` 和关闭显式 Origin 要求，不得带入生产。

系统服务使用 `YUDAO_SOCIAL_SECRET_KEY` 对 `system_social_client.client_secret_cipher`
做 SM4 加密。该密钥必须稳定；更换前必须先完成密文迁移和重新加密。

三方应用作用域：

- `system_social_client.tenant_id = '0'`：平台共享应用，所有租户均可复用；
- `tenant_id = 正整数`：租户专属应用，仅所属租户可见和可选；
- 生效顺序：当前租户专属应用优先，未配置时回退平台共享应用；
- 平台共享应用只允许真实平台超级管理员维护。真实超管按登录用户自身租户中的
  `super_admin` 判断，不受 `visit-tenant-id` 跨租户访问影响；
- 渠道三方应用下拉框返回平台共享与当前租户专属两类记录，并显示 `scope`；
- `tenant-channel` 维护接口默认只能操作登录用户自身租户；跨租户访问要求
  `system:tenant:visit`，该权限按登录用户自身租户判断，不能使用访问租户的权限缓存；
- 渠道修改接口不允许变更所属租户，越权统一返回 `1_002_015_010`；
- 迁移脚本：`agent-cloud-mini/sql/postgresql/system_social_client_platform_shared_20261121.sql`。

Apple 新契约不兼容旧字段：

- `config_json` 只保存 `{"teamId":"...","keyId":"..."}`
- `.p8` 私钥只保存到 `client_secret_cipher`
- 不再写入或读取 `agentId`、`publicKey`、`privateKey`、`kid` 作为 Apple 配置回退

数据库迁移：

```text
agent-cloud-mini/sql/postgresql/system_social_type_oauth_providers_20261120.sql
```

迁移已执行并复跑通过：OAuth 扩展字段存在，`client_secret` 允许为空，
Google/Apple/Facebook 的字典项 `50/60/70` 已启用。完整接入、Provider 控制台、
Cookie/CORS、故障排查见 `docs/history/social-login-integration-and-operations.md`。

尚未使用真实 Provider 凭据完成端到端登录；发布前必须补测 Google、Apple 和 Facebook。

## 15. 国际手机号区号（2026-11-20）

`system_region` 的国家层（`region_level = 0`）新增三个字段：

| 字段 | 类型 | 用途 |
|---|---|---|
| `phone_code` | `varchar(16)` | E.164 国家区号，保留前导 `+`，例如 `+86`、`+1` |
| `phone_code_enabled` | `smallint` | 是否出现在登录区号下拉框，`1` 启用、`0` 停用 |
| `phone_sort` | `integer` | 登录下拉框独立排序，与出生地地区树的 `sort` 分离 |

公开接口：

```text
GET /system/area/phone-codes
```

会员登录、注册、重置密码和运维端相关手机号入口共用该区号能力。中国大陆号码继续按
11 位手机号存储；境外号码统一规范为 E.164（含 `+` 国家码）。前端使用
`libphonenumber-js/max`，后端用 Google `libphonenumber 8.13.55` 做最终校验。
国际短信能否实际送达取决于短信服务商是否开通对应国家线路，不能仅凭区号启用就认为可发送。

迁移：

```text
agent-cloud-mini/sql/postgresql/system_region_phone_code_20261120.sql
```

迁移已执行并复跑通过；幂等复跑结果为 `UPDATE 0`。脚本会先删除无代码依赖的
`public.v_member_registered` 视图，再修改 `member_user.mobile` 等字段类型，避免 PostgreSQL
的视图依赖阻塞。当前库实际存在 13 个种子国家（CN、US、CA、GB、AU、SG、JP、KR、MY、TH、
FR、DE、RU）；HK、MO、TW 因 `system_region` 当前没有对应国家层记录而未被更新，迁移脚本
不会凭空插入地区。

---

## 16. 文档索引

| 文档 | 用途 |
|---|---|
| `env.md`（本文） | 环境/运维总览，给新会话起步用 |
| `docs/testing/README.md` | 新人必须执行的测试分层、环境与数据、P0 矩阵、CI/CD 门禁、发布与回滚流程 |
| `docs/design/README.md` | 以当前代码为准重新整理的当前功能设计基线、需求编号、歧义登记和测试追踪入口 |
| `用户权限安全维护手册.md` | 新手可执行手册：系统用户/会员、租户、角色、菜单、注册审批、MFA、会话、开关、巡检 SQL 与故障排查 |
| `docs/history/social-login-integration-and-operations.md` | Google/Apple/Facebook 会员 Web 登录的架构、Provider 配置、环境变量、SQL、Cookie/CORS 与排障 |
| `docs/history/AI解读结果存储与文档导出-评审稿.md` | **当前主设计**：章节清单、内容画像、提示词后端化、SSE 代理、导出 |
| `docs/history/HANDOFF-*.md` | 某次任务的交接（进度/缺口/坑），任务性内容 |
| `环境.md` | 开发者原始速记：模型 Key、nginx 配置、密码方案、Maven 手工装包记录。**含明文凭据，已 gitignore，只在本机**；要共享的内容先脱敏再写进本文 |
| `docs/{liuyao,qimen,daliuren}-design.html` | 各门排盘设计稿 |
| `scripts/services.conf` | 服务/端口/启动方式的**唯一事实源** |

---

**修改本文的时机**：新增/删除服务、端口变化、中间件地址变化、打包/启动命令变化、踩到新的坑。改完请同步更新顶部「最后核对时间」。
