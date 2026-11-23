# 匿名设备身份 · 设备指纹 · AI 配额 设计文档

> **本文档是活文档**：方案讨论、决策依据、被否决的选项都记录在此，避免半年后有人重复推导。
> 更新方式：改动设计时在末尾「变更记录」加一行，并同步修改对应章节；**不要**只改代码不改文档。

| 项 | 值 |
|---|---|
| 首次成文 | 2026-10-21 |
| 当前阶段 | 设计评审完成，未开始编码 |
| 涉及端 | 小程序（agent-miniapp）、member 服务、agent-platform |
| 关联文档 | `docs/history/小程序开发文档.md`（第 8 章登录态、第 12 章地区树） |

> **当前状态（2026-11-10）：能力保留，暂停使用。** `MEMBER_ANONYMOUS_ENABLED` 和
> `member.anonymous.fingerprint-enabled` 默认均为 `false`。本文以下内容是完整能力设计，
> 不代表当前普通环境已经启用。未登录纯前端排盘不依赖匿名会员，仍可正常使用。

---

## 1. 目标与约束

### 1.1 目标

1. **未登录可体验纯前端能力**：排盘和历法计算不强制登录；如需落库、AI 解读或临时档案，才由匿名会员或真实会员承载。
2. **游客数据不丢**：游客产生的档案有归属，登录后能接管，且不与其他人串号。
3. **成本可控**：AI 解读对外开放后，不能被无限刷。
4. **可开关**：匿名身份与 AI 配额都能配置关闭；当前匿名身份默认关闭，写操作回落到「必须登录」。

### 1.2 明确不做

| 不做 | 原因 |
|---|---|
| 共享「内置游客账号」 | 数据必然串号，A 的姓名生日会出现在 B 的档案里；登录后无法区分归属 |
| 自建 token（不走 OAuth2） | 网关只认 system 的 OAuth2 校验，自建 token 要改网关 |
| 拆独立的匿名用户表 | token 签发、`getLoginUserId`、所有业务表都要兼容双来源，代价远大于收益 |
| 依赖硬件唯一标识 | 小程序**不提供**（见 §3.2），不要相信社区博客 |
| 纯本地暂存档案（不上服务端） | 档案列表/分组/标签是一整套 CRUD，本地重写等于实现两遍 |

---

## 2. 现状盘点

| 能力 | 代码位置 | 现状 |
|---|---|---|
| 登录态存储 | `utils/memberAuth.ts` | token/refreshToken/info 存 `uni.storage` |
| 请求封装 | `utils/request.ts` | 401 → 无条件「清 token + 跳登录页」 |
| 登录守卫 | `utils/authGuard.ts` | `requireLogin()` / `goLogin({redirect})`，同页只自动跳一次 |
| 埋点 | `api/action.ts` | **已做** `hasLogin()` 前置判断，游客不发请求 |
| 偏好同步 | `stores/settings.ts` | **已做** `if (!isMemberLogin()) return` |
| 起盘页 | `pages/bazi/index.vue:18` | `requireLogin()` —— **强制登录，要删** |
| 起盘建档 | `bazi-panpan-card.vue:1008` | `submitDraft` 必调 `createArchive` —— 登录后才可用 |
| 档案页 | `pages/archive/index.vue:105` | `requireLogin()` |
| 会员 token 签发 | `MemberAuthServiceImpl:164` | `oauth2TokenApi.createAccessToken(userId, userType=MEMBER)` |
| 网关校验 | `TokenAuthenticationFilter` | 调 system 的 `OAuth2TokenCommonApi`，1 分钟本地缓存 |
| AI 入口 | `OpenApiAuthFilter` | `authEnabled=false` 时**只记录不校验**；且 `verified=false` 时**跳过限流** |
| AI 限流器 | `OpenApiRateLimiter` | 进程内令牌桶（注释已写明「需要全局配额时换 Redis，调用方无需改动」） |

**关键结论**：只要匿名身份走 OAuth2 签发 token，`archive/action/preference` 这些业务代码**零改动**就能正常工作。

---

## 3. 核心设计

### 3.1 匿名设备身份

#### 3.1.1 复用 `member_user`，加三列

