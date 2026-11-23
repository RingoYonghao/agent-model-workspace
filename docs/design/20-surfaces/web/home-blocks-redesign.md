# 首页可配置内容重设计（评审稿）

> 文档状态：current
> 责任域：Web 前端
> 最后核对：2026-11-18
> 关联需求：首页内容可配置、首页区块在线编辑、页脚配置、门户导航
> 代码证据：`agent-hlw-web/apps/pc/src/modules/home`、`agent-cloud-mini/yudao-module-miniapp`、`agent-sys-web/src/views/miniapp`
> 测试映射：`home-blocks-redesign` 设计验收、`agent-hlw-web` 门户 E2E

状态：已实施（2026-11-18）。数据库迁移、10 条内置配置、前端渲染与运维端表单均已落地。
范围：C 端门户首页及其配置机制（`miniapp_home_block`）。

## 0. 已确认的决策

1. 接受「移除 manifest 的 `home-channel` 声明，新增术数需同时改配置才显示」。
2. 接受「承诺与三步合并为 `feature-steps`」。
3. 接受 `zone` 改名 `slot`（含表迁移）。
4. hero 开关做到细粒度（§4.1）。
5. 顶部区域（历法条 + 门户导航）保留为固定门户壳，不并入首页配置（§4.7.1）；顶部品牌移除，品牌由页脚承载。
6. 页脚改为分组式，继续由 `home.footer` 承载；栏目、顺序、显隐可配，无真实路由的条目不渲染（§4.7）。

## 1. 现状与问题

首页 7 个内容块，只有 3 个可配：

| 位置 | 内容 | 归属 | 可配 |
|---|---|---|---|
| 1 | hero 标题/副题/表单/示例盘/micro | `chart-hero.vue` | 否 |
| 2 | 三条承诺 | `vow-grid.vue` 常量 | 否 |
| 3 | 三步流程 | `step-flow.vue` 常量 | 否 |
| 4 | 价值 CTA | `home.value-cta` | 是 |
| 5 | 五门卡片 | 各模块 manifest `widgets` | 文案在代码里 |
| 6 | 五门列表 | `home.channel-guide` | 是 |
| 7 | 术语速览 | `home.glossary` | 是 |

已确认的四个缺陷：

1. **`code` 是假自由命名空间。** 后端只校验格式不校验取值，前端组件按硬编码 code 自查。实测建 `home.glossary2` 后页面渲染的是 `home.glossary` 的内容，配置不生效且无报错。
2. **`page-text.route` 无唯一约束。** 同 route 可建两条，`PageText.vue` 用 `find()` 取第一条，第二条静默失效。
3. **payload schema 无单一真相源。** 约束分散在后端 `HomeBlockService` 与前端 `parse.ts`，运维端填 JSON 只能试错。
4. **命名与事实不符。** `home.footer` 渲染在所有门户页；`zone` 实际表达位置而非归属。

## 2. 设计目标

**全部「文案」可配，「行为」固定且有开关。**

不追求「行为也可配」。排盘逻辑、算法步骤、示例盘渲染是产品机制，交给配置会产生
「页面说能排盘但按钮不排」的错配。可配的是运营内容，固定的是产品机制；
机制需要下线时用区块级开关，而不是让运营改 JSON。

## 3. 表结构

`miniapp_home_block` 保留，字段调整：

