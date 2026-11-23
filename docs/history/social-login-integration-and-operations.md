# 会员 Web 三方登录接入与运维手册

> 适用版本：2026-11-20  
> 支持平台：Google、Apple、Facebook  
> 适用范围：`agent-hlw-web` 会员 Web 登录、`yudao-gateway` BFF、`member-server`、`system-server`、运维端社交客户端配置。

## 1. 当前状态

已完成：

- PC 会员登录页展示 Google、Apple、Facebook 登录入口。
- 浏览器使用全页跳转，不依赖第三方 JS SDK。
- 网关生成一次性 `state`、`nonce`、浏览器绑定 Cookie 和目标回调地址。
- 网关采用 Redis Lua `GET + DEL` 原子消费 `state`，回调不可重复使用。
- Google、Apple 的 OIDC `id_token` 校验签名、issuer、audience、过期时间和 nonce。
- JWKS 使用 10 分钟缓存；遇到未知 `kid` 时刷新一次。
- Apple 首次登录的 `user` 字段只用于昵称，不作为可信邮箱来源。
- 登录成功后由网关建立会员 BFF HttpOnly 会话，再跳回安全的站内路径。
- 运维端支持三方客户端、Apple Team ID、Key ID 和 `.p8` 私钥配置。
- SQL 迁移已应用并完成幂等复跑。

未实测：

- 没有真实 Google、Apple、Facebook 生产或沙箱凭据，因此尚未完成真实 Provider 授权登录。
- Apple 首次登录昵称解析已有单测，但仍需 Apple 沙箱账号做一次端到端确认。

## 2. 登录链路

```text
PC 登录页
  -> GET /admin-api/bff/auth/member/social/{provider}/start?returnPath=...
  -> 网关校验 Origin、会员渠道是否启用 SOCIAL + providerCode
  -> 生成 state / nonce / 浏览器事务 Cookie
  -> Redis 保存一次性事务
  -> 302 到 Provider
  -> Provider 回调 /admin-api/bff/auth/member/social/{provider}/callback
  -> 原子消费 state，并校验浏览器 Cookie 摘要
  -> 网关调用 member-server /app-api/member/auth/social-login
  -> member-server 调用 system-server 换取外部身份
  -> 绑定或创建会员
  -> member-server 签发 OAuth2 Token
  -> 网关建立 HttpOnly BFF 会话
  -> 302 回 returnPath
```

成功路径不经过 `/oauth/callback/{provider}`。该前端路由只用于展示失败原因和重试。

## 3. Provider 与固定值

| Provider | `socialType` | `providerCode` | 回调路径 |
|---|---:|---|---|
| Google | 50 | `GOOGLE` | `/admin-api/bff/auth/member/social/google/callback` |
| Apple | 60 | `APPLE` | `/admin-api/bff/auth/member/social/apple/callback` |
| Facebook | 70 | `FACEBOOK` | `/admin-api/bff/auth/member/social/facebook/callback` |

生产回调完整地址：

```text
https://<public-domain>/admin-api/bff/auth/member/social/google/callback
https://<public-domain>/admin-api/bff/auth/member/social/apple/callback
https://<public-domain>/admin-api/bff/auth/member/social/facebook/callback
```

三个地址必须与 Provider 控制台逐字一致，包括协议、域名、路径和大小写。

## 4. Provider 控制台配置

### 4.1 Google

1. 在 Google Cloud Console 创建 OAuth 2.0 Web Application Client。
2. Authorized redirect URI 填写 Google 回调地址。
3. 记录 OAuth Client ID 和 Client Secret。
4. 生产环境建议保留 Google 默认 issuer `https://accounts.google.com`。
5. 运维端 `socialType=50`、`providerCode=GOOGLE`、`userType=会员`。

需要校验：

- `aud` 等于 OAuth Client ID。
- `iss` 为 Google 允许的 issuer。
- `nonce` 与本次事务一致。
- 使用邮箱注册时，`email_verified` 必须是可信布尔值或字符串 `true`。

### 4.2 Apple

