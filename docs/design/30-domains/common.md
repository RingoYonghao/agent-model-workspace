# 术数模块通用设计

> 文档状态：current  
> 责任域：术数算法  
> 最后核对：2026-11-10  
> 关联需求：DIV  
> 代码证据：`agent-hlw-web/apps/pc/src/ui/registry`、`agent-miniapp/src/modules`  
> 测试映射：divination 套件

## 1. 目标

五门（八字、紫微、六爻、奇门、大六壬）共享一组用户任务和后端边界，但每门的计算引擎、输入和盘面结构独立。

本文件定义共性；门类差异见 06–10。

## 2. 模块登记

### DIV-001 manifest

每门必须声明：

- `name`；
- 路由；
- 页面 component；
- accessCode；
- 门户导航属性；
- 首页 widget；
- `divination.type`；
- 回看路由函数。

### DIV-002 当前编号和顺序

| 顺序 | 门类 | type | Web accessCode |
|---:|---|---:|---|
| 1 | 八字 | 1 | `bazi` |
| 2 | 紫微 | 4 | `ziwei` |
| 3 | 六爻 | 5 | `liuyao` |
| 4 | 奇门 | 2 | `qimen` |
| 5 | 大六壬 | 3 | `daliuren` |

六爻 Web accessCode、小程序 module code 和两条菜单 code 已统一为 `liuyao`。
测试应断言模块名、accessCode 和菜单 code 一致；`divinationType=5` 仍是独立的档案门类编号。

## 3. 排盘接口

### DIV-010 统一路径

后端统一入口：

```text
POST /app-api/miniapp/paipan/{module}/cast
GET  /app-api/miniapp/paipan/modules
GET  /app-api/miniapp/paipan/modules/detail
POST /app-api/miniapp/paipan/{module}/derive
```

开发代理或自建部署也可通过 `/pan-api` 直连同一 sidecar。

### DIV-011 路径优先

`module` 以 URL path 为可信值，body 中的 module 会被覆盖，防止请求内部自相矛盾。

### DIV-012 请求版本

`X-Pan-Version` 缺省为 1；当前只接受 1。其他值返回参数错误。

### DIV-013 统一请求

```json
{
  "module": "bazi|ziwei|liuyao|qimen|daliuren",
  "subject": {
    "name": "...",
    "gender": "male|female"
  },
  "matter": {
    "kind": "...",
    "text": "..."
  },
  "time": {
    "calendar": "solar|lunar",
    "date": "YYYY-MM-DD",
    "time": "HH:mm",
    "leapMonth": false
  },
  "place": {
    "name": "...",
    "longitude": 120,
    "trueSolar": false
  },
  "options": {}
}
```

门类可按自身规则省略 `time`、`place` 或 `subject.gender`。

### DIV-014 统一响应

```json
{
  "chart": {},
  "engine": {
    "kind": "...",
    "version": "..."
  },
  "warnings": [
    {
      "code": "PAN_W001",
      "message": "..."
    }
  ],
  "costMs": 0
}
```

`warnings` 必须是数组；前端应容忍 `null` 或缺失，并归一化为空数组。

### DIV-015 错误

- 未装配模块：PAN001；
- 参数错误：PAN002；
- 引擎计算失败：对应引擎错误；
- 模块已下线：PAN008；
- 派生能力不支持：PAN009。

错误信息必须保留引擎可理解的原话，不能只显示“网络错误”。

## 4. 计算边界

### DIV-020 本地与后端引擎

- 小程序有本地计算工具，PC 可通过 sidecar/后端统一 API；
- 同一输入在同一引擎版本下应产生一致盘面；
- 前端只负责展示和派生排版，不自行再造一套排盘规则；
- 修改算法必须经过 golden、parity 和敏感边界测试。

### DIV-021 当前结果快照

档案保存“当时那张盘”，回看不得自动重排。

紫微运限是例外：本命盘保存，运限按目标日期实时派生且不落库。

### DIV-022 模块下线

下线模块：

- 新请求返回 PAN008；
- 首页、导航、入口按菜单/manifest 下架；
- 历史档案仍能按 data type 展示，但不提供不可用模块的跳转。

## 5. 用户任务

### DIV-030 首次排盘

1. 填写必要信息；
2. 选择口径；
3. 点击排盘；
4. 收到盘面；
5. 显示 warnings；
6. 允许保存、AI、精读、重新排盘。

### DIV-031 未登录动作

普通排盘允许未登录。点击保存或 AI 时：

- 打开登录；
- 登录后继续原动作；
- 表单和盘面不能丢失。

### DIV-032 档案保存

保存前要获取或创建档案 ID；保存后：

- 按钮变为已保存；
- 再点不重复建同一档案；
- AI 保存到同一 profile；
- 回看使用同一 id。

### DIV-033 AI

AI 首轮把盘面暂存为 session；后续追问只传 sessionId，详见 [AI 解读与 SSE](../10-capabilities/ai-insight-sse.md)。

## 6. 页面状态

每门至少具备：

- 初始表单；
- 表单校验错误；
- 计算中；
- 计算失败；
- 盘面成功；
- 保存中；
- 保存失败；
- 已保存；
- AI 未登录；
- AI 流式中；
- AI 中断/可重试；
- 档案回看；
- 档案结构不支持或降级。

## 7. 数据与档案约定

### DIV-040 inputMethod

当前档案通用枚举：

- `time`；
- `pillars`；
- `voice`；
- `photo`；
- `coins`；
- `number`；
- `manual`；
- `stroke`。

具体门类只允许其中一部分。

### DIV-041 时间精度

- 0：精确到分；
- 1：精确到时辰；
- 2：只有日期；
- 3：只有年月。

### DIV-042 真太阳时

档案记录：

- 是否启用；
- 秒级偏移；
- UTC 偏移；
- IANA 时区；
- DST 状态。

### DIV-043 删除

档案删除是逻辑删除；批量删除跳过不属于当前会员的 id，并返回实际删除数。

## 8. 验收标准

- 五门 API 路径、版本和 envelope 一致；
- 各门 chart 必填字段完整；
- warnings `null` 不导致异常；
- 下线模块不可绕过 cast/derive；
- 保存后回看不重算；
- AI 保存关联同一 profile；
- 结构不兼容时显示明确提示而非半张盘；
- 所有门类具有 golden/parity 或等价回归证据。

## 9. 代码证据

- `agent-hlw-web/apps/pc/src/pan/api.ts`
- `agent-hlw-web/apps/pc/src/modules/*/manifest.ts`
- `agent-cloud-mini/.../controller/app/paipan/PanCastController.java`
- `agent-cloud-mini/.../service/paipan/PanModuleRegistry.java`
- `agent-miniapp/sidecar`
