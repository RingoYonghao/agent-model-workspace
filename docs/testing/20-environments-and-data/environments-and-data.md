# 测试环境与数据规范

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-11  
> 关联需求：环境与测试数据  
> 代码证据：`scripts/services.conf`、`env.md`  
> 测试映射：全部环境测试

## 1. 环境

| 环境 | 用途 | 数据 |
|---|---|---|
| local | 单人和开发联调 | 个人可重建数据 |
| CI | 自动测试 | 每次创建、清理 |
| staging | 发布候选验证 | 固定 QA 数据集 |
| production | 真实用户 | 仅受控 QA 冒烟 |

staging 应尽量与生产保持：

- 相同网关和 BFF；
- 相同 Cookie/CSRF/Token 策略；
- 相同租户解析；
- PostgreSQL 和 Redis；
- MinIO；
- SSE 和非缓冲代理。

## 2. QA 身份

- 平台管理员；
- 租户 A 管理员；
- 租户 B 管理员；
- 租户 A 会员；
- 租户 B 会员；
- 待分配会员；
- 禁用会员；
- 无菜单权限会员。

账号密码由 CI Secret 注入。本地默认使用 `scripts/quality/e2e-data.ps1` 中的 QA
凭据，并可通过 `E2E_QA_PASSWORD`、`E2E_QA_LOGIN_NAME` 等环境变量覆盖。

匿名会员已暂停，不创建默认 QA 匿名身份。只有在独立恢复验证中临时设置
`MEMBER_ANONYMOUS_ENABLED=true`，测试后立即恢复为 `false`，并清理本次生成的匿名账号、Token 和档案。

预览身份只在 `.env.e2e` 的显式构建中启用；staging、生产和其他本地开发均使用真实登录身份。

## 3. Fixture 分类

| 类型 | 作用 | 是否提交 |
|---|---|---|
| API fixture | 固定请求/响应结构 | 是 |
| 菜单 fixture | null、空树、授权和隐藏场景 | 是 |
| AI SSE fixture | 正常、错误、中断、取消 | 是 |
| 排盘 golden | 固定输入和期望盘面 | 是 |
| seed 数据 | 初始化租户和账号 | 脚本提交，秘密不提交 |
| 运行数据库 | 某次测试真实状态 | 否 |
| 浏览器 Cookie | 某次登录状态 | 否 |
| MinIO artifact | 临时导出文件 | 否，按需保留报告 |

## 4. 数据隔离

- 使用专用 test tenant；
- 档案名称使用 `QA-`；
- 数据标签使用测试前缀；
- 每个用例自建前置条件；
- 不依赖上一个用例留下的记录；
- 测试结束清理业务数据和对象存储。

当前全栈 E2E fixture 使用：

- 租户：`qa_tenant_a_001`、`qa_tenant_b_001`；
- 测试 Host：`e2e-auth.hlw.test`、`e2e-tenant-b.hlw.test`，不修改系统 hosts；
- 会员：两个租户下各自独立的 `member_user`，共享同一个 `member_account`；
- 创建与清理：`scripts/quality/e2e-data.ps1`；
- 默认只允许在本地或隔离环境运行，清理步骤为必选门禁。

fixture 使用固定 ID 便于重复初始化，因此脚本会同时删除该租户相关的
`user_role_ids`、`role` 和 `menu_role_ids` Redis 缓存。否则上一轮的旧角色或
空权限会被继续使用，出现“数据库已经授权、接口仍返回 403”的假故障。
本机 Redis 认证密码可由 `E2E_REDIS_PASSWORD` 覆盖；未设置时使用
`application-local.yaml` 对应的开发环境默认值。

当前 fixture 会写入真实 PostgreSQL，后续业务请求经过真实网关、BFF、会员服务、
Redis 会话和 MinIO 配置。PR 门禁不连接这些基础设施；Merge/Nightly 使用当前开发机
上的隔离 QA 租户，并在结束时删除 QA 数据。

### 4.1 真实 Host 测试

真实 Host 测试不能要求测试人员或 CI Runner 修改 Windows `hosts`、`/etc/hosts`、
公司 DNS 或公网 DNS。当前实现如下：

1. 使用专用测试域名，例如 `e2e-auth.hlw.test`、`e2e-tenant-b.hlw.test`。
2. Chromium/Edge 通过 `--host-resolver-rules=MAP *.hlw.test 127.0.0.1` 将测试域名
   映射到本机，浏览器发出的 HTTP `Host` 仍是真实测试域名。
3. Vite 开发代理保持 `changeOrigin=false`，网关继续接收浏览器原始 Host。
4. fixture 创建专用测试租户和两条独立渠道：
   - `ADMIN_WEB_HOST + e2e-auth.hlw.test`
   - `MEMBER_WEB_HOST + e2e-auth.hlw.test`
5. 测试必须通过浏览器页面内的 `fetch` 发起接口请求。Playwright
   `APIRequestContext` 使用 Node DNS，不会走浏览器 DNS 映射，因此不能作为真实 Host
   的完整证据。

示例：

```ts
await page.goto('http://e2e-auth.hlw.test:3100/home')
const result = await page.evaluate(() =>
  fetch('/admin-api/system/tenant-channel/resolve-host?channelType=MEMBER_WEB_HOST')
    .then((response) => response.json()),
)
```

禁止把 `X-Forwarded-Host` 伪装作为唯一 Host 验收证据。该头可以用于网关定向集成测试，
但全栈 E2E 必须至少有一条浏览器真实 Host 链路。

## 5. 环境快照

每次测试记录：

- Commit；
- 前后端制品版本；
- 数据库迁移版本；
- 配置哈希；
- 目标租户；
- 浏览器、Node、JDK 和 Maven 版本；
- 执行时间。
