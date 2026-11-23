# Agent 平台控制台功能设计

> 文档状态：current  
> 责任域：Agent 平台  
> 最后核对：2026-11-10  
> 关联需求：AGT  
> 代码证据：`agent-ai-web/src`、`agent-platform/agent-api`  
> 测试映射：admin-agent-platform 套件

## 1. 入口

`agent-ai-web` 当前页面：

| 页面 | 路由 |
|---|---|
| 概览 | `/dashboard` |
| 智能对话 | `/chat` |
| 会话管理 | `/conversation` |
| Agent 配置 | `/agent` |
| 知识库 | `/knowledge` |
| 技能管理 | `/skill` |
| 模型管理 | `/model` |
| 对外接口 | `/openapi` |
| 调用日志 | `/log` |

## 2. Agent

### AGT-001 Agent 配置

Agent 至少包括：

- 名称；
- 类型和推理范式；
- 提示词；
- 模型绑定；
- 工具；
- 知识库；
- 输出和超时参数；
- 启停状态。

### AGT-002 唯一标识

`agent_config.name` 是稳定引用名。修改配置不得改变已部署技能对 Agent 名称的引用；删除前检查引用。

## 3. 技能

### AGT-010 扫描

- 从技能根目录扫描 `SKILL.md`；
- 增量同步数据库；
- 查看资源；
- 启停和删除；
- 未入库技能不能直接用于线上对话。

### AGT-011 对话路由

```text
POST /open/v1/skills/{name}/chat
POST /open/v1/agents/{name}/chat
```

技能端点由后端绑定基础 Agent；Agent 端点直接指定 Agent。

## 4. 模型与 Provider

### AGT-020 Provider

- 保存协议、Base URL 和密钥；
- 支持 OpenAI、Anthropic、DashScope、火山、Ollama 等兼容层；
- 密钥不返回明文；
- 支持连通性验证和模型发现。

### AGT-021 模型

- 与 Provider 关联；
- 支持上下文、最大输出、类型和能力；
- 支持启停、批量导入、验证和探测；
- 支持热更新。

### AGT-022 模型切换影响

切换模型可能改变结构、措辞、工具习惯、首 token 延迟和截断风险。

验收不要求逐字一致，但要求：

- 协议正常；
- 必选结构完整；
- 不泄漏系统提示词；
- 不越权使用工具；
- 能追溯实际模型。

## 5. 知识库与文件

### AGT-030 知识库

- 创建、删除；
- 文档上传、解析、切片；
- 检索；
- Agent 绑定；
- 文件生命周期。

### AGT-031 隔离

- 租户、Agent、知识库之间不得越权检索；
- 删除知识库后不再返回其结果；
- 无知识库时普通对话仍能继续。

### AGT-040 文件

- multipart 上传；
- URL、内容和下载；
- 分页和统计；
- 删除；
- 大小和 MIME 限制；
- 私有文件访问控制。

## 6. 会话、SSE 和日志

### AGT-050 会话

- 查询会话；
- 获取消息；
- 修改标题；
- 删除；
- 区分 conversation ID 和 request ID。

### AGT-051 SSE

统一事件：

- THINKING/REASONING；
- PROGRESS；
- PLAN/STEP/TOOL；
- TEXT；
- DONE；
- ERROR；
- HEARTBEAT。

未知事件安全忽略；旧事件和不同模型事件做兼容映射。

### AGT-052 调用日志

- API 调用和 LLM 调用分开；
- Trace ID；
- 模型、token、耗时和成功/失败；
- 敏感内容脱敏；
- 支持按请求和会话排查。

## 7. 状态

| 场景 | 期望 |
|---|---|
| Agent 不存在 | 明确 4xx/5xx，不无限重试 |
| 模型不可用 | 按配置降级并记录实际模型 |
| 知识库为空 | 普通回答继续 |
| 技能扫描失败 | 保留旧库存量并显示错误 |
| IMAGE/AUDIO/VIDEO 自动验证不支持 | 返回 verifiable=false，不误判失败 |

## 8. 验收标准

- Agent 配置变更能反映到真实 AI 请求；
- 技能扫描后可用于对话，停用后不可用；
- Provider/模型可验证和热更新；
- 知识库和文件权限隔离；
- SSE 正常、错误、中断可区分；
- 日志可按 Trace ID 定位一次请求。

## 9. 代码证据

- `agent-ai-web/src/router/index.ts`
- `agent-ai-web/src/views`
- `agent-platform/agent-api/src/main/java/com/agent/api`

## 10. 待确认

- 移动端 `pages/agent` 当前仍显示“阶段 0”，其上线状态不等同于本控制台已全面可用。
- 开放 API 的实际鉴权开关必须结合当前环境确认。