```sql
id          VARCHAR(32)   NOT NULL,      -- 32 位 UUID，应用层生成
code        VARCHAR(64)   NOT NULL,      -- 稳定业务键，创建后不可改
kind        VARCHAR(32)   NOT NULL,      -- 见 §4
slot        VARCHAR(16)   NOT NULL,      -- 原 zone：hero/body/footer/page
block_order INTEGER       NOT NULL,      -- 区内排序，小在前
span        VARCHAR(16)   NOT NULL,      -- full / half
variant     VARCHAR(32),                 -- 展示形态，随 kind 解释
compact     SMALLINT      NOT NULL DEFAULT 0,
max_items   INTEGER,
payload     JSONB         NOT NULL DEFAULT '{}'::jsonb,
texts       JSONB         NOT NULL DEFAULT '{}'::jsonb,
builtin     SMALLINT      NOT NULL DEFAULT 0,
status      SMALLINT      NOT NULL DEFAULT 1,   -- 1 启用 0 停用
remark      VARCHAR(500),
create_user VARCHAR(64),
create_time TIMESTAMP     NOT NULL DEFAULT NOW(),
update_user VARCHAR(64),
update_time TIMESTAMP     NOT NULL DEFAULT NOW(),
deleted     SMALLINT      NOT NULL DEFAULT 0
```

约束：

- `uk_home_block_code`（`code`，`WHERE deleted=0`）保持不变。
- `code` 必须属于**内置键白名单**（服务层校验，见 §5）。
- `page-text` 的 `payload.route` 增加部分唯一索引（`WHERE deleted=0`），从数据库层杜绝重复。

`zone` 改名 `slot` 的理由：字段实际表达「渲染在页面哪个位置」，
而 `home.footer` 证明内容与「首页」无关。迁移脚本改名 + 数据不变。

## 4. kind 定义

7 个 kind，每个有独立 payload schema。**组件不再按 code 自查，一律接收宿主传入的 block。**

### hero

```jsonc
{
  "kicker": "✦ 子平术 · 四柱推命",
  "title": "生辰落定，一张盘的干支就排齐了。",   // 支持 \n 换行
  "lede": "月柱按节气换，时柱按真太阳时定。",
  "note": "输入出生日期与时辰……",
  "form": { … },
  "demo": { … },
  "micro": { … },
  "dayOnly": { … }
}
```

行为（提交→排盘→渲染示例盘）在组件内，配置只给文案、开关与示例盘参数。
`demo` 参数必须能排出合法盘，否则 parse 阶段回退内置示例。

#### 4.1 hero 细粒度开关

hero 有四个独立部分，各自可开关，而不是一个总开关：

```jsonc
{
  "kicker": { "enabled": true, "text": "✦ 子平术 · 四柱推命" },
  "title":  { "enabled": true, "text": "生辰落定，\n一张盘的干支就排齐了。" },
  "lede":   { "enabled": true, "text": "月柱按节气换，时柱按真太阳时定。" },
  "note":   { "enabled": true, "text": "输入出生日期与时辰……每一步都能自己复算。" },

  "form": {
    "enabled": true,
    "dateLabel": "出生日期 · 公历",
    "hourLabel": "出生时辰",
    "submitText": "免费排盘",
    "minYear": 1,          // 缺省取域层常量
    "maxYear": 2999
  },

  "dayOnly": {
    "enabled": true,       // 「时辰不确定？先按日柱排一张」
    "text": "时辰不确定？先按日柱排一张 →"
  },

  "demo": {
    "enabled": true,
    "year": 1994, "month": 1, "day": 28, "hour": 14,
    "showHint": true       // 卡内「回到示例」
  },

  "micro": {
    "enabled": true,
    "items": ["算法公开可查", "基础解读免费", "生辰不外传"]
  }
}
```

`micro.items` 是字符串数组，条数不限（渲染为一行小圆点列表）；
`enabled=false` 时整块不渲染，占位由其余块自然上移。
`title.text` 里的 `\n` 映射为 `<br />`，保持现有两行标题的排版。

`form.enabled=false` 时 hero 退化为纯文案 + 示例盘；此时 `dayOnly` 与
`submitText` 一并失效（渲染层短路，不显示不可点的按钮）。

### feature-steps

承诺与三步**合并为一个区块**（两者互相校准，分开配会自相矛盾）。

