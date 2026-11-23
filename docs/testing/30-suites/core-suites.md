# 核心测试套件

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-10  
> 关联需求：全部 P0/P1  
> 代码证据：各套件对应自动化目录  
> 测试映射：本文件即套件地图

## 1. 套件目录

| 套件 | 覆盖 | 最低门禁 |
|---|---|---|
| auth-tenant | 登录、Cookie、Token、租户、角色 | Merge |
| menu-permission | 菜单、权限、渠道、上下架 | Merge |
| divination | 五门输入、口径和盘面 | PR/Nightly |
| ai-sse | session、sections、SSE、降级、精读 | Merge/Nightly |
| archive-export | 草稿、保存、历史、ZIP/XLSX/PDF | Merge/Nightly |
| web | PC 页面、登录续跑、多标签、记录 | PR/Merge |
| miniapp | 小程序/H5、登录续跑、storage | Nightly |
| admin-agent-platform | 管理后台和 Agent 控制台 | Nightly |

## 2. 核心链路

### Suite-AUTH

- admin/member 登录；
- 双 Cookie；
- 请求租户；
- 待分配会员；
- Token 过期和撤销。
- 匿名会员默认关闭、旧匿名会话清理、显式开启后的恢复；
- 预览身份普通构建默认关闭、E2E 构建显式启用。
- 同一 Host 的管理端、会员端双渠道；
- 管理/会员 BFF 按入口选择对应 `channelType`；
- 会员邮箱/短信验证码不得被管理端渠道错误拦截；
- 真实浏览器 Host 解析和 `tenantResolution=HOST`。

### Suite-AI

- session 创建；
- JSON 错误；
- SSE 正常、中断和取消；
- 无正文降级；
- 已出正文不降级；
- 刷新不重跑；
- 精读。

### Suite-ARCHIVE

- 草稿幂等；
- 保存；
- AI 历史；
- 回看；
- 分组和标签；
- ZIP/XLSX/PDF；
- 过期产物。

### Suite-DIVINATION

- 五门冒烟；
- 输入口径；
- golden/parity；
- 档案保存和回看；
- AI 共用链路。

## 3. 套件执行规则

- 核心套件不使用预览身份作为唯一证据；
- 匿名会员与预览身份默认按关闭状态测试，恢复能力使用独立环境开关；
- 失败默认不重试；
- Trace 必须保留；
- AI 使用确定性 fake provider；
- Nightly 增加真实模型冒烟；
- 测试数据结束后清理。

## 4. 必测矩阵

| 领域 | 最低覆盖 |
|---|---|
| 登录与身份 | 密码、验证码、邮箱、第三方、刷新、退出、改密撤销 |
| 租户与权限 | admin/member 隔离、Host 解析、待分配、角色菜单 |
| 访问渠道 | 同 Host 双类型、各类型登录方式、渠道切换、Host 未匹配、BFF 入口与渠道类型矩阵 |
| 菜单 | 正常、空树、`children:null`、隐藏、排序和上下架 |
| 五门 | 输入口径、排盘、golden/parity、档案回看、AI 共用链路 |
| AI | session、sections、THINKING、TEXT、DONE、ERROR、停止、断流、降级、精读 |
| 档案 | 草稿、保存、分组、标签、历史解读、分页、删除 |
| 导出 | Word、PDF、ZIP、XLSX、产物复用、越权和过期 |
| Web | 登录续跑、多标签隔离、记录中心、响应式 |
| 小程序/H5 | 菜单、登录续跑、storage、构建和关键页面 |
| 管理与平台 | 菜单、租户、会员、安全、档案、Agent/模型/技能配置 |

## 5. 用例设计模板

每个 P0/P1 用例至少记录：

```text
ID
优先级
关联需求/缺陷
前置身份、租户和渠道
前置数据
操作步骤
期望结果
错误恢复
自动化位置
证据要求
```

用例描述业务事实，不写“调用某方法成功”。如果多个需求由同一用户任务覆盖，可以在追踪矩阵中使用需求范围，但必须明确该测试真正断言了哪些行为。