1. 在 Apple Developer 创建 App ID 和用于 Web 的 Services ID。
2. 在 Services ID 中配置 Domain and Subdomains 与 Return URLs。
3. Return URL 填写 Apple 回调地址。
4. 创建 Sign in with Apple Key，下载 `.p8`，只允许下载一次。
5. 记录 Team ID、Key ID、Services ID 和 `.p8` 私钥。
6. 运维端 `socialType=60`、`providerCode=APPLE`、`userType=会员`。
7. `客户端编号` 填 Services ID。
8. `config_json` 只允许保存：

```json
{
  "teamId": "APPLE_TEAM_ID",
  "keyId": "APPLE_KEY_ID"
}
```

`.p8` 私钥必须通过运维端私钥字段或 `.p8` 文件选择器提交。服务端会将其加密后写入
`system_social_client.client_secret_cipher`。禁止把私钥写入 `config_json`、代码、
日志、前端静态配置或数据库明文列。

Apple 回调使用 `form_post`，网关同时支持 `GET` 和 `POST`。Apple 首次授权可能返回
`user` JSON，其中姓名可能包含非 ASCII 字符；它只用于初次展示昵称，不作为邮箱来源。

### 4.3 Facebook

1. 在 Meta Developer Console 创建应用并启用 Facebook Login。
2. Valid OAuth Redirect URIs 填写 Facebook 回调地址。
3. 记录 App ID 和 App Secret。
4. 运维端 `socialType=70`、`providerCode=FACEBOOK`、`userType=会员`。
5. Facebook 回调必须使用 HTTPS；非 HTTPS 地址会被后端拒绝。

## 5. 运维端配置

### 5.1 社交客户端凭据

路径：运维端 -> 系统管理 -> 社交客户端。

三方应用有两种作用域：

| 作用域 | `system_social_client.tenant_id` | 使用方式 |
|---|---:|---|
| 平台共享 | `0` | 所有租户均可选择，由平台超级管理员统一维护 |
| 当前租户专属 | 正整数 | 只允许该租户选择，由当前租户管理员维护 |

每个作用域、会员用户类型、Provider 只配置一条有效客户端记录。租户可以同时拥有平台共享应用
和本租户专属应用；同一 Provider 同时存在两种作用域时，本租户专属应用优先，未配置时才回退
平台共享应用。

通用字段：

| 字段 | 说明 |
|---|---|
| 应用名 | 可读名称，例如 `会员 Web Google 登录` |
| 社交平台 | Google / Apple / Facebook |
| 用户类型 | 会员 |
| 客户端编号 | OAuth Client ID、Apple Services ID 或 Facebook App ID |
| 客户端密钥 | Google/Facebook Secret；Apple 为 `.p8` 私钥 |
| 状态 | 启用 |
| Provider 编码 | 由前端按平台写入 `GOOGLE` / `APPLE` / `FACEBOOK` |
| 客户端键 | 对应 OAuth Client ID |
| 扩展配置 | Apple 只保存 `teamId/keyId` |

数据落库约束：

- 新代码只写 `client_secret_cipher`。
- `client_secret` 是旧兼容列，迁移后允许为空，不应再写入新明文。
- 运维端详情接口会返回解密后的密钥供编辑；接口权限必须是 `system:social-client:query`，
  且只能用 HTTPS 访问。
- 修改密钥后不需要重启 member-server；新请求会从数据库重新读取。
- 平台共享应用只有真实平台超级管理员可查询、创建、修改和删除。真实超管按登录用户自身的
  `system_users.tenant_id + super_admin` 判定，不能按当前 `tenant-id` 或 `visit-tenant-id` 判定。
- 普通租户管理员只能维护当前租户记录，不能读取或修改平台共享应用及其他租户应用。
- 渠道管理接口同样执行服务层租户边界：列表、应用选项、新建、修改和删除只能作用于登录用户
  自身租户；跨租户操作要求登录用户拥有 `system:tenant:visit`，且该权限必须回到登录用户
  自身租户上下文判断。修改渠道时禁止变更 `tenantId`，越权返回 `1_002_015_010`。

### 5.2 租户渠道启用

只配置社交客户端不会自动让登录按钮出现。还必须在该租户的会员 Web 渠道中增加一条：

