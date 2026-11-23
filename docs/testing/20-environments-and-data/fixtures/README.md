# fixtures：固定测试数据与样本

`fixtures` 指可重复使用的测试数据、固定样本和期望结果。它不是模拟生产数据，也不是测试运行后产生的记录。

本目录的 README 负责说明 fixture 的分类、来源、隐私和引用规则。实际 fixture 文件建议放在：

```text
tests/fixtures/
```

或与被测模块相邻的 `__fixtures__/` 目录。

典型内容：

- API 成功、业务失败和空响应样本；
- 菜单树、权限和渠道样本；
- 正常、错误、中断的 SSE 事件序列；
- 五门 golden 输入和期望盘面；
- 导出 XLSX 字段与 Sheet 样本；
- 测试账号构造参数。

不放在这里：

- 真实数据库导出；
- 真实用户出生信息；
- Token、Cookie、密码和 MFA Secret；
- 大型截图、视频和 Trace；
- 单次运行数据库。

新增 fixture 后，应在 `20-environments-and-data/environments-and-data.md` 和对应测试套件中登记用途。
