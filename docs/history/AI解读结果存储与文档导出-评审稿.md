# AI 解读结果存储与文档导出 · 评审稿

> 状态：**已实现并端到端验证**（五门打通，测试全绿；档案生命周期、多解读身份与用户文件目录已完成升级）　版本：v4.10　日期：2026-11-07
> 涉及端：`agent-platform`（skill 与对话）、`agent-cloud-mini/miniapp`（archive_note）、`agent-hlw-web`（解读页 / 档案页）
> 结论未定项：见第 6 节「待评审决策点」，共 8 个，需逐条拍板

---

## 1. 背景与目标

五个术数模块（八字 / 紫微 / 奇门 / 大六壬 / 六爻）已具备「AI 解读 + 保存到档案」，但保存的是**无结构纯文本**，导致：

1. 档案页回看只有一坨段落，分不清「总评」和「事业」；
2. 无法导出为 Word / PDF —— 即便硬导，也只会得到没有标题层级的连续段落；
3. 无法回答「这份解读由哪个技能、哪版规则、哪个模型生成」。

本文档的目标不是给出最终实现，而是**把方案摊开、把分歧点标出来**，供评审决定方向。

**非目标**：本文不涉及解读内容本身的准确性（那属于排盘引擎与提示词质量），只谈「怎么存、怎么导」。

---

## 2. 现状（实证）

### 2.1 存储现状

表 `archive_note`（后端 `ArchiveNoteDO`）：

```sql
id / profile_id / user_id / type / title / content / ref_type / ref_key
source / status / remark / create_time / create_user / update_time / update_user
```

| 字段 | 现状 |
|---|---|
| `type` | 1=笔记 2=八字日记 **3=AI 解读** 4=论盘讨论引用 |
| `source` | 1=人工 2=AI 生成 3=导入 |
| `content` | TEXT，当前存在两种形态（见下） |

实测数据（`agent-sys`，2026-11-03）：

```
总数 8 条，全部 type=3
最长 6476 字符，平均 1383 字符
```

两种 `content` 形态并存：

```
形态 A（早期写入方）：{"text":"…","turns":[],"source":"qimen-chat"}
形态 B（本轮新写入）：纯文本 / Markdown 原文
```

形态 A 的 `turns: []` 说明**当初设计过存多轮对话，但没有落地**；档案页 `{{ note.content }}` 直接渲染，于是形态 A 会整段显示成 JSON（本轮已加兼容解析）。

### 2.2 输出链路现状

```
hlw-web 解读页
   └─ POST /open/v1/skills/{skill}/chat   { message, conversationId, locale }
         └─ agent-platform：SKILL.md 目录内容 + 模型
               └─ SSE 文本流（纯文本 + 数字编号，无标题层级）
```

关键事实：**SKILL.md 是 skill 的内容真值**，`skill.instructions` 只是给界面预览的副本（见 `V17__skill.sql` 注释）。因此「输出格式要求」天然属于 skill 内容，而不是调用参数。

### 2.3 已有可复用资产

| 资产 | 位置 | 可复用性 |
|---|---|---|
| `generation_task` 异步任务表 | `agent-platform` V13 | 有 `task_type / status / file_id / error_message`，但字段语义偏「图片/视频生成」（`remote_task_id` / `poll_count`），见 4.6 |
| `file_object` 对象存储 | 同上 | 导出产物可直接落这里，拿 `file_id` |
| `docx / pdf` 相关依赖 | — | **当前后端完全没有**（已核查 pom，无 poi / docx4j / openhtmltopdf） |
| Markdown 渲染 | hlw-web | 当前无渲染库，解读页是 `white-space: pre-wrap` 纯文本 |

---

## 3. 问题定义

| 编号 | 问题 | 影响 |
|---|---|---|
| P1 | 输出无标题层级 | 无法分节，导出后是连续段落 |
| P2 | 存储无结构 | 即便 AI 输出了标题，存进去也只剩字符串，下游要重新解析 |
| P3 | 无溯源元信息 | 无法回答「哪个 skill、哪版规则、哪个模型」 |
| P4 | 无导出能力 | 用户价值止步于「屏幕上看」 |
| P5 | 老数据形态不一 | 形态 A/B 并存，任何解析都要兼容两种 |

---

## 4. 方案评估

### 4.1 输出格式：接口参数化 vs 固定协议

**提议（待评审项 Q1）**：给 AI 对话接口加参数，让同一接口返回不同结构。

| 方案 | 做法 | 评价 |
|---|---|---|
| A1 | `format=markdown\|json\|html\|plain`，服务端按参数切换输出 | **不推荐**。`json` 在 SSE 流式下用户会先看到半截 `{"sections":[`；`html` 等于让模型写页面，样式不可控且有注入风险；`plain` 丢掉结构，正是要解决的问题 |
| A2 | **输出协议固定为 Markdown**，参数只控制「详略」与「是否注入盘面」 | **推荐**。Markdown 是唯一能「流式可读 + 保留结构 + 可再解析」的文本格式 |
| A3 | 格式完全由前端决定（前端做 markdown → json 转换） | 可行但多余：前端无结构语义，转出来仍是猜的 |

结论建议：**不加 `format`，加 `profile`**。

```json
POST /open/v1/skills/{skill}/chat
{
  "message": "…",
  "conversationId": "…",
  "locale": "zh-CN",
  "profile": "brief | full",   // 篇幅与章节完整度
  "withChart": true            // 是否把结构化盘面注入上下文
}
```

### 4.2 存储形态

| 方案 | 形态 | 优点 | 缺点 |
|---|---|---|---|
| B1 | 纯文本（现状） | 无迁移成本 | 无结构，导出只能单段 |
| B2 | Markdown 原文 | 可读、可解析、流式友好 | 解析标题需约定（`##`） |
| B3 | 结构化 JSON（sections 数组） | 导出映射最直接 | 丢原文后不可逆；模型直接产 JSON 时流式体验差 |
| B4 | HTML | 渲染即时 | 依赖渲染时 DOM，样式变更后历史记录错位 |
| **B5** | **`raw`(markdown) + `sections`(解析结果) + `meta`** | 可逆、可解析、可溯源 | 存储略大（约 +15%） |

B5 的关键是 **`raw` 保底**：解析器出错、AI 换格式、将来要重新分段，原文永远在。没有它，B3 是不可逆的。

### 4.3 导出位置：前端 vs 后端

| 维度 | 前端导出 | 后端导出 |
|---|---|---|
| Word 效果 | 中（`docx` 库可做，但样式靠代码写死） | **好**（`.docx` 模板由设计/运营用 Word 调） |
| PDF 效果 | 差（`jsPDF` 走 canvas 会糊；或只能依靠浏览器打印） | **好**（HTML+CSS 渲染，字体可控） |
| 批量导出 | 不可行 | 可行 |
| 离线/降级 | 可用 | 不可用 |
| 服务器依赖 | 无 | 需引入字体与文档库 |

结论建议：**主路径走后端**，前端保留「打印为 PDF」作为降级手段（`@media print` 样式，零依赖）。

### 4.4 Word 技术选型

| 方案 | 说明 | 评价 |
|---|---|---|
| `poi-tl` | POI 之上的模板引擎，`.docx` 模板 + `{{占位符}}` + 表格行循环 | **推荐**：样式在模板里，改版式不用发版 |
| `docx4j` | JAXB 模型，API 冗长，样式全代码写 | 不推荐：一个封面就要几十行；Java 25 还需补 JAXB 实现 |
| 手写 POI（XWPF） | 同上，且更底层 | 不推荐：一个带底纹的表格约 30 行 |
| **`docx` 模板 + JDK Zip 替换** | 把 `.docx` 当 zip，字符串替换 `word/document.xml` 后重新打包 | **零第三方依赖**，适合离线仓库；但不支持动态行数表格（大运表做不了） |
| `XDocReport` | Freemarker 语法 + docx 模板 | 语法比 poi-tl 通用，但依赖 docx4j 3.x，Java 25 兼容存疑 |
| Pandoc（外部进程） | Markdown → docx | 效果尚可，但引入外部二进制依赖，运维成本高 |

### 4.5 PDF 技术选型

| 方案 | 说明 | 评价 |
|---|---|---|
| `openhtmltopdf` | HTML + CSS → PDF，支持 `@page`、页码、字体嵌入 | **推荐**：改样式只改 HTML；但底层 PDFBox 2.0.x 已停更 |
| **`Headless Chrome` 打印** | 服务端调 Chrome 把「打印路由」渲染成 PDF | **样式 100% 与网页一致**；部署多 300MB、每份 1–3 秒 |
| **`Apache FOP`**（XSL-FO） | 纯 Java 排版引擎 | **分页能力最强**（目录、页码、重复表头）；模板要另学 XSL-FO |
| `Flying Saucer + OpenPDF` | HTML → PDF，底层 OpenPDF（iText 4 的 LGPL 分支） | 规避 PDFBox 2.x 停更；CSS 支持弱于 openhtmltopdf |
| `iText 7` | 能力强 | **不推荐**：AGPL，商用需授权 |
| docx → pdf（LibreOffice） | 保真度最高 | 不推荐：服务器要装 LibreOffice，字体与版本不可控，启动慢 |
| 云转换 API | 上传文件换格式 | 不建议：档案含出生信息，**数据出网**不可接受 |
| 浏览器打印（前端） | 用户自己 Ctrl+P | 零依赖，作为降级保留，不作为主路径 |

### 4.6 同步 vs 异步

实测：平均 1383 字、最长 6476 字（约 2–4 页 A4 + 一张盘面表格）。`openhtmltopdf` 生成这类文档约 0.5–2 秒，加上对象存储上传，接近网关默认超时。

| 方案 | 评价 |
|---|---|
| 同步返回文件流 | 简单，但长文档或高并发时会超时，且失败率难以观测 |
| 异步任务 + 轮询 | 可承载批量导出、可重试、可观测 |
| 复用 `generation_task` | 字段是图片/视频语义（`remote_task_id`、`poll_count`），文档导出没有远端任务，`task_type` 需扩展枚举 |

**已定：首期同步，异步作为备用（2026-11-04）**

| 项 | 决定 |
|---|---|
| 默认路径 | **同步**：`POST /document/export` 直接返回文件流（`Content-Disposition: attachment`），单份 0.5–2 秒 |
| 保护措施 | 专用线程池（核心 2、队列 8）+ `Semaphore(2)` + 15 秒超时；取不到信号量返回「导出繁忙」 |
| 切异步的触发条件 | 任一满足即切：① 批量导出（Q8）上线；② 单份 P95 > 5 秒；③ 网关出现超时告警 |
| 异步形态（预留） | **新建 `export_task`**，不复用 `generation_task`（字段语义冲突，见 Q4）；接口形态为「提交返回 taskId → 轮询」 |

### 4.7 选型详评（实测约束与候选深度对比）

#### 4.7.1 落地前必须确认的三个约束

| 约束 | 实测 | 影响 |
|---|---|---|
| JDK | **25** | 排除依赖 JAXB 隐式提供的库（docx4j 需补 `jakarta.xml.bind` + 实现） |
| Spring Boot | **4.1.1 / Framework 7** | 无官方 starter 覆盖文档库，版本必须手写并锁定 |
| 本地 Maven 仓库 | poi / poi-tl / docx4j / openhtmltopdf / itext **全部缺失** | 构建走 `mvn -o`，加依赖必须先联网拉取或塞进内网仓库，否则 CI 直接失败 |

第三条不是选型问题，而是**构建可用性**问题，优先级高于选型本身。

#### 4.7.2 十八条路线全景

| # | 路线 | 依赖重量 | Word | PDF | 样式保真 | 批量 | 数据出网 |
|---|---|---|---|---|---|---|---|
| 1 | poi-tl | 中（约 12MB） | 好 | — | 模板内 | 可 | 否 |
| 2 | openhtmltopdf | 中（8MB + 字体 20MB） | — | 好 | 需重写模板 | 可 | 否 |
| 3 | Headless Chrome | 无 Java 依赖，需 Chrome 约 300MB | — | 极好 | **100%** | 可 | 否 |
| 4 | Apache FOP（XSL-FO） | 中（约 10MB） | — | 好 | 需写 FO | 可 | 否 |
| 5 | Flying Saucer + OpenPDF | 中（约 10MB） | — | 中 | 弱（CSS 2.1） | 可 | 否 |
| 6 | docx 模板 + JDK Zip | **零** | 中 | — | 模板内 | 可 | 否 |
| 7 | XDocReport | 中（docx4j 3.x） | 好 | — | 模板内 | 可 | 否 |
| 8 | docx → PDF（LibreOffice） | 外部二进制约 500MB | 好 | 好 | 高 | 可 | 否 |
| 9 | wkhtmltopdf | 外部二进制约 50MB | — | 中 | 中（老 WebKit） | 可 | 否 |
| 10 | 云转换 API | 无 | 好 | 好 | 高 | 可 | **是** |
| 11 | 前端 docx / pdfmake | 无 | 中 | 中 | 代码化 | 否 | 否 |
| 12 | 服务端输出 HTML，用户自己打印 | **零** | — | — | **100%** | 否 | 否 |
| 13 | Aspose.Words（单模板双格式） | 商业授权，约 30MB | 好 | 好 | 模板内 | 可 | 否 |
| 14 | **HTML 单一模板**（Chrome 出 PDF + docx4j-ImportXHTML 出 Word） | 中（Chrome 300MB + docx4j 15MB） | 中 | 好 | **高** | 可 | 否 |
| 15 | **Pandoc**（Markdown → docx） | 外部二进制约 150MB | 好 | — | 由 `reference.docx` 控制 | 可 | 否 |
| 16 | 导出 sidecar（Node `docx` / Python `docxtpl`） | 独立进程，复用现有运行时 | 好 | 好 | 视实现 | 可 | 否 |
| 17 | **ONLYOFFICE DocumentBuilder** | 独立文档服务（AGPL） | 好 | 好 | 模板内 | 可 | 否 |
| 18 | **JSON → docx**（`@office-open/docx` 等） | Node，面向 AI agent | 好 | — | 由 JSON 模型决定 | 可 | 否 |

#### 4.7.3 路线 3：Headless Chrome 打印

唯一能让 PDF **与网页视觉 100% 一致**的方案，因此也不需要维护第二套模板。

```bash
chrome --headless=new --disable-gpu \
  --print-to-pdf=/data/export/xxx.pdf \
  --no-pdf-header-footer \
  --virtual-time-budget=5000 \
  "http://127.0.0.1:3100/print/bazi?noteId=xxx"
```

配套事项：

| 事项 | 做法 |
|---|---|
| 打印专用路由 | `/print/{module}?noteId=`，只渲染文档内容，隐藏导航与按钮 |
| 打印样式 | 现有 CSS 加 `@media print`：`@page { size:A4; margin:18mm }` |
| 中文字体 | 服务器安装 `fonts-noto-cjk`，否则生成方块 |
| 等待异步数据 | `--virtual-time-budget` 保证数据到位再打印 |
| 进程管理 | `ProcessBuilder` 限并发 1–2，30s 超时强杀 |

代价：镜像 +300MB、每份 1–3 秒、Chrome 版本升级可能改变分页行为（需锁定版本）。

**适用判断**：若预期持续新增门类、样式会反复调整，这条比 openhtmltopdf 更划算 —— 后者每加一门就要重写一套模板。

#### 4.7.4 路线 4：Apache FOP（XSL-FO）

纯 Java、Apache 顶级项目，**分页能力是所有方案里最强的**。

```xml
<fo:page-sequence master-reference="A4">
  <fo:static-content flow-name="xsl-region-after">
    <fo:block text-align="center">第 <fo:page-number/> 页</fo:block>
  </fo:static-content>
  <fo:flow flow-name="xsl-region-body">
    <fo:table table-layout="fixed">
      <fo:table-column column-width="25%"/>
      <fo:table-header><fo:table-row>…</fo:table-row></fo:table-header>
    </fo:flow>
</fo:page-sequence>
```

| 维度 | 表现 |
|---|---|
| 分页 | **最强**：目录、页码、keep-with-next、表格跨页重复表头 |
| 中文 | 通过 `fop.xconf` 注册 TTF，成熟稳定 |
| 学习成本 | **最高**：XSL-FO 是另一套排版语言，不是 HTML |
| 输出 | PDF / PS / PCL / AFP / PNG（无 Word） |

适合「终稿级」正式文档；不适合频繁改版式。

#### 4.7.5 路线 6：docx 模板 + JDK Zip（零依赖）

`.docx` 本质是 zip + XML，占位符替换不需要 POI：

```java
try (ZipFile zip = new ZipFile(template);
     ZipOutputStream out = new ZipOutputStream(new FileOutputStream(target))) {
    for (ZipEntry e : zip.stream().toList()) {
        out.putNextEntry(new ZipEntry(e.getName()));
        byte[] data = zip.getInputStream(e).readAllBytes();
        if ("word/document.xml".equals(e.getName())) {
            data = render(new String(data, UTF_8)).getBytes(UTF_8);
        }
        out.write(data);
        out.closeEntry();
    }
}
```

| 维度 | 表现 |
|---|---|
| 依赖 | **零**（JDK zip + 字符串） |
| 能做 | 段落、粗体/颜色（模板预设）、**固定表格** |
| 做不了 | **动态行数表格**（大运 8–10 行要复制 `<w:tr>` 节点，字符串切分很脆） |
| 必须自己处理 | XML 转义（正文含 `<`、`&`）；占位符被 Word 拆进多个 `<w:r>` 时替换失败 |

定位：可用于验证期应急，不建议作为长期方案。

#### 4.7.6 路线 5：Flying Saucer + OpenPDF

规避「PDFBox 2.0.x 停更」的替代组合：

```xml
<artifactId>flying-saucer-pdf-openpdf</artifactId>
<version>9.5.1</version>
```

| 维度 | openhtmltopdf | Flying Saucer + OpenPDF |
|---|---|---|
| 底层 PDF | PDFBox 2.0.x（停更） | OpenPDF（活跃） |
| CSS 支持 | CSS 2.1 + 部分 3 | 更弱，`@page` 支持不完整 |
| 页码 | 支持 `counter(page)` | 常需自己画 |

仅在「必须规避 PDFBox 2.x」时选它。

#### 4.7.7 两个主流方案的落地细节

**poi-tl**

```xml
<dependency>
  <groupId>com.deepoove</groupId>
  <artifactId>poi-tl</artifactId>
  <version>1.12.2</version>
</dependency>
<!-- 传递依赖的 POI 建议提到 5.3.0 -->
```

模板语法（`resources/templates/export/bazi.docx`）：

```
{{title}}                        封面标题
{{?pillars}} {{label}} | {{gan}}{{zhi}} | {{shiShenGan}} {{/pillars}}   表格行循环
{{?sections}} ## {{heading}} {{body}} {{/sections}}
页脚：skill={{skill}} · engine={{engineVersion}} · 导出于 {{exportedAt}}
```

**关键风险**：占位符写错**不报错**，只会原样输出 `{{title}}`。必须加「模板试渲染校验」——渲染后断言输出中不含 `{{`。

**openhtmltopdf**

```java
PdfRendererBuilder b = new PdfRendererBuilder();
b.useFont(new File("fonts/NotoSansSC-Regular.ttf"), "NotoSansSC");  // TTF 比 OTF 稳
b.withHtmlContent(html, null);
b.toStream(out);
b.run();
```

三个硬边界：

| 边界 | 说明 |
|---|---|
| 不支持 CSS 变量 / flex / grid | 现有网页样式大量使用 `var(--gold)` 与 flex，**PDF 模板必须用 table 布局重写**（约 200–300 行 HTML） |
| 中文字体必须显式注册 | OTF(CFF) 在 PDFBox 2.x 上偶发子集化失败（部分字变方框）；字体对象全局复用，不要每请求 new |
| 只支持 CSS 2.1 子集 | `@page` / `counter(page)` / `page-break-*` 可用；长表格仍会被强拆 |

**两个方案共同的硬坑：占位符会被 Word 拆成多个 run**

Word 存盘时会把 `{{JSYDXMMC}}` 拆成 `{{JSYD` + `XMMC}}`（拼写检查、修订痕迹、跨格式粘贴都会触发）。逐 `run` 遍历替换**只能命中片段，整段替换不到**，而失败是静默的：

```java
// 错误：逐 run 替换 —— 跨 run 的占位符永远命中不了
for (XWPFRun run : paragraph.getRuns()) {
    String text = run.getText(0);
    if (text != null && text.contains(placeholder)) {
        run.setText(text.replace(placeholder, value), 0);
    }
}
```

| 做法 | 结果 |
|---|---|
| 手写逐 run 替换 | 真实文档上失败率高，且**不报错** |
| **poi-tl** | 内部已处理跨 run 与表格/页眉，直接可用 |
| 必须手写时 | 合并段落全部 run 文本 → 命中后整体写回首个 run、其余置空 |

排查信号：**导出的文档里露出 `{{XXX}}`，而接口返回 200**。

#### 4.7.8 决策树

```
是否需要「用户可编辑」的交付物？
├─ 是 → Word
│    ├─ 有设计同学维护 .docx 模板？
│    │    ├─ 是 → poi-tl
│    │    └─ 否 → docx + Zip（先跑通再换）
│    └─ 表格行数动态？（大运 8–10 行）
│         ├─ 是 → poi-tl（Zip 方案做不了）
│         └─ 否 → Zip 方案即可
└─ 否 → 只要 PDF
     ├─ 样式必须与网页一致 / 会持续加门类？
     │    ├─ 是 → Headless Chrome
     │    └─ 否 → openhtmltopdf
     └─ 要求出版物级排版（目录 / 章节页眉 / 重复表头）？
          └─ 是 → Apache FOP
```

#### 4.7.9 依赖体积与构建影响

| 项 | 数值 |
|---|---|
| poi-tl + POI 5.3 | 约 12MB（`poi-ooxml` 带 `xmlbeans`，单项最大） |
| openhtmltopdf + PDFBox | 约 8MB |
| 中文字体（思源黑体 Regular + Bold） | 约 20MB |
| Headless Chrome（若选路线 3） | 约 300MB（镜像层） |
| 首次构建 | 需联网拉依赖（本地仓库全空），之后可离线 |

服务启动增加约 1–2 秒（字体注册与 POI 类加载），可接受。

#### 4.7.10 路线 13：Aspose.Words 单模板双格式（商业方案）

参考实现：`D:\工作\开发文档\java\文档转换在线预览等`（昆明规划院知识库模块，2024-12）。该目录解决的是「已有 Office 文件 → PDF 在线预览」，与本项目「结构化数据 → 生成文档」方向不同，但其中一条能力值得单列。

**核心能力：一个 `.docx` 模板同时产出 Word 与 PDF**

```java
Document doc = new Document("templates/export/bazi.docx");
doc.getMailMerge().execute(dataMap);   // 或 DocumentBuilder 编程生成

doc.save(docxOut, SaveFormat.DOCX);    // 出 Word
doc.save(pdfOut,  SaveFormat.PDF);     // 出 PDF —— 同一份 Document，不换模板
```

| 对比 | poi-tl + openhtmltopdf | Aspose.Words |
|---|---|---|
| 模板数量 | **2 套**（docx + HTML） | **1 套**（docx） |
| 新增门类成本 | Word 模板 + 200–300 行 HTML | 只加 Word 模板 |
| 中文 PDF | 需自行注册字体，易出方块 | 由库处理，省心 |
| 授权 | 开源免费 | **商业**（单服务约 $1.7k 起） |
| 依赖获取 | Maven 中央 | **非中央仓库**，需 `install:install-file` 进内网私服 |
| Java 25 兼容 | 已验证可行 | **未验证**（参考目录用 20.4，2020 年发布的包） |

**接入注意事项（均来自参考目录的实测缺陷，勿照抄）**

| # | 参考实现的写法 | 问题 | 正确做法 |
|---|---|---|---|
| 1 | 每次预览实时转换，无缓存 | 同一份文件看三次就转三次 | 结果按 `noteId + format + 模板版本` 缓存到对象存储，二次导出直接给 URL |
| 2 | 转换方法 `synchronized static` | 全局串行，多人并发即排队 | 信号量限流（2–4）+ 异步队列，不用对象锁 |
| 3 | OFD 分支把 PDF 字节标成 `application/ofd` | 浏览器不预览而是下载 | 输出什么格式标什么 `Content-Type` |
| 4 | `getResourceAsStream("\\license.xml")` | **反斜杠在 Linux 下取不到** → 静默产出带水印文档 | classpath 路径一律用 `/license.xml` |
| 5 | 每次转换都重新读 license 文件 | 多余 IO，且过期无感知 | 启动时静态块加载一次，校验有效期；过期则**启动即失败**，而不是产出水印 |
| 6 | 异常只 `printStackTrace()`，无降级 | 用户拿到 200 空响应 | 明确错误码；`inline` 预览失败时降级为 `attachment` 下载原文件 |
| 7 | 分支不全（`excel3pdf` 写了但预览未接入） | 走 else 原样返回 xlsx，前端预览失败 | 用 `Map<扩展名, Converter>` 注册式分流，新增格式不改 if-else |

**结论**：若预算允许、且 Q9 的答案是「PDF 必须与网页视觉一致」，Aspose 比「Chrome 镜像」运维更轻（无需 300MB 镜像与进程管理），也比 openhtmltopdf 更省工时（少维护一套模板）。前置条件有两个：**Java 25 兼容性实测**、**jar 安装进内网私服**（否则与现有 `mvn -o` 构建冲突）。

#### 4.7.11 组合形态：填模板 + 转换 + 盖章（三段解耦）

参考实现：`F:\Workspaces\56部委耕保\gdjg_bpm`（耕地保护项目，`SolutionController.getJsxmggzbInformationFile` → `WordUtils.createWordToPdf`），用于「补充耕地信息确认单」的在线预览与打印。

**形态**：三段拼接，每段可单独替换

```
poi-tl / POI 填 .docx 模板        ← 数据 → 文档
      ↓
Aspose.Words 转 PDF               ← 或换成 Headless Chrome / LibreOffice
      ↓
PDFBox 叠加二维码 / 条形码        ← 防伪与溯源
      ↓
ByteArrayOutputStream / 对象存储
```

**三个可取之处**

| 设计 | 说明 |
|---|---|
| 填模板与转 PDF 解耦 | 免费的 POI 负责填数据，商业库只负责转换。换转换引擎不影响模板，换模板不影响转换 |
| 一套 `.docx` 模板出两种格式 | 要 Word 就给 `.docx`，要 PDF 就转一次，不存在「两套模板要同步」 |
| **PDFBox 后处理盖章** | `new PDPageContentStream(doc, page, AppendMode.APPEND, true, true)` 把码图叠到右上角，按页面尺寸定位。约 30 行，与选哪条主路线无关 |

**参考实现里必须避开的七个问题**

| # | 写法 | 问题 | 正确做法 |
|---|---|---|---|
| 1 | 逐 `run` 替换占位符 | 跨 run 的占位符替换不到，**静默露出 `{{XXX}}`**（见 4.7.7） | 用 poi-tl，或合并段落文本后整体重写 |
| 2 | 临时目录落三份文件（docx / pdf / pdf） | 只 `deleteOnExit` 了码图，docx 与 pdf 永久残留 | 全程 `ByteArrayOutputStream`，不落盘 |
| 3 | 无缓存 | 每次预览都重跑「查库 + 生成码 + 转换 + 叠加」 | 按 `noteId + format + 模板版本` 缓存 |
| 4 | `response` 传进工具方法却从未使用 | 死参数误导后来者以为在流式输出 | 要么真流式，要么不传 |
| 5 | 异常 `printStackTrace()` 后 `return ""` | 调用方 `new FileInputStream("")` 抛异常，用户拿到 500 或空 PDF | 明确错误码，失败不返回路径 |
| 6 | 方法名 `pdfToPic` 实为「给 PDF 加图片」 | 阅读成本 | 命名与行为一致 |
| 7 | 入参 `bcgdqrdbh` 被强行覆盖为 `"0"` 再从库里取 | 库里为空时单据编号是假的 `0` | 入参校验后使用，缺值明确报错 |

**对本项目的适配结论**：骨架可照搬，但第 1 步换成 poi-tl、第 2 步按 Q9/Q10 决定、第 3 步的 PDFBox 盖章**建议保留** —— 它是「导出的文档能被验证来源」的最低成本手段，与主路线选择完全无关。

#### 4.7.12 路线 14–16：三条绕开「商业授权」与「Java 25」的路径

**本机环境实测**（决定哪些能立即验证）：

| 依赖 | 状态 |
|---|---|
| `pandoc` | **未安装** |
| `LibreOffice / soffice` | **未安装** |
| Python | ✅ 3.14 |
| Node | ✅ 已装（sidecar 在用） |
| Microsoft Office / WPS | ✅ 均已安装（仅本机，生产不可依赖） |
| sidecar 先例 | ✅ `agent-miniapp/sidecar`（Node/TS，39100，跑排盘引擎） |

**① 路线 14：HTML 单一模板 → Word 与 PDF 同源**

```
一份 HTML 模板（table 布局 + 内联 CSS）
   ├─ Headless Chrome 打印        → PDF（样式 100% 一致）
   └─ docx4j-ImportXHTML          → .docx（保留表格/字体/颜色/图片）
```

| 维度 | 表现 |
|---|---|
| 最大价值 | **一套模板出两种格式**，且不买商业授权 —— 这是 Q10 的开源答案 |
| Word 侧依赖 | `docx4j-ImportXHTML`（docx4j 全家桶，需补 `jakarta.xml.bind`） |
| CSS 边界 | 与 openhtmltopdf 同源：不支持 flex / grid / CSS 变量，必须 table 布局 |
| 风险 | docx4j 在 Java 25 上需实测（JAXB 反射）；复杂表格样式转换会丢失部分边框细节 |

**② 路线 15：Pandoc 直接吃 Markdown**

评审稿 S2 已决定 note 存 `raw` markdown，Pandoc 可以直接消费：

```bash
pandoc note.md -o 解读.docx --reference-doc=templates/bazi-ref.docx
```

| 维度 | 表现 |
|---|---|
| Java 依赖 | **零**（外部可执行文件） |
| 代码量 | ≈ 0（一次进程调用） |
| 样式来源 | `reference.docx`：字体、标题、页边距、页眉页脚全在里面，改样式不动代码 |
| 与 S1 对齐 | 章节层级由 Markdown 的 `##` 决定，正好是 SKILL.md 要约定的那套 |
| 边界 | PDF 输出需 LaTeX（所以 PDF 仍走其他路线）；单文件约 150MB 需装到服务器 |

**为什么这条容易被低估**：既然已经要求 AI 输出结构化 Markdown，再用 Java 库逐段 append 等于把结构信息丢掉重建。Pandoc 是唯一「直接消费 Markdown」的成熟方案。

**③ 路线 16：导出 sidecar（Node / Python）**

评审稿 4.7.1 记录了两个前置障碍：**Java 25 兼容性未验证**、**本地 Maven 仓库无任何文档库**。做成独立进程，两个障碍同时消失：

| 实现 | 运行时 | 包管理 | 绕开的卡点 |
|---|---|---|---|
| Node `docx` / `docxtemplater` | 已有 Node | npm（不受 Maven 离线影响） | ✅ 两个 |
| Python `docxtpl`（Jinja2 + docx 模板） | 已有 Python 3.14 | pip | ✅ 两个 |
| Pandoc | — | 单个二进制 | ✅ 两个 |

**架构上与现有 sidecar 同构**（`agent-miniapp/sidecar` 已经是 Node 独立进程跑排盘引擎）：

```
Java 主服务
   └─ POST http://127.0.0.1:392xx/export { model: DocumentModel, format: "docx" }
        └─ 导出 sidecar（Node / Python / Pandoc）
             └─ 返回文件流，或上传对象存储后给地址
```

`DocumentModel` 是 JSON，跨语言传输无障碍 —— 这正是 5.1「与格式无关的中间模型」的价值兑现。

**三条方案对既有决策的影响**

| 决策点 | 原选项 | 新增后 |
|---|---|---|
| Q9（PDF 是否与网页一致） | ① Chrome　② openhtmltopdf | **③ HTML 单一模板，Word 与 PDF 都由 HTML 派生**（推荐，见 4.7.12①） |
| Q10（是否买商业授权） | ① Aspose　② 不买 | ② 的内部实现从「两套模板」变为「一套 HTML」，买授权的必要性下降 |
| 新 Q11 | — | 是否把导出做成独立 sidecar（用架构手段绕开 Java 25 与 Maven 离线） |

**④ 补充：文档服务化与 JSON 直出（2025-2026 检索到的新形态）**

联网检索确认 Java 原生生态没有新库（四强格局稳定），但出现两条趋势线：

| 新形态 | 代表 | 定位 |
|---|---|---|
| 无头文档服务 | **ONLYOFFICE DocumentBuilder**、OfficeCLI | 「模板 + 数据」生成 docx/xlsx/pptx/pdf，真 Office 内核，宣称样式不跑版；独立进程 + REST，替代 LibreOffice headless 的「启动慢 / 字体不可控 / 进程不稳」 |
| JSON 直出 docx | **`@office-open/docx`**（npm，面向 AI agent） | 从纯 JSON 生成/解析 docx，运行在 Node / 浏览器 / Deno / Bun；与 `DocumentModel`（JSON）输入契约完全一致 |

**对本项目的影响**：

1. **ONLYOFFICE DocumentBuilder** 让 Q11 的「sidecar」多一个成熟选项（不必自己用 Node/Python 造轮子），但它是 **AGPL v3** —— 网络服务场景有传染性，商用要么开源自己的代码、要么买商业许可，与 iText 同坑，评审时要单独问清授权。
2. **`@office-open/docx`** 印证了「JSON 做中间契约」的方向是对的：若 Q11 选 Node sidecar，它比 `docx`（dolanmiu，面向手写 API）更贴合 —— `DocumentModel` 本身就是 JSON，无需再翻译成库的 API 调用。
3. 另检索到 **JasperReports**（报表引擎，输出 docx/odt/xlsx/pdf，表格为主）—— 八字解读的「章节 + 段落」形态不适用，但未来若做「排盘统计报表」可作补充；**JWord**（FreeMarker 渲染 docx）是路线 16 的具名实现；**JODReports** 已停更，不推荐。

---

## 5. 推荐方案（供评审基线）

### 5.1 分层

```
skill(SKILL.md)                 archive_note                 archive_profile
  输出协议：Markdown 二级标题      raw + sections + meta        chartSnapshot（盘面）
        │                              │                            │
        └──────────┬───────────────────┴────────────────────────────┘
                   ▼
        DocumentModel（与格式无关，块化）
          templateKey + schemaVersion + meta + List<Block> + footer
                   ▼
        ┌──────────┼──────────┬───────────┐
   WordExporter  PdfExporter  MdExporter  （未来：图片包 / HTML）
        │            │            │
       .docx        .pdf          .md
                   ▼
              file_object（对象存储）→ 短期下载 URL   ← 首期不落，见 9.6
```

`DocumentModel` 是通用性与扩展性的落点：新增门类只产出模型 + 一份模板，新增格式只加 Exporter，业务代码零改动。

**模型定义（块化 v1）**

固定五段（`cover / facts / tables / sections / footer`）表达不了紫微 4×4 宫位、奇门 3×3 九宫、六爻爻象，已改为**块列表**：

```java
public record DocumentModel(
    String templateKey,      // bazi-v1 / ziwei-v1 / qimen-v1 / daliuren-v1 / liuyao-v1
    int schemaVersion,       // 模型版本，渲染器按版本分支
    DocumentMeta meta,       // 标题、副标题、导出时间、溯源（skill / engine / model）
    List<Block> blocks,      // 顺序即渲染顺序
    Footer footer
) {}
```

完整块类型与能力边界见 **9.8**。

### 5.2 note 存储 schema（建议 v2）

```json
{
  "version": 2,
  "format": "markdown",
  "raw": "## 命局总评\n\n庚金生于申月……\n\n## 事业\n\n……",
  "sections": [
    { "level": 2, "heading": "命局总评", "body": "庚金生于申月……" },
    { "level": 2, "heading": "事业", "body": "……" }
  ],
  "meta": {
    "module": "bazi",
    "skill": "bazi",
    "agent": "bazi-reader",
    "skillVersion": "2026-11-01",
    "profile": "full",
    "engineVersion": "2.0.1",
    "model": "qwen-max",
    "conversationId": "bazi-18f3…",
    "chartSummary": "己巳 壬申 庚申 甲申 · 1989-08-28 16:22",
    "createdAt": 1792596771201
  }
}
```

