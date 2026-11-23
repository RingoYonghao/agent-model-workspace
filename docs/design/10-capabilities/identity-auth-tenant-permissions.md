# 身份、认证、租户与权限

> 文档状态：current  
> 责任域：身份与安全  
> 最后核对：2026-11-22  
> 关联需求：AUTH  
> 代码证据：`agent-cloud-mini/yudao-module-member/yudao-module-member-server/src/main/java`、`agent-cloud-mini/yudao-gateway/src/main/java`  
> 测试映射：auth-tenant 与 menu-permission 套件

## 1. 目标

定义当前系统中系统用户、会员、租户、角色、渠道、登录方式和 Token 的行为，确保测试能明确区分：

- 管理员身份与会员身份；
- 平台租户与会员租户；
- 登录账号与某个租户下的会员；
- Web Cookie 会话与小程序 Bearer Token；
- 未登录、待分配、禁用和过期状态。

### AUTH-000 当前身份能力状态

| 能力 | 代码/数据是否保留 | 当前是否启用 | 默认行为 |
|---|---|---|---|
| 匿名会员 | 是 | 否 | `/member/auth/anonymous-login` 返回“游客模式未开启”；设备指纹不采集 |
| 预览身份 | 是 | 否 | 普通开发、staging、生产均进入真实登录流程 |

“未登录可排盘”是公开计算能力，不依赖匿名会员。匿名会员关闭后，纯前端排盘、历法和出生地等能力仍可用；需要持久化或调用会员接口的动作要求真实登录。

匿名会员只在以下条件同时满足时恢复：

1. 产品明确需要设备级试算或临时数据；
2. 设置 `MEMBER_ANONYMOUS_ENABLED=true`；
3. 如确需设备指纹找回，再单独设置 `member.anonymous.fingerprint-enabled=true`；
4. 完成数据清理、匿名转正、Token 撤销和租户隔离回归。

## 2. PC 身份模式

### AUTH-001 身份模式

`agent-hlw-web` 的部署配置 `portalIdentityMode` 仅允许：

| 值 | 身份来源 | API 前缀 | Cookie |
|---|---|---|---|
| `admin` | `system_users` | `/admin-api` | `hlw_bff_session_admin` |
| `member` | `member_user` | `/app-api` | `hlw_bff_session_member` |

优先级：

1. `public/config.json`；
2. `VITE_PORTAL_IDENTITY_MODE`；
3. 代码默认 `member`。

当前仓库 `public/config.json` 为 `admin`，属于部署配置，不得视为产品固定规则。

### AUTH-002 同一浏览器双会话

管理员和会员 Cookie 独立保存。切换到另一身份时，如果目标身份已登录，应直接使用其会话；未登录才显示对应登录入口。

### AUTH-003 不得混用 API 与身份

- admin 会话只能调用 `/admin-api`；
- member 会话只能调用 `/app-api`；
- 业务代码不得自行拼接另一身份的 API 前缀；
- 管理端 AI 使用独立 `/admin-api/miniapp/insight/*` 入口。

## 3. 管理员登录

当前登录方式由租户渠道配置决定：

- 用户名密码；
- 手机验证码；
- 邮箱验证码；
- 邮箱密码；
- 已启用的第三方登录。

管理员登录通过 BFF：

- 登录接口：`/admin-api/bff/auth/*`；
- 浏览器不保存 Access/Refresh Token；
- 会话保存在 HttpOnly Cookie；
- 前端本地只保存认证标记和 CSRF Token；
- POST/PUT/DELETE 携带 `X-CSRF-Token`。

管理员密码登录前会将密码按当前前端规则派生后提交。

## 4. 会员登录与注册

### AUTH-010 可用方式

当前后端支持：

- 手机号 + 密码；
- 中文/昵称登录名 + 密码；
- 手机号 + 验证码；
- 邮箱 + 验证码；
- 邮箱 + 密码；
- 第三方社交登录；
- 微信小程序登录；
- 设备匿名登录（能力保留、当前暂停；仅显式开启测试/演示环境时可用）。

