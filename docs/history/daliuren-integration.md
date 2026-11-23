大六壬模块集成与契约测试说明

1. 目标

- 明确前端/后端/agent-platform 三方的接口契约，保证变更可控、回滚可执行。
- 在 PR/CI 级别保障契约一致性（Pact）与功能回归（单元/集成/E2E）。

2. 开发流程（Mock-first）

- Step 1: 在 `docs/api/daliuren.openapi.yaml` 中补全接口（OpenAPI），提交 PR。
- Step 2: 在 PR 环境自动启动 mock server（prism）并运行前端 pact consumer tests 与部分 Playwright 快照。
- Step 3: 后端实现 provider 接口并运行 pact provider tests；若不匹配则修正契约或实现。
- Step 4: 合并到 main 后触发流水线：部署 stage（灰度 %）→ 运行 E2E + 性能测试 → 若通过放大灰度。

3. CI 配置（示例）

- 前端 PR 步骤：
  - 安装依赖
  - 启动 mock server: prism mock docs/api/daliuren.openapi.yaml
  - 运行 pact consumer tests
  - 运行 Playwright 快照（关键视图）

- 后端 PR 步骤：
  - 安装依赖
  - 运行单元测试
  - 运行 pact provider tests（验证与 consumer 的 pact）
  - 运行 `_dlr_app*_verify.py` 脚本（作为集成验收用例），输出 junit.xml

- 主干流水线（merge → stage）:
  - 部署到 stage（灰度）
  - 运行 E2E（Playwright）+ 性能测试
  - 若通过则自动放大灰度至 prod

4. 监控与告警

- 首 24 小时：P95 延迟、错误率、降级次数均纳入高灵敏度监控（阈值由运维配置）。
- 若触发回归红线（如三传一致性下降、coverage 缺口），自动回滚并通知 owner（邮件/企业微信/issue）。

5. 交付物

- docs/api/daliuren.openapi.yaml
- docs/history/daliuren-integration.md
- docs/daliuren-ci-reports/（CI 运行输出归档）


如需我即刻在仓库内创建 Pact 测试模版、CI workflow 示例（GitHub Actions）以及 PR 环境的 mock 启动脚本，我可以继续实现（将生成 .github/workflows/daliuren-ci.yml，pact/pacts/consumer-provider.json 示例与 scripts/ci_mock_start.sh）。