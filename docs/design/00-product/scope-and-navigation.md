# 产品范围与导航

> 文档状态：current  
> 责任域：产品与架构  
> 最后核对：2026-11-10  
> 关联需求：PRD  
> 代码证据：`agent-hlw-web/apps/pc/src/modules`、`agent-cloud-mini/sql/miniapp/system_menu_business_seed.sql`  
> 测试映射：`docs/testing/99-traceability/requirement-test-map.md`

## 1. 当前产品边界

当前 `hlw-web` 只建设海外版；国内版尚未创建。数据库中的 Web 根菜单
“互联网PC端-海外”准确表达了这一现状，不应去掉“海外”或将其解释为通用 Web 根节点。

### 1.1 已实现并能进入的 Web 术数频道

| 频道 | PC 路由 | 小程序路由 | 当前状态 |
|---|---|---|---|
| 八字 | `/bazi` | `/pages/bazi/index` | 可用 |
| 紫微斗数 | `/ziwei` | `/pages/ziwei/index` | 可用 |
| 六爻 | `/liuyao` | `/pages/liuyao/index` | 可用 |
| 奇门 | `/qimen` | `/pages/qimen/index` | 可用 |
| 大六壬 | `/daliuren` | `/pages/daliuren/index` | 可用 |

### 1.2 当前占位菜单

小程序菜单中存在但尚不具备完整业务页面的入口：

- 风水 `fengshui`
- 看相 `physiognomy`
- 择吉 `auspicious`
- 起名 `naming`

这些菜单的 `content_type=placeholder`。产品确认它们保持可见，用户选中后内容区统一显示
“建设中”（其他语言使用对应的本地化文案），不进入路由、不显示 404，也不能按可排盘功能测试。

### 1.3 当前没有证据支持的能力

以下能力在 PRD、旧规划或历史文档中可能出现，但当前代码没有完整实现承诺：

- 国内 Web 版本；当前只有海外版，国内版尚未创建；
- 支付、会员订阅和订单闭环；
- 风水、看相、择吉、起名的完整业务；
- 匿名用户直接保存正式档案；
- 管理员在 hlw-web 中保存会员档案或导出会员文档；
- 所有术数在微信小程序和 PC 端具有完全一致的页面数量。

是否保留这些规划由产品另行确认，不进入当前 P0。

### 1.4 当前暂停使用的身份能力

以下两项能力保留代码、数据结构、接口契约和后续恢复入口，但当前不向普通环境开放：

| 能力 | 当前状态 | 暂停后的用户行为 | 恢复方式 |
|---|---|---|---|
| 匿名会员 | 暂停 | 未登录用户仍可做纯前端排盘；保存档案、AI 解读等需要登录 | 仅测试/演示或产品重新评估后，显式设置 `MEMBER_ANONYMOUS_ENABLED=true` |
| 预览身份 | 暂停 | 普通开发、staging、生产都进入真实登录流程；不再自动获得前端全权限视图 | 仅在明确需要无后端 UI 调试或 Playwright E2E 时显式设置 `VITE_PREVIEW_IDENTITY_ENABLED=true` |

暂停不等于删除：

- 不删除匿名会员表字段、历史数据、设备指纹代码或游客转正逻辑；
- 不删除预览 Session 代码和页面中的预览标识；
- 不把“未登录计算排盘”误认为“匿名会员已启用”；
- 重新启用前必须重新执行身份、租户、数据归属、Token 撤销和回归测试。

## 2. 用户角色

| 角色 | 身份表 | 当前能力 |
|---|---|---|
| 平台管理员 | `system_users` | 运维后台、租户、菜单、会员、安全、档案管理 |
| 租户管理员 | `system_users` + tenant role | 管理本租户范围内用户、会员和配置 |
| 会员 | `member_account` + `member_user` | `member_account` 是全局会员身份；`member_user` 是会员在某租户下的会员关系，承载排盘、AI、档案、导出和个人偏好 |
| 匿名会员 | `member_user.member_kind=ANONYMOUS` | 能力保留、当前暂停；默认不再建立新的设备匿名身份 |
| 待分配会员 | `member_user.tenant_membership_status=PENDING_ASSIGNMENT` | 可排盘和临时 AI；不可持久化档案、导出或交易 |
| 未登录游客 | 无完整会员身份 | 可访问公开页面和公开菜单；受具体动作门禁控制 |
| 预览身份 | 前端本地 Session | 能力保留、当前暂停；仅显式 E2E 或无后端 UI 调试时开启 |

## 3. 当前导航结构

### 3.1 PC 门户

当前仅有的海外版 `web` 平台菜单：

```text
互联网PC端-海外 /
├─ 八字 /bazi
├─ 紫微斗数 /ziwei
├─ 六爻 /liuyao
├─ 奇门 /qimen
└─ 大六壬 /daliuren
```

门户固定页面：

- `/home`：首页，`alwaysAvailable=true`；
- `/account/profile`：账号；
- `/account/records`：我的记录，承载“排盘记录/我的档案”两种状态；
- `/account/favorites`：收藏；
- `/account/settings`：门户语境设置；
- `/settings`：后台语境设置；
- `/login`：登录页。

