# 数据模型与 API 索引

> 文档状态：current  
> 责任域：后端契约  
> 最后核对：2026-11-10  
> 关联需求：DATA  
> 代码证据：`agent-cloud-mini/yudao-module-miniapp`、`agent-cloud-mini/yudao-module-member`、`agent-cloud-mini/sql`  
> 测试映射：契约测试与集成测试

## 1. 标识规范

### DATA-001 主键

当前运行库和 Java/TypeScript 模型中的核心业务主键统一按字符串处理：

- 档案、分组、标签、文档产物：`varchar`；
- 系统用户、角色、菜单、租户、会员：`varchar`；
- 会员账户、会员凭证、登录绑定：`varchar`；
- AI session：UUID 字符串。

### DATA-002 审计

核心业务表应至少包含适用于该表的：

- `create_time`；
- `update_time`；
- `creator` / `create_user`；
- `updater` / `update_user`；
- `deleted` 或有明确逻辑删除语义的字段。

历史表存在 `create_user` 与 `creator` 并存的兼容列；新代码必须遵循对应 DO 基类和数据表当前 Mapper 的约定。

### DATA-003 空值

- 列表 API 返回空数组；
- 可选对象可为 `null`；
- 前端不得假设所有非空字段一定存在；
- JSONB 字段解析失败时按明确降级处理。

## 2. 核心业务表

### 2.1 archive_record

用途：一次排盘、起局、起课或起卦记录。

关键字段：

| 字段 | 含义 |
|---|---|
| `id` | 字符串档案 ID |
| `user_id` | 所属会员，运行库为字符串 |
| `divination_type` | 1 八字、2 奇门、3 大六壬、4 紫微、5 六爻、6 梅花预留 |
| `name` | 档主称呼 |
| `gender` | 1 男、2 女 |
| `matter` | 所问事项 |
| `input_method` | time/pillars/voice/photo/coins/number/manual/stroke |
| `input_pillars` | 用户直接输入四柱 |
| `chart_time` | 排盘基准时间 |
| `chart_time_precision` | 0 分、1 时辰、2 日期、3 年月 |
| `chart_place` | 出生/起局地 |
| `chart_region_code` | 地区编码 |
| `chart_input` | 原始输入 JSONB |
| `chart_snapshot` | 盘面和模块快照 JSONB |
| `true_solar_time` | 是否启用真太阳时 |
| `true_solar_offset` | 真太阳时偏移秒 |
| `utc_offset_min` | 标准 UTC 偏移分钟 |
| `tz_id` | IANA 时区 |
| `dst` | 当时是否夏令时 |
| `group_id` | 分组 ID |
| `lifecycle_state` | 0 草稿、1 已保存、2 预留归档 |
| `saved_at` | 用户明确保存时间 |
| `is_favorite` | 0 未收藏、1 已收藏；与分组、标签和生命周期正交 |
| `input_hash` | 草稿幂等 SHA-256 |
| `remark` | 命盘备注 |

业务约束：

- 同一会员、同门类、同输入 hash 的草稿唯一；
- 已保存档案不受草稿唯一性复用；
- 只有已保存且未删除的档案可以收藏；
- 删除使用逻辑删除。

### 2.2 archive_entry

用途：档案内容历史。

关键字段：

- `id`；
- `record_id`；
- `user_id`；
- `type`：1 笔记、2 八字日记、3 AI 解读、4 论盘引用；
- `title`；
- `content`；
- `content_format`；
- `ref_type/ref_key`；
- `source`；
- `conversation_id`；
- `turn_index`；
- `client_message_id`；
- `content_schema_version`；
- `content_hash`；
- `gen_meta`；
- `gen_truncated`；
- `skill_name` 生成列；
- 审计和删除字段。

约束：

- 同用户 `client_message_id` 幂等；
- `gen_meta` 只存短事实，≤4KB；
- `skill_name` 不直接写，来自 `gen_meta->>'skill'`。

