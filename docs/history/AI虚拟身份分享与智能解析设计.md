# AI 虚拟身份 / 分享 / 智能解析 · 最终设计

> 日期：2026-11-14（2026-11-15 更新智能解析长期契约与统一解读入口）
> 库：agent-sys（miniapp 业务域）
> 已落地：4 张表 + 种子数据（见 `agent-cloud-mini/sql/miniapp/insight_persona_share.sql`）

---

## 1. 表结构总览

| 表 | 用途 | 关键字段 |
|---|---|---|
| `miniapp_insight_persona` | 虚拟身份（解读视角 / 分析体系，可选、默认第一个） | module/name/skill_name/skill_label/agent_name/agent_label/is_default/sort |
| `miniapp_share` | AI 分析结果分享（只读快照） | token/owner_id/record_id/entry_id/scope/expire_at/revoked |
| `miniapp_share_access` | 分享访问日志 | share_id/visitor_ip/user_agent |
| `miniapp_parse_agent` | 智能解析降级链 | module/agent_name/sort |

所有表 id 为字符型（VARCHAR(64)）。三张配置/分享主表与解析降级链表含标准审计字段；
`miniapp_share_access` 是只追加访问日志，只有 `id/share_id/visitor_ip/user_agent/create_time`。

---

## 2. miniapp_insight_persona（虚拟身份）

一个门类（module）可配多个身份，用户选择身份即选择对应的 skill 或 agent；`is_default=1` 标记默认身份（每门类最多一个，部分唯一索引保证）。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | VARCHAR(64) PK | 字符型主键 |
| module | VARCHAR(16) | 门类 bazi/ziwei/qimen/daliuren/liuyao |
| name | VARCHAR(64) | 身份名（展示） |
| summary | VARCHAR(256) | 身份简介 |
| skill_name | VARCHAR(128) | 技能 key（走技能端点时用） |
| skill_label | VARCHAR(128) | 技能显示名 |
| agent_name | VARCHAR(128) | 智能体名（走智能体端点，与 skill_name 二选一） |
| agent_label | VARCHAR(128) | 智能体显示名 |
| is_default | SMALLINT | 是否默认（每门类最多一个） |
| sort | INTEGER | 排序 |
| enabled | SMALLINT | 启用 |
| creator/create_time/updater/update_time/deleted | — | 审计字段 |

索引：`uk_persona_module_name`（module+name 唯一）、`idx_persona_module`（module+sort）、`uk_persona_module_default`（module 下 is_default 唯一）。

下发接口：`GET /app-api/miniapp/insight/personas?module=bazi`（按 sort 排序返回，第一个为默认）。

---

## 3. miniapp_share（分享）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | VARCHAR(64) PK | 字符型主键 |
| token | VARCHAR(32) | 短令牌（/share/{token}） |
| owner_id | VARCHAR(64) | 分享人 member_user.id |
| record_id | VARCHAR(64) | 档案 archive_record.id |
| entry_id | VARCHAR(64) | 解读 archive_entry.id（可空=只分享盘面） |
| module | VARCHAR(16) | 门类 |
| title | VARCHAR(128) | 分享标题 |
| scope | SMALLINT | 1=公开 2=仅自己可见 |
| expire_at | TIMESTAMP | 过期时间（空=永久） |
| revoked | SMALLINT | 1=已撤销 |
| view_count | INTEGER | 访问次数 |
| creator/create_time/updater/update_time/deleted | — | 审计字段 |

分享内容 = 盘面核心字段 + 解读正文 + 免责声明（脱敏，不含姓名/手机号/备注）。

接口：
- `POST /app-api/miniapp/share/create`
- `GET /app-api/miniapp/share/view/{token}`（匿名只读）
- `POST /app-api/miniapp/share/revoke`
- `GET /app-api/miniapp/share/list`

---

## 4. miniapp_parse_agent（智能解析降级链）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | VARCHAR(64) PK | 字符型主键 |
| module | VARCHAR(16) | 门类 |
| agent_name | VARCHAR(128) | 智能体名（agent-platform 的 agent_config.name） |
| agent_label | VARCHAR(128) | 显示名 |
| sort | INTEGER | 降级顺序（越小越先尝试） |
| enabled | SMALLINT | 启用 |
| creator/create_time/updater/update_time/deleted | — | 审计字段 |

用法：自动解析填充时，前端/后端按 `sort` 顺序依次调用智能体，前一个失败（HTTP 错误/未配置）换下一个，与 `insight configs[]` 降级语义一致。

智能体本身在 agent-platform 的 `agent_config` 表维护。当前复用 `bazi-voice*` 语音抽取链路，
而不是再维护一套 `insight-parse` 提示词；语音与文本共用同一份结构化输出超集契约。

长期契约由 `V45__expand_profile_parse_contract.sql` 固化：

