# Agent Model 配置手册

> 适用工程：`agent-model`  
> 最后核对：2026-11-09  
> 读者：第一次接手本项目的开发、测试、运维人员  
> 范围：认证模式、Web BFF、管理员/会员、租户渠道、菜单权限、短信/邮箱/第三方登录、Host、Nacos 和前端运行地址

---

## 1. 先记住五句话

1. `portalIdentityMode` 只属于 `agent-hlw-web` PC 门户，不是后端全局开关，也不在 Nacos 中。
2. `portalIdentityMode=admin` 登录系统管理员；`portalIdentityMode=member` 登录当前租户会员。
3. `agent-sys-web` 固定走管理员身份；`agent-miniapp` 固定走会员身份；`agent-ai-web` 是 Agent Platform 控制台，不使用这套 `portalIdentityMode`。
4. 管理员和会员不是同一个账号体系。切换 `portalIdentityMode` 不会自动改变租户、角色、套餐或菜单授权。
5. 改配置前先确认“运行时真正读取的是哪一层”。后端通常受 Nacos 和启动参数覆盖；前端则区分构建期 `.env` 与部署期 `config.json`。

---

## 2. 工程与身份模式总览

| 工程/入口 | 默认端口 | 身份模式 | 是否读取 `portalIdentityMode` | 说明 |
|---|---:|---|---|---|
| `agent-mail-sender` | 38090 | 无用户身份 | 否 | Java 21 独立邮件发送器，仅监听本机，兼容旧 SMTP TLS |
| `agent-hlw-web` | 3100 | `admin` / `member` | 是 | 同一个 PC 产物可按部署切换管理员或会员 |
| `agent-sys-web` | 80 | 固定 `admin` | 否 | yudao 管理后台，始终调用管理员认证 |
| `agent-miniapp` | H5 5173 | 固定 `member` | 否 | H5、App、微信小程序共用会员端代码 |
| `agent-ai-web` | 3000 | Agent 平台自己的控制台 | 否 | 使用 `agent-platform` 接口，不是会员 BFF |
| `yudao-gateway` | 38080 | BFF/Token 网关 | 否 | 承载 `/admin-api`、`/app-api` 和 `/bff/auth` |
| `system-server` | 38081 | 管理员、认证基础设施 | 否 | `system_users`、角色、菜单、邮箱/短信验证码 |
| `member-server` | 38085 | 会员 | 否 | `member_account`、`member_user`、租户会员密码 |
| `miniapp-server` | 38088 | 会员 | 否 | 会员 Web 菜单、档案、AI 解读、导出 |
| `agent-platform` | 38083 | Agent/LLM 服务 | 否 | 只有外部 API 鉴权，不是 Web 用户认证 |

### 2.1 最容易混淆的三个“身份”

| 名称 | 实际含义 | 在哪里配置 |
|---|---|---|
| `portalIdentityMode` | hlw-web 选择管理员或会员登录 | `apps/pc/public/config.json` |
| `VITE_PREVIEW_IDENTITY_ENABLED` | 本地预览身份，绕过真实登录；能力保留、当前暂停 | 构建环境变量；默认 false，仅 E2E/UI 调试显式 true |
| `agent.open.auth-enabled` | Agent Platform `/open/v1/**` 的机器调用密钥开关 | `agent-platform` YAML/环境变量 |

`VITE_PREVIEW_IDENTITY_ENABLED=true` 不是“会员登录”，而是“无后端的本地预览身份”，会获得前端全权限视图。当前普通开发、staging、生产全部默认关闭；只有 Playwright E2E 和无后端 UI 调试显式开启。

### 2.2 当前命名基线

| 旧名称（仅用于识别历史资料） | 当前名称 | 说明 |
|---|---|---|
| `authMode` | `portalIdentityMode` | PC 门户身份模式，部署期可切 |
| `VITE_AUTH_MODE` | `VITE_PORTAL_IDENTITY_MODE` | 身份模式构建兜底 |
| `VITE_AUTH_BYPASS` | `VITE_PREVIEW_IDENTITY_ENABLED` | 本地预览身份开关 |
| `VITE_API_BASE_URL`（hlw-web） | `VITE_ADMIN_API_BASE_URL` | 管理员接口构建兜底 |
| `VITE_APP_API_BASE_URL` | `VITE_MEMBER_API_BASE_URL` | 会员接口构建兜底 |
| `VITE_PAN_API_BASE_URL` | `VITE_DIVINATION_ENGINE_BASE_URL` | 排盘引擎构建兜底 |
| `VITE_TENANT_ID` | `VITE_FALLBACK_TENANT_ID` | 仅渠道未返回租户时使用 |
| `host-routing.on-unmatched-host` | `host-resolution.on-unmatched-host` | Host 未匹配策略 |
| `CURRENT_TENANT` | `REQUEST_TENANT` | 使用请求 `tenant-id` |
| `USE_PENDING_TENANT` | `PENDING_ASSIGNMENT_TENANT` | 使用待分配租户 |
| `PC_HOST` / `WEB_HOST` | `ADMIN_WEB_HOST` / `MEMBER_WEB_HOST` | 区分管理端与会员 Web |
| `SMS` 登录方式 | `SMS_CODE` | 明确这是短信验证码 |
| `expireMinutes` | `expireSeconds` | 配置和实际过期统一用秒；邮件模板使用后端派生的 `expireMinutes` 展示 |

hlw-web 的模块降级白名单位于 `config.json.menu.fallbackModules`，不再使用顶层
`publicModules` / `fallbackModules`。

---

## 3. `portalIdentityMode` 的准确影响

### 3.1 对照表

| 影响项 | `admin` | `member` |
|---|---|---|
| 登录主体 | `system_users` 管理员 | 当前租户的 `member_user` |
| BFF 会话 `userType` | `2` | `1` |
| 业务主接口前缀 | `/admin-api` | `/app-api` |
| 用户信息接口 | `/system/auth/get-permission-info` | `/member/user/get` |
| 菜单来源 | 管理员角色授权的系统菜单 | `/miniapp/menu/list?platform=web` |
| 权限码来源 | 管理员角色的系统权限 | `/miniapp/menu/permissions?platform=web` |
| 角色来源 | `system_user_role → system_role(ADMIN)` | `member_user_role → system_role(MEMBER)` |
| 手机号密码 | 不支持该会员方式 | 支持，校验当前租户会员凭据 |
| 登录名密码 | 使用管理员用户名 | 使用 `member_account` 全局登录名 + 当前租户密码 |
| 邮箱密码 | 管理员邮箱 + 管理员密码 | 会员邮箱 + 当前租户会员密码 |
| 邮箱验证码 | 管理员场景 `1` | 会员场景 `11` |
| 邮箱注册 | hlw-web 不提供 | 支持，会员注册场景 `12` |
| 短信验证码 | 管理员场景 `21` | 会员场景 `1` |
| 第三方登录 | 管理员第三方身份 | 会员第三方身份 |
| 本地 BFF 标记 key | `hlw:bff-session` | `hlw:bff-session:member` |
| 档案保存 | 当前代码不开放 | 登录后开放 |
| AI 解读保存 | 当前代码不开放 | 登录后开放 |
| 会员偏好同步 | 当前代码不执行 | 登录后执行 |
| 会员资料查询 | 当前代码不执行 | 登录后执行 |

### 3.2 部署后果

| 部署为 | 正确表现 | 典型误用 |
|---|---|---|
| `admin` | 管理员密码、管理员短信/邮箱、管理员第三方；系统菜单和权限 | 给普通会员官网使用，导致会员无法登录 |
| `member` | 会员短信、手机号密码、登录名密码、邮箱、会员第三方；会员菜单和档案能力 | 给运维门户使用，导致管理员账号无法登录 |

### 3.3 切换模式的正确步骤

1. 修改部署目录中的 `config.json.portalIdentityMode`。
2. 刷新页面，使前端重新读取 `/config.json`。
3. 在浏览器开发者工具确认 `/config.json` 返回新值。
4. 目标身份已有有效会话时直接继续；没有会话时再使用该身份自己的账号登录。

管理员 Cookie 为 `hlw_bff_session_admin`，会员 Cookie 为
`hlw_bff_session_member`。两者可以同时存在；网关按请求入口自动读取对应 Cookie，
退出一个身份只清除该身份的会话。用户不需要退出另一个身份，也不需要手工清理 Cookie。

---

## 4. 配置来源与优先级

### 4.1 后端微服务

`agent-cloud-mini` 服务启动时通常按以下顺序形成最终配置：

```text
application.yaml
  → application-local.yaml
  → Nacos:<service>-local.yaml
  → 环境变量
  → 命令行参数
```

实际优先级从低到高，命令行最高。当前 Nacos 同名键会覆盖仓库中的 classpath 配置；
新人最常见的问题是“改了本地 YAML 不生效”，因为 Nacos 有同键配置。

当前启动脚本使用 `--spring.profiles.active=local`，所以运行时看：

- 基础文件：`application.yaml`
- 本地文件：`application-local.yaml`
- Nacos：`<spring.application.name>-local.yaml`

`application-dev.yaml` 只有使用 `dev` profile 时才生效，不是当前脚本默认运行配置。

