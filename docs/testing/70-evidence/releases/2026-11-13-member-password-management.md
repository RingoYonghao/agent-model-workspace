# 会员密码管理验证记录

> 文档状态：current
> 责任域：身份与安全  
> 最后核对：2026-11-13
> 关联需求：会员首次设置密码、登录后修改密码、忘记密码、运维端重置会员密码
> 代码证据：`agent-cloud-mini/yudao-module-member`、`agent-hlw-web/apps/pc`、`agent-sys-web/src/views/member/user`
> 测试映射：`MemberUserServiceImplTest`、`member-password-reset.spec.ts`
> 环境：本地开发环境，PostgreSQL、Redis、网关、系统服务、会员服务和 hlw-web

## 1. 实现边界

- 会员自助改密支持已绑定手机号或邮箱验证，验证码场景分别为短信 `3`、邮箱 `14`。
- 会员忘记密码支持手机号或邮箱，验证码场景分别为短信 `4`、邮箱 `13`。
- 运维端通过 `member:user:update-password` 权限调用
  `PUT /admin-api/member/user/reset-password`。
- 所有路径只更新当前租户的 `member_user_credential`，将
  `member_user.password_setup_status` 置为 `CONFIGURED`，递增
  `security_version` 并撤销当前租户会员 Token。
- 未绑定手机号和邮箱的会员不提供绕过验证的入口，明确提示联系管理员。

## 2. 自动化与服务验证

| 检查 | 结果 |
| --- | --- |
| `MemberUserServiceImplTest` | 10 项通过 |
| `@hlw/auth` | 78 项通过 |
| `@hlw/pc` | 288 项通过 |
| 小程序 13 种语言一致性 | 通过 |
| hlw-web 与认证包类型检查 | 通过 |
| 管理后台类型检查 | 通过 |
| 真实 Edge 登录页忘记密码入口 | 通过，无控制台运行错误 |
| 全栈 E2E `member-password-reset.spec.ts` | 通过 |

全栈 E2E 使用隔离 QA 租户和会员，验证结果：

```text
会员旧密码登录：成功
管理员重置会员密码：成功
重置前会员 Token：可用
重置后同一 Token：401
新密码重新登录：成功
预置邮箱验证码忘记密码：成功
忘记密码后的新密码登录：成功
```

数据库终态：

```text
password_setup_status = CONFIGURED
credential_type       = PASSWORD
security_version      = 1
password_changed_at   = 已更新
```

## 3. 测试基础设施修复

执行真实链路时发现并修复了两个会让测试结果失真的问题：

1. QA 初始化脚本仍引用已删除的 `system_users.dept_id`，导致全栈 fixture 无法创建。
2. 自动化测试声明“修复”后，实际运行并发现：
   - 会员 Jar 内打包了旧版安全 Starter，单测通过但运行期出现 `NoSuchMethodError`；
   - QA 管理员角色缺少会员密码重置权限；
   - 角色、权限和菜单 Redis 缓存会跨重复 seed 残留；
   - QA 会员角色缺少租户默认角色 `member_normal`。

对应修复包括完整依赖链 clean package、QA 角色菜单授权、租户级 Redis key 清理、
默认会员角色补齐，以及验证清理模式也会删除缓存。

## 4. 尚未自动化的真实外部能力

本次使用数据库预置的确定性邮箱验证码验证了忘记密码业务链路，没有使用真实短信或
真实个人邮箱收件。邮箱实际投递、租户邮箱账号选择与邮件到达仍需在用户明确参与下
执行受控人工场景；确定性协议和权限边界已由单测及全栈 E2E 覆盖。
