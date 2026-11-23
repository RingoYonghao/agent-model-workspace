# 测试目录

本目录保存可机器校验的功能、页面动作和代码影响映射。

当前文件：

- `test-catalog.json`：功能、路由、API、数据表和 Playwright 标签；
- `action-catalog.json`：用户可执行动作及其测试标签；
- `impact-map.json`：代码路径到测试功能的映射；
- `manual-prerequisites.json`：需要人工提供邮箱、验证码、外部服务授权等前置条件。

检查命令：

```powershell
pnpm quality:catalog
```

新增或修改功能时，必须同步更新上述文件；目录检查失败时不能通过质量门禁。
