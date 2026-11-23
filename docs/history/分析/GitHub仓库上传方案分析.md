# agent-model 上传 GitHub 的仓库组织方案分析

> 撰写时间：2026-11-21  
> 修订时间：2026-11-21（目录拆分完成后）
> 分析对象：`F:\Workspaces\58部门ai\agent-model`
> 前提（已确认）：**私有仓库**；`agent-cloud-mini`、`agent-sys-web` **不再同步上游**；目标优先级是**各工程独立发版与权限**
> 版本说明：本版基于**当前实际目录**重新盘点。上一版分析的目录已失效（见附录 A）

---

## 1. 当前结论

**最终采用“独立业务仓库 + 独立集成仓库”的结构。** 本文件前半部分保留了
拆分前对单仓方案的评估，用于解释当时的取舍；实际落地结构、CI 检出方式和
操作入口以本文第 1.1 节、仓库根 `README.md`、`AGENT.md` 和 `env.md` 为准。

### 1.1 已实施结构

```text
agent-model/
├─ agent-model-workspace/   集成仓库：脚本、文档、CI、测试编排
├─ agent-platform/          独立业务仓库
├─ agent-cloud-mini/        独立业务仓库
├─ agent-hlw-web/           独立业务仓库
├─ agent-miniapp/           独立业务仓库
├─ agent-ai-web/            独立业务仓库
├─ agent-sys-web/           独立业务仓库
└─ agent-mail-sender/       独立业务仓库
```

集成仓库的 `WorkspaceRoot` 是自身根目录，`RepoRoot` 是上一级业务根。跨工程质量
脚本、设计文档和测试证据放在集成仓库；业务源码仍由各业务仓库独立提交、打标签
和发版。GitHub Actions 会把集成仓库检出到
`$GITHUB_WORKSPACE/agent-model-workspace`，再把业务仓库检出到
`$GITHUB_WORKSPACE/<repo-name>`，复现同样的相对路径。

由于业务仓库和集成仓库不在同一 Git 历史中，集成仓库工作流的 `paths` 不会自动
收到同级业务仓库的 push 或 PR。需要在业务仓库增加通知工作流，通过
`repository_dispatch` 把仓库名、提交 SHA 和档位发给集成仓库。`verify.yml` 会
按 payload 检出被修改仓库的精确提交；离线图标工作流使用单独的
`offline-icons-changed` 事件。未配置通知时，集成仓库的 push、schedule 和手工
触发仍然有效。

这次拆分解决的是仓库边界和发布权限问题，不代表已经解决所有业务质量问题。
依赖真实 PostgreSQL、Redis、Nacos、后端进程和私密凭据的 `merge`/`nightly`
门禁仍由带 `agent-model` 标签的自托管 Windows 运行器执行；托管运行器只承担
文档、目录、类型、单测等不依赖私密环境的检查。

## 2. 拆分前的单仓评估（历史）

**建议单仓（monorepo），但必须先处理 8 个嵌套 `.git`，并且不能简单地 `git add .`。**

理由有三层，按强度排序：

1. **根目录就是系统的编排层，不是容器。** 跨 8 个工程的质量门禁、全栈 E2E、变更影响分析、设计文档代码证据校验，全部以 `agent-model` 为根按相对路径工作。拆仓等于重写这套体系。
2. **`example/`、`skills/`、`webtest-orch/`、`anthropics/` 是第三方上游镜像，不是你的代码。** 它们各自带 `.git`、各自的 LICENSE（含 AGPL-3.0）。这些**必须从主仓排除**，而不是"并入主仓"——上一版把这件事漏掉了。
3. **你要的"独立发版与权限"，单仓用 tag 前缀 + CODEOWNERS + paths 过滤即可满足。** 唯一做不到的是目录级读权限，见第 6 节。

---

## 3. 拆分前的实际结构（2026-11-21 实测）

### 3.1 自研工程（7 个）