```sql
ALTER TABLE member_user ADD COLUMN IF NOT EXISTS user_type      SMALLINT     NOT NULL DEFAULT 0;
ALTER TABLE member_user ADD COLUMN IF NOT EXISTS device_id      VARCHAR(64);
ALTER TABLE member_user ADD COLUMN IF NOT EXISTS merged_user_id BIGINT;

COMMENT ON COLUMN member_user.user_type      IS '用户类型：0=注册用户 1=匿名设备（预留 2=系统服务账号）';
COMMENT ON COLUMN member_user.device_id      IS '匿名设备的稳定标识（客户端生成 UUID）；注册用户为空';
COMMENT ON COLUMN member_user.merged_user_id IS '匿名账号被合并到的正式用户 id；非空表示该匿名身份已失效';

-- 部分唯一索引：只约束匿名行，注册用户的 NULL 不参与
CREATE UNIQUE INDEX IF NOT EXISTS uk_member_user_device
    ON member_user (device_id) WHERE device_id IS NOT NULL AND deleted = 0;

-- 管理后台/统计默认只查注册用户
CREATE INDEX IF NOT EXISTS idx_member_user_type ON member_user (user_type, deleted);

-- 注册会员视图已废弃，会员查询直接显式过滤 user_type 和 deleted（见 §3.1.5）
```

#### 3.1.2 匿名登录

```
POST /app-api/member/auth/anonymous-login        @PermitAll
Body: { deviceId, fingerprint?, platform? }
Resp: AppAuthLoginRespVO（复用）+ anonymous: true
```

流程：

```
校验开关 member.anonymous.enabled（后端唯一安全边界）
  → 按 device_id 精确查
      命中 → 校验 merged / status → 签发 token
      未命中 → 走设备指纹找回（§3.2.4）
            → 仍无 → 创建匿名用户（mobile=NULL, nickname='游客', user_type=1）→ 签发 token
  → oauth2TokenApi.createAccessToken(userId, userType=MEMBER)
```

并发首登靠**唯一索引 + 捕获冲突后重查**，不用分布式锁。

#### 3.1.3 前端静默签发

新增 `utils/anonymousAuth.ts`，模式与 `config/runtime.ts` 的 `ensureApiBase` 一致：

- 并发共享同一个 Promise（防并发重复签发）
- 失败后清 pending，允许重试
- token 存进 `memberAuth` 的同一套 key（业务层无感）

当前暂停期间，上述“启动时静默签发”默认不执行；服务端返回
`anonymousEnabled=false` 后，客户端本次会话停止尝试，并在后续启动时清理旧匿名身份。
重新启用时恢复原流程，并重新执行下面的 401 分流测试。

401 处理必须区分（当前 `request.ts:155` 是无条件跳登录）：

| 情况 | 处理 |
|---|---|
| 匿名 token 失效 | 清 token → **静默重签 → 重试 1 次**（只重试一次，防死循环） |
| 正式 token 失效 | 清 token → 提示「登录已失效」 |
| 匿名已关闭 | 走现有 `goLogin` |

#### 3.1.4 转正：认领优先，迁移兜底

登录时先分流：

```
用户登录（sms-login / weixin-mini-app-login）
  ├─ 该手机号/微信「首次登录」（用户是新建的）
  │    → 【认领】把匿名账号直接转正：
  │       UPDATE member_user SET mobile=?, user_type=0, device_id=NULL WHERE id=匿名id
  │    → 业务表 user_id 一个字都不用改（零迁移）
  │
  └─ 该手机号/微信「已有账号」
       → 走迁移流程
```

> **认领优先的依据**：Firebase 的 `linkWithCredential` 就是「Nothing moves, no migration job runs」——
> 匿名记录本身就是最终记录，link 只是给它加了凭据。套到 yudao 上就是「让匿名账号变成正式账号」，
> 而不是「把数据从匿名搬到正式」。游客绝大多数是首次注册，这条路径覆盖 90% 场景且零数据风险。

#### 3.1.5 device_id 生成规范（2026-10-21 优化）

裸 UUID 有五个问题：看不出生成规则、无版本、无平台信息、并发会重复生成、清缓存后彻底失联。规范化为：

```
格式：d1_<platform>_<32 位小写 hex>
示例：d1_mp_9f3a2b1c4d5e6f708192a3b4c5d6e7f8
       └┬┘ └┬┘ └──────────────┬──────────────┘
        版本  平台            随机部分（128 bit）
```

| 段 | 取值 | 作用 |
|---|---|---|
| `d1` | 版本号 | 生成规则升级时用 `d2_` 并存，服务端可按前缀分流；也防止把历史脏值当有效 id |
| `mp` / `h5` / `app` | 端 | 日志里一眼看出设备来源，便于排查「H5 清缓存频繁换身份」这类问题 |
| 32 hex | `wx.getRandomValues`（基础库 2.15.0+），降级 `Math.random + Date.now() + performance.now()` 混合 | 128 bit 熵，碰撞概率可忽略 |