### 4.2 hlw-web

| 配置 | 优先级 |
|---|---|
| 部署目录 `config.json` | 最高 |
| 构建期 `.env` / `VITE_*` | 次之 |
| 代码缺省值 | 最低 |

`portalIdentityMode` 的精确顺序：

```text
config.json.portalIdentityMode
  → VITE_PORTAL_IDENTITY_MODE
  → member
```

若 `/config.json` 请求失败、返回 HTML 或 JSON 解析失败，前端会回落到构建期模式；
若文件中的值不是 `admin`/`member`，读取 `env.portalIdentityMode` 时会明确报错。因此排障必须以
浏览器 Network 中实际返回的 `config.json` 为准，不能只看仓库文件。

预览身份当前暂停，缺省为 `false`。部署配置 `previewIdentityEnabled` 只允许关闭，不允许开启：

```text
未配置 + 未设置 VITE_PREVIEW_IDENTITY_ENABLED => false
config.json.previewIdentityEnabled=false 可强制关闭
config.json.previewIdentityEnabled=true 不能覆盖构建期 false
```

只有显式构建变量 `VITE_PREVIEW_IDENTITY_ENABLED=true` 才能开启。当前仓库只允许
`apps/pc/.env.e2e` 使用该值，禁止写入普通 `.env`、staging 或生产配置。

### 4.3 yudao 管理后台

`agent-sys-web` 的 `public/config.json` 在页面入口前同步加载，优先级高于构建期 `.env`。

### 4.4 小程序/H5

- H5：部署目录的 `static/config.json` 可运行时修改。
- 微信小程序：`static/config.json` 会被构建期内联，修改后必须重新构建发版。
- 小程序运行版本地址只读承载期构建的 `mpEndpoints`，不读取 H5 部署目录里的覆盖文件。

### 4.5 配置文件分类

| 配置文件 | 是否当前运行使用 | 用途 |
|---|---|---|
| `agent-cloud-mini/**/application.yaml` | 是 | 后端基础默认值 |
| `agent-cloud-mini/**/application-local.yaml` | 是 | 当前 `local` profile |
| Nacos `<service>-local.yaml` | 是 | 当前环境最终覆盖 |
| `agent-cloud-mini/**/application-dev.yaml` | 否 | `dev` profile 模板，只有切 profile 才生效 |
| `agent-cloud-mini/**/application-unit-test.yaml` | 否 | 单元测试专用 |
| `agent-cloud-mini/yudao-server/**` | 否 | 单体参考/兼容工程，不在当前微服务启动列表 |
| `agent-platform/**/application.yml` | 是 | Agent Platform 基础配置 |
| `agent-platform/**/application-dev.yml` | 是 | 当前 `dev` profile |
| `agent-platform/**/application-nacos.yml` | 按启动参数 | 只有 `dev,nacos` profile 才注册 Nacos |
| `agent-platform/**/application-local.yml` | 是 | 本机私有覆盖，不提交仓库 |
| `agent-hlw-web/apps/pc/public/config.json` | 是 | PC 门户部署期配置 |
| `agent-hlw-web/apps/pc/.env.e2e` | 仅 e2e | Playwright 测试构建 |
| `agent-sys-web/public/config.json` | 是 | 管理后台部署期配置 |
| `agent-sys-web/.env` | 是 | 公共构建变量 |
| `agent-sys-web/.env.local` | 当前本地构建 | `pnpm dev`、`build:local` |
| `agent-sys-web/.env.dev/.env.test/.env.stage/.env.prod` | 按构建 mode | 对应环境构建变量，不是当前 local 默认运行值 |
| `agent-miniapp/src/static/config.json` | H5 是；小程序构建期 | 会员端地址、租户和 AI 路由 |
| `agent-miniapp/.env` | 是 | 会员端构建变量 |
| `agent-ai-web/public/config.json` | 是 | Agent Platform 控制台部署期配置 |
| `agent-ai-web/.env.development/.env.production` | 按 mode | Agent 控制台构建变量 |
| `scripts/services.conf` | 是 | 后端 jar、profile、端口和命令行覆盖 |

---

## 5. Nacos 当前配置清单

### 5.1 连接坐标

| 项 | 当前值 |
|---|---|
| Nacos 客户端端口 | `127.0.0.1:8848` |
| Nacos 控制台 | `127.0.0.1:8080` |
| 命名空间 | `agent` |
| Group | `DEFAULT_GROUP` |
| 本地开发账号 | 见各服务 `application-local.yaml`，仅限本机 |

### 5.2 当前 `agent` 命名空间中的 8 份配置

| Data ID | 与登录/菜单的关系 | 说明 |
|---|---|---|
| `gateway-server-local.yaml` | 高 | 网关监听地址、Nacos 注册、Actuator；BFF 详细默认值仍在 `application.yaml`/启动参数 |
| `system-server-local.yaml` | 中 | 数据库、Druid、Actuator；没有覆盖邮箱/短信/MFA 配置 |
| `member-server-local.yaml` | 中 | 数据库、Redis、Nacos、`yudao.security.mock-enable` |
| `miniapp-server-local.yaml` | 中 | 会员 Web 菜单、档案、AI 解读服务所依赖的数据源/Redis |
| `infra-server-local.yaml` | 低 | 基础设施服务配置，不含 `portalIdentityMode` |
| `ai-server-local.yaml` | 低 | AI 模块配置，不含 `portalIdentityMode` |
| `im-server-local.yaml` | 低 | IM 模块配置，不含 `portalIdentityMode` |
| `pay-server-local.yaml` | 低 | 支付模块配置，不含 `portalIdentityMode` |

重要：当前 Nacos 中没有 `portalIdentityMode`，也没有完整的 BFF 白名单覆盖项。不要去 Nacos 搜索
`portalIdentityMode` 来判断 PC 门户当前身份。

### 5.3 Nacos 常用配置项

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `spring.cloud.nacos.server-addr` | Nacos 客户端地址 | 使用 8848，不是控制台 8080 |
| `spring.cloud.nacos.username/password` | Nacos 登录凭据 | 生产由配置系统或密钥系统管理 |
| `discovery.namespace` | 服务注册命名空间 | 必须与网关一致，当前为 `agent` |
| `discovery.group` | 服务注册分组 | 当前为 `DEFAULT_GROUP` |
| `discovery.ip` | 注册给网关的实例 IP | 默认回环；跨机调用时按部署网络覆盖 |
| `discovery.metadata.version` | 实例版本 | 灰度路由使用 |
| `config.namespace/group` | 配置中心坐标 | 必须与 Data ID 所在位置一致 |
| `server.address` | 服务监听地址 | 内部服务默认 `127.0.0.1`，gateway 默认对全网卡 |
| `management.endpoints.web.exposure.include` | Actuator 暴露范围 | 只应包含 `health,info` |
| `spring.datasource.dynamic.datasource.*` | 用户、角色、菜单、档案数据库 | 登录成功但菜单为空时也要检查这里 |
| `spring.data.redis.*` | Token、验证码、失败计数、会话 | Redis 不可用时登录/BFF 可能整体失败 |
| `yudao.security.mock-enable` | yudao 开发 mock 能力 | 只适合 local/dev |
| `yudao.tenant.host-resolution.on-unmatched-host` | Host 未匹配时的路由策略 | `REJECT`、`REQUEST_TENANT`、`PENDING_ASSIGNMENT_TENANT`；不要与前端 `portalIdentityMode` 混为一谈 |

### 5.4 Nacos 同步规则

- 修改 Nacos 后，涉及安全、BFF、数据源、Nacos 自身连接时应重启对应服务。
- 不要只改仓库 YAML，也不要只改 Nacos。仓库需要保留可部署基线，Nacos 需要反映当前环境。
- 若两边不一致，运行值以 Nacos/启动参数为准；排障时应同时记录两边的值和修改时间。
- Nacos 中的密码、Secret、API Key 不应写入手册、工单或聊天记录。
- 不要把“发布接口返回的 JSON 外壳”直接粘成 Nacos 配置；配置内容必须是纯 YAML。
- Nacos 配置是 `optional` 导入，但服务发现仍是网关路由的必要条件；Nacos 整体不可用时，
  即使服务启动成功，网关也可能找不到实例。

---

## 6. `agent-hlw-web` 配置

### 6.1 运行文件

源码文件：`agent-hlw-web/apps/pc/public/config.json`  
构建产物：`agent-hlw-web/apps/pc/dist/config.json`

| 配置项 | 当前值/缺省 | 功能 | 注意事项 |
|---|---|---|---|
| `portalIdentityMode` | `admin` | 选择管理员或会员身份 | 只能 `admin`/`member`；两者会话独立保存，目标身份已登录时切换即可继续使用 |
| `previewIdentityEnabled` | 未写 | 本地预览身份 | 能力保留、当前暂停；部署文件只能关闭，不能开启 |
| `memberApiBaseUrl` | 未写，缺省 `/app-api` | 会员业务接口前缀 | 运行时可通过 config.json 修改 |
| `divinationEngineBaseUrl` | 未写，缺省 `/pan-api` | 本地排盘引擎地址 | 生产可切到网关排盘接口 |
| `disabledModules` | `[]` | 强制关闭模块 | 即使角色有菜单也不显示 |
| `menu.fallbackModules` | `[]` | 完全无后端菜单时才能显示的占位模块 | 嵌套在 `menu` 下；不等于免登录授权 |