| 目录 | 技术栈 | 说明 |
|---|---|---|
| `agent-platform` | Spring Boot 4.0.5 / JDK 25 / Maven，9 个 module | AI Agent 平台后端，端口 38083 |
| `agent-cloud-mini` | yudao-cloud fork / JDK 25 / Maven，11 个顶层 module | 业务后端（gateway/system/member/miniapp/infra/im/pay/ai） |
| `agent-mail-sender` | 独立 Java 21 / Maven 单 module | SMTP 兼容层，端口 38090。**因 JDK 25 默认禁用 `TLS_RSA_*`，为老 SMTP 网关单独拆出的进程** |
| `agent-hlw-web` | pnpm 12 + turbo + Vue 3，`apps/pc` + 7 个 `packages/*` | PC 门户（海外版），端口 3100 |
| `agent-miniapp` | uni-app + Vue 3 + npm | 微信小程序 / H5 / App，端口 5173 |
| `agent-ai-web` | Vue 3 + Vite + Element Plus，npm（包名仍是 `agent-web`） | Agent 平台控制台，端口 3000 |
| `agent-sys-web` | yudao admin fork（包名仍是 `yudao-ui-admin-vue3`），pnpm | 管理后台，端口 80 `/sys/` |

### 3.2 第三方镜像 / 参考资料（**不应进集成仓库**）

| 目录 | 上游来源 | 许可证 | 判断 |
|---|---|---|---|
| `example/yudao-cloud` | `gitee.com/zhijiantianya/yudao-cloud` | Apache-2.0 | 参考资料 |
| `example/ziwei-doushu` | `github.com/Renhuai123/ziwei-doushu` | MIT + 数据集 CC BY 4.0 | 参考资料 |
| `example/mingyu` | `github.com/Brhiza/mingyu` | 见其 LICENSE | 参考资料 |
| `skills/horosa-skill` | `github.com/Horace-Maxwell/horosa-skill` | **AGPL-3.0** | 参考资料 |
| `anthropics/skills` | `github.com/anthropics/skills` | Apache-2.0 | 参考资料 |
| `webtest-orch` | `github.com/CreatmanCEO/webtest-orch` | MIT | 独立工具 |

`example/` 下另有 `ziwei-doushu` 的 `package-lock.json`、`mingyu` 的 `pnpm-lock.yaml`，说明是完整克隆而非摘录。

**这一组是上一版分析的重大遗漏。** 其中 `skills/horosa-skill` 是 **AGPL-3.0**——把它并入你的私有仓，虽然私有使用不触发分发义务，但一旦这个仓库将来要交付、开源或给外部方，AGPL 的传染性会立刻成为问题。`example/` 里的三份是别人的完整仓库，混进自己的提交历史里也没有任何好处。

### 3.3 拆分前根级资产

| 路径 | 内容 |
|---|---|
| `package.json` | 非 npm workspace，仅质量脚本入口（17 个 script） |
| `scripts/quality/` | 10 个跨工程质量脚本 |
| `scripts/` | `start.ps1`/`stop.ps1`/`status.ps1`/`services.conf`（14 个服务定义）、约 25 个 `_` 前缀一次性脚本、`__pycache__/` |
| `scripts/.secrets/` | 4 个 `.bin` 密钥文件（MFA / BFF / webhook / mail-sender）——**已由 `.gitignore` 全量排除，正确** |
| `.github/workflows/` | `verify.yml`、`daliuren-ci.yml`、`offline-icons.yml` |
| `.idea/` | IntelliJ 工程文件（含 `workspace.xml`） |
| `docs/` | `design/`、`testing/`、`分析/`、`支付/`、`api/`、78 张案例图、`前端提示词/`（源码快照） |

---

## 4. 拆分前的决定性证据：根是“系统根”

### 4.1 质量门禁以 `$repoRoot` 驱动 8 个工程

`scripts/quality/test-all.ps1` 三档共 42 个步骤，实际调用路径（实测）：