```jsonc
{
  "vows": [
    {"title": "算法可查", "desc": "……"}
  ],
  "steps": [
    {"title": "填出生时间", "desc": "公历日期与时辰，两栏就够"},
    {"title": "排出一张四柱盘", "desc": "……"},
    {"title": "读得懂的部分", "desc": "……"}
  ],
  "vowLayout": "grid"        // grid / inline
}
```

`steps` 的条数与「第几步做什么」若与真实能力不符，属于内容问题，
由 `remark` 提示运维、parse 不拦截（无法用规则判断语义）。

### channel-cards

五门卡片的**文案**搬到配置，**存在性**仍由 registry 决定：

```jsonc
{
  "title": "诸家经典。同一条古老传承。",
  "sub": "同一套干支历法与宫位体系，各有取径。……",
  "variant": "cards",        // cards / list
  "entries": [
    {
      "channel": "bazi",      // 必须命中 registry 已声明频道，否则该条丢弃
      "rn": "Ⅰ · 八字",
      "title": "八字排盘",
      "desc": "四柱与五行分布已经能算，首页就能排……",
      "tags": ["四柱", "五行", "节气"],
      "cta": "进入八字",
      "art": "bazi",          // 必须属于 MethodArt 枚举
      "ready": true           // 与 registry 的 stage 交叉校验：stage=building 时强制 false
    }
  ]
}
```

模块的 `manifest.widgets` 中 `home-channel` 声明**移除**。模块只保留
`portalNav` / `stage` / `order` / `summary` 这些「这一门存在且可用」的事实声明。
卡片文案改由站点配置维护 —— 改描述不用发版。

**风险**：新增一门术数时，registry 有这一门但配置没有对应 entry，
卡片不会出现。这是可接受的（显式优于隐式），且 parse 阶段可输出警告日志。

`channel-guide` 并入本区块，用 `variant` 区分 cards / list，消除两处真相。

### value-cta

保持，payload 不变：

```jsonc
{
  "items": [{"title": "排盘档案", "desc": "盘面自动归档，随时回看（需登录）"}],
  "cta": {"action": "register", "text": "免费注册，即刻开始"}
}
```

`action` ∈ `login` / `register` / `none`（`none` = 只展示不动作）。

### glossary

保持。`terms[].channel` 可选，用于在术语后标注所属门类。

### footer

页脚仍是全门户常驻组件，但配置面从「关于链接 + 版权 + 免责」扩到整条页脚，
并参考图 2 改为**分组式**：左侧品牌与简介，右侧若干链接栏目，底部为版权与声明。

原则不变：**术数频道的存在、标题与路由由 registry 决定；页脚只决定怎么分组和展示。**
图 2 是版式参考，不是内容清单：其中「卜卦占卜」「会员订阅」「常见问题」「使用指南」
以及第三方徽章在当前系统没有真实路由或已核验外链，**不得照搬为可点条目**；
配置里出现这类条目时，若没有对应实现，一律不渲染（或保存即拒），不留假链接。

```jsonc
{
  "layout": "columns",           // columns=图2分组；inline=旧一行式（兼容期可选）
  "brand": {
    "enabled": true,
    "prefix": "人生导师",
    "key": "命",
    "suffix": "师",
    "href": "/home",
    "desc": "专业的在线算命平台，结合传统命理学与现代 AI 技术，为您提供精准的命运解读。",
    "social": [                 // 仅允许已配置的真实外链；缺省空数组 = 不显示
      { "text": "微信", "href": "https://…", "enabled": true }
    ]
  },

  "columns": [
    {
      "key": "methods",
      "title": "核心功能",
      "order": 1,
      "enabled": true,
      "source": "channels",      // channels=按 registry 取当前可见术数
      "entries": []              // source=channels 时忽略；也可显式列 channel
    },
    {
      "key": "help",
      "title": "帮助中心",
      "order": 2,
      "enabled": true,
      "entries": [
        { "text": "算法说明", "target": "/methodology" },
        { "text": "设置", "target": "/account/settings", "auth": "login" }
      ]
    },
    {
      "key": "legal",
      "title": "法律信息",
      "order": 3,
      "enabled": true,
      "entries": [
        { "text": "隐私政策", "target": "/privacy" },
        { "text": "服务条款", "target": "/terms" },
        { "text": "联系我们", "target": "/contact" }
      ]
    }
  ],

  "bottom": {
    "layout": "split",           // split=左 meta 右声明；stacked=上下堆叠
    "meta": "LIFE MENTOR · EST. 2026 · © {year}",
    "disclaimer": "内容基于传统命理学，仅供文化参考，不构成医疗、投资或法律建议"
  },

  "mobile": {
    "enabled": true,
    "columns": 1                // 1=单列堆叠；2=两列
  }
}
```

