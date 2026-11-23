# 40-contracts：接口与数据契约

`contracts` 表示前后端、服务和数据库之间必须共同遵守的结构。

本目录回答：

- 有哪些 API；
- 请求和响应的 envelope 是什么；
- 哪些字段是必填；
- 空值、错误码和 Content-Type 如何定义；
- 核心表有哪些字段和关系；
- 幂等和逻辑删除规则。

当前文件：

- [data-and-api.md](data-and-api.md)：核心表、API 索引和通用契约。
- [database-relationships.md](database-relationships.md)：两个数据库的业务表关系、关联字段、跨库链路、全表目录与孤儿数据巡检。

不在此目录定义：

- 界面交互；
- 领域算法；
- 发布流程；
- 用户旅程背景。

接口或表字段变化时，先更新本目录，再更新功能设计和自动化测试。