```
pr     (20 步)：docs-check / test-catalog-check / change-impact-check / test-coverage
                 / test-inventory → agent-hlw-web ×4 → agent-miniapp ×8
                 → agent-cloud-mini → agent-platform
merge  (+9 步)：agent-hlw-web ×3 → agent-cloud-mini(clean test) → 服务编排
                 → fullstack-e2e → cleanup
nightly(+14 步)：agent-hlw-web ×3 → agent-miniapp ×2 → agent-ai-web ×2
                 → agent-sys-web ×4 → agent-platform 服务 → agent-ai-web e2e
```

`services.conf` 是 `status.cmd`/`stop.cmd`/`start.ps1` 的单一事实源，一行一个服务，jar 路径相对仓库根。14 个服务定义里包含 `agent-mail-sender\target\agent-mail-sender.jar`（`jdk21` 运行时选择器）和 `agent-cloud-mini` 的 8 个后端。

### 4.2 CI 是单 job，跨 8 个工程

`.github/workflows/verify.yml`（实测）：

- `cache-dependency-path`：`agent-hlw-web/pnpm-lock.yaml` + `agent-sys-web/pnpm-lock.yaml`
- `working-directory`：`agent-hlw-web`、`agent-miniapp`、`agent-ai-web`、`agent-sys-web`
- 单 job 内串起 pnpm 12.11.2 + node 22 + java 25 + maven

### 4.3 变更影响分析依赖跨工程路径

`docs/testing/100-catalog/change-impact-config.json` 里：

```json
"agent-sys/package.json",
"agent-sys/package-lock.json",
"yudao-ui-admin-vue3/package.json",
"yudao-ui-admin-vue3/pnpm-lock.yaml"
```

注意：这里仍是**旧目录名**（`agent-sys`、`yudao-ui-admin-vue3`），而实际目录已经是 `agent-ai-web`、`agent-sys-web`。`test-catalog.json` 的 11 处 `workingDirectory` 同样有 6 处指向旧名。

`test-catalog-check.mjs` 第 113 行会 `existsSync` 校验工作目录，第 233 行校验路径前缀。**所以 `pnpm test:pr` 现在很可能是失败的**——这是重构后遗留的一致性问题，与是否上传无关，但上传前应该修掉，否则 CI 一开就是红的。

### 4.4 全栈 E2E 需要 6 个后端同时在场

`Ensure-FullstackEnvironment` 启动：

```
gateway(38080) system(38081) member(38085) miniapp(38088) platform(38083) mail-sender(38090)
```

外加 middleware：postgres、redis、minio、nacos、nacos-grpc、nacos-console、sidecar(39100)。

拆仓后这条链路无法在单个 PR 内闭合。

### 4.5 契约快照方向是后端 → 前端

`agent-hlw-web/packages/contracts/openapi/` 存后端 `GET /v3/api-docs` 快照，`tooling/contracts/generate.mjs` 生成 `src/generated/*.ts`，产物入仓、CI 校验 diff。

---

## 5. 方案对比

| 维度 | 单仓（推荐） | 拆仓（7 个自研仓库） |
|---|---|---|
| 跨工程质量门禁 | 现状可用 | 重写为 7 套 CI + 1 套跨仓编排 |
| 全栈 E2E | PR 门禁内闭环 | 降级为 nightly / 手工 |
| 变更影响分析 | `impact-map.json` 直接可用 | 需跨仓路径映射 |
| 契约同步 | 快照入仓即可 | 需建同步管道 |
| 设计文档代码证据校验 | `docs:check` 可用 | 大面积失效 |
| 独立发版 | tag 前缀 | 天然支持 |
| 目录级读权限 | **做不到** | 天然支持 |
| CI 耗时 | 单 job 跑全量（上限 45 min） | 各跑各的 |
| 克隆体积 | 需排除第三方镜像后才合理 | 按需 |

---

## 6. 拆分前的上传清单（历史）

### 6.1 阻断项

**① 处理 8 个嵌套 `.git`（实测清单）**

