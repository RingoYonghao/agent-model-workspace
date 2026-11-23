# 数据库表关系与业务数据地图

> 文档状态：current  
> 责任域：后端契约  
> 最后核对：2026-11-12  
> 关联需求：DATA  
> 代码证据：`agent-cloud-mini/sql`、`agent-cloud-mini/yudao-module-system`、`agent-cloud-mini/yudao-module-member`、`agent-cloud-mini/yudao-module-miniapp`、`agent-platform/agent-persistence`、`agent-platform/agent-bootstrap/src/main/resources/db/migration`  
> 测试映射：数据库约束检查、跨库关联检查、档案与 AI 集成测试

## 1. 先看这里

这份文档解决四个问题：

1. 一个业务对象落在哪张表；
2. 两张表通过哪个字段关联、是一对一还是一对多；
3. 数据库是否真的强制了这条关系；
4. 删除、跨租户、跨数据库或历史数据异常时，应该从哪里排查。

当前项目只有两个核心 PostgreSQL 数据库：

| 数据库 | 使用者 | 有效表数量 | 主要业务 |
|---|---|---:|---|
| `agent-sys` | system、member、miniapp、infra、IM、Pay、AI 等微服务共用 | 148 | 租户、管理员、会员、权限、档案、导出、认证、通知、IM、支付 |
| `agent_platform` | agent-platform | 15（另有 1 张 Flyway 表） | Agent、模型、会话、消息、文件、技能、知识库、调用日志 |

`agent-sys` 另外还有 21 张地区备份表、11 张 Quartz 表、5 张演示表和 3 张临时/历史表。
这些表不属于业务关系主体，集中列在第 14 节。

### 1.1 最常用的查询入口

