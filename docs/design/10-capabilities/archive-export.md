# 档案与导出

> 文档状态：current  
> 责任域：档案与导出  
> 最后核对：2026-11-10  
> 关联需求：ARC、DATA  
> 代码证据：`agent-hlw-web/apps/pc/src/archive`、`agent-cloud-mini/yudao-module-miniapp/yudao-module-miniapp-server/src/main/java/cn/iocoder/yudao/module/miniapp`  
> 测试映射：档案与导出套件

## 1. 目标

定义排盘记录、已保存档案、分组、标签、AI 历史、文件产物和批量导出的当前行为。

## 2. 核心模型

| 实体 | 表 | 含义 |
|---|---|---|
| 档案 | `archive_record` | 一次排盘/起课的持久化实体 |
| 内容 | `archive_entry` | 笔记、AI 解读、日记和引用 |
| 分组 | `archive_group` | 跨门类共享的档案组织 |
| 标签 | `archive_tag` | 系统/自定义、多门类标签 |
| 档案标签 | `archive_record_tag` | 多对多关联 |
| 文件产物 | `document_generated_file` | 生成的 Word/PDF/ZIP/XLSX 目录和对象引用 |
| 导出日志 | `document_export_log` | 每次渲染操作的成功/失败与耗时 |

`archive_record.user_id` 的准确定义：档案所属的租户会员编号，对应
`member_user.id`（`VARCHAR(64)` 字符串）。它不是 `member_account.id`、
`public_id`、手机号或 `system_users.id`；同一自然人在不同租户可以对应不同
`member_user`，因此档案必须按该租户会员编号隔离。

## 3. 生命周期

### ARC-001 草稿

- `lifecycle_state=0`；
- `saved_at=null`；
- 可以由起盘自动创建；
- 未保存排盘记录可被后续同输入幂等复用。

### ARC-002 已保存

- `lifecycle_state=1`；
- `saved_at` 有值；
- 不再参与同输入草稿复用；
- 正式出现在“我的档案”。

### ARC-003 保存动作

用户点击保存：

- 已有草稿：`promote` 只改变生命周期；
- PC 首次保存：`persistMode=archive` 创建正式档案；
- AI 内容写入：即使主档案仍是草稿，也自动提升为已保存。

### ARC-004 草稿上限

每个会员最多保留 100 条未保存草稿；清理失败不阻断主流程，已保存档案不受影响。

### ARC-005 已归档（预留）

- `lifecycle_state=2`；
- `saved_at` 必须保留；
- 表示用户主动移出常用档案列表，但数据和 AI 内容仍完整保留；
- 默认不出现在“我的档案”和“我的收藏”，应通过“已归档”筛选查看；
- 用户可以恢复到已保存状态，此时回到 `lifecycle_state=1`；
- 与 `deleted` 正交：归档不是删除，不设置 `deleted=1`，不进入删除清理流程；
- 当前运行数据仅使用 0/1，2 的业务入口和状态切换尚未实施。

## 4. 幂等

### ARC-010 草稿复用

input hash 包括：

- divinationType；
- inputMethod；
- gender；
- chartTime；
- trueSolarTime；
- trueSolarOffset；
- chartInput。

同会员、同 hash 的未保存草稿复用。

### ARC-011 并发

并发双击/重试撞唯一索引时，重新查草稿并复用，不能向用户抛系统异常。

## 5. 分组

### ARC-020 内置组

- 未分组；

平台级，不能删除。

### ARC-021 自建组

- 同会员同名幂等；
- 可重命名；
- 可排序；
- 删除后组内档案迁回“未分组”；
- 删除是软删，允许以后重新建同名组。

### ARC-022 收藏不是分组

“收藏”与“我的档案”使用同一套档案列表、分组和标签筛选，但收藏是一个独立视图，
不是第二个档案体系，也不是单值分组：

- 档案表中的收藏状态字段采用 `is_favorite SMALLINT NOT NULL DEFAULT 0`；
- `0=未收藏`、`1=已收藏`，并增加 `CHECK (is_favorite IN (0,1))`；
- 收藏与 `group_id`、标签、`lifecycle_state` 相互正交；
- 收藏或取消收藏不得改变档案原分组，也不得增删标签；
- 仅已保存且未删除的档案允许收藏；草稿不能收藏；
- 删除、归档与收藏分别表达不同语义，不能互相替代；
- 为收藏列表建立部分索引：
  `(user_id, divination_type, update_time DESC) WHERE is_favorite=1 AND lifecycle_state=1 AND deleted=0`。