### 2.3 archive_group / archive_tag / archive_record_tag

- `archive_group.user_id=0` 为系统内置；
- 用户自建分组按 `user_id + name` 唯一；
- 删除用户分组时迁移组内档案；
- `archive_tag` 同时表达分类和标签；
- `divination_type=0` 为通用；
- 系统标签不可被用户删除；
- `archive_record_tag` 是档案和标签的多对多关系。

### 2.4 document_generated_file

用途：可再次下载的文档目录。

关键字段：

- `source_type/source_id`；
- `record_id`；
- `user_id`；
- `format`；
- `locale`；
- `content_hash`；
- `cache_key`；
- `template_key/template_version`；
- `render_engine`；
- `file_id`；
- `file_name`；
- `mime_type`；
- `file_size`；
- `sha256`；
- `status`；
- `expires_at`；
- `download_count`；
- `last_downloaded_at`。

### 2.5 document_export_log

用途：记录每次导出操作，和可下载产物分开。

关键字段：

- `record_id` / `entry_id` / `user_id`；
- format；
- word/pdf engine；
- template；
- success/status；
- error code/message；
- file size；
- cost；
- cache hit；
- request ID；
- `generated_file_id` / `file_id`。

### 2.6 archive_export_task

用途：管理端批量档案导出任务，保存请求快照、冻结范围和进度。

关键字段：

- `id`；
- `tenant_id`；
- `operator_id`；
- `request_id`：前端幂等编号；
- `scope`：selected / filtered / all；
- `format`：zip / xlsx；
- `filters_json` / `archive_ids_json`；
- `total_count` / `completed_count` / `failed_count` / `file_count`；
- `status`：0 排队、1 生成中、2 成功、3 失败、4 部分成功；
- `error_message`；
- `started_at` / `finished_at` / `expires_at`；
- 审计字段。

### 2.7 archive_export_part

用途：管理端导出任务的一个可下载分卷。

关键字段：

- `id`；
- `task_id`；
- `tenant_id`；
- `generated_file_id`：指向 `document_generated_file.id`；
- `chunk_index` / `chunk_count`；
- `archive_count`；
- `format` / `file_name` / `mime_type` / `file_size`；
- `download_count`；
- `last_downloaded_by_admin_id` / `last_downloaded_at`；
- 审计字段。

### 2.8 archive_export_download_log

用途：管理端导出分卷下载审计。

关键字段：

- `id`；
- `tenant_id` / `task_id` / `part_id` / `generated_file_id`；
- `operator_id`；
- `create_time`。

### 2.9 insight_session

用途：AI 首轮盘面暂存。

字段：

- `id`；
- `module`；
- `chart_json`；
- `context_json`；
- `user_id`；
- `record_id`；
- `conversation_id`；
- `chart_schema_version`；
- `client_type`；
- `create_time`；
- `last_access_time`；
- `expire_time`。

TTL：2 小时。

### 2.10 member_account

用途：平台自然人身份。

关键字段：

- `id`；
- `public_id`；
- `login_name`；
- `login_name_normalized`；
- `status`；
- `security_version`；
- `last_login_time`。

### 2.11 member_user

用途：会员在某租户下的业务身份。

关键字段：

- `id`；
- `account_id`；
- `tenant_id`；
- `nickname`；
- `mobile`；
- `email`；
- `member_kind`；
- `device_id`：匿名会员保留字段；匿名能力暂停期间用于识别历史数据；
- `merged_user_id`：游客转正/合并历史字段；
- `level_id`；
- `status`；
- `password_setup_status`；
- `tenant_membership_source`；
- `tenant_membership_status`；
- `assigned_target_tenant_id`；
- 分配审计。

### 2.12 member_login_binding

用途：平台身份的登录标识和外部身份绑定。

关键字段：

- `account_id`；
- `login_identifier_type`；
- `identifier_display`；
- `identifier_normalized`；
- `verified`；
- `status`。

### 2.13 member_user_credential