| 想确认的问题 | 跳到 |
|---|---|
| 会员、账号、租户是什么关系 | [第 4 节](#4-租户管理员权限与会员身份) |
| 第三方登录身份绑定到谁 | [第 5 节](#5-租户渠道与第三方身份) |
| 档案、AI 解读、导出文件怎么串联 | [第 6 节](#6-档案ai-解读与导出) |
| 两个数据库如何关联 | [第 7 节](#7-跨数据库逻辑关系) |
| 邮件、短信、站内信按租户怎么找 | [第 8 节](#8-邮件短信与通知) |
| Agent Platform 的表怎么关联 | [第 9 节](#9-agent-platform-数据库) |
| AI、IM、Pay、小程序表的业务关系 | 第 10 至 13 节 |
| 两张表有没有物理外键 | [第 2 节](#2-关系类型与当前物理外键) |
| 只知道一个 ID，怎么判断它指向哪张表 | [第 15 节](#15-关联字段快速索引) |
| 当前开发库是否存在孤儿数据 | [第 16 节](#16-当前关系完整性与孤儿数据快照) |
| 全库到底有哪些表 | [第 14 节](#14-有效表目录) |

## 2. 关系类型与当前物理外键

### 2.1 图例

| 标记 | 含义 |
|---|---|
| `FK` | PostgreSQL 中存在真实外键约束 |
| `业务` | 代码、字段语义和查询证明有关联，但数据库不强制 |
| `跨库` | 两个数据库之间通过业务编号连接，不可能有物理外键 |
| `多态` | 目标表由 `*_type` 字段决定 |
| `弱关联` | CSV、JSON、Trace、名称或业务键关联，允许目标暂时不存在 |
| `1:N` | 一行来源关联多行目标 |
| `N:M` | 通过中间表形成的多对多 |

关系方向和 SQL 外键方向一致：`来源表.字段 -> 目标表.字段`。

### 2.2 当前物理外键

截至 2026-11-12，`agent-sys` 共只有 8 条物理外键，其中 5 条属于 Quartz：

| 来源 | 目标 | 类型 |
|---|---|---|
| `member_login_binding.account_id` | `member_account.id` | `FK` |
| `member_user.account_id` | `member_account.id` | `FK` |
| `member_user_credential(tenant_id, member_user_id)` | `member_user(tenant_id, id)` | `FK`，组合外键 |
| `qrtz_blob_triggers` | `qrtz_triggers` | `FK`，技术表 |
| `qrtz_cron_triggers` | `qrtz_triggers` | `FK`，技术表 |
| `qrtz_simple_triggers` | `qrtz_triggers` | `FK`，技术表 |
| `qrtz_simprop_triggers` | `qrtz_triggers` | `FK`，技术表 |
| `qrtz_triggers` | `qrtz_job_details` | `FK`，技术表 |

`agent_platform` 当前没有任何物理外键。

这意味着以下做法是错误的：

- 看见字段叫 `user_id` 就认为它一定是 `system_users.id`；
- 看见 `role_id` 就直接相信删除角色会级联删除授权；
- 看见 `conversation_id` 就认为它指向 `conversation.id`；
- 认为删除档案会自动删除 `archive_entry`、导出文件或 Agent 会话；
- 认为 `agent_platform` 删除会话后，`agent-sys.archive_entry` 中的历史解读会消失。

数据库当前采用的约定是：**主数据由主表维护，引用完整性主要由应用服务、唯一索引、状态字段和定时巡检保证。**

### 2.3 判断关系时看什么

按以下优先级取证：

1. 当前数据库的 `pg_constraint`、唯一索引和字段注释；
2. 当前实体类、Mapper 的查询条件和 Service 写入逻辑；
3. SQL 迁移脚本中的回填 JOIN、唯一约束和注释；
4. 当前设计文档；
5. 历史文档或聊天记录。

只靠字段同名不能证明关系。

## 3. 全库业务关系总览

```mermaid
flowchart LR
  subgraph SYS["agent-sys"]
    T["system_tenant<br/>租户"]
    U["system_users<br/>管理员"]
    R["system_role<br/>角色"]
    M["system_menu<br/>菜单/权限"]
    C["system_tenant_channel<br/>访问渠道"]

    A["member_account<br/>全局会员身份"]
    MU["member_user<br/>租户会员"]
    CR["member_user_credential<br/>租户独立密码"]

    X["system_external_identity<br/>外部身份"]
    XB["system_external_identity_binding<br/>外部身份绑定"]

    AR["archive_record<br/>档案/草稿"]
    AE["archive_entry<br/>笔记/AI 解读/精读"]
    AG["archive_group<br/>档案分组"]
    AT["archive_tag<br/>档案标签"]
    ART["archive_record_tag<br/>档案-标签"]

    DF["document_generated_file<br/>可下载文件目录"]
    DL["document_export_log<br/>导出操作日志"]
    IS["insight_session<br/>盘面暂存"]
  end

  subgraph PLAT["agent_platform"]
    PC["conversation<br/>Agent 会话"]
    PM["message<br/>消息"]
    MF["message_file<br/>消息-文件"]
    FO["file_object<br/>文件对象"]
    AC["agent_config<br/>Agent"]
    AMB["agent_model_binding<br/>Agent-模型"]
    LM["llm_model<br/>模型"]
    LP["llm_provider<br/>接入点"]
    LC["llm_credential<br/>凭证"]
    AL["api_call_log<br/>API 调用"]
    LL["llm_call_log<br/>LLM 调用"]
  end

  T -->|"package_id 业务"| TP["system_tenant_package"]
  T -->|"admin_user_id 业务"| U
  T -->|"tenant_id 业务"| U
  T -->|"tenant_id 业务"| C
  U -->|"system_user_role N:M"| R
  R -->|"system_role_menu N:M"| M

  T -->|"tenant_id 业务"| MU
  A -->|"account_id FK"| MU
  A -->|"account_id FK"| LB["member_login_binding"]
  MU -->|"tenant_id + member_user_id FK"| CR
  MU -->|"member_user_role N:M"| R

  LP -->|"credential_id 业务"| LC
  LM -->|"provider_name 业务键"| LP
  AC -->|"agent_id 业务"| AMB
  AMB -->|"model_id 业务"| LM

  X -->|"provider_client_id 业务"| XPC["system_identity_provider_client"]
  X -->|"external_identity_id 业务"| XB
  XB -.->|"principal_id 多态"| A
  XB -.->|"principal_id 多态"| U

  MU -->|"user_id 业务"| AR
  AG -->|"group_id 业务"| AR
  AR -->|"record_id 业务"| AE
  AR -->|"record_id 业务"| ART
  AT -->|"tag_id 业务"| ART
  AR -->|"record_id 业务"| DF
  AE -->|"entry_id 业务"| DL
  AE -->|"entry_id / source_id 业务"| DF
  AR -->|"record_id 业务"| IS

  PC -->|"conversation_id 业务"| PM
  PM -->|"message_id 业务"| MF
  FO -->|"file_id 业务"| MF
  PC -->|"conversation_id 业务"| FO
  AL -->|"trace_id 业务"| LL
  AC -->|"provider / model 快照"| AL

  AE -.->|"跨库 conversation_id"| PC
  IS -.->|"跨库 conversation_id"| PC
```

## 4. 租户、管理员、权限与会员身份

### DATA-200 租户、管理员和权限

```mermaid
erDiagram
  SYSTEM_TENANT_PACKAGE ||--o{ SYSTEM_TENANT : "package_id"
  SYSTEM_TENANT ||--o{ SYSTEM_USERS : "tenant_id"
  SYSTEM_TENANT ||--o| SYSTEM_USERS : "admin_user_id"
  SYSTEM_USERS ||--o{ SYSTEM_USER_DEPT : "user_id"
  SYSTEM_DEPT ||--o{ SYSTEM_USER_DEPT : "dept_id"
  SYSTEM_DEPT ||--o{ SYSTEM_DEPT : "parent_id"
  SYSTEM_USERS ||--o{ SYSTEM_USER_ROLE : "user_id"
  SYSTEM_ROLE ||--o{ SYSTEM_USER_ROLE : "role_id"
  SYSTEM_ROLE ||--o{ SYSTEM_ROLE_MENU : "role_id"
  SYSTEM_MENU ||--o{ SYSTEM_ROLE_MENU : "menu_id"
  SYSTEM_MENU ||--o{ SYSTEM_MENU : "parent_id"
  SYSTEM_USERS ||--o{ SYSTEM_USER_POST : "user_id"
  SYSTEM_POST ||--o{ SYSTEM_USER_POST : "post_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 业务说明 |
|---|---|---|---|---|
| `system_tenant.package_id` | `system_tenant_package.id` | 套餐 1:N 租户 | 业务 | 多个租户可共用套餐 |
| `system_tenant.admin_user_id` | `system_users.id` | 租户 N:1 管理员 | 业务 | 当前主管理员；不是唯一管理员 |
| `system_users.tenant_id` | `system_tenant.id` | 租户 1:N 管理员 | 业务 | 管理员数据作用域 |
| `system_user_dept.user_id` | `system_users.id` | 管理员 N:M 部门 | 业务 | 一个用户可归属多个部门 |
| `system_user_dept.dept_id` | `system_dept.id` | 管理员 N:M 部门 | 业务 | 每个用户最多一个 `is_primary=1` |
| `system_dept.parent_id` | `system_dept.id` | 自关联树 | 业务 | 部门层级 |
| `system_dept.leader_user_id` | `system_users.id` | 部门 N:1 负责人 | 业务 | 展示和组织关系 |
| `system_user_role.user_id` | `system_users.id` | 用户 N:M 角色 | 业务 | 管理员角色授权 |
| `system_user_role.role_id` | `system_role.id` | 用户 N:M 角色 | 业务 | 角色必须与用户租户一致 |
| `system_role_menu.role_id` | `system_role.id` | 角色 N:M 菜单 | 业务 | 功能授权 |
| `system_role_menu.menu_id` | `system_menu.id` | 角色 N:M 菜单 | 业务 | 页面、按钮和 API 权限 |
| `system_menu.parent_id` | `system_menu.id` | 自关联树 | 业务 | `0` 表示根节点 |
| `system_user_post.user_id` | `system_users.id` | 用户 N:M 岗位 | 业务 | 规范化岗位关系 |
| `system_user_post.post_id` | `system_post.id` | 用户 N:M 岗位 | 业务 | 规范化岗位关系 |

需要特别注意：

- `system_users.post_ids` 是历史 CSV 快照，`system_user_post` 才是查询岗位时的规范关系。
- `system_users` 已无 `dept_id`。部门归属唯一来源是 `system_user_dept`；旧列已由迁移脚本回填后删除。
- 管理员数据权限中的“本部门”和“本部门及下级”按全部 `system_user_dept` 归属部门取并集。
- `system_tenant_package.menu_ids` 是套餐包含的 `system_menu.id` 列表，未做关联表；角色菜单和套餐菜单是两个层次，不能互相替代。
- `system_role` 的唯一业务键是 `(tenant_id, principal_type, code)`；代码里引用角色时应明确租户和主体类型。
- `system_menu` 的唯一业务键是 `(platform, code)`；`admin`、`web`、`miniapp` 可以拥有相同 code，但语义应保持同一业务模块。

### DATA-201 全局会员身份与租户会员

```mermaid
erDiagram
  MEMBER_ACCOUNT ||--o{ MEMBER_USER : "account_id"
  MEMBER_ACCOUNT ||--o{ MEMBER_LOGIN_BINDING : "account_id"
  MEMBER_USER ||--o{ MEMBER_USER_CREDENTIAL : "tenant_id + member_user_id"
  MEMBER_USER ||--o{ MEMBER_USER_ROLE : "member_user_id"
  SYSTEM_ROLE ||--o{ MEMBER_USER_ROLE : "role_id"
  MEMBER_USER ||--o{ MEMBER_DEVICE : "member_user_id"
  MEMBER_USER ||--o{ MEMBER_ADDRESS : "user_id"
  MEMBER_USER ||--o{ MEMBER_PREFERENCE : "member_user_id"
  MEMBER_LEVEL ||--o{ MEMBER_USER : "level_id"
  MEMBER_GROUP ||--o{ MEMBER_USER : "group_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 业务说明 |
|---|---|---|---|---|
| `member_user.account_id` | `member_account.id` | 全局身份 1:N 租户会员 | `FK` | 同一自然人在不同租户各有一条会员 |
| `member_login_binding.account_id` | `member_account.id` | 全局身份 1:N 登录标识 | `FK` | 手机号、邮箱、全局登录名绑定到平台身份 |
| `member_user_credential(tenant_id, member_user_id)` | `member_user(tenant_id, id)` | 会员 1:N 凭据 | `FK` | 密码按租户会员独立 |
| `member_user_role.member_user_id` | `member_user.id` | 会员 N:M 角色 | 业务 | 会员角色授权 |
| `member_user_role.role_id` | `system_role.id` | 会员 N:M 角色 | 业务 | 角色必须属于同一租户 |
| `member_device.member_user_id` | `member_user.id` | 会员 1:N 设备 | 业务 | 设备找回与风控 |
| `member_preference.member_user_id` | `member_user.id` | 会员 1:N 偏好 | 业务 | 按 `preference_scope + preference_scope_key` 唯一 |
| `member_address.user_id` | `member_user.id` | 会员 1:N 地址 | 业务 | `user_id` 是租户会员 |
| `member_user.level_id` | `member_level.id` | 等级 1:N 会员 | 业务 | 租户内等级 |
| `member_user.group_id` | `member_group.id` | 会员组 1:N 会员 | 业务 | 用户运营分组，不是档案分组 |
| `member_user.tag_ids` | `member_tag.id` | 弱关联 | 弱关联 | CSV 字段，不是规范 N:M 表 |

会员域最常见的四条链路：

```text
登录标识
  member_login_binding.account_id
    -> member_account.id
    -> member_user.account_id
    -> member_user.id
    -> 业务表.user_id
```

```text
登录后的租户会员
  member_user.id
    -> member_user_credential.member_user_id
    -> 校验该租户下的独立密码
```

```text
会员权限
  member_user.id
    -> member_user_role.member_user_id
    -> member_user_role.role_id
    -> system_role.id
    -> system_role_menu.role_id
    -> system_role_menu.menu_id
    -> system_menu.id
```

```text
会员业务数据
  member_user.id
    -> archive_record.user_id
    -> archive_group.user_id / archive_tag.user_id
    -> member_preference.member_user_id
    -> member_device.member_user_id
```

严格区分以下三个 ID：

| 字段 | 指向 | 用途 |
|---|---|---|
| `member_account.id` | 平台自然人身份 | 跨租户登录、外部身份绑定的会员侧主体 |
| `member_account.public_id` | 平台身份对外编号 | 对外展示/查找，不是业务表外键 |
| `member_user.id` | 某租户下的会员 | 租户内业务数据所有者、角色、密码、档案 |

`system_users.id` 是管理员主键，不是会员主键。管理员和会员即使字符串相同，也可能属于不同身份域。

### DATA-202 认证、会话与 Token

```mermaid
erDiagram
  SYSTEM_USERS ||--o{ SYSTEM_AUTH_SESSION : "user_id + user_type"
  MEMBER_USER ||--o{ SYSTEM_AUTH_SESSION : "user_id + user_type"
  SYSTEM_AUTH_SESSION ||--o{ SYSTEM_AUTH_SECURITY_EVENT : "session_id"
  SYSTEM_USERS ||--o{ SYSTEM_USER_MFA_FACTOR : "user_id"
  SYSTEM_USER_MFA_FACTOR ||--o{ SYSTEM_USER_WEBAUTHN_CREDENTIAL : "factor_id"
  SYSTEM_USERS ||--o{ SYSTEM_USER_MFA_RECOVERY_CODE : "user_id"
  SYSTEM_OAUTH2_CLIENT ||--o{ SYSTEM_OAUTH2_ACCESS_TOKEN : "client_id"
  SYSTEM_OAUTH2_CLIENT ||--o{ SYSTEM_OAUTH2_REFRESH_TOKEN : "client_id"
  SYSTEM_OAUTH2_REFRESH_TOKEN ||--o{ SYSTEM_OAUTH2_REFRESH_TOKEN : "parent_token_id"
```

| 来源字段 | 目标 | 类型与说明 |
|---|---|---|
| `system_auth_session.user_id` + `user_type` | `member_user.id` 或 `system_users.id` | `业务 + 多态`；`1=MEMBER`、`2=ADMIN` |
| `system_auth_security_event.user_id` + `user_type` | 会员或管理员 | `业务 + 多态` |
| `system_auth_security_event.session_id` | `system_auth_session.id` | `业务`；代码中还与 Refresh Token 的 `family_id` 对齐 |
| `system_user_mfa_factor.user_id` | `system_users.id` | `业务`；管理员 MFA |
| `system_user_mfa_recovery_code.user_id` | `system_users.id` | `业务`；管理员恢复码 |
| `system_user_webauthn_credential.factor_id` | `system_user_mfa_factor.id` | `业务`；Passkey 归属于 MFA 因素 |
| `system_oauth2_access_token.user_id` + `user_type` | 会员或管理员 | `业务 + 多态` |
| `system_oauth2_refresh_token.user_id` + `user_type` | 会员或管理员 | `业务 + 多态` |
| `system_oauth2_access_token.client_id` | `system_oauth2_client.client_id` | `业务`；注意不是 `system_oauth2_client.id` |
| `system_oauth2_refresh_token.client_id` | `system_oauth2_client.client_id` | `业务`；不是客户端主键 |
| `system_oauth2_refresh_token.parent_token_id` | `system_oauth2_refresh_token.id` | `业务`；轮换前驱 |
| `system_oauth2_refresh_token.replaced_by` | `system_oauth2_refresh_token.id` | `业务`；轮换后继 |
| `system_oauth2_* .family_id` | 同一登录链 | `弱关联`；用于整族撤销，不是独立表 |

注销、改密和风险处置的核心链是：

```text
system_auth_session.id
  = system_oauth2_refresh_token.family_id
  = system_oauth2_access_token.family_id
  -> 撤销整族 Token
```

这个关系由应用层维护，数据库没有 `family_id` 外键。

## 5. 租户渠道与第三方身份

### DATA-203 渠道解析

```mermaid
erDiagram
  SYSTEM_TENANT ||--o{ SYSTEM_TENANT_CHANNEL : "tenant_id"
  SYSTEM_TENANT_CHANNEL ||--o{ SYSTEM_TENANT_CHANNEL_AUTH : "channel_id"
  SYSTEM_SOCIAL_CLIENT ||--o| SYSTEM_IDENTITY_PROVIDER_CLIENT : "legacy_social_client_id"
  SYSTEM_IDENTITY_PROVIDER_CLIENT ||--o{ SYSTEM_IDENTITY_PROVIDER_AUDIENCE : "provider_client_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 说明 |
|---|---|---|---|---|
| `system_tenant_channel.tenant_id` | `system_tenant.id` | 租户 1:N 渠道 | 业务 | Host、AppID、路径等入口 |
| `system_tenant_channel_auth.channel_id` | `system_tenant_channel.id` | 渠道 1:N 登录方式 | 业务 | 定义该入口允许的登录能力 |
| `system_tenant_channel_auth.social_client_id` | `system_social_client.id` | 渠道方式 N:1 旧客户端 | 业务/兼容 | 字段注释明确为旧客户端引用 |
| `system_identity_provider_client.legacy_social_client_id` | `system_social_client.id` | 新客户端 0..1 旧客户端 | 业务 | 新身份模型对旧配置的映射 |
| `system_identity_provider_audience.provider_client_id` | `system_identity_provider_client.id` | 客户端 1:N audience | 业务 | 同一客户端多个 OIDC/SAML audience |

租户解析链路：

```text
请求 Host / AppID / 路径 / App 平台
  -> system_tenant_channel
  -> tenant_id
  -> system_tenant
  -> system_tenant_channel_auth
  -> 该入口允许的认证方式
```

`system_tenant_channel` 的唯一索引：

- `(channel_type, channel_identifier)`：一个外部入口只能属于一个租户；
- `(tenant_id, channel_code)`：租户内渠道编码唯一；
- `(tenant_id, channel_type) WHERE is_default=true`：每种渠道类型最多一个默认入口。

### DATA-204 第三方身份

```mermaid
erDiagram
  SYSTEM_IDENTITY_PROVIDER_CLIENT ||--o{ SYSTEM_EXTERNAL_IDENTITY : "provider_client_id"
  SYSTEM_IDENTITY_PROVIDER_CLIENT ||--o{ SYSTEM_EXTERNAL_AUTH_SESSION : "provider_client_id"
  SYSTEM_EXTERNAL_IDENTITY ||--o{ SYSTEM_EXTERNAL_IDENTITY_BINDING : "external_identity_id"
  MEMBER_ACCOUNT ||--o{ SYSTEM_EXTERNAL_IDENTITY_BINDING : "principal_id=MEMBER"
  SYSTEM_USERS ||--o{ SYSTEM_EXTERNAL_IDENTITY_BINDING : "principal_id=ADMIN"
```

| 来源字段 | 目标 | 基数 | 强制 | 说明 |
|---|---|---|---|---|
| `system_external_identity.provider_client_id` | `system_identity_provider_client.id` | 客户端 1:N 外部身份 | 业务 | 业务唯一键是 `(provider_client_id, subject_hash)` |
| `system_external_auth_session.provider_client_id` | `system_identity_provider_client.id` | 客户端 1:N 授权会话 | 业务 | 短期 `code/state` 会话 |
| `system_external_auth_session.external_identity_id` | `system_external_identity.id` | 外部身份 1:N 授权会话 | 业务 | 已识别身份时可缓存 |
| `system_external_identity_binding.external_identity_id` | `system_external_identity.id` | 外部身份 1:N 绑定 | 业务 | 每个 `principal_type` 最多一条 |
| `system_external_identity_binding.principal_type` | 主体类型判断 | `多态` | 代码约束 | `MEMBER` 或 `ADMIN` |
| `system_external_identity_binding.principal_id` | `member_account.id` 或 `system_users.id` | 平台主体 | `业务 + 多态` | `MEMBER` 指向全局会员身份，`ADMIN` 指向管理员 |

因此同一个微信外部身份可以分别绑定：

- 一个 `MEMBER` 平台身份；
- 一个 `ADMIN` 平台身份。

`system_social_client`、`system_social_user`、`system_social_user_bind` 仍保留在运行库中，但当前职责是兼容和迁移来源：

```text
system_social_client
  <-> system_identity_provider_client.legacy_social_client_id

system_social_user
  -> 迁移后对应 system_external_identity

system_social_user_bind
  -> 迁移后对应 system_external_identity_binding
```

新业务判断“某个会员绑定了哪些第三方身份”时，应使用 `system_external_identity_binding.principal_type='MEMBER' AND principal_id=member_account.id` 这条规范链路。

## 6. 档案、AI 解读与导出

### DATA-205 档案核心关系

```mermaid
erDiagram
  MEMBER_USER ||--o{ ARCHIVE_RECORD : "user_id"
  ARCHIVE_GROUP ||--o{ ARCHIVE_RECORD : "group_id"
  ARCHIVE_RECORD ||--o{ ARCHIVE_ENTRY : "record_id"
  ARCHIVE_RECORD ||--o{ ARCHIVE_RECORD_TAG : "record_id"
  ARCHIVE_TAG ||--o{ ARCHIVE_RECORD_TAG : "tag_id"
  ARCHIVE_TAG ||--o{ ARCHIVE_TAG : "parent_id"
  ARCHIVE_RECORD ||--o{ DOCUMENT_GENERATED_FILE : "record_id"
  ARCHIVE_ENTRY ||--o{ DOCUMENT_EXPORT_LOG : "entry_id"
  ARCHIVE_ENTRY ||--o{ DOCUMENT_GENERATED_FILE : "source_id=1"
  ARCHIVE_RECORD ||--o{ INSIGHT_SESSION : "record_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 业务说明 |
|---|---|---|---|---|
| `archive_record.user_id` | `member_user.id` | 会员 1:N 档案 | 业务 | 明确是租户会员，不是全局身份或管理员 |
| `archive_record.group_id` | `archive_group.id` | 分组 1:N 档案 | 业务 | 系统内置组也会占一行 |
| `archive_group.user_id` | `member_user.id` | 会员 1:N 分组 | 业务 | `user_id='0'` 表示平台内置组，不对应会员 |
| `archive_entry.record_id` | `archive_record.id` | 档案 1:N 内容条目 | 业务 | 笔记、AI 解读、精读均挂到同一档案 |
| `archive_entry.user_id` | `member_user.id` | 会员 1:N 内容 | 业务 | 当前等于档案所有者，未来可表示实际撰写人 |
| `archive_record_tag.record_id` | `archive_record.id` | 档案 N:M 标签 | 业务 | 有效关系由 `deleted=0` 限定 |
| `archive_record_tag.tag_id` | `archive_tag.id` | 档案 N:M 标签 | 业务 | 标签删除时应用层解除关系 |
| `archive_tag.parent_id` | `archive_tag.id` | 标签自关联树 | 业务 | `'0'` 表示无父节点 |
| `archive_tag.user_id` | `member_user.id` | 会员 1:N 自定义标签 | 业务 | `user_id='0'` 表示平台标签 |
| `insight_session.record_id` | `archive_record.id` | 档案 1:N 临时解读会话 | 业务 | 只保存盘面，2 小时 TTL |
| `insight_session.user_id` | `member_user.id` 或 `admin:<system_users.id>` | 会话所有者 | `业务 + 多态` | 管理员身份带固定前缀 |

### 6.1 档案状态与删除

| 表/字段 | 语义 | 不能替代 |
|---|---|---|
| `archive_record.lifecycle_state=0` | 草稿 | 不是删除 |
| `archive_record.lifecycle_state=1` | 已保存 | 不是收藏 |
| `archive_record.lifecycle_state=2` | 已归档，预留 | 不是删除 |
| `archive_record.is_favorite` | 是否收藏 | 不是分组 |
| `archive_record.deleted` | 逻辑删除 | 不是草稿或归档 |
| `archive_entry.status` | 内容条目是否有效 | 不是档案状态 |
| `archive_record_tag.deleted` | 是否已解除标签 | 不是标签自身状态 |
| `archive_tag.status` | 运营停用 | 不是删除 |
| `document_generated_file.status` | 文件目录状态 | 不是档案状态 |

档案删除不会由数据库级联到内容、标签、文档和 Agent 会话。应用层需要明确维护：

```text
archive_record.deleted=1
  -> archive_entry.status / deleted
  -> archive_record_tag.deleted
  -> document_generated_file 是否可下载
  -> insight_session 是否清理
  -> agent_platform.conversation 是否保留用于审计
```

### DATA-206 AI 解读与文档产物

```mermaid
erDiagram
  ARCHIVE_ENTRY ||--o{ DOCUMENT_EXPORT_LOG : "entry_id"
  ARCHIVE_ENTRY ||--o{ DOCUMENT_GENERATED_FILE : "source_id when source_type=1"
  ARCHIVE_RECORD ||--o{ DOCUMENT_GENERATED_FILE : "source_id when source_type=2"
  ARCHIVE_EXPORT_TASK ||--o{ DOCUMENT_GENERATED_FILE : "source_id when source_type=3"
  DOCUMENT_GENERATED_FILE ||--o{ DOCUMENT_EXPORT_LOG : "generated_file_id"
  INFRA_FILE ||--o{ DOCUMENT_GENERATED_FILE : "file_id"
  ARCHIVE_EXPORT_TASK ||--o{ ARCHIVE_EXPORT_PART : "task_id"
  DOCUMENT_GENERATED_FILE ||--o| ARCHIVE_EXPORT_PART : "generated_file_id"
  ARCHIVE_EXPORT_TASK ||--o{ ARCHIVE_EXPORT_DOWNLOAD_LOG : "task_id"
  ARCHIVE_EXPORT_PART ||--o{ ARCHIVE_EXPORT_DOWNLOAD_LOG : "part_id"
  DOCUMENT_GENERATED_FILE ||--o{ ARCHIVE_EXPORT_DOWNLOAD_LOG : "generated_file_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 说明 |
|---|---|---|---|---|
| `document_generated_file.source_type` | 决定 `source_id` 目标 | `多态` | 代码约定 | `1=archive_entry`、`2=archive_record`、`3=批量导出` |
| `document_generated_file.source_id` | `archive_entry.id` / `archive_record.id` / `archive_export_task.id` | 来源 1:N 产物 | 业务 | 必须同时看 `source_type` |
| `document_generated_file.record_id` | `archive_record.id` | 档案 1:N 产物 | 业务 | 冗余字段，便于按档案聚合 |
| `document_generated_file.user_id` | `member_user.id` | 会员 1:N 产物 | 业务 | 下载时必须校验所有者和档案归属 |
| `document_generated_file.file_id` | `infra_file.id` | 文件 1:N 目录 | 业务 | 对象字节由 infra/对象存储管理 |
| `document_export_log.entry_id` | `archive_entry.id` | 解读 1:N 导出操作 | 业务 | 每次导出尝试都记日志 |
| `document_export_log.record_id` | `archive_record.id` | 档案 1:N 操作 | 业务 | 冗余档案 ID |
| `document_export_log.generated_file_id` | `document_generated_file.id` | 产物 1:N 操作 | 业务 | 缓存命中时也可指向已有产物 |
| `document_export_log.file_id` | `infra_file.id` | 历史/本次落盘文件 | 业务 | 与可下载目录分离 |
| `archive_export_task.tenant_id` | `system_tenant.id` | 租户 1:N 任务 | 业务 | 管理端导出必须显式租户隔离 |
| `archive_export_task.operator_id` | `system_users.id` | 管理员 1:N 任务 | 业务 | 发起人 |
| `archive_export_part.task_id` | `archive_export_task.id` | 任务 1:N 分卷 | 业务 | 一个任务可分多个 ZIP/XLSX |
| `archive_export_part.generated_file_id` | `document_generated_file.id` | 产物 1:0..1 分卷 | 业务 + 唯一索引 | 每个产物只挂一个分卷 |
| `archive_export_download_log.task_id` | `archive_export_task.id` | 任务 1:N 下载审计 | 业务 | 每次下载一行 |
| `archive_export_download_log.part_id` | `archive_export_part.id` | 分卷 1:N 下载审计 | 业务 | 下载的具体分卷 |
| `archive_export_download_log.operator_id` | `system_users.id` | 管理员 1:N 下载 | 业务 | 下载人 |

三个 `source_type` 的实际含义：

```text
source_type=1: 单次 AI 解读/精读
  source_id -> archive_entry.id
  record_id -> archive_record.id

source_type=2: 单档案汇总报告
  source_id -> archive_record.id
  record_id 通常等于 source_id

source_type=3: ZIP/XLSX 批量报告
  source_id -> archive_export_task.id
  record_id 为空
```

`document_export_log` 是“发生过什么”，`document_generated_file` 是“现在还能下载什么”。不要把两者合成一张表：

- 日志可以按运维周期裁剪；
- 用户仍需要保留可下载文件目录；
- 缓存命中可能只产生操作日志，不一定产生新文件；
- 同一文件可以被多次下载或多次引用。

### 6.2 完整业务链路

```text
会员
  member_user
    -> archive_record（草稿/档案）
      -> archive_entry（每次 AI 解读或精读）
        -> document_generated_file（该次解读的 Word/PDF）
        -> document_export_log（每次渲染尝试）
      -> document_generated_file（整份档案 Word/PDF）
      -> archive_record_tag -> archive_tag
      -> archive_group
      -> insight_session（临时盘面）
        -> agent_platform.conversation（跨库）
          -> message
```

## 7. 跨数据库逻辑关系

两个数据库没有物理外键，也没有跨库事务。唯一稳定的跨库业务键是 Agent 会话编号。

| 来源 | 目标 | 关联字段 | 基数 | 风险 |
|---|---|---|---|---|
| `agent-sys.archive_entry` | `agent_platform.conversation` | `conversation_id = conversation_id` | 一条解读对应一场会话；一场会话可产生多条归档 | 会话删除后历史解读仍保留 |
| `agent-sys.insight_session` | `agent_platform.conversation` | `conversation_id = conversation_id` | 临时会话 0..1 对应 Agent 会话 | 2 小时 TTL 后只丢盘面，不删 Agent 会话 |
| `agent-sys.archive_entry.client_message_id` | 无当前目标字段 | 不能关联 | — | 只是档案侧幂等键；`agent_platform.message` 当前没有 `client_message_id` 列 |

正确的跨库链路：

```text
archive_record.record_id
  -> archive_entry.record_id
  -> archive_entry.conversation_id
  ===== 跨库 =====
  -> agent_platform.conversation.conversation_id
  -> agent_platform.message.conversation_id
```

以下是错误的跨库用法：

- `archive_entry.conversation_id` **不能**关联 `conversation.id`；
- `conversation.user_id` **不能**直接当作 `member_user.id`；当前 Insight 代理请求甚至不发送此字段，实际值可能为空或历史调试值；
- `document_generated_file.file_id` **不能**关联 `agent_platform.file_object.id`；
- `agent_platform.trace_id` 不能直接当作 `agent-sys` 主键；
- 不能假设删除 `conversation` 会级联删除归档解读。

调用链的权威所有权：

| 数据 | 所有者 |
|---|---|
| 档案、AI 归档正文、导出文件目录 | `agent-sys` |
| Agent 原始会话、消息、模型调用 | `agent_platform` |
| 文件对象字节 | `agent-sys` 的 infra/对象存储，或 `agent_platform.file_object` 指向的对象存储，二者不可混用 ID |

## 8. 邮件、短信与通知

```mermaid
erDiagram
  SYSTEM_TENANT ||--o{ SYSTEM_MAIL_ACCOUNT : "tenant_id"
  SYSTEM_TENANT ||--o{ SYSTEM_MAIL_TEMPLATE : "tenant_id"
  SYSTEM_TENANT ||--o{ SYSTEM_MAIL_LOG : "tenant_id"
  SYSTEM_MAIL_ACCOUNT ||--o{ SYSTEM_MAIL_TEMPLATE : "mail_account_id"
  SYSTEM_MAIL_ACCOUNT ||--o{ SYSTEM_MAIL_LOG : "mail_account_id"
  SYSTEM_MAIL_TEMPLATE ||--o{ SYSTEM_MAIL_LOG : "template_id"

  SYSTEM_TENANT ||--o{ SYSTEM_SMS_CHANNEL : "tenant_id"
  SYSTEM_TENANT ||--o{ SYSTEM_SMS_TEMPLATE : "tenant_id"
  SYSTEM_TENANT ||--o{ SYSTEM_SMS_LOG : "tenant_id"
  SYSTEM_SMS_CHANNEL ||--o{ SYSTEM_SMS_TEMPLATE : "channel_id"
  SYSTEM_SMS_CHANNEL ||--o{ SYSTEM_SMS_LOG : "channel_id"
  SYSTEM_SMS_TEMPLATE ||--o{ SYSTEM_SMS_LOG : "template_id"

  SYSTEM_NOTIFY_TEMPLATE ||--o{ SYSTEM_NOTIFY_MESSAGE : "template_id"
```

| 来源字段 | 目标 | 强制 | 说明 |
|---|---|---|---|
| `system_mail_template.mail_account_id` | `system_mail_account.id` | 业务 | 模板从哪个发件账号发送 |
| `system_mail_log.mail_account_id` | `system_mail_account.id` | 业务 | 实际发送账号 |
| `system_mail_log.template_id` | `system_mail_template.id` | 业务 | 日志保留模板快照 |
| `system_sms_template.channel_id` | `system_sms_channel.id` | 业务 | 模板所属短信渠道 |
| `system_sms_log.channel_id` | `system_sms_channel.id` | 业务 | 实际发送渠道 |
| `system_sms_log.template_id` | `system_sms_template.id` | 业务 | 日志保留模板快照 |
| `system_notify_message.template_id` | `system_notify_template.id` | 业务 | 站内信模板 |
| `system_email_code.tenant_id` | `system_tenant.id` | 业务 | 管理员邮箱验证码按租户隔离 |
| `system_sms_code.tenant_id` | `system_tenant.id` | 业务 | 短信验证码按租户隔离 |

租户资源的解析规则：

```text
先找 tenant_id = 当前租户
  找到：使用租户配置
  找不到：回退到 tenant_id IS NULL 的平台共享配置
```

约束和边界：

- `system_mail_account` 对非空 `tenant_id` 有唯一约束：每个租户最多一个邮件账号；
- `tenant_id IS NULL` 是平台共享配置，不是租户 ID `0`；
- 模板业务用途 `usage_type` 对非 `GENERAL` 类型按租户唯一；
- 模板、账号、短信渠道各自都有租户作用域，不能只校验其中一个；
- 邮件/短信日志是发送事实快照，即使原模板或账号后来修改，也不能回写历史日志。

## 9. Agent Platform 数据库

### DATA-207 会话、消息和文件

```mermaid
erDiagram
  CONVERSATION ||--o{ MESSAGE : "conversation_id"
  MESSAGE ||--o{ MESSAGE_FILE : "message_id"
  FILE_OBJECT ||--o{ MESSAGE_FILE : "file_id"
  CONVERSATION ||--o{ FILE_OBJECT : "conversation_id"
  CONVERSATION ||--o{ GENERATION_TASK : "conversation_id"
  FILE_OBJECT ||--o{ GENERATION_TASK : "file_id"
```

| 来源字段 | 目标 | 基数 | 强制 | 说明 |
|---|---|---|---|---|
| `message.conversation_id` | `conversation.conversation_id` | 会话 1:N 消息 | 业务 | 不是 `conversation.id` |
| `message_file.message_id` | `message.id` | 消息 N:M 文件 | 业务 | 主键是 `(message_id, file_id)` |
| `message_file.file_id` | `file_object.id` | 消息 N:M 文件 | 业务 | 一条消息可带多个文件 |
| `file_object.conversation_id` | `conversation.conversation_id` | 会话 1:N 文件 | 业务 | 可空，文件可脱离会话存在 |
| `generation_task.conversation_id` | `conversation.conversation_id` | 会话 1:N 生成任务 | 业务 | 图片/视频生成归属 |
| `generation_task.file_id` | `file_object.id` | 文件 1:N 生成任务 | 业务 | 成功后产物转存 |

关键业务键：

| 表 | 主键 | 业务键 | 外部应该使用 |
|---|---|---|---|
| `conversation` | `id` | `conversation_id` | `conversation_id` |
| `knowledge` | `id` | `knowledge_id` | API 通常使用 `knowledge_id` |
| `llm_provider` | `id` | `name` | `llm_model.provider_name` 使用 `name` |
| `llm_model` | `id` | `(provider_name, model_name)` | Agent 绑定使用 `id` |

### DATA-208 Agent、模型、接入点与凭证

```mermaid
erDiagram
  AGENT_CONFIG ||--o{ AGENT_MODEL_BINDING : "agent_id"
  LLM_MODEL ||--o{ AGENT_MODEL_BINDING : "model_id"
  LLM_PROVIDER ||--o{ LLM_MODEL : "provider_name = name"
  LLM_CREDENTIAL ||--o{ LLM_PROVIDER : "credential_id"
  AGENT_CONFIG ||--o{ API_CALL_LOG : "agent_name 快照"
  LLM_PROVIDER ||--o{ LLM_CALL_LOG : "provider_name 快照"
```

| 来源字段 | 目标 | 基数 | 强制 | 说明 |
|---|---|---|---|---|
| `agent_model_binding.agent_id` | `agent_config.id` | Agent 1:N 能力绑定 | 业务 | 每个能力最多一个模型 |
| `agent_model_binding.model_id` | `llm_model.id` | 模型 1:N Agent 绑定 | 业务 | 通过 ID 引用，改名不影响 |
| `llm_model.provider_name` | `llm_provider.name` | 接入点 1:N 模型 | 业务 | 按名称关联，不是 `provider.id` |
| `llm_provider.credential_id` | `llm_credential.id` | 凭证 1:N 接入点 | 业务 | 同一供应端可复用一条凭证 |
| `agent_config.provider/model` | `llm_provider.name` + `llm_model.model_name` | 旧展示快照 | 弱关联 | 当前权威关系是 `agent_model_binding` |
| `api_call_log.agent_name` | `agent_config.name` | 弱关联 | 弱关联 | 日志保留当时名称 |
| `api_call_log.app_key` | `app_client.app_key` | 调用方 1:N 日志 | 业务 | 比 `app_client.id` 更适合日志 |
| `llm_call_log.provider_name` | `llm_provider.name` | 弱关联 | 弱关联 | 日志保留当时接入点 |
| `llm_call_log.provider` | 协议/适配器 | 字段快照 | 非关系 | 与接入点名不是同一概念 |
| `api_call_log.trace_id` | `llm_call_log.trace_id` | 一次 API 调用 1:N LLM 调用 | 业务 | Trace 不唯一，不能当作主键 |

模型绑定规则：

```text
Agent 的每个 capability
  CHAT / IMAGE / VIDEO / ASR / TTS
  最多绑定一个 llm_model

llm_model
  -> provider_name
  -> llm_provider.name
  -> credential_id
  -> llm_credential
```

日志表中的 `provider`、`provider_name`、`agent_name`、`model` 是调用时快照。即使配置后来改名或删除，日志仍应保持可追溯。

## 10. 系统自带 AI 表

`agent-sys` 中的 `ai_*` 与 `agent_platform` 是两套不同实现：

- `agent_platform` 是当前 Agent 对话、技能和多模型主链路；
- `agent-sys.ai_*` 是管理模块中的 AI 应用能力与历史数据。

### DATA-209 系统 AI 表关系

```mermaid
erDiagram
  AI_API_KEY ||--o{ AI_MODEL : "api_key_id"
  AI_MODEL ||--o{ AI_CHAT_ROLE : "model_id"
  AI_MODEL ||--o{ AI_CHAT_CONVERSATION : "model_id"
  AI_CHAT_ROLE ||--o{ AI_CHAT_CONVERSATION : "role_id"
  AI_CHAT_CONVERSATION ||--o{ AI_CHAT_MESSAGE : "conversation_id"
  AI_KNOWLEDGE ||--o{ AI_KNOWLEDGE_DOCUMENT : "knowledge_id"
  AI_KNOWLEDGE_DOCUMENT ||--o{ AI_KNOWLEDGE_SEGMENT : "document_id"
  AI_KNOWLEDGE ||--o{ AI_KNOWLEDGE_SEGMENT : "knowledge_id"
```

| 来源字段 | 目标 | 强制 | 说明 |
|---|---|---|---|
| `ai_model.api_key_id` / `key_id` | `ai_api_key.id` | 业务 | 模型使用哪组调用凭据 |
| `ai_chat_role.model_id` | `ai_model.id` | 业务 | 角色默认模型 |
| `ai_chat_conversation.role_id` | `ai_chat_role.id` | 业务 | 对话初始角色 |
| `ai_chat_conversation.model_id` | `ai_model.id` | 业务 | 当前对话模型 |
| `ai_chat_message.conversation_id` | `ai_chat_conversation.id` | 业务 | 消息属于对话 |
| `ai_chat_message.reply_id` | `ai_chat_message.id` | 弱关联 | 消息回复链 |
| `ai_chat_role.knowledge_ids` | `ai_knowledge.id` | 弱关联 | CSV 列表 |
| `ai_chat_role.tool_ids` | `ai_tool.id` | 弱关联 | CSV 列表 |
| `ai_knowledge_document.knowledge_id` | `ai_knowledge.id` | 业务 | 文档属于知识库 |
| `ai_knowledge_segment.knowledge_id` | `ai_knowledge.id` | 业务 | 分段所属知识库 |
| `ai_knowledge_segment.document_id` | `ai_knowledge_document.id` | 业务 | 分段所属文档 |
| 各 `ai_*.user_id` / `creator` | `member_user.id` | 弱关联 | 业务归属，具体以 Controller 当前用户为准 |

`ai_workflow.nodes`、`ai_workflow.edges` 中的节点可能在 JSON 内引用工具或知识，但当前没有规范化关系表，属于弱关联。

## 11. IM 表关系

### DATA-210 IM 关系

```mermaid
erDiagram
  MEMBER_USER ||--o{ IM_FRIEND : "user_id"
  MEMBER_USER ||--o{ IM_FRIEND : "friend_user_id"
  MEMBER_USER ||--o{ IM_FRIEND_REQUEST : "from_user_id"
  MEMBER_USER ||--o{ IM_FRIEND_REQUEST : "to_user_id"
  IM_GROUP ||--o{ IM_GROUP_MEMBER : "group_id"
  MEMBER_USER ||--o{ IM_GROUP_MEMBER : "user_id"
  IM_GROUP ||--o{ IM_GROUP_MESSAGE : "group_id"
  MEMBER_USER ||--o{ IM_GROUP_MESSAGE : "sender_id"
  MEMBER_USER ||--o{ IM_PRIVATE_MESSAGE : "sender_id"
  MEMBER_USER ||--o{ IM_PRIVATE_MESSAGE : "receiver_id"
  IM_CHANNEL ||--o{ IM_CHANNEL_MATERIAL : "channel_id"
  IM_CHANNEL_MATERIAL ||--o{ IM_CHANNEL_MESSAGE : "material_id"
  IM_RTC_CALL ||--o{ IM_RTC_PARTICIPANT : "call_id"
```

| 字段 | 目标 | 强制 | 说明 |
|---|---|---|---|
| `im_friend.user_id` / `friend_user_id` | `member_user.id` | 业务 | 双向好友关系 |
| `im_group_member.user_id` | `member_user.id` | 业务 | 群成员 |
| `im_group_message.sender_id` | `member_user.id` | 业务 | 群消息发送者 |
| `im_private_message.sender_id` / `receiver_id` | `member_user.id` | 业务 | 私聊双方 |
| `im_group_request.user_id` / `handle_user_id` | `member_user.id` | 业务 | 申请人和处理人 |
| `im_conversation_read.conversation_type` + `target_id` | 私聊对象/群/频道 | `多态` | 目标由会话类型决定 |
| `im_conversation_read.message_id` | 对应消息表的 `id` | `多态 + 弱关联` | 消息表由会话类型决定 |
| `im_channel_material.channel_id` | `im_channel.id` | 业务 | 频道素材 |
| `im_channel_message.channel_id` | `im_channel.id` | 业务 | 频道消息 |
| `im_channel_message.material_id` | `im_channel_material.id` | 业务 | 素材引用 |
| `im_rtc_participant.call_id` | `im_rtc_call.id` | 业务 | 通话参与者 |
| `im_face_pack_item.pack_id` | `im_face_pack.id` | 业务 | 表情包内容 |
| `im_face_user_item.user_id` | `member_user.id` | 业务 | 用户收藏表情 |

IM 的幂等键：

| 表 | 唯一键 |
|---|---|
| `im_private_message` | `(sender_id, client_message_id, tenant_id)` |
| `im_group_message` | `(sender_id, client_message_id, tenant_id)` |
| `im_conversation_read` | `(user_id, conversation_type, target_id, tenant_id)` |
| `im_friend` | `(user_id, friend_user_id, tenant_id)` |
| `im_group_member` | `(group_id, user_id, tenant_id)` |

## 12. Pay 表关系

### DATA-211 支付、钱包与通知

```mermaid
erDiagram
  PAY_APP ||--o{ PAY_ORDER : "app_id"
  PAY_CHANNEL ||--o{ PAY_ORDER : "channel_id"
  PAY_ORDER ||--o| PAY_ORDER_EXTENSION : "extension_id"
  PAY_ORDER ||--o{ PAY_REFUND : "order_id"
  PAY_ORDER ||--o{ PAY_NOTIFY_TASK : "merchant_order_id"
  PAY_REFUND ||--o{ PAY_NOTIFY_TASK : "merchant_refund_id"
  PAY_TRANSFER ||--o{ PAY_NOTIFY_TASK : "merchant_transfer_id"
  PAY_NOTIFY_TASK ||--o{ PAY_NOTIFY_LOG : "task_id"
  MEMBER_USER ||--o| PAY_WALLET : "user_id"
  PAY_WALLET ||--o{ PAY_WALLET_RECHARGE : "wallet_id"
  PAY_WALLET_RECHARGE_PACKAGE ||--o{ PAY_WALLET_RECHARGE : "package_id"
  PAY_WALLET ||--o{ PAY_WALLET_TRANSACTION : "wallet_id"
```

| 来源字段 | 目标 | 强制 | 说明 |
|---|---|---|---|
| `pay_order.app_id` | `pay_app.id` | 业务 | 订单归属支付应用 |
| `pay_order.channel_id` | `pay_channel.id` | 业务 | 实际支付渠道 |
| `pay_order.extension_id` | `pay_order_extension.id` | 业务 | 一对一扩展，扩展的 `order_id` 反向指回订单 |
| `pay_refund.order_id` | `pay_order.id` | 业务 | 一笔订单可多次退款 |
| `pay_transfer.user_id` | `member_user.id` | 业务 | 转账收款会员 |
| `pay_wallet.user_id` | `member_user.id` | 业务 | 租户内会员钱包 |
| `pay_wallet_recharge.wallet_id` | `pay_wallet.id` | 业务 | 充值属于钱包 |
| `pay_wallet_recharge.package_id` | `pay_wallet_recharge_package.id` | 业务 | 可空，非套餐充值可为空 |
| `pay_wallet_transaction.wallet_id` | `pay_wallet.id` | 业务 | 余额流水 |
| `pay_wallet_transaction.biz_type + biz_id` | 订单/退款/充值等 | `多态 + 弱关联` | 来源业务由类型决定 |
| `pay_notify_task.type + data_id` | 订单/退款/转账 | `多态` | 通知目标由类型决定 |
| `pay_notify_task.merchant_order_id` / `merchant_refund_id` / `merchant_transfer_id` | 对应业务号 | 业务 | 便于按商户号反查 |
| `pay_notify_log.task_id` | `pay_notify_task.id` | 业务 | 每次通知尝试一行 |

`pay_demo_order` 和 `pay_demo_withdraw` 是示例业务表，不属于正式订单主链路。它们仍演示了 `pay_order_id`、`pay_refund_id`、`pay_transfer_id` 的业务关联。

## 13. 小程序配置、术语、时区与行为

### DATA-212 小程序配置与术语

```mermaid
erDiagram
  MINIAPP_CONFIG ||--o{ MINIAPP_CONFIG : "parent_id"
  MINIAPP_CONFIG ||--o{ MINIAPP_CONFIG_LOG : "config_id"
  MINIAPP_TERMINOLOGY_TYPE ||--o{ MINIAPP_TERMINOLOGY : "type_code"
  MINIAPP_TERMINOLOGY ||--o{ MINIAPP_TERMINOLOGY_ALIAS : "terminology_code"
  MINIAPP_TERMINOLOGY ||--o{ MINIAPP_TERMINOLOGY_TRANSLATION : "terminology_code"
  MINIAPP_TERMINOLOGY ||--o{ MINIAPP_TERMINOLOGY_SCOPE : "terminology_code"
  MINIAPP_ACTION_META ||--o{ MINIAPP_USER_ACTION : "action"
  MINIAPP_ACTION_META ||--o{ MINIAPP_USER_ACTION_STAT : "action"
  MEMBER_USER ||--o{ MINIAPP_USER_ACTION : "user_id"
  MEMBER_USER ||--o{ MINIAPP_FEEDBACK : "user_id"
```

| 来源字段 | 目标 | 强制 | 说明 |
|---|---|---|---|
| `miniapp_config.parent_id` | `miniapp_config.id` | 业务 | 配置树 |
| `miniapp_config_log.config_id` | `miniapp_config.id` | 业务 | 单条配置变更历史 |
| `miniapp_config_log.config_key` + `client` + `tenant_id` | 当前配置业务键 | 弱关联 | 配置被删除后日志仍可读 |
| `miniapp_terminology_type.code` | `miniapp_terminology.type_code` | 业务 | 类型字典 |
| `miniapp_terminology.code` | `miniapp_terminology_*.terminology_code` | 业务 | 术语业务键；不要拿术语 `id` 做跨表引用 |
| `miniapp_action_meta.action` | `miniapp_user_action.action` | 业务 | 行为元数据 |
| `miniapp_user_action.user_id` | `member_user.id` | 业务 | 行为会员 |
| `miniapp_user_action_stat.user_id` + `action` + `target_key` | 聚合自事件表 | 弱关联 | 统计快照，不对应单条事件 |
| `miniapp_feedback.user_id` | `member_user.id` | 业务 | 反馈人，可为空 |
| `miniapp_level_role.level_id` | `member_level.id` | 业务 | 会员等级映射角色 |
| `miniapp_level_role.role_code` | `system_role.code` | 弱关联 | 角色编码快照 |
| `miniapp_subdivision_tz.region_code` | `system_region.code` | 弱关联 | 行政区时区覆盖 |

时区配置属于全局规则：

| 表 | 关系 |
|---|---|
| `miniapp_country_tz` | 国家到 `tz_ids` JSON 数组 |
| `miniapp_subdivision_tz` | 一级行政区到时区，可再按 `region_code` 对齐地区表 |
| `miniapp_dst_rule` | 按 `dst_group_code + 年份` 确定夏令时规则，不直接指向国家表 |

## 14. 有效表目录

下面是当前运行库中除备份表、Quartz、演示表和临时表外的全部 148 张 `agent-sys` 表。
表名保持可搜索格式；业务关系以本文前述各节为准。

### 14.1 租户、认证、权限和系统能力（48）

```text
system_auth_security_alert
system_auth_security_event
system_auth_session
system_dept
system_dict_data
system_dict_type
system_email_code
system_external_auth_session
system_external_identity
system_external_identity_binding
system_identity_provider_audience
system_identity_provider_client
system_login_log
system_mail_account
system_mail_log
system_mail_template
system_menu
system_notice
system_notify_message
system_notify_template
system_oauth2_access_token
system_oauth2_approve
system_oauth2_client
system_oauth2_code
system_oauth2_refresh_token
system_operate_log
system_post
system_region
system_role
system_role_menu
system_sms_channel
system_sms_code
system_sms_log
system_sms_template
system_social_client
system_social_user
system_social_user_bind
system_tenant
system_tenant_channel
system_tenant_channel_auth
system_tenant_package
system_user_mfa_factor
system_user_mfa_recovery_code
system_user_dept
system_user_post
system_user_role
system_user_webauthn_credential
system_users
```

### 14.2 会员（18）

```text
member_account
member_address
member_brokerage_record
member_config
member_device
member_experience_record
member_group
member_level
member_level_record
member_login_binding
member_point_record
member_preference
member_sign_in_config
member_sign_in_record
member_tag
member_user
member_user_credential
member_user_role
```

### 14.3 档案、AI 归档与文档（11）

```text
archive_entry
archive_export_download_log
archive_export_part
archive_export_task
archive_group
archive_record
archive_record_tag
archive_tag
document_export_log
document_generated_file
insight_session
```

### 14.4 小程序业务（15）

```text
miniapp_action_meta
miniapp_config
miniapp_config_log
miniapp_country_tz
miniapp_dst_rule
miniapp_feedback
miniapp_level_role
miniapp_subdivision_tz
miniapp_terminology
miniapp_terminology_alias
miniapp_terminology_scope
miniapp_terminology_translation
miniapp_terminology_type
miniapp_user_action
miniapp_user_action_stat
```

### 14.5 系统自带 AI（14）

```text
ai_api_key
ai_chat_conversation
ai_chat_message
ai_chat_role
ai_image
ai_knowledge
ai_knowledge_document
ai_knowledge_segment
ai_mind_map
ai_model
ai_music
ai_tool
ai_workflow
ai_write
```

### 14.6 IM（17）

```text
im_channel
im_channel_material
im_channel_message
im_conversation_read
im_face_pack
im_face_pack_item
im_face_user_item
im_friend
im_friend_request
im_group
im_group_member
im_group_message
im_group_request
im_private_message
im_rtc_call
im_rtc_participant
im_sensitive_word
```

### 14.7 Pay（14）

```text
pay_app
pay_channel
pay_demo_order
pay_demo_withdraw
pay_notify_log
pay_notify_task
pay_order
pay_order_extension
pay_refund
pay_transfer
pay_wallet
pay_wallet_recharge
pay_wallet_recharge_package
pay_wallet_transaction
```

### 14.8 Infra（11）

```text
infra_api_access_log
infra_api_error_log
infra_codegen_column
infra_codegen_table
infra_config
infra_data_source_config
infra_file
infra_file_config
infra_file_content
infra_job
infra_job_log
```

### 14.9 Agent Platform（15）

```text
agent_config
agent_model_binding
api_call_log
app_client
conversation
file_object
generation_task
knowledge
llm_call_log
llm_credential
llm_model
llm_provider
message
message_file
skill
```

### 14.10 非业务表与历史表

这些表保留在库中，但不进入业务关系主图。

地区备份表（21）：

```text
system_region_bak_audit
system_region_bak_audit1020
system_region_bak_cnfix
system_region_bak_code
system_region_bak_coords
system_region_bak_custom
system_region_bak_customcode
system_region_bak_dup
system_region_bak_fields
system_region_bak_gn
system_region_bak_gnadm
system_region_bak_merge
system_region_bak_p1
system_region_bak_p1b
system_region_bak_p2
system_region_bak_preclean
system_region_bak_precoord
system_region_bak_prededup
system_region_bak_prededup2
system_region_bak_premove
system_region_bak_wc
```

Quartz（11）：

```text
qrtz_blob_triggers
qrtz_calendars
qrtz_cron_triggers
qrtz_fired_triggers
qrtz_job_details
qrtz_locks
qrtz_paused_trigger_grps
qrtz_scheduler_state
qrtz_simple_triggers
qrtz_simprop_triggers
qrtz_triggers
```

演示表（5）：

```text
yudao_demo01_contact
yudao_demo02_category
yudao_demo03_course
yudao_demo03_grade
yudao_demo03_student
```

其他临时/历史表（3）：

```text
mv
mv_ok
system_users_pwd_backup
```

`agent_platform.flyway_schema_history` 是 Flyway 迁移元数据，不属于业务关系。

## 15. 关联字段快速索引

### 15.1 同名字段不一定是同一个主体

| 字段 | 常见目标 | 必须同时检查 |
|---|---|---|
| `user_id` | `member_user.id` / `system_users.id` / 外部调用方标识 | 表名、`user_type`、会话上下文 |
| `account_id` | `member_account.id` | 通常可以确定为全局会员身份 |
| `tenant_id` | `system_tenant.id` | `NULL` 是平台共享，不是租户记录 |
| `role_id` | `system_role.id` | `tenant_id + principal_type` |
| `menu_id` | `system_menu.id` | `platform + code` |
| `record_id` | `archive_record.id` | 文档域里多为档案编号 |
| `entry_id` | `archive_entry.id` | AI 解读/内容条目 |
| `source_id` | 由 `source_type` 决定 | 不能单独判断 |
| `file_id` | `infra_file.id` 或 `agent_platform.file_object.id` | 看所属数据库和表 |
| `generated_file_id` | `document_generated_file.id` | 不是对象存储 fileId |
| `conversation_id` | `conversation.conversation_id` | 不是 `conversation.id` |
| `client_message_id` | 当前无跨库目标字段 | 当前只用于档案侧幂等 |
| `operator_id` | `system_users.id` | 管理端操作 |

### 15.2 业务键优先关系

| 业务键 | 归属 | 被谁引用 |
|---|---|---|
| `member_account.id` | 全局会员 | `member_user.account_id`、`member_login_binding.account_id`、外部身份 `MEMBER` 绑定 |
| `member_user.id` | 租户会员 | 档案、偏好、钱包、IM、AI 应用业务 |
| `system_users.id` | 管理员 | 租户管理员、管理员角色、MFA、管理端操作 |
| `system_tenant.id` | 租户 | 几乎所有带 `tenant_id` 的表 |
| `system_menu.platform + code` | 跨端菜单 | 角色授权与前端功能定位 |
| `system_role.tenant_id + principal_type + code` | 角色业务键 | 会员等级映射、权限校验 |
| `system_user_dept(user_id, dept_id)` | 管理员部门归属 | 用户列表、数据权限、流程默认部门 |
| `archive_record.id` | 档案 | 内容、标签关联、文件、临时 AI 会话 |
| `archive_entry.id` | AI 解读/内容 | 导出日志、单解读文件 |
| `archive_export_task.id` | 批量导出任务 | 分卷、批量文件、下载审计 |
| `conversation.conversation_id` | Agent 会话 | 消息、文件、生成任务、跨库归档 |
| `llm_provider.name` | 模型接入点 | `llm_model.provider_name`、平台 Agent 旧配置 |
| `llm_model.id` | 模型 | `agent_model_binding.model_id` |

### 15.3 推荐 JOIN 路径

查一个会员的全部档案：

```sql
SELECT r.*
FROM member_user mu
JOIN archive_record r ON r.user_id = mu.id AND r.deleted = 0
WHERE mu.tenant_id = :tenantId
  AND mu.id = :memberUserId;
```

查一次 AI 解读的 Word/PDF：

```sql
SELECT e.id AS entry_id, f.*
FROM archive_entry e
LEFT JOIN document_generated_file f
  ON f.source_type = 1
 AND f.source_id = e.id
 AND f.user_id = e.user_id
WHERE e.id = :entryId
  AND e.status = 0;
```

查一个 Agent 的模型和凭证：

```sql
SELECT a.name AS agent_name,
       b.capability,
       m.provider_name,
       m.model_name,
       p.name AS provider_endpoint,
       p.credential_id
FROM agent_config a
JOIN agent_model_binding b ON b.agent_id = a.id
JOIN llm_model m ON m.id = b.model_id
JOIN llm_provider p ON p.name = m.provider_name
WHERE a.name = :agentName;
```

跨库查归档和 Agent 会话时，分别查询后按 `conversation_id` 合并；不要尝试写一条 PostgreSQL 跨库 JOIN。

## 16. 当前关系完整性与孤儿数据快照

以下检查结果来自 2026-11-12 的开发库，只用于说明当前数据质量，**不是建议直接删除的证据**。开发库中有大量历史数字 ID、旧测试数据和重构前记录，清理前必须按业务所有者、时间范围和迁移记录确认。

| 检查 | 总量 | 未匹配 | 解释 |
|---|---:|---:|---|
| `archive_record.user_id -> active member_user.id` | 1384 条有效档案 | 1347 | 大量旧数字会员 ID；当前有效会员只有 47 个 |
| `archive_entry.record_id -> active archive_record.id` | 22 条有效解读 | 3 | 历史档案被删除或迁移 |
| `archive_entry.user_id -> active member_user.id` | 22 条有效解读 | 7 | 旧会员 ID |
| `archive_record_tag.record_id -> active archive_record.id` | 17 条有效关联 | 7 | 旧档案关联残留 |
| `document_export_log.entry_id -> archive_entry.id` | 52 条日志 | 5 | 其中包含 `TESTNT*` 测试编号 |
| `member_device.member_user_id -> active member_user.id` | 1949 条设备 | 1907 | 匿名能力和旧 ID 迁移残留 |
| `member_preference.member_user_id -> active member_user.id` | 46 条偏好 | 42 | 旧会员 ID |
| `system_users.tenant_id -> active system_tenant.id` | 30 个管理员 | 3 | 历史租户或待分配数据 |
| `system_role_menu.menu_id -> system_menu.id` | 2086 条授权 | 48 | 历史菜单删除后残留 |

已核对正常的主链路：

- `agent_platform` 的 `message -> conversation`、`message_file -> message/file_object`、`agent_model_binding -> agent/model` 当前均无孤儿；
- `agent-sys` 中 7 个归档/临时会话的 `conversation_id` 都能在 `agent_platform.conversation` 找到；
- `archive_record.group_id`、`archive_record_tag.tag_id` 当前无孤儿；
- `document_generated_file.record_id` 当前无孤儿。

### 16.1 巡检 SQL

查所有物理外键：

```sql
SELECT conrelid::regclass AS source_table,
       conname,
       pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'f'
ORDER BY conrelid::regclass::text, conname;
```

检查档案核心孤儿：

```sql
SELECT 'archive_entry.record_id' AS relation, COUNT(*) AS orphans
FROM archive_entry e
WHERE e.status = 0
  AND NOT EXISTS (
    SELECT 1 FROM archive_record r
    WHERE r.id = e.record_id AND r.deleted = 0
  )
UNION ALL
SELECT 'archive_record_tag.record_id', COUNT(*)
FROM archive_record_tag t
WHERE t.deleted = 0
  AND NOT EXISTS (
    SELECT 1 FROM archive_record r
    WHERE r.id = t.record_id AND r.deleted = 0
  )
UNION ALL
SELECT 'document_export_log.entry_id', COUNT(*)
FROM document_export_log l
WHERE l.deleted = 0
  AND NOT EXISTS (
    SELECT 1 FROM archive_entry e WHERE e.id = l.entry_id
  );
```

检查 Agent Platform 内部关系：

```sql
SELECT 'message.conversation_id' AS relation, COUNT(*) AS orphans
FROM message m
WHERE NOT EXISTS (
  SELECT 1 FROM conversation c
  WHERE c.conversation_id = m.conversation_id
)
UNION ALL
SELECT 'message_file.message_id', COUNT(*)
FROM message_file mf
WHERE NOT EXISTS (
  SELECT 1 FROM message m WHERE m.id = mf.message_id
)
UNION ALL
SELECT 'message_file.file_id', COUNT(*)
FROM message_file mf
WHERE NOT EXISTS (
  SELECT 1 FROM file_object f WHERE f.id = mf.file_id
);
```

跨库会话校验：

```sql
-- agent-sys
SELECT DISTINCT conversation_id
FROM archive_entry
WHERE conversation_id IS NOT NULL AND conversation_id <> ''
UNION
SELECT DISTINCT conversation_id
FROM insight_session
WHERE conversation_id IS NOT NULL AND conversation_id <> '';

-- agent_platform
SELECT conversation_id
FROM conversation
WHERE conversation_id IN ('<上一步得到的编号列表>');
```

## 17. 关系维护规则

新增或修改表关系时必须同时检查：

1. 字段是否表达了正确主体，名称是否会与 `user_id`、`id` 等通用字段混淆；
2. 是否需要数据库外键；如果仍采用逻辑外键，唯一索引和服务层校验必须存在；
3. 是否需要 `tenant_id`，以及 `NULL`、空串、`0` 分别代表什么；
4. 多态字段是否有固定枚举、约束和统一查询封装；
5. CSV/JSON 弱关联是否应升级为关联表；
6. 删除主表时，子数据是级联、逻辑删除、保留审计还是定期清理；
7. 跨库关系是否仍使用稳定业务键，是否可能出现同名但不同主体的 ID；
8. 是否同步更新本文的图、关系表、快速索引和巡检 SQL；
9. 是否补充“无孤儿”“重复幂等”“跨租户拒绝”“删除后历史可追溯”测试。

数据库关系发生变更后，至少执行：

```powershell
pnpm docs:check
```

并在开发库执行本文第 16 节的巡检 SQL。新增关系如果无法由数据库约束保证，必须在对应设计文档中写明服务层校验位置和失败行为。