- 输出字段为 `name/gender/birthPlace/calendar/leapMonth/year/month/day/hour/minute/matter/matterType`；
- 所有字段可缺失，模型只输出原文中能确定的内容；
- `birthPlace` 只返回地区原文，不返回行政区划编码、经纬度或时区；
- 调用方在用户消息中提供当前本地时间，模型据此换算“今天/明天/现在”等相对时间；
- `matterType` 只是分类候选，前端必须映射到当前页面分类字典后才能回填。

---

## 5. 落地状态（2026-11-14 已开发）

### 后端（miniapp-server，已打包部署）
- DO：`MiniappInsightPersonaDO` / `MiniappParseAgentDO` / `MiniappShareDO` / `MiniappShareAccessDO`（均 extends BaseDO + @TenantIgnore）
- Mapper：`MiniappInsightPersonaMapper` / `MiniappParseAgentMapper` / `MiniappShareMapper` / `MiniappShareAccessMapper`
- Service：`InsightPersonaService`（persona + parse_agent 只读）/ `ShareService`（create/open/snapshot/revoke/list）
- Controller：`AppInsightPersonaController`（/personas、/parse-agents，@PermitAll）/ `AppShareController`（create/revoke/list/view，view 为 @PermitAll 匿名）
- VO：`InsightPersonaRespVO` / `ParseAgentRespVO` / `ShareCreateReqVO` / `ShareRespVO` / `ShareViewRespVO`
- `application.yaml` ignore-tables 新增 4 张表
- 测试：`ShareServiceTest`（3 用例，通过）

### 前端（agent-hlw-web，已热更新）
- api：`ai/insight-persona.ts`（listInsightPersonas / listParseAgents）、`archive/share.ts`（createShare / revokeShare / listShares / viewShare）
- `ai/insight-actions.vue`：新增「分享」按钮（复制链接），5 个门类 chat.vue 均传入 profile-id
- 分享查看页：`ui/pages/share/index.vue` + 路由 `/share/:token`（匿名白名单）
- i18n：common 命名空间新增 share/sharing/shareCopied/shareFailed/insightNeedSave
- 测试：`insight-persona.spec.ts`（2 用例，通过）

### 智能解析长期方案（2026-11-15 已完成）

- `ProfileDraft` 支持部分结果，缺年月日不再丢弃姓名、性别、地区或所问之事。
- 八字、紫微只在日期完整时覆盖出生日期；六爻、奇门、大六壬只在日期与时间完整时
  覆盖起局时间，否则保留当前时间。
- 八字地区通过地区树匹配，紫微写 `chartPlace`，奇门与大六壬写 `place`。
- 五门智能填表入口均位于排盘表单顶部，不再挂在“所占之事”栏内。
- 前端 330/330 单测通过；lint、typecheck、build 通过；桌面端与 390px 移动端真实链路
  均完成回归，无横向溢出和控制台错误。

---

## 6. 统一解读入口（2026-11-15）

### 6.1 原问题

- 八字未排盘时，表单底部已经出现视角选择与「AI 解读 / AI 精读」按钮；
  用户点击「AI 解读」会触发一次用户没有明确要求的重新排盘。
- 视角选择器同时提供下拉和「切换为下一个」，两个控件表达同一件事。
- 五个门类各自复制一套 AI 操作区和按钮，八字与其他四门的显示时机、重排行为不一致。

### 6.2 长期决策

统一组件 `ai/insight-launch.vue` 负责结果态入口：

- 只在有效盘面结果存在时渲染，未排盘不显示任何 AI 操作；
- 一个主按钮「开始解读」，标准 / 深度通过同一入口内的分段控件选择；
- 解读视角只保留下拉，不再提供重复的「切换为下一个」；
- 点击「开始解读」只复用当前盘面，不调用排盘接口；
- 表单输入变化后通过各门 fingerprint 计算 `isResultStale`，入口禁用并提示先重新生成盘面；
- `loading` 防止连点，`actionTargetId` 为档案历史按钮提供统一挂载位置。

### 6.3 五门落地

八字、紫微、奇门、大六壬、六爻的结果页均使用 `InsightLaunch`，并传入
`deepEnabled`、`isResultStale` 和 `@start`。八字 `bazi-form.vue` 已移除全部 AI
props / emits / 按钮 / 样式；其他门类也不再在打开解读页时隐式提交表单。

### 6.4 防回归

- `chat-pages.gate.spec.ts` 检查五门必须使用共享入口、必须传 stale 与 start 事件，
  同时禁止八字表单恢复旧 AI 区和选择器恢复切换逻辑。
- 八字 E2E 覆盖未排盘无入口、排盘后开始解读不二次排盘、390px 结果态不横向溢出；
  档案回看 E2E 覆盖修改输入后入口禁用、显式重排后恢复可用。
