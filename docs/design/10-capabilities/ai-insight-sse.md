# AI 解读与 SSE

> 文档状态：current  
> 责任域：AI 解读  
> 最后核对：2026-11-21  
> 关联需求：AI  
> 代码证据：`agent-hlw-web/apps/pc/src/ai`、`agent-cloud-mini/yudao-module-miniapp/yudao-module-miniapp-server/src/main/java/cn/iocoder/yudao/module/miniapp`  
> 测试映射：AI 与 SSE 套件

## 1. 目标

定义从用户点击 AI、创建会话、后端拼提示词、调用 Agent 平台、透传 SSE，到前端展示进度、正文、停止、重试和保存的完整链路。

## 2. 身份入口

### AI-001 member

```text
POST /app-api/miniapp/insight/session
POST /app-api/miniapp/insight/chat
GET  /app-api/miniapp/document/insight-sections
```

### AI-002 admin

```text
POST /admin-api/miniapp/insight/session
POST /admin-api/miniapp/insight/chat
GET  /admin-api/miniapp/insight/sections
```

管理员与会员不得混用 Cookie 和 API 前缀。

### AI-003 会话归属

- 会员 owner 使用会员用户 ID；
- 管理员 owner 使用 `admin:<系统用户ID>`；
- 读取 session 时 owner 必须一致；
- 同 ID 的管理员和会员不能读取彼此 session。

## 3. 创建会话

### AI-010 请求

```json
{
  "module": "bazi",
  "snapshot": {},
  "context": {},
  "profileId": "optional",
  "conversationId": "optional",
  "chartSchemaVersion": 1,
  "clientType": "pc"
}
```

### AI-011 响应

```json
{
  "code": 0,
  "data": {
    "sessionId": "uuid"
  },
  "msg": ""
}
```

### AI-012 持久化

写入 `insight_session`：

- id；
- module；
- chart_json；
- context_json；
- owner；
- record_id；
- conversation_id；
- chart_schema_version；
- client_type；
- 创建、最近访问和过期时间。

TTL 当前为 2 小时。

### AI-013 登录错误

网关或后端可能返回 HTTP 200 + `code=401`。前端必须先解析 envelope，再读取 `data.sessionId`，不能把业务失败报成“缺少 sessionId”。

## 4. 对话

### AI-020 请求

```json
{
  "module": "bazi",
  "skillName": "bazi",
  "agentName": "",
  "baseAgentName": "insight-deep",
  "insightDepth": "standard|deep",
  "message": "请解读这张盘面",
  "conversationId": "...",
  "sessionId": "..."
}
```

首轮：

- 先创建 session；
- 聊天只传 sessionId；
- 不再传几十 KB 的 snapshot。

追问：

- conversationId 保持；
- session 仍有效时从 session 取盘面；
- session 过期时按“没有盘面”继续，依赖 conversation 上下文。

### AI-021 门类和技能一致

如果 skillName 是已知门类且与 module 不一致，拒绝请求。

例如 `module=bazi`、`skillName=qimen` 必须返回 400。

### AI-022 后端拼提示词

前端不持有正式提示词。后端根据：

- module；
- chart snapshot；
- context；
- sections；
- insightDepth；

生成提示词，再转发 Agent 平台。

### AI-023 提示词单一真源（已收敛）

**目标**：同一门类的解读提示词只由后端 `InsightPromptBuilder` 产出，前端不再持有第二份。

**当前事实**：PC 门户（`agent-hlw-web`）与小程序（`agent-miniapp`）都已走后端代理，前端不再有提示词实现：

| 位置 | 状态 |
|---|---|
| `InsightPromptBuilder` + `InsightPromptRouter`（后端，5 门齐全） | 权威实现，有 golden 逐字测试 |
| `agent-hlw-web/apps/pc/src/ai/` | 走 `/app-api/miniapp/insight/chat` |
| `agent-miniapp/src/api/insight.ts` + `src/utils/insightContext.ts` | 只送「门类 + 盘面 + 上下文」，提示词由后端生成 |
| `agent-model-workspace/docs/前端提示词/` | 搬迁时归档的前端副本，仅作历史参照 |

**已删除**（2026-11-21）：`agent-miniapp/src/utils/{bazi,ziwei,qimen,daliuren}/prompt.ts`、`liuyao/liuyao.ts` 的 `buildLiuYaoPrompt`。渲染用的 `DISPLAY_GRID` / `PAN_GRID` 已挪到 `utils/{qimen,daliuren}/grid.ts`，与提示词无关。

**收敛前的分叉实测**（同一份 golden 盘面，供追溯）：

| 门类 | 后端 | 小程序（旧） | 首个差异 |
|---|---:|---:|---|
| 八字 | 1002 字 | 399 字 | 第 1 行（开场句完全不同） |
| 紫微 | 799 字 | 538 字 | 第 4 行（小程序缺 `【所问】`） |
| 奇门 | 962 字 | 774 字 | 第 3 行（全角/半角空格） |
| 大六壬 | 932 字 | 744 字 | 第 3 行（全角/半角空格） |
| 六爻 | 769 字 | 581 字 | 第 3 行（全角/半角空格） |

**登录前置**：`insight/*` 走 `getLoginUserId()`，小程序五个解读页（`pages/{bazi,ziwei,qimen,daliuren,liuyao}/chat`）与八字结果页的 AI 区块都在入口处 `requireLogin()`。匿名身份默认关闭（`member.anonymous.enabled=false`），所以这条链路只对正式会员开放 —— 纯前端排盘不受影响。

**检查**：`cd agent-miniapp && npm run prompt:drift` 守三件事：提示词构建器文件不存在、源码不引用这些函数名、带盘面的页面不绕过 insight 链路直连 `/open/v1`。有违规即退出 1。已挂进 PR 门禁（`miniapp-prompt-drift`，见 `scripts/quality/test-all.ps1`）。