```text
认证方式：第三方登录 / SOCIAL
Provider：GOOGLE / APPLE / FACEBOOK
社交客户端 ID：运维端客户端记录 ID
启用：是
```

会员渠道类型应为 `MEMBER_WEB_HOST`。渠道入口标识必须与浏览器实际访问的 Host 匹配；
本地 `yunshua:3100` 会先匹配 `yunshua:3100`，再回退匹配 `yunshua`。

当前网关按 `SOCIAL + providerCode` 判断渠道是否允许该登录方式；实际凭据按当前租户、
会员用户类型和 Provider 定位。渠道选择接口
`GET /admin-api/system/tenant-channel/social-client-options?tenantId=<id>&providerCode=<code>`
同时返回平台共享应用和指定租户专属应用，并标记 `scope=PLATFORM/TENANT`。

同一租户下不要为同一 Provider 创建多个会员客户端；不同租户可以各自创建专属应用。

登录页只展示“渠道已启用且能解析出客户端”的 Provider。若按钮不显示，优先检查：

1. 当前 Host 是否解析到正确租户渠道。
2. 渠道是否为启用状态。
3. 是否配置了 `SOCIAL` 认证方式。
4. `providerCode` 是否正确。
5. 会员用户类型是否与客户端记录一致。

## 6. 生产环境变量

网关：

```text
YUDAO_SECURITY_BFF_ENCRYPTION_KEY
YUDAO_SECURITY_BFF_OAUTH_CALLBACK_BASE_URL
YUDAO_SECURITY_BFF_MEMBER_WEB_BASE_URL
```

系统服务：

```text
YUDAO_SOCIAL_SECRET_KEY
```

要求：

- `YUDAO_SECURITY_BFF_ENCRYPTION_KEY` 至少 32 个字符，用于 BFF 会话和事务加密。
- `YUDAO_SECURITY_BFF_OAUTH_CALLBACK_BASE_URL` 填公开站点基地址，不带回调路径。
- `YUDAO_SECURITY_BFF_MEMBER_WEB_BASE_URL` 填会员 Web 公开基地址，用于错误页和成功跳转。
- `YUDAO_SOCIAL_SECRET_KEY` 用于社交客户端 Secret 的 SM4 加密；上线后必须稳定保存。
- 修改 `YUDAO_SOCIAL_SECRET_KEY` 会导致已有 `client_secret_cipher` 无法解密；轮换前必须先完成
  密钥迁移和重新加密。

生产网关必须包含：

```yaml
yudao:
  security:
    bff:
      enabled: true
      cookie-secure: true
      cookie-same-site: Lax
      require-explicit-oauth-origins: true
      allowed-origins:
        - https://<public-domain>
```

`require-explicit-oauth-origins=true` 时，回调基地址或会员 Web 基地址为空会直接返回稳定错误，
不会再从 `Host` / `X-Forwarded-*` 推导生产回调地址。

本地 HTTP 联调只允许：

```yaml
cookie-secure: false
require-explicit-oauth-origins: false
```

不要把这些值带入生产。

## 7. Cookie、CORS 与反向代理

三方登录要求浏览器在发起和回调之间保留事务 Cookie。

生产要求：

- 站点必须使用 HTTPS。
- 前端、网关和 Provider 回调必须保持同一公开站点域名。
- 反向代理必须保留 `Host`，并传递 `X-Forwarded-Host`、`X-Forwarded-Proto`。
- BFF 允许的 Origin 必须精确配置，不能用宽泛通配符。
- Apple 事务 Cookie 使用 `SameSite=None; Secure`，因此不能在纯 HTTP 生产域名使用。
- 普通会员 BFF 会话使用配置的 `SameSite`，同站部署默认 `Lax`。

如果接口返回 403，先检查 Origin 是否在 `allowed-origins`，以及代理是否改写了 Host。

## 8. 安全约束