**五条实现约束**：

1. **并发幂等**：用模块级 Promise 锁，不能只靠「读 storage 为空就生成」—— 并发首启时两次读都是空，会生成两个 id，后写的覆盖前写的，而先签发出去的 token 已经绑了废弃 id。
   ```ts
   let pending: string | null = null
   export function getOrCreateDeviceId(): string {
     if (pending) return pending
     const saved = readAndValidate()
     pending = saved ?? generateAndPersist()
     return pending
   }
   ```
2. **读出来必须校验**：格式不符（被写脏、旧版本裸 UUID）时按新规则重新生成，避免拿非法值去请求后端。
3. **服务端回填**：`anonymous-login` 响应**必须**带 `resolvedDeviceId`。指纹找回命中老账号时，返回的是**原 device_id**，客户端用它覆盖本地 —— 这样下次就不必依赖指纹，一次找回即长期稳定。
4. **不参与鉴权**：`device_id` 是「设备标签」不是「凭证」。知道别人的 device_id **不应**能换到他的 token（否则 = 账号接管）。
5. **长度约束**：格式固定 38 字符，`member_device.device_id VARCHAR(64)` 留余量给 `d2_` 等更长格式。

**P1 再补的防接管层（P0 不做）**：

```
首次匿名登录 → 返回 { token, deviceSecret }
后续登录     → 校验 { deviceId, deviceSecret }，secret 不对则拒绝
指纹找回     → 无 secret 时走置信度判定，通过后下发新 secret
```

`deviceSecret` 与 `deviceId` 分开存（不同 storage key），降低一次性泄露两个的概率。

> **为什么 P0 可以不做**：`device_id` 在 HTTPS 请求体里传输，泄露面主要是日志与抓包；匿名账号本身无敏感权限（档案是用户的姓名生日，属个人信息但有 IP 兜底配额与人工审计）。把它放 P1 是为了先把主链路跑通，不是为了省事。

#### 3.1.6 迁移（兜底路径）

**顺序不可颠倒**：

```
① 冻结：匿名账号 status=禁用（旧 token 立即失效，防止迁移中继续写入）
② 迁移：逐表搬运（单个本地事务，任一失败整体回滚）
③ 标记：merged_user_id = 正式用户 id（幂等键，重复调用直接返回）
```

行锁：迁移前 `SELECT ... FOR UPDATE` 匿名用户行。

**逐表策略**（基于实际 DDL 的唯一索引）：

| 表 | 唯一约束 | 策略 |
|---|---|---|
| `archive_profile` | 无 user 维度唯一键 | 直改 `user_id`（含 `deleted=1` 的行） |
| `archive_profile_tag` | `uk(profile_id, tag_id)` | 不用改（随 profile 走） |
| `miniapp_user_action` | `uk(event_id)`，与 user 无关 | 直改 |
| `archive_group` | `uk(user_id,name) WHERE deleted=0` | 正式侧有同名 → 改匿名档案 `group_id` 指向正式组，删匿名组；无同名 → 直改 |
| `archive_tag` | `uk(parent_id,name,user_id,divination_type)` | 同上；合并后需重建 `archive_profile_tag` 的关联（先插新、后删旧，避免撞 uk） |
| `member_preference` | `uk(member_user_id,preference_scope,preference_scope_key)` | **正式用户优先**，匿名侧直接删（偏好是设置不是数据） |
| `miniapp_user_action_stat` | `uk(user_id,action,target_key,window_start)` | 删匿名侧，让聚合任务重算（表注释已写「可重建」） |

**三个必须做的防护**：

1. **软删行一起改**，否则用户「恢复」时归属错；
2. **计数断言**：迁移前后各表行数必须守恒，不一致就告警，不要静默 return；
3. **审计列**：`create_user/update_user` 是否跟着改需明确（建议保留原始创建者，另存 `merged_from` 便于追溯）。

### 3.2 设备指纹

#### 3.2.1 硬事实：小程序拿不到设备唯一标识

官方文档 `wx.getDeviceInfo()` 只返回 **9 个描述性字段**：

`abi` / `deviceAbi` / `benchmarkLevel` / `brand` / `model` / `system` / `platform` / `cpuType` / `memorySize`

**没有** `deviceId`、`uuid`、`imei`、`oaid`、`idfa`。