当前 `config.json` 中还有 AI 解读、精读、进度等配置，它们不影响登录身份，本文不展开。

### 6.2 hlw-web 构建期变量

| 变量 | 缺省 | 功能 | 修改后 |
|---|---|---|---|
| `VITE_PORTAL_IDENTITY_MODE` | `member` | `portalIdentityMode` 构建兜底 | 重新构建 |
| `VITE_PREVIEW_IDENTITY_ENABLED` | `false` | 免登录预览 | 当前暂停；仅 E2E/UI 调试显式 true，改后重启或重建 |
| `VITE_ADMIN_API_BASE_URL` | `/admin-api` | 管理员接口前缀 | 重新构建；`config.json` 不能覆盖 |
| `VITE_MEMBER_API_BASE_URL` | `/app-api` | 会员接口构建兜底 | 重新构建；可被 `config.json.memberApiBaseUrl` 覆盖 |
| `VITE_DIVINATION_ENGINE_BASE_URL` | `/pan-api` | 排盘引擎构建兜底 | 可被 `config.json.divinationEngineBaseUrl` 覆盖 |
| `VITE_FALLBACK_TENANT_ID` | `1` | 租户请求头的构建期兜底 | 渠道解析成功后优先使用服务端返回的租户 |
| `VITE_DISABLED_MODULES` | 空 | 构建期模块禁用 | 重新构建 |

`VITE_ADMIN_API_BASE_URL` 与 `VITE_MEMBER_API_BASE_URL` 的覆盖规则不对称：

- 管理员 `/admin-api` 目前只能构建期配置。
- 会员 `/app-api` 可以部署期配置。
- 当前 hlw-web 会在登录前调用渠道解析，把服务端返回的 `tenantId` 保存到当前身份模式的
  本地 key，后续请求优先使用它；只有渠道没有返回租户时才使用 `VITE_FALLBACK_TENANT_ID`。
- 登录后 BFF 会话中的租户是权威。请求 `tenant-id` 与会话租户不一致会返回 401。

### 6.3 hlw-web 开发服务器

文件：`agent-hlw-web/apps/pc/vite.config.ts`

| 配置项 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `server.host` | `true` | 监听所有网卡 | 便于局域网访问；不要等同于生产部署 |
| `server.allowedHosts` | `true` | 允许动态 IP/机器名访问 Vite dev | 不进入生产 dist；禁止长期公开暴露 dev server |
| `server.port` | `3100` | PC 门户开发端口 | 与 Cookie/BFF Origin 相关 |
| `/admin-api.target` | `http://localhost:38080` | 管理员接口代理 | 网关未启动时登录无响应 |
| `/app-api.target` | `http://localhost:38080` | 会员接口代理 | 会员登录同样依赖网关 |
| `changeOrigin` | `false` | 保留浏览器 Host | 改成 `true` 会破坏 BFF 动态 Host 同源判断 |

### 6.4 端到端测试专用

文件：`agent-hlw-web/apps/pc/.env.e2e`

| 变量 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `VITE_PREVIEW_IDENTITY_ENABLED` | `true` | 让 Playwright 直接访问页面 | 仅 e2e 构建显式开启；普通开发、staging、生产保持 false |

---

## 7. `agent-sys-web` 管理后台

该工程固定是管理员后台，没有 `portalIdentityMode`。管理台登录入口通过网关 BFF：
`/admin-api/bff/auth/**`。

### 7.1 运行文件

`agent-sys-web/public/config.json`

| 配置项 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `baseUrl` | `""` | 后端 Origin | 空表示同源，经 Vite/Nginx 转发；动态 IP 时优先同源 |
| `apiUrl` | `/admin-api` | 管理员接口前缀 | 不要把 `baseUrl` 写成另一个 IP/端口，否则 Cookie 可能被判跨站 |
| `base` | `/sys` | 前端部署子路径 | 必须与 Nginx location、路由 history 一致 |
| `title` | `管理系统` | 浏览器标题 | 不影响认证 |

### 7.2 构建文件

`.env` 是所有模式公共配置，`.env.local` 由 `pnpm dev`/`build:local` 使用，
`.env.prod` 由 `build:prod` 使用。

| 配置项 | 当前/缺省 | 功能 | 注意事项 |
|---|---|---|---|
| `VITE_PORT` | `80` | 管理前端开发端口 | 需要管理员权限或端口占用检查 |
| `VITE_BASE_URL` | local 指向网关 38080 | Vite 代理目标/构建兜底 | 生产优先由同源代理，不要把浏览器请求改成跨 Origin |
| `VITE_API_URL` | `/admin-api` | 管理员接口前缀 | 修改后需重新构建，除非同步改 config.json |
| `VITE_BASE_PATH` | local `/sys` | 部署子路径 | 与 config.json `base` 保持一致 |
| `VITE_APP_TENANT_ENABLE` | `true` | 请求是否附加 `tenant-id`/`visit-tenant-id` | 关闭会破坏多租户隔离 |
| `VITE_APP_CAPTCHA_ENABLE` | 公共为 `true`，local 为 `false` | 登录图形验证码 | 生产建议开启并完成真实校验 |
| `VITE_APP_DEFAULT_LOGIN_TENANT` | `运维租户` | 根据租户名称查 ID | 必须与 `system_tenant.name` 完全一致 |
| `VITE_APP_DEFAULT_LOGIN_USERNAME` | 开发默认管理员 | 登录页预填 | 生产应移除或替换，避免泄露默认管理员 |
| `VITE_APP_DEFAULT_LOGIN_PASSWORD` | 开发默认值 | 登录页预填 | 仅限本地；生产禁止保留 |
| `VITE_APP_API_ENCRYPT_ENABLE` | `true` | 前后端 API 报文加密 | 必须与 system 后端 `yudao.api-encrypt` 保持一致 |
| `VITE_APP_API_ENCRYPT_HEADER` | `X-Api-Encrypt` | 加密标记头 | 前后端必须一致 |
| `VITE_APP_API_ENCRYPT_ALGORITHM` | `AES` | 加密算法 | 与后端一致 |
| `VITE_APP_API_ENCRYPT_REQUEST_KEY` | 已配置 | 请求加密密钥 | 属于敏感配置，生产由密钥系统注入 |
| `VITE_APP_API_ENCRYPT_RESPONSE_KEY` | 已配置 | 响应加密密钥 | 属于敏感配置，生产由密钥系统注入 |

注意：前端公共 `.env` 当前启用 API 加密，而 system 基础 YAML 的
`yudao.api-encrypt.enable` 默认关闭。只有显式标记加密的接口会受影响，但一旦启用相关接口，
算法、Header 和双方密钥必须完全一致。修改任何一侧前先确认另一侧配置。

### 7.3 管理后台开发服务器

`agent-sys-web/vite.config.ts`

| 配置项 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `server.host` | `0.0.0.0` | 局域网可访问 | 生产由 Nginx 承载 |
| `server.allowedHosts` | `true` | 动态 IP/机器名开发访问 | 只影响 Vite dev |
| `/admin-api`、`/app-api` 代理 | 指向 `VITE_BASE_URL` | 同源转发 | `changeOrigin=false`，保留 Host |
| `/infra/ws` 代理 | 指向网关 | WebSocket | 同样保留 Host |

---

## 8. `agent-miniapp` H5/小程序

该工程没有 `portalIdentityMode`，始终使用会员身份。

### 8.1 运行配置

文件：`agent-miniapp/src/static/config.json`

| 配置项 | 当前值/缺省 | 功能 | 注意事项 |
|---|---|---|---|
| `apiBaseUrl` | 当前局域网网关地址 | H5/App 后端地址 | 可写同源相对前缀；微信小程序不使用此项 |
| `mpEndpoints.develop` | 当前局域网网关地址 | 微信开发版地址 | 真机必须可访问 |
| `mpEndpoints.trial` | 空 | 体验版地址 | 必须是 HTTPS + 合法域名 |
| `mpEndpoints.release` | 空 | 正式版地址 | 未配置时正式版无法请求 |
| `memberTenantId` | `1` | 会员请求 `tenant-id` | 换租户时改这里，或按部署生成不同配置 |

### 8.2 构建期变量

文件：`agent-miniapp/.env`

| 变量 | 当前值/缺省 | 功能 | 注意事项 |
|---|---|---|---|
| `VITE_API_BASE_URL` | 当前局域网网关地址 | H5/App 构建兜底地址 | 改后重启 dev/重建 |
| `VITE_USE_API` | `true` | 是否调用真实后端 | `false` 使用默认用户和全部本地菜单，生产禁止 |
| `VITE_DEFAULT_USER` | 本地会员 JSON | 仅在 `VITE_USE_API=false` 时模拟登录用户 | 只用于界面联调 |

### 8.3 优先级和生效方式

```text
H5 手工覆盖
  → H5 运行时 static/config.json
  → 微信版本对应的 mpEndpoints
  → 构建期内联 config.json
  → 构建期 VITE_API_BASE_URL
  → 内置 fallback
```

