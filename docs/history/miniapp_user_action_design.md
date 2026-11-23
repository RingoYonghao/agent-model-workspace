# 用户行为识别表结构设计

> 配套 DDL：`miniapp_user_action.sql`（同目录）
> 状态：表结构设计（后端接口与前端 UI 未实现）
> 适用库：`agent-sys`（PostgreSQL，与 `member` / `system` / `miniapp_*` 同库）

## 一、概述

用于识别用户的「高频 / 最近使用」行为（如常用出生地、常用功能），为排盘入口、结果页的默认值推荐提供依据。

三张表分工：

| 表 | 角色 | 对应业界分层 | 可变性 |
|---|---|---|---|
| `miniapp_user_action` | 事件明细 | ODS / 事实表 | append-only，不可变 |
| `miniapp_action_meta` | 动作字典（schema 注册表 + 统计参数） | 维度 / 元数据 | 低频配置，可改 |
| `miniapp_user_action_stat` | 聚合结果 | DWS / 汇总层 | 可重算覆盖 |

## 二、业界标准依据（检索结论）

| 来源 | 核心结论 | 本设计的对应 |
|---|---|---|
| **Snowplow** | Entity-first：多事件共用的信息放实体，只有单事件特有信息才进事件属性；固定 atomic 列 + self-describing jsonb；Iglu schema registry 版本化校验 | `target_key` 引用 `system_region` 等维度表；`action/target_type/target_key` 固定列 + `dims` jsonb；`action_meta.dims_schema` 承担校验 |
| **神策 User-Event** | 事件表不可变；用户属性放独立维度表（可变）；不变的维度固化进事件表，可变的放维度表 | 事件表 append-only 无 `deleted`；`target_key` 存 code（不变），名称引用维度表（可变） |
| **Kimball 点击流** | 事实表 + 维度表，分层 ODS / DWD / DWS | 明细 → 聚合的分层 |
| **存储选型经验线** | 日事件量 < 10 万用 PG；50 万+ 上 ClickHouse 旁路 | 【规模边界】显式声明演进路径 |

## 三、表结构

### 3.1 `miniapp_user_action`（事件明细，事实表）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | VARCHAR(32) | 主键，应用层 `MiniappIdGenerator` 生成 |
| `event_id` | VARCHAR(64) | **事件 ID（客户端 UUID），幂等去重键** |
| `user_id` | VARCHAR(64) | 用户标识，兼容会员与外部账号 |
| `action` | VARCHAR(64) | 动作编码，逻辑引用 `action_meta.action` |
| `target_type` | VARCHAR(32) | 目标类型（region / tag / feature…） |
| `target_key` | VARCHAR(128) | 目标键（如地区 code），固定可索引列 |
| `dims` | JSONB | 长尾维度，受 `dims_schema` 约束 |
| `payload` | JSONB | 原始上报快照（排查用） |
| `source` | VARCHAR(32) | miniapp / h5 / admin |
| `occur_time` | TIMESTAMP(6) | **业务发生时间**（分析维度） |
| `schema_version` | INT | dims 结构版本，变更时 +1 |

索引：`event_id` 唯一、`(user_id, action, occur_time DESC)`、`(action, target_type, target_key, occur_time DESC)`、`occur_time`。

### 3.2 `miniapp_action_meta`（动作字典）

| 字段 | 类型 | 说明 |
|---|---|---|
| `action` | VARCHAR(64) | 动作编码（唯一） |
| `title` | VARCHAR(128) | 显示名 |
| `target_type` | VARCHAR(32) | 目标类型白名单 |
| `dims_schema` | JSONB | **dims 的 JSON Schema，采集端据此强校验** |
| `stat_window` | INT | 统计窗口（天） |
| `decay_lambda` | DOUBLE | 时间衰减系数 |
| `max_keep` | INT | 最大保留数（top N） |
| `enabled` | SMALLINT | 启用开关 |

`dims_schema` 示例：

```json
{ "type": "object", "properties": { "lng": { "type": "number" } }, "allowUnknown": false }
```

### 3.3 `miniapp_user_action_stat`（聚合结果，汇总层）

| 字段 | 类型 | 说明 |
|---|---|---|
| `user_id` / `action` / `target_key` | — | 统计维度 |
| `score` | DOUBLE | 时间衰减后的加权得分 |
| `window_start` | DATE | 窗口起点，重算时更新 |

唯一键：`(user_id, action, target_key, window_start)`，重算用 UPSERT 覆盖。

## 四、数据流

```
客户端上报（带 event_id）
      │
      ▼
采集端按 action_meta.dims_schema 校验 dims ── 不通过 → 拒绝/降级
      │
      ▼
INSERT miniapp_user_action（event_id 幂等去重）
      │
      ▼
定时/实时任务：读 user_action + action_meta 参数
（stat_window / decay_lambda / max_keep）计算 score
      │
      ▼
UPSERT miniapp_user_action_stat
      │
      ▼
读取「最近常用」：按 score 排序取 top max_keep
```

## 五、三项工程化优化落点

| # | 优化 | 落点 | 解决的问题 |
|---|---|---|---|
| ① | `event_id` 幂等去重 | `miniapp_user_action.event_id` + 唯一索引 | 网络重试、双端重复上报导致重复计数 |
| ② | 规模边界显式声明 | SQL 头部【规模边界】注释 | 明确 PG 容量上限与 ClickHouse 演进时机 |
| ③ | `dims_schema` 强校验 | `miniapp_action_meta.dims_schema` + 采集端校验约定 | 脏维度污染统计（Snowplow 的 data quality） |

## 六、设计规范约定（与 `member_preference.sql` 一致）

- 主键 `VARCHAR(32)`，应用层 `MiniappIdGenerator` 生成，不可枚举，排序用 `create_time`
- 审计列 `remark / create_time / create_user / update_time / update_user`，由 `fillCreate() / fillUpdate()` 显式写入
- 无 `deleted` 列（事件不可变 + 本模块规范无逻辑删除）
- 无物理外键；`user_id` 用 `VARCHAR(64)` 字符串口径
- `schema_version` 对冲 jsonb 结构变更

## 七、规模边界与演进路线图

| 日事件量 | 方案 |
|---|---|
| < 10 万 | PG 单表（按月分区） |
| 10 万 ~ 50 万 | PG 按月分区 + 聚合表先行，控制索引数量 |
| > 50 万 | ClickHouse 旁路存明细，PG 只留业务事实与聚合结果 |

关键原则：
- 事件表**不建 GIN 索引**（高频写入代价高），需要反查的维度提前「上升为列」或走物化视图
- 事实表只做 `INSERT`，清理/归档按分区 `DROP`，不做 `DELETE`
- 聚合表「先行」：在明细量级涨起来之前，先保证读取走汇总层，避免扫明细表

## 八、与既有表的关系

- 与 `member_preference`（偏好）独立，但共享同一套设计规范
- `target_key` 常引用 `system_region.region_code`（出生地）等维度表，遵循「不变维度固化、可变维度引用」
