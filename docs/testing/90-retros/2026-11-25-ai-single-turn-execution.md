# 2026-11-25 商业化域 AI 单轮执行复盘（7h33m / 23 任务）

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-25  
> 关联需求：BILL-001 ～ BILL-030（`60-billing/tasks.md` T66 ～ T90）  
> 代码证据：`agent-cloud-mini/yudao-module-trade`、`agent-hlw-web/apps/pc/src/modules/membership`、`docs/design/60-billing/tasks.md`  
> 测试映射：`docs/design/60-billing/tasks.md` 各行「完成标准」；本次无新增回归测试

## 1. 事件

2026-11-24 23:38 ～ 2026-11-25 07:11（UTC+8），单个会话 `a96a4794` 在**一轮**内执行 `docs/design/60-billing/tasks.md` 的 T66 ～ T90。

| 项 | 实测 |
|---|---|
| 单轮墙钟时长 | **7h33m**（界面显示 6h50m 时为中途快照） |
| 完成任务 | **23 个**（T66 ～ T90 中除 T83、T84 全部完成），估算工时合计 **127h** |
| commit | `agent-cloud-mini` 26 个、`agent-hlw-web` 4 个、`agent-sys-web` 0、`agent-model-workspace` 0 |
| API 请求 | 1,832 次 |
| 工具调用 | 2,009 次（Bash 1,495、Edit 237、Read 130、Write 108） |
| 工具耗时 | **181 分钟**，占墙钟的 40% |
| 输入 token | 465.3M，缓存读 50.3M（**9.6%** 的请求有命中，且全部集中在最后 1.5 小时） |
| 输出 token | 4.37M，其中**思考 token 3.24M，占 74%** |
| 单轮内上下文压缩 | **12 次** |

**影响**：任务本身没有失败，代码可编译、测试可过。但单轮 7h33m 意味着中途无法验收、无法干预；一旦方向错了要回退 26 个 commit。同时 127h 估算工时的任务在一轮里做完，等于把「一个人两周半的工作」压进一次不可中断的操作。

## 2. 为什么之前没被发现

这不是功能缺陷，是**执行方式缺陷**，现有门禁覆盖不到：

| 现有检查 | 为什么拦不住 |
|---|---|
| `pnpm docs:check` | 只校验文档元数据、链接、索引，不看执行方式 |
| `pnpm test:pr` / `test:changed` | 只跑测试，不测「AI 执行一轮多久」 |
| 发布门禁 | 按 commit 粒度，不看单轮时长 |
| `tasks.md` 的完成标准 | 每行判据齐全，但没有「一批多少任务」的上限 |

**根本缺口**：`tasks.md` 由 AI 在同一个会话里写（2026-11-24 09:16 首次 `Write`，33,859 字符），拆分时只考虑了**依赖图与工时**，没有考虑**执行载体的上下文上限**。这是「用给人看的拆分方式，去驱动一个上下文有限的执行器」。

## 3. 直接原因（按耗时排序，均有 transcript 证据）

### 3.1 Maven 全反应堆编译：119 次，100 分钟（工具耗时的 55%）

**触发条件**：每完成一处改动就跑
`mvn -o -pl yudao-module-trade/yudao-module-trade-server -am test`

**为什么慢**：`-am`（also-make）让 Maven 把 `yudao-common`、6 个 starter、`member`、`pay`、`miniapp` 等**上游 20 多个模块**全部重新编译。单次 9 分 26 秒（transcript 中一次实测 `Total time: 09:26 min`）。

**实测对照**（2026-11-25 15:00 在同一工作区复测）：

| 命令 | 耗时 |
|---|---|
| `mvn -o -q -pl yudao-module-trade/yudao-module-trade-server -DskipTests compile` | **20 秒** |
| `mvn -o -q -pl .../yudao-module-trade-server test -Dtest=XxxTest` | **12 ～ 22 秒** |
| `mvn -o -pl .../yudao-module-trade-server test`（全模块 466 条） | **44 秒** |
| 同上但加 `-am` | 9 分 26 秒（慢 13 倍） |

**次生问题**：119 次里 31 次 `BUILD FAILURE`（15 次 surefire 测试失败、5 次编译错误、11 次其他），46 次输出被截断无结论。失败本身正常，但**每次失败都付了 9 分钟**。

**另一条**：`-am` 配 `-Dtest=` 时，上游模块（如 `yudao-common`）会报
`No tests matching pattern "XxxTest" were executed!` 直接失败。本次未踩到，是因为命令里带了 `-DfailIfNoTests=false`；只要漏掉这个参数就会误判为「测试失败」。

### 3.2 用 bash 做代码检索：823 次 `grep`/`find`，53.9 分钟

**触发条件**：`cd ... && grep -rn "X" --include=*.java . | head`