再次强调：小程序端修改 `static/config.json` 后必须重新构建微信包；只替换服务器上的文件不会改变已经安装的小程序。

---

## 9. `agent-ai-web` Agent Platform 控制台

`agent-ai-web` 不使用 `portalIdentityMode`，也不是 yudao 会员/管理员 BFF 的登录入口。

### 9.1 运行文件

`agent-ai-web/public/config.json`

| 配置项 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `apiBaseUrl` | 当前网关 `/api` 地址 | Agent Platform 接口前缀 | 改后刷新页面即可 |
| `appTitle` | 空 | 标题覆盖 | 不影响认证 |

### 9.2 构建文件

| 变量 | 功能 | 注意事项 |
|---|---|---|
| `VITE_API_BASE_URL` | 接口前缀构建兜底 | `config.json` 优先 |
| `VITE_BACKEND_URL` | Vite 开发代理目标 | 仅 dev 生效；不要写 Nacos 的 8080 |
| `VITE_BASE_PATH` | 子路径部署 | 必须和 Nginx location 一致 |

若 `agent-ai-web` 页面打不开，应检查 Vite、Nginx、`agent-platform:38083`，不要在 `portalIdentityMode` 中排查。

---

## 10. `agent-platform` 配置

`agent-platform` 是 AI Agent 服务，不参与 hlw-web 用户登录，但网关路由、文件上传和 AI 解读依赖它。

关键文件：

- `agent-bootstrap/src/main/resources/application.yml`
- `application-dev.yml`
- `application-nacos.yml`
- 可选本地私有覆盖 `application-local.yml`

### 10.1 Nacos 与跨服务

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `agent.registry.nacos.enabled` | 是否注册到 Nacos | 不注册时网关报 `Unable to find instance for agent-platform` |
| `agent.registry.nacos.server-addr` | Nacos 地址 | 必须是 8848 客户端端口 |
| `agent.registry.nacos.namespace` | 命名空间 | 必须是 `agent` |
| `agent.registry.nacos.group` | 分组 | 必须与网关一致 |
| `agent.registry.nacos.ip` | 注册给网关的 IP | 只监听回环时注册回环；局域网联调时才改 |
| `agent.registry.nacos.metadata.version` | 灰度版本 | 网关筛选版本使用 |
| `agent.web.cors.enabled` | 直连时是否输出 CORS | 纳管到网关后应关闭，由网关统一处理 |

### 10.2 外部 API 鉴权

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `agent.open.enabled` | `/open/v1/**` 总开关 | 关闭时 AI 外部接口不可用 |
| `agent.open.auth-enabled` | 是否校验 App Key/Secret | false 仅适合本地联调或过渡观察 |
| `agent.open.rate-limit-enabled` | 外部 API 限流 | 多实例时每实例独立计数 |
| `agent.open.app-key-header` | 调用方 Key 请求头 | 默认 `X-App-Key` |
| `agent.open.signature-ttl-seconds` | 签名有效期 | 用于防重放 |
| `agent.open.secret-encryption-key` | 外部调用密钥加密根 | 生产必须由密钥系统注入 |

这些配置与 `portalIdentityMode` 无关。不要为了修复会员登录去修改 `agent.open.*`。

---

## 11. Gateway 与 Web BFF

### 11.1 网关基础

文件：

- `yudao-gateway/src/main/resources/application.yaml`
- `application-local.yaml`
- Nacos `gateway-server-local.yaml`
- `scripts/services.conf` 启动参数

| 配置项 | 当前值/缺省 | 功能 | 注意事项 |
|---|---|---|---|
| `server.port` | `38080` | 唯一外部 API 入口 | 前端代理必须指向这里 |
| `server.address` | 默认 `0.0.0.0` | 网关监听地址 | 生产应只通过反向代理/负载均衡暴露 |
| `PreserveHostHeader` | system 路由启用 | 保留 Host | BFF 同源 Origin 判断依赖它 |
| `management.endpoints.web.exposure.include` | `health,info` | 健康端点 | 禁止暴露 env/heapdump/loggers |

### 11.2 `yudao.security.bff.*`

| 配置项 | 当前值/缺省 | 功能 | 改错后的表现 |
|---|---|---|---|
| `enabled` | 基础 false；local true；启动参数 true | 是否启用 Web BFF | false 时 `/bff/auth/**` 返回 404 |
| `admin-cookie-name` | `hlw_bff_session_admin` | 管理员 BFF 会话 Cookie | 与会员 Cookie 完全独立 |
| `member-cookie-name` | `hlw_bff_session_member` | 会员 BFF 会话 Cookie | 可与管理员同时登录 |
| `admin-mfa-cookie-name` | `hlw_bff_mfa_admin` | 管理员 MFA 待认证 Cookie | 与正式登录 Cookie 分离 |
| `member-mfa-cookie-name` | `hlw_bff_mfa_member` | 会员 MFA 待认证 Cookie | 与管理员 MFA 状态隔离 |
| `cookie-secure` | 基础 true；local false | 仅 HTTPS 发送 Cookie | HTTP 本地若为 true 会登录不上；HTTPS 生产必须 true |
| `cookie-same-site` | `Lax` | 跨站发送策略 | 使用宽松策略会增加 CSRF 风险 |
| `session-ttl` | `30d` | BFF 会话最大期限 | 过长会扩大 Cookie 泄露窗口 |
| `mfa-challenge-ttl` | `5m` | MFA 待认证状态期限 | 过短会导致验证中失效 |
| `refresh-skew-seconds` | `30` | Access Token 到期前刷新窗口 | 过大增加刷新频率 |
| `csrf-header` | `X-CSRF-Token` | Cookie 模式写请求校验头 | 前后端必须一致 |
| `encryption-key` | 空占位 | Redis 中 Token 加密密钥 | 缺少或太短会导致 BFF 启动失败 |
| `loopback-url` | `http://127.0.0.1:38080` | 会员认证回环到网关 | 改错会导致会员登录 502/连接失败 |
| `allowed-origins` | 本地 localhost/127.0.0.1 | 允许携带 Cookie 的 Origin | 生产应配置正式 HTTPS 域名 |

### 11.3 BFF 启动参数

`scripts/services.conf` 中 gateway 行显式设置：

```text
--yudao.security.bff.enabled=true
--yudao.security.bff.cookie-secure=false
```

命令行参数优先级高于 YAML。生产不能直接复用该本地端口配置。

### 11.4 Host 与 Origin

- 显式白名单 Origin 直接允许。
- 未列入白名单时，Origin 与请求 Host 完全相同则放行，适配动态公网 IP/机器名。
- 跨站 Origin 仍拒绝。
- 渠道解析顺序：`host:port` → 不带端口 host → 当前 `tenant-id` 默认渠道。
- Vite 开发代理必须 `changeOrigin=false`，否则后端看到的 Host 与浏览器 Origin 不一致。
- 生产 Nginx 应保留 `Host`，并传递 `X-Forwarded-Host`、`X-Forwarded-Proto`。

### 11.4.1 自动化测试中的真实 Host

全栈测试使用专用 `*.hlw.test` 域名，由 Chromium/Edge 启动参数映射到本机：

```text
--host-resolver-rules=MAP *.hlw.test 127.0.0.1
```

- 不修改 Windows hosts、`/etc/hosts` 或公司 DNS。
- 浏览器地址必须是 `http://e2e-tenant-a.hlw.test:3100`，真实 Host 由浏览器发出。
- Vite 代理必须保持 `changeOrigin=false`。
- Playwright Node `APIRequestContext` 不走浏览器 DNS 映射，不能作为真实 Host 验收证据。
- 接口验证应使用页面内 `fetch`，由浏览器经过 Vite、Gateway、BFF 和后端。
- fixture 需要为同一 Host 分别创建 `ADMIN_WEB_HOST` 和 `MEMBER_WEB_HOST`。

---

## 12. System 服务认证配置

文件：

- `yudao-module-system-server/src/main/resources/application.yaml`
- `application-local.yaml`
- Nacos `system-server-local.yaml`
- `scripts/services.conf`

### 12.1 管理员登录失败保护

前缀：`yudao.auth.admin-login-protection`

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `enabled` | 启用账号/IP 双维度登录失败保护 | 生产建议开启 |
| `max-failures-per-account` | 同租户账号失败上限 | 过低会误锁，过高弱化防暴力破解 |
| `account-window-seconds` | 账号失败统计窗口 | 与锁定时间配合 |
| `account-lock-seconds` | 账号临时锁定时长 | 锁定时用户看到“登录失败/锁定” |
| `max-failures-per-ip` | 同 IP 失败上限 | 代理未传真实 IP 时会误伤整个代理 |
| `ip-window-seconds` | IP 失败统计窗口 | 与网络入口策略配合 |
| `ip-lock-seconds` | IP 临时锁定时长 | 大 NAT 环境应避免阈值过严 |

### 12.2 登录风险评分

前缀：`yudao.auth.risk`

