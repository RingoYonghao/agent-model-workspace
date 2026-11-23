# 动作编码规范（miniapp_user_action.action）

> 适用表：`miniapp_user_action` / `miniapp_action_meta`
> 配套 DDL：`miniapp_user_action.sql`（同目录）
> 版本：v1

## 一、业界依据

动作编码遵循业界通行的 **Object-Action 框架**（Segment / Amplitude / Mixpanel / mParticle 共同推荐）：

| 原则 | 含义 | 落点 |
|---|---|---|
| 稳定动作放编码 | 动作是「用户有意义的决策」，一旦定下不轻易改 | `action` 列 |
| 变化维度放属性 | 来源、入口、参数等会变的放属性 | `dims` 列 |
| 版本放 schema 字段 | 结构变了改 `schema_version`，不改编码 | `schema_version` 列 |
| 显式状态管理 | 停用靠 `enabled`，不删除 | `enabled` 列 |
| 冻结一种命名风格 | 全项目统一，不混用 | 点分两段（见下） |

## 二、编码格式

```
{domain}.{verb}
```

- **`domain`**（业务域 / 对象大类）：小写英文单词，当前取值见【四】
- **`verb`**（动作动词）：小写，**必须来自受控词表**【三】
- 全小写，点号分隔，**恰好两段**，不含下划线、数字编号、驼峰
- 长度 ≤ 64（表列 `VARCHAR(64)`）

示例：`region.select`、`chat.send`、`bazi.calc`、`archive.save`。

## 三、动词受控词表（verb）

新增动词必须先在词表登记，避免近义词泛滥（`choose` vs `select` vs `pick` 各写各的）。

| 动词 | 含义 | 示例 |
|---|---|---|
| `select` | 选择 | `region.select` |
| `search` | 搜索 | `region.search` |
| `view` | 查看 | `archive.view` |
| `open` | 打开 | `page.open` |
| `calc` | 计算 / 排盘 | `bazi.calc` |
| `send` | 发送 | `chat.send` |
| `share` | 分享 | `result.share` |
| `like` | 点赞 | `result.like` |
| `follow` | 关注 | `user.follow` |
| `save` | 保存 | `archive.save` |
| `create` | 创建 | `archive.create` |
| `update` | 更新 | `profile.update` |
| `delete` | 删除 | `archive.delete` |
| `submit` | 提交 | `form.submit` |
| `complete` | 完成 | `pay.complete` |
| `cancel` | 取消 | `pay.cancel` |
| `pay` | 支付 | `order.pay` |

## 四、业务域划分（domain）

| domain | 含义 | 说明 |
|---|---|---|
| `region` | 地区选择 | 出生地、常居地等，核心场景 |
| `bazi` | 排盘 | 起盘、命理计算 |
| `chat` | AI 对话 | 聊天、问答 |
| `archive` | 档案 | 档案增删改查 |
| `user` | 用户 | 关注、个人资料 |
| `result` | 结果页 | 分享、点赞 |
| `pay` | 支付 | 订单、充值 |
| `mbti` | MBTI 分析 | 性格分析 |

> domain 是开放的：新增业务模块时新增一个 domain 前缀即可，不动既有编码。

## 五、字段分工（关键：不冗余、不越界）

| 字段 | 存什么 | 举例 |
|---|---|---|
| `action` | **稳定动作**（domain.verb） | `region.select` |
| `target_type` | 对象大类 = action 的 domain（**派生冗余**，用于索引/校验/统计分组） | `region` |
| `target_key` | 对象实例 ID（可枚举的具体对象） | `330100`（杭州） |
| `dims` | **变化的属性**（来源、入口、参数） | `{"source":"picker"}` |
| `payload` | 原始上报快照（排查用，不参与统计） | — |

**`action` 与 `target_type` 的关系**：`action` 是权威编码（自包含 domain），`target_type` 是它的派生分类。
保留 `target_type` 列的理由：① 按对象大类快速过滤「region 域的所有动作」；② 上报时校验
「该动作声明的目标类型」与「实际目标类型」一致；③ 索引 `(action, target_type, target_key)` 加速聚合。

**反模式（禁止）**：

```text
region.select_from_map       ✗ 来源应进 dims，不进编码
region.select_v2             ✗ 版本进 schema_version，不进编码
region.330100.select         ✗ 目标实例进 target_key，不进编码
select_region                ✗ 风格不统一（下划线 vs 点分）
regionselect                 ✗ 无分隔，不可读
```

## 六、约束规则（采集端 + 字典端）

1. 编码必须匹配 `^[a-z][a-z0-9]*\.[a-z][a-z0-9]*$`（两段点分，全小写）
2. `verb` 必须 ∈ 受控词表【三】
3. 新动作必须先注册 `miniapp_action_meta`（否则上报被 `ACTION_META_NOT_EXISTS` 拒绝）
4. 结构变更改 `schema_version`，不改编码；旧版本数据靠 `schema_version` 迁移
5. 停用动作改 `enabled=0`，不物理删除（保留历史事件的可追溯性）

## 七、演进方式

| 场景 | 做法 |
|---|---|
| 新增一个动作 | 新增 `{domain}.{verb}`，注册 action_meta 即可，零 DDL |
| 新增一个业务域 | 新增 domain 前缀，如 `mbti`，既有编码不动 |
| 动作语义变了 | 新动词（如 `select` → `locate`），旧编码 `enabled=0` 下线 |
| 维度结构变了 | `schema_version + 1`，读取端迁移 |

## 八、完整示例（seed 口径）

```text
region.select  选择出生地（target_type=region, target_key=地区code, dims={source:"picker"|"manual"}）
region.search  搜索地区（dims={keyword}）
bazi.calc      排盘计算（dims={birth_year, gender}）
chat.send      发送对话消息（target_key=conversation_id, dims={model}）
archive.save   保存档案（target_key=archive_id）
result.share   分享结果页（dims={channel}）
pay.complete   支付完成（target_key=order_id）
```
