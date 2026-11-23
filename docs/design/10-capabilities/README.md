# 10-capabilities：横切功能能力

`capabilities` 表示多个页面共享的业务能力。它回答“这项能力在所有端如何一致工作”，不是某个页面的布局。

本目录只放：

- 身份、认证、租户和权限；
- 菜单、渠道和功能上下架；
- AI 会话和 SSE；
- 档案生命周期和导出；
- 偏好同步。

不放：

- 某一门的排盘算法；
- 某个页面独有按钮的位置；
- 环境启动命令；
- 测试报告。

当前文件：

- [identity-auth-tenant-permissions.md](identity-auth-tenant-permissions.md)
- [ai-insight-sse.md](ai-insight-sse.md)
- [archive-export.md](archive-export.md)

新增能力前，先确认它不是单一领域规则或单一客户端页面行为。