| 配置项 | 功能 |
|---|---|
| `enabled` | 是否启用可解释风险评分 |
| `new-device-score` | 新设备加分 |
| `missing-device-id-score` | 缺少设备 ID 加分 |
| `new-ip-subnet-score` | 新网段加分 |
| `failed-attempt-score` | 每次近期失败加分 |
| `max-failed-attempt-score` | 失败次数贡献上限 |
| `device-type-changed-score` | 设备类型变化加分 |
| `medium/high/critical-threshold` | 风险等级阈值 |

风险服务异常应降级，不应阻断正常登录。

### 12.3 安全告警

前缀：`yudao.security.alerts`

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `enabled` | 启用安全告警 | 生产建议开启 |
| `evaluation-interval-ms` | 扫描周期 | 默认 1 分钟 |
| `window-minutes` | 统计窗口 | 所有阈值基于该窗口 |
| `dedup-minutes` | 同类告警去重桶 | 防止告警风暴 |
| `webhook-url` | 告警接收地址 | 本地有测试接收器；生产必须显式配置 |
| `webhook-secret` | Webhook HMAC 密钥 | 生产必须由密钥系统注入 |
| `request-timeout-seconds` | Webhook 超时 | 不应拖垮认证主流程 |
| `login-denied-threshold` | 登录拒绝告警阈值 | 与锁定策略配合 |
| `high-risk-login-threshold` | 高风险登录阈值 | 与风险评分配合 |
| `mfa-failure-threshold` | MFA 失败阈值 | 用于异常探测 |
| `passkey-failure-threshold` | Passkey 失败阈值 | 用于异常探测 |
| `token-replay-threshold` | Token 重放阈值 | 生产建议保持 1 |

### 12.4 MFA

前缀：`yudao.security.mfa`

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `enabled` | 是否启用 MFA 挑战 | 关闭后已绑定因素不生效 |
| `enforce-privileged` | 是否强制敏感角色绑定 MFA | 上线前应开启 |
| `step-up-enabled` | 敏感操作二次认证 | 改密、删 MFA、敏感导出依赖它 |
| `webauthn-enabled` | Passkey 开关 | 关闭不影响 TOTP |
| `issuer` | 验证器显示发行方 | 用户识别用 |
| `challenge-ttl` | 登录挑战期限 | 默认 5 分钟 |
| `step-up-ttl` | 二次认证授权期限 | 仅对目标 scope 生效 |
| `webauthn-challenge-ttl` | WebAuthn challenge 期限 | 必须一次性 |
| `webauthn-rp-id` | WebAuthn 受信域名 | 生产必须改成正式域名，否则 Passkey 失效 |
| `webauthn-rp-name` | Passkey 应用名 | 用户提示用 |
| `webauthn-allowed-origins` | 允许的 WebAuthn Origin | 生产必须 HTTPS |
| `webauthn-user-verification-required` | 是否要求 PIN/生物识别 | 生产建议开启 |
| `code-digits` / `period-seconds` / `allowed-clock-windows` | TOTP 参数 | 前后偏差窗口不要无限放大 |
| `max-attempts` | 挑战失败上限 | 达限应重新登录 |
| `recovery-code-count` | 恢复码数量 | 仅展示一次 |
| `encryption-key` | TOTP/恢复码密钥 | 生产必须由密钥管理注入 |
| `required-role-codes` | 强制 MFA 的管理员角色 | 至少覆盖超级管理员/租户管理员 |

本地启动脚本通过命令行开启 MFA 能力但关闭强制：

```text
enforce-privileged=false
step-up-enabled=true
webauthn-enabled=true
```

这只是本地开发设置，不能当生产策略。

### 12.5 短信验证码

前缀：`yudao.sms-code`

| 配置项 | 功能 | 当前注意事项 |
|---|---|---|
| `expire-seconds` | 验证码有效期（秒） | 基础默认 600 秒 |
| `send-frequency` | 同手机号发送间隔 | local 缩短为 1 秒方便联调 |
| `send-maximum-quantity-per-day` | 单手机号每日上限 | local 为 100 |
| `send-maximum-quantity-per-hour-of-ip` | 单 IP 每小时上限 | 0/负数通常表示关闭 |
| `begin-code` / `end-code` | 随机验证码范围 | 禁止 begin=end |
| `mock-enabled` | 跳过真实短信 | 仅 local/dev |
| `mock-code` | 本地固定验证码 | 当前 local 为 `9999` |

短信真实发送还需要后台配置“短信渠道”和业务用途为 `AUTH_SMS_CODE` 的“短信验证码模板”。mock 关闭后，模板或渠道错误会导致登录验证码收不到。验证码业务场景用于限流和风控；模板通过稳定的业务用途选择，不依赖模板编码名称。

短信配置按租户解析，顺序如下：

1. 当前租户 `tenant_id=<当前租户>` 下 `usage_type=AUTH_SMS_CODE` 的短信模板。
2. 该模板关联的当前租户短信渠道。
3. 当前租户未配置该用途时，回退 `tenant_id IS NULL` 的平台共享 `AUTH_SMS_CODE` 模板及其平台渠道。
4. 两层都不存在、模板停用或渠道停用时明确报错，不会随机选择其他模板或渠道。

每个非平台租户最多配置一个短信渠道；平台共享渠道可以有多条，但被 `default` 模板明确引用。后台“归属租户”留空表示平台共享，空字符串会在服务端统一转换为 `NULL`。

### 12.6 邮箱验证码

前缀：`yudao.auth.email-code`

| 配置项 | 缺省/当前 | 功能 | 注意事项 |
|---|---|---|---|
| `expire-seconds` | `300` | 验证码有效期（秒） | 修改后邮件模板与前端倒计时应同步 |
| `send-cooldown-seconds` | `60` | 同邮箱发送冷却 | 过短易被刷 |
| `max-per-email-per-day` | `10` | 同邮箱每日上限 | 容量规划时评审 |
| `max-per-ip-per-hour` | `20` | 同 IP 每小时上限 | 大 NAT 下要评估 |
| `max-attempts` | `5` | 同码错误上限 | 达限要求重新获取 |
| `template-usage-type` | `AUTH_EMAIL_CODE` | 验证码邮件模板业务用途 | 先查当前租户该用途模板，未配置时回退平台同用途模板；模板编码可自由命名，不参与验证码路由 |
| `mock-enabled` | `false` | 跳过真实 SMTP | local 也已关闭；仅隔离测试环境可临时开启 |
| `mock-code` | 不配置 | 本地固定邮箱验证码 | 只在 mock-enabled=true 时有效 |

真实邮箱登录还依赖：

- Java 21 独立发送器 `agent-mail-sender` 正常运行在 `127.0.0.1:38090`。
- 后台“系统管理 → 邮箱账号”至少一条启用且可用的发件账号。
- 后台“系统管理 → 邮件模板”存在当前租户或平台的 `default` 模板，且模板关联有效邮箱账号。
- Redis 可用，用于发送冷却、失败计数和验证码状态。
- member-server 能通过 Feign 调 system-server 的 `AuthEmailCodeApi`。

### 12.6.1 独立邮件发送器

主系统配置前缀：`yudao.mail.transport`

| 配置项 | 缺省/当前 | 功能 | 注意事项 |
|---|---|---|---|
| `mode` | 本地 `sidecar` | `inline` 由主进程发送，`sidecar` 调用独立发送器 | 126/163/QQ 等旧 TLS 账号必须使用 `sidecar` |
| `sender-url` | `http://127.0.0.1:38090` | 发送器内部地址 | 只能使用本机回环地址，禁止经网关暴露 |
| `shared-secret` | 环境变量注入 | 请求 HMAC-SHA256 密钥 | 本地由 `scripts/security-keys.ps1` 生成；生产必须使用密钥管理 |
| `request-timeout-seconds` | `90` | 调用发送器的基础总超时 | 实际值会自动与“账号连接超时 + 读取超时 + 写入超时 + 10 秒余量”取较大值；不要设置得小于 SMTP 总耗时 |
| `max-attachment-bytes` | `26214400` | 单封邮件附件总上限 | 默认 25 MB |

`agent-mail-sender` 常用的环境变量：