规则：

1. `brand.enabled=false` 时品牌区整块不渲染；`prefix/key/suffix` 任一为空按空串处理。
   `href` 只允许站内相对路径，缺省 `/home`。`social` 只接受绝对 `https://` 外链，
   且 `enabled=false` 或 `href` 为空时不显示。
2. `columns[]` 顺序即 `order`；`enabled=false` 整列不渲染；标题为空时仍保留列位，
   但不显示标题。过滤后无可用条目的栏目整列不渲染，避免空标题占位。
   `source=channels` 时按 registry 当前可见频道生成条目，
   不写 `path` / `title`；显式 `entries` 只允许 `channel` 或 `target`，不允许凭空写术数。
3. `entries[].target` 只允许 `none` 或已声明站内路由；`auth=login` 表示未登录时
   仍可显示，点击走登录；`auth=hide` 表示未登录时整条隐藏（避免把未登录用户
   引到登录后仍无内容的页面）。正文未就位的 page-text 自动隐藏。
4. 图 2 的「帮助中心」若没有真实页面，**宁缺勿造**：首版只放「算法说明」与
   「设置」这类已存在路由；「常见问题」「使用指南」等需先有页面或 page-text 再启用。
   原型图与此一致：帮助中心只画这两条，不画图 2 中其余占位条目。
5. `bottom.layout` 只影响桌面端底栏；窄屏默认堆叠。`bottom.meta` 允许 `{year}`，
   不允许其它占位符。第三方徽章（图 2 右侧）不进配置，除非已有可核验归属与链接。
6. `variant` / `span` 对 footer 不生效；`layout=inline` 仅作兼容旧数据的回退形态，
   新配置默认 `columns`。

多语言：`columns[].title` / `entries[].text` / `brand.*` / `bottom.*` 支持
`texts[locale]` 覆盖；`target` / `channel` / `auth` / `source` 永不参与语言覆盖。

### 4.7.1 顶部区域：保留，不进配置

截图里的顶部区域由两段组成，都是**门户壳能力**而不是首页营销内容：

| 组成 | 实现 | 处理 |
|---|---|---|
| 历法条（农历 / 节气 / 四柱 / 公历 / 下一节气） | `almanac-bar.vue` + `readAlmanac` | 固定保留，按当前时间实时计算 |
| 门户导航（品牌 / 频道 / 更多 / 搜索 / 语言主题 / 昵称 / 免费排盘） | `portal-nav.vue` + `portal-prefs.vue` | 固定保留，registry 与后端菜单驱动；原型曾漏画右侧动作区，已补齐 |

保留理由：

1. **行为不是文案。** 频道显隐由菜单授权与用户导航偏好共同决定；「免费排盘」要观察
   hero 位置、登录态和滚动位置；搜索框当前是明确的禁用态。把它们塞进 JSON，
   会出现「配置写了八字，但这一门没有权限」这类无法自洽的状态。
2. **历法必须实时。** 它是当前时间的事实，不是运营内容；做成配置反而会显示过期干支。
3. **顶部只属于首页。** 频道页已有面包屑 + 语言主题 + 登录的内页头，重复配置一套
   顶部会立刻产生两份导航真相。
4. **顶部不再显示品牌。** 顶部导航只保留频道与右侧动作，品牌统一由页脚
   `home.footer.brand` 承载，避免同一品牌两处维护。