```
agent-cloud-mini/.git              → gitee.com/yudaocode/yudao-cloud-mini.git (master-jdk25)
agent-sys-web/.git                 → gitee.com/yudaocode/yudao-ui-admin-vue3.git (master)
example/yudao-cloud/.git           → gitee.com/zhijiantianya/yudao-cloud.git (master-jdk25)
example/ziwei-doushu/.git          → github.com/Renhuai123/ziwei-doushu.git (main)
example/mingyu/.git                → github.com/Brhiza/mingyu.git (main)
skills/horosa-skill/.git           → github.com/Horace-Maxwell/horosa-skill.git (main)
anthropics/skills/.git             → github.com/anthropics/skills (main)
webtest-orch/.git                  → github.com/CreatmanCEO/webtest-orch (main)
```

`agent-hlw-web`、`agent-miniapp`、`agent-platform`、`agent-ai-web`、`agent-mail-sender` **没有** `.git`。根目录也**没有** `.git`。

处理策略分两类：

- **`agent-cloud-mini`、`agent-sys-web`**：已确认不再同步上游，删除 `.git` 并入主仓。删除前确认 `LICENSE` 保留、README 中写明衍生关系（两者都是 yudao，Apache-2.0）。
- **`example/`、`skills/`、`anthropics/`、`webtest-orch`**：**不要并入主仓**，也不要删 `.git`（删了就没法 `git pull` 更新）。用根 `.gitignore` 排除整个目录，需要时各自独立更新。

不删的后果：`git add .` 把它们记成 gitlink（mode 160000），别人 clone 下来是 8 个空目录。

**② 根 `.gitignore`（必须包含第三方排除）**

```gitignore
# ===== 第三方上游镜像：不进主仓 =====
/example/
/skills/
/anthropics/
/webtest-orch/

# ===== 依赖与产物 =====
node_modules/
dist/
dist-e2e/
dist-ssr/
target/
build/
coverage/
.turbo/
*.tsbuildinfo
.unpackage/
sidecar/dist/
__pycache__/
*.pyc

# ===== 测试产物 =====
artifacts/test-runs/
test-results/
playwright-report/
blob-report/

# ===== 日志 =====
*.log
logs/

# ===== 敏感配置 =====
# ⚠️ application-local.yaml / application-local.yml 不排除
#    （services.conf 以 --spring.profiles.active=local 启动，是启动必需件）
.env.local
.env.*.local
scripts/.secrets/

# ===== 编辑器 =====
.idea/
.vscode/*
!.vscode/extensions.json
.DS_Store
Thumbs.db
```

注意 `/example/` 这类**必须带前导斜杠**——不带的话会匹配到任意层级的 `example` 目录。

**③ 修掉重构遗留的路径不一致**

上传前先跑一遍，否则 CI 开局就是红的：

```powershell
pnpm test:pr
```

已知会挂的点：

- `docs/testing/100-catalog/test-catalog.json`：6 处 `workingDirectory` 仍是 `agent-sys` / `yudao-ui-admin-vue3`
- `docs/testing/100-catalog/change-impact-config.json`：6 处同样是旧名
- `docs/design/20-surfaces/admin/admin-console.md`：5 处 `代码证据` 指向 `yudao-ui-admin-vue3/src/views`，`docs-check.mjs` 第 107 行会校验路径存在性

### 6.2 安全项

**⚠️ application-local.* 必须入仓，因此其中凭据会随仓库提交**

原先打算用 `.gitignore` 排除 `application-local.yaml`（8 个）与 `application-local.yml`（1 个），这个方案不可行：`scripts/services.conf` 中 gateway / system / member / miniapp / infra / im / pay / ai 全部以 `--spring.profiles.active=local` 启动，`agent-platform` 的 `application.yml` 也用 `spring.config.import` 自动加载 `application-local.yml`。排除后新克隆的仓库无法启动任何后端服务。