- `state` 只允许消费一次，默认 5 分钟有效。
- Redis 事务中包含 Provider、租户、returnPath、nonce、callbackUri 和浏览器 Cookie 摘要。
- 回调必须同时通过 `state`、浏览器 Cookie 摘要和 Provider 校验。
- `returnPath` 只能是站内绝对路径；`//evil.example`、反斜杠和控制字符会被拒绝。
- Google、Apple 必须校验 ID Token 的 issuer、audience、expiresAt 和 nonce。
- Apple 的 `user` JSON 不作为可信邮箱来源。
- 不在日志中输出授权码、state、id_token、Cookie、Client Secret 或 Apple 私钥。
- JWKS 缓存是进程级的；多实例部署允许每个实例独立拉取一次。
- 不把外部身份只按邮箱合并。邮箱未验证或账号冲突必须返回稳定错误，由用户完成绑定。

## 9. 数据库迁移

脚本：

```text
agent-cloud-mini/sql/postgresql/system_social_type_oauth_providers_20261120.sql
agent-cloud-mini/sql/postgresql/system_social_client_platform_shared_20261121.sql
```

执行：

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-cloud-mini
$env:PGPASSWORD='<postgres-password>'
& 'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe' `
  -h 127.0.0.1 -U postgres -d 'agent-sys' `
  -v ON_ERROR_STOP=1 `
  -f '.\sql\postgresql\system_social_type_oauth_providers_20261120.sql'

& 'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe' `
  -h 127.0.0.1 -U postgres -d 'agent-sys' `
  -v ON_ERROR_STOP=1 `
  -f '.\sql\postgresql\system_social_client_platform_shared_20261121.sql'
```

核验：

```sql
SELECT column_name, is_nullable, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'system_social_client'
  AND column_name IN (
    'provider_code', 'client_key', 'issuer', 'client_secret_cipher',
    'config_json', 'capabilities_json', 'client_secret'
  )
ORDER BY column_name;

SELECT value, label, status, deleted
FROM public.system_dict_data
WHERE dict_type = 'system_social_type'
  AND value IN ('50', '60', '70')
ORDER BY value;

SELECT tenant_id, provider_code, user_type, status, count(*)
FROM public.system_social_client
WHERE deleted = 0
GROUP BY tenant_id, provider_code, user_type, status
ORDER BY tenant_id, provider_code, user_type;
```

预期：

- `client_secret.is_nullable = YES`
- OAuth 扩展字段存在
- `50/60/70` 三个字典项存在且启用
- `tenant_id='0'` 只用于平台共享应用；租户专属应用使用真实租户编号
- 脚本连续执行两次不报错、不重复插入

## 10. 错误排查

| 错误 | 常见原因 | 处理 |
|---|---|---|
| `provider_not_configured` | 当前渠道未启用该 Provider | 检查会员渠道 `SOCIAL` 行 |
| `provider_unavailable` | 客户端未配置、密钥解密失败、Provider 不可达 | 检查客户端状态、Provider 编码和密钥 |
| 当前租户看不到已有平台应用 | 不是真实平台超管，或作用域筛选选成了“当前租户专属” | 平台共享由真实超管维护；租户侧选择本租户应用或回退平台共享 |
| 租户 A 看不到租户 B 的专属应用 | 属预期隔离 | 不要跨租户复制 ID；由租户 B 管理员维护或另建本租户应用 |
| `state_expired` | 超过 5 分钟、重复回调、Redis 丢失 | 重新发起登录 |
| `invalid_callback` | 浏览器 Cookie 不一致或 Provider 不匹配 | 检查域名、跨站 Cookie、代理和回调地址 |
| `missing_code` | Provider 未返回 code | 检查 Provider 控制台和网络 |
| `account_conflict` | 外部身份与现有会员冲突 | 进入会员绑定流程 |
| `email_not_verified` | Google 邮箱未验证 | 要求用户使用已验证邮箱 |
| 403 | Origin 不允许或渠道未启用 | 检查 `allowed-origins` 和渠道 Host |
| 登录后仍显示未登录 | BFF Cookie 未写入或跨站 | 检查 HTTPS、SameSite、代理和公开域名 |

排查时不要打印完整回调 URL 查询串，也不要记录 `code/state/id_token`。

## 11. 验证命令

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-cloud-mini
& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B -pl yudao-gateway -am `
  '-Dtest=BffAuthControllerTest,BffCookieSupportTest' `
  '-Dsurefire.failIfNoSpecifiedTests=false' test

& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B `
  -pl yudao-module-system/yudao-module-system-server -am `
  '-Dtest=SocialClientServiceImplTest' `
  '-Dsurefire.failIfNoSpecifiedTests=false' test

& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B `
  -pl yudao-module-member/yudao-module-member-server -am `
  '-Dtest=MemberAuthSocialLoginTest' `
  '-Dsurefire.failIfNoSpecifiedTests=false' test

cd F:\Workspaces\58部门ai\agent-model\agent-hlw-web
pnpm verify

cd F:\Workspaces\58部门ai\agent-model\agent-sys-web
pnpm ts:check
pnpm lint
```

本次已完成结果：

- 网关 16/16
- 系统端作用域与渠道定向测试 37/37
- 会员端 3/3
- PC `pnpm verify` 通过，单测 370/370
- 运维端 `pnpm ts:check`、定向 ESLint、Prettier 和 `pnpm build:local` 通过
- 后端 system-server 全量测试 163/163 通过
- 作用域迁移脚本连续执行两次通过
- 真实接口已验证：平台/租户分页过滤、租户 1 与租户 123 的临时专属应用创建与删除、
  渠道选项只合并“平台共享 + 当前租户”、真实超管读取平台共享记录。
- 真实超级管理员读取租户 123 的访问渠道成功；带 `visit-tenant-id: 123` 再次读取仍成功，
  证明权限按登录用户自身租户 1 判断，不按访问租户的角色缓存判断。
- 查询租户 123 的 Google 应用选项成功，返回平台共享应用（`scope=PLATFORM`、`tenantId=0`）。
- 未登录访问渠道接口返回业务码 `401`。
- 尝试把租户 123 的渠道改到租户 122 被拒绝，实际响应业务码 `1002015010`
  （错误码常量 `1_002_015_010`），渠道所属租户未改变。
- 服务层测试覆盖渠道列表、应用选项、创建、修改、删除的跨租户拒绝，禁止通过修改接口转移
  租户，以及 `visit-tenant-id` 切换后仍按登录租户判断 `system:tenant:visit`
- 普通租户管理员真实令牌未取得，其不可读取或修改平台共享应用由服务层单测覆盖；
  不能用猜测密码或修改既有账号密码替代该验证

真实 Provider 登录仍需在提供正式凭据后补测。

## 12. system-server 构建与发布

`system-server` 是 Spring Boot 可执行 fat jar。Windows 会锁定正在运行的 jar，
因此打包前必须先停止服务：

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
.\scripts\agent.cmd stop system

cd ..\agent-cloud-mini
& 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' -B `
  -pl yudao-module-system/yudao-module-system-server -am `
  '-DskipTests' '-Dcheckstyle.skip=true' '-Dmaven.javadoc.skip=true' clean package

cd ..\agent-model-workspace
.\scripts\agent.cmd start system
```

禁止在服务运行时覆盖同名可执行 jar。Maven 会先写入新的薄 jar，再由 Spring Boot
`repackage` 补充依赖；如果旧进程锁住文件，改名到 `.jar.original` 会失败，最终可能
留下仅约 1.8 MB、没有 `BOOT-INF/lib` 和 `Main-Class` 的半成品。旧进程继续运行后，
一旦懒加载尚未初始化的类，就会报类缺失，并可能表现为 Tomcat、静态资源映射或接口
突然 500，容易误判为代码回归。

构建失败后的处理顺序：

1. 立即停止对应服务，不启动失败产物。
2. 执行带 `clean` 的完整 `package`，确认日志出现
   `adding nested dependencies in BOOT-INF`。
3. 校验 jar 存在 `Main-Class: org.springframework.boot.loader.launch.JarLauncher`
   和 `Start-Class: cn.iocoder.yudao.module.system.SystemServerApplication`，
   且 `BOOT-INF/lib` 非空。
4. 启动后检查 liveness/readiness 均为 `UP`，再验证实际接口。