| 环境变量 | 缺省值 | 功能 |
|---|---|---|
| `MAIL_SENDER_SHARED_SECRET` | 无，必填 | 与主系统共享的 HMAC 密钥 |
| `MAIL_SENDER_BIND_ADDRESS` | `0.0.0.0` | HTTP 监听地址；生产必须由防火墙限制访问来源 |
| `MAIL_SENDER_PORT` | `38090` | HTTP 端口 |
| `MAIL_SENDER_DB_URL` | `jdbc:postgresql://127.0.0.1:5432/agent-sys` | 只读账号配置来源 |
| `MAIL_SENDER_DB_USERNAME` / `MAIL_SENDER_DB_PASSWORD` | `postgres` / `postgres` | 数据库凭据 |
| `MAIL_SENDER_CONFIG_FILE` | `config/mail-sender.properties` | 外部配置文件路径，相对于发送器进程工作目录 |
| `MAIL_SENDER_SOCKS_PROXY_ENABLED` | 配置文件值，默认 `false` | SOCKS5 代理总开关；默认关闭，只有显式开启才会使用代理 |
| `MAIL_SENDER_SOCKS_PROXY_HOST` | 配置文件值 | SOCKS5 代理地址；仅对 `MAIL_SENDER_SOCKS_PROXY_HOSTS` 中的 SMTP 主机生效 |
| `MAIL_SENDER_SOCKS_PROXY_PORT` | 配置文件值 | SOCKS5 代理端口 |
| `MAIL_SENDER_SOCKS_PROXY_HOSTS` | 配置文件值 | 需要走代理的精确 SMTP 主机，逗号分隔；`*` 表示所有主机 |
| `MAIL_SENDER_TRUSTED_CERT_HOSTS` | 生产为空；本地脚本设为 `smtp.126.com,smtp.163.com,smtp.qq.com,smtp.sina.com` | 允许按精确主机使用私有 CA 证书的 SMTP 主机，逗号分隔；这些邮箱可能使用 Java 默认信任库无法验证的 TecSign 私有根证书 |
| `MAIL_SENDER_LEGACY_TLS_ENABLED` | 生产 `false`；本地脚本设为 `true` | 允许旧式 RSA 套件；仅应在本独立进程中开启 |
| `MAIL_SENDER_MAX_REQUEST_BYTES` | `33554432` | 内部请求大小上限 |
| `MAIL_SENDER_REQUEST_THREADS` | `4` | HTTP 工作线程数 |
| `MAIL_SENDER_NACOS_ENABLED` | `true` | 是否注册为 Nacos 临时实例 |
| `MAIL_SENDER_NACOS_SERVER_ADDR` | `127.0.0.1:8848` | Nacos 地址 |
| `MAIL_SENDER_NACOS_NAMESPACE` | `agent` | Nacos 命名空间 |
| `MAIL_SENDER_NACOS_GROUP` | `DEFAULT_GROUP` | Nacos 分组 |
| `MAIL_SENDER_NACOS_USERNAME` / `MAIL_SENDER_NACOS_PASSWORD` | `nacos` / `nacos` | 本地 Nacos 凭据 |
| `MAIL_SENDER_SERVICE_NAME` | `mail-sender` | 注册到 Nacos 的服务名 |
| `MAIL_SENDER_REGISTERED_IP` | 自动探测本机内网 IPv4 | 注册到 Nacos 的实例地址；IP 会变化时应由部署配置显式固定 |

代理配置默认位于 `agent-mail-sender/config/mail-sender.properties`，关键项如下：

```properties
mail.sender.socks-proxy.enabled=false
mail.sender.socks-proxy.host=127.0.0.1
mail.sender.socks-proxy.port=17890
mail.sender.socks-proxy.hosts=smtp.gmail.com
```

默认关闭代理；需要 Gmail SMTP 等必须经代理的渠道时，将 `enabled` 改为
`true` 并重启 `mail-sender`。环境变量优先级高于配置文件。

发送器根据 `system_mail_account.id` 读取账号。注意：

- `id` 是邮件账号自己的主键。
- 邮件模板和日志中的引用字段是 `mail_account_id`。
- 内部请求和 Java 字段使用 `mailAccountId`、`mailLogId`。
- SMTP 密码/授权码不会放入内部 HTTP 请求，也不会写入发送器日志。
- 网关通过 `lb://mail-sender` 暴露 `/internal/v1/mail/**`；请求仍必须携带时间戳和 HMAC 签名。
- `system_mail_account`、`system_mail_template`、`system_mail_log` 的 `tenant_id` 均允许为空；空表示平台共享或平台任务，非空表示明确归属/使用租户。

邮箱验证码按“租户 + 业务用途”解析：当前租户 `AUTH_EMAIL_CODE` 邮件模板及其同租户邮箱账号优先；租户未配置时回退平台共享 `AUTH_EMAIL_CODE` 模板及其平台账号。每个非平台租户最多配置一个邮箱账号。邮件模板和短信模板必须使用同租户账号/渠道，平台模板只能使用平台共享账号/渠道。

模板缓存键必须包含租户作用域，平台模板使用 `global` 前缀。未命中租户配置时只允许回退平台共享模板，不得跨租户回退。

### 12.7 管理员验证码与注册

- 管理员短信场景：登录 `21`，注册 `22`。
- 管理员邮箱场景：登录 `1`，注册 `2`。
- hlw-web 管理员模式不展示会员注册。
- yudao 管理后台的公开注册仍走审批；只有 `PENDING` 用户审批并分配 ADMIN 角色后才能登录。

### 12.8 密码策略

密码策略在代码
`yudao-spring-boot-starter-security/.../Sm3PasswordEncoder.java`，当前没有 YAML 开关。

| 项目 | 当前规则 |
|---|---|
| 明文长度 | 8–64 |
| 空白字符 | 禁止 |
| 字符要求 | 至少一个英文字母和一个数字 |
| 允许其他符号 | 允许，如 `#`、`*`、`@`、`&`、`$` |
| 登录传输 | 明文先 base64，再 SM3，得到 64 位小写 hex |
| 服务端存储 | 随机盐 + 多轮 SM3 |
| 修改位置 | 修改代码后必须前后端同步测试 |

不要只改前端提示而不改后端校验，也不要新增返回密码摘要的 HTTP 接口。

---

## 13. Member 服务认证配置

文件：

- `yudao-module-member-server/src/main/resources/application.yaml`
- `application-local.yaml`
- Nacos `member-server-local.yaml`

### 13.1 会员密码登录保护

前缀：`yudao.auth.member-login-protection`

| 配置项 | 功能 | 注意事项 |
|---|---|---|
| `max-failures-per-account` | 同租户账号失败上限 | 管理员和会员各有一套计数 |
| `account-window-seconds` | 账号统计窗口 | 默认 300 秒 |
| `account-lock-seconds` | 账号锁定时长 | 默认 900 秒 |
| `max-failures-per-ip` | 同 IP 失败上限 | 默认 20 |
| `ip-window-seconds` | IP 统计窗口 | 默认 600 秒 |
| `ip-lock-seconds` | IP 锁定时长 | 默认 900 秒 |

### 13.2 会员业务边界

- `portalIdentityMode=member` 才会走 `/app-api/member/**`。
- 会员密码保存在 `member_user_credential`，不在 `member_account`。
- 一个全局 `member_account` 可对应多个租户 `member_user`，每个租户密码独立。
- 邮箱验证码本身由 system 服务管理，member 服务只消费验证码。
- 当前测试 profile 下存在 `yudao.security.mock-enable`；生产不能依赖它。

### 13.3 匿名会员

前缀：`member.anonymous`

| 配置项 | 当前值 | 功能 | 注意事项 |
|---|---|---|---|
| `enabled` | `false` | 是否允许设备匿名登录 | 能力保留、当前暂停；环境变量 `MEMBER_ANONYMOUS_ENABLED` 显式 `true` 才恢复 |
| `token-ttl-days` | `7` | 恢复后的匿名令牌有效期 | 暂停期间不会签发新 Token |
| `retention-days` | `365` | 无业务数据匿名账号的保留期 | 历史数据不因暂停自动删除 |
| `purge-enabled` | `false` | 是否执行匿名账号清理 | 当前关闭；恢复前先看日志和清理范围 |
| `fingerprint-enabled` | `false` | 是否采集/使用设备指纹 | 暂停期间保持关闭，避免无意义采集 |
| `fingerprint-version` | `1` | 客户端指纹算法版本 | 与客户端版本必须一致 |
| `lookup-active-days` | `30` | 指纹找回活跃窗口 | 仅在恢复匿名能力且开启指纹后生效 |

关闭 `enabled` 不影响未登录纯前端排盘。历史匿名会员和档案保留，但客户端在服务端明确返回关闭时应清理本地旧匿名身份。

---

## 14. Miniapp 服务认证与菜单

`miniapp-server` 没有 `portalIdentityMode`。它提供会员 Web 菜单、档案、AI 解读等业务接口。

| 项目 | 配置位置 | 功能 | 注意事项 |
|---|---|---|---|
| Web 菜单平台 | 接口查询参数 `platform=web` | 区分 Web 与小程序菜单 | 在代码中固定，不在 YAML |
| 菜单资源 | `system_menu.platform` | `admin`/`web`/`miniapp` | 配错平台后 PC 会员看不到菜单 |
| 会员角色 | `member_user_role` | 授予 MEMBER 角色 | 不是管理员 `system_user_role` |
| 租户套餐 | `system_tenant_package` 及关联菜单 | 限制租户可用菜单 | 角色有权限但套餐没授权仍不可见 |
| 渠道登录方式 | `system_tenant_channel_auth` | 控制登录页可用方式 | 前端能力和后端校验都依赖它 |

会员菜单是否可见最终由以下交集决定：

```text
租户套餐
  ∩ 会员角色
  ∩ system_menu.platform=web
  ∩ 菜单启用状态
  ∩ 前端 disabledModules/menu.fallbackModules
```

---

## 15. 租户渠道与第三方登录配置

### 15.1 正确配置入口