因此 §10.4 的「固定保留项」保留：`almanac-bar.vue`、`portal-nav.vue`、
登录/搜索/语言主题/账户动作都不进 `miniapp_home_block`。后续若确有多套顶部版式
需求，另开「门户壳 variant」枚举，不并入首页区块表。

### 4.8 page-text

保持，加 route 唯一约束。

## 5. 服务层校验（统一清单）

```java
CODE_PATTERN   = ^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$
KNOWN_CODES    = 10 个内置键的白名单
KINDS          = hero / feature-steps / channel-cards / value-cta / glossary / footer / page-text
```

规则：

1. `code` 必须命中 `KNOWN_CODES`，否则报「未知 code X，可用：…」。
2. `code` 与 `kind` 必须匹配（映射表写死在服务层，与前端 `builtins.ts` 同源）。
3. 内置块（`builtin=1`）的 `code` / `kind` / `slot` 不可改，只允许改 payload / texts / status。
4. 每个 kind 的 payload 按 §4 schema 校验。
5. `status` 只接受 0 / 1。
6. `page-text` 启用前必须有非空 `texts.zh-CN.body`。
7. `footer.layout` 只允许 `columns` / `inline`；`columns[]` 的 `key` 唯一，
   `order` 为 1..n 且不重复；`enabled=false` 的列允许保存但不渲染。
8. `columns[].source=channels` 时 `entries` 必须为空；显式 `entries` 中出现
   `channel` 时，channel 必须属于 `DIVINATION_CODES` 且在 registry 已声明，
   重复 channel 拒存。`source` 只允许 `channels` / `none`。
9. `columns[].entries[].target` 只允许 `none` 或已声明站内路由；
   `auth` 只允许 `none` / `login` / `hide`。`brand.href` 与站内 target 一样，
   只允许站内相对路径；`brand.social[].href` 只允许 `https://` 绝对地址。
10. footer 的术数条目不得出现 `path` / `title`——出现即拒存并提示
    「频道标题与路由由模块清单维护」。
11. `bottom.meta` / `bottom.disclaimer` 只允许 `{year}` 占位；
    `mobile.columns` 只允许 `1` / `2`。`bottom.layout=split` 且 `mobile.columns=2`
    的组合拒存（390px 必溢出）。

`KNOWN_CODES` 与 `builtins.ts` 的对应关系写进两边注释，任何一侧改动必须在另一侧同步。

## 6. 前端渲染

### 6.1 页面结构

`home/index.vue` 只做一件事：按 `slot` 取区块，交给渲染器。

```vue
<HomeBlocks slot="hero" />
<HomeBlocks slot="body" />
```

不再有 `only` 参数（上一轮为移动 CTA 临时加的），位置由 `slot` 决定。

### 6.2 组件契约

所有区块组件统一签名：

```ts
defineProps<{ block: ResolvedBlock; locale: string }>()
```

不再 `byCode(...)` 自查。这是修掉「错 code 静默渲染别块内容」的关键。

### 6.3 兜底

`builtins.ts` 提供 10 条出厂 payload（含新增的 hero / feature-steps / channel-cards）。
接口不可达或某 code 缺失时，用内置补齐，首页不白屏。

页脚兜底要同时覆盖两层：`home.footer` 缺失时整条页脚仍按现有样式出现
（品牌 / 五门 / 算法说明 / 版权 / 免责），`footerView` 缺字段时按「该块不渲染」
处理，不用空白占位把页脚撑高。

### 6.4 语言回退

沿用 `texts[locale] → texts[zh-CN] → payload`。列表类字段按**位置**合并
（已验证正确），`target` / `channel` / `art` / `action` 等「去哪、是什么」的字段不参与语言覆盖。

## 7. 内置数据（10 条）