> ⚠️ **社区陷阱**：多篇博客/CSDN 文章声称「`wx.getDeviceInfo` 返回稳定的 deviceId」，这是**错误信息**，
> 照抄会写出永远取到 `undefined` 的代码。以官方文档为准。

因此「设备指纹」在小程序里只能是**特征组合的 hash**，其区分度远低于 Web/原生：

- iPhone 用户：`brand=Apple` 固定，`model` 约 40 种，`system` 大版本约 6 种，屏幕 2~3 种
- 实际分布极度集中：头部机型（iPhone 13/14/15 + iOS 17/18）单个组合可能覆盖 **1%~5%** 的用户
- Android 稍好（`brand × model × cpuType × memorySize`），但热门机型同样集中

**结论：指纹不能作为身份主键，只能作为「辅助信号」。**

#### 3.2.2 三层标识（定位必须分清）

| 层 | 标识 | 稳定性 | 定位 | 能否作身份 |
|---|---|---|---|---|
| L1 | `deviceId`（客户端生成 UUID，存 `uni.storage`） | 高（清缓存即失效） | 匿名账号**主键** | ✅ 是 |
| L2 | `fingerprint`（特征 hash） | 中（系统升级/换屏会漂移） | **找回辅助 + 风控信号** | ❌ 否 |
| L3 | `IP + 网络类型` | 低（NAT 共享、移动网络漂移） | 配额兜底 | ❌ 否 |

> 业界共识（Azure AD B2C Guest、Firebase Anonymous Auth、多个风控厂商文档）：
> 游客主身份用「客户端生成并持久化的随机 UUID」，IP 与设备特征只作反滥用弱信号。

#### 3.2.3 指纹算法

**分主副两份，主稳副全**：

```
主指纹（stable_fingerprint_hash）——只取不易变字段：
  brand | model | platform | cpuType | memorySize

副指纹（full_fingerprint_hash）——全量字段（含易变项），用于判断漂移程度：
  brand | model | platform | system | cpuType | memorySize | pixelRatio | screenWidth x screenHeight

算法：SHA-256(归一化字符串 + 固定盐) 取前 16 位 hex
```

归一化规则（必须做，否则同机型不同写法会分叉）：

| 字段 | 归一化 |
|---|---|
| `brand` / `model` | 转小写、去空格；`model === 'unknown'` → 置空（新机型识别不出，不能当成特征） |
| `system` | 只取主版本（`iOS 17.4.1` → `ios17`），避免小版本升级就换指纹 |
| `memorySize` | 取档位（4/6/8/12/16GB），不取精确 MB |
| `platform` | 原值（ios / android / ohos / devtools） |
| `devtools` 环境 | **直接跳过指纹**，否则所有开发者共用同一指纹 |

**版本化**：`fingerprint_version` 随算法一起存。算法升级时新旧版本并存，不做跨版本匹配。

#### 3.2.4 指纹的正确用法：候选 + 二次确认

指纹**绝不单独决定身份**，只用来「缩小候选范围」，最终由多个条件共同判定：

```
匿名登录时本地无 deviceId（用户清了缓存）
  → 上报 fingerprint(stable + full) + IP
  → 后端：
      ① 按 device_id 精确匹配 → 命中则复用（正常路径，不涉及指纹）
      ② 未命中 → 按 stable_fingerprint_hash 查候选匿名账号
           ├─ 0 个候选            → 新建匿名账号
           ├─ 1 个候选 + 置信度达标 → 复用该账号，并把新 deviceId 绑定上去
           └─ 多个候选 / 置信度不足 → 新建（宁可不找回，也不能串号）
```

**置信度达标**需同时满足：

| 条件 | 说明 |
|---|---|
| `stable_fingerprint_hash` 完全一致 | 型号/平台/CPU/内存全同 |
| `full_fingerprint_hash` 差异 ≤ 2 个字段 | 容忍系统小版本、分辨率微调 |
| 最近 IP 前三段相同 | 同一网络环境（家庭/公司） |
| 最近活跃 ≤ 30 天 | 太久远的记录不猜 |

> **为什么这么保守**：指纹碰撞时把 A 的档案给 B，比「找不回」严重一个数量级。
> 找不回用户最多重新排一次；串号是数据泄露。

#### 3.2.5 表结构