所以凭据治理不能靠 `.gitignore`，只能靠**脱敏**或**轮换**。入库前需处理：

| 文件 | 凭据 |
|---|---|
| `agent-platform/.../application-local.yml` | 通义千问 MaaS api-key `sk-ws-H.EEEEIRR...`、Redis 密码 `123456` |
| `agent-cloud-mini/**/application-local.yaml`（8 个） | PostgreSQL `postgres/postgres`、Redis `123456`、RabbitMQ `guest/guest` 与 `rabbit` |
| 同上 | 微信公众号 `app-id` / `secret`（明文见 agent-cloud-mini 对应 yaml） |
| 同上 | 钉钉 `client-secret i8E6iZyD...`、企业微信 `client-secret 1wTb7hYx...` |

两种处理方式：

1. **脱敏**（推荐）：把值改为 `${ENV_VAR:默认值}`，默认值保留本机可跑，真实值放环境变量。代价是要逐处改，且 `SKILLS_ROOT` 这类绝对路径也要一并检查。
2. **轮换**：私有仓接受现状，但把已暴露的教师号 secret、钉钉/企微 client-secret 和 LLM key 全部作废重建。LLM key 涉及费用，优先级最高。

**内网信息**

- `docs/记录.txt`：`10.1.6.35`、测试账号 `13800138000 / 1234`、`13800138001 / 5678`、`dev-user-mapping`
- `agent-miniapp/.env`：`VITE_API_BASE_URL=http://10.1.6.35:38080`
- `agent-sys-web/.env.*`：4 个环境文件

私有仓风险可控，但建议把 `docs/记录.txt` 移出仓库或加入 `.gitignore`——它是随手记的笔记，不是文档。

**`scripts/.secrets/`（已正确排除）**

4 个 `.bin`：`mfa-encryption-key.bin`、`bff-encryption-key.bin`、`alert-webhook-secret.bin`、`mail-sender-shared-secret.bin`。目录内 `.gitignore` 是 `*` + `!.gitignore`，根 `.gitignore` 再加一道 `scripts/.secrets/`，双保险。

**`scripts/__pycache__/`**：有 `.pyc` 文件，应排除。

### 6.3 体积项

- 78 张案例图（`docs/奇门案例/` 53、`docs/大六壬/` 15、`docs/奇门/` 10）含真实出生信息
- `scripts/_voice-sample.webm`、`scripts/_sample.webm`
- `docs/前端提示词/` 是源码快照（约 30 个 ts 文件），与 `agent-miniapp/utils` 重复

建议：案例图保留（回归测试需要），但确认 `docs/_qm_work/cases.jsonl` 已覆盖结构化数据；`docs/前端提示词/` 考虑删除，它是历史快照，与真实源码不同步反而误导。

---

## 7. “独立发版与权限”在单仓的实现（历史）

| 需求 | 单仓做法 |
|---|---|
| 独立版本号 | tag 前缀：`platform-v1.2.0`、`hlw-web-v1.2.0`、`mail-sender-v1.0.1` |
| 独立触发 | workflow `on.push.paths: ['agent-hlw-web/**']` |
| 独立评审 | `CODEOWNERS` 按目录指定 |
| 部署审批 | GitHub Environments + required reviewers |
| 独立 CI 时长 | 拆 job，用 `paths` 过滤避免每次跑全量 |

**单仓做不到的：目录级读权限。** GitHub 私有仓的读权限粒度是整个仓库。`CODEOWNERS` 管"谁必须审"，不管"谁能看"。

- 若"权限"指**谁能改、谁能发、谁来审** → 单仓够用
- 若指**A 团队无权读取 B 团队源码** → 必须拆仓

---

## 8. 拆分前的落地步骤（历史）

