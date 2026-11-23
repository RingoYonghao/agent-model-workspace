# 测试追踪矩阵

> 文档状态：current  
> 责任域：测试/发布/运维  
> 最后核对：2026-11-22  
> 关联需求：全部  
> 代码证据：`docs/design` 中全部需求 ID  
> 测试映射：本文件即需求到测试的权威映射

**覆盖范围**：本矩阵收录**有独立回归价值**的需求，不是 `docs/design` 全部编号的镜像。
截至 2026-11-22，设计文档定义 348 个编号，本矩阵覆盖 137 个；未覆盖的多是已由实现天然满足、
不必单独回归的细分约束，或尚未开工的界面缺口。

`pnpm docs:check` 会把未覆盖项汇总成一条警告 —— **新增需求后请补矩阵，或确认它确实不需要独立回归**。
此前没有这条反向检查（只查「矩阵引用的 ID 存在」），六成编号从未进矩阵也无人发现。

## 1. 目的

将当前功能设计映射到已有测试和建议新增测试，防止“文档有设计但没有验证”。

状态：

- `已有`：当前仓库已有相关覆盖；
- `部分`：有单层测试，但缺真实链路；
- `缺失`：需要新增；
- `人工`：必须人工或环境验证。

## 2. 核心矩阵

| 需求 ID | 验收行为 | 当前覆盖 | 证据/建议位置 |
|---|---|---|---|
| PRD-001 | 菜单、manifest、部署开关取交集 | 已有/部分 | `module-registry.spec.ts` |
| PRD-006 | 同一模块在 PC/小程序/菜单使用规范 code | 已有/部分 | `manifests.spec.ts` + 运行库核对；小端到端菜单回归待补 |
| PRD-003 | 下架显示未开通而非 404 | 部分 | PC routing E2E |
| PRD-005 | 历史门类名称稳定 | 部分 | registry tests + archive E2E |
| PRD-Q-003 | 小程序占位菜单可见并显示“建设中”，不产生路由/404 | 部分 | miniapp i18n check + H5/微信 UI 回归 |
| AUTH-001 | admin/member API 和 Cookie 分离 | 部分 | 新增全栈 auth E2E |
| AUTH-002 | 双身份 Cookie 共存 | 已有/部分 | `multi-tab-auth.spec.ts` |
| AUTH-000 | 匿名会员默认关闭、旧会话清理、显式恢复 | 缺失 | member auth 集成 + miniapp/H5 E2E |
| WEB-001 | 普通环境默认关闭预览身份，E2E 显式开启 | 已有/部分 | `env.spec.ts` + E2E 启动冒烟 |
| AUTH-012 | 登录后继续 AI 且不丢数据 | 已有 | `ai-login-resume.spec.ts` |
| AUTH-031 | 请求租户等于会话租户 | 部分 | 新增真实 BFF tenant E2E |
| AUTH-030 | Host 解析、未匹配 Host、同 Host 双渠道 | 部分 | `BffAuthControllerTest` + `tenant-channel-auth.spec.ts`；真实 `*.hlw.test` Host 待补 |
| AUTH-032 | 管理/会员 BFF 分别使用 `ADMIN_WEB_HOST` / `MEMBER_WEB_HOST`，同 Host 双渠道不交叉授权 | 已有 | `BffAuthControllerTest` + `tenant-channel-auth.spec.ts` |
| AUTH-041/042 | 待分配会员权限 | 缺失 | gateway 集成 + E2E |
| AUTH-050/051 | 角色菜单 | 部分 | 管理后台/会员菜单集成 |
| AUTH-060 | CSRF、401、刷新单飞 | 已有/部分 | gateway/auth tests |
| AUTH-062 | 改密、停用撤销会话 | 部分 | security integration |
| WEB-002 | 菜单 null/空/未授权 | 已有/部分 | `module-registry.spec.ts` |
| WEB-HOME-002 | 频道卡随模块下架 | 部分 | manifest + E2E |
| WEB-LOGIN-003 | 点击 AI 后登录续跑 | 已有 | `ai-login-resume.spec.ts` |
| WEB-TAB-001/002 | 多标签盘面隔离 | 已有/部分 | `multi-tab-auth.spec.ts` + 盘面 E2E |
| WEB-RECORDS-001 | 排盘记录/我的档案 tab | 已有 | `account-records-merged.spec.ts` |
| WEB-RECORDS-004 | 批量 ZIP/XLSX | 部分 | API tests + full-stack export |
| DIV-010/011 | 五门路径和 path 覆盖 body | 已有/部分 | Pan controller tests |
| DIV-013/014 | cast envelope/null warnings | 部分 | `safe-value.spec`, pan API tests |
| DIV-020 | PC/小程序 golden/parity | 已有 | sidecar golden/parity |
| DIV-022 | 下架模块 cast/derive 拦截 | 部分 | PanModuleRegistry tests |
| BAZI-030/031 | 保存后回看使用快照 | 部分 | bazi archive/unit + E2E |
| BAZI-040/041 | 八字反查约束 | 已有 | pillar reverse tests/E2E |
| ZIWEI-003 | 流派口径 | 已有 | constants/derivation/horoscope tests |
| ZIWEI-021/022 | 运限派生不落库 | 已有/部分 | horoscope specs |
| LY-002/003 | 四种起卦和爻状态 | 已有/部分 | `liuyao/chart.spec.ts` |
| LY-030/031 | 历史与回看 | 部分 | full-stack history E2E |
| QM-010/011 | 奇门互斥归一化 | 已有 | `qimen/constants.spec.ts` |
| QM-020 | 九宫字段 | 部分 | sidecar golden + render E2E |
| DLR-005 | 大六壬流派 | 已有 | `daliuren/constants.spec.ts` |
| DLR-010–014 | 四课三传/天地盘 | 已有/部分 | golden/parity |
| AI-001/002 | admin/member AI 路由 | 已有/部分 | `skill-chat.spec.ts` + full-stack |
| AI-010–013 | session 和 owner | 已有 | controller owner + session tests |
| AI-030–033 | SSE 协议/错误 | 已有 | `skill-chat.spec.ts`, `chat-truncation.spec.ts` |
| AI-040–043 | 模型降级边界 | 已有 | `insight-chat.spec.ts` |
| AI-061 | 刷新不自动调用 | 已有 | `ai-refresh-no-rerun.spec.ts` |
| ARC-001–004 | 草稿、保存、上限 | 已有 | ArchiveService tests |
| ARC-010/011 | 草稿幂等和并发 | 已有 | lifecycle tests |
| ARC-030–032 | 标签/分组 | 已有/部分 | archive API tests |
| ARC-050–052 | AI 历史幂等和完整性 | 已有 | ArchiveServiceNoteTest |
| ARC-060–064 | 单份导出 | 已有 | document tests |
| ARC-070/071 | ZIP/管理导出 | 已有/部分 | export tests |
| ARC-080–082 | 会员/管理 XLSX 差异 | 部分 | ArchiveXlsxWriter tests |
| ARC-090–092 | 产物缓存/过期/越权 | 已有/部分 | DocumentArtifactServiceTest |
| DATA-100/101/102 | envelope、二进制、SSE | 部分 | `@hlw/http` tests + gateway tests |
| DATA-103 | 幂等 | 已有/部分 | service tests |
| UI-001/002 | 令牌三层、新增皮肤只改数据文件 | 部分 | `miniapp-theme`（硬编码色值守卫）；分层靠评审 |
| UI-004/005 | 品牌色不当正文色、品牌底文字用 `--app-on-brand` | 部分 | `miniapp-contrast` 间接覆盖；语义靠评审 |
| UI-011 | 盘面数字等宽对齐 | 缺失 | 五门结果页 `tabular-nums` 仅八字已有 |
| UI-020/021/022 | 正文/次要/弱化/按钮字对比度 | 已有 | `miniapp-contrast`（18 套皮肤 × 4 项，基线 11 项老债） |
| UI-024 | 深色主题声明 `color-scheme` | 部分 | PC 10/10 达标；小程序端 0，待补脚本 |
| UI-030/031/032/033/034 | 加载/空/错误/密集四态、破坏性确认、列表边界 | 部分 | `archive/index.vue` 为参考实现；无统一自动化 |
| UI-040 | 禁止禁用浏览器缩放 | 缺失 | `agent-miniapp/index.html` 当前违规 |
| UI-041/042/043 | 表单 label、图标按钮 aria、焦点可见 | 部分 | PC `accessibility.spec.ts`（axe，3 条路由）；小程序端 0 覆盖 |
| UI-044 | 尊重减少动效 | 部分 | PC 2 个组件有 `prefers-reduced-motion`（`chat-waiting`、`records`），其余动画未覆盖；小程序 0 |
| UI-045/046 | 禁止 `transition: all`、只动合成层属性 | 部分 | 小程序 0 违规；PC 2 处、运维后台 16 行 / 13 文件（均已排除 `.bak`） |
| UI-006/066 | 尺寸阶：新代码无半像素值，老代码不新增 | 已有 | `miniapp-scale`（小程序 131 处 / 22 文件，PC 279 处 / 56 文件，均入基线） |
| UI-060–065 | 装饰渐变、emoji 图标、彩虹图表、营销腔、全胶囊化 | 缺失 | 人工评审，见 ui-design-spec.md 第 10 节 |
| UI-070–075 | 新前端接入：令牌层、脚本注册、门禁、文档登记、首 PR 带基线 | 人工 | 接入清单逐项核对，见 ui-design-spec.md 第 13 节 |
| UI-080/086 | 像素快照、视觉决策与已批准截图 | 部分 | PC `visual.spec.ts`（3 个用例，nightly）；小程序 0 覆盖 |
| UI-081/082 | 几何断言九项、检测器自检 | 部分 | `miniapp-ziwei-layout`（PR 门禁，含 `--self-test`，41 次采样 0 问题）；其余四门与档案/聊天未推广 |
| UI-083 | 采样时机可重复（不等固定 sleep） | 已有 | `waitForStableChart`（等覆盖层消失 + 布局两帧稳定）；修前 96 条假阳性已清零 |
| UI-084 | 布局合理的可判定项（溢出/裁切/热区/对齐/断点） | 部分 | PC `auth-layout`、`channel-navigation`、`bazi-chart` 有；小程序仅紫微 |
| UI-085 | 渲染后对比度（非令牌值） | 部分 | `check-ziwei-layout.mjs` 边框对比度一处，未抽公共函数 |

