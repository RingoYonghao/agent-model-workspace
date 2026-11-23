# 2026-11-10 全量自动测试复盘

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-10  
> 关联需求：全量自动测试、发布门禁  
> 代码证据：`scripts/quality/test-all.ps1`、`scripts/quality/test-run-index.ps1`、`agent-hlw-web/apps/pc/e2e/fullstack`  
> 测试映射：Nightly

## 1. 本次目标

建立一套可在当前未使用 Git 的项目中执行的完整自动化测试入口，覆盖：

- 文档、类型、Lint、单元测试和构建；
- 小程序、H5、微信小程序和 Sidecar；
- 真实 BFF、PostgreSQL、Redis、租户和会员身份；
- 真实 LLM Skill 和 Agent 管理端流式工具调用；
- Agent 控制台和 YuDao 管理后台；
- QA 数据自动创建、隔离、清理和测试证据归档。

## 2. 最终结果

最终完整 Nightly 于 2026-11-10 15:26:28 开始、15:53:44 结束，状态为
`PASSED`，共执行 38 个步骤，失败步骤为 0。

主要结果：

| 领域 | 结果 |
|---|---|
| 文档 | 51 个 Markdown、27 份实质文档、0 warning |
| PC | Lint、边界、类型、262 项单元测试通过 |
| PC 预览 E2E | 51 项通过 |
| 小程序 | 类型、i18n、模板、主题、AI 笔记、五门规则和 H5 构建通过 |
| 小程序后端 | 153 项通过、1 项跳过 |
| Agent Platform | 完整 Maven 测试、构建和重新打包通过 |
| 后端全量 | 43 个 Maven 模块干净构建通过 |
| 全栈 E2E | 真实 BFF、数据库、会员登录、收藏及跨租户隔离通过 |
| 真实 LLM | `/open/v1/skills/bazi/invoke` 真实调用通过 |
| Sidecar | 5 模块 smoke/parity 通过；大六壬 8640 局、奇门 60 组、紫微 60 组、四柱 18 组通过 |
| 微信小程序 | 构建通过 |
| Agent 管理端 | 类型、构建和真实流式 calculator 工具调用通过 |
| 管理后台 | 离线图标、类型、Lint、Prettier 和生产构建通过 |
| QA 数据 | 自动创建并在结束后清理，数据库与 hosts 无残留 |

最终证据：

- 运行摘要：`artifacts/test-runs/20261110-152628-nightly/summary.json`
- 环境快照：`artifacts/test-runs/20261110-152628-nightly/environment.json`
- 全部运行索引：`artifacts/test-runs/index.md`

这些文件属于本地或 CI 运行证据，由 `.gitignore` 排除，不作为 Git 内相对链接。

## 3. 发现并解决的问题

| 问题 | 根因 | 修复与防回归 |
|---|---|---|
| PowerShell 将正常 stderr 误判为失败 | 外部命令版本和诊断信息常写 stderr | 统一入口以退出码判断，并由 `pwsh` 执行 |
| 干净测试删除可执行 JAR | `clean test` 清空 `target` | 测试后始终重新 `package` 并恢复服务 |
| 端口关闭但 Java 进程仍持有 JAR | Windows 文件锁与旧进程残留 | 按 `services.conf` 的 JAR 路径查找并停止残留进程 |
| 字符串 ID 改造后测试仍发送数字 ID | 测试 schema、fixture 和断言滞后 | 支付、IM 测试 SQL 和 mock 全面改为字符串 ID |
| IM 消息 ID 使用字典序比较 | 字符串 ID 不能直接比较大小 | 数字 ID 使用 `BigInteger`，非数字再回退字符串比较 |
| Sidecar 八字字段校验错误 | 测试仍按旧的顶层 `pillars` 读取 | 按现行 `chart.chart.pillars` 契约校验 |
| 紫微对拍把 `inputs` 当算法结果 | 适配层溯源信息不属于算法本体 | 对拍时排除 `inputs` |
| Agent 管理端请求旧局域网 IP | `public/config.json` 残留固定地址 | 默认改为同源 `/api`，部署时可覆盖 |
| 离线图标生成后 Prettier 失败 | 生成器输出未经过项目格式化规则 | 生成器内部调用 Prettier |
| Daliuren CI 在 Windows 必然失败 | Linux shell 语法、GBK 编码和缺失 Mock 等待 | 改为 PowerShell、UTF-8、就绪检查及明确失败 |