用途：租户会员独立密码。

关键字段：

- `tenant_id`；
- `member_user_id`；
- `credential_type`；
- `password_hash`；
- `password_salt`；
- `status`；
- `security_version`；
- `password_changed_at`；
- `last_used_time`。

### 2.14 member_user_role

用途：会员角色授权。

关键字段：

- `tenant_id`；
- `member_user_id`；
- `role_id`；
- `source`；
- `effective_from/effective_until`。

维护入口与接口：

- `/system/member-role/*`：会员角色定义、查询和菜单授权，服务端固定 `principal_type=MEMBER`；
- `GET /member/user/list-roles?memberUserId=...`：查询某个租户会员的角色；
- `PUT /member/user/assign-roles`：替换会员角色并自动保留 `member_normal`；
- 上述接口必须按当前租户隔离，并分别校验会员角色权限和会员角色分配权限。

### 2.15 system_* 核心表

- `system_users`：系统用户；
- `system_user_dept`：系统用户的部门归属；一个用户可归属多个部门，最多一个主部门；
- `system_role`：平台/租户角色，带 `tenant_id` 和 `principal_type`；
- `system_menu`：`admin/web/miniapp` 平台菜单、平台内唯一 code、content type 和匿名可见；
  同一业务模块的 Web/小程序菜单使用同一规范 code；六爻已完成 `divination → liuyao` 迁移；
- `system_tenant`：租户、套餐、管理员和待分配标识；
- `system_tenant_channel`：Host/AppID 渠道；
- `system_tenant_channel_auth`：渠道允许的登录方式；
- `system_oauth2_access_token` / `refresh_token`：Token 和 Refresh Family。

## 3. 会员与业务 API

### 3.1 认证

```text
POST /app-api/member/auth/login
POST /app-api/member/auth/register
POST /app-api/member/auth/register-by-email
POST /app-api/member/auth/username-login
POST /app-api/member/auth/email-password-login
POST /app-api/member/auth/sms-login
POST /app-api/member/auth/email-code-login
POST /app-api/member/auth/send-sms-code
POST /app-api/member/auth/send-email-code
POST /app-api/member/auth/refresh-token
POST /app-api/member/auth/logout
POST /app-api/member/auth/anonymous-login  # 能力保留；当前默认返回“游客模式未开启”
GET  /app-api/member/auth/config           # 下发 anonymousEnabled=false
POST /app-api/member/auth/social-login
POST /app-api/member/auth/weixin-mini-app-login
```

PC 浏览器通过 BFF 入口，不直接拿 Token。

匿名会员暂停期间，`member_user.member_kind=ANONYMOUS` 的历史记录不清空，但不能据此建立新的匿名会话。正式会员数据和游客合并字段必须保持可读，便于后续恢复与审计。

### 3.2 菜单

```text
GET /app-api/miniapp/menu/list?platform=web|miniapp
GET /app-api/miniapp/menu/permissions?platform=web|miniapp
```

### 3.3 排盘

```text
POST /app-api/miniapp/paipan/{module}/cast
POST /app-api/miniapp/paipan/{module}/derive
GET  /app-api/miniapp/paipan/modules
GET  /app-api/miniapp/paipan/modules/detail
```

### 3.4 AI

```text
POST /app-api/miniapp/insight/session
POST /app-api/miniapp/insight/chat
GET  /app-api/miniapp/document/insight-sections
```

管理端：

```text
POST /admin-api/miniapp/insight/session
POST /admin-api/miniapp/insight/chat
GET  /admin-api/miniapp/insight/sections
```

### 3.5 档案

```text
GET/POST/PUT/DELETE /app-api/miniapp/archive/**
```

控制器当前有 23 个档案接口，覆盖：

- 分组 CRUD 和排序；
- 标签查询、新建、绑定和解绑；
- 分页、计数、分面、详情；
- 草稿提升；
- 元数据更新；
- 新建和更新档案；
- 保存盘面结果；
- 删除和批量删除；
- 游客数据合并；
- 内容新增和查询。