租户渠道决定前端实际展示方式。前端没有渠道配置时使用有限 fallback，不应把 fallback 当作全部能力已启用。

### AUTH-011 注册

- 手机号验证码注册；
- 邮箱验证码注册；
- 注册需要登录名和密码；
- 注册会员默认关联当前渠道租户；
- 会员角色由成员角色配置决定；
- 系统管理员的公开注册按审批配置处理，不等同于会员注册。

### AUTH-012 登录后继续任务

任何需要登录的动作触发登录弹窗时：

1. 保存当前页面动作和业务上下文；
2. 用户确认登录后弹出登录；
3. 登录成功回到原动作；
4. 排盘输入、盘面和未提交 AI 意图不得丢失；
5. 用户取消时保持在原页面。

## 5. 会员账户与租户会员模型

### AUTH-020 平台身份

`member_account` 表示平台级自然人身份：

- `public_id` 是稳定的对外身份编号；
- `login_name` 和 `login_name_normalized` 是平台级登录名；
- 一个平台身份可以绑定手机号、邮箱、第三方身份；
- `security_version` 用于统一撤销旧会话。

### AUTH-021 租户会员

`member_user` 表示某个租户下的会员上下文：

- 必须带 `tenant_id`；
- 通过 `account_id` 关联平台身份；
- 可以拥有独立昵称、等级、积分和会员状态；
- 结构上保留关联设备匿名身份的能力；匿名能力当前暂停；
- 可以有待分配租户状态；
- 它不是 `system_users` 中的系统管理员、租户管理员或租户员工。

### AUTH-022 独立租户密码

`member_user_credential` 保存租户会员自己的密码凭据：

- 唯一范围由租户和会员决定；
- 改密和停用按租户隔离；
- 平台身份级安全版本不能替代租户会员密码状态；
- 兼容“设置全局会员密码”这一显式操作：运维端设置同一 `member_account` 下全部有效 `member_user` 的会员登录密码，每条凭据仍使用独立随机盐；它不是共享同一份密码凭据。

### AUTH-024 后台管理员与会员的边界

`system_users` 保存系统管理员、租户管理员和租户员工等后台账号；`system_tenant` 只表示组织和业务空间，不是登录用户。所有会员密码功能只处理 `member_user` 及 `member_user_credential`，不得误写成“租户密码”或修改 `system_users.password`。

运维端当前提供三类互不替代的密码能力：

| 能力 | 影响对象 | 权限 | 说明 |
| --- | --- | --- | --- |
| 设置全局会员密码 | 同一 `member_account` 下全部有效 `member_user` | `member:user:sync-account-password` | 覆盖各租户会员密码并撤销对应会员会话 |
| 重置租户会员密码 | 指定 `system_tenant.id` 下全部有效 `member_user` | `member:user:reset-tenant-passwords` | 只改该租户会员，不改该租户的 `system_users` 账号 |
| 补齐跨租户会员密码凭据 | 同一 `member_account` 在其他正常租户中缺失密码的 `member_user` | `member:user:repair-tenant-password` | 只补缺失，不覆盖已有密码 |

运维端操作入口、请求示例、预览与执行结果、数据库变化、会话影响和验收方法见《用户权限安全维护手册》4.10.2 至 4.10.4。

### AUTH-023 登录标识绑定

`member_login_binding` 保存手机号、邮箱、用户名和第三方标识：

- `identifier_normalized` 是查重和唯一匹配依据；
- 展示值单独保存；
- 同一外部身份在一个具体客户端/受众下只能绑定一个平台身份；
- 第三方身份必须带客户端或 AppID 语义，不能只按 Provider 合并。

## 6. 租户与渠道

### AUTH-030 Host 解析

PC 按以下顺序解析租户渠道：

1. `host:port` 精确匹配；
2. 同 Host 不带端口；
3. 当前租户默认 PC 渠道。

未匹配 Host：

- member 渠道在允许 fallback 时进入待分配租户；
- admin 使用请求租户；
- 不得把未知 Host 静默归到任意正常业务租户。