**联调验证（2026-11-21 实跑）**：本地会员令牌（`yudao.sms-code.mock-code=9999`）→ `MINIAPP_TOKEN=<token> npm run dlr:api` 五道闸门全过，闸门 E 真实流式输出 1158 字并命中六壬术语；`node scripts/check-qimen-e2e.mjs` 全链路通过（1244 字，收到 DONE）。两个脚本现在都优先读 `MINIAPP_TOKEN`，缺失时明确跳过并说明，不假装通过。

## 5. SSE 协议

### AI-030 Content-Type

成功建流：

```text
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache
X-Accel-Buffering: no
```

建流前错误必须是 JSON；不得以 `text/event-stream` 返回错误信封。

### AI-031 事件

| 事件 | 作用 |
|---|---|
| THINKING / REASONING | 可选推理进度，不进入正文 |
| PROGRESS | 后端稳定阶段、活动编码、模型信息 |
| PLAN | 计划过程 |
| STEP_START / STEP_END | 步骤 |
| TOOL_CALL / TOOL_RESULT | 工具调用 |
| TEXT / MESSAGE / CONTENT | 正文增量 |
| DONE / END | 正常完成 |
| ERROR | 流内错误 |
| HEARTBEAT | 代理保活 |

未知事件必须忽略或上报安全诊断，不得导致整轮失败。

### AI-032 完成语义

- 只有收到 DONE/END 才能标记 completed；
- 流自然关闭但没有 DONE：中断；
- 连接抛错：异常交给调用方；
- 用户点击停止：aborted，不显示“输出中断”，不自动换模型；
- DONE 带 truncated：正文可读但不完整，保存时必须记录完整性。

### AI-033 错误前移

若响应 Content-Type 是 JSON，即使 HTTP 200，也必须立即作为错误处理，不能当 SSE 读完后再报“连接提前结束”。

## 6. 模型路由与降级

### AI-040 配置

前端 `config.json` 的 `insight`：

```json
{
  "bazi": {
    "configs": [
      { "skillName": "bazi" },
      { "skillName": "bazimbtifenxi-skill" }
    ]
  }
}
```

组顺序即降级顺序。

### AI-041 可降级

仅在尚未输出任何正文字符前，可因：

- 技能不可用；
- Agent 不可用；
- 网络连接失败；
- 服务端 5xx/404/429；

尝试下一组。

### AI-042 不可降级

- 已出现正文；
- 用户主动停止；
- 401/403/参数 4xx 等不可重试错误。

### AI-043 模型可配置

- 技能名由配置指定；
- 智能体名由配置指定；
- 精读使用独立基础 Agent；
- Agent 的 provider/model/temperature/maxTokens 在平台或数据库配置；
- 前端不写死模型名。

## 7. 精读

### AI-050 档位

- standard：标准解读；
- deep：精读。

同一门类的 conversationId 必须按档位区分，避免标准和精读共享同一会话后语义混乱。

### AI-051 配置

```json
{
  "enabled": true,
  "agentName": "insight-deep",
  "modules": {}
}
```

关闭时隐藏精读入口。

## 8. 页面体验

### AI-060 进度

- 显示已用时间；
- 显示当前稳定阶段；
- 可选展示清洗后的 thinking 摘要；
- 使用固定高度，避免逐 token 推动整页抖动；
- 长时间无事件显示“仍在生成”；
- HEARTBEAT 不作为模型进度。

### AI-061 刷新

刷新 AI 页：

- 恢复盘面和已有消息；
- 不自动重新调用模型；
- 只有用户再次明确点击 AI 才产生新请求。

### AI-062 长耗时

前端预计时间仅用于提示；真实首包、空闲和总超时由后端配置。

当前体验默认提示 3–10 分钟。

## 9. 保存

AI 完成后：

- 生成 `archive_entry`；
- 保存正文、conversationId、turnIndex、clientMessageId、contentHash；
- 保存实际使用的 skill/agent/model/provider、时间和截断事实；
- 同一 clientMessageId 幂等；
- 同一档案多次 AI 追加多条记录。

## 10. 验收矩阵

| 场景 | 期望 |
|---|---|
| admin 创建 session | 走 `/admin-api`，成功返回 ID |
| member 创建 session | 走 `/app-api` |
| 请求租户与会话不一致 | 401，不继续 AI |
| session 响应 data:null | 显示真实业务错误 |
| 聊天返回 JSON 401 | 立即显示未登录 |
| SSE 正常 | 进度、正文、DONE |
| SSE 断流 | 显示中断，可重试 |
| 用户停止 | aborted，不自动降级 |
| 无正文时第一组失败 | 尝试下一组 |
| 已出正文后失败 | 不换组 |
| 刷新页面 | 不自动调用 |
| 保存两次同一 clientMessageId | 只产生一条 |
| 标准与精读 | conversationId 分离，模型档位可追溯 |

## 11. 代码证据

- `agent-hlw-web/apps/pc/src/ai`
- `agent-cloud-mini/.../document/controller/app/AppInsightController.java`
- `agent-cloud-mini/.../controller/admin/insight/AdminInsightController.java`
- `agent-cloud-mini/.../document/insight`
- `agent-platform/agent-api/src/main/java/com/agent/api/controller/OpenChatController.java`
- `agent-platform` 的 ChatService、SSE 和模型适配层

## 12. 歧义

- 旧文档可能把平台地址直连 SSE 作为主流程；当前 PC 主流程是后端代理，浏览器不持有平台地址和令牌。
- 不同模型的 THINKING/PROGRESS 事件不完全一致；当前前端允许回退推断，但显式 PROGRESS 优先。