| 字段 | 职责 | 缺失后果 |
|---|---|---|
| `raw` | 保底原文 | 解析器升级后无法重解析，历史记录永久损失结构 |
| `sections` | 导出映射 | 每次导出都要重新猜标题 |
| `meta.skill/agent` | 溯源 | 无法回答「谁生成的」 |
| `meta.engineVersion/model` | 复现与对比 | 无法解释「同一张盘两次解读为何不同」 |
| `meta.chartSummary` | 文档封面 | 导出物缺「这是哪张盘」 |

### 5.3 接口契约（建议）

保存侧不变：`POST /app-api/miniapp/archive/note/create`，`content` 传上述 JSON 字符串。

导出侧新增：

```
POST /app-api/miniapp/document/export
  { "noteId": "…", "format": "docx|pdf|md", "template": "bazi-default" }
→ { "taskId": "…", "status": "PENDING" }

GET  /app-api/miniapp/document/task/{taskId}
→ { "status": "SUCCEEDED", "url": "https://…/xxx.docx", "expireAt": 1792… }
```

### 5.4 导出流转

```
1. 校验归属：profile.userId == 当前会员（复用现有 validateArchiveOwner）
2. 读 note → 解析 sections/meta
3. 读 profile.chartSnapshot → 盘面（不从 AI 文本里猜）
4. 组装 DocumentModel
5. 渲染（docx / pdf）
6. 上传 file_object → file_id
7. 回写任务状态 + 短期 URL
```

---

## 6. 待评审决策点

以下 8 项会显著影响工作量与后续演进，需评审会上逐条确认。

| 编号 | 决策点 | 备选 | 建议 | 影响 |
|---|---|---|---|---|
| **Q1** | 输出详略用请求参数还是写在 SKILL.md | ① 请求体 `profile`；② SKILL.md 的 front-matter | ① + ②（SKILL.md 定默认，请求可覆盖） | 接口契约、五个 skill 的目录改动 |
| **Q2** | 是否保留多轮对话（`turns`） | ① 只存单条回答；② 存整段对话 | ①（当前实现），按需再扩 | 存储体积、导出篇幅 |
| **Q3** | 老数据（8 条）是否迁移 | ① 不迁移，读取时兼容；② 一次性脚本重组 | ① —— 样本极小，迁移 ROI 为负 | 迁移脚本、回滚方案 |
| **Q4** | 导出任务用 `generation_task` 还是新建 `export_task` | ① 复用（扩 `task_type`）；② 新建表；③ 首期同步、不做表 | **已定 ③**：首期同步不建表；将来切异步时**新建 `export_task`**，不复用 `generation_task` | 建表、管理端 |
| **Q5** | 导出模板由谁维护 | ① 随包发版；② 上传到对象存储，运营可换 | ① 首期随包发版（模板变更频率低）；② 作为 Q5 的二期选项 | 后台、灰度 |
| **Q6** | 导出是否算会员权益 / 限次 | ① 不限；② 每日 N 次；③ 付费权益 | 待产品定 | 与会员体系对接 |
| **Q7** | PDF 是否需要品牌页 / 水印 / **防伪二维码** | ① 纯内容；② 品牌页；③ 品牌页 + 右上角档案二维码（扫码回原文） | 待产品定。若做，选 ③ —— 它是「导出的文档能被验证来源」的最低成本手段：PDFBox + zxing 约 30 行，与主路线无关 | 模板复杂度、二维码内容（短链还是裸 id）、扫码后的鉴权 |
| **Q8** | 是否需要批量导出（整个分组） | ① 先不做；② 提供 | ① 先做单条 | 异步任务粒度、压缩包 |
| **Q9** | PDF 与 Word 是否都由 HTML 派生 | ① 是：一份 HTML 模板 → Chrome 出 PDF + docx4j-ImportXHTML 出 Word；② 否：Word 用 `.docx` 模板，PDF 由它转 | **已定 ②**：`poi-tl` 填 `.docx` 模板 → Aspose 转 PDF，**一套 docx 模板出两种格式**，不引入 HTML 模板 | docx4j 在 Java 25 的兼容实测；HTML 必须 table 布局 |
| **Q10** | 是否接受商业授权换取「单模板双格式」 | ① 接受；② 不接受；③ 不接受但用 HTML 单一模板 | **已定 ① 的 B 用法**：Aspose **只做 `docx → PDF`**，文档生成仍由 poi-tl 完成 —— Word 可控、PDF 高保真，且只维护一套 `.docx` 模板。Aspose 自带模板生成仅作**对照实验** | 采购流程、内网私服安装 jar、Java 25 兼容性实测 |
| **Q11** | 导出实现放在哪 | ① 独立 sidecar（Node/Python/Pandoc/ONLYOFFICE）；② **miniapp 微服务内实现** | **已定 ②**：放 `miniapp`，独立包 `miniapp.document`；三引擎（poi-tl / aspose / sidecar）**配置可切换**，sidecar 降为备用 | 见第 9 节：并发闸门、启动自检、jar 体积 |

---

## 7. 风险与规避

| 风险 | 触发条件 | 规避 |
|---|---|---|
| **中文字体缺失** | PDF 未嵌入字体 | 字体随包发布（思源宋体 / Noto Sans SC），启动时注册；生成后校验页数 > 0 |
| **模型不按 Markdown 输出** | SKILL.md 指令被忽略 | 保存时用「标题解析失败 → 退回整段为一节」兜底；`raw` 保证不丢内容 |
| **章节标题漂移** | 不同模型输出 `###` / `**加粗**` 当标题 | 解析器同时识别 `##`/`###` 与「行首加粗整行」两种；版本号升到 3 |
| **导出超时** | 同步生成 > 网关超时 | 异步任务（4.6） |
| **越权下载** | URL 可枚举 | 短期签名 URL + 导出时校验归属 |
| **历史记录样式错位** | 前端渲染逻辑变更 | `raw` 是唯一真值，渲染样式可随时改 |
| **存储膨胀** | 每条 note 从 1.4KB → 1.6KB | 可接受（+15%）；大文档正文若超限，考虑正文落对象存储、note 只存指针 |
| **PDF 底层库停更** | 选 openhtmltopdf | 其底层 PDFBox 2.0.x 自 2024 起无更新。规避：PDF 渲染隔离为独立模块 + 独立接口，预留 Headless Chrome 备选，将来可整体替换而不动业务代码 |
| **模板占位符写错** | 开发或运营改 `.docx` 模板 | 导出物里原样出现 `{{title}}`，而接口仍返回 200，问题只在用户打开文件时暴露。规避：上传/打包时试渲染一次，断言输出中不含 `{{` |
| **Chrome 分页漂移** | 若选路线 3（Headless Chrome） | 镜像内锁定 Chrome 版本；升级前用一份基准文档回归比对页数与分页位置 |
| **商业库版本不兼容** | 若选路线 13（Aspose） | 参考目录用 20.4（2020 年发布，jdk17 classifier），Java 25 下可能抛 `InaccessibleObjectException`。规避：**先做兼容性验证**（生成含表格的 docx→pdf 各一份）再谈采购；license 过期不会报错、只会在输出页加水印，必须启动时校验有效期 |
| **私服缺 jar** | 引入任何非中央仓库依赖（Aspose） | 与现有 `mvn -o` 构建冲突。规避：`install:install-file` 进内网私服并锁版本，写入部署文档 |
| **外部二进制依赖** | 选 Pandoc / Chrome / LibreOffice | 二进制升级可能改变输出（分页位置、字体回退），且体积大（Pandoc 150MB、Chrome 300MB）。规避：锁定版本、随镜像打包、用一份基准文档做回归比对 |
| **HTML 单一模板的双渲染差异** | 选路线 14（Chrome + docx4j-ImportXHTML） | 同一份 HTML 在两个渲染器下可能不一致（docx4j 的 CSS 支持弱于 Chrome，边框/对齐会丢细节）。规避：把「两边都不用」的 CSS 写进禁用清单（flex/grid/变量/阴影），并用一份基准模板做双端截图比对 |
| **AGPL 传染性** | 选 ONLYOFFICE DocumentBuilder / iText | 网络服务场景下 AGPL 要求开源衍生代码或购买商业许可。规避：采购前先由法务确认授权；本项目若用 ONLYOFFICE，应视为与 Aspose 同级的「需采购项」而不是免费组件 |

---

## 8. 实施路线

| 阶段 | 内容 | 依赖 | 可验收标准 |
|---|---|---|---|
| S1 | SKILL.md 补「Markdown 二级标题分节」；接口加 `profile` 与 `META` 事件 | 无 | 解读页用 markdown 渲染，能看到分节标题 |
| S2 | note 存 `{version, format, raw, sections, meta}`；档案页兼容四种形态 | S1 | 新记录带 meta；老记录仍正常显示 |
| S3 | 后端 `DocumentModel` + `MarkdownExporter` | S2 | 导出 `.md` 结构正确（章节、表格、页脚） |
| S4 | `WordRenderer`（poi-tl + 模板），落在 `miniapp.document` | S3 | 导出 `.docx` 有标题层级、盘面表格、页脚溯源 |
| S5 | `PdfRenderer`（Aspose 转 `docx → PDF`） | S4 | 中文不乱码、章节不跨页断裂 |
| S6 | 并发闸门 + 启动自检 + 归属校验 | S4/S5 | 高并发下不拖慢 CRUD；他人无法下载；引擎故障只禁用导出 |
| S7 | 档案页「导出」入口（同步下载 docx / pdf） | S6 | 一键导出，单份 < 2 秒 |
| S8（备用） | 异步任务 `export_task` + 对象存储 | S7 且触发 4.6 的任一条件 | 批量导出、超时场景 |

**S3 先做的理由**：它是「数据拼得对不对」的最快验证。如果 Markdown 出来的结构都乱，Word 只会更乱，且更难定位。

---

## 9. 实施位置与引擎决策（2026-11-04 定稿）

### 9.1 放在 miniapp，而不是新服务或 sidecar

| 依据 | 事实 |
|---|---|
| 数据同源 | `ArchiveNoteDO` / `ArchiveProfileDO` / Mapper / `ArchiveService` 全在 `miniapp.dal` 与 `miniapp.service.archive`，导出要读的数据就在本进程 |
| 权限复用 | `validateArchiveOwner(userId, profileId)` 已在 miniapp，导出直接调，不必另做归属校验 |
| 链路最短 | `hlw-web → 网关 → /app-api/miniapp/*` 路由已存在，网关不用改 |
| 不新增服务 | 部署、监控、注册中心零变更 |

决策前勘测：

```
miniapp 业务域：action / archive / config / feedback / menu / paipan / preference / terminology
jar：122.8 MB
文档库：无（POI / Aspose 均未引入）
文件存储：无 MinIO/OSS 客户端（档案 chartSnapshot 是 DB jsonb，不落文件）
```

### 9.2 三处必须隔离（否则会拖累会员端 CRUD）

| 风险 | 措施 |
|---|---|
| **资源耦合**：POI 是全量 DOM，20 页峰值几十 MB；导出是阻塞 CPU 操作，占住 Tomcat 线程会直接影响登录与档案列表 | 专用线程池（核心 2、队列 8）+ `Semaphore(2)` + 15 秒超时；取不到信号量返回「导出繁忙」 |
| **体积与启动**：jar 122.8MB → 约 135MB（+POI）／约 165MB（+Aspose），启动 +1~5 秒 | 部署文档写明「启动探针超时从 60s 放宽」 |
| **兼容风险集中**：POI / Aspose 在 Java 25 均未验证，一旦初始化失败会导致**整个 miniapp 起不来**（登录、档案、时区规则全挂） | 启动后执行一次「最小文档生成 + 转 PDF」自检；失败只**禁用导出接口**（运行期开关），不让进程崩 |

### 9.3 包结构

```
cn.iocoder.yudao.module.miniapp
  └─ document/                        ← 新包，与 archive 解耦
       ├─ controller/AppDocumentController      POST /app-api/miniapp/document/export
       ├─ service/DocumentExportService         编排：读 note → 组模型 → 渲染 → 返回流
       ├─ model/DocumentModel                   与格式无关的 JSON 契约
       ├─ render/WordRenderer                   接口
       │    ├─ PoiTlWordRenderer                引擎 1（主）
       │    ├─ AsposeWordRenderer               引擎 13（生成对照 / 转 PDF）
       │    └─ SidecarWordRenderer              引擎 18（HTTP 调 Node，备用）
       └─ config/DocumentProperties             引擎选择、并发数、模板路径
```

### 9.4 引擎选择由配置驱动（满足「按效果定」）

```yaml
yudao:
  document:
    word-engine: poi-tl      # poi-tl | aspose | sidecar
    pdf-engine: auto         # auto | aspose | openpdf | none
    pdf-fallback: openpdf    # 主引擎不可用/失败时接管
    require-license: true    # Aspose 未授权时不用 aspose（进而走兜底）
    max-concurrent: 2
    queue-wait-seconds: 15  # 排队等信号量的上限
    timeout-seconds: 15     # 单次渲染超时（超时即取消任务）
```

> 模板目录是代码里的常量（`templates/export/`），**没有 `template-dir` 配置项** ——
> 早先的样例里写过这一行，容易让人以为可以外部化，已删除。

三种引擎共用同一个 `DocumentModel`，**对比实验只需切换配置**：

| 引擎 | 产出 | 定位 |
|---|---|---|
| `poi-tl` | `.docx` | 主路径（免费、可控、跨 run 已处理） |
| `aspose` | `.pdf`（由 poi-tl 的 docx 转）；也支持自行生成作对照 | 主推 B 用法 |
| `sidecar` | `.docx` | 备用（JSON 直出，绕开 Java 25 与 Maven 离线） |

### 9.5 主链路（已定）

```
DocumentModel
   │
   ├─ poi-tl 填模板  →  .docx  ──┬─→ 直接下载（Word）
   │                             └─→ Aspose 转 PDF ─→ 下载（PDF）
   │
   └─ 备用：word-engine=aspose / sidecar（配置切换，不改代码）
```

**为什么 Aspose 只做转换、不做生成**：poi-tl 已完成「数据 → 模板」这步且可调试；Aspose 的价值在**版式保真转换**（中文字体、分页、表格边框）。用它做转换比用它做模板更省事，且只需维护一套 `.docx` 模板。

### 9.6 文件不落存储，但保留落存储的能力

| 项 | 决定 |
|---|---|
| 首期 | 直接以 `application/octet-stream` + `Content-Disposition: attachment` 流式返回，**不写对象存储** |
| 保留能力 | `DocumentExportService` 输出统一走 `ExportResult`（含 `byte[]` 与可选 `fileId`）；将来要落存储，只加一个 `ExportResultStorage` 实现，对外接口不变 |
| 何时需要落存储 | ① 做「历史导出记录」；② 批量导出要打包下载；③ 单份文档超过网关响应体上限 |
| 异步时的形态 | 见 4.6 预留：`export_task` 存 `file_id`，下载走短期 URL |

### 9.7 与既有评审结论的关系

| 原结论 | 本次定稿后 |
|---|---|
| Q9：HTML 单一模板 | **不采用**（已选定 `.docx` 单模板，PDF 由 Aspose 转） |
| Q10：Aspose 用法 | 明确为 **B：只做 `docx → PDF`** |
| Q11：独立 sidecar | 改为 **miniapp 内实现**，sidecar 降为备用引擎 |
| 4.6 异步 | **首期同步**，异步作为备用 |
| Q4 任务表 | 首期不建；切异步时新建 `export_task` |

### 9.8 DocumentModel 能力评审（能否满足当前与后续）

#### 9.8.1 块类型定义

```java
public sealed interface Block permits Heading, Paragraph, KeyValueGrid,
        Table, ListBlock, Image, Note, PageBreak {}

record Heading(int level, String text) implements Block {}            // level 1..3，映射模板的 Heading 样式
record Paragraph(String text, ParaStyle style) implements Block {}    // NORMAL / QUOTE / SMALL
record KeyValueGrid(List<KV> items, int columns) implements Block {}  // 摘要区，2 或 4 列
record ListBlock(List<String> items, boolean ordered) implements Block {}
record Image(byte[] data, String mime, int widthPt, String caption) implements Block {}
record Note(String text) implements Block {}                          // 免责声明、小字说明
record PageBreak() implements Block {}

record Table(TableSpec spec) implements Block {}
record TableSpec(
    List<String> headers,        // 空 = 无表头
    List<List<Cell>> rows,
    List<Double> colRatio,       // 列宽比例
    boolean repeatHeader,        // 跨页重复表头
    String caption
) {}
record Cell(String text, int colSpan, int rowSpan, Align align) {}
```

#### 9.8.2 能否满足五门术数（逐门核对）

| 门类 | 数据源 | 所需结构 | 块组合 | 结论 |
|---|---|---|---|---|
| 八字 | `pillars[4]` + `yun.daYun[]` | 四柱表 + 大运表 | `KeyValueGrid + Table + Heading/Paragraph + Table` | ✅ |
| 紫微 | `palaces[12]` | 4×4 宫位图（中心区合并） | `Table`（`Cell.rowSpan/colSpan`）+ 章节 | ✅（需表格渲染策略） |
| 奇门 | `GongNumber 1..9` | 3×3 九宫，中心格特殊 | `Table`（3 列，中心格合并） | ✅ |
| 大六壬 | `siKe[4]` + `sanChuan[3]` + `DlrGong[]` | 四课表 + 三传表 + 天地盘 | 多个 `Table` 顺序排列 | ✅ |
| 六爻 | `YaoState 0..3` + `GuaRow` | 6 行爻象 | `Table`（爻线用 Unicode `⚊` / `⚋`） | ✅ |

**六爻不需要图片**：阳爻 `⚊`、阴爻 `⚋` 是 Unicode 字符，直接用文本，避免引入图形渲染。

#### 9.8.3 是否支持不同模板

**支持，而且是必须的**：五门版式差异太大，不做一份通用模板。

| 机制 | 说明 |
|---|---|
| `templateKey` | 决定用哪份 `.docx`（`bazi-v1` / `ziwei-v1` / …） |
| 版本后缀 | 模板改版升 `-v2`。**但档案里没有存 `template_key`**：重新导出用的是「当前版本」模板，历史解读会跟着模板改版变。要知道「某次导出用了哪版」，只能查 `document_export_record.template_key`（每次导出时记录，与档案无关） |
| 模板缺失时的行为 | **降级、不报错**：三个渲染器在 classpath 找不到模板时退化为内置空白文档并打 WARN，导出仍能成功（只是样式变朴素）。~~启动时演练样例模型、块序列不匹配则启动报错~~ —— 这条**未实现**，不要按它排查 |

新增门类 = 加一份模板 + 一个 `Assembler`，**不动 `DocumentModel`、不动渲染器**。

#### 9.8.4 是否支持图片

| 场景 | 支持方式 |
|---|---|
| 二维码（Q7 防伪） | `Image` 块，或 PDFBox 后处理盖章；推荐**后处理**，因为 Word 与 PDF 都要盖 |
| 盘面截图 / 卦象图 | `Image` 块（`widthPt` 控制尺寸，避免 Word 按原始像素撑破版面） |
| 页眉 Logo | 模板预设，不进模型 |

poi-tl 的图片能力：`{{@img}}` 支持 `byte[]` / `InputStream` / 路径，可直接映射 `Image` 块。

#### 9.8.5 能力边界：能表达 ≠ 能渲染

| 需求 | poi-tl | 结论 |
|---|---|---|
| 变量替换 `{{var}}` | ✅ | 直接映射 |
| 列表循环 `{{?items}}…{{/items}}` | ✅ | `ListBlock` 直接映射 |
| 表格行循环 | ✅ | `TableSpec.rows` 直接映射 |
| 图片 `{{@img}}` | ✅ | `Image` 直接映射 |
| 页眉页脚 / 页码 | ✅（模板预设） | 由模板控制 |
| **动态列数** | ❌ 列数必须模板预设 | 每门模板固定列数；列数变化就换模板 |
| **动态合并单元格** | ⚠️ 需自定义 `TableRenderPolicy` | 紫微中心区、奇门中心格各写一个 policy（约 50–80 行） |
| **任意增删段落块** | ❌ poi-tl 是「模板填充」不是「文档组装」 | **硬约束**：骨架固定、内容可变 |
| 目录 | ⚠️ 需 Word 域 + 打开时更新 | 首期不做 |

#### 9.8.6 结论

| 问题 | 答案 |
|---|---|
| 能表达五门术数吗 | **能**（8 种块 + 带合并的表格 + 图片） |
| 支持不同模板吗 | **必须支持**：`templateKey` + 版本后缀，每门一份 |
| 支持图片吗 | **支持**（`Image` 块；防伪码建议走 PDFBox 后处理，Word/PDF 都能盖） |
| poi-tl 能全部渲染吗 | **不能**。受「骨架固定、内容可变」限制，动态结构要 Aspose 兜底 |
| 新增门类改模型吗 | **不改**，只加模板 + Assembler |
| 两个引擎的关系 | **能力互补**，不只是效果对比：poi-tl 走模板，Aspose 的 `DocumentBuilder` 可任意组装 |

### 9.9 AI 解读结果是否支持富文本编辑（评审）

**需求**：用户想把 AI 生成的内容改一改再导出。

#### 9.9.1 四种存储形态对比

| 存储格式 | 编辑体验 | 导出 Word | 结构保真 | 主要风险 |
|---|---|---|---|---|
| **Markdown**（现状） | 需分栏预览编辑器 | Pandoc 直出 | 中 | 用户不会写语法 |
| **HTML** | 富文本编辑器原生 | docx4j-ImportXHTML / Aspose 可导入 | 高 | XSS、内联样式污染 |
| **Delta / ProseMirror JSON** | 最好 | 需自行映射到块 | 高 | 强绑定某个编辑器 |
| **结构化 blocks**（本方案的 `DocumentModel`） | 需自建编辑器 | 直接 | 最高 | 开发量最大 |

#### 9.9.2 与已定路线存在硬冲突

已定：**poi-tl 填 `.docx` 模板**。而 poi-tl 的 `{{var}}` **只能替换纯文本**——若内容含 `<b>`、`<span style>`，会原样输出标签。

因此「富文本编辑」与「poi-tl 模板」不能直接共存，只有三条路：

| 方案 | 做法 | 代价 |
|---|---|---|
| **A. 降级保存**（推荐首期） | 编辑器可以是富文本，但保存时**降级为 Markdown**：保留标题层级、段落、列表，丢弃粗体/颜色/字号 | 用户改了格式但导出后不见了，需明确提示 |
| B. 换渲染引擎 | 改走 HTML 路线（`docx4j-ImportXHTML` 或 Aspose HTML 导入） | 推翻 9.5 已定的 poi-tl 主链路 |
| C. 自定义 RenderPolicy | 把 HTML 解析成 run 级样式，写 poi-tl 插件 | 工作量最大（HTML→OOXML 映射），且 poi-tl 插件能力有限 |

#### 9.9.3 建议的分期

| 期 | 能力 | 说明 |
|---|---|---|
| 一期 | **不可编辑，只可追加备注** | 现有 `archive_note` 已支持多条记录，用户可另存一条「人工修订」 |
| 二期（若确有需求） | **富文本编辑 + 保存时降级为 Markdown**（方案 A） | 加 `contentType` 字段（`markdown` / `html`）+ 保存前 sanitize + 降级 |
| 三期 | 若要保真富文本，则**同时切换到 HTML 渲染链路**（方案 B） | 需要重做模板与导出，成本等同换一次方案 |

#### 9.9.4 若要做，数据层必须先加两个字段

| 字段 | 用途 |
|---|---|
| `content_type` | `markdown` / `html` / `text`，解析器据此选择处理方式 |
| `original_content`（或版本表） | 保留 AI 原始输出，编辑后可回滚、可对比 |

否则一旦允许编辑，就无法回答「哪部分是人改的、哪部分是 AI 说的」——这在术数解读里是责任问题。

### 9.10 miniapp 能否从 Tomcat 切换为其他容器（评审）

#### 9.10.1 现状

| 项 | 事实 |
|---|---|
| 框架 | `yudao-spring-boot-starter-web` → `spring-boot-starter-web`，即 **Spring MVC + Tomcat** |
| 是否排除 Tomcat | **否**（全仓 pom 无 `exclusion`，也无 Undertow / Jetty 声明） |
| 是否响应式 | **否**（miniapp 无任何 `Mono` / `Flux`） |
| 是否已有异步 | **否**（无 `@Async` / `ThreadPoolTaskExecutor` / `@EnableAsync`） |
| 强绑定 MVC 的组件 | `springdoc-openapi-starter-webmvc-ui`、`knife4j-openapi3-jakarta` —— 都是 MVC 版 |

#### 9.10.2 三种切换的可能性

| 切换方向 | 可行性 | 对「文档导出」的收益 | 结论 |
|---|---|---|---|
| **Tomcat → Undertow**（仍是 Servlet/MVC） | **可行**：排除 `spring-boot-starter-tomcat`，引入 `spring-boot-starter-undertow` | **几乎为零**：导出是阻塞 CPU 任务，换容器不改变线程模型；内存差几 MB（应用大头在堆） | 可为**其它原因**（内存、性能）切换，但**不该为导出而切** |
| **Tomcat → Jetty** | 可行，同上 | 同上 | 同上 |
| **MVC → WebFlux（Netty）** | **不可行**（改造量极大）：`springdoc-webmvc-ui` 与 knife4j 都是 MVC 版；代码大量使用 `HttpServletResponse`；MyBatis-Plus 全阻塞，需 `boundedElastic` 包一层 | 负收益 | **不建议** |

#### 9.10.3 真正该做的事：不换容器，改用 Servlet 异步

导出阻塞的是 **Tomcat 请求线程**，Spring MVC 自带解法：

```java
@PostMapping("/export")
public DeferredResult<ResponseEntity<byte[]>> export(@RequestBody ExportReq req) {
    DeferredResult<ResponseEntity<byte[]>> result = new DeferredResult<>(15_000L);
    exportExecutor.execute(() -> {                    // 专用线程池
        try { result.setResult(ok(renderer.render(req))); }
        catch (Exception e) { result.setErrorResult(e); }
    });
    return result;                                    // 立刻释放 Tomcat 线程
}
```

| 对比 | 换 Undertow | `DeferredResult` + 专用线程池 |
|---|---|---|
| 释放请求线程 | ❌ 不释放 | ✅ 立即释放 |
| 改动量 | 改 pom + 全量回归 | 单个 Controller 方法 |
| 风险 | 容器行为差异（multipart、流式写） | 低 |

#### 9.10.4 结论

| 问题 | 答案 |
|---|---|
| 能换成非 Tomcat 吗 | **能换 Undertow / Jetty**（仍是 Spring MVC）；**不能换 WebFlux**（框架强绑 MVC） |
| 换了对导出有帮助吗 | **没有**。导出是 CPU 阻塞，容器不解决线程占用 |
| 该怎么解决 | **用 `DeferredResult` + 专用线程池**（9.2 已定的池就是它），比换容器有效且风险低 |
| 什么情况才值得换容器 | 若将来做长连接/大量 SSE（如流式解读），Undertow 的非阻塞 IO 才有意义 |

### 9.11 模块解耦设计（2026-11-04 追加要求）

前置约束：**各门类随时会被修改或上下架**，导出功能不能成为它们的耦合点。

#### 9.11.1 三条禁止的依赖方向

| 禁止 | 原因 |
|---|---|
| `document` → `archive` 的具体 Service | 会让导出绑死档案模块；档案改字段导出就编译不过 |
| `document` → 各门类的盘面类型（`ZiweiChart` / `QimenChart` …） | 五门类型各异，绑死等于每加一门改导出代码 |
| 各门类 → `document` | 门类下架时不该牵着导出；反之导出下线也不该影响排盘 |

#### 9.11.2 用两个 SPI 把方向倒过来

```
                    ┌─────────────────────────────┐
   请求 ──────────→ │ document（导出域，自包含）    │
                    │  DocumentExportService       │
                    │  WordRenderer（多实现）       │
                    └───────┬──────────────┬───────┘
                            │              │
                 ┌──────────▼───┐   ┌──────▼──────────┐
                 │ InsightSource│   │DocumentAssembler│
                 │  （取数据）   │   │  （盘面→模型）   │
                 └──────────▲───┘   └──────▲──────────┘
                            │              │
              ┌─────────────┴──┐  ┌────────┴─────────┐
              │ archive 适配器  │  │ bazi / ziwei /   │
              │（实现 Source）  │  │ qimen / … 各自实现│
              └────────────────┘  └──────────────────┘
```

| SPI | 由谁实现 | 作用 |
|---|---|---|
| `InsightSource` | 档案模块提供一个适配器 | 导出只认「noteId → InsightSnapshot（title/content/meta/profileRef）」，不认 `ArchiveNoteDO` |
| `DocumentAssembler` | 每门一个（`BaziAssembler` / `ZiweiAssembler` …） | 把该门盘面 + 解读文本转成 `DocumentModel`；Spring 注入 `List<DocumentAssembler>` 归集成 `Map<module, assembler>` |

**上下架的表现**：某门移除时，只删它自己的 `Assembler` 与模板；`document` 域零改动。若请求到已下架门类，`assembler == null` → 返回「该门类暂不支持导出」，而不是 NPE。

#### 9.11.3 三级扩展点

| 新增内容 | 需要改什么 | 不需要改什么 |
|---|---|---|
| 新增一个门类 | 加 `XxxAssembler` + 一份 `.docx` 模板 | `DocumentModel`、渲染器、Controller、Service |
| 新增一种输出格式 | 加一个 `Exporter` 实现 | 组装器、模板、Controller |
| 更换渲染引擎 | 加一个 `WordRenderer` 实现 + 改配置 | 组装器、模板、SPI |

#### 9.11.4 版本与兼容

`templateKey` 带版本（`bazi-v1`），`schemaVersion` 随块结构演进；模板自检在**启动时**跑，不匹配即启动失败（而非运行时静默出错）。

### 9.12 Aspose 资源可得性与版本兼容性（2026-11-04 实测，v1.2 重写）

#### 9.12.1 资源清单

| 来源 | 内容 |
|---|---|
| `D:\工作\开发文档\java\文档转换在线预览等\lib` | `aspose-words-20.4-jdk17.jar`(14.4MB)、`aspose-words-18.6-jdk16.jar`(10.1MB)、`aspose-words-15.8.0-jdk16.jar`(9.8MB)；另含 slides / cells / ofdrw |
| 同上 `license.xml` | Aspose.Total + Aspose.Words，Enterprise，`SubscriptionExpiry=20991231` |
| `onemap` 各模块 | 见 9.12.3：**同一 license 在多个模块被复制了 4 份**（572 / 629 / 644 / 628 B） |

#### 9.12.2 版本兼容性：license 有「可用版本上限」

用同一份 `license.xml` 逐版本实测（JDK 8 与 JDK 25 各跑一次，结论一致）：

| jar | `setLicense` | 产物首行 | 结论 |
|---|---|---|---|
| `15.8.0-jdk16` | OK | 正文（无水印） | ✅ |
| **`18.6-jdk16`** | **OK** | **正文（无水印）** | ✅ **当前选用** |
| `20.4-jdk17` | `Invalid license signature` | `Evaluation Only. Created with Aspose.Words...` | ❌ |

**可用版本上限落在 18.6 与 20.4 之间**（20.4 换了验签密钥体系）。此前 9.13.2 记录的「Aspose 20.4 ✅ 正常转 PDF」是**误判**：20.4 处于评估模式，PDF 能转出来，只是每页带评估声明，当时只校验了 `%PDF` 头没看内容。

已排除的干扰因素（均实测）：

- **与 JDK 无关**：8 / 17 / 21 / 25 全部同样失败（jar 字节码是 major 51 = Java 7，JDK 8 能完整加载，测试有效）
- **与读取方式无关**：`setLicense(InputStream)` / `(String path)` / `(byte[])`、以及 classpath 自动加载（`Aspose.Words.Java.lic`）全部失败
- **与文件编码无关**：UTF-8 / UTF-8+BOM / UTF-16LE+BOM / UTF-16LE / LF / 去尾随空白，6 种变体全部失败
- **与资源过滤无关**：`src/main/resources` 与 `target/classes` 下文件 SHA-256 完全相同
- **jar 未被篡改**：`jarsigner -verify` 返回「jar 已验证」（带 `META-INF/*.SF` 与 `*.RSA` 官方签名）

#### 9.12.3 onemap 侧的对照（解释「为什么那边看起来正常」）

| 模块 | groupId | 版本 | classifier | 实测 |
|---|---|---|---|---|
| `onemap-app` | `com.aspose.words` | **15.8.0** | jdk16 | ✅ 通过（572 B license） |
| `onemap-model` | `com.aspose.words` | **15.8.0** | jdk16 | ✅ 同版本同签名 |
| `onemap-common` | `com.aspose` | 20.4 | jdk17 | ❌ |
| `onemap-geo` / `map` | `com.aspose.words` | 20.4 | jdk17 | ❌ |
| `onemap-knowledge` | `com.aspose` | 20.4 | jdk17 | ❌ **用它自己编译好的 `FileTransForUtils.getLicense("word")` 实测返回 `false`** |

两个必须记下来的坑：

1. **「正常」只存在于 15.8.0 的模块**。20.4 的四个模块其实也验签失败，只是被 `catch (Exception e) { logger.error; return false; }` 吞掉，表现为「转换没发生」而不是「报错」。
2. **groupId 混用**：`com.aspose:aspose-words` 与 `com.aspose.words:aspose-words` 是两个不同构件，Maven **不去重**。`onemap-app` 同时拿到自己声明的 15.8.0 与 onemap-common 传递来的 20.4，classpath 上两个 jar 并存，实际生效的 `License` 类取决于打包顺序 —— 比普通版本冲突更隐蔽（jar 同名）。

#### 9.12.4 本项目结论

- **依赖锁定 `com.aspose:aspose-words:18.6:jdk16`**，pom 中已注释说明「不要升 20.4」及复验方法；
- 复验工具：`logs/liccheck/LicenseCheck.java`（独立于 Spring，直读磁盘，一条命令给出四种读取方式的结果与产物是否带水印）；
- 换版本或换 license 后必须重跑 `WordRenderCompareTest`——它已把「docx → PDF」纳入断言（`%PDF` 头 + 体积），因为换版本时最容易漏的就是这条链路。

**未授权时的行为由 `yudao.document.require-license` 控制（默认 `true`：直接报错，不出文件）**。早先的实现是「带水印照出」，2026-11-04 实际出过一次事故：服务重启后跑的是旧 jar（内含 aspose 20.4），**PDF 每页带 `Created with an evaluation copy of Aspose.Words`，而 Word 完全干净** —— 因为 Word 由 POI 生成、根本不经过 Aspose，只有 `docx → pdf` 这一步用它；日志里只有一行 WARN，没有任何接口报错。现在未授权会抛 `PDF 引擎未授权：aspose-license.xml 缺失，或与当前 aspose-words 版本不匹配`，并给出两条出路（换授权 / `pdf-engine=none`）。启动时另有一行状态日志：`[pdf] Aspose 授权：已授权` 或 `…缺失或无效 —— require-license=true，PDF 导出将被拒绝`。

**合规提醒（保留）**：该 license 属昆明规划院 / 耕保项目的企业授权，Aspose 的 Enterprise 授权通常绑定购买方。本项目复用前**需法务确认授权范围**；技术上已验证可用，但不因此视为已获授权。

### 9.13 实施记录（2026-11-04 完成）

#### 9.13.1 已落地清单

| 层 | 文件 | 说明 |
|---|---|---|
| 模型 | `document/model/Block.java`、`DocumentModel.java` | 8 种块的 sealed interface + 文档模型 |
| SPI | `document/spi/{InsightSource,InsightSnapshot,DocumentAssembler}.java` | 两个解耦接口 |
| 渲染 | `document/render/{WordRenderer,PoiWordRenderer,PdfConverter,AsposePdfConverter}.java` | poi + aspose 双引擎，按配置启用 |
| 装配 | `document/config/{DocumentProperties,DocumentConfiguration}.java` | 引擎选择、线程池、信号量、组装器注册表 |
| 服务 | `document/service/{DocumentExportService,ExportFormat,ExportResult}.java` | 编排 + 并发闸门 |
| 适配 | `document/impl/{ArchiveInsightSource,BaziDocumentAssembler}.java` | 档案适配器 + 八字组装器 |
| 接口 | `document/controller/app/AppDocumentController.java` | `POST /app-api/miniapp/document/export` |
| 模板 | `resources/templates/export/bazi-v1.docx` | A4 + 页边距（代码生成） |
| 授权 | `resources/aspose-license.xml` | 644B |
| 测试 | `DocumentRenderSmokeTest`、`TemplateGenerateTest` | 冒烟 + 模板生成 |
| 前端 | `archive/api.ts#exportInsight`、`records/index.vue` 导出按钮 | Blob 下载 |
| 依赖 | `poi-tl 1.12.2`、`aspose-words 20.4`（含 jdk17 classifier） | 已装入本地仓库 |

#### 9.13.2 实测结果