## 3. 必补的全栈 E2E

现有 Playwright 大量覆盖 UI 和网络 Mock，不能替代真实网关。新增：

1. `admin-login-menu.fullstack.spec.ts`
2. `admin-ai.fullstack.spec.ts`
3. `member-ai-archive.fullstack.spec.ts`
4. `tenant-isolation.fullstack.spec.ts`
5. `pending-member.fullstack.spec.ts`
6. `archive-export.fullstack.spec.ts`
7. `five-modules-smoke.fullstack.spec.ts`
8. `token-expiry-recovery.fullstack.spec.ts`

## 4. 必补的集成测试

- 菜单 `children=null` 经网关后前端不白屏；
- HTTP 200 + code401 的前后端行为；
- admin AI 使用 admin Cookie；
- member AI 使用 member Cookie；
- 请求 tenant-id 与会话不一致；
- 角色套餐同步；
- 档案 SQL/唯一索引/逻辑删除；
- MinIO artifact 下载和过期；
- Refresh Token Family 重放。

## 5. 必补的单元测试

- 所有列表 API 的 null/非数组元素；
- 本地缓存版本和结构损坏；
- 登录渠道数组异常；
- SSE 预检 JSON 错误；
- 页面 widget 与模块上下架；
- 紫微日期格式；
- 奇门非法组合；
- 八字时区和回看优先级。

## 6. 发布证据

发布候选必须归档：

- 构建命令和结果；
- 测试命令和结果；
- Playwright Trace；
- 版本号和制品 SHA-256；
- 数据库迁移执行记录；
- staging P0 冒烟截图/日志；
- 实际 AI 请求 Trace ID；
- 回滚版本和演练结果。

## 7. 测试完成标准

- 所有 P0 行状态不为“缺失”；
- “部分”只能是已有 UI 测试且已有对应真实链路测试；
- 任何本轮缺陷都有回归位置；
- AI、档案和导出至少完成一次真实模型和真实 MinIO 验证；
- 测试失败不是通过增大重试次数掩盖。
