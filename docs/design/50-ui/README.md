# 50-ui：前端界面设计规范

`ui` 表示「界面做成什么样算合格」。它回答视觉、排版、状态、无障碍和交互的通用约束，不回答某个页面有哪些功能。

本目录按约束的性质拆分：

- [ui-design-spec.md](ui-design-spec.md)：令牌分层、排版、对比度、状态、无障碍、禁止项、现状基线与落地顺序。
  第 11 节是实测基线与守卫清单（数字由 `pnpm quality:ui-stats` 生成），第 11.4/11.5 节记录 PC 主题的色相覆盖缺口与新增主题的改动面；
  第 13 节是新前端的接入清单，第 14 节是布局与视觉的分层判定（像素 / 几何 / 合理 / 好看），第 15 节划清这套体系的能力边界。

## 与相邻目录的分工

| 想了解 | 看哪 |
|---|---|
| 这个页面有哪些功能、怎么导航 | [../20-surfaces](../20-surfaces/README.md) |
| 排盘结果的数据结构 | [../30-domains](../30-domains/README.md) |
| 接口字段与错误码 | [../40-contracts](../40-contracts/README.md) |
| 界面应该长什么样、什么算合格 | 本目录 |

**冲突时的判定**：页面结构与交互流程听 `20-surfaces`；视觉约束、状态覆盖、无障碍要求听本目录。两者不重叠，不复制。

## 为什么不放 DESIGN.md 文件

Google 的 DESIGN.md 格式面向「从零生成 UI」的场景：一份 Markdown 同时承载令牌和设计说明，交给 AI 读取。

本项目的令牌真源是代码（`agent-miniapp/src/theme/tokens.ts` 的 18 套皮肤、`agent-hlw-web/apps/pc/src/ui/styles/theme.css` 的 387 个变量），已有 `check-theme.mjs` 守着。再加一份 Markdown 令牌副本会产生第三处真源，与 [../README.md](../README.md) 第 2 节的权威顺序冲突。

本目录因此只规定**怎么用令牌**，不复制令牌值。

## 不在此目录定义

- 具体页面布局与信息架构；
- 组件 API 与 props；
- 设计稿与视觉评审记录；
- 第三方 UI 库（Element Plus、uni-app）自身的文档。