```sql
CREATE TABLE IF NOT EXISTS member_device
(
    id                  BIGSERIAL    NOT NULL,
    tenant_id           BIGINT       NOT NULL DEFAULT 0,
    device_id           VARCHAR(64)  NOT NULL,      -- 客户端 UUID（L1）
    user_id             BIGINT       NOT NULL,      -- 绑定的匿名/正式账号
    stable_fingerprint_hash           VARCHAR(32)  NULL,          -- 主指纹（稳定字段）
    full_fingerprint_hash             VARCHAR(64)  NULL,          -- 副指纹（全量字段）
    fingerprint_version SMALLINT     NOT NULL DEFAULT 1,
    platform            VARCHAR(16)  NULL,
    brand               VARCHAR(32)  NULL,
    model               VARCHAR(64)  NULL,
    last_ip             VARCHAR(64)  NULL,
    last_seen_time      TIMESTAMP(6) NULL,
    first_seen_time     TIMESTAMP(6) NULL,
    create_time         TIMESTAMP(6) NULL,
    update_time         TIMESTAMP(6) NULL,
    CONSTRAINT pk_member_device PRIMARY KEY (id)
);

-- 一台设备一条（同一 deviceId 重复登录只更新）
CREATE UNIQUE INDEX IF NOT EXISTS uk_member_device_did ON member_device (device_id);
-- 指纹找回：按主指纹查候选
CREATE INDEX IF NOT EXISTS idx_member_device_fingerprint ON member_device (stable_fingerprint_hash, last_seen_time DESC);
-- 一个账号可能在多台设备登录（正式用户）
CREATE INDEX IF NOT EXISTS idx_member_device_user ON member_device (user_id, last_seen_time DESC);
```

**为什么单独一张表而不是塞进 `member_user`**：一个正式账号可以在多台设备登录（手机 + 平板），
`member_user` 只能存一个 `device_id`，表达不了；而设备表天然是一对多。

#### 3.2.6 合规

| 要求 | 落地 |
|---|---|
| 微信后台「用户隐私保护指引」声明 | 勾选「设备信息」，用途写「设备适配、安全风控、游客数据找回」 |
| 首次启动告知 | 隐私弹窗中列明采集的设备信息类型，用户同意后才采集 |
| 最小必要 | 只采 §3.2.1 列出的字段，不采位置/通讯录/相册 |
| 不可跨小程序追踪 | 指纹仅在**本小程序内**使用，不与其他应用共享 |
| 存储安全 | `device_id` / 指纹为设备标识，按个人信息管理；保留期与匿名账号一致（默认 1 年） |

> 《个人信息保护法》下，设备指纹属于「可关联到自然人的设备信息」，匿名 ≠ 不受约束。
> 这一点必须在产品文案与隐私政策里写清楚，不能因为「没登录」就当作非个人信息。

### 3.3 AI 配额

#### 3.3.1 当前缺口

```java
// OpenApiAuthFilter:115-124
if (!properties.isAuthEnabled()) {
    markCaller(...);
    if (verified) { checkRateLimit(...); }   // ← 只有 appKey 有效才限流
    return chain.filter(exchange);
}
```

游客（无 appKey → `verified=false`）**完全绕过限流**。放开游客 = 把大模型接口裸奔在公网。

#### 3.3.2 身份维度

| 身份 | 识别来源 | 短时（分钟） | 日 | 月 |
|---|---|---|---|---|
| 匿名设备 | 匿名 token 的 `userId` | 3 | 5 | 60 |
| 正式会员 | token 的 `userId` | 60 | 0（不限） | 0（不限） |
| 第三方应用 | `appKey` | 现有 `rateLimitPerMinute` | — | — |
| 无令牌裸奔 | 客户端 IP | 1 | 3 | 10 |

> **必须有 IP 兜底**：`deviceId` 与 `fingerprint` 都可伪造，攻击者批量生成即可换新账号。
> 匿名 userId 维度只能挡「正常用户误用」，挡不住刷量。

**正式用户「基本不受限」用 `0` 表达**，但保留 `burst-per-minute: 60` ——
正式账号也可能被盗用，突发上限防脚本。

#### 3.3.3 存储

| 用途 | 存储 | 说明 |
|---|---|---|
| 短时突发 | 进程内 `OpenApiRateLimiter` | 毫秒级、无网络开销；多实例略放宽可接受 |
| 日/月配额 | **Redis**（`INCR` + `EXPIREAT` 到自然日/月边界） | 必须跨实例、跨重启一致 |
| Redis 不可用 | **放行 + warn**（10 秒限频打日志） | 限流组件不能成为全站单点 |

Key：`quota:{period}:{scene}:{identityType}:{identity}:{yyyyMMdd|yyyyMM}`