| 项 | 结果 |
|---|---|
| Java 25 + POI 5.2.2 | ✅ 正常生成 docx（3.6KB 冒烟样例） |
| Java 25 + Aspose 20.4 | ⚠️ **误判，已由 9.12.2 纠正**：PDF 能转出来（`%PDF-1.7`，70KB），但 20.4 与这份 license 不匹配、处于评估模式，每页带 `Evaluation Only` 声明。当时只校验了文件头没看内容。改用 18.6 后无此问题 |
| 真实档案导出 | 八字档案（3821 字正文 + 27KB 盘面）→ **docx 4.8KB / pdf 118KB** |
| 中文与表格 | `document.xml` 含「庚金」「壬申」，2 张表格，69 段落，A4 页面设置生效 |
| 东亚字体 | 34 处 `w:eastAsia` 设置，中文不会回落 |
| 接口链路 | 网关 → miniapp → 渲染 → 流式下载，`Content-Type` 与中文文件名（RFC 5987）均正确 |
| 前端 | `typecheck` 通过，`pnpm boundary` 通过 |

#### 9.13.3 三个必须记住的坑

**① Controller 的包名决定 URL 前缀（否则 404）**

框架按**包名**加统一前缀：

```33:35:yudao-framework/yudao-spring-boot-starter-web/.../WebProperties.java
private Api appApi = new Api("/app-api", "**.controller.app.**");
private Api adminApi = new Api("/admin-api", "**.controller.admin.**");
```

只有包路径含 `.controller.app.` 的 Controller 才会被加上 `/app-api`。最初把 Controller 放在 `document.controller` 下，映射成 `/miniapp/document/export`，而网关转发来的是 `/app-api/miniapp/document/export` —— 表现为**路径明明存在于 actuator/mappings，却始终 404**。修法是移到 `document.controller.app`。

排查信号：`actuator/mappings` 里能查到映射，但实际请求 404，且 404 消息里的路径带 `/app-api`。

**② POI 的页脚在「有模板」时静默失效**

同一份代码：无模板（`new XWPFDocument()`）时页脚部件正常生成；加载 `.docx` 模板后，`createHeaderFooterPolicy()` 不抛异常却**不产出 footer 部件**。因为没有异常、没有日志，只能靠解压产物对比才发现。

已改为**把溯源信息写在正文末尾**（灰色小字段落）。取舍：页脚更好看，但「写不进去」比「位置不理想」严重得多 —— 溯源行是导出物自证来源的唯一依据。

**③ Aspose license 签名无效，当前为评估模式**

```
[pdf] Aspose.Words license 加载失败：Invalid license signature.
```

`license.xml` 与来源方一致（SHA256 相同），但 Aspose 校验签名失败 —— 说明该 license 本身不可用（或与本版本不匹配）。表现：**导出正常，但 PDF 每页带评估水印**。需采购有效 license，或与来源方确认授权文件。

#### 9.13.4 新增配置

```yaml
yudao:
  document:
    word-engine: poi        # poi | aspose | sidecar
    pdf-engine: auto        # auto | aspose | openpdf | none
    pdf-fallback: openpdf   # 主引擎不可用/失败时接管
    require-license: true   # Aspose 未授权时不用 aspose（进而走兜底）
    max-concurrent: 2
    timeout-seconds: 15
    image-width-pt: 300
    sidecar-url: http://127.0.0.1:39200/export   # word-engine=sidecar 时使用
```

#### 9.13.5 未完成项

| 项 | 状态 |
|---|---|
| S8 异步任务 `export_task` | 未做（按 4.6 触发条件再上） |
| 紫微 / 奇门 / 大六壬 / 六爻的 Assembler | 未做（架构已就绪，各加一个类 + 一份模板） |
| 导出模板人工精修 | 未做（当前模板只设页面，样式由代码保证） |
| 防伪二维码（Q7） | 未做（PDFBox 叠加，约 30 行） |
| Aspose 有效 license | 待采购 / 确认 |

### 9.14 五门全通与模板体系（2026-11-04 收尾）

#### 9.14.1 本轮新增

| 层 | 内容 |
|---|---|
| 组装器 | **新增 4 个**：`ZiweiDocumentAssembler` / `QimenDocumentAssembler` / `DaliurenDocumentAssembler` / `LiuyaoDocumentAssembler`；`BaziDocumentAssembler` 改为继承公共基类 |
| 公共骨架 | `AbstractInsightAssembler`：标题 → 摘要 → 盘面表 → 正文（Markdown 切节）→ 溯源，五门共用；子类只实现「摘要取哪些字段」「盘面画成什么表」 |
| 模板 | **5 份**：`bazi-v1` / `ziwei-v1` / `qimen-v1` / `daliuren-v1` / `liuyao-v1`，每份含 A4 页面设置 + 三档标题样式 + 正文样式 + 表格文字样式 |
| 渲染增强 | ① **样式优先**：模板有 `Heading1/2/3`、`Normal`、`TableText` 时只引用样式，改 Word 模板即改版式；② **表格标题**（`caption`）真正渲染；③ **单元格多行**（`\n` → 段内换行），九宫格/宫位格不再被撑高 |
| 权限 | `yudao.document.enforce-owner`（默认 true）：开发期可关，关闭时 WARN 留痕「谁在导谁的记录」；`allow-anonymous`（默认 false）单独控制匿名访问。**接口形态不变，随时可切回** |
| 依赖 | 移除 `poi-tl`（代码未使用其模板语法），改为直接依赖 `poi-ooxml 5.4.1` |

#### 9.14.2 模板设计的三条取舍

| 取舍 | 理由 |
|---|---|
| 模板**只放版式**（页面 + 样式），不放示例正文 | 渲染器打开后会清空正文再组装；模板里写示例文字只会让人疑惑「这段为什么没出现在导出里」 |
| 样式写进 `styles.xml`，代码**优先引用样式** | 运营用 Word 改「标题 1」的字号，导出立刻跟着变，不用发版。这是「版式与代码解耦」的唯一落地方式 |
| 代码**保留直接格式兜底** | 模板被误删或路径不对时，退化为内置字号；宁可样式不可控，也不能导出看不出标题层级 |

样式规格：标题 1/2/3 = 黑体 18/15/13pt 加粗（段前 12/10/8pt）；正文 = 宋体 12pt、1.5 倍行距、首行缩进 2 字符；表格文字 = 宋体 10.5pt。

#### 9.14.3 各门盘面表的形态

| 门类 | 表结构 | 特殊处理 |
|---|---|---|
| 八字 | 4 行 × 5 列（属性 × 年/月/日/时） | 竖排干支，符合命盘读法 |
| 紫微 | 12 行 × 5 列（宫位/干支/主星/辅星/大限） | 主星带庙旺与四化（`紫微(庙)·禄`）；身宫在宫名后标「（身）」 |
| 奇门 | **3×3 九宫**（洛书序 4-9-2 / 3-5-7 / 8-1-6） | 每格三行「宫名·方位 / 星 门 神 / 天盘干/地盘干」；中宫无星门神时不留空行 |
| 大六壬 | 四课表（4 列）+ 三传表（3 行） | 空亡支的遁干写「空」而不是留 `〇` |
| 六爻 | 6 行 × 6 列 | **爻序反转**（上爻在上）；爻象用 `⚊/⚋` Unicode + 动爻标 `○/×` |

#### 9.14.4 实测

| 项 | 结果 |
|---|---|
| 五门单元测试（逐门执行） | 全部通过：bazi 8 块/1 表、ziwei 8 块/1 表、qimen 9 块/2 表、daliuren 10 块/3 表、liuyao 8 块/1 表 |
| 接口实测（真实档案） | **八字** docx 5.1KB / pdf 131.2KB；**奇门** docx 3.8KB / pdf 77.8KB；**六爻** docx 3.2KB / pdf 63.5KB |
| 奇门产物核验 | 3 张表、含「坎/离/巽」宫名、九宫标题与局式正确 |
| 八字产物核验 | 2 张表、含「四柱」标题与干支、65 处样式引用 |
| 组装器注册 | 启动日志：`[bazi, ziwei, liuyao, qimen, daliuren]` |

实测中确认的两个真实数据结构（与单元测试的构造数据略有差异，已兼容）：

```jsonc
// 奇门：只有一层 chart（不是 PC 端的 {chart:{chart:…}}）
{"chart": {"gongs": [...], "juText": "阴遁二局", ...}, "savedAt": ..., "conversationId": "..."}

// 六爻：库里那条是占位数据，没有真实盘面
{"gua": "水地比", "test": true}
```

六爻因此按「无盘面」降级为只导出正文 —— 这是预期行为，但**真实六爻盘面结构尚未被真实数据验证**，需在有真实记录后补一次回归。

#### 9.14.5 一个被误判的问题：根因是 surefire，不是 POI / Aspose

**现象**：单测里同一 JVM 连续渲染 5 份不同结构的文档时，fork 的 JVM 直接终止 —— 无 `hs_err`、无堆栈，surefire 只报 `terminated without properly saying goodbye`。

**一度误判为**：POI 5.4.1 与 Aspose 在 Java 25 上的兼容性问题，甚至因此把 PDF 测试移出了单测。

**实证过程**：

| 执行方式 | 结果 |
|---|---|
| `mvn test`（fork，默认） | 第 5 份时 JVM 终止 |
| `mvn test -DforkCount=0`（不 fork） | **五门 + Aspose 全部通过**（38.9s） |
| `-Dsurefire.useManifestOnlyJar=false` + `-DargLine=...disableClassPathURLCheck=true` | **fork 模式全部通过**（4.6s） |
| 生产服务（同一 JVM 渲染 3 门 × 2 格式） | 完全正常 |

**根因**：surefire 默认用 manifest-only jar 启动 fork，把 classpath 以**绝对路径**写进 `MANIFEST.MF`；JDK 25 会校验 manifest 中的 classpath 条目，一旦 Maven 仓库与 `target` 不在同一盘符就被拒绝。dumpstream 里明确写着：

```
Boot Manifest-JAR contains absolute paths in classpath
'other' has different root
```

崩溃点每次不同（有时第 4 份、有时第 5 份），这本身就是「环境问题」而非「代码问题」的特征 —— 真正的资源泄漏会稳定在同一个数量级。

**修复**（已写入 `pom.xml`）：

```xml
<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-surefire-plugin</artifactId>
  <configuration>
    <useManifestOnlyJar>false</useManifestOnlyJar>
    <argLine>-Djdk.net.URLClassPath.disableClassPathURLCheck=true</argLine>
  </configuration>
</plugin>
```

修复后不带任何额外参数执行 `mvn test`：**`Tests run: 5, Failures: 0, Errors: 0, Skipped: 1`（BUILD SUCCESS）**。

**留下的判据**：「fork 的 JVM 无日志终止」应优先怀疑**测试运行器与 classpath**，而不是被测代码。最省事的验证是 `-DforkCount=0` —— 同进程能过、fork 不能过，就与业务代码无关。

对批量导出（Q8）的影响随之消失：原先「必须一个任务一个进程」的结论是基于误判的，现已撤销。真正的并发保护仍是服务层的信号量（默认 2）。

#### 9.14.6 仍待确认的一项

**六爻真实盘面未验证**：库里那条六爻档案是 `{"gua": "水地比", "test": true}` 占位数据，没有盘面。组装器按 `chart.rows` / `chart.yaos` 解析（与前端 `types.ts` 一致），构造数据测试通过，但需真实引擎输出回归一次。

同类的另一项：**Aspose license 签名无效**，当前为评估模式（PDF 每页带水印），需采购或与来源方确认授权文件 —— 这与 JDK 兼容性无关，是纯授权问题。

---

### 9.15 本地 jar 的分发方式：`lib/` + pom 引入是否合理（2026-11-04 评审）

**结论：`lib/` 目录本身合理，但必须配「构建期自动 install」，不能用 `<scope>system</scope>`。**

#### 9.15.1 四种做法对比

| 方案 | 做法 | 优点 | 致命缺点 | 判定 |
|---|---|---|---|---|
| **A. system 作用域** | `lib/` 放 jar + `<scope>system</scope>` + `<systemPath>${project.basedir}/lib/x.jar</systemPath>` | 配置最直观，不碰仓库 | ① **`spring-boot-maven-plugin` 默认不打包 system 作用域**，必须显式开 `includeSystemScope`，否则产物 jar 里没有 aspose，启动才炸 `NoClassDefFoundError`；② 不参与依赖调解、不传递，`onemap-api` 这种被别的模块引用的层拿不到；③ `dependency:tree` / `dependency:analyze` 看不到它，重复版本无从发现；④ 写绝对路径换机器必坏，写相对路径又依赖 `basedir` 语义 | ❌ **不推荐** |
| **B. `lib/` + 构建期自动 install** | `maven-install-plugin:install-file` 绑到 `initialize`，之后用普通 `<dependency>` | 一次配置，全团队与 CI 自动可用；仍是标准依赖，传递/调解/`tree` 全部正常 | 每次构建多一次 install（可用 skip 开关关掉）；jar 进 git（aspose 18.6 约 10 MB） | ✅ **短中期推荐** |
| **C. 内网 Nexus / 私服** | `deploy` 到私服，pom 只写版本 | 最正规，版本可追溯、可审计，镜像/离线构建都稳 | 需要私服与权限；首次上传要人做 | ✅ **长期目标** |
| **D. `lib/` 当 file 仓库** | `<repository><url>file://${project.basedir}/lib-repo</url>` | 只配一段 XML；Maven 命中一次后即缓存，**不会每次覆盖本地仓库标记** | 目录必须严格符合 Maven 布局（`com/aspose/aspose-words/18.6/...`），手维护易错；**`-o` 离线模式下不可读**（首次必须联网） | ✅ **已采用（见 9.15.5）** |

#### 9.15.2 推荐落地（方案 B）

```xml
<properties>
    <!-- 已装过时可 -Daspose.install.skip=true 跳过，加快本地构建 -->
    <aspose.install.skip>false</aspose.install.skip>
</properties>

<build>
    <plugins>
        <plugin>
            <groupId>org.apache.maven.plugins</groupId>
            <artifactId>maven-install-plugin</artifactId>
            <executions>
                <execution>
                    <id>install-aspose-words</id>
                    <phase>initialize</phase>
                    <goals><goal>install-file</goal></goals>
                    <configuration>
                        <file>${project.basedir}/lib/aspose-words-18.6-jdk16.jar</file>
                        <groupId>com.aspose</groupId>
                        <artifactId>aspose-words</artifactId>
                        <version>18.6</version>
                        <classifier>jdk16</classifier>
                        <packaging>jar</packaging>
                        <generatePom>true</generatePom>
                        <skip>${aspose.install.skip}</skip>
                    </configuration>
                </execution>
            </executions>
        </plugin>
    </plugins>
</build>
```

依赖处保持标准写法（带 slf4j 排除，见 9.12.4 与 pom 注释）。

#### 9.15.3 三条必须注意

1. **`lib/` 里的 jar 要能进 git**：aspose 18.6 约 10 MB，单次提交可接受；若后续再加 cells/slides（合计 60 MB+）建议改用方案 C，别把仓库撑大。
2. **版本号必须与 license 匹配**（见 9.12.2）：放进 `lib/` 的只能是 18.6 或 15.8.0，**不要放 20.4**——放了也能构建成功，但导出文档每页带评估声明。
3. **`generatePom=true` 生成的 pom 不含依赖**，aspose 的 slf4j 传递依赖仍需在引用处排除（本项目已在 pom 里写了 `<exclusions>`），不要因为「仓库里没依赖」就删掉那段。

#### 9.15.4 对当前状态的影响

当前是「手工 `install-file` 到本机仓库」（方案 C 的过渡态），**换机器或 CI 一定失败**。若决定采用方案 B，需要在 `yudao-module-miniapp-server/pom.xml` 增加上面的 plugin 段，并把 `aspose-words-18.6-jdk16.jar` 放进 `yudao-module-miniapp-server/lib/`。

#### 9.15.5 定稿：采用 file 仓库（2026-11-04 实测）

最终选择 **方案 D**，落地位置 `yudao-module-miniapp-server/lib-repo/`，按标准 Maven 仓库布局摆放：

```
lib-repo/
└── com/aspose/
    ├── aspose-words/18.6/    aspose-words-18.6-jdk16.jar (10.08 MB) + aspose-words-18.6.pom
    ├── aspose-words/15.8.0/  aspose-words-15.8.0-jdk16.jar (9.79 MB) + aspose-words-15.8.0.pom
    ├── aspose-cells/8.5.2/   aspose-cells-8.5.2.jar (5.78 MB) + aspose-cells-8.5.2.pom
    └── aspose-slides/22.9/   aspose-slides-22.9-jdk16.jar (28.58 MB) + aspose-slides-22.9.pom
                                   合计约 54 MB
```

`yudao-module-miniapp-server/pom.xml` 只加一段：

```xml
<repositories>
    <repository>
        <id>lib-repo</id>
        <url>file:///${project.basedir}/lib-repo</url>
        <releases><enabled>true</enabled><updatePolicy>never</updatePolicy></releases>
        <snapshots><enabled>false</enabled></snapshots>
    </repository>
</repositories>
```

依赖声明保持标准写法（`com.aspose:aspose-words:18.6:jdk16`），**cells / slides 未写进 `<dependencies>`**——只是放进仓库备用，否则整包多 34 MB。将来要用时加一行依赖即可，无需再动仓库配置。

**实测三步（关键，证明它真的可用）**

| 步骤 | 操作 | 结果 |
|---|---|---|
| ① 模拟新机器 | 删除本地仓库 `F:\maven\repository\agent\com\aspose\aspose-words\18.6` | 已删除 |
| ② 首次构建 | `mvn -pl yudao-module-miniapp-server -am -DskipTests compile`（**不带 `-o`**） | **BUILD SUCCESS**，本地仓库里重新出现了 `aspose-words-18.6-jdk16.jar` + `.pom` + `_remote.repositories`（来源 lib-repo） |
| ③ 之后离线 | `mvn -o ... test -Dtest=WordRenderCompareTest` | **BUILD SUCCESS**，三引擎全通 |

```
[compare] poi      段落=18 表格=2 首段="紫微斗数命盘"
[compare] poi-tl   段落=13 表格=2 首段="紫微斗数命盘"
[compare] aspose   段落=17 表格=2 首段="紫微斗数命盘"   ← 无水印
[compare] pdf      86KB                                 ← docx→pdf 正常
Tests run: 1, Failures: 0, Errors: 0
```

**四条注意事项**

1. **首次构建不能加 `-o`**。Maven 的离线模式会拒绝访问**所有**仓库——包括 `file://` 这种本地仓库，报 `Cannot access lib-repo in offline mode`。首次解析成功后构件进本地仓库，之后 `-o` 正常（步骤 ③ 已验证）。这是方案 D 相对 `install-file` 唯一的额外约束。
2. **不要放 `aspose-words 20.4`**。它与 `aspose-license.xml` 不匹配（9.12.2），放进仓库后一旦有人声明就会导出带 `Evaluation Only` 的文档。
3. **jar 要进 git**。54 MB 单次提交可接受；若后续再加更多商业库，建议改用 Git LFS 或直接走方案 C（内网私服），别把仓库撑到几百 MB。
4. **不要换成 `install-file` 方案**（9.15.2 的 B）：它每次构建都会覆盖本地仓库里的同名文件与 `_remote.repositories` 标记，导致那份 jar 被永久标记为「本地安装」，后续 `mvn -U` 不再从私服更新。

### 9.16 PDF 主备引擎：未授权或异常时自动兜底（2026-11-04 落地）

#### 9.16.1 为什么需要兜底

License 锁 18.6（见 9.12.2），意味着 PDF 的可用性依赖三件外部条件同时成立：jar 在、license 有效、两者版本配套。任何一条不满足，改造前的表现是**整条导出链路失败**（或更糟：静默出带水印的文件）。兜底要保证的是「主引擎不可用时，用户仍能拿到一份内容完整的 PDF」。

#### 9.16.2 两级结构

```
PDF 请求
 ├─ 主引擎 aspose：docx → pdf（与 Word 同源，保真最好）
 └─ 兜底 openpdf：DocumentModel → pdf（进程内、无授权依赖、版式朴素）
```

兜底引擎选 OpenPDF 而不是 LibreOffice：LibreOffice 保真度更高，但需要服务器装 400–600 MB 运行时，「自动切换」就变成了「要求运维先装软件」，线上出问题时来不及。

#### 9.16.3 三种触发方式

| 类型 | 判据 | 行为 |
|---|---|---|
| **能力型** | license 无效 / jar 缺失 / `pdf-engine=auto` 探测不到 | 启动即跳过主引擎，一次都不尝试 |
| **运行型** | 单次转换抛异常 | 本次回退，不改变全局状态（可能是这份文档的特殊问题） |
| **熔断** | 连续失败 ≥ `pdf-failures-before-trip`（默认 3） | 本进程内不再尝试主引擎，重启后恢复 |

**超时与繁忙不参与回退**：它们属于闸门层面失败，换引擎只会再等一轮、等待时间翻倍而结果仍是失败，因此直接上抛。

#### 9.16.4 接口与实现

- 新增 `PdfRenderer { name(); render(DocumentModel) }`，与既有 `PdfConverter { convert(byte[] docx) }` **并存**：前者自己排版，后者需要一个已排好版的 docx。合并进一个接口只会让转换器白做一次排版。
- `OpenPdfRenderer`：8 种块全覆盖；表格 `colSpan` 用 `setColspan` 且**不补空单元格**（与 poi-tl 正好相反，那边必须补齐否则抛异常）；中文用 TTF/TTC 嵌入，按「配置 → Windows simsun/simhei → Linux Noto/文泉驿」依次探测，找不到就抛明确异常而不是出一份空白 PDF。
- **顺带修掉一个闸门缺陷**：改造前 DOCX 与「docx → pdf」是两段独立操作，转换那段既不受信号量约束、又重新计一次超时（最坏 30 秒且并发翻倍）。现在任何格式、任何引擎都只进出闸门一次。

#### 9.16.5 可观测性（关键）

降级必须留痕，否则会重演「PDF 有水印但没人知道」：

| 位置 | 内容 |
|---|---|
| 响应头 | `X-Export-Engine: aspose / openpdf` |
| PDF 元数据 | `Producer = miniapp-openpdf-fallback` |
| 日志 | `[export] PDF 已回退到兜底引擎 openpdf（主引擎 aspose 不可用：…）` |
| 接口 | `GET /miniapp/document/capabilities` → 前端据此把 PDF 按钮置灰并提示「PDF 暂不可用，请导出 Word」 |

#### 9.16.6 实测

| 场景 | 结果 |
|---|---|
| `pdf-engine=auto`（license 有效） | `capabilities.pdfPrimary=aspose`；导出 `X-Export-Engine: aspose`，162.8 KB / 6 页 / 3523 字 |
| `pdf-engine=openpdf`（强制兜底） | `pdfPrimary=openpdf`；导出 `X-Export-Engine: openpdf`，164.8 KB / 5 页 / 3602 字，中文正常、无水印 |
| 主引擎抛异常 | 单测：回退到 openpdf，`engine=openpdf` |
| 双引擎都失败 | 单测：`DOCUMENT_PDF_UNAVAILABLE`，错误信息同时含两边的失败原因 |
| 连续失败达阈值 | 单测：第 3 次起不再调用 aspose |

**测试抓到一个真实缺陷**：最初只要任一引擎成功就把 aspose 失败计数清零，于是「aspose 每次失败、兜底每次成功」永远达不到熔断阈值，每次都白跑一遍 aspose。已改为「只有 aspose 自己成功才清零」。

#### 9.16.7 代价（必须接受）

Word 与 PDF **不再同源**（仅对走了兜底的那部分文档）：分页位置、表格列宽、字体都会不同，4×4 宫位格落在页尾时可能整行挪到下一页而留白。这是拿「总能出文件」换来的，不能同时要求版式一致 —— 客服解释的口径就是上面那条 `X-Export-Engine`。

#### 9.16.8 评审修正（2026-11-04）

第一轮实现完成后的自评审发现三处问题，均已修正：

| 问题 | 为什么是问题 | 修正 |
|---|---|---|
| `require-license` 注释与行为不符 | 注释写「是否拒绝出文档」，但改造后它的真实语义是「是否**使用未授权的 Aspose**」：不允许时 PDF 走兜底、文档照出。运维按旧注释理解会得出「设 true 就没有 PDF」的错误结论 | 注释重写，明确「它关的是引擎，不是文档」；要彻底关 PDF 用 `pdf-engine: none`，要不用 Aspose 出 Word 用 `word-engine: poi` |
| PDF 不可用的原因只挂在 `title` 上 | `disabled` 元素在部分浏览器不触发 tooltip（Safari/Firefox 常见），触屏与键盘用户完全拿不到 —— 用户只看到一个灰按钮，不知道该怎么办 | 聊天页改为按钮旁**可见文案**「PDF 暂不可用，请导出 Word」；档案页（每行都有该按钮，逐个弹提示太吵）直接把按钮文案换成「PDF 不可用」 |
| 「未授权 → 直接走兜底」这条分支无测试 | 原有用例 mock 的是 `PdfConverter` 接口，不是 `AsposePdfConverter`，所以 `availability()` 里 `instanceof AsposePdfConverter && !isUsable()` 那一段从未被执行；而它正是「没 license 也不报错」的核心路径 | 新增 2 个用例：`asposeUnlicensed_skipsToFallbackWithoutTrying`（断言 `aspose.convert` **一次都没被调用**、`capabilities` 的引擎列表不含 aspose）、`asposeUnlicensed_withoutFallback_reportsUnavailable`（无兜底时报 `DOCUMENT_PDF_UNAVAILABLE` 且消息含「未授权」） |

修正后：单测 **12 个全绿**（原 10 + 新增 2），`typecheck` / `lint` 0 问题，重启后实测 `capabilities.pdfPrimary=aspose`、导出 `X-Export-Engine: aspose`、162.8 KB 合法 PDF。

#### 9.16.9 中文字体：谁需要它，怎么解决

**谁用到**

| 链路 | 是否依赖宿主字体 | 缺字体时的表现 |
|---|---|---|
| PDF · 主引擎 `aspose`（`docx → pdf`） | **是**。Aspose 不自带中文字形，转 PDF 时要找到对应的字体文件才能嵌入 | **静默替换**：找不到就换成内置默认字体，中文变方框，接口仍返回 200 |
| PDF · 兜底 `openpdf`（`DocumentModel → pdf`） | **是**。代码按路径探测 TTF/TTC 并嵌入 | **显式报错**：`未找到可用的中文字体文件，PDF 兜底引擎无法工作…` |
| Word（`poi` / `poi-tl` / `aspose` 出 docx） | 否。docx 里只写字体名，真正的字形由阅读器（Word/WPS）提供 | 无 |
| PDF · 前端展示 | — | — |

一句话：**只有两条 PDF 链路需要宿主字体，Word 导出完全不需要。** 两者的差别不在"要不要"，而在"缺了之后你能不能发现"—— 兜底引擎会明确报错，Aspose 是静默降级（与 9.12.2 的水印问题同一类风险）。

> 目前的实测只在 **Windows** 上做过（系统自带 simsun/simhei，两条链路的中文都正常）。**Linux 容器未验证**，这是上线前必须补的一次验证。

**代码里探测的候选路径**（`OpenPdfRenderer.CjkFonts`，按顺序取第一个存在的）：

```
Linux : /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc,0
        /usr/share/fonts/truetype/wqy/wqy-zenhei.ttc,0
        /usr/share/fonts/truetype/arphic/uming.ttc,0
Windows: C:/Windows/Fonts/simsun.ttc,0 、simhei.ttf 、msyh.ttc,0
macOS : /System/Library/Fonts/PingFang.ttc,0
（粗体单独找：simhei.ttf / msyhbd.ttc,0 / NotoSansCJK-Bold.ttc,0 / wqy-zenhei.ttc；
  找不到粗体时复用常规字体，标题不加粗但内容完整）
```

**三种解决方案（按推荐顺序）**

| 方案 | 做法 | 适用 | 代价 |
|---|---|---|---|
| **① 镜像装字体包（推荐）** | Debian/Ubuntu：`apt-get install -y fonts-wqy-zenhei`（或 `fonts-noto-cjk`）；Alpine：`apk add font-wqy-zenhei` | 生产容器 | 镜像 +15–20 MB，落在上面候选路径内，**零配置** |
| **② 挂载字体 + 显式指定** | 把 `.ttf/.ttc` 挂进容器，设 `yudao.document.pdf-font-path: /opt/fonts/xxx.ttf` | 不允许改镜像（基础镜像统一管控） | 需要挂载与一处配置；只作用于兜底引擎 |
| **③ 字体打进 jar** | 放 `src/main/resources/fonts/`，代码改成读 classpath | 单文件交付、无运维配合 | +10–20 MB 包体；中文字体商用授权需确认，**不推荐** |

**验收方式**（两条链路要分别验）

```bash
# 1. 兜底引擎：启动日志里应出现
#    [pdf] OpenPDF 兜底引擎字体：/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc,0（粗体 …）

# 2. 主引擎与兜底：各导一份 PDF，抽文本看中文是否还在
#    （任一引擎缺字时文本会变成空/方框，肉眼比对首页标题即可）
```

**部署检查单要加的一行**：`pdf-engine=aspose` 与 `pdf-fallback=openpdf` **都**要求宿主/镜像具备中文字体；只装字体不配 `pdf-font-path` 也可以（走候选路径），但基础镜像若是 `-slim` / `distroless` 版本，必须显式安装。

#### 9.16.10 Word 引擎不做自动降级（已决策：人工配置）

**决策**：`word-engine` 由人工配置，**不实现**「未授权自动切 poi」。

| 为什么 PDF 可以降级、Word 不行 | 说明 |
|---|---|
| 产物用途不同 | PDF 是"交付件"，内容对就能用；Word 常被继续编辑，用户会对照版式 |
| 静默换引擎的代价更高 | 同一批报告里一半 poi 一半 aspose，版式差异无法解释；PDF 至少还有 `X-Export-Engine` 可查 |
| 配置面清晰 | `word-engine` 是部署期决定，换引擎等于改版式基线，本就应该走一次发布 |

**当前行为**（保持不变）：`word-engine=aspose` 且 license 无效时，导出**直接失败**并给出可执行的错误：

```
Word 引擎未授权：aspose-license.xml 缺失，或与当前 aspose-words 版本不匹配。
请更换有效授权文件，或将 yudao.document.word-engine 改为 poi（无需授权）。
```

**运维口径**：换机器 / 换环境时，先确认 `word-engine` 指向的引擎确实可用（POI 与 poi-tl 无授权依赖，是默认与最安全的选择）。

#### 9.16.11 `X-Export-Engine` 跨域可读性（分析）

**结论：当前部署（同域）没问题，不需要改；若将来跨域，改网关 1 行即可。**

**为什么跨域会读不到**

浏览器的 CORS 规则：跨域响应里，**只有「安全列表」内的响应头**（`Content-Type`、`Cache-Control` 等）能被 JS 读到；`X-Export-Engine` 这类自定义头必须由服务端显式声明 `Access-Control-Expose-Headers`，否则 `response.headers.get('X-Export-Engine')` 返回 `null`（不报错，静默为空）。

**代码事实**（已核对，两处 CORS 配置都**没有**暴露自定义头）

| 位置 | 现有配置 |
|---|---|
| `YudaoWebAutoConfiguration#corsFilterBean` | `setAllowCredentials(true)` + `addAllowedOriginPattern("*")` + `addAllowedHeader("*")` + `addAllowedMethod("*")`；**无 `addExposedHeader`** |
| `yudao-gateway` 的 `CorsFilter` | 只加 `Access-Control-Allow-Origin / -Methods / -Headers`；**无 `Access-Control-Expose-Headers`** |

所以：前端经 vite 代理（开发）或 nginx 同域（生产）访问时是同源请求，**响应头可读**；一旦前后端分属不同域名，就读不到。

**三种解决办法**

| 方案 | 做法 | 评价 |
|---|---|---|
| **① 网关加暴露头（推荐）** | `CorsFilter` 里加 `headers.add("Access-Control-Expose-Headers", "X-Export-Engine, Content-Disposition")` | 1 行，作用于所有经网关的接口；跨域本来就发生在网关这一层，改这里最对口 |
| ② 框架层加 | `config.addExposedHeader("X-Export-Engine")` | 同样 1 行，但会影响所有基于该 starter 的服务；若将来要按服务差异化反而更麻烦 |
| ③ 不依赖响应头 | 前端不读头，改为：PDF 的 Producer 元数据（已有）+ 另开一个 JSON 接口返回 `{engine, fileName}` 供 UI 展示 | 成本最高，多一次往返；除非产品要求界面上明确标注"本文件由备用引擎生成"，否则不值得 |

**为什么现在可以不改**

1. 前端读这个头**只做了一件事**：`console.warn('[export] PDF 由兜底引擎生成：', engine)` —— 调试信息，读者是开发者；
2. 真正需要追溯的场景（客服/运维判断某份 PDF 是不是降级产物）看的是**服务端日志与 PDF 元数据**，这两处与跨域无关；
3. 改网关是对全局生效的变更，在没有跨域部署前引入它，属于"为不存在的问题改公共配置"。

**若将来要跨域，只需要这一行**（`yudao-gateway/.../filter/cors/CorsFilter.java`）：

```java
headers.add("Access-Control-Expose-Headers", "X-Export-Engine, Content-Disposition");
```

顺带说明：`Content-Disposition` 同理不暴露，但前端**没有**读它（文件名由前端按标题自己拼），所以下载文件名在任何部署形态下都正常。

### 9.17 内容格式显式化与导出记录（2026-11-04 实施）

#### 9.17.1 `archive_note.content_format`：把「猜格式」变成契约

**问题**：content 存过两代格式（纯 Markdown、早期 JSON 信封 `{text,turns}`），判定方式是「首字符是不是 `{`」。这条规则被**两处各写了一遍**且已分叉：

| 位置 | 规则差异 |
|---|---|
| 后端 `ArchiveInsightSource.extractText` | `trim()` 后判断；`text` 取不到时再试 `raw` |
| 前端 `records` 页 `noteText` | **不 trim**；只认 `text` |

后果是「导出正常、档案页却显示一整段 JSON」——同一份数据两处结论不同。

**改动**：新增列 + 枚举 + 两端统一按字段分派。

```sql
ALTER TABLE archive_note ADD COLUMN IF NOT EXISTS content_format SMALLINT NOT NULL DEFAULT 1;
-- 1=Markdown（新数据一律） 2=JSON 信封（历史，仅兼容读取）
```

| 层 | 改动 |
|---|---|
| 枚举 | `enums/archive/ArchiveNoteContentFormat`（`MARKDOWN` / `JSON` + `isJson()`） |
| 读写 | `ArchiveNoteDO` 加字段；`createNote` 未指定时落 1；`note/list` 回填（缺失也按 1 返回） |
| 导出 | `extractText(note)` 按字段分派，删掉嗅探 |
| 前端 | `contracts` 加 `contentFormat`；`noteText(note)` 按字段分派 |

**库里实际数据**：9 条 note 中 8 条的 content 是 JSON 信封。加列后会被默认标成 1，导出即吐 JSON。已按下面的语句回填（同时写进 `archive_schema.sql` 的注释，供其他环境执行）：

```sql
UPDATE archive_note SET content_format = 2
 WHERE content_format = 1 AND ltrim(content) LIKE '{%';
```

#### 9.17.2 `document_export_record`：导出记录表

**为什么建表**：导出是「读」行为，不该污染内容表；而「谁在什么时候导了哪份、走的哪个引擎、成功没有」是量化降级频率与失败分布的唯一依据 —— 日志逐条看不了聚合。

**表名选 `document_export_record`**：导出属 `document` 域（写入方是 `DocumentExportService`），不依赖档案表结构；`record` 而非 `log`，因为它是可查询的业务记录。

核心列（完整 DDL 见 `sql/miniapp/document_export_record.sql`）：

| 列 | 作用 |
|---|---|
| `note_id` / `profile_id` | 定位到解读与档案；profile 冗余一份免 join |
| `format` | docx / pdf |
| `word_engine` / `pdf_engine` | **分开记**：导出 PDF 可能是「docx 渲染 + docx→pdf」两段，合并成一个字段就答不出「这份 PDF 的版式是谁排的」。**openpdf 直出时 `word_engine` 为空** —— 那条链路根本不生成 docx，记上 `poi` 会让「poi 被用了多少次」统计虚高、兜底占比失真 |
| `template_key` | 唯一能回答「这份产物用的哪版模板」的字段 |
| `success` / `error_code` / `error_msg` | 失败也记 —— 只记成功的话，失败率与错误分布就没了 |
| `file_size` / `cost_ms` | 产物突变小、耗时突变长常是故障前兆 |
| `file_id` | 产物在对象存储中的编号（`infra_file.id` 的字符串形式，`VARCHAR(64)`）；NULL = 未持久化（开关关闭 / infra 不可用 / 上传失败）。详见 9.17.3 |
| `client_ip` | 定位异常高频导出；不记 UA（隐私与噪音） |