| code | kind | slot | order | status |
|---|---|---|---|---|
| `home.hero` | hero | hero | 10 | 1 |
| `home.feature-steps` | feature-steps | body | 10 | 1 |
| `home.value-cta` | value-cta | body | 20 | 1 |
| `home.channel-cards` | channel-cards | body | 30 | 1 |
| `home.glossary` | glossary | body | 40 | 1 |
| `home.footer` | footer | footer | 10 | 1 |
| `page.methodology` | page-text | page | 10 | 1 |
| `page.privacy` | page-text | page | 20 | 1（占位正文，运营可覆盖） |
| `page.terms` | page-text | page | 30 | 1（占位正文，运营可覆盖） |
| `page.contact` | page-text | page | 40 | 1（占位正文，运营可覆盖） |

原 `home.channel-guide` 并入 `home.channel-cards`，`home.today` 已在前一轮移除。

## 8. 迁移步骤

1. `home_block_slot_rename.sql`：`zone` → `slot`（幂等，按列是否存在判断）。
2. 数据迁移：`channel-guide` → `channel-cards`（payload 合并为 cards 形态，list 形态从 `channel-guide` 的 entries 派生）；`value-cta` / `glossary` 改 slot=body、order 重排。
3. 回填 `home.footer` 新 payload：从当前 `portal-footer.vue` / i18n 把
   品牌三段、简介、核心功能（registry 顺序）、帮助中心、法律信息、底栏文案
   搬进 payload；首版列表现有真实路由，图 2 中无落点的条目不写入。
4. 新增 `home.hero` / `home.feature-steps`：从当前硬编码文案回填 payload。
5. 删除 `home.today`（已删）。
6. 前端：组件改为接收 block，`builtins.ts` 补 10 条，`home/index.vue` 改双 slot 渲染；
   `portal-footer.vue` 改为消费 `footerView`，术数标题 / 路由仍从 registry 取。
7. 后端：kind 枚举与校验重写，`KNOWN_CODES` 白名单，补 footer §5.7-5.11 校验。
8. 运维端：kind 下拉更新；hero / feature-steps 的编辑形态（表单 + JSON 双模）；
   footer 编辑区按「品牌 / 栏目 / 底栏 / 窄屏」分组。

## 9. 不做的事

- 不让排盘行为可配（只给开关与示例参数）。
- 不让 footer 配置新增 / 删除术数频道，也不覆盖频道标题与路由（registry 是唯一真相）。
- 不把图 2 中「会员订阅 / 常见问题 / 使用指南 / 第三方徽章」这类无真实落点的条目
  搬进页脚；必须先有页面或已核验外链，再启用对应配置。
- 不引入「区块嵌套」或「自由布局拖拽」，首页版式由 kind + variant 穷举。
- 不追求 13 语全填，缺省回退中文。
- 不把门户导航、账户动作、搜索、语言主题、登录态和「免费排盘」放进内容配置。

## 10. 配置改动位置（回答「具体改哪里」）

### 10.1 新增/修改术数时改哪里

**改站点配置，不再改模块代码。** 具体落点：

**方式 A：运维端界面**（推荐）
运维端 → 系统维护 → 内容管理 → 首页区块 → `home.channel-cards` → 编辑 → 在 `entries` 增删一条。

**方式 B：直接改库**（应急）
```sql
UPDATE miniapp_home_block
   SET payload = jsonb_set(payload, '{entries}', <新的 entries 数组>),
       update_time = NOW(), update_user = '1'
 WHERE code = 'home.channel-cards' AND deleted = 0;
```

一条 entry 的字段（`channel` 必填且必须命中 registry 已声明频道）：
`rn` / `title` / `desc` / `tags[]` / `cta` / `art` / `ready`。

### 10.2 从 manifest 移除的内容（要删的代码位置）

五个模块各有一段 `widgets: [...]` 声明需要删除：