#### 3.3.4 实现位置

```
OpenApiAuthFilter（识别调用方 + 签名）
  → QuotaWebFilter（新增：算配额、超限 429）      ← 独立过滤器
  → ApiCallLogWebFilter（现有：记录日志）
  → Controller
```

**不塞进 `OpenApiAuthFilter` 的理由**：那个类已承担签名、scope、归属三件事（260 行），
再加配额会失控；且配额需要能独立关闭。

#### 3.3.5 响应契约

超限：

```json
{
  "code": 429,
  "msg": "今日 AI 解读次数已用完（5/5），明天 00:00 重置",
  "data": { "scene": "bazi", "limit": 5, "used": 5, "remaining": 0,
            "resetAt": "2026-10-22T00:00:00+08:00", "identity": "anonymous" }
}
```

正常响应带响应头，前端可展示「今日剩余 N 次」：

```
X-Quota-Remaining: 3
X-Quota-Limit: 5
```

### 3.4 开关体系

| 层级 | 位置 | 作用 | 失效后果 |
|---|---|---|---|
| **后端总开关** | Nacos `member.anonymous.enabled` | **唯一裁定**；关 → 接口 403 | 前端多试一次，收到 403 后走登录 |
| 后端能力下发 | `GET /app-api/member/auth/config` @PermitAll | `{anonymousEnabled, fingerprintEnabled, quota}` | 前端回退到构建期值 |
| 前端构建期 | `static/config.json` | 首屏 UI 提示 | 仅影响展示 |

> **原则**：前端开关只能决定「要不要尝试」，永远不能作为安全边界 —— 小程序包在用户手里，改个字段就能绕过。

关闭匿名后**不等于全站要登录**：

```
排盘 / 出生地 / 主题  → 仍可用（纯前端）
档案 / 保存 / AI      → 提示登录 → 登录页
```

### 3.5 配额与保留期配置

```yaml
member:
  anonymous:
    enabled: true
    token-ttl-days: 7
    retention-days: 365          # 保留 1 年
    purge-enabled: false         # 先 dry-run，确认后再开
    purge-cron: "0 30 3 * * ?"
  fingerprint:
    enabled: true
    version: 1

agent:
  quota:
    enabled: true
    redis-fallback-allow: true
    profiles:
      anonymous: { burst-per-minute: 3,  daily: 5, monthly: 60 }
      member:    { burst-per-minute: 60, daily: 0, monthly: 0 }
      unknown:   { burst-per-minute: 1,  daily: 3, monthly: 10 }
    scenes:
      bazi: { anonymous: { daily: 5 }, member: { daily: 0 } }
```

清理任务判定（缺一不可）：

```
user_type = 1 AND merged_user_id IS NULL
AND last_login_time < now() - retention_days
AND 无任何业务数据（逐表 EXISTS）
```

**有数据的匿名账号即使过期也不删**；删除必须是**物理删除 + 级联**（`member_user` 会被匿名行灌满，软删等于没删）。

---