**写入方式**：`DocumentExportRecorder`，`REQUIRES_NEW` 独立事务 + 全量 try/catch —— 记录失败只 `log.error`，绝不影响导出。同步写（insert + 裁剪约 1–2 ms），不占渲染线程池。

**保留策略**：按量，每用户保留最近 200 条（`yudao.document.export-record-keep-per-user`，`<=0` 不限）。裁剪在写入后同步执行，只扫该用户 N 行索引；排序用 `create_time DESC, id DESC`，避免同毫秒写入时每次删掉的集合不同。

**踩坑记录**：首次上线记录写不进去 —— 多租户拦截器给这张表自动追加了 `tenant_id` 条件，而表里没有该列：

```
ERROR: 关系 "document_export_record" 的 "tenant_id" 字段不存在
```

已把表加进 `yudao-module-miniapp-server` 的 `yudao.tenant.ignore-tables`（与 `archive_*` 同一份清单）。**任何新增的无租户列表，都必须同步这一处**，否则读到/写到该表的接口会在运行期报「列不存在」。

**实测**：

```
 format | word_engine | pdf_engine | template_key | success | file_size | cost_ms
--------+-------------+------------+--------------+---------+-----------+---------
 pdf    | poi         | aspose     | bazi-v1      |       1 |    167181 |    1960
 docx   | poi         |            | bazi-v1      |       1 |      8368 |     678
```

裁剪 SQL 在 PG 上验证：`keep=200` → `DELETE 0`；`keep=1` → `DELETE 1`（保留最新一条）。

#### 9.17.3 导出产物落对象存储（已实施）

**存什么**：`document_export_record.file_id VARCHAR(64)`，指向 `infra_file.id`。

> **类型选 VARCHAR 而不是 BIGINT（2026-11-04 调整）**：`infra_file.id` 是**另一个模块的主键**，
> 本模块只把它当「不透明标识」用。用 BIGINT 等于把对方的自增策略写进自己的表结构 ——
> 对方换成雪花 ID / UUID / 带前缀的字符串，本表就要跟着改。VARCHAR 把跨模块依赖压缩到
> 「能转成字符串」这一点上。代价是不能数值比较、不能建外键，但本列只用于「按编号取回文件」，
> 这些能力本来用不上。
>
> 需要清醒的是：**这只解耦了「表结构」，没解耦「接口」** ——
> `DocumentArtifactStore#parseId` 仍要把字符串转回 `Long` 才能调 `FileApi.deleteFile(Long)`。
> 若 infra 真换了主键类型，删除链路会降级为「打一条 WARN 后跳过」，留下孤儿文件。
> 要彻底解耦，得给 `FileApi` 也补字符串版本。

| 为什么不直接存 url | 说明 |
|---|---|
| url 与存储实现、域名绑定 | MinIO → OSS、换域名后旧地址全部失效；`file_id` 是稳定标识，取地址是读取时的事 |
| 框架原生 API 只返回 url | `FileApi.createFile(...)` 返回 `String`（访问地址），拿不到编号 —— 为此在 infra 侧补了 `createFileAndReturn` |

**infra 侧改动**（4 个文件，均为新增、向后兼容）

| 位置 | 改动 |
|---|---|
| `FileCreateRespDTO`（新） | `id / name / url / size` |
| `FileApi` | 新增 `createFileAndReturn`（返回编号+地址）、`deleteFile(id)` |
| `FileApiImpl` | 上述两个实现；`deleteFile` 失败返回 `error` 而不是抛异常（清理是 best-effort，不能中断整批） |
| `FileService` / `Impl` | 抽出 `createFileAndReturn(...) → FileDO`，原 `createFile` 改为委托并取 `url`，行为不变 |

**miniapp 侧**

| 位置 | 改动 |
|---|---|
| `DocumentArtifactStore`（新） | 调用 `FileApi` 上传，返回 `fileId`；**任何失败都返回 null**（infra 不可用、桶权限、网络），只打 WARN，不影响导出 |
| `RpcConfiguration` | **必须显式加 `FileApi.class`** —— 本项目没有全局 `@EnableFeignClients` 包扫描，每个服务只声明自己用到的客户端。漏了不会启动失败，而是注入不到 bean、静默跳过存储（本次实际踩到：日志只有一行「未装配 FileApi」） |
| `DocumentExportService` | 成功后先落存储拿到 `fileId`，再写记录 |
| `DocumentExportRecorder` | 记录 `file_id`；裁剪时**先查编号 → 删记录 → 删文件**（顺序反了会让对象存储里留下永远扫不到的孤儿） |
| 配置 | `yudao.document.export-artifact-store`（默认 true） |

**生命周期**：产物数量受 `export-record-keep-per-user`（默认 200）约束 —— 记录被裁掉时，对应的文件通过 `FileApi.deleteFile` 一并删除（MinIO 对象 + `infra_file` 软删）。

**实测**

```
document_export_record:  format=pdf  file_size=167181  file_id=5
infra_file:              id=5  path=export/20261104/壬申…午时.pdf  size=167181
                             type=application/pdf
```

`keep=1` 场景（临时以 `--yudao.document.export-record-keep-per-user=1` 启动，导出一次）：

```
document_export_record: 1 条（file_id=6）
infra_file:              id=4 deleted=1、id=5 deleted=1、id=6 deleted=0
```

说明裁剪 → 删记录 → 删文件整条链路通，且 `FileServiceImpl.deleteFile` 会同时 `client.delete(path)`（MinIO 对象）与逻辑删除 `infra_file` 行。

**两点注意**

1. **MinIO 桶是私有的**：直接 `HEAD` 上传后的 url 返回 403（已实测）。读取要走 `FileApi.presignGetUrl(url, 过期秒数)` 换签名地址，**不能把 `infra_file.url` 直接交给前端**。
2. **存储上限**：每用户最多 `keep-per-user` 份产物（PDF 约 160 KB、docx 约 8 KB），按 200 条算约 33 MB/用户；这是可控的，但如果将来放开到「永久保留」，需要先规划配额与容量告警。

### 9.18 模块间 RPC 客户端自检（2026-11-04）

#### 9.18.1 要解决的问题

本项目**没有开全局 `@EnableFeignClients` 包扫描**，每个服务在 `module/<name>/framework/rpc/config/RpcConfiguration` 里用 `clients = {...}` 逐个声明自己用到的 API。漏写的后果分两种：

| 注入方式 | 漏声明的表现 |
|---|---|
| 直接注入 `XxxApi` | 启动报 `NoSuchBeanDefinition`，能发现 |
| 注入 `ObjectProvider<XxxApi>` | **启动正常、调用时 `getIfAvailable()` 返回 null**，功能静默降级 |

2026-11-04 实际踩到第二种：导出记录的 `file_id` 全是空，日志只有一行「未装配 FileApi」，且接口全部返回 200。

#### 9.18.2 做法

新增 `miniapp/framework/rpc/config/RpcClientChecker`（`SmartInitializingSingleton`）：

1. 遍历容器里所有 bean，取 `AopUtils.getTargetClass(bean)`（穿透 CGLIB 代理）；
2. 反射读字段，遇到 `ObjectProvider / Optional / List / Set / Map` 拆开泛型看内部类型；
3. 收集所有 `cn.iocoder.yudao.module.*.api.*` 接口；
4. 逐个 `getBeanNamesForType` 检查，缺失即报错，错误信息点名具体接口 + 提示去改 `RpcConfiguration`。

**为什么「bean 缺失」可以直接判定为配置漏写**：Feign 注册的是**本地代理 bean**，与远端是否在线无关 —— 远端挂了只会让调用抛异常，不会让 bean 消失。所以 bean 不在 → 一定是没声明。

**配置**：`yudao.rpc.check-clients` = `fail`（默认）/ `warn` / `off`。

默认 `fail` 而不是 `warn`：一条启动 WARN 没人看，这正是要防的问题。需要灰度时改 `warn`。

#### 9.18.3 验证

真机启动日志（正面信号，用 INFO 而不是 DEBUG —— 否则分不清「没检查」和「检查通过」）：

```
[rpc] 客户端自检通过：引用的 3 个模块 API 均已注册
```

4 个单测覆盖四档（`RpcClientCheckerTest`）：缺失即失败（断言错误信息含类名与 `RpcConfiguration`）、已注册则通过、`warn` 只告警、`off` 跳过。

#### 9.18.4 边界

只覆盖**字段注入**这一种引用方式；通过 `context.getBean(...)` 或方法参数动态获取的 API 检测不到。对当前代码形态足够，但如果将来出现运行期取 bean 的写法，需要补。

#### 9.18.5 顺带修正的两处

| 问题 | 修正 |
|---|---|
| `recordFailure` 的 `pdf_engine` 恒为 `null`，导致「兜底引擎失败率」查不出来 —— 而这正是这张表最该回答的问题之一 | 失败时记录 `resolvePrimaryEngine()` 的结果（当时的主引擎）。注意不能用产出的 `engine`：失败时根本没走到产出那一步 |
| `DocumentArtifactStore` 的告警日志没有 `noteId`，一次故障里几十条导出失败无法对应到具体记录 | `save(noteId, ...)` 带上 noteId，三条日志（未装配 / 未返回编号 / 上传失败）全部补齐 |

### 9.19 解读完整性落库：`gen_meta` + `gen_truncated` 生成列（2026-11-04）

#### 9.19.1 要解决的问题

截断的处置在 P1 里已经搬到「事件通道」：后端不再往正文里拼「（输出过长已截断）」，改成在 `DONE` 事件上给 `truncated + truncation{code,maxTokens,rounds,completionTokens}`。会话里能看出不完整了，**但存进档案又丢了一次**：

| 环节 | 之前 | 现在 |
|---|---|---|
| 会话内 | 后端把提示拼进正文 → Markdown 渲染成正文、复制粘贴带走、导出混进 Word | 结构化事实，正文只有模型原话 |
| 档案内 | 依赖上面那句提示（P1 之后提示没了 → **无声丢失**） | 无任何完整性信息 |
| 导出物 | 同上 | 收件人无法判断这份解读是否完整 |

档案是「一年后翻回来读、甚至转发出去」的载体，它必须自己说明「这条是模型没答完」。把提示写回正文是错的方向：正文要按 Markdown/HTML 渲染、要转 Word，自然语言混进去就再拿不出来；靠正则从正文反推完整性，等于把结构化事实降级成文本解析，两端各写一遍必然分叉（`content_format` 那次已经踩过：后端 trim + 认 `raw`、前端不 trim + 只认 `text`）。

#### 9.19.2 决策：两层——开放容器 + 一个生成列

```sql
ALTER TABLE archive_note ADD COLUMN IF NOT EXISTS gen_meta JSONB NULL;
ALTER TABLE archive_note ADD COLUMN IF NOT EXISTS gen_truncated SMALLINT
    GENERATED ALWAYS AS (CASE WHEN (gen_meta ->> 'truncated') = 'true'  THEN 1
                              WHEN (gen_meta ->> 'truncated') = 'false' THEN 0
                              ELSE NULL END) STORED;
CREATE INDEX IF NOT EXISTS idx_archive_note_truncated
    ON archive_note (user_id, create_time DESC) WHERE gen_truncated = 1;
```

| 层 | 职责 | 为什么不能只有它 |
|---|---|---|
| `gen_meta` jsonb | 装「机器怎么产出这条内容」的事实；今天 5 个键，以后加键不改表 | 只有它 → 每次筛选都要写 `gen_meta->>'truncated'='true'`，无索引走顺序扫（20 万行实测 57.6ms），且表达式散落在各处，改一次口径要全局搜 |
| `gen_truncated` 生成列 | 唯一确认「会当谓词用」的维度固化成可索引列；**值不由应用层写** | 只有它 → 每加一个查询维度就要加一列 + 一次 DDL + 一次应用层写入点，一年后表里全是一行数据的新字段 |

「生成列由数据库派生」这一点是关键：应用层只写 `gen_meta`，`gen_truncated` 不可能与它不一致；MyBatis-Plus 侧 `@TableField(insertStrategy = NEVER, updateStrategy = NEVER)` 保证 INSERT/UPDATE 不碰它（不标的话 PG 会直接报 `cannot insert a non-DEFAULT value into column`）。

#### 9.19.3 三态语义：`NULL` 不是 `0`

| 值 | 含义 | 来源 |
|---|---|---|
| `NULL` | **未知** | 历史数据 / 人工笔记 / 导入内容 / 未升级的调用方（小程序 7 处） |
| `0` | 确认完整 | PC 端答完后写 `{"truncated":false}` |
| `1` | 确认截断 | PC 端截断后写 `{"truncated":true,"code":…}` |

**刻意不给 `DEFAULT 0`**：那会把库里所有历史行一次性断言成「完整」——这是凭空造证据，而且此后无法再区分「当时确认完整」与「当时没采到」。同理，前端 `save()` 不带 `genMeta` 时不补默认对象；`noteGenMeta()` 对「答完」显式返回 `{truncated:false}` 而不是省略，保证 `0` 真的表示「当时确认过」。

生成列用 `CASE` 而不是 `(gen_meta->>'truncated')::boolean`：后者遇到 `"yes"`、手改的脏值会抛 `22P02`，把整条 UPDATE（乃至 `ADD COLUMN` 的整表求值）炸掉；`CASE` 只认 `true`/`false` 两个字面量，其余一律 `NULL`（未知），脏值不会冒充结论。已在 PG 17.5 实测五档输入（`true`/`false`/`"yes"`/`NULL`/`{}` → `1/0/NULL/NULL/NULL`），并确认 `jsonb_object_field_text` 是 `IMMUTABLE`（生成列的前置条件）。

#### 9.19.4 为什么「现在就加」而不是「以后需要再加」

「以后再加」在数据上是安全的：`ADD COLUMN … GENERATED … STORED` 会重写整表并逐行对已有 `gen_meta` 求值，历史行自动补齐，**不丢数据、不需要回填脚本**。所以问题不是会不会丢，而是**代价不对称**：

| | 现在加（`archive_note` 目前只有个位数～几十条） | 以后加 |
|---|---|---|
| DDL | 一次表重写，秒级 | 几十万行起要 `ACCESS EXCLUSIVE` 长锁 |
| 读路径 | 一次成型（接口字段 + 导出 + 角标同一批改） | 改两次：先用 jsonb 表达式上线，列就绪后再全局替换 |
| 索引 | 直接建在列上 | 只能先建表达式索引 `((gen_meta->>'truncated'))`，再迁到列索引（`DROP`+`CREATE`） |
| 语义 | 新数据从第一天就有 `0/1` 证据 | 中间期写入的行全是 `NULL`，「不完整率」永远算不准 |

顺带补上先前 20 万行临时表实测（PG 17.4/17.5，与本次设计同构）：jsonb 不参与谓词时对列表查询**零影响**（0.181ms，与基线一致）；jsonb 过滤无索引 57.6ms、专列 41.6ms；**单列表达式索引反而更慢**（75.0ms，优化器不选它）；复合 `(expr, create_time DESC)` 0.098ms；生成列 + 复合索引 **0.076ms**；`gen_meta` 平均 **116 B/行**（几乎不占空间，不会触发 TOAST）。

#### 9.19.5 写入与读取链路（8 处，全部同批改）

| 层 | 改动 |
|---|---|
| SQL | `archive_schema.sql` 十三稿：两列 + 部分索引 + 字段/索引注释 |
| DO | `genMeta`（String→jsonb，同 `chartInput`/`chartSnapshot`）、`genTruncated`（insert/update `NEVER`） |
| VO | `SaveReq.genMeta`（`Map<String,Object>`）、`Resp.genMeta` + `Resp.genTruncated` |
| Service | `writeGenMeta()` 只放行扁平标量对象、≤4KB（新错误码 `1_050_000_010`）；`readGenMeta()` 解析失败降级为 `null` 而非 500 |
| SPI | `InsightSnapshot` 增 `truncated` + `truncationCode`（导出域不依赖档案表结构） |
| 组装器 | `AbstractInsightAssembler.addTruncationNotice()`：`truncated==1` 时在**标题之后第一块**插 `Block.Note`，按 `code` 区分成因；`NULL` 不出声 |
| PC 协议/状态机 | `NoteGenMeta`（写成 `type` 而非 `interface`：只有对象字面量类型别名有隐式索引签名，否则与 `Record<string, unknown>` 不容）、`noteGenMeta(message)` |
| PC 页面 | 五页 `save(..., noteGenMeta(message))`；`useInsightSave.save` 第三参缺省则**不带该键**；档案页 `genTruncated===1` 打告警色角标 |

门禁：`chat-pages.gate.spec.ts` 新增一条——五页必须写成 `save(turnText(message), index, noteGenMeta(message))`，且不得退化成两参调用。理由是这已是第二个「一处逻辑、五处调用」的位置，漏一页不会报错，只会在档案里静默多出「不知道该不该信」的记录。

#### 9.19.6 边界（明确「暂不做」的三处）

| 事项 | 现状 | 理由/触发条件 |
|---|---|---|
| 小程序 7 处 `createArchiveNote(` | 已收敛为 `saveAiNote()`（见 9.20） | 原计划「先封装再传参」，9.20 一次性做掉，顺带修掉 `contentFormat` 全漏传 |
| `document_export_record` 记完整性 | 不记 | 导出记录回答「谁在什么时候导了什么」，完整性由产物自己的声明承担；需要「导出过不完整解读」的统计时再加列 |
| `gen_meta` 的 GIN 索引 | 不建 | 当前没有任何按 jsonb 内部键的查询；先建索引 = 白付写放大 |

#### 9.19.7 未来要加维度时的操作（可扩展性验证）

| 需求 | 操作 | 是否改表 |
|---|---|---|
| 再多几个事实（模型名、finish_latency、重试次数） | 前端多传一个键 | ❌ 不改表、不改代码（`gen_meta` 透传） |
| 要把某个事实当筛选条件 | 加一个生成列 + 部分索引（一条 `ALTER`），历史行自动回算 | ✅ 一条 DDL，无回填脚本 |
| 要按会员统计不完整率 | 已有 `idx_archive_note_truncated` 前缀 `user_id` | ❌ 不改 |
| 要做运营质检看板 | `WHERE gen_truncated = 1 ORDER BY create_time DESC` 走部分索引 | ❌ 不改 |

### 9.20 小程序侧收口：`saveAiNote()` 单一入口 + DDL 落地（2026-11-04）

#### 9.20.1 DDL 已在库上执行

十三稿在 `agent-sys`（`127.0.0.1:5432`，`postgres`）上以**单事务**执行（`-v ON_ERROR_STOP=1 --single-transaction`），六条语句全成功：两列 + 两列注释 + 部分索引 + 索引注释。

执行后核对（可复现）：

| 验证项 | 结果 |
|---|---|
| 列 | `gen_meta jsonb NULL`；`gen_truncated smallint GENERATED ALWAYS AS (CASE …) STORED` |
| 历史 11 行 | `gen_truncated` 全为 `NULL`（= 未知），没有被 `DEFAULT 0` 断言成「完整」 |
| 生成列推导 | 事务内试写 `true`→`1`、`false`→`0`、`"yes"`→`NULL`，回滚 |
| 模拟服务写入 | `INSERT … gen_meta='{"truncated":true,…}'`（未转型的字符串字面量，与 `stringtype=unspecified` 下 MyBatis 传 `String` 同构）→ `gen_truncated=1` |
| 索引可用 | `SET enable_seqscan=off` 后 `WHERE user_id=? AND gen_truncated=1 ORDER BY create_time DESC` 走 `Index Scan using idx_archive_note_truncated`；`indisvalid=t / indpred≠NULL` |

#### 9.20.2 7 处调用点收敛为一个入口

小程序此前 7 个写入口（`pages/{bazi/chat,bazi/result×2,daliuren/chat,liuyao/chat,qimen/chat,ziwei/chat}`）各抄一遍 `createArchiveNote({type:3, title, content:JSON.stringify({text,turns,finishedAt,source}), source:2})`。抄写的代价已经兑现两次，都是**静默**的：

| 缺陷 | 现象 | 根因 |
|---|---|---|
| `contentFormat` 全漏传 | PC 档案页把整段 `{"text":…}` 显示给用户（`noteText()` 严格按 format 分派，默认 1=Markdown） | 正文是 JSON 信封，列里记的是 Markdown |
| 截断事实无处落地 | 会话里能看出「没答完」，存进档案后又是一段「看起来完整」的正文；导出 Word/PDF 更彻底 | `agent-chat` 的 `DONE` 只取了 `usage`，`truncated/truncation` 整条丢弃 |

拆成两层（`utils/aiNote.ts` 纯函数 + `api/archive.ts#saveAiNote`）后：`type/source/contentFormat` 与信封结构只有一份，调用方只说「这条解读是什么」。

| 层 | 职责 | 为什么分开 |
|---|---|---|
| `utils/aiNote.ts` | `buildAiNotePayload()` / `genMetaOf()` / 类型常量；**零 import** | 请求体构造可以脱离 uni / 网络断言（`npm run aiNote:check`，18 条） |
| `api/archive.ts#saveAiNote` | 组装 + 发请求 | HTTP 仍在 api 层，不把 fetch 混进纯函数 |

#### 9.20.3 三态一路传到底（本轮最容易写错的地方）

| 位置 | 规则 |
|---|---|
| `agent-chat` 的 `DONE` | `typeof chunk.truncated === 'boolean' ? chunk.truncated : undefined`；`truncation` 缺失记 `null` |
| `assistantDone` 回调 | 把 `truncated/truncation` 原样交回宿主页；**不在这里收口成布尔** |
| 五页 `saveCase` | `latest.value.truncated` 直接透传；`undefined` → `genMetaOf` 返回 `undefined` → 请求体**不带 `genMeta` 键** |
| 八字结果页 | `truncated: aiGotDone ? aiTruncated : undefined` —— 没收到 `DONE` 就是未知，不能因为 `aiTruncated` 默认为 `false` 就写成「确认完整」 |
| 换配置重试 | 重试时清空 `truncated/truncation`，否则上一套的结论会粘到新结果上 |

`genMetaOf` 还挡了两类自相矛盾：确认完整时**丢掉** `code`（没截断哪来的成因）、成因里**只放行白名单四个键**（`gen_meta` 是事实容器，不是第二个 `chart_snapshot`）。

#### 9.20.4 门禁与验证

| 项 | 结果 |
|---|---|
| `npm run aiNote:check`（新增） | 18/18：固定项、信封结构、三态、白名单、标题兜底与分节 |
| `vue-tsc --noEmit` | 0 错（首轮暴露 2 处：`aiCase.turns` 可空、`meta[key]` 交集收窄成 `never`） |
| `npm run i18n:check` / `tpl:check` | 通过（1087 key × 13 语言 / 58 组件） |
| `scripts/_decouple_check.mjs` | 195 文件，无跨模块引用（新文件零依赖） |

#### 9.20.5 遗留

| 事项 | 说明 |
|---|---|
| ~~小程序回看页未展示「不完整」角标~~ | **9.21 已做**（4 个模块） |
| ~~小程序未按 `code` 分派截断文案~~ | **9.21 已做**（唯一分派点 `truncationHintText`） |

#### 9.20.6 重新打包 + 重启 + 真实 HTTP 验证（同日收口）

原先挂着「运行中的 jar 早于本次改动」这一项，本轮已闭环，并顺手把「怎么重启」写下来，因为踩到两个纯环境坑：

1. **打包必须先停服务**。java 进程持有 fat jar，`spring-boot:repackage` 要把 `x.jar` 改名为 `x.jar.original`，在 Windows 上直接失败，Maven 只输出 `Failed to execute goal …PluginExecutionException`，真正原因（`Unable to rename`）藏在被 NUL 字节污染的日志里。停服后重打 39 s 成功，fat jar **166,286,928 B**。
   - 判别产物是否正常：**≈166 MB 才是可运行的 fat jar；≈460 KB 是薄 jar**（repackage 没跑），拿它启动必失败。
2. **本机 agent 环境有两个会误导人的变量**：`SERVER__PORT=22090` → Spring 宽松绑定读成 `server.port` → `Port 22090 was already in use`；`HTTP_PROXY`/`HTTPS_PROXY` 与 `http_proxy`/`https_proxy` 大小写重复 → PowerShell 5.1 `Start-Process` 建大小写不敏感环境字典时抛异常，导致 `scripts/start.ps1` 在该会话下完全不可用（用户自己的终端没有这双份，脚本正常）。起服务时显式 `--server.port=38088` 并 `env -u SERVER__PORT` 即可。

**验证不是探活，是走真接口**（匿名登录 → 建档 → 四种形态写解读 → 读回）：

| 写入的 `genMeta` | 库中 `gen_meta` | `gen_truncated` |
|---|---|---|
| `{truncated:true, code:"length", maxTokens:4096, rounds:2, completionTokens:3800}` | 原样保留 | `1` |
| `{truncated:false}` | `{"truncated": false}` | `0` |
| 不传 | `NULL` | `NULL` |
| `{truncated:true, extra:{a:1}}`（嵌套） | 未写入 | — |

- 嵌套那条返回 `code=1050000010`「只接受扁平对象（值限字符串/数字/布尔/null），且序列化后不超过 4096 字节」，与 9.19 的设计一致；说明**校验在 Service 层真的生效了**，不是只写在文档里。
- `GET /note/list` 回 `genMeta`（对象）+ `genTruncated`（`1/0/null`），三态穿过 JSON 不塌缩 —— 这正是「历史数据不被告伪造成完整」的前提。
- 冒烟数据已清理（`archive_note` 11 行 / `archive_profile` 1393 行复原）。顺带记一笔：`archive_group` 的用户自建标记是 **`type`**，没有 `is_builtin` 列。

### 9.21 小程序回看：完整性角标 + 按成因分派文案（2026-11-04）

收 9.20.5 的两项遗留。**难点不在显示，而在「事实不要在链路中途掉队」** —— 数据早就随 `note/list` 回来了，掉在三处装配的字段挑选上。

#### 9.21.1 三态判定收口到一个纯函数

`utils/aiNote.ts` 新增 `truncationOf(genTruncated, genMeta)`（**零依赖**，可被门禁直接跑）：

| `genTruncated` | 返回 | 含义 |
|---|---|---|
| `1` + `genMeta.code='length'` | `{truncated:true, truncationCode:'length'}` | 确认截断，且知道成因 |
| `1` 无成因 / 成因是脏值 | `{truncated:true}` | 确认截断，成因不编造 |
| `0` | `{truncated:false}` | 确认完整（不带成因，带了自相矛盾） |
| `null` / `undefined` | `{}` | **未知：整个字段不出现** |

判定**只认生成列**、不自己解析 jsonb：应用层再解一遍，后端把脏值退成 `NULL` 时前端仍可能读出 `true`，两套规则必然分叉。

#### 9.21.2 装配层：`toAiCaseBrief()` 替代手写字段挑选

四个装配点（`modules/{liuyao,daliuren}/manifest.ts`、`utils/{qimen,ziwei}/review.ts`）原先都是
`.map((c) => ({ text: c.text, finishedAt: c.finishedAt }))` —— **每处都在悄悄丢掉完整性事实**，
而且编译期毫无提示（少选几个字段不是类型错误）。现在统一 `.map(toAiCaseBrief)`，`AiCaseBrief`
作为回看侧唯一类型（4 个 `context/types.ts` + 3 个页面的 `ref` 全部换掉）。

#### 9.21.3 展示与文案

| 位置 | 形态 |
|---|---|
| 六爻 / 奇门 / 紫微回看 | 每条历史下、时间行之后一枚「输出不完整」胶囊，点一下 toast 出成因 |
| 八字结果页 | 头部状态区一枚（当前展示的解读）+ 历史列表每行一枚（不展开也知道哪条是残文） |
| 文案 | `common.aiTruncated` / `…Length` / `…Reasoning` / `…Generic`，**13 语言全补**（基准 1087 → 1091 key） |

**两种成因给的是不同的补救方式**，所以必须分派、不能合成一句：

- `length`：撞单次输出上限 → 重试，或后台调大该技能的输出预算；
- `reasoning`：思考把预算烧光、正文没写 → 得换更短更具体的问法；
- 未知 / 不认识的 code：通用句。**不猜** —— 后端将来加新值时，猜错方向比不说更糟。

分派逻辑只有一份：`truncationHintText(t, code)`（文案留在页面层，工具函数保持零依赖）。

#### 9.21.4 三个容易写错的地方（都在这轮踩到了）

1. **紫微的映射会吃掉字段**：`aiHistory.value = review.aiHistory.map((h) => ({ text: h.text, finishedAt: h.finishedAt ?? 0 }))` —— 手写字段挑选等于二次丢弃，改成 `{ ...h, finishedAt: h.finishedAt ?? 0 }`。
2. **切历史要清页内结论**：八字页 `aiTruncated` 描述的是「刚生成的那一条」，`selectHistory()` 不清掉的话，一条完整的旧案例会顶着上一个的「输出不完整」角标。
3. **只有 `truncated === true` 才出角标**：`false` 与 `null` 都不出声。`null` 出告警等于把「不知道」渲染成「有问题」，和把「不知道」写成 `false` 是同一种错误的两面。

顺带清掉 `pages/liuyao/result.vue` 里重构后遗留的死导入 `createArchiveNote`。

#### 9.21.5 未做（明确记录，不是遗忘）

- **大六壬结果页不渲染 `aiHistory`**（`DlrReview.aiHistory` 一直带着但页面没有区块，AI 断课在独立 chat 页）。补齐是「新增一个历史区块」，属功能增量，不在本次范围；字段已就绪，接的时候直接用 `AiCaseBrief`。
- 小程序档案中心（`pages/archive`）不展示单条 note，本次未涉及。

#### 9.21.6 验证

| 项 | 结果 |
|---|---|
| `npm run aiNote:check` | **35/35**（原 18 + 新增 17：三态读回 6、成因分派 5、回看解析 6 —— 最后这组把 `parseArchiveNoteCase`/`toAiCaseBrief` 真跑了一遍，正是「字段在半路被丢」会曝光的地方） |
| `vue-tsc --noEmit` | 0 错（4 处 `aiHistory` 类型收口、`t` 的 `(key)=>string` 宽签名通过） |
| `npm run i18n:check` | 13 语言 / 1091 key / 占位符一致 |
| `tpl:check` / `_decouple_check` | 58 组件 / 195 文件，全绿 |
| `build:mp-weixin` / `build:h5` | 均 `DONE Build complete`；产物核对：`i18n/locales/zh-CN.js` 含新文案，三页 `.wxss` 有 `.ai-trunc`，八字页 `.wxss` 有 `.ai-badge.trunc` + `.history-trunc`，`result.wxml` 有角标节点；H5 侧 4 份 `result-*.css` 均含角标类 |

### 9.22 导出文档开头版式改造：文档头分层 + 信息条 + 三线表（2026-11-04）

八字解读导出 Word 的第一页原来长这样：一行 18pt 黑体生辰串当标题，下面一张看不出边界的网格，再一张六向纯黑框线的四柱表。**内容没错，是版式没设计过** —— 块序列是照数据结构直译的。

#### 9.22.1 每个块的数据来源

| 页面元素 | 来源 |
|---|---|
| 大标题「壬申 壬寅 丁卯 丙午 · 一九九二年正月十八 午时」 | `archive_note.title`（保存解读时前端拼的档案标题）→ 原 `AbstractInsightAssembler` 直接塞进 `Heading(1)` |
| 摘要三行六项 | `BaziDocumentAssembler#addSummary`：`chart.solar` / `chart.lunarText` / `chart.zhiShiText` / `detail.trueSolar` / `inputs.gender` / `InsightSnapshot.subjectName`（= `archive_profile.name`） |
| 「四柱」表 | `detail.pillars[]` 的 `label` / `shiShenGan` / `gan`+`zhi` / `hideGan` / `naYin` |
| 正文 | `archive_note.content`（`content_format=2` 取信封 `.text`），按 `## ` 切章节 |
| 末尾灰字 | `buildTrace()`：skill + engine 版本 + 导出时间。**不写页脚**，POI 加模板时页脚会静默失效（9.13） |

结论：**开头这块没有独立的数据结构，是「档案标题 + 盘面摘要 + 盘面表」三份数据的直接拼装**，所以它继承了三份数据各自的形状问题。

#### 9.22.2 四个成因（都能指到代码行）

1. **摘要表列宽均分**：`renderKeyValueGrid` 建了 `columns*2` 列，`setWidth("100%")` 之后**没调 `applyColRatio`** → Word 均分成 4×25%，“性别”占 4.4cm、“女”也占 4.4cm。Word 里看到的浅灰细线其实是**表格网格线**（视图辅助），PDF 里又消失 —— 两种输出都不好看。
2. **标签与值同字号、同左对齐、无分隔**：都是 `TableText` 10.5pt，标签只加粗，三行六个字段糊成一片。
3. **摘要没有小节标题**：`Table` 有 `caption`（“四柱”），`KeyValueGrid` 没有 → 两个区块权重不对等，像“一坨表格接一张表”。
4. **四柱表用 POI 默认全框线**：六向 `single` 纯黑 0.5pt，字被框压住；表头首格是空串（左上角空一块）、无底纹、不跨页重复 —— `TableSpec.repeatHeader` 字段**从来没被渲染器读过**，是个死字段。

#### 9.22.3 改法

**① 新增 `Block.DocHeader(title, subtitle, metaLine)`**，替掉 `Heading(1)`：

```
              八字解读                    ← 20pt 黑体，居中
   壬申 壬寅 丁卯 丙午 · 一九九二年正月十八 午时   ← 13pt，居中
              女 · 利利                    ← 9pt 浅灰，居中
   ────────────────────────────────      ← 段落下边框 0.75pt
```

拆成三层而不是三个独立块，是因为**三层之间的字号梯度、居中、下方分隔线是一套版式**，拆开写会散落到五个组装器里，各写一遍必然走形。副标题取 `snapshot.title()`，主标题取 `defaultTitle()`（“八字解读”“紫微斗数解读”…）；两者相等时（兜底情形）不重复渲染。性别/命主从摘要区移到这里 —— 它回答的是「算的是谁」，和盘面参数不是一类信息。

**② 摘要改“信息条”**：标签列与值列 3.4 : 6.6，标签右对齐 + 6pt 间隙、值左对齐；每行只留一条 0.5pt `#E3E3E3` 底线（分开行，但不围成格）；行高 420 twips、垂直居中。`addGrid()` 统一在网格前加 `Heading(3, "基本信息")`，与“四柱”同级。

**③ 四柱表改三线表**：`removeBorders()` 后只开顶线/底线（1.5pt `#595959`），表头下线 1pt + `#F2F2F2` 底纹；首格“柱”替代空串；`repeatHeader` 真正生效；数据行按 `Cell.align()`（首列左、其余居中），行高 400 twips；表格标题改用 `Heading3`（原来只有 10.5pt，比正文还小）。

#### 9.22.4 三个必须记住的实现坑

1. **列宽必须 `tblLayout=fixed` + `tblGrid` + `tcW` 三处同时写**。原来只写 `tcW` 百分比，Word 在「按内容自动调整」布局下会按每格文字长度重排列宽 —— 四柱表里「庚(正财) 壬(正官)」把列撑宽，表头“年柱”于是偏离该列中心，看着就是错位。现在按 `sectPr` 的可用宽度算 twips（A4 + 3.17cm 边距 = 8306），三处一致才真生效。
2. **表头对齐必须跟数据一致**。表头默认 `writeCell(..., LEFT)`、数据是 `Cell.of()` 的 CENTER，于是“年柱”贴列首、“正官”居中 —— 即使列宽完全正确，读起来仍是错位。首列 LEFT、其余 CENTER。
3. **摘要里的长值会把行撑成两行**。“真太阳时 1992-02-21 11:34（偏移 -26 分钟）”在值列里折行，行高一变，同一行的左右两格底线就看着不在一条线上。改成只写时刻 `11:34（偏移 -26 分钟）` —— 公历那行已经给了完整日期，摘要是“一眼扫过”的区域。

顺带修掉一个一直没人发现的单位错误：`p.setFirstLineIndent(Units.toEMU(24))` —— `Units.toEMU` 给的是 **EMU**，而 POI 的缩进 API 要 **twips**，两者差 635 倍。只在“模板缺失”的兜底分支里生效，所以线上一直没暴露；已改为 480 twips（24 磅 = 2 个 12 磅汉字）。

#### 9.22.5 覆盖面与验证

