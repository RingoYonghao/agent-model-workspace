# docs：文档总入口

本目录分四类内容，**先看第一列判断你要找什么**。

| 想知道 | 去哪 | 权威性 |
|---|---|---|
| 现在应该怎样工作 | [design/](design/README.md) | ✅ 当前基线，代码变更后维护 |
| 怎么验证、发布门禁 | [testing/](testing/README.md) | ✅ 当前要求 |
| 以前怎么做的、为什么这么定 | [history/](history/README.md) | ⚠️ 历史记录，可能过时 |
| 排盘设计稿、样张、参考资料 | 本页第 2 节 | 参考 |

> **冲突时以 `design/` 和 `testing/` 为准，`history/` 只用于追溯。**

## 1. 四个主目录

```text
docs/
├─ design/          当前功能设计基线（需求编号 PRD-/AUTH-/BAZI-/… 的唯一来源）
├─ testing/         测试策略、分层、套件、门禁、证据政策、追踪矩阵
├─ history/         旧开发文档、评审稿、验证报告、HANDOFF、竞品分析
└─ design-assets/   排盘界面设计稿（html）与设计截图（png）
```

`design/` 和 `testing/` 由 `pnpm docs:check` 强制约束：每篇必须有元数据（文档状态 /
责任域 / 最后核对 / 关联需求 / 代码证据 / 测试映射），必须出现在各自 README 索引里，
相对链接必须存在。`history/` 不受这些约束——它记录的是当时的状态。

## 2. 其余目录

| 路径 | 内容 | 备注 |
|---|---|---|
| `requirement/` | 早期需求草稿与配图 | **已迁移**：`01/requirements.md` 于 2026-11-24 移入 [design/60-billing/requirements.md](design/60-billing/requirements.md)，因为放在这里拿不到 `docs:check` 的元数据、链接与索引校验。目录内仅剩未被引用的 `01/01.md` 与 `01/assets/` 两张截图 |
| `design-assets/` | 大六壬 / 奇门 / 六爻设计稿（html）与紫微排盘设计截图（png） | 被 `design/30-domains/` 的「代码证据」引用 |
| `api/` | `daliuren.openapi.yaml` | 大六壬契约；mock server 用法见 `history/daliuren-integration.md` |
| `samples/` | 八字导出样张（v24–v28 的 docx/pdf/png） | 见 `history/AI解读结果存储与文档导出-评审稿.md` |
| `reference/` | 第三方参考资料（Java/Vue3 笔记、metisziwei 更新日志） | 非本项目产出 |
| `大六壬/` | 大六壬校验案例截图（3 批，共 40 例）+ `大六壬排盘案例.xls` | 回归验证的原始数据源 |
| `奇门/`、`奇门案例/` | 奇门校验案例截图 | 同上 |
| `紫薇斗数/` | 紫微校验案例截图与参考图 | 同上 |
| `_ly_work/`、`_qm_work/`、`_qm_cells/` | 六爻 / 奇门的临时工作区与采集产物 | 下划线前缀 = 临时，不是文档 |
| `测试方案记录.txt` | 早期测试矩阵草稿 | 已被 `testing/` 取代 |
| `记录.txt` | 随手记（含内网 IP、测试账号） | **已 gitignore，不入仓** |

## 3. 常见任务

- **改了一个功能，要更新哪篇文档？** → `design/README.md` 第 8 节「文档维护规则」。
- **要跑哪一档测试？** → `testing/README.md` 第 6 节，或根目录 `CLAUDE.md` §4。
- **新人第一天读什么？** → 仓库根 `env.md` → 本页 → `design/README.md`。
- **想查某个坑以前怎么解决的** → `history/`，按文件名搜关键词（`*验证报告.md`、`HANDOFF-*.md`）。

## 4. 维护

- `design/`、`testing/` 新增文档后必须更新各自的 `README.md` 索引，否则 `docs:check` 失败。
- 文档过期不删除：把 `文档状态` 改为 `deprecated`，或整体移到 `history/`。
- 移到 `history/` 时同步改引用它的路径（`docs/<名>` → `docs/history/<名>`）。