接口：

- `PUT /miniapp/archive/favorite`，请求体 `{ id, favorite }`；
- 使用目标状态而不是 toggle，重复请求保持幂等；
- 校验档案属于当前 `member_user`，且状态为已保存、未删除；
- `ArchivePageReqVO` 增加 `favorite` 筛选；
- `ArchiveRespVO` 增加 `isFavorite`；
- `filter-counts` 同时返回收藏数量。

界面：

- 档案列表和档案详情提供同一套收藏/取消收藏动作；
- “我的收藏”页面复用“我的档案”的列表、分组、标签和筛选能力，只固定
  `favorite=true`；
- 取消收藏后从收藏列表移除，但保留原分组、标签、AI 解读和导出文件；
- 内置分组“收藏”不再承载收藏语义。迁移时先把误放入该组的档案迁回“未分组”，
  再软删该内置组；当前运行库没有依赖该组的业务档案。

## 6. 标签

### ARC-030 类型

- type=1：分类；
- type=2：标签；
- scope=1：系统；
- scope=2：用户自定义；
- divinationType=0 为通用，否则门类专属。

### ARC-031 展示

选择器返回：

- 通用系统标签；
- 当前门类系统标签；
- 当前用户自定义标签。

停用标签不出现在选择器。

### ARC-032 修改

- 同名幂等；
- 系统标签不可由会员删除；
- 解绑只删除关联；
- 删除自定义标签时同时移除关联。

## 7. 档案操作

### ARC-040 创建/更新

- 档案必须属于当前会员；
- 不传/不合法用户数据不可越权；
- 更新保存输入和输出快照；
- 修改排盘条件必须产生新盘，不能只改元数据。

### ARC-041 元数据

`updateMetadata` 只允许：

- 称呼；
- 分组；
- 标签；
- 备注。

不得修改盘面、时间和排盘输入。

### ARC-042 删除

- 单删逻辑删除；
- 批量最多 200；
- 不属于当前会员的 id 跳过；
- 返回实际删除数量。

### ARC-043 回看

模块 manifest 提供回看 path；盘面通过档案 id 从快照读取。

URL 不带完整盘面。

## 8. AI 内容历史

### ARC-050 追加

每次 AI 保存新增 `archive_entry`：

- recordId；
- type=3；
- content；
- contentFormat；
- source；
- conversationId；
- turnIndex；
- clientMessageId；
- contentSchemaVersion；
- genMeta；
- contentHash。

### ARC-051 幂等

同一用户和 `clientMessageId` 只保存一条。

### ARC-052 完整性

`gen_meta` 只保存短事实，限制 4KB；允许键包括：

- truncated；
- code；
- maxTokens；
- rounds；
- completionTokens；
- skill；
- model；
- provider；
- promptVersion；
- locale；
- requestId；
- traceId；
- finishReason；
- firstTokenMs；
- durationMs；
- insightDepth；
- temperature。

未知键告警并忽略。

## 9. 单份导出

### ARC-060 格式

- docx；
- pdf。

### ARC-061 缓存

缓存键包含：

- note；
- 内容 hash；
- 格式；
- locale；
- 模板；
- 模板版本。

`force=false` 优先复用当前用户的有效产物；`force=true` 明确要求重新生成。

### ARC-062 失败

业务失败返回 JSON，不得把 JSON 保存成损坏的 Word/PDF。

### ARC-063 文件名

服务端通过 `X-Export-Filename` 提供编码后的文件名；前端负责恢复并触发下载。

### ARC-064 引擎

PDF 主引擎失败时可走 OpenPDF 兜底；`X-Export-Engine` 标识实际引擎。

## 10. 批量 ZIP

### ARC-070 会员

输入：

- selected 档案 IDs；或
- 当前筛选条件。

输出：

- 按门类分目录；
- 每个档案一份 Word；
- 根目录 `00-档案总目录.csv`；
- UTF-8 中文文件名。

### ARC-071 管理端

- 先创建异步任务；
- 冻结提交时筛选结果；
- 大任务自动分卷；
- 支持任务进度和历史；
- 文件下载受 MFA Step-up 约束。