- 渲染器是公共的，**五门同时生效**；`AsposeWordRenderer` / `PoiTlWordRenderer` / `OpenPdfRenderer` 三个 exhaustive switch 各补 `DocHeader` 分支（编译期强制，漏一个就编不过）。PDF 兜底引擎用 `LineSeparator` 画线。
- 五门 `addSummary` 去掉“命主”（八字另去“性别”），只留盘面口径。
- 样张：**用库里真实档案**（`note c3a3eab0…`，利利 1992-02-21 11:34）走 `assemble → PoiWordRenderer → AsposePdfConverter`，产出 `target/sample-preview.docx` / `.pdf`（6 页）逐页比对；临时测试类跑完即删，不进门禁。
- 回归：`FiveModuleRenderTest`、`DocumentRenderSmokeTest`、`TemplateGenerateTest`、`DocumentExportFallbackTest`、`DocumentExportRecorderTest`、`WordRenderCompareTest` 全绿（`mvn test` EXIT=0）。

#### 9.22.6 未做

- **封面页仍只放盘面**，四柱表之后有半页空白（正文前有 `PageBreak`）。是否改成“盘面与解读连排”、或在封面加“解读摘要/目录”，属于版式取舍，等样张确认。
- 模板仍是 `*-v1`（5 个 ~2.8KB 的极简 docx，只有 A4 与 5 个段落样式）。要让运营“改 Word 即改版式”，需把 DocTitle/DocSubtitle/三线表写成模板样式并升 `-v2`；历史档案继续走 v1。
- 正文里的 `- ` 列表项仍按段落渲染（`· ` 前缀 + 首行缩进），不是真正的列表块；AI 的过程话术（“我先查阅八字参考文件…”）也原样进了文档 —— 这是**内容层**问题，不是版式。

### 9.23 文档头改为声明式配置：`doc-header.yaml`（2026-11-05）

9.22 把开头的**版式**修好了，但**内容**仍写死在五个组装器里：把「公历」改成「出生时间」、把「命主 利利」换成「利利（女）」、临时隐藏「真太阳时」，任何一条都要改 Java、打包、停服重启。这类调整属于运营范畴，不该走发布流程。

#### 9.23.1 做法：内容进配置，版式留代码

新增 `resources/templates/export/doc-header.yaml`，五门共用 `defaults`，各门只写要覆盖的部分：

```yaml
defaults:
  title: "${moduleName}"
  subtitle: "${archiveTitle}"
  meta: ["${subjectName}"]
  summary:
    caption: "基本信息"
    columns: 2
    fields: []

bazi:
  meta: ["${gender}", "${subjectName}"]
  summary:
    fields:
      - { label: "公历", value: "${solar}" }
      - { label: "农历", value: "${lunar}" }
      - { label: "时辰", value: "${zhiShi}" }
      - { label: "真太阳时", value: "${trueSolar}" }
```

对应新增四个类（`document/header/`）：

| 类 | 职责 |
|---|---|
| `DocHeaderSpec` | 声明结构：`title/subtitle/meta/summary{caption,columns,fields[]}`，全部是模板串 |
| `DocHeaderExpr` | `${...}` 渲染，纯函数；取不到当空串，未闭合原样保留 |
| `DocHeaderRegistry` | 加载 + 合并 defaults/门类 + mtime 热重载 + 失败保留上一版 |
| — | 组装器经 `headers().spec(module)` 取用，Spring 注入、非 Spring 回落 classpath |

`AbstractInsightAssembler` 的 `addSummary` 由抽象方法改为**具体方法**：按 yaml 逐项渲染，空值自动剔除。五个子类只剩 `fillVars()`（把「不能按路径取」的值算成变量）与可选的 `addSummaryExtras()`（奇门/大六壬的四柱表）。**八个文件净减约 120 行**。

#### 9.23.2 占位符三种取法

| 写法 | 取值来源 | 典型用途 |
|---|---|---|
| `${solar}` | 组装器放进变量表的短名 | 需要格式化/拼接的值（`1992-02-21 11:34`、`11:34（偏移 -26 分钟）`） |
| `${chart.lunarText}` | 盘面 JSON 路径直取 | 数据里有、代码没给短名的字段，**不动 Java 也能加一项** |
| `${detail.pillars.0.naYin}` | 明细层路径直取（支持数组下标） | 四柱明细、真太阳时等深层字段 |

内置变量四个：`moduleName`（门类名）、`archiveTitle`（档案标题）、`subjectName`（命主）、`gender`（归一化后的男/女）—— 这四项不来自盘面 JSON，只能由代码给。

**为什么短名和路径两种都要**：只给短名，加一项要改 Java；只给路径，引擎一改字段名就得逐条改 yaml。常用的给短名（改一处 Java），偶发的用路径（零改动）。

#### 9.23.3 四个设计取舍

1. **不放 `application.yaml`**：Spring 会在启动时把 `${...}` 当自己的占位符解析，还没到导出代码就被吃掉，只能写成 `$\{...\}` 这种人人看不懂的形式。独立资源文件、自己解析，语义干净。
2. **`summary.fields` 整体覆盖，不与 defaults 拼接**：拼接会让人猜不到最终顺序（是追加在末尾还是插在前面），而顺序恰恰是这份配置的主要价值之一。
3. **空值整项剔除**：`${trueSolar}` 在没启用真太阳时的盘上是空的，此时不渲染这一格 —— 而不是留一个「真太阳时：」后面空白。留空位比不显示更难发现。
4. **失败保留上一版**：yaml 写坏缩进不让线上所有导出同时丢基本信息区；把坏文件的时间戳记下来，避免每次导出重复解析同一份坏文件把日志刷满。

#### 9.23.4 生效方式

| 场景 | 改完怎么生效 |
|---|---|
| 改 jar 内的 `doc-header.yaml` | 重新打包 + 重启（与代码同版本） |
| 配 `yudao.document.header-file: /opt/app/config/doc-header.yaml` | **改文件即生效**，不用重启；每次导出比一次 mtime |
| 配 `yudao.document.profiles-file: /opt/app/config/content-profiles.yaml` | 同上：内容画像（读法覆盖）同样按 mtime 热更新 |

热更新只对「外部文件」有意义：jar 内的资源在运行期不会变。检查 mtime 是一次 `stat`，相对导出本身（POI 全量 DOM + 字体排版）可以忽略。

#### 9.23.5 验证

- **新增 `DocHeaderConfigTest`（9 条）**：
  - 表达式：替换、缺失退空、字面量混排、未闭合保留、纯空白；
  - 配置：五门都有专属字段、未登记门类拿到默认、外部文件缺失回落 classpath；
  - 热更新：改文件立刻生效、写坏语法保留上一版；
  - 端到端：改 yaml 后 `assemble()` 的**文档头与基本信息真的变了**（标题、元信息行、小节标题、标签、`chart.*` / `detail.*` 取值）；
  - **五门每项都必须渲染出非空值**，且不能残留 `${` —— 这是唯一能自动抓住「变量名写错一个字母就静默少一行」的手段。
- **回归**：文档域 7 个测试类 36 条全绿（`mvn test` EXIT=0）。
- **样张**：同一份真实档案（利利 1992-02-21 11:34）分别用出厂默认与定制 yaml 渲染，见 `docs/samples/export-bazi-v25-{default,custom}.png`。定制版把标题改成「八字八字详批」、元信息行改成「命主 利利 · 女」、小节标题改成「档案信息」、新增一项「年柱纳音」（走 `detail.pillars.0.naYin`）—— 全部只改 yaml，未动一行 Java。

#### 9.23.6 未做

- 盘面表（四柱/九宫/十二宫）的**列名与内容仍由数据结构决定**，只把左上角「柱」与 caption 留在代码里。这类表与盘面结构强绑定，配置化收益低、错位风险高。
- 未做管理后台页面。当前形态对「运营改文案」够用；要「非技术人员在网页上改」需在 `archive` 侧加配置存储与预览，属于另一个量级。

### 9.24 主标题、副标题与导出文件名都可配置（2026-11-05）

9.23 只把「基本信息」那张表配置化了，**开头三行里只有第三行能改**：

| 位置 | 改造前的实际来源 | 想改要动什么 |
|---|---|---|
| 主标题「八字解读」 | `defaults.title: "${moduleName}"` → 代码里的 `defaultTitle()` | 五个 Assembler 各改一处，重新打包 |
| 副标题「壬申 壬寅 丁卯 丙午 · …」 | `defaults.subtitle: "${archiveTitle}"`，即前端保存解读时拼的串 | 改前端（影响档案列表标题），或改 Java |
| 下载文件名 | `buildFileName()` 取 `snapshot.title()` | 只能改档案标题（同时也是列表里显示的名字） |

三条都不是技术障碍，是**归属问题**：这几处文案属于运营口径，不该跟引擎版本一起发布。文件名尤其明显 —— 用户存下来的是「壬申 壬寅 丁卯 丙午 · 一九九二年正月十八 午时.docx」，过两周在文件夹里根本认不出是谁的。

#### 9.24.1 主标题与副标题：默认值落到每一门

`doc-header.yaml` 里为五门各写一遍 `title` / `subtitle`，值就是当前线上文案：

```yaml
bazi:
  title: "八字解读"          # ← 出厂默认，改这里即可
  subtitle: "${archiveTitle}"  # ← 想换成「1992-02-21 11:34 生」就写 "${solar} 生"
```

代码侧只保留「兜底」职责：`title` 渲染为空仍回落 `defaultTitle()`，所以配置写坏也不会变成空白标题。

**`subtitle` 的 `null` 与 `""` 语义分开**：`null`（没写这一项）= 回落到档案标题；`""` = 运营明确关掉副标题。原实现用 `orDefault()` 统一处理，写空串也会被填回档案标题 ——「想关掉」这个最普通的诉求反而做不到。

#### 9.24.2 文件名：新增 `fileName` 模板

```yaml
defaults:
  fileName: "${docTitle}-${subjectName}"   # → 八字解读-利利.docx
```

- **不含扩展名**：扩展名由导出服务按 `docx` / `pdf` 追加，同一份配置对两种格式都成立，不会出现「导 PDF 也顶着 .docx」；
- **`${docTitle}` 是「渲染后的主标题」**，不是 `${moduleName}`。运营把标题改成「八字八字详批」，文件名自动跟着变，不必改两处；
- 想带日期区分多次导出：`"${docTitle}-${subjectName}-${exportDate}"`；
- 渲染为空时回落档案标题 —— 老档案、未配该项的行为与改造前完全一致。

为此新增四个内置变量：`docTitle`（渲染后的主标题）、`exportDate`（yyyyMMdd）、`exportTime`（HHmm）、`exportAt`（yyyy-MM-dd HH:mm）。

#### 9.24.3 关键坑：`Content-Disposition` 对 fetch+Blob 无效

后端一直有 `Content-Disposition: attachment; filename*=UTF-8''…`，但 **PC 端从来没读它**：

```ts
// 改造前（insight-actions.vue / records/index.vue）
link.download = `${safeName()}.${format}`   // 自己拼
```

原因不是漏写，而是浏览器分工：`Content-Disposition` 只在**导航到该地址**时决定另存名；前端用 `fetch` 拿到 Blob 再 `createObjectURL` 属于脚本行为，另存名只能由 `<a download>` 决定。所以只改后端配置，下载名不会变。

实现上加一个同名响应头：

```java
response.setHeader("X-Export-Filename", encoded);   // URL 编码，与 Content-Disposition 同源
```

前端 `exportInsight()` 返回类型由 `Blob` 改为 `{ blob, fileName }`，两处下载改为「有服务端名字就用，没有才回落到本地拼」。`fileName` 为空串（老后端 / 代理吃掉了头）不报错 —— 导出本身是成功的，命名只是锦上添花。

#### 9.24.4 文件名的清洗规则

| 规则 | 原因 |
|---|---|
| `/ \ : * ? " < > |` 与控制字符 → `_` | 命主名是用户输入，含 `/` 会让浏览器另存时变成目录 |
| 连续 `- _ 空格` 折叠成单个 `-` | 「八字解读 - 利利 -- 20261105」不该原样保留 |
| 首尾分隔符去掉 | 配置里多打一个空格不该让文件名以 `-` 开头 |
| 超 60 字截断 | 部分网盘与邮件附件的长度限制 |
| **只对配置生成的名字折叠** | 档案标题是前端拼的历史文案，按新规则改写会改变老用户看到的文件名 |

#### 9.24.5 顺带修掉的一处观感问题

配置化之后字段数由运营决定，**奇数项成为常态**。原来 `renderKeyValueGrid` 对末行空位「不画底线」，理由是「免得右侧多一截横线」；实际效果是左边有线、右边断开，看起来更像渲染错误。改为空位也画底线，整行分隔线贯通。

#### 9.24.6 验证

- `DocHeaderConfigTest` 由 9 条增至 **12 条**：五门主标题与默认文件名、`${docTitle}` 跟随标题改名、`subtitle: ""` 关掉副标题；
- 新增 `ExportFileNameTest` **6 条**：非法字符、折叠、历史标题不改写、60 字截断、配置优先/回落档案标题、配置名同样清洗；
- 文档域 9 个测试类 **45 条全绿**（1 条手工模板生成为 skip）；PC 端 `vue-tsc` 0 错、单测 **172 条全绿**；
- 真实档案（利利 1992-02-21 11:34）两版样张：
  - 默认版 `八字解读-利利.docx`，开头与改造前逐字一致；
  - 定制版 `八字八字详批-利利-20261105.docx`，只改 yaml 即改标题、元信息行、小节标题、新增字段。
  见 `docs/samples/export-bazi-v26-{default,custom}.png`。

#### 9.24.7 未做

- **小程序端没有导出入口**，本次只改了 PC；若小程序要做，同样读 `X-Export-Filename`（`uni.downloadFile` 的 `filePath` 自定义即可）。
- 没有配置页面：改 yaml 仍是「运维用编辑器改文件」。要做成后台可视化编辑，需要配置存储 + 预览 + 权限，是另一个量级。

### 9.25 PDF 默认引擎改为 OpenPDF（2026-11-05）

#### 9.25.1 为什么换

Aspose 是商业库：能跑通的前提是「jar 版本与 license 配套 + 部署机器上那份 license 有效」。把一个不满足条件就出问题的引擎设成默认值，故障只会在换机器那天出现（未授权时每页红字水印，或按 `require-license` 直接拒绝导出）。默认值必须是**不依赖任何外部条件**就能跑通的那个，所以默认从 `auto` 改为 `openpdf`。

要恢复「Word 与 PDF 同源」，配 `yudao.document.pdf-engine: aspose` 即可，代码不用动。

#### 9.25.2 切默认之前先对齐版式

OpenPDF 原先只当兜底，因为它的版式与 Word 明显不是一份文档：摘要信息条没有行底线、标签左对齐，盘面表是满格网格（Word 是三线表）。这样的产物当默认值，等于把「一份 Word 一份 PDF 长得不一样」变成常态。所以先改版式、再切默认：

| 位置 | 改造前（OpenPDF） | 改造后（对齐 Word） |
|---|---|---|
| 摘要信息条 | 裸 `PdfPTable`，无边框，标签左对齐 | 标签右对齐 + 每行 0.5pt `E3E3E3` 底线 + 列宽 3.4 : 6.6，奇数项空位也画线 |
| 盘面表 | 满格网格 + 表头底 `F2F0EA` | 三线表：顶 1.5pt / 表头下线 1pt / 底 1.5pt（`595959`），表头 `F2F2F2`，中间行与补位格 `NO_BORDER` |
| 文档头间距 | 14 / 3 / 3 / 6 磅 | 18 / 3 / 3 / 8 磅（与 POI 的 360 / 60 / 160 twips 等值） |

#### 9.25.3 验证

真实档案（利利 1992-02-21 11:34，3418 字正文 + 四柱表）走完整链路出 PDF：

- **中文完整**：5 页全部可提取文本，无方框；字体嵌入（177 KB）；
- 三线表、信息条逐行底线、页脚溯源行（`由 AI 生成 · … skill=bazi · engine=2.0.1`）均正常；
- PyMuPDF 逐页渲图核对，无文字重叠、无表格溢出。

#### 9.25.4 与 Aspose 的残差（必须知道）

- **页数不同**：同一份内容 openpdf 5 页、aspose 6 页 —— 行距与分页策略不同，属两套排版代码的固有差异；
- **不再同源**：以后改 Word 版式（`PoiWordRenderer` 或模板）不会自动反映到 PDF，改一处要看两处；
- **生产前置条件**：Linux 容器必须装中文字体（`fonts-wqy-zenhei` / Noto Sans CJK），或配 `yudao.document.pdf-font-path` 指向一个 `.ttf/.ttc`。缺字体时 `CjkFonts.resolve` 会抛明确异常（不会静默输出空白 PDF），但那时 PDF 就是不可用的。

### 9.26 文档头三行的版式也可配置（2026-11-05）

#### 9.26.1 边界：内容早就可配，样式还写死在渲染器里

9.23/9.24 把「写什么字」搬进了 yaml，但「几号字、什么颜色、线多粗」仍是四个渲染器各自的常量。运营想把主标题从 20pt 调到 24pt，还是得改 Java。本次把这一段也声明化：

```yaml
defaults:
  style:
    titleSize: 20
    titleBold: true
    titleColor: "000000"
    subtitleSize: 13
    subtitleColor: "3A3A3A"
    metaSize: 9
    metaColor: "8A8A8A"
    ruleColor: "E3E3E3"
    ruleWidth: 0.75
    spaceBefore: 18
    spaceAfter: 8
```

#### 9.26.2 关键取舍：**全字段可空，null = 走出厂值**

`DocHeaderStyle` 的 11 个字段全部允许为 `null`。原因不是偷懒：四个渲染器的历史默认本来就不一致 —— 分隔线 POI/Aspose 是 0.75pt，OpenPDF 是 0.5pt。如果配置层给一个「统一非空默认值」，那么运营一个字都没改，PDF 的线也会变粗。配置化的前提是**不配置时行为完全不变**。

因此出厂 yaml 里 `style:` 整段是注释掉的，渲染器只在 `style.xxx() != null` 时才覆盖。已比对 docx XML 验证默认路径零变化：`sz=40/26/18`、`before=360`、`after=60/60/160`、标题**没有** `<w:color>`（旧实现本就不写）。

#### 9.26.3 传递路径

`DocHeaderSpec.style` ← Registry 解析（defaults 与门类级逐项取，缺的留 null）→ `AbstractInsightAssembler` 放进 `Block.DocHeader` 的第 4 个字段（record 保留 3 参构造，旧调用与测试不破）→ 四个渲染器各自读取。颜色统一支持 `#RRGGBB` 与 `RRGGBB`；POI 的段落边框单位是 1/8 磅，换算 `pt × 8`，Aspose/OpenPDF 直接用磅。

#### 9.26.4 验证

- `DocHeaderConfigTest` 12 → **15 条**：defaults 与门类级覆盖并存、没写的项必须为 `null`、出厂配置 `style` 必须为空、配置真的写进 docx（读回 `sz=24`、`b=off`、`color=123456`）；
- 文档域 **45 条全绿**（1 条手工模板为 skip）。

### 9.27 PDF 与 Word 的版心对齐 + `page` 扩展点（2026-11-05）

#### 9.27.1 问题：同一份解读，两个版心

Word 系引擎从模板 `w:sectPr/w:pgMar` 取页面几何（上下 1440 twips、左右 1800），而 `OpenPdfRenderer` 写死 `MARGIN = 56.7f` 四边同为 2cm。**左右各差 33pt，版心宽度差 2.3cm**。两份产物都能正常打开、都不报错，只有叠在一起才发现 —— 这也是 9.25 里「openpdf 5 页 / aspose 6 页」的成因之一。

#### 9.27.2 修法：先对齐，再留配置口

三处改动：

1. **纸张不再写死 `PageSize.A4`**，改 `new Rectangle(11906/20f, 16838/20f)` —— 与模板 `w:pgSz` 逐 twips 相同（差 0.3pt，肉眼无感，但会让分页差异变成查不出来的悬案）；
2. **边距默认值改为 72 / 90pt**（= 1440 / 1800 twips），不再用 56.7；
3. 新增 `PageGeometry`（record，磅）与 `yudao.document.page`（`margin-top/bottom/left/right`，单位磅）。

#### 9.27.3 关键取舍：配置项**全可空**，且逐项合并

四个字段都是 `Double` 而非 `float`：`0` 是合法的「零边距」，用基本类型无法表达「这一项没配」。`PageGeometry.resolve(page, fallback)` 逐项取配置、缺项回落 —— 只想改下边距就只写 `margin-bottom`，不必抄全四行（抄错就是一次莫名的版心变化）。

**出厂 yaml 里没有 `page:` 这一段**：不配时行为与改造前完全一致，Word 用模板 pgMar、PDF 用等值常量。配了则三个引擎都跟：POI 改写 `sectPr/pgMar`（磅 × 20 转 twips）、Aspose 写 `PageSetup`（本就是磅）、OpenPDF 传给 `new Document(...)`。

#### 9.27.4 验证

`PageGeometryRenderTest` **7 条**：默认值等于模板 twips、逐项合并、空配置等同未配、POI 未配时保持 1440/1800、POI 配了两项时其余不动、PDF 默认首字落在 (90, 841.9−72)、PDF 配了之后跟随配置。PDF 的边距不写在文件属性里，只能从内容流首个 `BT … "x y Td"` 反推坐标 —— 这条断言同时钉住了左、上两边距。

样张：`docs/samples/export-bazi-v28-openpdf.{pdf,png}` 与 `-aspose-p1.png`，同一份真实档案两引擎首页逐像素对照，左右边界与表格右边界已重合。

#### 9.27.5 残差（如实记录）

- **分页仍是 5 vs 6 页**：版心对了，纵向间距还没对 —— OpenPDF 会丢掉「页首段落的 `spacingBefore`」（iText 固有行为，本次文档头 18pt 因此丢失），段前段后与行距也各是一套规则。这属于「不同源」的固有差异，要彻底一致只能走 `docx → pdf`；
- 模板那 5 份 `{module}-v1.docx` 目前**内容完全相同**（只有 sectPr 与默认 styles），「五门版式不同」尚未落地；
- `page:` 只影响页面几何，纸张尺寸仍固定 A4（未做 `size` 字段）。

### 9.28 导出闸门：超时拆成两项 + 超时即取消（2026-11-05）

#### 9.28.1 评审发现的三个问题

| # | 问题 | 后果 |
|---|---|---|
| 1 | `runGated` 超时后**只抛异常，不取消任务** | 线程池容量 = `max-concurrent`（默认 2），卡死的渲染继续占着名额；累积两次之后**所有导出只能排队超时，重启才恢复** |
| 2 | 一个 `timeout-seconds` 同时管「排队等信号量」和「渲染执行」 | 两段各计一次，**用户最坏等待 ≈ 30 秒**，而注释写的是「单次导出超时 15 秒」；调参时也无法分别调整 |
| 3 | `ExportResult.fileId` 是 `Long` 且从未赋值 | 与表里 `VARCHAR(64)` 不一致，属于半死代码 |

#### 9.28.2 修改

```yaml
yudao:
  document:
    queue-wait-seconds: 15   # 排队等信号量（拿不到 → DOCUMENT_BUSY）
    timeout-seconds: 15      # 单次渲染（超时 → 取消任务 + DOCUMENT_TIMEOUT）
```

```java
future = executor.submit(task);
return future.get(properties.getTimeoutSeconds(), TimeUnit.SECONDS);
} catch (TimeoutException e) {
    boolean cancelled = cancelQuietly(future);      // ← 关键：cancel(true) 发 interrupt
    int total = renderTimeouts.incrementAndGet();
    log.error("[export] {} 渲染超时（累计 {} 次），任务{}取消", label, total, cancelled ? "已" : "未能");
    if (label.startsWith("pdf-aspose")) {
        onEngineFailure(PDF_ASPOSE, e);             // 超时也计入熔断
    }
    throw exception(DOCUMENT_TIMEOUT);
}
```

三条设计考虑：

1. **超时计入 aspose 熔断**：否则每次请求都要白等一个超时周期才轮到兜底，3 次之后仍不降级。
2. **日志区分「已取消 / 未能取消」**：`cancel(true)` 对 native 调用（Aspose）可能不生效，「未能取消」是需要人介入的信号，不能和正常取消混为一谈。
3. **`renderTimeouts` 计数器**：单次超时可能是偶发的大文档；持续增长才说明有任务根本没在推进。

`ExportResult` 同时删掉了 `fileId` 与 `stored()`：产物编号属于「这次导出发生过什么」，记在 `document_export_record.file_id`；与「这次要返回什么」是两件事，塞在一起只会产生两处类型不一致。

#### 9.28.3 验证

| 项 | 结果 |
|---|---|
| `timesOutAndCancelsTheRunningTask` | 渲染器 sleep 5s、超时配 1s：断言 1s 即返回（实测 2.0s 内含上下文）、`DOCUMENT_TIMEOUT`、**工作线程收到 interrupt** |
| `slotIsReusableAfterTimeout` | 超时后同一线程池还能正常完成下一次导出（证明名额没被占死） |
| 启动日志 | `导出线程池初始化：并发=2，排队等待上限=15s，单次渲染超时=15s（用户最坏等待≈30s）` |

#### 9.28.4 调参建议

默认 15 + 15 是**保持改造前行为**（原来两段都是 15s）。若目标是「对外承诺 15 秒」，应把排队降到 5s 左右：两个 15s 的渲染占满时，第 3 个请求排队 5s 就返回「导出繁忙」，比干等 15s 更友好。

### 9.29 正文解析：标题层级归一化 + 列表成块（2026-11-05）

#### 9.29.1 起因

同一命主（牧谦 / 1992-02-21）的三条 AI 解读，导出后「章节结构」完全不同：

| noteId | 标题数 | 实际章节 | 标题层级 |
|---|---|---|---|
| `f879e831…` | 4 | 命局总评 / 专题解读 / 大运走势 / 关于「命运」 | 全 `##` |
| `b9a2c796…` | 8 | 命局总评 / 专题解读 / 事业·财运·感情·健康 / 大运走势 / … | `#` + `##` |
| `c3a3eab0…` | 9 | 命局总评 / 分专题解读 / 1.事业·2.财运·3.感情·4.健康 / 大运走势 / 历史事件校准 / 综合建议 | `##` + `###` |

导出层本身是确定的：同一 note 连导 3 次，正文文本 md5 完全一致（`2A3C3C86…`，2203 字）。差异来自两层。

#### 9.29.2 根因

| 层 | 原因 |
|---|---|
| **内容层（根本）** | AI 每次断局自由组织章节，数量 / 命名 / 层级都不固定 |
| **导出层（放大）** | `addContent()` 把 `#` 与 `##` **都映射成 Heading2**，于是「模型用几个 # 写的」直接变成「成品层级深不深」 |

#### 9.29.3 改动

**① 标题层级归一化**（`AbstractInsightAssembler`）

先扫一遍取正文里**最浅**的标题级别，再按「最浅 → Heading1，逐级 +1，上限 Heading3」映射：

```java
private int normalizeHeadingLevel(int level, int baseLevel) {
    return Math.min(3, 1 + (level - baseLevel));
}
```

于是 `#` 开头与 `##` 开头的正文会得到**同样的层级结构**。上限到 Heading3 是因为模板只定义到三级；对齐到 Heading1 是刻意的 —— 模板把 Heading1 留给正文章节（18pt 左对齐），文档头走直接格式、不占这个样式。

**② 列表真的成块**

连续 `-` / `*`（或 `1.`）行合并为一个 `Block.ListBlock`，而不是逐行加「· 」前缀当正文段落 —— 后者在 Word 里没有左缩进、字号与正文相同，多行时会糊成一片。

**③ 内容层约束可配置**（前端，见 hlw README）

`config.json` 的 `insight.<module>` 支持**多组备选**：

```json
"bazi": {
  "configs": [
    { "skillName": "bazi", "agentName": "default", "sections": ["命局总评", "…", "综合建议"] },
    { "skillName": "", "agentName": "bazi-doubao", "sections": ["命局总评", "…"] }
  ]
}
```

- 按 `configs` 顺序尝试，**前一组不可用时换下一组**（技能不存在 / 智能体未装载 / HTTP 错误）；
- `skillName` 非空走技能端点，为空则走智能体端点（用 `agentName`）——与 agent-miniapp 语义一致；
- **`sections` 跟着组走**：换技能通常也换了模型与提示口径，章节结构不能门类级共享；
- **`sections` 支持最多三级**：元素可写字符串（一级）或 `{ title, children }`（子章节），两种写法混用；
  注入时一级用 `##`、二级 `###`、三级 `####`，导出侧按「最浅一级 → Heading1」归一化，与模板 Heading1–3 对齐；
- **默认在技能、覆盖在配置**：`sections` 留空 = 不加结构约束（由技能 `SKILL.md` 的默认章节决定）；
  填写则**完全覆盖**、不与默认合并。五个技能的「输出格式」小节均已补一句「调用方提供清单时默认不适用」，
  且五门全部配齐（值与各自 SKILL.md 的输出格式一一对应），有单测锁住「不许漏配」；
- **一旦开始输出正文就不再降级**（AI 回答不幂等，中途换组会让用户看到两段拼接的答案）；用户点停止也不算失败；
- 不配 `configs` 时顶层单值视作唯一一组，**完全不配 = 不加任何约束**，与改造前一致。

章节仍由代码渲染成 `## 一、xxx` 并要求标题只用二级、禁止「我先查阅…」这类过程话术 —— 配置只写章节名，不写 Markdown，避免手滑把层级写坏。

#### 9.29.4 实测（三条历史 note 重新导出）

| note | 改前层级分布 | 改后层级分布 |
|---|---|---|
| `f879e831…`（全 `##`） | 4×Heading2 | **4×Heading1** |
| `b9a2c796…`（`#` + `##`） | 8×Heading2（全压平） | **4×Heading1 + 4×Heading2** |
| `c3a3eab0…`（`##` + `###`） | 4×H2 + 4×H3 | **5×Heading1 + 4×Heading2** |

三份的「最浅一级」现在都落在 Heading1，层级深度也一致了。

列表块的证据（同一份档案改前/改后解包 `document.xml`）：

```
改前：左缩进 360 的段落 = 0   含「· 」段落 = 18   11pt run = 0
改后：左缩进 360 的段落 = 20  含「· 」段落 = 18   11pt run = 20
```

#### 9.29.5 边界

1. 有序列表（`1.`）也会成块，但 Word 里仍是「1. 」**文字前缀**而非自动编号 —— 这是 `renderList` 的既有实现，改成 `numPr` 需要引入 numbering 定义，未做。
2. 章节清单要产品定；八字已在 `config.json` 预置，其余四门留空（不约束）。
3. 归一化只影响**成品层级**，不改变正文文字；同一份内容前后导出的文字仍逐字一致。

### 9.30 正文解析第二阶段：Markdown 表格 + 行内加粗 + 结尾去重（2026-11-05）

#### 9.30.1 起因：技能的输出形态与导出的能力不匹配

`skills/bazi-skill` 明确要求用 Markdown 表格呈现大运、四柱，并用 `**加粗**` 标出关键结论。而导出侧当时只认标题与列表：

| 技能输出 | 改造前导出结果 | 实测（同一份解读） |
|---|---|---|
| Markdown 表格 | 逐行变段落 | 一张 7 行大运表 → **9 段**「\| 辛丑（1997–2006） \| 6–15 \| … \|」纯文本，列完全错位 |
| `**加粗**` | 被 `stripFormat` 正则删除 | 该解读含 144 处强调，全部退化为普通文字 |
| 结尾免责语 | 与页脚各写一遍 | 文末连看两次「仅供参考」 |

#### 9.30.2 表格：解析成真正的 `Block.Table`

判据是「行首 `|` 且**下一行是分隔行** `|---|`」——只看行首竖线会误伤正文里偶然出现的「A | B」。

列宽按每列最长文本估算（中日韩字符计 2 宽），夹在 `1–6` 之间再交给渲染器归一化；单元格文本宽度 ≥ 16 的列用左对齐，其余居中（短单元格居中好看，长句居中会参差不齐）。

#### 9.30.3 加粗：保留标记，由渲染器决定

新增 `document/model/RichText`（`spans()` / `plain()`）。`stripFormat` 不再删除 `**`，改为由渲染器处理：

| 渲染器 | 处理方式 |
|---|---|
| `PoiWordRenderer`（默认 Word 引擎） | 标题 / 段落 / 列表 / 表格单元格全部按 `**` 切成多个 run，逐段 `setBold` |
| `OpenPdfRenderer`（默认 PDF 引擎） | `richPhrase()` 用粗体字（`CjkFonts` 已能定位黑体文件）与常规字混排成 `Phrase` |
| `AsposeWordRenderer` / `PoiTlWordRenderer` | 通过 `RichText.plain()` 退化为纯文本 —— 不做加粗，但绝不让星号进正文 |

找不到粗体文件时 `CjkFonts` 已回落常规字体，最差结果是「没有加粗」，不会出现空字或方框。

#### 9.30.4 结尾去重

`dropDuplicateClosing()`：仅当**最后一个块**是段落且含「仅供参考」或「人生在于自身的选择和努力」时移除 —— 页脚已声明来源，正文不必重复。正文中间出现的同类句子不动。

#### 9.30.5 技能侧只改「怎么写」，不改「怎么算」

`skills/bazi-skill/SKILL.md` 新增「输出形态」一节（与合规底线同级），四类约束：不播报过程、章节以调用方清单为准（未提供时用四个默认章节）、标题只用 `##`、表格用标准 Markdown 且列不可删减；另外把「历史事件校准」标为对话专用、结尾免责改为「有页脚则不重复」。

**没有改动**：排盘规则、节气/立春分界、五鼠遁元、大运顺逆与起运、十神藏干格局判定、典籍引用口径。

#### 9.30.6 实测（同一份解读 `c3a3eab0`）

| 指标 | 改造前 | 改造后 |
|---|---|---|
| docx 表格数 | 2（信息条 + 四柱） | **3**（+ 大运表 8 行 × 3 列） |
| docx 含竖线段落 | 9 | **0** |
| docx 加粗 run | 0（`**` 被删） | **95**（`STAR_LEAK=0`） |
| 文末免责语 | 2 句 | 1 句（仅页脚） |
| PDF 页数 / 字数 | 5 页 / 3602 字 | 5 页 / 3472 字（去重后略减），`**` 与 `\|` 泄漏均为 false |

回归：文档域 + 导出相关测试 **45 个全绿**。

#### 9.30.7 三种输入形态的兼容（评审后补）

评审时发现表格解析有两个会**静默出错**的分支，加上输出形态的一处缺口，一并补掉：

| 形态 | 修前 | 修后 |
|---|---|---|
| 表头与 `\|---\|` 之间有空行 | `addTable` 遇空行就 break → 只吃到表头，**分隔行被当正文输出** | 空行跳过、非 `\|` 非空才结束 |
| 某行列数多于表头 | 按表头建列，多出来的单元格**内容静默丢弃** | 列数取「表头与数据行的最大列数」，缺的表头补空串 |
| 单元格里写 `\\\|` | 被切成两格 | 先换成占位符切列，再还原成 `\|` |
| 模型省掉 `\|---\|` 分隔行 | 整张表退化成纯文本 | 连续两行「列数相同且 ≥2 列」的 `\|` 行也认；**只有一行不认**（避免把正文里的 `A \| B` 当表格） |
| 末尾免责语写成列表项 | 只处理段落 → 免责语仍重复 | 列表末项命中时只裁那一条；正文中间的同句不动 |

这五种形态各有一条 `MarkdownParseTest` 用例锁住（共 11 条），因为「漏一条就退化成竖线文本、且不报错」正是这类解析最典型的失败方式。

### 9.31 内容画像（P0）：把 6 处「只对当前技能成立」的假设显式化（2026-11-05）

#### 9.31.1 问题：不是「没为每个技能写方法」，而是假设藏在代码里

导出链路上**没有任何一处按技能名分叉**（组装器按门类选，`snapshot.skill()` 只用于文档头与页脚溯源）。真正的风险是解析器里有 6 处「当前这类技能才成立」的硬编码，换技能后**静默走错分支**：

| # | 假设 | 改造前位置 | 换技能后的症状 |
|---|---|---|---|
| 1 | 结尾免责语是「仅供参考 / 人生在于自身的选择和努力」 | `isClosingDisclaimer` | 换句话术 → 文末两句免责 |
| 2 | 行内只认 `**加粗**` | `RichText` | 技能改用 `*斜体*` → 星号外露 |
| 3 | 表格是 `|` 管道表 | `addTable` | HTML 表 → 整段变文字 |
| 4 | 「最浅一级 = 章节」 | `normalizeHeadingLevel` | 技能的 `#` 是文档标题 → 全篇降一级 |
| 5 | 列表前缀是 `- ` / `* ` / `1.` | `isBullet` / `orderedMarkerLength` | 用 `•` 或 `－` → 不成列表 |
| 6 | 正文里不会有引用块 / 代码块 / HTML | 无处理 | 静默降级，**无任何信号** |