| 配置对象 | 位置 | 作用 |
|---|---|---|
| 访问渠道 | 管理后台 → 租户管理 → 访问渠道 | PC Host、Web Host、AppID、默认渠道、品牌 |
| 渠道登录方式 | 同一“访问渠道”弹窗 | 允许 PASSWORD/SMS_CODE/EMAIL_CODE/EMAIL_PASSWORD/SOCIAL |
| Provider Client | 身份提供方/社交客户端管理或对应数据库表 | AppID、Secret、Issuer、Provider 能力 |
| 邮箱账号/模板 | 系统管理 → 邮箱账号/邮件模板 | 真实 SMTP 发信 |
| 短信渠道/模板 | 系统管理 → 短信渠道/短信模板 | 真实短信发送 |

渠道登录方式中的“认证来源”不是域名或网络位置：`PLATFORM` 表示本站账号体系，
界面显示为“本站账号”；`WECHAT_OPEN`、`GOOGLE`、`APPLE` 等表示外部身份提供方。

### 15.2 渠道解析

PC 登录页调用：

```text
GET /admin-api/system/tenant-channel/resolve-host?channelType=ADMIN_WEB_HOST
```

服务端按以下顺序解析：

1. `host:port` 精确匹配。
2. 非默认端口时，回退同 host 不带端口。
3. 按 `yudao.tenant.host-resolution.on-unmatched-host` 处理：
   - `ADMIN_WEB_HOST`：`REJECT` 返回空，`REQUEST_TENANT` 使用请求 `tenant-id` 的默认
     `ADMIN_WEB_HOST` 渠道；即使配置为 `PENDING_ASSIGNMENT_TENANT`，也强制按
     `REQUEST_TENANT` 处理，禁止进入会员待分配租户。
   - `MEMBER_WEB_HOST`：可执行上述全部策略；`PENDING_ASSIGNMENT_TENANT` 使用唯一待分配
     租户的默认 `MEMBER_WEB_HOST` 渠道。
4. 仍未找到则返回空，登录页使用安全兜底能力。

注意事项：

- `channel_identifier` 对域名类型会转小写。
- 渠道响应包含 `tenantId` 和 `tenantResolution`。hlw-web 会使用返回的 `tenantId`，
  而不是继续发送构建期租户。
- 登录完成后 BFF 会话租户是唯一权威；页面继续发送一致的 `tenant-id`，不一致会被拒绝。
- 待分配策略依赖 `system_tenant.pending_assignment_tenant` 和该租户的
  `MEMBER_WEB_HOST` 渠道同时存在。

### 15.2.1 会员待分配租户

| 配置/字段 | 位置 | 作用 |
|---|---|---|
| `pending_assignment_tenant` | `system_tenant` / 租户编辑表单 | 标记唯一待分配租户 |
| `on-unmatched-host` | `application.yaml`、环境变量或 Nacos | Host 未匹配时的处理策略 |
| `tenant_membership_status` | `member_user` | `ACTIVE`、`PENDING_ASSIGNMENT`、`CLOSED` |
| `tenant_membership_source` | `member_user` | `SELF_REGISTER`、`PENDING_HOST`、`ADMIN_ASSIGNED`、`MIGRATED` |

推荐启用条件：

1. 已创建独立“会员待分配租户”，并配置 `MEMBER_WEB_HOST` 渠道。
2. 该租户只部署成会员入口，不用作运维租户。
3. 将 `on-unmatched-host` 改为 `PENDING_ASSIGNMENT_TENANT`。当前本机同时在 Nacos
   `system-server-local.yaml` 和 `scripts/services.conf` 的 system 启动参数中显式设置；
   启动参数优先级更高，两边应保持一致。
4. 待分配会员只允许排盘、临时 AI 解读；保存档案、导出和交易由 BFF 拒绝。
5. 管理后台“互联网PC端-运维 → 待分配会员”（本机直达
   `http://localhost/sys/pending-members`）执行分配。

代码默认值保持 `REQUEST_TENANT`，避免未经确认的新环境把未知 Host 全部送入待分配租户。
当前本地环境已显式覆盖为 `PENDING_ASSIGNMENT_TENANT`。

当前本地验证实例：

| 项目 | 当前值 |
|---|---|
| 待分配租户 | `2119747225566433281`（会员待分配租户） |
| 会员 Web 渠道 | `channel_15c0e6bd2be645f7bc13ec8ec76d8319` |
| 渠道类型 | `MEMBER_WEB_HOST` |
| 渠道识别值 | `pending.local` |
| 启用登录方式 | 密码、短信验证码、邮箱验证码、邮箱密码 |
| 后台页面 | `/sys/pending-members` |

解析验证：

```text
GET /admin-api/system/tenant-channel/resolve-host?channelType=MEMBER_WEB_HOST
Host: 任意未登记域名
预期：tenantId=2119747225566433281，tenantResolution=PENDING_ASSIGNMENT_TENANT
```

管理员入口使用同一接口但 `channelType=ADMIN_WEB_HOST`，预期
`tenantResolution=REQUEST_TENANT`，租户为请求 `tenant-id` 对应的运维租户。
若使用 `pending.local` 访问会员接口，应返回 `tenantResolution=HOST`。修改策略后必须
重启 system；只修改 Nacos 但启动参数仍写旧值时，运行结果以启动参数为准。

### 15.2.2 后台分配语义

后台“分配租户”不会修改 `member_user.tenant_id`，而是：

```text
创建/复用目标租户 member_user
  → 复制不存在的目标租户密码凭据
  → 分配目标租户 MEMBER 角色
  → 撤销待分配租户 Token
  → 把原关系置为 CLOSED
  → 记录 assigned_target_tenant_id / assigned_time / assigned_by / remark
```

待分配会员页接口：

```text
GET  /admin-api/member/user/pending-page
POST /admin-api/member/user/assign-pending
```

### 15.3 第三方 Provider 映射

| Provider Code | `socialType` | 场景 |
|---|---:|---|
| `WECHAT_MP` | 31 | 微信公众平台 H5 |
| `WECHAT_OPEN` | 32 | 微信开放平台 PC 扫码 |
| `WECHAT_MINI_PROGRAM` | 34 | 微信小程序 |
| `ALIPAY` | 40 | 支付宝小程序 |
| `GOOGLE` | 50 | Google PC OAuth |
| `APPLE` | 60 | Apple PC 登录 |

### 15.4 第三方按钮为什么不显示

当前 hlw-web 的显示条件必须同时满足：

1. 当前 PC 渠道存在 `authType=SOCIAL` 且启用。
2. `provider_code` 能映射到 `socialType`。
3. `socialType > 0`。
4. `social_client_id` 非空。
5. Provider 客户端本身有真实 AppID、Secret 和回调配置。

缺少任一项，按钮会隐藏。直接调用社交授权接口会返回 403。

### 15.5 第三方回调

PC 回调路由：

```text
https://<正式域名>/oauth/callback/<provider>
```

第三方平台后台登记的回调地址必须与真实访问域名、HTTPS、端口、路径一致。
动态公网 IP 通常不适合第三方登录：供应方通常要求固定域名，临时 IP 变化后回调会失效。

### 15.6 Secret 配置

- Provider Secret 只保存 SM4 密文，根密钥来自 `YUDAO_SOCIAL_SECRET_KEY`。
- 禁止在 YAML、config.json、前端或日志中保存 Provider Secret 明文。
- 轮换根密钥前必须先迁移并验证已有密文，不能直接覆盖。

---

## 16. 常见问题与修改位置

