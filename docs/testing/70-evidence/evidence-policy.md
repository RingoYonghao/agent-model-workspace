# 测试证据保留政策

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-10  
> 关联需求：测试证据  
> 代码证据：CI 产物与 `docs/testing/70-evidence/releases`  
> 测试映射：所有发布候选证据

## 1. 进入 Git

- 测试代码；
- fixture；
- seed/reset 脚本；
- 发布验证摘要；
- 已知回归清单；
- 风险接受记录。

## 2. 进入 CI 或对象存储

- JUnit XML；
- Playwright Report；
- Trace；
- 截图和视频；
- 控制台和网络日志；
- coverage。

建议保留：

- 普通运行 30–90 天；
- Trace/截图 14–30 天；
- 发布候选摘要长期随版本；
- 生产事故复现按审计要求。

## 3. 证据元数据

每份报告应有：

- Commit；
- 制品版本和哈希；
- 环境；
- 执行时间；
- 套件和标签；
- 通过/失败数量；
- 失败 Trace；
- 使用的测试数据范围。

每次运行结束后由 `scripts/quality/test-run-index.ps1` 自动生成：

- `artifacts/test-runs/index.json`：供程序比较和后续自动化消费；
- `artifacts/test-runs/index.md`：供人工快速查看历史结果、失败步骤和耗时。

`artifacts/test-runs/` 是运行产物，不进入 Git。文档可以记录具体运行目录名作为
追溯信息，但不得把这些目录做成 Markdown 相对链接；需要长期保留的结论写入
`70-evidence/releases` 摘要，原始文件由 CI Artifact 或对象存储保存。

单次运行摘要和索引只记录测试事实。对全量测试中的系统性问题、修复方式和剩余风险，
另在 `70-evidence/releases` 中保存复盘摘要。

## 4. 脱敏

- 不保存 Cookie、Token 和密码；
- 不保存真实手机号和出生日期；
- 盘面只保留测试样本；
- 网络日志屏蔽 Authorization、Cookie 和 CSRF；
- AI 正文只保留用户允许的测试内容。