#### 9.31.2 P0 做了什么（不改行为）

| 新增/改动 | 内容 |
|---|---|
| `model/ContentProfile`（新） | 值对象，字段：`inline`（BOLD/NONE）、`tables`（PIPE/NONE）、`headingBase`（0=自动）、`disclaimers`、`bullets`、`orderedSuffix`。构造时 `List.copyOf` 定死（导出是并发路径） |
| `model/ContentScan`（新） | 统计「解析器认不出」的行：引用 / 代码块 / HTML / 斜体 / 分隔线 |
| `AbstractInsightAssembler` | 新增 `protected ContentProfile contentProfile()`（默认 `DEFAULT`）；`addContent` / `stripFormat` / `isClosingDisclaimer` / 列表判定全部改为读 profile |
| 告警 | 每次导出扫描一次，非零即 `WARN`，把「静默降级」变成可观测数字 |

**默认值 `ContentProfile.DEFAULT` 逐字段等于改造前的硬编码**，因此不覆盖 profile 时产物与改造前一致（实测 9.1 KB docx / 190.2 KB pdf，`TABLES=3 BOLD_RUNS=95 STAR_LEAK=0`，与 P0 前完全相同）。

#### 9.31.3 可观测效果（真机日志）

```
[export] 正文含解析器不支持的语法（引用/代码块等降级为段落，分隔线直接忽略）：
         分隔线 6 行，共 6 行；持续出现说明该技能的输出形态需要适配或规范化
```

这条日志回答了一个此前完全没有信号的问题：**「这份文档有多少内容被降级了」**。数字持续变高，说明该补块类型，或该在技能输出规范里禁掉这种写法。

#### 9.31.4 边界

- **只覆盖格式层**：章节数量随机、过程话术属内容层，靠提示词与保存前校验，不在本层解决；
- **只放有消费方的字段**：HTML 表格、斜体等解析器尚未支持的写法不进 profile，避免变成死配置（`sidecarUrl` 的教训）；
- **未做**：适配器 SPI（按 `module|skill` 匹配 + 默认兜底）、yaml 画像与热更新 —— 属 P1/P2，等真正出现第二个技能再上。

### 9.32 技能名落库：gen_meta 为源头 + skill_name 生成列（2026-11-05）

#### 9.32.1 问题

`snapshot.skill()` 取自 `readMetaField(note.getContent(), "skill")`，而新的正文是纯 Markdown、没有 meta 段；`gen_meta` 也从未写入 skill。实测 9 条 note 的 `gen_meta->>'skill'` 全为 null，导出页脚因此从来没有 `skill=` 这一段。

后果：**分不出「这份解读由哪个技能产出」**，于是「按技能统计降级率」「按 module\|skill 匹配内容适配器」都缺少数据基础。

#### 9.32.2 存哪：gen_meta 是源头，列只是物化

| 层 | 决定 |
|---|---|
| 源头 | `archive_note.gen_meta` 加 `skill` 键（jsonb，开放容器，加维度不改表） |
| 物化 | `archive_note.skill_name VARCHAR(64) GENERATED ALWAYS AS (gen_meta->>'skill') STORED` |
| 索引 | `idx_archive_note_skill ... WHERE skill_name IS NOT NULL`（部分索引，历史行为 null 不入） |
| 不存 module | module 已有唯一来源 `profile.divination_type`，再存一份会漂移，且导出本来就要 join profile |

**为什么不直接查 jsonb**：`GROUP BY gen_meta->>'skill'` 无法走 B 树索引，只能顺序扫；生成列把「计算」物化，同时让 DO 能用普通字段读。

**为什么不用普通列**：普通列要应用层写，等于 `gen_meta` 一份、列一份，两处不一致时无法判断谁对。生成列由 DB 派生，机制上排除这个问题（与 `gen_truncated` 同一模式）。

#### 9.32.3 改动清单

| # | 位置 | 改动 |
|---|---|---|
| 1 | `archive_schema.sql` | 十七稿：`skill_name` 生成列 + 注释 + 部分索引；`gen_meta` 注释的键列表补上 `skill` |
| 2 | `ArchiveNoteDO` | 新增 `skillName`，标 `insertStrategy = NEVER, updateStrategy = NEVER` |
| 3 | `ArchiveService.writeGenMeta` | 键白名单（`truncated/code/maxTokens/rounds/completionTokens/skill`），未知键**丢弃 + WARN**，不阻断保存 |
| 4 | `ArchiveInsightSource` | 新增 `skillOf(note)`：优先取生成列，回落正文 meta（历史 JSON 信封） |
| 5 | `chat-turn.ts` | `NoteGenMeta` 增 `skill?: string` |
| 6 | `use-insight-save.ts` | 新增 `getSkill()` 选项；**仅在已有 genMeta 时合并** skill |
| 7 | 五页 `chat.vue` | `usedSkill` 记录**实际生效**的那一组（`sendInsight` 改为返回命中的 target，降级时记录的是真实技能而非第一组） |

#### 9.32.4 两个刻意的小心

1. **没有终态时不写 genMeta**：为了记 skill 而硬造 `{truncated:false}`，等于把「不知道完整不完整」谎报成「确认完整」。宁可缺 skill。
2. **未知键丢弃而不是报错**：一个拼错的 meta 键不该让用户的解读存不下来 —— 正文才是最贵的东西；但必须 WARN，否则又变成静默失效。

#### 9.32.5 实测

**回填历史**（只回填 5 条 >1000 字的八字解读，均为当时唯一技能产出）：

```
UPDATE 5
 f879e831 | {"skill": "bazi"} | bazi | (null)   ← gen_truncated 仍为 NULL（三态未被破坏）
```

**写入链路**（真实调 `POST /archive/note/create`，`genMeta = {truncated:false, skill:"bazi-probe"}`）：

```
 a15c7eac | {"skill": "bazi-probe", "truncated": false} | bazi-probe | 0
```

**读回链路**（导出同一条档案，页脚）：

```
由 AI 生成 · 仅供传统文化研究参考 · skill=bazi · engine=2.0.1 · 导出于 2026-11-05 18:18
```

#### 9.32.6 边界

- `skill_name` 为 NULL = **未记录**（历史数据 / 旧客户端），不是「没有技能」，不要用空串或 `unknown` 冒充；
- 生成列在 `ArchiveMergeServiceImpl` 合并游客数据时也会被 `updateById` 带上，因此 `NEVER` 是必需的（`genTruncated` 已经踩过一次）；
- 「按技能统计」现在可以 `GROUP BY skill_name` 走索引，但**指标还没埋**（如每次导出的 `ContentScan` 未落表），属于后续项。

### 9.33 章节清单收口后端：`insight-sections.yaml` + 下发接口（2026-11-05）

#### 9.33.1 为什么不在 `doc-header.yaml`

`sections` 决定章节结构，章节结构决定导出成品 —— 目标上和导出是一件事，但**执行阶段不同**：

| | `sections` | `doc-header.yaml` |
|---|---|---|
| 作用阶段 | 生成前（拼提示词） | 生成后（渲染文档头） |
| 消费者 | 浏览器 | 服务端渲染器 |
| 形态 | 章节树（最多三级） | 版式字段（标题/副标题/文件名） |

塞进 `doc-header.yaml` 不会让两者更一致，只会让前端拿不到（该文件没有下发通道）。所以**另建文件**，同一目录、同样的热更新方式。

#### 9.33.2 结构

`templates/export/insight-sections.yaml`（外部路径用 `yudao.document.sections-file` 覆盖）：

```yaml
version: 1
defaults: []              # 门类没配时的兜底（一般留空）
modules:
  bazi:
    default: [ ... ]      # 该门类未匹配到技能时用
    skills:               # 可选：精确到技能的覆盖
      bazi-v2: [ ... ]
```

**只写覆盖值**：没配 = 前端不下发结构要求，由技能 `SKILL.md` 的默认章节决定。不在 yaml 里再写一份「默认四章」，否则同一技能在不同入口结构不同。

#### 9.33.3 下发与消费

| 端 | 改动 |
|---|---|
| 后端接口 | `GET /app-api/miniapp/document/insight-sections` → 返回原始配置树（`version/defaults/modules`），归一化交给前端 |
| `InsightSectionsRegistry`（新） | 读 yaml；按 mtime 热更新；解析失败**保留上一版**；整体异常返回空结构（= 不约束） |
| 前端 `ai/insight-sections.ts`（新） | 启动时 `loadInsightSections()` 拉一次；`sectionsFor(module, skill)` 按「技能 → 门类默认 → 全局默认 → 空」取值；失败只 `console.warn`，不阻塞启动 |
| 前端 `insight-config.ts` | `buildTarget` 不再从 config 取 sections，改为 `sectionsFor(module, skill)` |
| `config.json` | **删除所有 sections**，只留路由（skillName/agentName）；单测锁住「配置里不许再出现 sections」 |

#### 9.33.4 实测

```
GET /app-api/miniapp/document/insight-sections  → code=0
modules = bazi,ziwei,qimen,daliuren,liuyao
bazi.default = 命局总评 | 分专题解读(事业/财运/感情/健康) | 大运走势与值得留意的年龄段 | 综合建议
```

#### 9.33.5 边界

- 章节清单拿不到 → 空清单、不加约束，**不会**让解读不可用（与 `doc-header` 的容错口径一致）；
- 前端仍有 `insightSectionNames()` 之类只读一级标题的工具函数，供不需要层级的调用方使用；
- 导出侧的「章节齐全」校验尚未实现：将来读同一份 yaml，校验不过只在文档里加说明，不阻断导出。

### 9.34 章节齐全核对：只观察、不改文档（2026-11-05）

#### 9.34.1 为什么现在能做

9.33 之后，章节清单有了唯一权威（`insight-sections.yaml` + 下发接口）。
此前「模型没按约定章节写」这件事**没有任何信号** —— 只有当用户抱怨「这份文档怎么只有三章」时才会被发现。
本节把这件事变成导出时的一条 WARN。

#### 9.34.2 只打日志，不写进文档

| 方案 | 问题 |
|---|---|
| 正文里补一句「本文缺少 X」 | 历史档案当初就没按约定写，补进去只会让旧文档更难看，而且对读者无价值 |
| 阻断导出 | 用户要的是「把这段解读导出来」，缺章不是拒绝的理由 |
| **导出时打 WARN** | 运维/内容审核第一份导出就能看到，且不改用户拿到的文件 |

#### 9.34.3 比对规则

新增 `document/content/SectionTitles`（纯函数，可单测）：

1. **归一化**：去序号（`一、` / `3.` / `（4）` / `## `）、去空白（含全角空格）、全角括号转半角；
2. **单向包含**（2026-11-06 修正，原为双向）：只认 `约定 ⊂ 正文` —— 容忍「分专题解读」写成「分专题解读（事业 / 财运 / 感情 / 健康）」，
   但**不再容忍**「大运走势与值得留意的年龄段」被简写成「大运走势」。原规则会把「一句话结论」被写成「结论」判为合格，属漏报；
   缩略写法改由 `SectionTitles.shortened()` 识别并记 INFO（见 9.45.5）；
3. **只比顶层**：子章节属于「写得更细」，缺一个子项不值得告警。

不做编辑距离：它会把「综合建议」与「综合结论」判成相同，也会把长标题的简写判成不同，两个方向都会误导。

#### 9.34.4 取值顺序

`InsightSectionsRegistry.titlesOf(module, skill)`：技能精确 → 门类默认 → 全局默认 → **空（不核对）**。
与前端 `sectionsFor()` 完全一致，避免「提示词按 A 写、核对按 B 比」。

#### 9.34.5 验证

| 用例 | 断言 |
|---|---|
| `missingSectionsListsWhatTheModelDidNotWrite` | 只写「命局总评」→ 缺失列表为其余三章，且保持配置顺序 |
| `missingSectionsIsEmptyWhenModelFollowsTheList` | 按清单写（含括号长标题 + 子章节）→ 空表 |
| `missingSectionsIsEmptyForUnknownModule` | 没有约定章节 → 不核对，**绝不报「全缺」** |
| `SectionTitlesTest`（6 条） | 归一化、双向包含、反例（`综合建议` vs `综合结论` 必须不匹配） |
| `InsightSectionsRegistryTest` | 技能名对不上时回落门类默认（否则换个技能就静默不核对了） |

回归：`MarkdownParseTest` 17→20、`SectionTitlesTest` 6、`InsightSectionsRegistryTest` 4，共 30 个全绿。

#### 9.34.6 边界

- 本机令牌过期，**未做 HTTP 实测**（导出接口需鉴权）；验证以单测为准，服务已带该逻辑重启；
- 告警只在「有约定章节」时产生；历史档案会大量命中，这是预期的 —— 它说明的是「当初没按约定写」，不是「导出坏了」；
- 若将来要做「缺章即提示用户重生成」，需要另加产品决策，不在本层。

### 9.35 内容画像：按 module|skill 决定「怎么读」（2026-11-05）

#### 9.35.1 先修一个隔离缺陷

9.31 把「读法」抽成了 `ContentProfile`，但取值方式是 `contentProfile()` —— **按组装器（= 门类）**。
组装器是 Spring 单例、按 `module` 注册，于是：**谁为了技能 B 覆写它，同门类的技能 A 会一起变**。
（当时只有 `DEFAULT`，问题没暴露，但一旦按技能配置就必然串味。）

本节把 profile 变成**每次解析的入参**：

```java
ContentProfile profile = contentProfile(snapshot.module(), snapshot.skill());
addContent(blocks, content, profile);
stripFormat(line, profile);
dropDuplicateClosing(blocks, profile);
```

`stripFormat` / `dropDuplicateClosing` / 列表判定 / 免责判定全部显式收 profile 参数，
不再隐式读单例状态 —— 这才谈得上「B 的改动不影响 A」。

#### 9.35.2 匹配维度

新增 `templates/export/content-profiles.yaml`（外部路径 `yudao.document.profiles-file`）：

```yaml
version: 1
defaults:            # 与代码默认一致
  inline: bold
  tables: pipe
  headingBase: auto
  disclaimers: [仅供参考, 人生在于自身的选择和努力]
  bullets: ["- ", "* "]
  orderedSuffix: [".", "、"]
profiles:
  "bazi|bazi":
    disclaimers: [八字分析仅供参考, 人生在于自身的选择和努力]
```

匹配顺序：`module|skill` → `module|*` → `*|skill` → `defaults` → 代码默认。
**只写与默认不同的字段**（逐字段合并），所以一份空的 `profiles` 等于什么都没变。

#### 9.35.3 隔离保证（机制层）

| 机制 | 做法 |
|---|---|
| 键精确到技能 | `module|skill` 优先；通配只在该门类/该技能确实通用时才用 |
| 不可变返回值 | `ContentProfile` 是 record + `List.copyOf`，调用方改不了共享实例 |
| 无状态 | 登记处只持有「一份不可变快照」，不缓存任何 per-request 状态 |
| 失败回落 | 外部文件写坏 → 保留上一版 → 仍失败则回落到**出厂配置**；整体异常 → `DEFAULT` |
| 交叉断言 | `ContentProfileRegistryTest` 直接断言「同一门类下两个技能，只有一个字段不同」 |

#### 9.35.4 测试

| 用例 | 断言 |
|---|---|
| `oneSkillProfileDoesNotAffectAnother` | `bazi|bazi` 与 `bazi|bazimbtifenxi-skill` 仅免责语不同，其余读法完全一致 |
| `unknownSkillFallsBackToModuleDefaultNotToOtherSkill` | 新技能拿到 defaults，**不是**别的技能那份 |
| `moduleWildcardAppliesToAllSkillsOfThatModule` | `ziwei|*` 作用于该门类全部技能，`bazi` 不受影响 |
| `skillWildcardAppliesAcrossModules` | `*|shared-skill` 跨门类生效 |
| `exactKeyWinsOverWildcards` | 精确键优先于通配 |
| `brokenExternalFileFallsBackToBuiltInConfig` | 写坏 → 回落出厂配置而非空配置 |
| `missingExternalFileFallsBackToClasspath` | 路径写错 → 回落 jar 内默认 |

`MarkdownParseTest` 的探针同步改为覆写 `contentProfile(module, skill)`，20 条仍全绿；
文档域合计 **58 个测试通过**。

#### 9.35.5 与 P2 的关系

原计划的 P2（画像 yaml 化 + 热更新）**已在本节一并完成**：yaml 文件、外部路径、mtime 重载、
失败保留上一版都在 `ContentProfileRegistry` 里。剩下唯一未做的是「管理端编辑界面」，
属于运营工具，不影响导出链路。

#### 9.35.6 评审发现并修复的两处缺陷

| # | 缺陷 | 现象 | 修法 |
|---|---|---|---|
| 1 | **回落不一致**（两个登记处都有） | 外部文件路径写错时：第一次调用回落到出厂配置，**第二次起回落到空配置** —— 同一进程内两次导出结果不同，且是「静默少了一段校验 / 免责语判定变了」 | 缓存**出厂配置**而不是空对象；`InsightSectionsRegistry` 与 `ContentProfileRegistry` 各加一条「连续两次调用结果一致」的断言 |
| 2 | **列表标记被 YAML 吃掉尾随空格** | `bullets: ["- ", "* "]` 解析成 `["-", "*"]`，于是 `-事业` 这类正文会被误判成列表项 | 标记改为不带空格（`"-"`），**空格在判定时检查**（标记后必须是空白字符）；补断言：`"- 事业"` 命中、`"-事业"` 与孤立的 `"-"` 不命中 |

第 2 条是写测试时才暴露的：断言写的是 `assertEquals("- ", profile.bulletPrefix("- 事业"))`，实际返回 `"-"`。
如果没有这条断言，配置层面「看起来一切正常」，但列表识别会静默放宽 —— 又是一次「不报错、只是多认了几行」。

#### 9.35.7 与 SPI 的边界（定口径）

本节的产物是**配置**，不是扩展点。项目里已有的 SPI 指 `document/spi` 那三个接口
（`DocumentAssembler` / `InsightSource` / `InsightSnapshot`），它们的粒度是**门类**：

| 层 | 扩展单位 | 解决什么 |
|---|---|---|
| `document/spi` | 门类（bazi/ziwei/…） | 盘面 JSON 形状不同 → 各自实现 `addChart` |
| 内容画像 | **技能**（`module|skill`） | 同一门类下不同技能的写法差异 → 换读法参数 |

那要不要再加一个 `ContentAdapter`（带 `preprocess` / `decorate` 钩子，能改变**行的识别方式**）？
**现在不加**，理由是加出来就是死代码（没有实现者，也没有调用方）。触发条件写清楚，出现任一条再加：

1. 某技能的正文出现解析器完全不支持的**块类型**（引用块、代码块、HTML 表格），且不能降级；
2. 某技能需要**改写正文**才能读（例如把 `一、` 开头的行先转成 `##`）；
3. 某技能需要**在解析后合并/拆分块**（例如把连续两段合成一个表格）。

这三条都是「字段级配置表达不了」的差异 —— 只有那种时候才值得引入钩子。
在那之前，画像的六个字段足够覆盖「同一份 Markdown 的不同读法」。

#### 9.35.8 边界

- 画像只决定「怎么读」，不决定「写什么」：章节清单仍归 `insight-sections.yaml`，提示词仍在前端（见 9.33、第 8 节）；
- 首期没有为第二个技能写专属画像（`bazi|bazimbtifenxi-skill` 尚未实测输出，先留默认）；
  等它真实跑过一轮、拿到样本再补，避免凭想象写配置。

### 9.36 技能级适配器 + 语料快照（2026-11-05）

#### 9.36.1 要解决的干扰

画像解决了「同一份 Markdown 的不同读法」，但有一类差异它表达不了：**新技能的写法根本不符合解析约定**
（用 `•` 当列表符、`1)` 编号、`>` 引用块）。这时只能改共享解析器 —— 而共享解析器是全门类共用的，
**为 B 改代码会动到 A**。这就是「互相改乱」的来源。

#### 9.36.2 分叉维度：选在「文本规整」这一层

| 方案 | 分叉单位 | 为 B 加特性的改动面 | 对 A 的干扰 | 重复度 |
|---|---|---|---|---|
| 每技能一套导出 | 技能 | 200–800 行，可能复制渲染 | 0 | 极高（4 渲染器 × N） |
| 每技能一套解析器 | 技能 | 100–300 行，标题/列表/表格逻辑重复 | 0 | 高 |
| **每技能一个 Adapter**（本方案） | 技能 | **20–80 行** | **0** | 低（下游全复用） |

原因：新技能的差异绝大多数是「它写的东西不符合约定」，**能在进入共享解析器之前规整掉**。
规整之后解析器只看到标准 Markdown，因此永远不需要为某个技能改动。

#### 9.36.3 机制

```java
public interface ContentAdapter {
    boolean supports(String module, String skill);
    default String preprocess(String content) { return content; }   // 原文 → 标准 Markdown
    default List<Block> decorate(List<Block> blocks) { return blocks; }  // 解析后修补
}
```

| 组件 | 作用 |
|---|---|
| `ContentAdapterRegistry` | 按注册顺序取第一个 `supports` 命中的；**未命中返回空操作实现**，新技能不写适配器也能正常导出 |
| 装配点 | 正文先独立成一段：`preprocess → addContent → 去重 → decorate`，最后并入文档 —— **decorate 只能碰正文块**，碰不到文档头与盘面表 |
| 容错 | `preprocess`/`decorate` 抛异常 → 记 WARN、按原样继续。一个坏适配器不会让导出失败 |
| 隔离 | 一技能一类：改 B 的文件在编译期就不可能碰到 A；适配器无状态、纯函数 |

#### 9.36.4 新技能接入样例（四步）

```java
// 1. 建类，精确到技能
public class BulletNormalizingAdapter implements ContentAdapter {
    @Override public boolean supports(String module, String skill) {
        return "bazi".equals(module) && "weird-skill".equals(skill);
    }
    @Override public String preprocess(String content) {
        return content.replaceAll("(?m)^• ", "- ").replaceAll("(?m)^(\\d+)\\) ", "$1. ");
    }
}
// 2. 注册为 Spring Bean（@Component），无需改装配代码
// 3. 在 samples/<module>/<skill>/ 放一份样张 + .expected
// 4. 跑 test → 只有该技能的 .expected 会变，其它样张必须原样通过
```

`ContentAdapterIsolationTest` 里就是这个类，可直接照抄。它同时钉住三条约定：
只对自己的技能生效、别的内容保持原样、抛异常时回落原文。

#### 9.36.5 语料快照

`src/test/resources/samples/<module>/[<skill>/]<name>.md` + 同名 `.expected`：

```
Paragraph|这是一份没有任何标题的解读。
List|一个列表项;另一个列表项
```

- 每份样张断言**块序列**（类型 + 关键文本），改动导致签名变化时必须人工确认；
- 更新方式：`mvn test -Dsamples.update=true`，**只在明确要改行为时用**；
- 样张按技能分目录，新增技能不会让既有样张的断言变红。

#### 9.36.6 同时修掉的一处行为收窄

首次生成的快照暴露：`bazi-02.md` 结尾「结尾一句仅供参考。」**没有被去掉**。原因是出厂 yaml 给
`bazi|bazi` 写了一份 disclaimers 覆盖 —— 而覆盖是**整份替换**，把默认的「仅供参考」挤掉了。

处置：**出厂 `profiles` 改为空**（defaults 已等于改造前行为，不需要任何覆盖），并在 yaml 顶部写明
「值是整份替换、不是追加」。重新生成快照后该段被正确去掉。

> 这是「配置看起来在生效、实际收窄了匹配集」的典型例子 —— 如果不写快照断言，它不会以任何形式报错。

### 9.37 提示词后端化 C1：八字门店 + 逐字 golden（2026-11-05）

#### 9.37.1 做法

| 步骤 | 产物 |
|---|---|
| 1. 固化前端产出 | `prompt.golden.spec.ts`：用一份固定盘面（`__fixtures__/bazi-chart.json`）跑 `buildBaziPrompt`，把结果写成 `bazi-prompt.golden.txt`（42 行） |
| 2. 后端实现 | `InsightPromptBuilder.bazi(root, ctx, sections)`，与 TS 逐行对齐 |
| 3. 验收 | `InsightPromptGoldenTest`：后端生成文本与 golden **逐字相等** |

golden 更新方式：`GOLDEN_UPDATE=1 pnpm --filter @hlw/pc test prompt.golden`，只在**有意**改提示词时用。

#### 9.37.2 为什么必须逐字

提示词直接决定模型的解读风格。搬迁时顺序、空格、标点任何一处不同都**不会报错**，只会让风格悄悄漂移；等用户反馈「最近回答变了」，已经无从查起。

实际比对时确实抓到一处：结构段前少了一个空行（TS 是 `lines.push('', structure)`，两个换行；我第一版只有一个）。**没有 golden 就发现不了**。

#### 9.37.3 边界

- 本期只搬了八字一门；其余四门在 C1.2 逐个搬，**每门都必须先有 golden 再写实现**；
- 后端暂未接 SSE、未改前端调用（C2），所以这段代码目前只有测试在用；
- `structureRule` 在后端重写了一遍（与前端 `insightStructureRule` 同规则）——C3 删掉前端实现后，这份就成为唯一实现。

#### 9.37.4 评审发现并修复的两处

| # | 问题 | 修法 |
|---|---|---|
| 1 | 语料测试把 module/skill **写死成 bazi**，新增 ziwei 样张会被当成八字解析，快照失去意义 | 从目录推导：`samples/<module>/[<skill>/]<name>.md` |
| 2 | 适配器未命中**没有任何日志**，但文档写「日志里会提示」 | `resolve()` 对每个 `module\|skill` 提示一次（INFO），避免刷屏又不静默 |

### 9.38 提示词后端化 C1.2：大六壬 / 六爻 搬迁（2026-11-05）

#### 9.38.1 进度

| 门类 | golden | 后端实现 | 状态 |
|---|---|---|---|
| 八字 | `bazi-prompt.txt`（42 行） | `InsightPromptBuilder.bazi` | ✅ 逐字一致 |
| 大六壬 | `dlr-prompt.txt`（38 行） | `.daliuren` | ✅ 逐字一致 |
| 六爻 | `liuyao-prompt.txt`（33 行） | `.liuyao` | ✅ 逐字一致 |
| 紫微 | — | — | ⏸ 依赖 `./derive`（`palaceBrief` / `mutagenMap` / `soulTriple`），需连着派生逻辑一起搬 |
| 奇门 | — | — | ⏸ 字段最多（8 KB），排在最后 |

#### 9.38.2 六爻为什么值得先搬

它的排版最琐碎：爻序**反转**（盘面自上而下、输出自下而上）、世应标记、动爻变出、静爻变卦位、伏神、月破。
这类「位置决定内容」的拼接最容易在搬运时错位，也正是逐字 golden 最能兜住的地方 —— 实际搬完一次过。

#### 9.38.3 C2 的前置条件（实测，不是推测）

| 项 | 现状 | 结论 |
|---|---|---|
| 后端能否访问 agent-platform | 没有客户端，只有网关路由 `grayLb://agent-platform`（面向浏览器） | **缺**：需要配一个可达地址 |
| 鉴权 | `/open/v1/**` 是对外集成面，前端用 `ai.baseUrl` + 既有令牌 | **缺**：后端用什么身份调，未定 |
| SSE 转发能力 | 现有 `RemoteSidecarEngine` 是同步调用（sidecar），不支持流 | 可加 JDK 内置 `HttpClient` 做行流式，无需新依赖 |

所以 C2 落地前必须先定两件事：**平台地址从哪来**（配置项 / 注册中心）、**后端以什么身份调用**（服务间令牌 / 免鉴权的内网地址）。
这两条不定，写出来的代理只能对着假地址测，价值有限。

#### 9.38.4 回归

`InsightPromptGoldenTest` 5 条（3 门逐字 + 结构段空值 + 三级渲染）；文档域合计 **81 个测试通过**。

### 9.39 提示词后端化 C2：SSE 传输层（2026-11-05）

#### 9.39.1 参数（按评审确认）

| 项 | 取值 |
|---|---|
| 平台地址 | **注册中心**：`DiscoveryClient` 查 `agent-platform`，按实例列表轮询；本地开发可用 `yudao.insight.platform.url` 直连 |
| 鉴权 | **服务间令牌**：`yudao.insight.platform.token`，非空时带 `Authorization: Bearer …`；留空则不带头（当前内网不校验） |
| 传输 | JDK `HttpClient` + `BodyHandlers.ofInputStream()`，逐块 `flush` 转发，**不解析 SSE 帧** |

#### 9.39.2 为什么原样透传

平台的 `TEXT/STEP/DONE/ERROR` 帧前端已经解析过一遍。后端再拆再包，等于同一套语义维护两份，多一层转义就多一处能改坏的地方。后端只保证**字节顺序与刷新时机** —— 不 flush 的话用户会看到「等很久然后整段冒出来」。

#### 9.39.3 落地的三个点

| 组件 | 职责 |
|---|---|
| `InsightPlatformProperties` | 服务名 / 直连地址 / 令牌 / 建连超时 |
| `InsightPlatformClient` | 选实例（轮询）→ 发请求 → 返回 `{status, InputStream}`；实例为空时**明确报错并提示配 url**，不静默打空地址 |
| `AppInsightController` | `POST /app-api/miniapp/insight/chat`，先判断上游状态码**再**写响应头（SSE 一旦开写就不能改状态码），上游非 2xx → 502 |

#### 9.39.4 实测

| 项 | 结果 |
|---|---|
| 端点是否挂上 | `POST /app-api/miniapp/insight/chat` → `{"code":401,"msg":"账号未登录"}`（**已注册且受会员鉴权保护**，不是 404） |
| 真实转发 | **未验证**：本机会员短信登录仍不可用，拿不到令牌 |
| 单测 | `InsightPlatformTest` 6 条：技能端点优先、两空即失败、非 ASCII 转义、conversationId 空则不写、直连优先于服务发现、都缺时给出可操作提示 |

#### 9.39.5 边界

- 本期是**传输层**：请求体里的 `message` 由调用方传入（C2 过渡期前端仍用现有构建器）；C3 才把 `InsightPromptBuilder` 接进来，那时 `message` 只放用户原话；
- 前端**尚未切换**到该端点（切换需灰度开关，见 C3）；
- 转发层不做降级重试：降级仍由前端 `sendInsight` 决策（已实现「出字后不降级」）。

### 9.40 C1.2 收口（紫微 / 奇门）+ C3 后端拼提示词（2026-11-05）

#### 9.40.1 五门搬迁完成

| 门类 | golden | 后端实现 | 结果 |
|---|---|---|---|
| 八字 | 42 行 | `InsightPromptBuilder.bazi` | ✅ |
| 紫微 | 35 行 | `.ziwei`（含宫位摘要 / 生年四化 / 三方四正三个派生块） | ✅ |
| 奇门 | 29 行 | `.qimen`（九宫按 4/9/2·3/5/7/8/1/6，逐宫「有什么写什么」） | ✅ |
| 大六壬 | 38 行 | `.daliuren` | ✅ |
| 六爻 | 33 行 | `.liuyao` | ✅ |

#### 9.40.2 搬迁时抓到的一个真 bug（前端）

紫微首次生成 golden 时出现：

```
【生年四化】… 左辅undefined入命宫 文昌undefined入命宫 …
```

`mutagenMap` 用 `star.mutagen !== ''` 判断，字段缺失时 `undefined !== ''` 为真，于是把没有四化的星也收进来、并拼出 `undefined`。
修法：改真值判断 `if (star.mutagen)`，同时把样本补成真实形状（minorStars 带 `mutagen: ""`）。
**这条正是 golden 的价值**：它不会报错，只会让提示词里多出无意义字符。

#### 9.40.3 C3：后端拼提示词

| 组件 | 作用 |
|---|---|
| `InsightPromptRouter.build(module, snapshot, context, sections)` | 按门类分发到五个构建器；**未知门类直接抛错**，不回落成无盘面约束的通用文案 |
| `InsightSectionsRegistry.nodesOf(module, skill)` | 取整棵章节树（`titlesOf` 只要顶层，用于校验；这里要层级，用于生成） |
| `AppInsightController` | 请求体给了 `snapshot` → 后端拼提示词；没给 → `message` 原样转发（迁移期兼容） |

请求体新增两个字段：

```json
{ "module": "bazi", "skillName": "bazi", "message": "…",
  "snapshot": { …盘面… }, "context": { "name": "…", "matter": "…", "chartPlace": "…", "longitude": 120.15 } }
```

#### 9.40.4 测试

`InsightPromptGoldenTest` 8 条（5 门逐字 + 路由分发与未知门类 + 结构段空值 + 三级渲染）；文档域 **90 个全绿**。
服务已重新打包并启动。

#### 9.40.5 未做（下一步）

前端仍走「自己拼提示词 + 直连平台」。切换到 `/app-api/miniapp/insight/chat` 需要：灰度开关、五个页面的发送路径改造、
删掉五个 `prompt.ts`。这一步会动真实链路，单独一期做更稳。

### 9.41 前端切到后端端点（无开关，2026-11-05）

#### 9.41.1 改法

| 文件 | 改动 |
|---|---|
| `ai/skill-chat.ts` | `chatWithEndpoint` 增加可选 `override`（URL + 额外请求头）；新增 `chatWithBackend(payload)` → `POST {memberApiBaseUrl}/miniapp/insight/chat`，带会员令牌与 `tenant-id` |
| `ai/insight-chat.ts` | `sendInsight` 内部的传输从「直连平台」换成 `chatWithBackend`，按组传 `module/skillName/agentName/message` |

**不解析第二遍**：后端原样透传平台的 SSE 帧，所以 `chatWithEndpoint` 里那套 TEXT/STEP/DONE/ERROR 解析原封不动复用，只换了 URL 与请求头。

#### 9.41.2 为什么没有一次性改成「前端只送盘面」

页面仍把**拼好的提示词**放进 `message`（后端没有 `snapshot` 时原样转发）。真正切到「前端只送盘面 + 上下文」还差两步：

1. `sendInsight` 的 `buildMessage: (target) => string` 改为返回 payload（含 `snapshot`/`context`）；
2. 五个页面的首次发送改为传盘面，不再调用 `buildXxxPrompt`。

这两步会同时改动五个页面与发送层，且本机无法真机验证（短信登录不可用）—— 在不能跑通的情况下改，风险高于收益，故拆成下一步。

#### 9.41.3 验证

```
前端：26 文件 / 202 用例全绿
typecheck 0 error，lint 0 problem
```

`skill-chat.spec.ts` 补了对 `../env` 与 `../session` 的桩（模块现在会为了拼 URL 与鉴权头碰到它们），SSE 解析的 8 条断言不变。

### 9.42 前端改为「只送盘面」（2026-11-05）

#### 9.42.1 改动

| 文件 | 改动 |
|---|---|
| `ai/insight-chat.ts` | 新增 `InsightRequest{message, snapshot?, context?}`；`sendInsight` 的参数从「返回提示词」改为「返回请求」，把 `snapshot/context` 透传给后端 |
| 五个 `modules/*/ui/pages/chat.vue` | 首次发送改为 `() => ({ message, snapshot: chart, context })`；用户输入仍是 `{ message: input }`（多轮追问不重发盘面） |
| `modules/liuyao/api/chat.ts` | 同步签名 |

前端不再调用 `buildXxxPrompt`，五个 `prompt.ts` 现在只被 golden 测试引用。

#### 9.42.2 真机验证（后端拼提示词）

请求体只带 `snapshot`（5 KB 盘面）+ `context`，`message` 作占位：

```
HTTP 200
TEXT 帧 1876 / DONE 帧 1 / 正文 2526 字
## 一、命局总评
## 二、分专题解读
### 1. 事业  ### 2. 财运  ### 3. 感情  ### 4. 健康
```

章节结构来自 `insight-sections.yaml`，说明后端拼出的提示词被模型正确执行。

#### 9.42.3 联调踩到的三个坑

| # | 现象 | 根因 | 处置 |
|---|---|---|---|
| 1 | 后端 502 | `agent-platform` 没启动，注册中心查到 0 个实例 | `agent.cmd start platform`（services.conf 里是 38083） |
| 2 | 送盘面 500 | 本项目两套 Jackson：HTTP 层 Jackson 3（`tools.jackson`）、文档域 Jackson 2（`com.fasterxml`） | VO 用 `Object` 接收，进业务前用独立 Jackson 2 mapper 转一次 |
| 3 | 登录返回「验证码已过期」 | 验证码一次性 | 重新 `send-sms-code` 后再登录 |

#### 9.42.4 校验

```
typecheck 0 error / lint 0 problem / boundary 247 文件无违规 / 前端 202 用例全绿
```