| 现象 | 优先检查 | 通常修改 |
|---|---|---|
| hlw-web 明明设了 `member` 仍走管理员 | 浏览器实际加载的 `config.json` 是否为新值 | 替换部署目录 `dist/config.json`，强刷页面 |
| `portalIdentityMode` 修改后仍看到注册/登录方式不变 | 是否误开了预览身份 | 删除或设为 `VITE_PREVIEW_IDENTITY_ENABLED=false`，重启 dev |
| 从 admin 切 member 后登录怪异 | 网关仍为旧 Cookie 配置 | 确认使用 `admin-cookie-name` / `member-cookie-name` 并重启 gateway |
| 管理后台页面提示未登录 | 用户是否有 ADMIN 角色；Cookie 是否同源 | 检查租户、角色、`config.json.baseUrl` |
| 会员页面没有菜单 | 角色、套餐、`platform=web` | 后台检查会员角色和菜单；再查 `disabledModules` |
| 会员 Host 未匹配但没有进入待分配租户 | 策略、待分配租户标记、`MEMBER_WEB_HOST` 渠道 | 检查 `on-unmatched-host` 与 `pending_assignment_tenant` |
| 管理员 Host 进入了待分配租户 | 渠道类型或旧版本代码 | 待分配租户不得有 `ADMIN_WEB_HOST` 渠道；升级后管理员固定按 `REQUEST_TENANT` 回退 |
| 待分配会员看不到“保存档案” | 会员关系状态 | 检查 `member_user.tenant_membership_status=PENDING_ASSIGNMENT` |
| 待分配会员保存档案返回 403 | BFF 数据保护生效 | 先由后台分配到正式租户 |
| 后台分配提示目标租户会员停用 | 目标租户已有同账号会员 | 解除目标会员停用/冲突后再分配 |
| 分配后仍访问旧租户 | 旧 Token/BFF 会话 | 重新登录；分配流程会撤销源会员 Token |
| 管理员有菜单但会员看不到 | 看错了菜单平台/角色类型 | 会员菜单必须 `platform=web`，角色必须是 MEMBER |
| 登录页没有第三方按钮 | 渠道 `SOCIAL`、Provider、`social_client_id` | 后台检查访问渠道和 Provider |
| 第三方授权 403 | 渠道未启用 SOCIAL 或 Provider 不匹配 | 修改 `system_tenant_channel_auth` |
| 第三方回调失败 | 回调域名/IP/HTTPS | 使用固定正式域名并更新 Provider 回调 |
| Host 被 Vite 拒绝 | `Blocked request. This host is not allowed` | dev 检查 `allowedHosts`；生产查 Nginx Host |
| 登录接口 404 | 是否访问 `/bff/auth/**` | 检查 gateway `yudao.security.bff.enabled` 和前端代理 |
| 登录接口 403 `不允许的请求来源` | Origin 与 Host | 生产配 `allowed-origins`；代理保留 Host |
| 会员登录 502 | BFF `loopback-url`、gateway、member 服务 | 修 `yudao.security.bff.loopback-url` 和端口 |
| member 启动报缺少 `AuthEmailCodeApi` | member 的 Feign 扫描 | 检查 `RpcConfiguration` 和 system-api 版本 |
| 邮箱验证码收不到 | mock、发送器进程、HMAC 密钥、SMTP 账号、模板、Redis、限流 | 先检查 38090 健康接口，再检查 `yudao.mail.transport.*`、`system_mail_log` 和后台邮件配置 |
| 本地邮箱验证码错误 | 是否使用本地固定码 | local 为 `888888` |
| 本地短信验证码错误 | 是否使用本地固定码 | local 为 `9999` |
| 生产仍可 mock 验证码 | 错误 profile/环境变量 | 关闭 mock；检查 prod 保护日志 |
| 密码设置失败 | 是否满足 8–64、字母+数字、无空白 | 按后端策略输入，不要只改前端 |
| 登录被临时锁定 | 账号/IP 失败计数 | 检查 login-protection；按运维流程解锁 |
| MFA 验证后仍要求 MFA | `cookie-secure`、Origin、Cookie 名 | 同源部署；HTTPS 正确设置 Secure |
| 修改本地 YAML 无效 | Nacos 有同键 | 改 Nacos 或移除覆盖；同步后重启 |
| 修改小程序配置无效 | 小程序是构建期内联 | 重新构建微信包并发版 |
| `agent-ai-web` 地址错误 | 它不使用 portalIdentityMode | 修 `agent-ai-web/public/config.json` |
| AI 解读 401/403 | Agent Platform 外部 API 鉴权 | 查 `agent.open.*`，不要查用户 `portalIdentityMode` |

---

## 17. 新人排障顺序

### 17.1 先确认入口

| 用户访问的页面 | 先检查 |
|---|---|
| `http://host:3100` | hlw-web `portalIdentityMode` |
| `http://host/sys/` | yudao 管理后台租户、管理员和 BFF |
| `http://host:5173/h5/` | miniapp `memberTenantId`、apiBaseUrl、会员登录 |
| `http://host:3000` | Agent Platform API 地址，不是 portalIdentityMode |

### 17.2 再确认网络链路

```text
浏览器页面
  → Vite/Nginx 同源路径
  → gateway:38080
  → system:38081 / member:38085 / miniapp:38088
  → PostgreSQL + Redis
```

任一层地址、Host、Cookie、Origin 不一致，都可能表现为“登录没反应”或“登录后又回登录页”。

### 17.3 最后确认业务授权

- 管理员：租户 → ADMIN 角色 → 系统菜单。
- 会员：租户 → MEMBER 角色 → `platform=web` 菜单 → 租户套餐。
- 登录方式：租户渠道 + 渠道登录方式 + Provider Client。

---

## 18. 上线前检查清单

- [ ] hlw-web 的 `portalIdentityMode` 与站点用途一致。
- [ ] 普通开发、staging、生产均未设置 `VITE_PREVIEW_IDENTITY_ENABLED=true`，预览身份实际关闭。
- [ ] `MEMBER_ANONYMOUS_ENABLED` 未设置或为 `false`，匿名会员实际暂停。
- [ ] `VITE_USE_API` 在 miniapp 生产构建中为 `true`。
- [ ] `VITE_FALLBACK_TENANT_ID`、`memberTenantId` 和访问渠道属于同一租户。
- [ ] 若启用待分配策略，唯一的会员待分配租户及其 `MEMBER_WEB_HOST` 渠道均处于启用状态。
- [ ] 待分配会员页、`member:user:assign-tenant` 权限和运维角色菜单已核对。
- [ ] BFF `cookie-secure=true`，站点使用 HTTPS。
- [ ] 生产 Cookie 名和 `allowed-origins` 使用正式域名。
- [ ] Nginx 保留 Host，并传递 `X-Forwarded-Host`、`X-Forwarded-Proto`。
- [ ] `YUDAO_SECURITY_BFF_ENCRYPTION_KEY`、MFA 密钥、告警 Webhook Secret、社交 Secret 均由密钥系统注入。
- [ ] 短信、邮箱 mock 全部关闭。
- [ ] `agent-mail-sender` 在线、仅监听回环地址、HMAC 密钥至少 32 字符。
- [ ] 当前租户或平台 `default` 短信模板、短信渠道、邮箱账号和邮件模板均可真实发信。
- [ ] 第三方 Provider 的 AppID、Secret、回调地址和渠道 `social_client_id` 完整。
- [ ] 管理员 MFA、Step-up、登录失败保护、安全告警按上线策略开启。
- [ ] 会员和管理员角色的菜单、平台、套餐交集均已实测。
- [ ] Nacos 与仓库 YAML 安全相关配置已核对。
- [ ] `dist/config.json`、`system/config.json`、`config.json` 不会被 CDN 长期缓存。

---

## 19. 关键文件索引

| 用途 | 文件 |
|---|---|
| hlw-web 身份模式 | `agent-hlw-web/apps/pc/public/config.json` |
| hlw-web 运行时解析 | `agent-hlw-web/apps/pc/src/env.ts` |
| hlw-web 会话组合 | `agent-hlw-web/apps/pc/src/session.ts` |
| hlw-web BFF 登录 | `agent-hlw-web/packages/auth/src/bff-session.ts` |
| hlw-web 开发代理/Host | `agent-hlw-web/apps/pc/vite.config.ts` |
| hlw-web e2e | `agent-hlw-web/apps/pc/.env.e2e` |
| 管理后台运行配置 | `agent-sys-web/public/config.json` |
| 管理后台公共环境 | `agent-sys-web/.env` |
| 管理后台本地环境 | `agent-sys-web/.env.local` |
| 管理后台生产环境 | `agent-sys-web/.env.prod` |
| 管理后台代理/Host | `agent-sys-web/vite.config.ts` |
| 小程序/H5 运行配置 | `agent-miniapp/src/static/config.json` |
| 小程序/H5 构建变量 | `agent-miniapp/.env` |
| 小程序/H5 运行解析 | `agent-miniapp/src/config/runtime.ts` |
| Agent 控制台运行配置 | `agent-ai-web/public/config.json` |
| Agent 控制台环境 | `agent-ai-web/.env.development`、`.env.production` |
| Agent 平台基础配置 | `agent-platform/agent-bootstrap/src/main/resources/application.yml` |
| Agent 平台开发配置 | `application-dev.yml` |
| Agent 平台 Nacos 注册 | `application-nacos.yml` |
| 网关基础/BFF 默认 | `yudao-gateway/src/main/resources/application.yaml` |
| 网关本地覆盖 | `application-local.yaml` |
| 管理员/认证基础设施 | `yudao-module-system-server/src/main/resources/application.yaml` |
| 系统服务本地覆盖 | `application-local.yaml` |
| 会员登录保护 | `yudao-module-member-server/src/main/resources/application.yaml` |
| 会员服务本地覆盖 | `application-local.yaml` |
| 会员 Web 菜单/档案 | `yudao-module-miniapp-server/src/main/resources/application.yaml` |
| 待分配会员迁移 | `agent-cloud-mini/sql/postgresql/member_pending_assignment_20261109.sql` |
| 待分配会员后台页面 | `agent-sys-web/src/views/member/user/pending/index.vue` |
| 启动参数覆盖 | `scripts/services.conf` |
| 环境与运维总览 | `env.md` |
| 用户权限安全细节 | `用户权限安全维护手册.md` |
| Web 设计规则 | `agent-hlw-web/docs/互联网web端设计规则.md` |

---

## 20. 维护约定

1. 新增认证相关配置时，必须同时说明默认值、优先级、生产安全值和故障现象。
2. 同类配置保持单一事实源；前端展示容量与后端硬限制不能混写。
3. Nacos、YAML、`.env`、`config.json` 的修改必须记录生效方式：刷新、重启、重建或发版。
4. 任何 Secret、API Key、SMTP 密码、第三方 Secret 都不得写入本文或提交到仓库。
5. 修改 `portalIdentityMode`、BFF、Host、Cookie、租户或登录方式后，至少验证：
   - 管理员登录；
   - 会员手机号/邮箱登录；
   - 两种角色的菜单；
   - 401/403/404 错误路径；
   - Cookie 与 CSRF；
   - 动态 Host 访问。
