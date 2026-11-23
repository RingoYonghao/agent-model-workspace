# 2026-11-11 邮件/短信模板业务用途路由验证

> 文档状态：current  
> 责任域：身份与安全  
> 最后核对：2026-11-11  
> 关联需求：租户模板优先、平台同用途兜底
> 代码证据：`AuthEmailCodeService`、`MailTemplateServiceImpl`、`SmsTemplateServiceImpl`、`template_usage_type_20261111.sql`  
> 测试映射：AUTH-063（单元：AuthEmailCodeServiceTest、SmsCodeServiceImplTest、TenantScopedMailConfigTest、TenantScopedSmsConfigTest、TenantValidationTest；真实发送见本文第 4 节）

## 1. 目标

验证验证码发送不再依赖固定模板编码，而是按以下顺序解析：

```text
当前租户 + 业务用途
→ 平台共享 + 同一业务用途
```

固定用途包括：

- 邮件：`AUTH_EMAIL_CODE`
- 短信：`AUTH_SMS_CODE`

## 2. 数据迁移结果

| 数据 | 结果 |
|---|---|
| 租户 `123` 邮件模板 `14` | `usage_type=AUTH_EMAIL_CODE` |
| 平台邮件模板 `mail_template_default` | `usage_type=AUTH_EMAIL_CODE` |
| 平台短信模板 `sms_template_default` | `usage_type=AUTH_SMS_CODE` |
| 163 邮箱账号 `1` | `tenant_id=123` |

数据库已增加唯一约束：

- 每个租户每个固定用途最多一个邮件/短信模板；
- 平台共享每个固定用途最多一个邮件/短信模板；
- `GENERAL` 用途允许多个普通模板。

迁移脚本：

- `agent-cloud-mini/sql/postgresql/template_usage_type_20261111.sql`

## 3. 自动化验证

执行：

```text
mvn -pl yudao-module-system/yudao-module-system-server -am
    -Dtest=AuthEmailCodeServiceTest,SmsCodeServiceImplTest,
          TenantScopedMailConfigTest,TenantScopedSmsConfigTest,
          TenantValidationTest
    -Dsurefire.failIfNoSpecifiedTests=false test
```

结果：

```text
Tests run: 39, Failures: 0, Errors: 0, Skipped: 0
BUILD SUCCESS
```

前端同时通过：

- TypeScript 检查；
- ESLint；
- Prettier。

数据库约束测试确认：同一租户写入第二个 `AUTH_EMAIL_CODE` 模板会被唯一索引拒绝，且无测试数据残留。

## 4. 真实发送验证

租户 `123` 调用邮箱验证码发送接口，接口返回：

```json
{"code":0,"data":true,"msg":""}
```

最新 `system_mail_log`：

| 字段 | 值 |
|---|---|
| `tenant_id` | `123` |
| `template_id` | `14` |
| `template_code` | `yunshu-login-email-code` |
| `mail_account_id` | `1` |
| `from_mail` | `gdkj202601@163.com` |
| `send_status` | `10`（成功） |

这证明系统使用：

```text
租户 123 + AUTH_EMAIL_CODE
→ 模板 14
→ 同租户邮箱账号 1
→ gdkj202601@163.com
```

没有继续回退到平台 `gdkj2026@126.com`。

## 5. TLS 问题与处理

163 SMTP 使用 TecSign 私有根证书，Java 默认信任库无法建立完整证书链。  
本地发送器通过精确主机白名单放行：

```text
MAIL_SENDER_TRUSTED_CERT_HOSTS=smtp.126.com,smtp.163.com
```

该配置只信任指定 SMTP 主机，不使用全局 `trustAll`。修复后 163 真实发送状态为成功。

## 6. 验证码过期后的 BFF 错误处理

实测发现：验证码发送时间为 `00:51:28`，登录时间为 `00:59:29`，超过 300 秒有效期，
因此后端正确返回“邮箱验证码已过期”。

但 BFF 错误响应曾以 `text/plain` 返回 JSON，前端未解包信封，错误地继续恢复 CSRF，
随后显示“登录会话已失效”，覆盖了真实业务提示。

修复：

- BFF 认证接口统一声明 `application/json`；
- JSON 错误响应显式设置 `Content-Type: application/json`；
- 前端拒绝非对象的登录响应，禁止在业务失败后继续恢复 CSRF；
- 增加网关和前端回归测试。

验证结果：

```text
网关测试：5 项通过
@hlw/auth 测试：76 项通过
真实 BFF 业务错误响应：application/json
真实 Host 渠道 E2E：tenant-channel-auth.spec.ts 通过
确定性过期验证码 E2E：bff-auth-business-error.spec.ts 通过
```