**为什么慢**：
- 5 次从 `agent-model` 根目录往下扫**全部 7 个业务仓库**（含 `node_modules`、`target`），单次必然撞 120 秒 Bash 超时；
- 14 次 Bash 超过 100 秒，合计 45 分钟；
- 8 次精确停在 118 ～ 126 秒，是超时被杀的痕迹。

**可用的替代**：`Grep` 工具带 `path` 参数收窄到模块目录，本次全程只用了 **3 次 Glob、1 次 Grep**，检索几乎全部走了 bash。

**次生成本**：检索结果进了上下文，进一步推高每条请求的输入 token（见 3.4）。

### 3.3 单轮内压缩 12 次，导致反复重新摸索

**触发条件**：一轮里连续做 23 个任务，上下文必然撑爆。

**证据**：同一个符号被反复搜索——

| 符号 | 搜索次数 |
|---|---|
| `ErrorCodeConstants.java` | 10 |
| `BaseDbAndRedisUnitTest.java` | 6 |
| `assertServiceException` | 6 |
| `MemberNoticeTypeEnum.java` | 4 |

在 `trade-server/src/main/java` 目录下执行了 **345 次** `cd` + 命令，其中 316 条各不相同——典型的「压完了想不起来，重新找一遍」。

### 3.4 缓存命中率 9.6%，每条请求重发约 14 万 token

| 时段（UTC） | 输入 | 缓存读 | 说明 |
|---|---|---|---|
| 23Z ～ 05Z（前 6 小时） | 415.7M | **0** | 压缩频繁重写前缀，缓存全失效 |
| 06Z ～ 07Z（最后 1.5 小时） | 30.2M | 50.3M | 压缩停了，缓存才恢复 |

按 3,422 条带 usage 的 assistant 消息计，平均每条输入 136k token，单条峰值 323k。**这是 3.3 的财务表现**：压缩不是免费的，它让后续每条请求都按全量重算。

### 3.5 思考 token 占输出 74%

模型配置为 `effort: high` + `thinking: adaptive` + `max_tokens: 32000`。4.37M 输出里 3.24M 是思考。

单条响应延迟：中位 4.5 秒、p90 24.9 秒；输出超过 3000 token 的 417 条平均 34.6 秒。**模型侧累计约 8 小时**，与工具耗时（3 小时）叠加即构成 7h33m 的墙钟——说明推理和工具是串行的，工具慢 1 分钟，墙钟就多 1 分钟。

## 4. 根本原因

**一句话**：任务拆分以「依赖图 + 人工工时」为单位，执行载体却是「单会话、单轮次、上下文有限」的 AI，两者不匹配。

拆成三层：

| 层 | 问题 | 具体表现 |
|---|---|---|
| **拆分粒度** | 119 个任务、577h 写成一份清单，执行时按「一次做完」下达 | 单轮 23 个任务、127h 估算工时；剩余 35 个任务仍需 187h，同样的问题会重复 |
| **执行载体的约束没进设计** | `tasks.md` 只写「依赖 / 并行 / 预计」，没有「单批上限」 | 依赖图允许 23 个任务串行做完，于是就这么做了 |
| **命令选择没有成本模型** | 提示词写了「编译 + 单测」但没写具体命令 | AI 自选 `-am`（看起来更保险），单次成本 ×13 |

**为什么「预计工时」完全对不上**：`tasks.md` 的 4.2 节用 CPM 算出关键路径 96h，自检表明确写「**未与团队核对**，按熟悉 yudao 的中级工程师口径」。127h 估算工时在 7h33m 内完成，说明这套工时是**人类工程师口径**，不能用来判断 AI 执行时长——反过来也不能用 AI 的产出去校准人类工期。

## 5. 解决方案

### 5.1 分批执行（根本对策）

**判据**：一批 = 4 ～ 6 个任务、25 ～ 35 估算工时、单一仓库为主。做完即停，输出收工报告。

已落地的分组（写进 `NEXT-SESSION-PROMPT.md`）：

| 批 | 任务 | 仓库 |
|---|---|---|
| 1 | T89 T90 T91 | trade + hlw-web |
| 2 | T101 T102 T103 T104 | trade |
| 3 | T93 T94 T95 T96 T97 | trade |
| 4 | T98 T99 T100 | trade |
| 5 | T105 T106 T107 T108 | hlw-web + sys-web |
| 6 | T109 T110 T15 T57 | sys-web + workspace |
| 7 | T46 T64 T83 T84 | trade + hlw-web |
| 8 | T111 ～ T115 | trade |
| 9 | T116 ～ T119 | workspace |

### 5.2 命令成本写进提示词（消掉 98.9 分钟的主因）

| 场景 | 命令 | 耗时 |
|---|---|---|
| A 档编译 | `mvn -o -q -pl yudao-module-trade/yudao-module-trade-server -DskipTests compile` | 20s |
| A 档单测 | `mvn -o -q -pl .../yudao-module-trade-server test -Dtest=XxxTest` | 12～22s |
| 模块回归 | `mvn -o -pl .../yudao-module-trade-server test` | 44s |
| 改了 `-api` 模块 | 先 `mvn -o -q -pl yudao-module-trade/yudao-module-trade-api -DskipTests install` | 6s |