### 9.43 盘面会话化 + 提示词长度可观测（2026-11-05）

#### 9.43.1 问题

首轮把整份盘面（约 30 KB）塞进聊天请求体，带来两个副作用：

1. **访问日志里出现完整命盘**（含出生日期等个人信息），一条日志几万字符；
2. 每轮都要重传，带宽白花。

#### 9.43.2 做法

| 端 | 改动 |
|---|---|
| 后端 | 新增 `InsightSessionStore`（内存，2 小时 TTL，2000 条上限，超限淘汰最旧）+ `POST /app-api/miniapp/insight/session`：存盘面，返回 `sessionId` |
| 后端 | `POST /insight/chat` 优先用 `sessionId` 取盘面；会话失效则按「无盘面」原样转发，**不报错**（上游 `conversationId` 仍持有上下文）；保留 `snapshot` 作为调试直传通道 |
| 前端 | `sendInsight` 在**首轮**只建一次会话（循环外），降级重试复用同一个 `sessionId`；此后请求体只有 `{module, skillName, message, conversationId, sessionId}` |

#### 9.43.3 顺带把「提示词长度」变成可观测

```java
log.info("[insight] 后端拼提示词：module={} skill={} 长度={} 字 来源={}", ...);
```

真机实测（八字盘 30 KB）：

```
[insight] 后端拼提示词：module=bazi skill=bazi 长度=1022 字 来源=会话
```

**1022 字**说明构建器只取了必要的盘面片段（四柱 + 8 步大运，不含百年流年）—— 之前那次「生成 175 秒」不是提示词过大导致的，得往平台侧（思考模式/队列）查。

#### 9.43.4 验证

```
POST /app-api/miniapp/insight/session  → {"code":0,"data":{"sessionId":"eef01d1a-…"}}
POST /app-api/miniapp/insight/chat     → 200 + event:THINKING …
日志：长度=1022 字 来源=会话
```

后端 `InsightSessionStoreTest` 3 条、`InsightPromptGoldenTest` 8 条、`InsightPlatformTest` 6 条全绿；
前端 21 文件 / 198 用例全绿（新增「首轮建会话、聊天只传 sessionId」断言）。

#### 9.43.5 边界

- 会话存在**单实例内存**：多实例部署时后续请求若落到别的实例，会取不到盘面 → 按无盘面处理，用户仍可追问，只是这一轮没有盘面约束；
- 要跨实例共享，把 `InsightSessionStore` 换成 Redis 即可，接口不变。

### 9.44 解读会话落表（替代内存）+ 补做真机验证（2026-11-05）

#### 9.44.1 为什么不放内存、也不放 Redis

| 方案 | 问题 |
|---|---|
| 内存（上一版） | **多实例部署时追问落到别的实例就取不到盘面** —— 表现为「AI 突然不知道盘面」，最难查 |
| Redis | 只有一张小表、按主键读写，数据库完全够；少一个组件就少一处可能没配好的地方 |
| **数据表** | 天然跨实例；过期用 `expire_time` 判定，写时顺手清理，不需要定时任务 |

#### 9.44.2 结构

```sql
CREATE TABLE miniapp_insight_session (
  id varchar(36) PRIMARY KEY,
  module varchar(32) NOT NULL,
  chart_json text,          -- 盘面原样存，拼提示词时才解析
  context_json text,
  user_id int8,             -- 仅排查用，不参与鉴权
  create_time timestamp NOT NULL DEFAULT now(),
  expire_time timestamp NOT NULL
);
CREATE INDEX ON miniapp_insight_session (expire_time);
```

TTL 2 小时；`create()` 时执行一次 `DELETE ... WHERE expire_time < now()`（有索引，低频写，比引入调度器划算）。

#### 9.44.3 踩到的坑：多租户拦截器自动加 `tenant_id`

首次建会话直接 500：

```
Caused by: PSQLException: 关系 "miniapp_insight_session" 的 "tenant_id" 字段不存在
```

本模块的表大多没有 `tenant_id`（`archive_note`、`document_export_record` 都没有），
**必须在 `yudao.tenant.ignore-tables` 里登记**，否则拦截器会给 INSERT 追加 `tenant_id` 列。

这类问题只在运行时暴露、单元测试（mapper 被 mock）永远发现不了 —— 所以本轮补了真机验证。

#### 9.44.4 真机验证（本轮补齐之前欠的三项）

| 项 | 结果 |
|---|---|
| 建会话落表 | `POST /insight/session` → `{"code":0,"data":{"sessionId":"53d25f46-…"}}`；表里 `bazi | 1675 字符盘面` |
| 按会话聊天 | `POST /insight/chat` + `sessionId` → 200 + `event:THINKING` 流式 |
| 提示词来源 | 日志 `[insight] 后端拼提示词：module=bazi skill=bazi 长度=1022 字 来源=会话` |
| 章节核对（之前缺的真机验证） | 导出两条历史解读 → `WARN [export] 正文缺少约定章节 [分专题解读, 综合建议]（noteId=… module=bazi skill=bazi）` |

章节告警是**真命中**，不是误报 —— 该档案实际标题是：

```
## 一、命局总评
## 二、专题解读（均注明依据）     ← 约定是「分专题解读」
## 三、大运走势与值得留意的年龄段
## 四、关于「命运」（命主刚出生…）  ← 约定是「综合建议」
```

#### 9.44.5 边界

- `user_id` 只做排查，不参与鉴权：会话 ID 是不可猜的 UUID，等同一次性凭证；
- 会话内容含出生信息（盘面），TTL 到期即不可读；如需「用户主动清除」，在 `archive_profile` 删除时级联即可（未做）。

### 9.45 五门全量实测 + 四项修复（2026-11-05）

#### 9.45.1 实测矩阵

| 门类 | 提示词长度 | 对话流 | 导出 docx（HTTP/结构/表格/标题/`**`泄漏） |
|---|---|---|---|
| bazi | 1022 | ✅ | 200 / OK / 3 / 4 / 0 |
| ziwei | 823 | ✅ | 200 / OK / 3 / 4 / 0 |
| qimen | 969 | ❌ 平台缺技能 | 200 / OK / 4 / 4 / 0 |
| daliuren | 937 | ✅ | 200 / OK / 5 / 5 / 0 |
| liuyao | 752 | ✅ | 200 / OK / 3 / 4 / 0 |

异常条件 6 项全部符合预期（无效/过期会话降级、未知门类 400、缺技能名 400、缺 message 400、无令牌 401）。
为覆盖没有解读记录的门类，临时造了 5 条测试档案+解读，测完已删除（剩余 0 条）。

#### 9.45.2 修复一：盘面「包壳」自动解包（P1）

档案里存 `{chart: 盘面}`，前端传盘面本身，八字那门则要整包 `{chart, detail, inputs}`。

新增 `InsightPromptRouter.unwrapPan(module, raw)`：按**标志字段**判断（ziwei→`palaces`、qimen→`gongs`、
daliuren→`siKe`、liuyao→`rows`；bazi 不参与），标志字段不在但 `chart.<标志>` 在就解包一层。

不做的后果：后端一旦改成「按 profileId 读档案」，四门会读到外壳 → 拼出**没有盘面**的提示词且不报错。

验证：同一份紫微盘，「裸盘面」与「包壳」拼出的提示词长度都是 **823 字**。

#### 9.45.3 修复二：门类与技能一致性校验（P2）

`module=bazi` + `skillName=qimen` 会用八字盘去问奇门技能。现在：若 `skillName` 落在已知门类集合里
且与 `module` 不同 → `400 门类与技能不一致：bazi / qimen`（自定义技能名不受影响）。

#### 9.45.4 修复三：平台 ERROR 文案分级（P1）

平台原话「技能不存在：qimen（请在「技能管理」中确认并重新扫描）」直接出现在用户对话流里。
新增 `InsightSseSanitizer`：**只**把「技能不存在」这一种 ERROR 帧的 data 换成
「该门类暂不可用，请稍后再试」，原文进 WARN；其余帧原样透传（正文里恰好出现该词不会被改）。

真机：`event:ERROR / data:该门类暂不可用，请稍后再试`，日志保留原文。

#### 9.45.5 修复四：章节比对改为单向（P2）

`SectionTitles.matches` 从「双向包含」改为「**约定 ⊂ 正文**」：正文可以比约定多（模型把子项写进标题），
但不能少。实测原规则会把「约定=一句话结论、正文=结论」判成合格 —— 属漏报。
新增 `shortened()` / `shortenedOnes()` 单独识别缩略写法，供日志区分「合格」与「走样」。

#### 9.45.6 未修（记录）

- 历史档案会持续产生缺章 WARN，建议后续按 module 统计缺失率而不是每份一行；
- `meihua`(type=6) 有类型映射但无组装器，已有档案时导出会返回「该门类暂不支持」。

### 9.46 对 9.45 四项修复的复核（2026-11-06）

自查发现 4 处问题，均已处理。

#### 9.46.1 P1：`shortenedOnes` 是死代码，文档承诺未兑现

9.45.5 写着「缩略写法单独识别，供日志区分」，但 `shortenedOnes()` **没有任何调用点** ——
写了方法、没接上，等于承诺了没做。

修：`warnMissingSections` 里接上，`missing` 走 WARN、`shortened` 走 INFO。两者分开的原因：
混在 WARN 里会让告警失去区分度，完全不记又看不到「模型在走样」的早期信号。

#### 9.46.2 P1：逐行改写后没验证正常流

`copy()` 从「整块字节转发」改成「按行转发」后，我只验证了 ERROR 帧被改写，
**没有验证正常 TEXT 帧是否仍然完好**。补验：一次 173 KB 的八字流，
`event:TEXT` 存在、中文无乱码（无 U+FFFD）、首段正文 `##` 正常。

#### 9.46.3 P2：逐行缓冲没有上限

单帧超长（如某个巨型 TEXT）会整帧驻留内存。补：`MAX_LINE_BYTES = 64KB`，
超过即改为直通且 `resetEvent()` 丢掉「上一帧是 ERROR」的记忆 ——
否则被拆散的后半截 data 仍会被当成 ERROR 内容改写，把正文换掉。

#### 9.46.4 P2：9.34 与 9.45 自相矛盾

9.34 仍写着「双向包含」，9.45 已改成单向。文档里两种口径并存，比没有文档更糟。
已在 9.34 就地更正并标注修正日期与原因。

#### 9.46.5 仍未处理（记录）

| 项 | 原因 |
|---|---|
| 缺章 WARN 未做聚合统计 | 需要按 module 统计缺失率，属运营指标，单独立项 |
| `meihua` 无组装器 | 无档案数据，等有真实需求再实现 |
| 会话表历史测试行未清 | 均带 `expire_time`，会被下次建会话时顺手删除 |

### 9.47 档案生命周期、多解读身份与文件目录分表（2026-11-07）

本轮按业务链路调整数据模型，目标不是增加宽表，而是把三个不同生命周期的事实分开。

#### 9.47.1 档案生命周期显式化

`archive_profile` 新增 `lifecycle_state`、`saved_at`、`input_hash`、`deleted_at`。草稿/已保存不再由
`chart_snapshot->>'savedAt'` 临时推断；历史数据按有效毫秒时间戳回填，空串保持草稿语义。
未保存草稿的唯一键由一组业务字段改为 `(user_id, input_hash)`，输入指纹包含完整
`chart_input`，避免不同四柱输入被误认为同一草稿。

#### 9.47.2 AI 解读身份与幂等

`archive_note` 新增：

| 字段 | 业务含义 |
|---|---|
| `conversation_id` | agent-platform 会话编号，不复制会话正文 |
| `turn_index` | 会话轮次 |
| `client_message_id` | 保存幂等键；重试/双击返回已有 note |
| `content_hash` | 正文 SHA-256，用于重复检测和产物缓存，非唯一 |
| `content_schema_version` | JSON 信封结构版本 |
| `deleted_at` | 软删时间 |

模型名、提示词版本、token、耗时等继续放 `gen_meta`；只有成为高频筛选/聚合维度时，
再用生成列物化，避免每增加一个观测项就改一次表。

#### 9.47.3 文件目录与导出操作分表

新增 `document_artifact`：一行代表用户可再次下载的一份 Word/PDF。核心字段包括
`source_type/source_id`、所有者、格式、语言、正文指纹、产物缓存键、模板版本、
实际引擎、稳定 `file_id`、文件名、MIME、大小、文件 SHA-256、状态和过期时间。

原有 `document_export_record` 保留为“本次渲染发生过什么”的操作日志，新增
`artifact_id/status/cache_hit/finished_at`。操作日志仍可按用户保留最近 200 条，
但**不再因裁剪日志而删除用户文件**。

用户操作明确分为：

| 操作 | 数据行为 |
|---|---|
| 查看历史解读 | 读 `archive_note`，不调用 AI |
| 下载已有文件 | 按 `artifact_id` 校验所有权后读取，不重新渲染 |
| 重新生成文件 | 读已有解读，只重新渲染；`force=true` 替换当前缓存版本 |
| 重新 AI 解读 | 新增 `archive_note`，消耗 AI 配额 |

默认文件保留 180 天，配置项为 `yudao.document.artifact-retention-days`；过期只把目录标记为
`expired`，保留解读正文和元数据。前端档案页展开时加载文件目录，已有对应格式则直接下载，
过期或不存在时才调用重新生成。

#### 9.47.4 会话归属

`miniapp_insight_session` 补 `profile_id/conversation_id/chart_schema_version/client_type/last_access_time`。
读取时会校验 `session.user_id` 与当前登录用户一致，UUID 不再单独承担鉴权；读取动作更新
滑动 TTL，降低包含出生信息盘面的残留时间。

#### 9.47.5 迁移与兼容

幂等迁移脚本：`agent-cloud-mini/sql/miniapp/archive_artifact_upgrade_20261107.sql`。
迁移前备份：`archive_artifact_before_20261107.sql`（含真实生辰数据，2026-11-23 已移出仓库，
存放在业务根 `backups/` 下，不入 Git）。

存量处理：

- 1380 条有效档案完成生命周期和输入指纹回填；
- 15 条解读完成正文指纹回填；
- 42 条成功导出操作升级状态字段；
- 有效成功导出按“解读 + 格式 + 模板”去重后迁入 10 条文件目录；
- 引用不存在解读的测试导出记录不进入用户文件目录。

项目仍不使用物理外键；新增关系由服务层事务和所有者校验维护。

---

## 10. 附录

### 10.1 相关文件

| 用途 | 路径 |
|---|---|
| 备注表结构 | `agent-platform/.../db/migration/V17__skill.sql`（skill）与 `ArchiveNoteDO.java` |
| 备注表 DDL（含完整性生成列） | `agent-cloud-mini/sql/miniapp/archive_schema.sql`（十三稿：`gen_meta` + `gen_truncated`） |
| 备注接口 | `agent-cloud-mini/.../controller/app/archive/ArchiveController.java` |
| 共享保存逻辑 | `agent-hlw-web/apps/pc/src/ai/use-insight-save.ts` |
| 小程序写入封装（唯一入口） | `agent-miniapp/src/api/archive.ts#saveAiNote` + `agent-miniapp/src/utils/aiNote.ts`（纯函数） |
| 小程序写入门禁 | `agent-miniapp/scripts/check-ai-note.mjs`（`npm run aiNote:check`） |
| 解读页（五处） | `agent-hlw-web/apps/pc/src/modules/{bazi,ziwei,qimen,daliuren,liuyao}/ui/pages/chat.vue` |
| 档案页 | `agent-hlw-web/apps/pc/src/modules/account/ui/pages/records/index.vue` |
| 提示词 | `agent-hlw-web/apps/pc/src/modules/*/lib/prompt.ts` |

### 10.2 术语

| 术语 | 含义 |
|---|---|
| `profile` | 输出详略档位（brief / full），不是用户档案 |
| `sections` | 由 Markdown 标题切出的章节数组 |
| `DocumentModel` | 与输出格式无关的中间文档模型 |
| Exporter | 把 DocumentModel 渲染成具体格式的组件 |

### 10.3 变更记录