## 11. XLSX

### ARC-080 会员

会员导出为“档案总表摘要”模式，不包含管理端附属明细 Sheets。

总表关键列：

- 档案编号；
- 称呼；
- 术数类型；
- 性别；
- 事由；
- 事件时间；
- 四柱；
- 时间精度；
- 输入方式；
- 用户输入四柱；
- 出生/起局地；
- 地区编码；
- 时区；
- DST；
- 其他真太阳时和生命周期字段。

### ARC-081 管理端

固定四 Sheets：

1. 档案总表；
2. 内容记录；
3. 文件产物；
4. 导出说明。

管理端总表在事件时间后展示四柱，并含用户信息列。

### ARC-082 导出说明

需写明：

- schema 版本；
- 导出时间；
- 档案、内容、文件数量；
- 三表通过档案编号关联；
- 表格只放正文摘要，完整正文在 Word；
- AI 免责声明。

## 12. 文件产物

### ARC-090 目录

`document_generated_file` 记录：

- sourceType/sourceId；
- profileId；
- 用户；
- 格式；
- locale；
- contentHash；
- cacheKey；
- 模板和引擎；
- MinIO fileId；
- 文件名、MIME、大小、SHA-256；
- 状态；
- 过期时间；
- 下载次数和最近下载。

### ARC-091 下载

- 只能下载自己的产物；
- 管理端按租户校验；
- 过期时删除对象并标记 expired；
- 删除档案后相关产物不可再访问；
- 下载成功增加下载计数。

### ARC-092 保留

默认不限期保留，可通过配置修改保留时间。设置保留时间后，产物过期时删除文件字节，不删除 AI 正文及 AI 分析内容。

## 13. 页面

### ARC-100 我的记录

- Tab：排盘记录/我的档案；
- 门类筛选；
- 分组筛选和数量；
- 标签；
- 关键词；
- 时间范围；
- AI/文件筛选；
- 多选、批量删除、批量导出；
- 回看、修改元数据、AI 历史。

### ARC-101 档案展开

展开区域必须能看出：

- 可折叠提示；
- AI 解读次数；
- 精读次数；
- 文件数；
- 事件时间；
- 最近活动时间；
- 回看/管理/下载动作。

## 14. 验收矩阵

| 场景 | 期望 |
|---|---|
| 同一输入重复起盘 | 未保存草稿返回同一 ID |
| 保存草稿 | 只改生命周期，不重传盘面 |
| 不点保存直接 AI 再保存 | 自动提升为已保存 |
| 同档案多次 AI | 多行历史 |
| 同 clientMessageId 重试 | 不重复写 |
| 分组删除 | 档案迁未分组 |
| 标签 empty/null | 页面正常 |
| 单份导出缓存命中 | 不重新渲染 |
| force 导出 | 重新生成 |
| 会员 XLSX | 只有摘要总表 |
| 管理端 XLSX | 四 Sheets |
| 过期 artifact | 不可下载，正文仍存在 |
| 跨用户 artifactId | 拒绝 |

## 15. 代码证据

- `agent-cloud-mini/.../controller/app/archive/ArchiveController.java`
- `agent-cloud-mini/.../service/archive/ArchiveService.java`
- `agent-cloud-mini/.../document/controller/app/AppDocumentController.java`
- `agent-cloud-mini/.../document/service`
- `agent-cloud-mini/.../document/render/ArchiveXlsxWriter.java`
- `agent-hlw-web/apps/pc/src/archive`
- `agent-hlw-web/apps/pc/src/modules/account/ui/pages/records`
- 运行库档案与文档表

## 16. 已确认口径

- `archive_record.user_id` 是 `member_user.id`，类型为 `VARCHAR(64)`。历史 SQL 中的
  `BIGINT` 只代表旧设计，不是当前代码或运行库口径。
- `lifecycle_state`：0=草稿、1=已保存、2=已归档（预留）；分别对应临时数据、
  正常持久化和用户主动隐藏，均不能替代逻辑删除。
- “收藏”是 `archive_record.is_favorite` 表达的独立状态和筛选视图，不是分组。
  字段、幂等接口、PC 收藏页和小程序收藏操作均已实现；内置“收藏”分组已退出业务语义。