| 文件 | 行 |
|---|---|
| `apps/pc/src/modules/bazi/manifest.ts` | 57-82（含注释） |
| `apps/pc/src/modules/ziwei/manifest.ts` | 56-76（含注释） |
| `apps/pc/src/modules/liuyao/manifest.ts` | 60-81（含注释） |
| `apps/pc/src/modules/qimen/manifest.ts` | 56-75（含注释） |
| `apps/pc/src/modules/daliuren/manifest.ts` | 55-75（含注释） |

这些文案（rn/title/desc/tags/cta/art）原样搬进 `home.channel-cards` 的 `entries`，不重写。

同时移除前端对 widget 机制的依赖：
- `packages/contracts/src/app/module-manifest.ts:39` 的 `WidgetSlot` 去掉 `'home-channel'`
- `apps/pc/src/ui/registry/nav-preferences.ts:45` 的 `visibleHomeChannelWidgets`
- `apps/pc/src/modules/home/ui/components/sections/channel-grid.vue`（改为渲染 `channel-cards` 区块）

`WidgetSlot` 保留 `'workbench' | 'detail-tab' | 'command'`（契约预留，无宿主）。

### 10.3 各内容的配置落点总览

| 内容 | 配置落点 |
|---|---|
| hero 标题/副题/说明/micro/表单文案/示例盘 | `miniapp_home_block.code = home.hero` |
| 三条承诺 + 三步流程 | `home.feature-steps` |
| 价值 CTA | `home.value-cta` |
| 五门卡片或列表 | `home.channel-cards` |
| 术语速览 | `home.glossary` |
| 页脚 | `home.footer` |
| 内容页正文 | `page.methodology` / `page.privacy` / `page.terms` / `page.contact` |

### 10.4 固定保留项（门户壳，不可配，也不该配）

- 排盘算法（`readBaziChart`）与示例盘渲染
- 顶部历法条（`almanac-bar.vue`）与门户导航（`portal-nav.vue`），见 §4.7.1
- 门户侧栏、登录态、搜索、语言主题、账户入口（registry / 菜单 / 会话驱动）
- 频道页的 hero 与功能

### 10.5 页脚配置示例（回答「页脚改哪里」）

改品牌、栏目、底栏：运维端 → 系统维护 → 内容管理 → 首页区块 → `home.footer` → 编辑。
改术数入口的名字或路由：**不改这里**，改对应模块的 `manifest.ts` 与后台菜单；
页脚只负责「显示哪些栏目、每栏放哪些已就绪链接、窄屏怎么排」。

例：核心功能栏继续跟随 registry，帮助中心只放已存在的路由：

```jsonc
{
  "columns": [
    { "key": "methods", "title": "核心功能", "order": 1, "source": "channels", "entries": [] },
    { "key": "help", "title": "帮助中心", "order": 2, "entries": [
      { "text": "算法说明", "target": "/methodology" },
      { "text": "设置", "target": "/account/settings", "auth": "login" }
    ] },
    { "key": "legal", "title": "法律信息", "order": 3, "entries": [
      { "text": "隐私政策", "target": "/privacy" },
      { "text": "服务条款", "target": "/terms" },
      { "text": "联系我们", "target": "/contact" }
    ] }
  ]
}
```

正文未就位的 page-text 链接自动隐藏；未登录时 `auth=login` 的条目仍可点，
走登录。图 2 中「常见问题 / 使用指南」若没有页面，保存时应拒或渲染时隐藏。

## 11. 待评审决策

1. `channel-cards` 移除 manifest 的 `home-channel` 声明后，新增术数需同时改配置才显示 —— 已确认接受。
2. `feature-steps` 合并承诺与三步 —— 已确认接受。
3. `zone` 改名 `slot`（含表迁移）—— 已确认接受。
4. hero 开关粒度 —— 已确认为 §4.1 的细粒度方案。
5. 顶部区域保留为固定门户壳，顶部品牌移除 —— 已确认并实现。
6. 页脚改为 §4.7 的分组式 schema（仍不配术数标题 / 路由；无落点条目不显示）—— 已确认并实现。