**两条禁令**：
1. **A 档禁用 `-am`** —— 13 倍成本，且配 `-Dtest=` 会在上游模块误报「无匹配测试」。
2. **A 档禁用 `package`** —— trade 服务在跑时 jar 被锁，`repackage` 必失败（`Unable to rename ... .jar.original`，本次 transcript 出现 2 次）。只有 B 档出 jar：`agent.cmd stop trade` → `package` → `agent.cmd start trade`。

### 5.3 检索改用工具（消掉 53.9 分钟）

提示词写明：**不用 bash 的 `grep -rn` / `find`**，改用 `Grep` / `Glob` 工具并带 `path` 收窄。禁止从仓库根目录扫描全部 7 个仓库。

### 5.4 文档只读小节（控制上下文增长）

`design.md` 有 4,153 行。提示词要求按 `tasks.md` 完成标准里点的章节号跳读（「9.2.8 #10」→ 只读该节），禁止通读；代码侧先找同构实现（`yudao-module-pay` 是模板）再照抄。

### 5.5 进度记录纳入版本管理（当前最大残留风险）

`docs/design/60-billing/` 整个目录在 `agent-model-workspace` 里**至今未跟踪**（`git status` 显示 `?? docs/design/60-billing/`）。`tasks.md` 是唯一进度记录，工作区一旦损坏，119 个任务的勾选状态与完成标准全部丢失。**待办：提交该目录。**

## 6. 缺失的测试层

本次不是功能缺陷，没有「缺失的测试层」。但有一项**过程可观测性缺口**：

- 单轮时长、工具耗时分布、压缩次数、缓存命中率都没有任何自动采集；
- 本次全部数据来自手工解析 transcript JSONL（`~/.claude/projects/<project>/<sessionId>.jsonl`）；
- 建议：在 `scripts/quality/` 下加一个脚本，从 transcript 汇总「单轮时长 / 工具耗时 Top10 / 压缩次数 / 缓存命中率」，作为 AI 执行健康度指标。**本次未实现。**

## 7. 同类问题排查

| 场景 | 是否同风险 | 说明 |
|---|---|---|
| 其他 119 任务式的长清单 | **是** | 只要一次性下达「全部做完」，同样会走到压缩循环 |
| 单模块改动（1 ～ 2 个任务） | 否 | 上下文不撑爆，命令成本也低 |
| 前端任务（`pnpm verify`） | **部分** | `pnpm verify` 本身 3 ～ 5 分钟，可接受；但 9 次 Playwright E2E 花了 8.7 分钟，且有一次跑 322 秒 |
| `psql` 交互 | **是** | 10 次 psql 中 2 次没带 `-w`，其中一次挂 121 秒等密码输入。**必须带 `-w` + `PGPASSWORD`** |

## 8. 文档/配置更新

| 项 | 状态 |
|---|---|
| 分批提示词 | 已写入仓库根 `NEXT-SESSION-PROMPT.md`（未纳入本目录，因为它是操作脚本不是设计文档） |
| `docs/design/60-billing/tasks.md` | 本次执行中已勾选 25 行；**未提交** |
| `automation-rules.md` 的后端测试命令 | **未改**。现文只写 `mvn -B -pl ... test`，没提 `-am` 的代价。是否补一节「AI 执行时的命令选择」，待确认 |
| CLAUDE.md §5 高频坑 | **未改**。`-am` 的 13 倍成本与 `package` 锁 jar 属于「具体到能照做」的坑，符合 §5 收录标准，但改动 CLAUDE.md 需要单独确认 |

## 9. 结论

1. 任务本身完成质量正常：23 个任务、30 个 commit，`trade` 全模块 466 条测试绿。
2. 耗时**不是模型慢**，是**命令选择 + 单轮粒度**共同造成：工具 3 小时里有 2.5 小时花在可避免的等待上。
3. 按 5.1 ～ 5.4 调整后，同样 23 个任务的工具耗时预估可从 181 分钟压到 40 分钟以内（mvn 119 次 × 20 秒 + 检索走工具 + 不压缩）。
4. **未验证**：上述预估值是按实测单次耗时推算，未实际跑过一整批。第 1 批（T89 ～ T91）跑完后应回来核对，把实际值补进本文件第 1 节。

## 10. 待确认

| # | 事项 | 谁定 |
|---|---|---|
| 1 | 是否把 `-am` / `package` 两条禁令补进 `CLAUDE.md` §5 | 用户 |
| 2 | 是否把 `docs/design/60-billing/` 纳入 `agent-model-workspace` 版本管理 | 用户 |
| 3 | 是否实现第 6 节的 transcript 健康度脚本 | 用户 |
