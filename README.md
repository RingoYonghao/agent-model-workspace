# agent-model 集成仓库

本仓库承载 `agent-model` 的跨工程脚本、质量门禁、设计文档和测试证据。
业务工程是独立仓库，位于本仓库的上一级目录，不在本仓库内重复保存源码。

## 目录约定

本地推荐的目录结构：

```text
agent-model/
├─ agent-model-workspace/   本仓库：脚本、文档、CI、测试编排
├─ agent-platform/          独立业务仓库
├─ agent-cloud-mini/        独立业务仓库
├─ agent-hlw-web/           独立业务仓库
├─ agent-miniapp/           独立业务仓库
├─ agent-ai-web/            独立业务仓库
├─ agent-sys-web/           独立业务仓库
└─ agent-mail-sender/       独立业务仓库
```

脚本按以下方式解析路径：

- `WorkspaceRoot`：本仓库根目录。
- `RepoRoot`：本仓库的上一级目录，也就是业务仓库的共同父目录。

因此业务仓库可以独立提交、打标签和发版；本仓库只保存编排与文档，不把业务源码
复制进来。CI 会按照同样的布局检出各业务仓库。

## 快速开始

前提：业务仓库已经检出到本仓库的上一级，并安装好项目所需的 JDK、Maven、Node、
pnpm、PostgreSQL、Redis 等工具。具体版本和路径见 [env.md](env.md) 与
[AGENT.md](AGENT.md)。

```powershell
cd F:\Workspaces\58部门ai\agent-model\agent-model-workspace
pnpm install --frozen-lockfile
pnpm docs:check
.\scripts\agent.cmd status --no-health
```

常用命令：

```powershell
.\scripts\agent.cmd start platform
.\scripts\agent.cmd start frontend hlw-web
.\scripts\agent.cmd status backend
.\scripts\agent.cmd stop hlw-web
pnpm quality:catalog
pnpm quality:inventory -- --check
pnpm test:pr
```

`agent.cmd` 的完整用法见 [env.md](env.md)；各业务工程的构建和测试命令见
[AGENT.md](AGENT.md)。

## GitHub Actions

[verify.yml](.github/workflows/verify.yml) 不是单仓库 CI 的默认布局。它在检出
本仓库后，会将业务仓库检出到运行器的同级目录：

```text
$GITHUB_WORKSPACE/agent-model-workspace
$GITHUB_WORKSPACE/agent-platform
$GITHUB_WORKSPACE/agent-cloud-mini
...
```

这使 CI 与本地的 `WorkspaceRoot` / `RepoRoot` 约定一致。业务仓库的仓库名和默认
分支必须与工作流中的配置一致；如果仓库改名或改用其他分支，请同步修改
`.github/workflows/verify.yml`。

`pr` job 在 GitHub 托管的 Windows 运行器上执行文档、目录、类型、单元测试等
检查；依赖真实数据库、Redis、Nacos、服务进程或私密凭据的 `merge`/`nightly`
检查仍使用带 `agent-model` 标签的自托管 Windows 运行器。CI 不替代本地真实接口
和浏览器验证。

`verify.yml` 位于集成仓库，无法通过 `paths` 自动监听同级业务仓库的提交。需要
自动联动时，在业务仓库配置一个很小的通知工作流，向集成仓库发送
`business-repo-changed` 事件；模板见
[business-repository-dispatch.yml](docs/testing/40-automation/business-repository-dispatch.yml)。
发送方需要 `AGENT_MODEL_DISPATCH_TOKEN`，集成仓库需要 `CROSS_REPO_TOKEN`
（能读取全部业务仓库；如果目标仓库都是公开仓库，可退回 `GITHUB_TOKEN`）。
未配置通知时，仍可用本仓库的 `push`、定时任务和 `workflow_dispatch` 执行门禁。

## 证据与敏感文件

- `artifacts/test-runs/` 默认由 `.gitignore` 排除，作为 CI 上传的运行证据；
  需要长期保留的发布结论写在 `docs/testing/70-evidence/`。
- 文档中记录运行目录名时使用行内代码，不创建指向被排除产物的相对链接。
- `scripts/.secrets/` 被排除，任何 Token、密码、客户端密钥、私钥都不得提交。
- `scripts/.secrets/` 下的密钥需要在目标环境单独生成或配置，不能从仓库复制。
- 业务仓库各自的 `.gitignore` 仍然生效；本仓库的 `.gitignore` 只处理编排层的
  依赖、日志、测试产物和敏感文件。

## 文档入口

- [文档总入口](docs/README.md)
- [环境与目录说明](env.md)
- [Agent 工作规则](AGENT.md)
- [设计文档](docs/design/README.md)
- [测试与质量门禁](docs/testing/README.md)
- [权限与用户概念维护手册](用户权限安全维护手册.md)
- [历史文档归档](docs/history/README.md)
