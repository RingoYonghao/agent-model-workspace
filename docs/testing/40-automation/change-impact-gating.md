# 变更影响与自动纳入

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-22  
> 关联需求：全部 P0/P1 需求  
> 代码证据：`scripts/quality/change-impact.mjs`、`scripts/quality/test-change.ps1`、`scripts/quality/test-catalog-check.mjs`  
> 测试映射：`docs/testing/100-catalog/requirement-map.json`

## 1. 目标

需求或代码发生变更时，系统需要回答四个问题：

1. 哪些需求发生了变化；
2. 哪些功能和用户动作受到影响；
3. 哪些测试必须在合并前执行；
4. 当前变更是否缺少测试证据。

该机制负责“发现影响、选择测试、阻断明确缺口”，不把 AI 推断直接当成业务正确性证明。

## 2. 变更来源

分析器按以下优先级获取变更文件：

1. 命令参数 `--changed`；
2. `--changed-files` 文件清单；
3. 环境变量 `AGENT_CHANGED_FILES`；
4. 多仓库 Git diff：逐个检查 `agent-model-workspace` 和 7 个业务仓库，把路径
   规范化为共同父目录下的相对路径；PR 优先比较 `GITHUB_BASE_REF`，并附带未提交
   和未跟踪文件；
5. 文件哈希基线；
6. 没有变更来源时明确报告 `source=none`。

集成仓库根目录没有 `.git` 是正常结构，不能因此跳过业务仓库的 Git 变更。若某个
业务仓库存在未提交改动，`test:changed` 会明确告警；门禁不会把这些改动静默当成
干净工作区。

当集成仓库自身已经初始化 Git 时，路径统一写成 `agent-model-workspace/...`；
分析器会把它还原成共同父目录下的实际路径。这样同一份报告既能描述本地两层目录，
也能与 CI 的检出布局保持一致。

本地工程当前可能没有 Git。此时可在一次开发周期开始时创建基线：

```powershell
pnpm quality:impact:baseline
```

后续执行会自动比较当前文件与 `artifacts/test-impact/baseline.json`。接受一轮变更后，
应重新创建基线。

## 3. 四类映射

### 需求到功能

`requirement-map.json` 将需求 ID 模式映射到功能。

- 新需求 ID 使用已有前缀时自动进入对应功能；
- 新需求前缀没有登记时，`test-catalog-check` 失败；
- `PRD-*`、`DATA-*` 等跨业务需求会保守选择全部功能。

### 文件到功能

`impact-map.json` 将代码路径映射到功能。

路径映射支持：

- 精确文件；
- 目录前缀；
- `allFeatures=true` 的跨功能变更。

影响分析还会识别测试中的 `@feature:`、功能登记的 API、数据库表、页面路由和模块路径。
直接映射不足时，`change-impact-config.json` 中的保守回退映射会扩大测试范围。

### 需求到测试

测试必须同时具备：

```text
@feature:<功能>
@action:<动作>
@requirement:<需求>  # 新需求和高风险需求逐步采用
```

当前 `@feature:` 和 `@action:` 已由目录门禁强制；需求标签在设计中保留，避免把尚未
完成的 276 条需求一次性伪造为已验证。

### 基础设施到门禁

质量脚本、测试文档和 GitHub Workflow 变更会映射到：

- `docs-check`；
- `test-catalog-check`；
- `test-coverage`；
- `test-framework-check`。

这四项都在 `pnpm test:pr` 里（`test-framework-check` 排第一）。此前它只作为 CI 的独立
step 存在于 `verify.yml`，本地 `pnpm test:pr` 跑不到 —— 「本地绿、CI 红」多一个来源。
现在两边一致。

**前置条件：整套 `test-all.ps1` 只能在 PowerShell 7（`pwsh`）下运行。** 它内部多处调用
`pwsh` 子进程，且文件是 UTF-8 无 BOM —— Windows PowerShell 5.1 会按 GBK 解码中文，
连解析都过不去（`npm test` 脚本本身写的就是 `pwsh`）。本机没装 `pwsh` 时，
`pnpm test:pr` 无法执行，这不是本步骤的问题，也不会静默变绿。

## 4. 执行

只分析，不执行功能测试：

```powershell
pnpm quality:impact -- --changed agent-hlw-web/packages/auth/src/bff-session.ts --check
```

根据当前变更自动选择并执行功能测试：

```powershell
pnpm test:changed
```

显式传入变更路径：

```powershell
pnpm test:changed -- -ChangedPath agent-hlw-web/apps/pc/src/archive/api.ts
```

只查看计划：

```powershell
pnpm test:changed -- -ChangedPath agent-hlw-web/apps/pc/src/archive/api.ts -PlanOnly
```

默认 `test:changed` 要求受影响功能存在新增或修改的测试。确实只做无行为变化的重构时，
必须提供声明文件：

```json
{
  "behaviorChanged": false,
  "reason": "仅重命名内部变量，不改变接口和验收行为",
  "approvedBy": "reviewer-name",
  "affectedFeatures": ["archive"]
}
```

```powershell
pnpm test:changed -- -Declaration artifacts/test-impact/refactor.json
```

没有审批人、原因或声明为行为变化时，不能绕过测试变更检查。

## 5. 输出与证据

每次分析写入：

```text
artifacts/test-impact/
  latest.json
  latest.md
  runs/<run-id>.json
  runs/<run-id>.md
  scaffolds/<feature>.todo.spec.ts
```

`latest.md` 包含：

- 变更文件；
- 受影响需求；
- 受影响功能；
- 映射依据；
- 测试是否发生变化；
- 缺口；
- 必跑基础设施门禁。

产品需求文档发生变化时，报告会列出受影响的业务功能，并同时要求
`docs-check`、`test-catalog-check` 和 `test-coverage`。需求文档本身不能替代
业务回归，严格模式仍需确认受影响功能有新增或修改的测试；无行为变化的文档修订
必须使用经审批的重构声明，不能靠普通 `--check` 静默绕过。

发布证据、历史复盘和测试政策文档属于测试工程资产，不再因为正文里出现某个 API
或表名就反向认定所有相关业务功能都发生了行为变化。它们的变更由
`docs-check`、目录检查和覆盖率检查负责；只有产品需求文档才参与业务功能映射。

自动生成的测试骨架只写入 `artifacts/test-impact/scaffolds`，使用 `test.fixme`，不会进入
正式测试目录，也不会被统计为自动化覆盖。确认验收行为后，人工将其提升为正式测试并
登记到功能目录。

## 6. 门禁规则

以下情况阻断：

- 生产代码变化但无法映射到任何功能；
- 新需求 ID 没有登记到需求映射；
- 设计文档变化但没有需求 ID；
- 受影响功能没有任何测试资产；
- `test:changed` 默认严格模式下，受影响功能没有新增或修改测试；
- 自动声明引用不存在的功能；
- 基础设施变化要求了未知门禁。

`test-all.ps1` 的 PR、Merge 和 Nightly 都会执行 `change-impact-check`。该步骤负责
影响映射完整性；`test:changed` 另外负责严格测试变更要求。

## 7. 明确边界

自动分析不能单独判断：

- 修改后的断言是否仍符合业务语义；
- 新测试是否存在有效断言；
- API 和表名被引用是否等于业务路径被验证；
- 一个共享文件的所有传递依赖；
- 文案、产品经验或外部规则中的隐含需求变化。

因此，高价值需求仍需结构化验收标准、真实断言和全栈证据。自动化的目标是让遗漏无法
静默通过，而不是让机器自行认证业务正确。