## 4. 失败历史

历史失败报告没有覆盖或删除，保留在
`artifacts/test-runs`。其中 Nightly 的两个关键失败为：

- Sidecar 字段契约失败：`artifacts/test-runs/20261110-143457-nightly/summary.json`；
- 管理后台 Lint/生成文件失败：`artifacts/test-runs/20261110-150250-nightly/summary.json`。

这些失败报告可以用于判断下次是否出现同类回归。

## 5. 下次执行

完整 Nightly：

```powershell
pnpm test:nightly
```

查看步骤名：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -ListSteps
```

只重跑某个步骤：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile nightly -OnlyStep sidecar-verify
```

从某个步骤继续执行：

```powershell
pwsh -NoProfile -File scripts/quality/test-all.ps1 -Profile merge -FromStep fullstack-e2e
```

更新历史运行索引：

```powershell
pnpm test:index
```

复杂 E2E 会自动补齐服务启动、QA 造数和清理；被自动执行的前置步骤会在
`summary.json` 中标记 `dependency: true`。

## 6. 剩余风险

- 当前项目未使用 Git，无法记录 Commit、代码差异和精确回退点；
- Daliuren 工作流引用的 Pact 契约文件尚未提交，因此当前明确告警并跳过；
- 现有全栈 E2E 已使用真实数据库和 Redis，但“导出文件写入 MinIO 后可再次下载”尚未成为独立断言；
- 测试证据保存在本机 `artifacts`，缺少长期外部归档和自动保留期清理；
- 当前没有操作系统级定时任务，Nightly 仍需手动触发或在 Codex/Windows 计划任务中配置。

## 7. 结论

本次已经形成“统一入口、自动造数、分层执行、历史失败保留、最终通过报告、运行索引
和按步骤重跑”的闭环。下次全量测试可直接复用现有命令，不需要重新搭建流程。

## 8. 追加复盘：访问渠道认证矩阵逃逸

2026-11-10 晚间追加发现两个下午 Nightly 未覆盖的缺陷：

1. 网关校验会员邮箱/短信等认证方式时固定查询 `ADMIN_WEB_HOST`，导致会员渠道已启用
   邮箱验证码仍返回 403。
2. 原有渠道 CRUD 测试没有验证“编辑渠道类型会转换当前记录”，造成管理端渠道被改成
   会员渠道后，两条渠道不能同时存在。

为什么下午全量测试未发现：

- 预览 E2E 直接使用预览身份或注入 BFF 登录标记，没有经过真实渠道解析和登录方式门禁；
- 网关测试覆盖身份、Cookie、MFA，但没有覆盖“管理端/会员端入口 × channelType”矩阵；
- 全栈 Host 用例依赖固定 `qa-a.localhost` 和 `X-Forwarded-Host`，没有证明真实浏览器
  Host 下同 Host 双渠道互不覆盖；
- “全量”统计了测试数量，却缺少登录渠道配置、BFF 认证入口和后端服务三段同时参与的
  端到端断言。

新增回归：

- `BffAuthControllerTest`：验证会员 BFF 使用 `MEMBER_WEB_HOST`，管理 BFF 使用
  `ADMIN_WEB_HOST`；
- `tenant-channel-auth.spec.ts`：验证同 Host 双渠道、邮箱验证码 BFF 门禁；
- `tenant_channel_restore_yunshu_admin_20261110.sql`：幂等恢复独立管理端渠道。

后续真实 Host 测试统一使用 Chromium
`--host-resolver-rules=MAP *.hlw.test 127.0.0.1`，并在页面内 `fetch`，不修改 hosts。