### AUTH-031 请求租户必须一致

以下三者必须相等：

```text
会话 tenant_id
请求 tenant-id
业务数据 tenant_id
```

`tenant-id` 必须由统一会话层注入；业务 API 不得手工写死 fallback 租户。

### AUTH-032 渠道登录能力

`system_tenant_channel_auth` 定义：

- 渠道；
- 登录方式；
- Provider；
- 第三方 Client ID；
- 启用状态和排序。

前端只展示启用且字段完整的登录方式。第三方方式缺少 Client ID 时不得生成按钮。

BFF 必须按入口选择渠道类型：

- `/admin-api/bff/auth/**` 使用 `ADMIN_WEB_HOST`；
- `/admin-api/bff/auth/member/**` 和 `/app-api/**` 使用 `MEMBER_WEB_HOST`。

同一 `channel_identifier` 可以分别配置一条管理端渠道和一条会员端渠道；两者登录方式
不得交叉授权。新增会员渠道时不得复用编辑管理端渠道的方式替代，渠道类型变更只更新
当前记录。

## 7. 待分配会员

### AUTH-040 识别

满足 `member_user.tenant_membership_status=PENDING_ASSIGNMENT` 的会员是待分配会员。

### AUTH-041 允许

- 登录；
- 获取身份；
- 菜单；
- 排盘；
- 临时 AI 解读。

### AUTH-042 禁止

- 保存正式档案；
- 创建 AI 解读记录；
- 导出 Word/PDF/ZIP/XLSX；
- 支付和交易；
- 其他需要长期保留的业务写入。

### AUTH-043 分配

管理员分配目标租户后：

- 更新 tenant membership；
- 写入目标租户和分配审计；
- 该会员后续请求使用目标租户；
- 已有会话的租户上下文必须被撤销或刷新，不得继续沿用待分配租户。

## 8. 角色与菜单权限

### AUTH-050 管理员权限

- 系统角色带 `tenant_id`；
- 菜单通过 `system_role_menu` 授权；
- 管理端接口通过 `@PreAuthorize` 校验权限标识。

### AUTH-051 会员权限

- 会员角色使用 `member_user_role`；
- `member_user_role.tenant_id` 保留在关联上，防止跨租户角色复用；
- 角色定义保存在 `system_role`，并通过 `principal_type=MEMBER` 与管理员角色隔离；
- 会员角色定义入口为“系统管理 → 角色管理 → 会员角色”；
- 单个会员的角色分配入口为“会员中心 → 会员管理 → 分配角色”；
- 管理接口固定校验租户、`principal_type=MEMBER` 和角色启用状态，并自动保留 `member_normal`；
- 会员菜单由角色码和会员等级映射计算；
- 会员菜单接口未登录时只返回公共菜单。

### AUTH-052 租户套餐同步

修改租户套餐后，应重新同步租户管理员角色权限。测试必须直接验证：

- 套餐新增菜单后管理员可见；
- 套餐移除菜单后管理员不可见；
- 重新登录不是唯一生效方式；
- 已签发会话的权限缓存不会继续放行被撤销菜单。

## 9. Token 与会话

### AUTH-060 PC BFF

- Cookie 为 HttpOnly；
- Access/Refresh Token 不暴露给 JavaScript；
- CSRF Token 不匹配返回 403；
- 401 清理对应身份 Cookie 并进入登录；
- Token 刷新采用单会话锁，避免并发刷新消耗 Refresh Token；
- Refresh Token 使用 Family，检测重放后撤销整个 Family。

### AUTH-061 小程序

- 客户端使用 Bearer Token；
- 租户由显式 `tenant-id` 提供；
- 匿名 Token 与正式 Token 在实现上走同一认证链路，但匿名能力当前暂停；
- 小程序启动时若服务端明确返回 `anonymousEnabled=false`，必须清理本地旧匿名身份；
- 不同租户的会员 Token 不能混用。

### AUTH-062 撤权