## 4. 接口清单

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/app-api/member/auth/anonymous-login` | PermitAll | 匿名登录/设备找回，返回 token |
| GET | `/app-api/member/auth/config` | PermitAll | 下发开关与配额（前端首屏用） |
| POST | `/app-api/member/auth/bind-anonymous` | 已登录 | 把当前设备的匿名数据并入正式账号 |
| POST | `/app-api/member/auth/logout` | PermitAll | 现有；匿名登出走同一接口 |

---

## 5. 评审记录

### 5.1 业界对标

| 我们的选择 | 业界对应 | 结论 |
|---|---|---|
| 客户端生成 UUID 作匿名主键 | Azure AD B2C Guest（`signInNames.deviceId`）、Firebase Anonymous Auth | ✅ 一致 |
| 设备级 ID 先行、账号级聚合在后 | "identity split: device-level IDs first, account-level aggregation later" | ✅ 一致 |
| 匿名账号是真实账号、有独立 UID | Firebase | ✅ 一致 |
| link 时数据不动、只换凭据 | Firebase `linkWithCredential` | ⚠️ 原方案缺此路径，已补「认领式转正」 |
| 指纹仅作弱信号 | 多家风控文档、2aran 调研（IP 当游客 ID 是坑、指纹属个人信息） | ✅ 一致 |

### 5.2 已知不足（接受并记录）

| 不足 | 影响 | 缓解 |
|---|---|---|
| **匿名账号污染会员体系** | 后台会员列表/统计/等级/积分会混入匿名行 | 后台会员查询统一显式过滤 `user_type = 0` 和 `deleted = 0` |
| 指纹区分度低（小程序限制） | 热门机型碰撞率高 | 只作辅助，多条件置信度判定 |
| 清缓存产生新身份 | 同一人多条匿名账号 | 指纹找回兜一部分；一期不做多账号合并 |
| `deviceId` 可伪造 | 攻击者批量生成刷 AI | IP 兜底配额 |
| 迁移涉及 7 张表 | 长期维护点 | 迁移登记表 + 计数断言；主路径用「认领」绕开 |
| 匿名数据仍是个人信息 | 合规义务不因匿名免除 | 隐私指引声明 + 到期物理删除 |

### 5.3 被否决的方案

| 方案 | 否决原因 |
|---|---|
| 共享内置游客账号 | 数据串号；A 的姓名生日出现在 B 的档案里；登录后无法区分归属 |
| 纯本地暂存（不上服务端） | 档案是一整套 CRUD，本地重写等于实现两遍；换设备即丢 |
| 拆独立 `member_anonymous` 表 | token 签发、`getLoginUserId`、所有业务表都要兼容双来源 |
| 用 IP 作游客主键 | NAT/CGNAT 下多人共享；移动网络 IP 频繁漂移 |
| 指纹单独作身份 | 碰撞率高，串号是数据泄露级事故 |

---

## 6. 实施阶段

| 阶段 | 内容 | 预估 | 风险 |
|---|---|---|---|
| **P0-1** | `member_user` 三列 + `member_device` 表 + 匿名登录接口 + 开关 + 前端静默签发 | 1.5 天 | 低（纯新增） |
| **P0-2** | 删 `pages/bazi/index.vue` 的 `requireLogin`；`request.ts` 401 分支改造 | 0.5 天 | 低 |
| **P0-3** | 认领式转正（登录时若新建用户则直接转正） | 0.5 天 | 低（零迁移） |
| **P0-4** | 指纹采集 + `member_device` 落库 + 候选找回（保守版） | 1 天 | 中（误判风险） |
| **P1-1** | `QuotaWebFilter` + Redis 日/月配额 + 响应头 | 1.5 天 | 中 |
| **P1-2** | 兜底迁移（7 张表 + 冲突消解 + 冻结顺序 + 计数断言） | 1.5 天 | 高 |
| **P1-3** | 后台会员查询统一显式过滤注册用户 | 0.5 天 | 低 |
| **P2** | 保留期清理（先 dry-run）+ 配额剩余次数展示 + 监控指标 | 1 天 | 低 |

**P0 全做完时可完整启用该能力**：游客可完整体验，AI 暂靠 IP 兜底。
当前产品决定暂停普通使用，因此实际默认配置为 `enabled=false`；以下完成记录描述的是启用状态下的实现与历史验证。

### 6.1 进度

| 阶段 | 状态 | 交付物 |
|---|---|---|
| P0-1 后端 | ✅ 完成并验证 | `member_anonymous.sql`（三列 + `member_device` + 视图）；`MemberAnonymousService`；`/member/auth/anonymous-login` + `/member/auth/config` |
| P0-1 前端 | ✅ 完成 | `utils/deviceId.ts`（生成 + 指纹）、`utils/anonymousAuth.ts`（静默签发 + 失败缓存）、`config/runtime.ts` 新增 `terminal()` |
| P0-2 请求链路 | ✅ 已实现，当前暂停 | `request.ts` 的 token 兜底 + 401 分流（匿名静默重签、只重试幂等方法）；`App.vue` 启动时检查开关并清理失效的旧匿名身份，不再默认预签发 |
| P0-3 认领式转正 | ✅ 完成（待真实短信/微信登录复验） | 登录 VO 加 `deviceId`；`MemberAuthServiceImpl.resolveOrClaimUser()`；`MemberAnonymousService.promoteToRegistered()` |
| P0-2 页面放开 | ✅ 完成 | `pages/bazi/index.vue` 删强制登录；`pages/archive/index.vue` 改游客态 |

**启用状态下的历史实测链路（不是当前默认状态）**：

```
GET  /member/auth/config          → anonymousEnabled=true, fingerprintEnabled=true
POST /member/auth/anonymous-login → code=0, anonymous=true, resolvedDeviceId 回填
POST 同一 deviceId 再登录         → 同一 userId（复用，未新建）
GET  /member/user/get（匿名 token）→ code=0, nickname=游客, mobile=null
member_device                     → 指纹已落库
POST 38088 /miniapp/archive/create（匿名 token）→ code=0，返回 profileId
GET  38088 /miniapp/archive/page  （匿名 token）→ 1 条，正是刚建的
archive_profile.user_id           → 匿名账号 id（跨服务归属正确）
认证 SQL（认领）                   → 事务内执行成功，user_type 0/1 切换、mobile 回填、device_id 置空均无约束冲突
```

---

## 7. 待确认

1. 匿名 AI 日配额定 5 次是否合适（建议先 5，观察一周后调）。
2. 指纹找回的置信度阈值（当前方案：主指纹全同 + 副指纹差异 ≤2 + IP 前三位 + 30 天内）。
3. 迁移时 `create_user/update_user` 是否跟着改（建议保留原值，另存 `merged_from`）。
4. 匿名账号清理任务首次运行用 `purge-enabled: false` 跑多久（建议 1 周）。

---

## 8. 实施踩坑

| 现象 | 根因 | 处理 |
|---|---|---|
| 首次匿名登录 500，日志 `null value in column "mobile" of relation "member_user" violates not-null constraint` | `member_user.mobile` 是 **`VARCHAR(11) NOT NULL`**，而匿名账号按设计没有手机号 | `ALTER TABLE member_user ALTER COLUMN mobile DROP NOT NULL`，已写入 `sql/member/member_anonymous.sql`。**这不是为匿名功能临时放开约束**：社交登录的 `createUser(null, ...)` 本来就假设该列可空，是建库时多带了 NOT NULL |
| 第二次登录后 `member_device.stable_fingerprint_hash` 变 null，指纹找回永久失效 | `updateDevice` 无条件 set 指纹字段，而「刷新令牌 / 调用方未实现采集」等场景不传指纹，把已有值覆盖成 null | 改为「本次带了指纹才覆盖」。这类问题**界面完全正常**，只有查库才能发现 —— 上线后极难定位 |
| `member-api` 新枚举编译不到 | 只打 `-pl member-server` 会用本地仓库里的旧 `member-api` jar | 打 `-pl ... -am`，让 reactor 用源码构建依赖 |
| 匿名 token 调建档接口报 `字段 chart_region_code 不存在` | **不是本次改动引起**：运行中的 miniapp jar 是旧包（该列已在「十二稿」重命名为 `chart_region_code`），而 miniapp 模块源码一直编译不过、无法重新打包 | 先修两个既有编译问题（下两行），重打包后正常 |
| miniapp 编译失败：`UserActionService.recent(...)` 找不到 | Controller 调 `recent()`，Service 实际方法名为 `getRecent()` | 改 Controller 调用 |
| miniapp 启动失败：`Ambiguous mapping ... /miniapp/action/report` | `controller/app/action` 下同时存在 `UserActionController` 与 `AppUserActionController`，两个类映射完全相同的路径（重命名后旧文件未删） | 删除旧 `UserActionController`（只有 report/recent 两个接口，与 App 版完全重复） |

---

## 9. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-10-21 | 首次成文：匿名设备身份（复用 `member_user` + OAuth2 三列）、设备指纹（三层标识 + 候选确认）、AI 配额（四身份维度 + Redis）、开关体系、评审记录 |
| 2026-10-21 | 补 §3.1.5 `device_id` 生成规范（`d1_<端>_<32hex>` + 幂等 + 服务端回填 + P1 的 deviceSecret）；落地 P0-1（DDL / 匿名登录 / 配置下发 / 前端 deviceId 与静默签发）；新增 §8 实施踩坑 |
| 2026-10-21 | 落地 P0-2 / P0-3：`memberAuth` 加身份标记、`anonymousAuth` 加失败缓存（未启用永久放弃 / 网络失败冷却 60s / 已合并清 token）、`request.ts` 的 token 兜底与 401 分流（只重试 GET/DELETE）、`App.vue` 启动预签发；登录 VO 加 `deviceId` 并把「手机号首次注册」的账号直接认领游客身份（零迁移）；放开起盘页与档案页的强制登录。顺手修掉 miniapp 两个既有编译问题（`getRecent` 命名、重复 Controller） |
| 2026-11-10 | 产品决定保留匿名会员与预览身份能力但暂停普通使用。匿名登录与设备指纹默认关闭，客户端启动对账旧匿名会话；预览身份普通开发、staging、生产默认关闭，仅 E2E 显式开启。历史匿名数据保留，未登录纯前端排盘不受影响 |