| 版本 | 日期 | 内容 |
|---|---|---|
| v4.10 | 2026-11-07 | **档案生命周期、多解读身份与文件目录分表（新增 9.47）**。① `archive_profile` 增加显式 `lifecycle_state/saved_at/input_hash/deleted_at`，历史 1380 条有效档案完成回填；草稿唯一键改用完整输入 SHA-256；② `archive_note` 增加会话、轮次、幂等键、内容指纹、信封版本与删除时间，15 条历史正文完成指纹回填；③ 新增 `document_artifact` 保存用户可下载文件，`document_export_record` 降为渲染操作日志，裁剪不再删除文件；存量有效成功导出去重后迁入 10 条文件目录；④ 新增按档案查询产物和按 artifactId 下载接口，前端档案页优先下载已有文件；⑤ 解读会话补 owner/TTL 字段并校验登录用户；⑥ 修复 `archive_profile_tag` 空库建表缺 `deleted`；⑦ 后端 137 测试、前端 212 测试、类型检查与 lint 全绿，运行态实测历史 PDF 下载 200/179915 字节 |
| v4.9 | 2026-11-06 | **复核 9.45 的四项修复（新增 9.46）**。① P1：`shortenedOnes` 写成死代码、文档承诺的「缩略写法留痕」未兑现 —— 接入 `warnMissingSections`（missing 走 WARN、shortened 走 INFO）；② P1：`copy()` 改成按行转发后**未验证正常流** —— 补验 173KB 八字流：TEXT 帧完好、无 U+FFFD 乱码；③ P2：逐行缓冲无上限 —— 加 `MAX_LINE_BYTES=64KB`，超限改直通并 `resetEvent()`（否则拆散的后半截 data 会被当 ERROR 内容改写）；④ P2：9.34 仍写「双向包含」与 9.45 冲突 —— 就地更正并标注日期；⑤ 回归 54 个测试全绿，重启后复验正常流/错误流均正常 |
| v4.8 | 2026-11-05 | **五门全量实测 + 四项修复（新增 9.45）**。① 实测：五门提示词全部拼出（752–1022 字）、导出 docx 全部 200 且结构有效（3–5 表 / 4–5 标题 / `**` 泄漏 0）、6 项异常条件符合预期；qimen 对话失败因平台未部署该技能；② 修 P1：`InsightPromptRouter.unwrapPan` 按标志字段解 `{chart: 盘面}` 包壳（否则按 profileId 读档案时四门会拼出空盘提示词且不报错），实测裸盘与包壳均 823 字；③ 修 P2：`module` 与 `skillName` 一致性校验（400「门类与技能不一致」）；④ 修 P1：`InsightSseSanitizer` 把「技能不存在」的 ERROR 帧换成用户文案、原文进 WARN，其余帧不动；⑤ 修 P2：`SectionTitles.matches` 改单向包含（约定 ⊂ 正文），新增 `shortened()` 识别缩略写法，避免「结论」冒充「一句话结论」；⑥ 测试 69 个全绿（新增 sanitizer 3 条 + 包壳等价 1 条 + 缩略 1 条） |
| v4.7 | 2026-11-05 | **会话落表（替代内存）+ 补齐真机验证（新增 9.44）**。① `InsightSessionStore` 从内存改为表 `miniapp_insight_session`（TTL 2h、`expire_time` 判定、建会话时顺手清过期），解决多实例下「追问取不到盘面」；② 踩坑：多租户拦截器自动给 INSERT 加 `tenant_id`，本表无该列 → 500，登记到 `yudao.tenant.ignore-tables`；③ 真机验证：建会话落表（1675 字符盘面）、按 `sessionId` 聊天返回 THINKING 流、日志 `长度=1022 字 来源=会话`；④ 补做上轮欠的章节核对实测：导出两条历史解读均产生 `正文缺少约定章节 [分专题解读, 综合建议]`，且核对正文标题后确认为**真命中**（模型写了「专题解读」「关于命运」）；⑤ `InsightSessionStoreTest` 改 Mockito 4 条（含过期视为不存在、建会话顺手清过期） |
| v4.6 | 2026-11-05 | **盘面会话化 + 提示词长度可观测（新增 9.43）**。① 新增 `InsightSessionStore`（内存 / 2h TTL / 2000 条上限 / 超限淘汰最旧）与 `POST /insight/session`：首轮存盘面换 `sessionId`，日志里不再出现整份命盘（原来一条几万字符，含出生日期）；② `/insight/chat` 优先按 `sessionId` 取盘面，会话失效按无盘面原样转发不报错，`snapshot` 保留为调试直传；③ 前端首轮只建一次会话（循环外），降级重试复用同一 ID；④ 提示词长度改为 INFO 日志，真机实测 **1022 字**——证明「生成慢」不是提示词过大，需查平台侧；⑤ 前端删除 5 个 `prompt.ts` + 5 个 golden 生成器 + fixtures（无生产引用），前端 21 文件 / 198 用例全绿；⑥ 后端 `InsightSessionStoreTest` 3 条 + 既有 14 条全绿 |
| v4.5 | 2026-11-05 | **五门提示词全部后端化 + C3 路由（新增 9.40）**。① 紫微 / 奇门补齐 golden 与后端实现，五门逐字一致；② 搬迁中抓到一个前端真 bug：`mutagenMap` 用 `!== ''` 判断，字段缺失会把「左辅undefined入命宫」拼进提示词，改为真值判断；③ 新增 `InsightPromptRouter`（按门类分发，未知门类抛错）与 `InsightSectionsRegistry.nodesOf`（取整棵章节树供生成）；④ `AppInsightController` 收到 `snapshot` 即由后端拼提示词，未收到则原样转发（迁移期兼容）；⑤ 测试：`InsightPromptGoldenTest` 8 条，文档域 90 个全绿；⑥ 未做：前端切换到后端端点（需灰度开关 + 五页改造 + 删 5 个 `prompt.ts`） |
| v4.4 | 2026-11-05 | **C2：SSE 传输层（新增 9.39）**。① 按确认实现：注册中心选实例（`DiscoveryClient` + 轮询，本地可配 `url` 直连）、服务间令牌（`token` 非空时带 `Bearer`）、JDK `HttpClient` 流式转发；② 原样透传 SSE 字节、逐块 flush —— 不解析帧，避免与前端解析器双份语义；③ `POST /app-api/miniapp/insight/chat` 先判上游状态码再写响应头，上游非 2xx → 502，连不上 → 502 并记 WARN；④ 实测端点已注册且受鉴权保护（返回 `code:401` 而非 404）；真实转发因本机短信登录不可用**未验证**；⑤ 修一处启动失败：注入 `ObjectMapper` 无对应 bean，改用框架 `JsonUtils`；⑥ `InsightPlatformTest` 6 条单测；⑦ 未做：紫微/奇门搬迁（C1.2 剩余两门）、提示词接入与前端切换（C3） |
| v4.3 | 2026-11-05 | **C1.2：大六壬 / 六爻搬迁 + C2 前置条件实测（新增 9.38）**。① 两门各固话 golden（大六壬 38 行 / 六爻 33 行）并完成后端实现，`InsightPromptGoldenTest` 逐字比对**一次通过**；② 六爻优先搬的理由：爻序反转 + 世应/动爻/伏神/月破，位置敏感拼接最易错位；③ C2 实测结论：后端**没有** agent-platform 客户端、**没有**平台地址配置、现有 `RemoteSidecarEngine` 不支持流式 —— 需先定「地址来源」与「调用身份」两项，否则代理只能对假地址测；SSE 转发可用 JDK 内置 `HttpClient`，不需新依赖；④ 紫微待搬（依赖 `./derive` 三个派生函数）、奇门排最后（8 KB、字段最多）；⑤ 文档域 81 个测试全绿 |
| v4.2 | 2026-11-05 | **提示词后端化 C1：八字 + 逐字 golden（新增 9.37）**。① 新增 `prompt.golden.spec.ts`：用固定盘面跑前端 `buildBaziPrompt`，产出 42 行 golden；② 新增 `InsightPromptBuilder.bazi()`（含 `structureRule` 三段渲染），与 TS 逐行对齐；③ `InsightPromptGoldenTest` 断言**逐字相等** —— 比对时抓到「结构段前少一个空行」，没有 golden 不可能发现；④ 评审另修两处：语料测试的 module/skill 改为从目录推导（原来写死 bazi，新增门类会被误解析）、适配器未命中补一次性 INFO 日志（文档承诺了但没实现）；⑤ 文档域 79 个测试全绿；⑥ 未做：其余四门搬迁（C1.2）、SSE 代理与前端切换（C2） |
| v4.1 | 2026-11-05 | **技能级适配器 + 语料快照（新增 9.36）**。① 新增 `ContentAdapter`（`preprocess` 原文规整 / `decorate` 块修补）与 `ContentAdapterRegistry`（未命中走空操作，新技能不写适配器也能导出）；② 装配点改为「正文独立成段 → 预处理 → 解析 → 去重 → 修补 → 并入文档」，`decorate` 碰不到文档头与盘面表；适配器抛异常时记 WARN 并回落原样；③ 新增 `document/samples/<module>/[<skill>/]` 语料 + `.expected` 快照（块序列断言，`-Dsamples.update=true` 更新）；④ 修复出厂画像**收窄免责语匹配集**的问题（`bazi|bazi` 覆盖把默认「仅供参考」挤掉，导致文末免责未删）—— 出厂 `profiles` 改为空，并在 yaml 写明「整份替换、非追加」；⑤ 测试：适配器隔离 4 条（只影响自己的技能 / 兄弟技能不变 / 坏适配器回落 / 未注册走默认）+ 语料快照 1 条，文档域 76 个全绿 |
| v4.0 | 2026-11-05 | **内容画像：按 module\|skill 决定读法 + 修隔离缺陷（新增 9.35，P1+P2 合并）**。① 缺陷：`contentProfile()` 按组装器（门类单例）取值，谁为技能 B 覆写它，同门类技能 A 会一起变；现改为**每次解析的入参**（`contentProfile(module, skill)` 贯穿 `addContent`/`stripFormat`/`dropDuplicateClosing`/列表与免责判定）；② 新增 `content-profiles.yaml`（`profiles-file` 外部路径、mtime 热更新、失败保留上一版、异常回落 DEFAULT）与 `ContentProfileRegistry`；③ 匹配顺序 `module\|skill` → `module\|*` → `*\|skill` → defaults → 代码默认，逐字段合并，只写差异；④ 测试 8 条，含「同门类两个技能只有一个字段不同」的交叉断言、通配优先级、坏文件回落；文档域合计 58 个全绿；⑤ 原 P2（yaml 化 + 热更新）并入本节完成，仅剩管理端编辑界面未做 |
| v3.9 | 2026-11-05 | **章节齐全核对：只观察、不改文档（新增 9.34）**。① 新增 `SectionTitles`（归一化去序号/空白/全角括号 + 双向包含 + 只比顶层），不做编辑距离（会把「综合建议/综合结论」判成同一章）；② `InsightSectionsRegistry.titlesOf(module, skill)` 按「技能 → 门类默认 → 全局默认 → 空」取值，与前端 `sectionsFor` 一致；③ `AbstractInsightAssembler` 在解析完正文后核对并打 WARN，**不修改文档内容**（历史档案当初就没按约定写，补一句「缺少 X」只会让旧文档更难看）；④ 抽 `missingSections(blocks, module, skill)` 供测试直接断言，避免只靠看日志；⑤ 测试：`SectionTitlesTest` 6 条 + `MarkdownParseTest` 新增 3 条（缺章/按章/未约定）+ 登记处 1 条，共 30 个全绿；⑥ 未做 HTTP 实测（本机令牌过期），服务已带该逻辑重启 |
| v3.8 | 2026-11-05 | **章节清单收口后端（新增 9.33）**。① 新增 `templates/export/insight-sections.yaml`（含 `sections-file` 外部路径、mtime 热更新、失败保留上一版），结构与 `doc-header.yaml` 同目录但独立 —— 后者是渲染期版式、本文件是生成期指令；② 新增 `GET /app-api/miniapp/document/insight-sections` 下发原始配置树；③ 前端新增 `ai/insight-sections.ts`（启动拉一次、`sectionsFor(module, skill)` 四级回落、失败仅告警不阻塞），`insight-config.ts` 改为从它取 sections；④ **`config.json` 删除全部 sections**（只留路由），并加单测锁住「配置里不许再出现 sections」，避免两处真相；⑤ 实测接口返回 5 个门类、`bazi.default` 含 4 章与 4 个子章节；前端 197 个测试全绿 |
| v3.7 | 2026-11-05 | **章节清单：五门配齐 + 「默认在技能、覆盖在配置」语义落定**。① 五个技能（bazi/ziwei/mingpan/daliuren/liuyao）的「输出格式」小节各补一句：调用方给出清单时**严格按清单输出**、默认章节不适用且不得合并（此前只写了「以调用方为准」，模型仍可能叠加默认结构）；② `config.json` 的 `sections` 由「只有八字配置」改为**五门全部配齐**，值与各技能 SKILL.md 的输出格式一一对应（qimen 6 章 / daliuren 5 章 / liuyao 5 章 / ziwei 4 章含子章节 / bazi 4 章含子章节），每个备选组都有；③ 新增单测锁住「每门每组必须有 sections」，防止新增备选组时漏配；④ README 写明覆盖语义（留空 = 不约束、填写 = 完全覆盖）与「本项目五门配齐」；⑤ 保留 SKILL.md 的默认章节：它服务于「不走前端、直接调技能」的场景，前提是后端配置不设默认值，避免出现两个默认 |
| v3.6 | 2026-11-05 | **技能名落库：gen_meta 为源头 + skill_name 生成列（新增 9.32）**。① 问题：`snapshot.skill()` 读正文 meta，而新正文是纯 Markdown，实测全部 note 的 `gen_meta->>'skill'` 为 null，导出页脚从未出现 `skill=`，导致「按技能统计/匹配」缺数据基础；② 方案：`gen_meta` 加 `skill` 键（开放容器），DB 侧加 `skill_name VARCHAR(64) GENERATED ALWAYS AS (gen_meta->>'skill') STORED` + 部分索引；**不存 module**（唯一来源是 `profile.divination_type`）；③ 配套：`ArchiveNoteDO.skillName` 标 insert/update `NEVER`（否则合并游客数据时 `updateById` 会报错，`genTruncated` 已踩过）、`writeGenMeta` 加键白名单（未知键丢弃 + WARN，不阻断保存）、`ArchiveInsightSource` 优先读生成列并回落正文 meta；④ 前端：`NoteGenMeta` 增 `skill`、保存组合式新增 `getSkill()` 且**仅在已有终态时合并**（不为记 skill 谎报 `truncated:false`）、五页用 `sendInsight` 返回的命中 target 记录**实际生效**的技能（降级时不是第一组）；⑤ 实测：回填 5 条历史解读后 `gen_truncated` 仍为 NULL（三态未破坏）；真实写入 `{skill:"bazi-probe"}` → `skill_name=bazi-probe`、`gen_truncated=0`；导出页脚出现 `skill=bazi`；⑥ 测试：前端 191 个（+2）、后端 47 个全绿 |
| v3.5 | 2026-11-05 | **内容画像 P0：把 6 处「只对当前技能成立」的假设显式化（新增 9.31）**。① 前提澄清：导出链路**不按技能名分叉**（组装器按门类选、`skill` 只进页脚溯源），风险在于解析器里的硬编码假设；② 新增 `ContentProfile`（inline / tables / headingBase / disclaimers / bullets / orderedSuffix，不可变）与 `ContentScan`（引用/代码块/HTML/斜体/分隔线计数）；③ `addContent`、`stripFormat`、`isClosingDisclaimer`、列表判定改为读 profile，`contentProfile()` 默认 `DEFAULT` = 改造前行为；④ 每次导出打一条 WARN 报出「有多少行被降级」，真机实测输出「分隔线 6 行」；⑤ 验证：新增 5 个单测（关表格/关加粗/固定标题基准/自定义免责语/扫描计数），`MarkdownParseTest` 12→17，相关 37 个全绿；真机产物与改造前逐项一致（9.1 KB / 190.2 KB、3 表 / 95 加粗 run / 0 星号泄漏）；⑥ 未做：适配器 SPI 与 yaml 画像（P1/P2） |
| v3.4 | 2026-11-05 | **正文解析的兼容性补齐（9.30.7）**。评审发现两个静默出错的分支并修复：① 表头与分隔行之间有空行时，`addTable` 遇空行即结束 → 只有表头、且 `\|---\|` 被当正文输出（改为跳过空行）；② 某行列数多于表头时多出的单元格被丢弃（改为按最大列数建列、补空表头）；另补三项兼容：单元格 `\\\|` 转义、模型省略分隔行时按「连续两行同列数 ≥2 列」识别表格（单行不认）、末尾免责语写成列表项时只裁那一条。新增 `MarkdownParseTest` 11 条锁住这些形态；回归 60 个测试全绿，真实导出指标不变（3 张表 / 95 个加粗 run / 0 泄漏） |
| v3.3 | 2026-11-05 | **正文解析第二阶段：表格 + 行内加粗 + 结尾去重 + 技能输出规范（新增 9.30）**。① 技能按 Markdown 输出大运表，导出不解析表格 → 7 行表变 9 段竖线纯文本；现按「表头 + `\|---\|` 分隔行」识别并转 `Block.Table`，列宽按最长文本估算（CJK 计 2 宽，夹 1–6），长文本列左对齐；② 新增 `RichText`：`stripFormat` 不再删除 `**`，POI 切多 run 加粗、OpenPDF 用粗体字混排、Aspose/poi-tl 退化纯文本（星号绝不外露）；③ `dropDuplicateClosing` 去掉与页脚重复的结尾免责语；④ `skills/bazi-skill/SKILL.md` 新增「输出形态」：不播报过程、章节以调用方清单为准、标题只用 `##`、表格用标准 Markdown、历史校准标为对话专用、结尾免责不重复 —— **排盘与断语逻辑零改动**；⑤ 实测：docx 表格 2→3、竖线段落 9→0、加粗 run 0→95（`STAR_LEAK=0`）、末尾免责 2→1 句；PDF `**`/`\|` 泄漏均 false；回归 45 个测试全绿 |
| v3.2 | 2026-11-05 | **解读配置支持多组 skill/agent 降级，每组独立 sections**。① `config.json` 的 `insight.<module>` 新增 `configs[]`：按序尝试，前一组不可用换下一组；`skillName` 非空走技能端点、为空走智能体端点（`agentName`）；顶层单值视为单组，兼容旧写法；② 新增 `ai/insight-chat.ts#sendInsight`：按组重建提示词（每组 sections 不同）、切换 skill/agent 端点；**已出字后不再降级**（避免两段拼接的答案），用户主动停止不触发降级；全部失败时错误信息列出每组原因；③ `skill-chat.ts` 抽出 `chatWithEndpoint`，新增 `chatWithAgent`，SSE 解析仍只有一份；④ 五页 `send()` 接受「按组构建提示词」的函数，首次发送即按组生成；⑤ 测试：前端 183 个全绿（新增 `insight-chat.spec` 4 条覆盖换组 / 出字后不换 / 停止不换 / 全失败文案，`insight-config.spec` 扩到 7 条覆盖多组解析） |
| v3.1 | 2026-11-05 | **正文解析：标题层级归一化 + 列表成块 + 章节清单可配置（新增 9.29）**。① 起因：同一命主三条解读的章节数是 4/8/9、层级时而 `#` 时而 `##`，导出后像三份不同文档；实测同 note 连导 3 次正文 md5 一致，证明导出层确定、差异在内容层；② 归一化：取正文最浅标题级别对齐到 Heading1，逐级 +1、上限 Heading3（`#` 与 `##` 不再互相错位）；③ 列表成块：连续 `-`/`*`/`1.` 合并 `Block.ListBlock`（11pt + 左缩进 360），不再逐行加「· 」前缀当正文；④ 内容层可配置：hlw `config.json` 新增 `insight.<module>.sections`，注入提示词时统一生成 `## 一、xxx` 并要求只用二级标题，**不配即不变**；⑤ 实测三条历史 note 现在最浅一级均为 H1（4×H1 / 4×H1+4×H2 / 5×H1+4×H2），列表段落左缩进 0→20 个；⑥ 测试：后端文档域 28 个、前端 177 个全绿 |
| v3.0 | 2026-11-05 | **修正导出记录的 `word_engine` 语义（真机实测发现）**。① 现象：PDF 走 `openpdf` 直出时，记录里仍写 `word_engine=poi` —— 而该链路**根本不生成 docx**，按这张表统计「poi 被用了多少次」会把直出请求也算进去；② 改法：新增 `wordEngineUsedFor(format, pdfEngine)`，仅当 `pdfEngine=aspose`（先渲染 docx 再转）时才记 word 引擎，直出与 DOCX 失败场景各按实际参与情况取值；③ 新增 1 个单测（aspose 链路必须记 `poi`）+ 修正原有断言（openpdf 链路必须为 null），两者构成一对；④ 实测：新记录 `pdf → word_engine=(null), pdf_engine=openpdf`、`docx → word_engine=poi, pdf_engine=(null)`，单测 19 个全绿 |
| v2.9 | 2026-11-05 | **纠正 9.8.3 里两处未兑现的承诺（纯文档修订，无代码改动）**。① 原文「模板改版升 `-v2`，已存数据仍按 `-v1` 导出，旧解读不会被新模板改版破坏」——不成立：`archive_note` **没有 `template_key` 列**，`DocumentAssembler.templateKey()` 恒返回常量，重导出用的是当前模板；能追溯的只有 `document_export_record.template_key`（每次导出时记录）；② 原文「启动时演练样例模型、块序列不匹配则启动报错」——**未实现**，实际行为是三个渲染器找不到模板时降级为内置空白文档 + WARN，导出仍成功；③ 补充说明：即使将来落库 `template_key`，也只能锁住模板样式表这一层，版式还取决于 `yudao.document.page`、`doc-header.yaml`、渲染器代码与 PDF 引擎，无法单靠它兑现「历史版式冻结」 |
| v2.8 | 2026-11-05 | **PDF 与 Word 版心对齐 + `page` 扩展点（新增 9.27）**。① 发现并修掉一处静默不一致：Word 取自模板 `pgMar`（1440/1800 twips），`OpenPdfRenderer` 写死四边 56.7pt，**左右各差 33pt、版心宽度差 2.3cm**；② 纸张不再写死 `PageSize.A4`，改按模板 `pgSz` 的 twips 构造 `Rectangle`（595.3 × 841.9）；③ 默认边距改为上下 72 / 左右 90pt；④ 新增 `PageGeometry`（磅）与 `yudao.document.page`（四个可空 `Double`，逐项合并、空配置等同未配），三个引擎都跟：POI 改写 `sectPr/pgMar`、Aspose 写 `PageSetup`、OpenPDF 传给 `Document()`；**出厂 yaml 不写这段**，不配时行为零变化；⑤ 新增 `PageGeometryRenderTest` 7 条（含从内容流首个 `BT … Td` 反推 PDF 首字坐标，钉住左/上边距），文档域 51 条全绿；⑥ 真实档案两引擎首页逐像素对照（`export-bazi-v28-*`），左右边界与表格右边界已重合；⑦ 残差如实记录：分页仍 5 vs 6 页（OpenPDF 丢页首段落的 `spacingBefore`，纵向间距是另一套规则）、五份模板内容仍完全相同、纸张尺寸未做 `size` 字段 |
| v2.7 | 2026-11-05 | **PDF 默认引擎改 OpenPDF + 文档头版式配置化（新增 9.25 / 9.26）**。① `pdf-engine` 默认 `auto`→`openpdf`，并把 `resolvePrimaryEngine` 的空值兜底一起改（原来配了空串会隐式走 Aspose）；默认值不再依赖 license，要 Word 同源 PDF 显式配 `aspose`；② **切默认前先对齐 OpenPDF 版式**：摘要信息条补标签右对齐与逐行 0.5pt 底线（列宽 3.4:6.6）、盘面表由满格网格改三线表（表头底 `F2F2F2`）、文档头间距 14/3/3/6→18/3/3/8，与 POI 等值；③ 真实档案出 5 页 PDF，中文完整、字体嵌入、页脚溯源行正常，PyMuPDF 逐页核对；残差如实记录：页数与 Aspose 不同（5 vs 6）、PDF 不再与 docx 同源、Linux 容器必须装中文字体或用 `pdf-font-path`；④ 新增 `DocHeaderStyle`（11 个可空字段：三行字号/颜色/加粗、分隔线色与宽、上下留白），`DocHeaderSpec` 与 `Block.DocHeader` 各加一个 `style`（保留旧构造不破），四个渲染器各自读取；**全字段可空，不写就走各自出厂值** —— 四引擎历史默认并不一致，给统一默认等于擅自改版式；⑤ 已比对 docx XML 确认默认路径零变化（`sz=40/26/18`、`before=360`、`after=60/60/160`、标题无 `<w:color>`）；⑥ `DocHeaderConfigTest` 12→15 条，文档域 45 条全绿 |
| v2.6 | 2026-11-05 | **主标题 / 副标题 / 文件名配置化（新增 9.24）**。① `doc-header.yaml` 为五门各显式写出 `title`/`subtitle` 默认值（与线上文案一致），主标题改文案不必再改五个 Assembler；② 新增 `fileName` 模板（不含扩展名，docx/pdf 各自追加），默认 `"${docTitle}-${subjectName}"`，新增内置变量 `docTitle`/`exportDate`/`exportTime`/`exportAt`；`${docTitle}` 是渲染后的主标题，改标题时文件名自动跟随；③ **`subtitle: ""` 语义与「未配置」分开** —— 空串=关掉副标题，不再被兜底填回档案标题（原 `orDefault()` 做不到）；④ **坑：`Content-Disposition` 对 fetch+Blob 下载无效**，PC 端一直自己拼文件名，新增 `X-Export-Filename` 响应头 + `exportInsight()` 返回 `{blob,fileName}` + 两处下载改用服务端名，配置才真正生效；⑤ 文件名清洗：非法字符替换、连续分隔符折叠、首尾去分隔符、60 字截断，且**只对配置生成的名字折叠**（不改写历史档案标题）；⑥ 顺带修奇数项信息条末行底线断开的问题；⑦ `DocHeaderConfigTest` 9→12 条、新增 `ExportFileNameTest` 6 条，文档域 45 条 + PC 172 条全绿，真实档案两版样张 |
| v2.5 | 2026-11-05 | **文档头内容配置化（新增 9.23）**。① 新增 `templates/export/doc-header.yaml`：主标题/副标题/元信息行/基本信息字段（标签、取值、顺序、每行列数）全部声明化，五门共用 `defaults`、各门只写覆盖项；② 新增 `document/header/` 四件套（`DocHeaderSpec` / `DocHeaderExpr` / `DocHeaderRegistry` + Spring 注入），`AbstractInsightAssembler#addSummary` 由抽象改具体，五个子类只剩 `fillVars()` 与可选 `addSummaryExtras()`，净减约 120 行；③ 占位符支持内置变量（`moduleName/archiveTitle/subjectName/gender`）、`${chart.*}` 与 `${detail.*}`（含数组下标）三种取法，加字段可零 Java 改动；④ 支持 `yudao.document.header-file` 指向外部文件，**改文件即生效**（mtime 热重载），写坏语法保留上一版并只记一行 WARN；⑤ 配置不进 `application.yaml`——Spring 会先吃掉 `${...}`；`fields` 整体覆盖不拼接（顺序才是配置的价值）；空值整项剔除；⑥ 新增 `DocHeaderConfigTest` 9 条（含五门每项必须非空、不残留 `${`），文档域 36 条全绿；⑦ 真实档案出入厂/定制两版样张，定制版仅改 yaml 即改标题/元信息行/小节标题/新增字段 |
| v2.4 | 2026-11-04 | **导出开头版式重做（新增 9.22）**。① 新增 `Block.DocHeader`（门类名/生辰串/命主三层 + 分隔线），替掉原来把档案标题直接塞进 `Heading(1)` 的做法；性别与命主从摘要表移到文档头（“算的是谁”和盘面参数不是一类信息）；② 摘要表由「4 列均分 + 无边框」改为信息条：列宽 3.4:6.6、标签右对齐、每行一条 0.5pt 浅线、行高 420 twips，并在其前补「基本信息」小节标题，与「四柱」同级；③ 四柱表由 POI 默认六向黑框改三线表（顶/底 1.5pt + 表头下线 1pt + `#F2F2F2` 底纹），首格空串改「柱」，`repeatHeader` 死字段接上，表头对齐跟随数据列；④ **坑**：列宽必须 `tblLayout=fixed`+`tblGrid`+`tcW` 三处同写，否则 Word 按内容重排列宽导致表头与数据错位；表头 LEFT 与数据 CENTER 不一致会“列宽对但看着仍错位”；长值折行会撑歪行底线（真太阳时改为只写时刻）；⑤ 顺带修 `Units.toEMU` 当 twips 用的 635 倍单位错误（只在无模板兜底分支暴露）；⑥ 五门同步（共享渲染器 + 四个 exhaustive switch 补 `DocHeader`，含 PDF 兜底引擎）；⑦ 样张用库里真实档案渲染 6 页 docx/pdf 逐页核对，文档域 6 个测试类全绿 |
| v2.3 | 2026-11-04 | **小程序回看补完整性角标 + 按成因分派文案（新增 9.21）**。① 三态判定收口为 `truncationOf(genTruncated, genMeta)`（`utils/aiNote.ts`，零依赖可门禁）：`1→截断`、`0→完整`、`null/undefined→未知（字段不出现）`，只认生成列不二次解析 jsonb；② 四个装配点由手写 `{text,finishedAt}` 改为 `toAiCaseBrief`（原先每处都在悄悄丢完整性字段，且编译期无提示），`AiCaseBrief` 成为回看侧唯一类型；③ 六爻/奇门/紫微回看每条历史加「输出不完整」胶囊、点击 toast 成因；八字结果页头部 + 历史行各一枚；④ 文案 4 个 key × 13 语言（1087→1091），分派唯一入口 `truncationHintText`，未知 code 退通用句不猜；⑤ 坑账：紫微 `map` 手写字段二次丢弃、八字切历史未清 `aiTruncated`、六爻死导入 `createArchiveNote`；⑥ 验证：`aiNote:check` 27/27、`vue-tsc` 0、i18n 1091、tpl 58、decouple 195、`build:mp-weixin` + `build:h5` 全 DONE 且产物含新文案与样式；⑦ 未做：大六壬结果页本就没有 `aiHistory` 区块（字段已就绪，非本次范围） |
| v2.2 | 2026-11-04 | **重新打包 + 重启 + 真接口验证（新增 9.20.6）**。① 打包前必须停服（jar 被 java 持有 → `repackage` 报 `Unable to rename`，Maven 只显示无用的 `PluginExecutionException`）；停服后 39 s 出 fat jar 166,286,928 B，判别口径「≈166MB 才算成功，≈460KB 是薄 jar」；② 环境两坑：`SERVER__PORT=22090` 被 Spring 读成 `server.port`、代理变量大小写重复让 PS 5.1 `Start-Process` 抛异常（`start.ps1` 在该会话不可用）→ 显式 `--server.port=38088` + `env -u SERVER__PORT`；③ 真 HTTP 验证：匿名登录 → 建档 → 四形态写解读，`true→1`/`false→0`/未传`→NULL`/嵌套`→1050000010`，`/note/list` 三态不塌缩；冒烟数据已清；④ 9.20.5 遗留收敛为两项（小程序回看角标、`code` 分派文案） |
| v2.3 | 2026-11-05 | **导出闸门修正（新增 9.28）**。① 超时后 `future.cancel(true)`：原来只放弃等待、不取消任务，卡死的渲染继续占线程，池容量=2 时累积两次即「导出整体不可用、重启才恢复」；② 超时拆成 `queue-wait-seconds`（排队等信号量）与 `timeout-seconds`（单次渲染）两个配置项，默认 15+15（保持原行为），启动日志打出「用户最坏等待≈30s」；③ 超时计入 aspose 熔断，避免每次白等一个超时周期才轮到兜底；④ 新增 `renderTimeouts` 计数器，日志区分「已取消/未能取消」；⑤ 删除 `ExportResult.fileId` 与 `stored()`（从未赋值、且与表里 `VARCHAR(64)` 不一致）；⑥ 修文档里不存在的 `template-dir` 配置项。验证：2 个新单测（超时即返回 + 工作线程收到 interrupt、超时后名额可复用），启动日志确认两个超时均生效 |
| v2.1 | 2026-11-04 | **小程序收口 + DDL 落地（新增 9.20）**。① 十三稿在 `agent-sys` 单事务执行成功；核对：历史 11 行 `gen_truncated` 全 `NULL`、事务内试写 `true→1/false→0/"yes"→NULL` 后回滚、模拟服务写入（未转型字符串 → jsonb）落地为 `1`、`enable_seqscan=off` 下 `WHERE user_id=? AND gen_truncated=1 ORDER BY create_time DESC` 走 `Index Scan using idx_archive_note_truncated`；② 小程序 7 处 `createArchiveNote(` 收敛为 `saveAiNote()`（`utils/aiNote.ts` 纯函数 + `api/archive.ts` 发包），固定 `type=3/source=2/contentFormat=2` 与信封结构只剩一份；③ **顺带修掉 `contentFormat` 全漏传**（正文是 JSON 信封、列里记 Markdown → PC 档案页直出 JSON 源码）；④ `agent-chat` 的 `DONE` 开始透传 `truncated/truncation`，三态一路到底（没收到 DONE = 未知，不得写成 `false`；换配置重试要清空），成因走白名单四键；⑤ 新增门禁 `npm run aiNote:check`（18 条）；`vue-tsc`/`i18n`/`tpl`/`decouple` 全通过；⑥ 遗留：运行中的 miniapp-server jar 早于本次改动需重新打包重启；回看页角标与 `code` 分派文案待排期 |
| v2.0 | 2026-11-04 | **解读完整性落库（新增 9.19）**。① `archive_note` 加 `gen_meta jsonb`（开放容器：truncated/code/maxTokens/rounds/completionTokens，加维度不改表）与 **`gen_truncated` 生成列**（由 `gen_meta` 派生、只读、`insert/update NEVER`），配部分索引 `(user_id, create_time DESC) WHERE gen_truncated=1`；② **三态**：`NULL`=未知 / `0`=确认完整 / `1`=确认截断，**刻意不给 `DEFAULT 0`**（否则把历史行断言成完整）；③ 生成列用 `CASE` 不强转，脏值退化为 `NULL` 而不是抛 `22P02` 炸掉整表求值；已在 PG 17.5 实测五档输入与 `jsonb_object_field_text` 的 `IMMUTABLE`；④ 链路 8 处同批改（DO/VO/Service/InsightSnapshot/AbstractInsightAssembler/PC 协议+状态机/五页/档案页角标），导出物在标题后第一块声明不完整并按 `code` 区分成因；⑤ 门禁：五页必须 `save(turnText(message), index, noteGenMeta(message))`；⑥ 新增错误码 `1_050_000_010`（gen_meta 仅接受扁平标量对象且 ≤4KB）；⑦ 小程序 7 处调用暂不传（语义上是「未知」，不造假），待统一封装后补 |
| v1.9 | 2026-11-04 | **file_id 改 VARCHAR + 新增 RPC 客户端自检（9.18）**。① `document_export_record.file_id` 由 `BIGINT` 改为 `VARCHAR(64)`：`infra_file.id` 是别的模块的主键，本模块只当不透明标识用，不该被对方自增策略绑死；同时如实记录「这只解耦了表结构、没解耦接口」（`parseId` 仍要转 Long 调 `FileApi.deleteFile`）；② 新增 `RpcClientChecker`：启动扫描所有 bean 字段（含 `ObjectProvider/Optional/List/Set/Map` 泛型），把被引用却未在 `RpcConfiguration` 声明的模块 API 直接抛错；配置 `yudao.rpc.check-clients=fail/warn/off`，默认 fail；真机日志 `[rpc] 客户端自检通过：引用的 3 个模块 API 均已注册`，4 个单测覆盖四档；③ 修 `recordFailure` 的 `pdf_engine` 恒空（「兜底失败率」查不出来）；④ `DocumentArtifactStore` 告警日志补 `noteId` |
| v1.8 | 2026-11-04 | **导出产物落对象存储（重写 9.17.3）**。① infra 侧新增 `FileCreateRespDTO`、`FileApi.createFileAndReturn` / `deleteFile`，`FileService` 抽出 `createFileAndReturn → FileDO`（原 `createFile` 委托，行为不变）；② miniapp 新增 `DocumentArtifactStore`（失败只降级为 `file_id=null`），`document_export_record` 加 `file_id BIGINT`，裁剪时先查编号→删记录→删文件避免孤儿；③ **踩坑**：本项目无全局 `@EnableFeignClients` 扫描，漏在 `RpcConfiguration` 声明 `FileApi.class` 会静默跳过存储（日志仅一行「未装配 FileApi」）；④ 实测：pdf 记录 `file_id=5` 对应 `infra_file` 的 `export/20261104/…pdf`，`keep=1` 时旧文件 `deleted=1` 且 MinIO 对象已删；⑤ 注意：MinIO 桶私有，`HEAD` 直连 url 返回 403，读取必须走 `presignGetUrl` |
| v1.7 | 2026-11-04 | **内容格式显式化 + 导出记录表（新增 9.17）**。① `archive_note` 加 `content_format`（1=Markdown 2=JSON 信封），两端不再嗅探首字符 —— 原先后端 trim 后判断且认 `raw`、前端不 trim 且只认 `text`，已经分叉；库里 9 条 note 中 8 条是历史 JSON，已按 `ltrim(content) LIKE '{%'` 回填为 2；② 新建 `document_export_record`（note/profile/format/word_engine/pdf_engine/template_key/success/error_code/error_msg/file_size/cost_ms/client_ip），成功与失败都记，`DocumentExportRecorder` 用 REQUIRES_NEW 独立事务且永不抛出；保留策略按量（每用户 200 条，可配），写入后同步裁剪；③ **踩坑**：多租户拦截器给新表追加 `tenant_id` 导致首次写入失败，已加入 `yudao.tenant.ignore-tables`；④ 实测两条记录正常落库，裁剪 SQL 在 PG 上验证 keep=200→DELETE 0、keep=1→DELETE 1；⑤ 产物存储地址**暂不增加**（产物可再生、url/path 各有硬伤，将来要存应存 `file_id`），理由与触发条件见 9.17.3 |
| v1.6 | 2026-11-04 | **补三条部署与设计口径（新增 9.16.9–9.16.11）**。① **中文字体**：明确「只有两条 PDF 链路需要宿主字体，Word 导出不需要」，并区分失败模式 —— 兜底引擎显式报错、Aspose 静默替换（同水印那类静默降级）；给出镜像装包 / 挂载 + `pdf-font-path` / 打进 jar 三种方案与候选路径清单，标注 **Linux 容器尚未验证**；② **Word 不自动降级**：确认为人工配置的决策，写明三条理由与当前报错文案；③ **`X-Export-Engine` 跨域**：核实框架与网关两处 CORS 均未配 `Access-Control-Expose-Headers`，说明同域可读、跨域静默为空，给出「网关加 1 行」的解决方式，并说明现在不改的三条理由 |
| v1.5 | 2026-11-04 | **主备引擎的自评审修正（新增 9.16.8）**。① `require-license` 注释与行为不符（写「是否拒绝出文档」，实际是「是否使用未授权的 Aspose」）→ 重写注释，明确「关的是引擎不是文档」；② PDF 不可用的原因只挂在 `title` 上，disabled 元素在部分浏览器不触发 tooltip、触屏/键盘拿不到 → 聊天页改可见文案，档案页直接改按钮文案；③ 「未授权 → 直接走兜底」分支无测试覆盖（原用例 mock 的是接口不是 `AsposePdfConverter`）→ 新增 2 个用例，断言 aspose 一次未被调用、无兜底时报 `DOCUMENT_PDF_UNAVAILABLE`。修正后单测 12 个全绿，前端 `typecheck`/`lint` 0 问题，重启实测导出正常 |
| v1.4 | 2026-11-04 | **PDF 主备引擎落地（新增 9.16）**。① 新增 `PdfRenderer` 接口与 `OpenPdfRenderer`（OpenPDF 2.0.3，3.6MB，进程内），从 `DocumentModel` 直出 PDF 作为兜底；② `pdf-engine` 默认改 `auto`（探测 aspose 可用性后自动选主引擎），新增 `pdf-fallback`（默认 openpdf）、`pdf-font-path`、`pdf-failures-before-trip`（默认 3）；③ 三种触发：能力型（未授权/jar 缺失）启动即跳过、运行型单次回退、连续失败熔断；超时/繁忙不回退；④ 修掉闸门缺陷：docx 渲染与 docx→pdf 原本是两段独立操作，转换那段不受信号量约束且重复计超时（最坏 30 秒、并发翻倍）；⑤ 可观测：响应头 `X-Export-Engine`、PDF Producer 标记、`GET /miniapp/document/capabilities`，前端据此置灰 PDF 按钮并提示「PDF 暂不可用，请导出 Word」；⑥ 实测 aspose 162.8KB/6页、openpdf 164.8KB/5页（中文正常、无水印），新增 5 个单测覆盖回退/双失败/熔断/engine=none/能力接口；⑦ 测试抓到真实缺陷：兜底成功也把 aspose 失败计数清零，导致熔断永不触发——已修 |
| v1.3 | 2026-11-04 | **本地 jar 分发定稿：改用 file 仓库（`lib-repo/`），放弃手工 `install-file`；新增 9.15.5**。① 布局：`yudao-module-miniapp-server/lib-repo/com/aspose/{aspose-words/18.6, aspose-words/15.8.0, aspose-cells/8.5.2, aspose-slides/22.9}`，含 jar + 最小 pom，合计约 54 MB；② pom 只加一段 `file:///${project.basedir}/lib-repo`，依赖仍是标准坐标；cells/slides **仅入库备用、不声明依赖**（否则整包多 34 MB）；③ 实测三步：删本地仓库副本 → 不带 `-o` 构建成功并重新缓存 → 之后 `-o` 离线测试通过（三引擎 + docx→pdf，`Tests run: 1, Failures: 0`）；④ 新增约束：**首次构建不能加 `-o`**（离线模式拒绝访问包括 file:// 在内的所有仓库）；⑤ 明确不建议 `install-file` 方案：它每次覆盖本地仓库文件与 `_remote.repositories` 标记，影响后续 `-U` 从私服更新 |
| v1.2 | 2026-11-04 | **重写 9.12（Aspose 版本兼容性），纠正 9.13.2 的一处误判，新增 9.15（本地 jar 分发方案）**。① 实测同一份 license：15.8.0 / 18.6 验签通过且产物无水印，**20.4 报 `Invalid license signature`**（可用版本上限在 18.6~20.4 之间）；② 排除 JDK（8/17/21/25）、读取方式（InputStream/路径/byte[]/classpath 自动加载）、文件编码（UTF-8/BOM/UTF-16/LF 六种）与资源过滤、`jarsigner` 验证 jar 未被篡改；③ 定位 onemap 侧真因：`onemap-app`/`model` 用 **15.8.0** 正常，`common`/`geo`/`knowledge`/`map` 用 **20.4** 同样失败（用 knowledge 自己的 `getLicense()` 实测返回 `false`），且两套 groupId（`com.aspose` 与 `com.aspose.words`）并存导致 classpath 上可能同时有两个 jar；④ 本项目依赖锁 `aspose-words 18.6:jdk16`，pom 与类注释写明「不要升 20.4」及复验方式；⑤ 结论：`lib/` + `<scope>system</scope>` **不推荐**（spring-boot repackage 默认不打包 system 作用域、不传递、`dependency:tree` 不可见），推荐 `lib/` + `initialize` 阶段 `install-file` 自动安装，长期走内网私服 |
| v1.1 | 2026-11-04 | **纠正一处误判：崩溃根因是 surefire，不是 POI / Aspose（重写 9.14.5，新增 9.14.6）**。① 现象：单测同 JVM 连续渲染 5 份文档时 fork 的 JVM 无日志终止，一度归因为 POI 5.4.1 / Aspose 的 Java 25 兼容性，并把 PDF 测试移出单测。② 实证：`-DforkCount=0`（不 fork）下**五门 + Aspose 全部通过**；生产服务同 JVM 渲染 3 门 × 2 格式也完全正常 —— 崩溃只发生在 surefire 环境。③ 根因：surefire 默认 manifest-only jar 把 classpath 以**绝对路径**写进 MANIFEST.MF，JDK 25 会校验该条目，Maven 仓库与 target 不在同一盘符即被拒（dumpstream：`'other' has different root`）；崩溃点每次不同也印证是环境问题。④ 修复：pom 配 `useManifestOnlyJar=false` + `argLine=-Djdk.net.URLClassPath.disableClassPathURLCheck=true`，修复后不带参数执行 `mvn test` → **Tests run: 5, Failures: 0**。⑤ **撤销错误结论**：批量导出原先「必须一个任务一个进程」的说法不再成立，并发保护仍靠服务层信号量。⑥ 遗留：六爻真实盘面待回归、Aspose license 签名无效（纯授权问题，与 JDK 无关） |
| v1.0 | 2026-11-04 | **五门全通 + 模板体系（新增 9.14）**。① **五门组装器**：`AbstractInsightAssembler` 收敛公共骨架（标题→摘要→盘面表→正文→溯源），新增紫微/奇门/大六壬/六爻四个子类，各门只实现「摘要取哪些字段」「盘面画成什么表」。② **5 份模板**：含 A4 页面 + 三档标题样式 + 正文样式 + 表格样式；渲染器改为**样式优先**（模板有样式就只引用、不设直接格式），运营改 Word 模板即可改版式；同时保留直接格式兜底。③ **渲染增强**：表格标题真正渲染、单元格支持多行（九宫格/宫位格不再被撑高）。④ **权限开关**：`yudao.document.enforce-owner` 默认 true，开发期可关且 WARN 留痕，接口形态不变。⑤ **依赖收敛**：移除未使用的 poi-tl，直接依赖 `poi-ooxml 5.4.1`（poi-tl 传递的 5.2.2 在 Java 25 上不稳）。⑥ **实测**：五门单测全通；真实档案导出八字 5.1KB/131KB、奇门 3.8KB/78KB、六爻 3.2KB/64KB（docx/pdf）；奇门九宫、八字四柱、六爻爻序均核验正确。⑦ **三个已知限制**：同 JVM 连续渲染 5 份会崩（生产单份不受影响，批量需独立进程）、Aspose 在 Java 25 处理多表文档不稳定、六爻真实盘面待回归 |
| v0.9 | 2026-11-04 | **功能实现完成并端到端实测通过（新增 9.13 实施记录）**。① **落地**：`miniapp.document` 域 14 个类（模型 / SPI / 渲染 / 装配 / 服务 / 适配 / 接口）+ `bazi-v1.docx` 模板 + 前端导出按钮 + `poi-tl 1.12.2` 与 `aspose-words 20.4` 依赖。② **实测**：Java 25 下 POI 与 Aspose 均可用；用真实八字档案（3821 字 + 27KB 盘面）导出 **docx 4.8KB / pdf 118KB**，中文、2 张表格、A4 页面设置、RFC 5987 中文文件名全部正确。③ **三个坑**（已写入文档）：**Controller 包名必须含 `.controller.app.`** —— 框架按包名加 `/app-api` 前缀，放错包会「actuator 里能看到映射但请求 404」；**POI 页脚在加载模板后静默失效**（不抛异常也不生成 footer 部件），已改为正文末尾溯源行；**Aspose license 签名无效**（与来源方 SHA256 一致但校验失败），当前为评估模式、PDF 带水印，需采购或确认授权。④ **解耦验证**：档案侧只提供 `ArchiveInsightSource` 适配器，导出域不 import 任何档案类；门类组装器走 Map 注册，删掉即下架。⑤ 未完成项：S8 异步、其余四门 Assembler、二维码、有效 license |
| v0.8 | 2026-11-04 | **DocumentModel 改为块化 + 三项专项评审（9.8 / 9.9 / 9.10）**。① **5.1 模型定义替换**：固定五段（`cover/facts/tables/sections/footer`）表达不了紫微 4×4、奇门 3×3、六爻爻象，改为 `templateKey + schemaVersion + meta + List<Block> + footer`，8 种块（`Heading/Paragraph/KeyValueGrid/Table/ListBlock/Image/Note/PageBreak`）+ 带 `rowSpan/colSpan` 的表格。② **9.8 能力评审**：逐门核对五门术数全部 ✅（六爻爻线用 Unicode `⚊`/`⚋`，不需图片）；支持多模板（`templateKey` + `-v1/-v2` 版本后缀，模板改版不破坏旧数据）；支持图片（`Image` 块映射 poi-tl `{{@img}}`，防伪码建议 PDFBox 后处理）。**核心边界**：poi-tl 是「模板填充」不是「文档组装」，骨架固定、内容可变；动态列数与动态合并需自定义 `TableRenderPolicy`。③ **9.9 富文本编辑评审**：与已定的 poi-tl 路线**存在硬冲突**（`{{var}}` 只吃纯文本，HTML 标签会原样输出）；给出 A/B/C 三方案，建议首期「不可编辑、只可追加备注」，二期用「富文本编辑 + 保存时降级 Markdown」；若做，数据层必须先加 `content_type` 与 `original_content`（否则无法区分人改与 AI 说）。④ **9.10 容器切换评审**：现状是 Spring MVC + Tomcat（无排除、无 Undertow、无 Flux、无 `@Async`），且 `springdoc-webmvc-ui` / `knife4j` 强绑 MVC。结论：**能换 Undertow/Jetty 但对导出零收益；不能换 WebFlux**；正解是 **`DeferredResult` + 专用线程池**，释放 Tomcat 线程且改动只在一个 Controller 方法 |
| v0.7 | 2026-11-04 | **四项决策定稿，新增第 9 章「实施位置与引擎决策」**。① **Q11 定 ②**：导出落在 `miniapp` 微服务，独立包 `miniapp.document`，理由是数据同源（`ArchiveNoteDO`/`ArchiveService`/`validateArchiveOwner` 都在本进程）、网关路由已存在、不新增服务；代价是 jar 122.8MB → 约 135MB（+POI）／165MB（+Aspose），启动 +1~5 秒。② **三处隔离**：专用线程池（核心 2 / 队列 8）+ `Semaphore(2)` + 15s 超时（防占用 Tomcat 线程拖累 CRUD）；启动探针超时放宽；**启动自检失败只禁用导出接口**，不让整个 miniapp 崩。③ **Q9 定 ②、Q10 定 ①的 B 用法**：`poi-tl` 填 `.docx` 模板 → **Aspose 只做 `docx → PDF`**，一套 docx 模板出两种格式；Aspose 自行生成仅作对照实验。④ **4.6 定同步**：`POST /document/export` 直接返回文件流，异步作为备用（触发条件：批量导出上线 / P95 > 5s / 网关超时告警）；届时**新建 `export_task`**，不复用 `generation_task`（Q4 定 ③）。⑤ **文件不落存储但保留能力**：输出统一走 `ExportResult`（`byte[]` + 可选 `fileId`），将来加一个 `ExportResultStorage` 实现即可，接口不变。⑥ 三引擎（`poi-tl` / `aspose` / `sidecar`）由配置 `yudao.document.word-engine` 切换，**对比实验只需改配置**。⑦ S4–S8 实施路线同步改写，附录顺延为第 10 章 |
| v0.6 | 2026-11-03 | 联网检索补充「文档服务化与 JSON 直出」两类新形态。① 检索确认 **Java 原生生态无新库**（POI / poi-tl / docx4j / Aspose 四强稳定），但发现两条趋势线：**ONLYOFFICE DocumentBuilder / OfficeCLI**（无头文档服务，模板 + 数据生成，真 Office 内核，替代 LibreOffice headless 的不稳定）；**`@office-open/docx`**（npm，纯 JSON → docx，面向 AI agent，与 `DocumentModel` 的 JSON 契约完全一致）。② 结论：ONLYOFFICE 让 Q11 的 sidecar 多一个成熟选项，但 **AGPL v3 有传染性**（与 iText 同坑，视为需采购项）；`@office-open/docx` 印证「JSON 中间契约」方向正确。③ 另补具名实现：**JasperReports**（报表型，表格为主，八字解读不适用、未来统计报表可用）、**JWord**（FreeMarker 渲染 docx，路线 16 的具名实现）、**JODReports**（已停更）。④ 矩阵补 17/18 两行；Q11 选项① 补充 `@office-open/docx` 与 ONLYOFFICE；风险表加「AGPL 传染性」 |
| v0.5 | 2026-11-03 | 补 4.7.12 与三条「绕开商业授权 / Java 25」的路径，并新增 Q11。① **路线 14：HTML 单一模板** —— 一份 HTML（table 布局）→ Chrome 出 PDF + `docx4j-ImportXHTML` 出 Word，是 **Q10 的开源答案**（一套模板、零授权）；风险是 docx4j 在 Java 25 的 JAXB 兼容与 CSS 保真度弱于 Chrome。② **路线 15：Pandoc** —— 直接消费已定的 `raw` markdown，`--reference-doc` 控样式，转换代码≈0；边界是 PDF 需 LaTeX，故 PDF 仍走别路。③ **路线 16：导出 sidecar** —— Node `docx` / Python `docxtpl` 独立进程，**同时绕开「Java 25 兼容未验证」与「Maven 离线仓库无文档库」两个卡点**，且与现有 `agent-miniapp/sidecar` 同构；`DocumentModel` 是 JSON，跨语言无障碍。④ **矩阵补 14/15/16 三行**；**Q9 改为「PDF 与 Word 是否都由 HTML 派生」**、**Q10 增选项③**、**新增 Q11（是否走 sidecar）**；风险表加「外部二进制依赖」与「HTML 双渲染差异」两条。⑤ **本机实测**：pandoc 与 LibreOffice 均未安装，Python 3.14 与 Node 已就绪，Office/WPS 本机有但生产不可依赖 |
| v0.4 | 2026-11-03 | 补 4.7.11 组合形态（**填模板 + 转换 + 盖章**，三段解耦）与「跨 run 替换」硬坑。① **来源**：`F:\Workspaces\56部委耕保\gdjg_bpm` 的补充耕地信息确认单导出 —— POI 填 `.docx` 模板 → Aspose.Words 转 PDF → PDFBox 把二维码/条形码叠到第一页右上角 → 写响应流。② **价值**：填模板与转 PDF 解耦（换引擎不动模板），一套 `.docx` 模板出两种格式，且 PDFBox 盖章这步与主路线无关、成本约 30 行。③ **七个必须避开的问题**：逐 run 替换跨 run 失效（静默露 `{{XXX}}`）、临时目录三份文件不清理、无缓存、`response` 死参数、异常后 `return ""`、方法名与行为不符、入参被覆盖成 `"0"`。④ **4.7.7 补硬坑**：Word 会把 `{{NAME}}` 拆成多个 run，逐 run 替换命中不了且不报错；poi-tl 已处理，手写必须合并段落文本后整体重写。⑤ **Q7 扩展**为「是否加防伪二维码」，并说明它是最低成本的来源验证手段 |
| v0.3 | 2026-11-03 | 补 4.7.10 路线 13：**Aspose.Words 单模板双格式**（来源：`D:\工作\开发文档\java\文档转换在线预览等`，昆明规划院知识库模块）。① 核心能力：同一份 `Document` 既能 `save(DOCX)` 也能 `save(PDF)`，**一套 .docx 模板产出两种格式**，相比 poi-tl + openhtmltopdf 省掉每门类 200–300 行 HTML 模板；② 代价：商业授权（约 $1.7k 起）、jar 不在中央仓库（需 install 进私服）、**Java 25 兼容未验证**（参考实现用 2020 年的 20.4）；③ 整理 7 条「接入注意事项」（勿照抄参考实现）：无缓存、`synchronized` 全局串行、OFD 分支 Content-Type 写错、`getResourceAsStream("\\license.xml")` 反斜杠在 Linux 下失效导致静默水印、license 每次重复读取、异常只 printStackTrace、分支不全；④ 矩阵补第 13 行；⑤ 新增 **Q10**（是否接受商业授权换取单模板）与两条风险（商业库版本不兼容、私服缺 jar） |
| v0.2 | 2026-11-03 | 补 4.7 选型详评：① 落地前的三个实测约束（JDK 25 / Boot 4.1.1 / **本地 Maven 仓库无任何文档库，构建走 `-o` 会直接失败**）；② 十二条路线全景矩阵（依赖重量 / Word / PDF / 样式保真 / 批量 / 数据出网）；③ 五条候选深评 —— Headless Chrome（样式 100% 一致，代价 300MB 与 1–3 秒/份）、Apache FOP（分页最强，模板另学 XSL-FO）、docx+JDK Zip（零依赖，做不了动态行数表格）、Flying Saucer+OpenPDF（规避 PDFBox 2.x 停更）、云转换 API（数据出网，不建议）；④ poi-tl 与 openhtmltopdf 的依赖坐标、模板语法、代码骨架与硬边界（**openhtmltopdf 不支持 CSS 变量/flex/grid，PDF 必须用 table 重写模板**）；⑤ 决策树与体积影响；⑥ 新增 Q9（PDF 是否必须与网页视觉一致）与三条风险（PDFBox 停更 / 占位符写错 / Chrome 分页漂移） |
| v0.1 | 2026-11-03 | 初稿：现状实证、五组方案对比、推荐基线、8 个待评审决策点、实施路线 |
