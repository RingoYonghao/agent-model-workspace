# 紫微斗数功能设计

> 文档状态：current  
> 责任域：术数算法  
> 最后核对：2026-11-10  
> 关联需求：ZIWEI  
> 代码证据：`agent-hlw-web/apps/pc/src/modules/ziwei`、`agent-miniapp/src/pages/ziwei`、`agent-miniapp/src/modules/ziwei`  
> 测试映射：divination 套件与紫微校验脚本

## 1. 入口

| 端 | 路由 |
|---|---|
| PC 排盘/本命/运限 | `/ziwei` |
| PC AI | `/ziwei/chat` |
| PC 命例库 | `/ziwei/history` |
| 小程序 | `/pages/ziwei/index`、`result`、`chat`、`history`、`table` |

## 2. 输入

### ZIWEI-001 基本信息

- 称呼；
- 性别男/女；
- 公历/农历；
- 日期；
- 时辰；
- 闰月；
- 出生地/经度；
- 真太阳时；
- 所问方向；
- 分组、标签、备注。

### ZIWEI-002 日期格式

引擎 `ZiweiForm.date` 使用不补零的 `YYYY-M-D`。起盘和运限必须使用同一个日期格式映射，避免起盘成功而运限报日期非法。

### ZIWEI-003 流派设置

| 设置 | 可选值 | 默认 |
|---|---|---|
| 闰月法 | 按下月、按本月、上下半月 | `next` |
| 换限 | 虚岁、周岁 | `nominal` |
| 小限 | 农历虚岁、公历虚岁 | `lunar` |
| 庚干四化 | 阳武阴同、阳武同阴、阳武府同、阳武府相、阳武同相 | `GYWYT` |
| 晚子时 | 算次日、算当日 | `next-day` |
| 夏令时 | 自动/开/关 | `false` |

### ZIWEI-004 选项公式

提交时统一映射为：

```json
{
  "lateZishi": "next-day",
  "applyDst": false,
  "school": {
    "leapRule": "next",
    "ageBasis": "nominal",
    "minorAgeBasis": "lunar",
    "gengSihua": "GYWYT"
  }
}
```

### ZIWEI-005 摘要

只展示偏离默认的口径，全部默认时显示“默认口径”。

## 3. 本命盘

### ZIWEI-010 基本结果

- 公历生日；
- 农历生日；
- 干支纪年；
- 子平四柱，仅展示；
- 出生时辰和时辰范围；
- 命宫、身宫；
- 命主、身主；
- 节气/交节；
- 五行局；
- 真太阳时和 DST 回执；
- 本次采用流派。

### ZIWEI-011 十二宫

每宫：

- 宫名；
- 天干、地支；
- 是否身宫；
- 大限区间；
- 大限干支；
- 主星；
- 辅星；
- 杂曜；
- 星曜亮度；
- 生年四化；
- 小限岁数。

### ZIWEI-012 宫位布局

方盘固定：

```text
巳 午 未 申
辰 中 中 酉
卯 中 中 戌
寅 丑 子 亥
```

中宫占 2×2 展示命主信息。

### ZIWEI-013 视图

- 三合：主星、亮度、辅助星、四化；
- 四化：各宫禄权科忌；
- 飞星：本宫宫干飞出的四化、飞入本宫和自化。

### ZIWEI-014 空宫

无主星时显示空宫，并提示借对宫参断。

## 4. 运限

### ZIWEI-020 六层

当前 PC 代码支持：

- 大限；
- 小限；
- 流年；
- 流月；
- 流日；
- 流时。

### ZIWEI-021 派生 API

```text
POST /app-api/miniapp/paipan/ziwei/derive
body: { module: "ziwei", kind: "horoscope", form, targetDate, timeIndex }
```

### ZIWEI-022 不落库

本命盘保存；运限按目标日期和 timeIndex 实时计算，不写入档案。

### ZIWEI-023 时间轴

主链为大限 → 流年 → 流月 → 流日 → 流时。

小限与流年并行，使用次要标记/虚线框，不混为同一叠加层。

### ZIWEI-024 默认计算

排盘成功后自动按当前日期拉取一次运限；换目标日期后重新计算。

## 5. 档案

### ZIWEI-030 保存内容

- `divinationType=4`；
- 原始 ZiweiForm；
- 本命 chart；
- chartTime；
- savedAt。

### ZIWEI-031 回看

- 本命盘直接使用 chart_snapshot；
- 表单从 `settings` 或小程序旧 `school` 迁移；
- 无口径信息时按默认口径显示并标记 degraded；
- 运限回看时按今天重新派生，不能宣称是历史盘。

## 6. AI

AI 首轮上下文包括：

- 十二宫；
- 主辅星；
- 生年四化；
- 三方四正；
- 大限和当前运限；
- 命主所问方向。

精读与标准解读共用同一盘面，差异在基础 Agent/模型与提示词深度。

## 7. 状态

| 状态 | 期望 |
|---|---|
| 本命排盘成功 | 十二宫与三视图可用 |
| 运限失败 | 本命盘仍可用，显示局部错误 |
| 旧档案缺口径 | 标记降级，不静默伪装 |
| 飞星/运限不支持 | 显示能力缺失，不造数据 |
| AI 未登录 | 登录后继续 |

## 8. 验收标准

- 日期格式与引擎一致；
- 五种庚干四化映射正确；
- 晚子时/闰月/换限/小限口径改变会产生预期差异；
- 三合、四化、飞星视图数据来源一致；
- 运限不改变本命快照；
- 旧档案可迁移或明确降级；
- AI 保存后历史可见。

## 9. 代码证据

- `agent-hlw-web/apps/pc/src/modules/ziwei/lib`
- `agent-hlw-web/apps/pc/src/modules/ziwei/ui`
- `agent-miniapp/src/pages/ziwei`
- `agent-miniapp/src/utils/ziwei`
- `agent-miniapp/sidecar`

## 10. 歧义

- manifest 注释仍称运限和飞星“未完成”，但当前页面已有六层运限和飞星代码。以当前代码为准。
- 旧开发文档对流派默认值和当前 PC 默认值的表述需要以 `constants.ts` 为准。
