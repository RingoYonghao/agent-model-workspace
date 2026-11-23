# 20-environments-and-data：测试环境与数据

英文 `environments` 指测试环境，`data/fixtures` 指测试数据和固定样本。

本目录说明：

- local、CI、staging 和生产验证环境；
- QA 用户、租户、角色和渠道；
- 测试账号的语义；
- fixture、golden、seed 和 fake provider；
- 测试数据初始化、隔离和清理；
- 敏感信息处理规则。

`fixtures` 可以理解为“固定测试样本”，不是生产数据备份。例如：

- 登录响应 JSON；
- 菜单树样本；
- SSE 事件序列；
- 五门盘面 golden；
- 导出期望字段。

本目录不保存：

- 真实用户手机号；
- 真实出生信息；
- Token/Cookie；
- MFA Secret；
- 模型 API Key。

当前文件：

- [environments-and-data.md](environments-and-data.md)
- [fixtures/README.md](fixtures/README.md)：固定样本和测试数据文件的放置规则