```powershell
cd F:\Workspaces\58部门ai\agent-model

# 1. 删除两个自研工程的嵌套 .git（先确认 LICENSE 保留）
Remove-Item -Recurse -Force .\agent-cloud-mini\.git
Remove-Item -Recurse -Force .\agent-sys-web\.git

# 2. 第三方镜像的 .git 保持不动，靠根 .gitignore 排除

# 3. 创建根 .gitignore（见 5.1②）

# 4. 先修路径不一致，跑通门禁
pnpm test:pr

# 5. 初始化
git init
git branch -M main
git add -A

# 6. 验证排除生效（这四条都应该没有输出）
git ls-files | Select-String -Pattern '^example/|^skills/horosa-skill/|^anthropics/|^webtest-orch/'
git ls-files | Select-String -Pattern '\.secrets/|node_modules/|/target/|__pycache__'
git ls-files | Select-String -Pattern '\.env\.local$'
git count-objects -vH

# 6b. 确认启动必需的 yaml 确实在仓库里（这几条应该有输出）
git ls-files | Select-String -Pattern 'application-local\.ya?ml'

# 7. 提交并推送
git commit -m "chore: 初始导入 agent-model 单仓"
git remote add origin git@github.com:<org>/agent-model.git
git push -u origin main
```

第 6 步是**关键验证点**——前三条命令如果有输出，说明 `.gitignore` 没生效，不要继续。第 6b 步反过来：`application-local.yaml` 必须出现在结果里，**没有输出就说明排错了，系统起不来**。

---

## 8. 什么情况下应该改选拆仓

1. **硬性目录级读权限**（外包只能看 `agent-hlw-web`）
2. **某个工程要开源或对外交付**——尤其注意 `skills/horosa-skill` 是 AGPL-3.0，若将来要交付，必须提前隔离
3. **团队 > 15 人且分工彻底固定**，单 PR 45 分钟成为瓶颈
4. **发版频率相差一个数量级**（miniapp 每周 vs 后端每季度）

---

## 9. 与上一版的差异（为什么重做）

| 项 | 上一版 | 本版 |
|---|---|---|
| 工程数量 | 6 个 | **7 个自研** + 5 个第三方镜像 |
| `agent-sys` | 作为控制台 | 实际已改名 `agent-ai-web` |
| `yudao-ui-admin-vue3` | 作为管理后台 | 实际已改名 `agent-sys-web`（包名未改） |
| `agent-mail-sender` | **遗漏** | 独立 Java 21 进程，因 JDK 25 的 TLS 限制拆分 |
| `example/`、`skills/`、`anthropics/`、`webtest-orch` | **完全遗漏** | 5 个上游镜像，含 AGPL-3.0，必须排除 |
| 嵌套 `.git` | 2 个 | **8 个** |
| 路径一致性 | 未提及 | 重构遗留 6 处旧目录名，会导致 `test:pr` 失败 |
| `scripts/.secrets/` | 未提及 | 4 个密钥文件，已正确排除 |

---

## 10. 附带发现

**排盘引擎双份实现。** `agent-hlw-web/apps/pc/src/modules/{bazi,liuyao,qimen,ziwei,daliuren}/lib` 与 `agent-miniapp/utils/{bazi,liuyao,qimen,ziwei,daliuren}` 是同一套算法的两份实现。单仓内将来可以抽 `packages/divination-engine`；拆仓后需走私有 npm registry。

**`agent-mail-sender` 是个好设计，但需要文档化。** 它存在的唯一理由是 JDK 25 禁用了 `TLS_RSA_*` 而 126 邮箱的 SMTP 网关仍要求。这类"为了兼容性拆进程"的决定如果只写在代码注释里，半年后没人知道为什么它不能合并回 `agent-cloud-mini`。建议在 README 之外，再在 `docs/design/` 里留一条 ADR。

**`webtest-orch` 与 `agent-hlw-web` 的 E2E 可能重复。** `webtest-orch` 是 Playwright 编排工具（MIT），而 `agent-hlw-web/apps/pc/e2e/` 已有完整全栈 E2E。如果 `webtest-orch` 只是试用，排除出主仓即可；如果打算用它替换现有 E2E，那是另一个议题。
