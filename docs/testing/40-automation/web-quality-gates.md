# Web 生产制品与质量门禁

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-22  
> 关联需求：WEB-001、WEB-TAB-001、AUTH-030  
> 代码证据：`agent-hlw-web/apps/pc/playwright.fullstack-prod.config.ts`、`agent-hlw-web/apps/pc/playwright.quality.config.ts`、`agent-hlw-web/apps/pc/e2e/runtime-guard.ts`、`scripts/quality/inventory.mjs`  
> 测试映射：`docs/testing/100-catalog/test-catalog.json`

## 1. 生产制品全栈 E2E

`playwright.fullstack-prod.config.ts` 使用 `vite build` 的 `dist`，由独立端口 3103
的 `vite preview` 提供静态页面，并通过与开发服务器相同的代理进入真实网关、BFF、
数据库和对象存储。

该配置与开发服务器全栈 E2E 分离：

- 不复用 3100 dev server；
- 不把 preview E2E 的错误构建当成生产构建；
- 真实 Host 继续通过浏览器 DNS 映射；
- 数据仍由 QA seed/cleanup 管理。

Nightly 步骤：

```text
fullstack-e2e-production
```

## 2. 统一运行守卫

`e2e/runtime-guard.ts` 对页面自动检查：

- `pageerror`；
- `console.error`；
- 非预期 `requestfailed`；
- HTTP 5xx。

预览 E2E 的 `preview-test.ts` 以 auto fixture 安装守卫，因此 51 个页面用例无需逐个
重复接线。全栈 E2E 继续使用同一个共享守卫。

请求顺序通过：

```ts
await runtime.expectRequestOrder([
  { method: 'GET', url: '/app-api/miniapp/archive/page' },
  { method: 'PUT', url: '/app-api/miniapp/archive/favorite' },
])
```

顺序断言用于表达业务协议，不替代页面结果和数据库断言。

## 3. 路由、API 与菜单清单

```powershell
pnpm quality:inventory -- --check
```

生成：

```text
artifacts/test-inventory/inventory.json
artifacts/test-inventory/inventory.md
```

清单包括：

- 前端 manifest 和 router 路由；
- 前端 API 字符串；
- Spring Controller 路径；
- manifest 中的菜单码、模块和路由。

检查会阻断：

- 代码发现但测试目录未登记的路由；
- 测试目录声明了、代码中却找不到的 API；
- 未发现任何前端菜单码。

代码中发现但目录尚未声明的新 API 会进入报告缺口，用于人工确认，不会自动伪造覆盖。

## 4. 模块选择

```powershell
pwsh -NoProfile -File scripts/quality/test-feature.ps1 -Module bazi -PlanOnly
```

模块有同名 `<module>.core` 功能时优先只选该功能；没有同名功能时，按 manifest
声明的路由寻找对应功能。例如 `account` 会映射到档案与账户支撑功能。

完整的目标选择、快速测试、后端专项和人工场景命令见
[按模块或功能定向测试](automation-rules.md#按模块或功能定向测试)。

## 5. 视觉、无障碍和稳定性

Nightly 步骤：

```text
hlw-web-quality-e2e
```

包含：

- 首页桌面、首页手机、八字桌面视觉基线；
- `/home`、`/login`、`/bazi` 的 axe WCAG A/AA 扫描；
- 默认 60 秒的持续页面切换和周期性刷新测试；可通过
  `E2E_SOAK_SECONDS` 调整为更长时长。

更新视觉基线：

```powershell
pnpm --filter @hlw/pc e2e:quality:update
```

正常校验：

```powershell
pnpm --filter @hlw/pc e2e:quality
```

视觉快照按 Windows + Edge/Chromium 平台生成。跨操作系统字体差异较大，不得直接用
不同平台的新截图覆盖基线；确需跨平台时，应为平台分别维护基线。

**文件名后缀跟着 Playwright 项目名走**，不是「运行浏览器」。项目叫 `quality-chromium`，
基线就是 `home-desktop-quality-chromium-win32.png`；项目改名后旧文件不会被删除，
会静默变成死基线 —— 2026-11-22 就清掉了三对（`chromium` 后缀那批，是项目改名前的遗留）。
改 `playwright.*.config.ts` 的 `name` 时，必须同时 `git mv` 基线文件。

## 6. 门禁边界

- 视觉快照只能证明当前平台关键页面像素稳定；
- **覆盖范围目前只有 3 个用例**（`/home` 1440×900、`/bazi` 1440×900、`/home` 390×844），
  不是全站回归；新增关键页面时补用例，而不是指望现有快照发现别处的问题；
- axe 自动扫描不能代替键盘、读屏和人工任务测试；
- 默认 60 秒 soak 面向 Nightly 时间预算，正式发布前可按需设置小时级时长；
- API 清单不是 OpenAPI 全量规范；
- 生产制品 E2E 不能代替真实发布环境的只读冒烟。