### 3.6 文档

```text
POST /app-api/miniapp/document/export
POST /app-api/miniapp/document/archive/export-zip
POST /app-api/miniapp/document/archive/export-xlsx
GET  /app-api/miniapp/document/artifacts
GET  /app-api/miniapp/document/download
GET  /app-api/miniapp/document/capabilities
GET  /app-api/miniapp/document/insight-sections
```

### 3.7 偏好

```text
GET    /app-api/miniapp/preference/get
PUT    /app-api/miniapp/preference/save
DELETE /app-api/miniapp/preference/reset
```

偏好仅会员身份可用，管理员不调用。

## 4. 管理端 API

### 4.1 系统与身份

```text
/admin-api/system/menu/**
/admin-api/system/role/**
/admin-api/system/permission/**
/admin-api/system/user/**
/admin-api/system/tenant/**
/admin-api/system/tenant-channel/**
/admin-api/system/auth/**
```

### 4.2 会员

```text
/admin-api/member/user/**
/admin-api/member/level/**
/admin-api/member/tag/**
/admin-api/member/config/**
```

### 4.3 档案

```text
GET  /admin-api/miniapp/archive/page
GET  /admin-api/miniapp/archive/get
POST /admin-api/miniapp/archive/export-task/create
GET  /admin-api/miniapp/archive/export-task/get
GET  /admin-api/miniapp/archive/export-task/page
GET  /admin-api/miniapp/archive/export-task/files
GET  /admin-api/miniapp/archive/export-task/download
GET  /admin-api/miniapp/archive/artifact/download
```

权限：

- query：`miniapp:archive:query`
- export：`miniapp:archive:export`
- download：`miniapp:archive:download`

## 5. Agent 平台 API

```text
POST /open/v1/skills/{name}/chat
POST /open/v1/skills/{name}/invoke
POST /open/v1/agents/{name}/chat
POST /open/v1/agents/{name}/invoke

/api/chat/**
/api/agents/**
/api/skills/**
/api/llm/**
/api/knowledge/**
/api/conversations/**
/api/files/**
/api/logs/**
/api/audio/**
```

`/open/v1` 供后端代理调用；`/api/**` 主要供 Agent 控制台和管理 API。

## 6. API 契约规则

### DATA-100 Envelope

REST 业务接口使用 `{ code, data, msg }`。前端必须优先看业务 code，不只看 HTTP status。

### DATA-101 二进制

下载接口不使用 CommonResult 包裹文件，而是：

- 正确 `Content-Type`；
- `Content-Disposition`；
- `X-Export-Filename`；
- 业务失败返回 JSON。

### DATA-102 SSE

SSE 接口必须在建流成功后返回 `text/event-stream`；建流前失败返回 JSON。

### DATA-103 幂等

已实现幂等：

- 同输入草稿；
- 同名分组/标签；
- clientMessageId；
- 文档缓存 key。

测试必须重复调用验证，不能只看第一次。

## 7. 数据测试重点

- 所有 ID 以字符串传输和比较；
- `tenant_id` 与会话一致；
- 列表 `null` 归一化；
- JSONB 内容可解析；
- 逻辑删除不返回；
- 索引/唯一约束在真实 PostgreSQL 上验证；
- 迁移脚本不能只靠 H2/Mock 测试；
- `BIGINT` 历史注释与实际字符串列不一致时，以实际库和实体为准。

## 8. 代码证据

- `agent-cloud-mini/sql/miniapp/archive_schema.sql`
- `agent-cloud-mini/sql/miniapp/archive_artifact_upgrade_20261107.sql`
- `agent-cloud-mini/sql/postgresql/*_20261109.sql`
- `agent-cloud-mini/yudao-module-*/**/controller`
- `agent-hlw-web/packages/contracts/src`
- 当前 `agent-sys` PostgreSQL 实际表结构
