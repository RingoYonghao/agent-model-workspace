# 20-surfaces：用户界面与入口

`surfaces` 表示用户实际看到并操作的入口。它回答“页面在哪里、如何导航、有哪些状态和动作”，不重新定义底层业务规则。

本目录按使用界面拆分：

- [web](web/README.md)：PC 门户；
- [miniapp](miniapp/README.md)：微信小程序、H5 和 App 外壳；
- [admin](admin/README.md)：yudao 管理后台；
- [agent-console](agent-console/README.md)：agent-ai-web 平台控制台。

页面文档应引用：

- 领域规则；
- 横切能力；
- API/数据契约。

页面文档不得复制完整领域算法，否则代码变更时会出现两份不同事实。