以下操作必须撤销旧会话：

- 管理员改密或重置密码；
- 会员改密；
- 用户禁用；
- 租户会员停用；
- 安全版本提升；
- 管理员主动撤销会话。

### AUTH-063 验证码模板按业务用途路由

验证码发送不依赖固定模板编码，而是按「业务用途」解析模板：

1. 先取当前租户 + 业务用途的模板；
2. 取不到再取平台共享 + 同一业务用途的模板；
3. 两者都没有则发送失败，**不回退到任意模板**。

固定用途编码：

- 邮件：`AUTH_EMAIL_CODE`
- 短信：`AUTH_SMS_CODE`

约束：每个租户每个固定用途最多一个模板，平台共享同理，由唯一索引保证；`GENERAL` 用途允许多个普通模板。新增固定用途必须同时改唯一索引，否则「取第一条」会变成随机行为。

验证：`AuthEmailCodeServiceTest`、`SmsCodeServiceImplTest`、`TenantScopedMailConfigTest`、`TenantScopedSmsConfigTest`、`TenantValidationTest`；真实发送记录见 [2026-11-11 模板路由验证](../../testing/70-evidence/releases/2026-11-11-template-usage-routing.md)。

## 10. MFA 与安全

### AUTH-070 管理员 MFA

管理员 MFA 包含：

- TOTP 绑定与验证；
- 恢复码；
- WebAuthn/Passkey；
- 高风险操作 Step-up。

### AUTH-071 敏感操作

管理端档案导出、文件下载等敏感操作，在 MFA 开启时需要：

- 已绑定 MFA；
- 当前 Step-up Grant 有效；
- 使用正确 scope。

### AUTH-072 登录保护

- 管理员和会员密码登录均有限流/锁定；
- 验证码有发送频率和一次性消费；
- 登录失败不得泄露“账号存在/不存在”等细节；
- 安全事件和告警可按 Trace ID 查询。

## 11. 验收矩阵

| 场景 | 期望 |
|---|---|
| admin 登录后进入 AI | 全部请求走 `/admin-api`，Cookie 为 admin |
| member 登录后进入 AI | 全部请求走 `/app-api`，Cookie 为 member |
| 同浏览器两种身份都存在 | 按当前身份模式选择对应 Cookie |
| 匿名会员默认关闭 | 匿名登录被明确拒绝，前端不循环重试 |
| 匿名会员关闭后旧本地 Token | 服务端明确返回关闭时清理，按未登录处理 |
| 未登录纯前端排盘 | 仍可完成，不要求匿名会员 |
| 普通开发/生产构建 | 默认不进入预览身份 |
| 请求租户与会话不一致 | 401，且不执行业务 |
| 待分配会员保存档案 | 403 |
| 待分配会员排盘/临时 AI | 允许 |
| 修改套餐后不重新登录 | 权限立即按同步结果生效 |
| 改密后旧 Token | 401 |
| Refresh Token 重放 | 整个 Family 撤销 |
| 第三方 Client ID 缺失 | 不显示该登录按钮 |

## 12. 代码证据

- `agent-hlw-web/apps/pc/src/session.ts`
- `agent-hlw-web/packages/auth/src/bff-session.ts`
- `agent-hlw-web/apps/pc/src/auth/auth-methods.ts`
- `agent-cloud-mini/yudao-gateway/src/main/java/.../bff`
- `agent-cloud-mini/yudao-module-member/.../controller/app/auth/AppAuthController.java`
- `agent-cloud-mini/yudao-module-member/.../service/auth`
- `agent-cloud-mini/yudao-module-system/.../controller/admin/auth/AuthController.java`
- 运行库身份表结构

## 13. 旧文档冲突

- 旧文档曾使用 `authMode`，当前代码实际配置键为 `portalIdentityMode`。
- 旧权限文档中存在“member_account 保留兼容副本密码”的早期说法，与当前 `member_user_credential` 模型不再一致。
- `LOCAL` Provider 已改为 `PLATFORM / 本站账号`。