### 3.2 小程序

当前 `miniapp` 平台菜单：

```text
移动端 /
├─ 八字
├─ 六爻
├─ 奇门
├─ 大六壬
├─ 紫微斗数
├─ 风水（占位）
├─ 看相（占位）
├─ 择吉（占位）
└─ 起名（占位）
```

底部主页面：

- 首页；
- 档案；
- 交流；
- 我的。

## 4. 菜单可用性规则

### PRD-001 三开关取交集

PC 模块必须同时满足：

1. 后端菜单已启用并授权；
2. 前端 manifest 存在；
3. 部署配置未禁用该模块。

任一条件失败，模块路由、侧栏入口和首页卡片均不生效。

### PRD-002 运营菜单是权威授权来源

后端一旦返回了菜单，部署级 `fallbackModules` 不得重新放出一个已被运营停用或未授权的模块。

### PRD-003 下架与不存在要区分

直接访问一个仍在前端 manifest 声明、但被运营或部署下架的路径，应显示“未开通”，不能显示普通 404。

### PRD-004 首页卡片与模块同生共死

首页卡片由模块 manifest 的 `home-channel` widget 提供。模块停用后，卡片同时消失。

### PRD-005 历史档案门类名称保持稳定

模块今天被下架，不代表历史档案的门类名称改成“其他”。可以隐藏回看动作，但筛选标签仍应识别已声明门类。

### PRD-006 一个业务模块使用一个规范编码

`accessCode` 是模块在菜单授权中的稳定业务键，不是展示名，也不是通用分类名。

目标约定：

- 同一业务模块在 PC manifest、小程序 manifest、`system_menu.platform=web` 和
  `system_menu.platform=miniapp` 中使用同一个规范编码；
- 规范编码使用小写模块标识，例如 `bazi`、`ziwei`、`liuyao`、`qimen`、`daliuren`；
- 不得用 `divination` 这类覆盖多个门类的泛化词代表某一个具体门类；
- 展示名称、排序、显隐和角色授权仍由 `system_menu` 控制；
- 门类数字 `divinationType` 是档案数据契约，不能替代菜单编码。

## 5. 当前术数编号

| `divinationType` | 门类 |
|---:|---|
| 1 | 八字 |
| 2 | 奇门 |
| 3 | 大六壬 |
| 4 | 紫微斗数 |
| 5 | 六爻 |
| 6 | 梅花易数（数据库枚举预留，当前未作为完整菜单上线） |

## 6. 状态与异常

| 状态 | 期望 |
|---|---|
| 后端菜单正常 | 按菜单树显示授权入口 |
| 后端菜单为空 | 使用已启用 manifest 生成兜底导航；有渠道时默认落首页 |
| 菜单节点 `children:null` | 按叶子节点处理，不得白屏 |
| 菜单未授权 | 不显示入口；直接访问显示未开通或无权限 |
| 模块部署禁用 | 不注册路由，不显示卡片，不保留死链 |
| 无任何功能权限 | 显示“暂无可用功能”，不能落到空白页 |

## 7. 验收标准

- 实际菜单和上表一致；
- 停用八字菜单后，顶部导航、侧栏、路由和首页卡片均不可进入；
- 只返回一个目录节点时，侧栏避免出现无意义的单层空壳；
- `children:null` 不抛异常；
- 没有菜单时，已登录用户不会落到设置页或白屏；
- 小程序占位菜单保持可见，选中后显示“建设中”，不出现可点击 404。

## 8. 代码证据

- `agent-hlw-web/apps/pc/src/modules/*/manifest.ts`
- `agent-hlw-web/apps/pc/src/modules/index.ts`
- `agent-hlw-web/apps/pc/src/ui/registry/module-registry.ts`
- `agent-cloud-mini/.../controller/app/menu/MiniappMenuController.java`
- 当前运行库 `system_menu`
- `agent-miniapp/src/pages.json`

## 9. 已确认事项与技术建议

### PRD-Q-001 Web 根菜单

已确认：

- `hlw-web` 当前是海外版；
- 国内版尚未创建；
- “互联网PC端-海外”是当前唯一 Web 根菜单，名称保持不变。

未来创建国内版时，应使用新的根菜单或独立部署渠道，不能把现有海外根菜单改造成两版共用节点。

### PRD-Q-002 六爻 accessCode

已于 2026-11-10 统一为 `liuyao`：

- PC 六爻 manifest 的 3 条路由均使用 `accessCode=liuyao`；
- 小程序六爻 manifest 使用 `code=liuyao`；
- 运行库 Web、小程序两条六爻菜单均使用 `code=liuyao`；
- 原 `code=divination` 记录为 0 条；
- `system_role_menu` 仍按原 `menu_id` 关联，角色授权未变化；
- 初始化种子和数据库迁移脚本已同步更新。

`divinationType=5` 保持不变；它是档案门类编号，不是菜单授权键。

### PRD-Q-003 小程序占位菜单

已确认：正式上线时仍保持可见，选中后显示“建设中”。不得隐藏后留下不可解释的空位，也不得生成无实现的路由或 404。
