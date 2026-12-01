---
title: MingfeiQ [[品牌]]规范
subtitle: MingfeiQ 在 PPT、HTML 和 PDF 里使用的颜色、字体、标志、版式和文案规则
kicker: 品牌规范 v1.2
author: MingfeiQ
date: 2026.12
footer: 品牌规范 v1.2
---

# 品牌核心

<p class="lead">MingfeiQ 是一个技术与 AI 咨询的个人品牌。这份规范定它在 PPT、HTML 和 PDF 里的颜色、字体、标志和版式。主色是偏青的墨绿 {{color.brand.primary}}，叫“松烟”。</p>

## 用色比例

每页的面积大致按 **70 / 20 / 10** 分配：70% 中性色（背景、留白），20% 深色（文字、深色页），10% 品牌色（强调）。

> **规则** 一页上用品牌色强调的地方不超过 3 处，例如一个关键词、一个关键数字和一个图形。

# 标志

<p class="lead">标志由图形标和文字标组成。图形标是一个方块，右下角沿 45° 切掉一个三角形，三角形向右下方移开。文字标用 Space Grotesk Bold，字母 Q 用品牌色。</p>

<div class="logo-panel">
<div class="bg-light"><img src="logo/logo.svg" alt="标准组合"></div>
<div class="bg-dark"><img src="logo/logo-on-dark.svg" alt="深色组合"></div>
<div class="bg-brand"><img src="logo/logo-white.svg" alt="反白组合"></div>
<div class="tall bg-white"><img src="logo/mark.svg" alt="图形标"></div>
</div>

## 版本与文件

| 版本 | 文件 | 用途 |
|---|---|---|
| 标准组合 | `logo/logo.svg` | 浅色背景，默认首选 |
| 深色组合 | `logo/logo-on-dark.svg` | 深色背景（{{color.dark.bg}} 等） |
| 反白组合 | `logo/logo-white.svg` | 品牌色或照片背景 |
| 单色组合 | `logo/logo-black.svg` | 黑白打印、传真、印章 |
| 图形标 | `logo/mark.svg` | 小尺寸、角标、水印 |
| 头像 | `logo/png/avatar*.png` | 社交媒体头像、favicon |

## 使用规则

- **安全距离**：四周留白不小于图形标高度的 50%。
- **最小尺寸**：组合标志屏幕上高度不小于 16 px，印刷不小于 5 mm；更小时只用图形标。
- **文字标里的 Q** 始终是品牌色（或与整体同色的单色版），不单独换色。

<div class="dont">
<div class="stretch"><img src="logo/logo.svg" alt="拉伸后的标志"><span>✕ 拉伸变形</span></div>
<div class="rotate"><img src="logo/logo.svg" alt="旋转后的标志"><span>✕ 旋转</span></div>
<div class="low"><img src="logo/logo.svg" alt="低对比背景上的标志"><span>✕ 低对比背景</span></div>
<div class="shadow"><img src="logo/logo.svg" alt="加了阴影的标志"><span>✕ 加阴影特效</span></div>
</div>

# 色彩

<p class="lead">品牌色 4 个，浅色和深色中性色各 5 个，主色色阶 10 级，图表色 6 个。下面的色值都在构建时从 tokens.json 读取。</p>

## 品牌色

<div class="swatches">
<div style="--c:{{var:color.brand.primary}}"><b>松烟 Primary</b><code>{{color.brand.primary}}</code><span>标志、标题强调、关键数据、章节页、小号彩色文字（{{contrast:color.brand.primary|#FFFFFF}}:1）</span></div>
<div style="--c:{{var:color.dark.primary}}"><b>亮松烟 Dark Primary</b><code>{{color.dark.primary}}</code><span>深色背景上的品牌色（{{contrast:color.dark.primary|color.dark.bg}}:1）</span></div>
<div style="--c:{{var:color.brand.secondary}}"><b>灰绿 Secondary</b><code>{{color.brand.secondary}}</code><span>第二数据系列、辅助图形，仅用于图形</span></div>
<div style="--c:{{var:color.brand.accent}}"><b>暗金 Accent</b><code>{{color.brand.accent}}</code><span>点缀线条、关键洞察标记，仅用于图形</span></div>
</div>

## 浅色和深色中性色

<div class="swatches compact" style="--cols:5">
<div style="--c:{{var:color.light.bg}}"><b>bg</b><code>{{color.light.bg}}</code></div>
<div style="--c:{{var:color.light.surface}}"><b>surface</b><code>{{color.light.surface}}</code></div>
<div style="--c:{{var:color.light.border}}"><b>border</b><code>{{color.light.border}}</code></div>
<div style="--c:{{var:color.light.muted}}"><b>muted</b><code>{{color.light.muted}}</code></div>
<div style="--c:{{var:color.light.fg}}"><b>fg</b><code>{{color.light.fg}}</code></div>
<div style="--c:{{var:color.dark.bg}}"><b>bg</b><code>{{color.dark.bg}}</code></div>
<div style="--c:{{var:color.dark.surface}}"><b>surface</b><code>{{color.dark.surface}}</code></div>
<div style="--c:{{var:color.dark.border}}"><b>border</b><code>{{color.dark.border}}</code></div>
<div style="--c:{{var:color.dark.muted}}"><b>muted</b><code>{{color.dark.muted}}</code></div>
<div style="--c:{{var:color.dark.fg}}"><b>fg</b><code>{{color.dark.fg}}</code></div>
</div>

深色模式下品牌色提亮为 `{{color.dark.primary}}`（在 {{color.dark.bg}} 上对比度 {{contrast:color.dark.primary|color.dark.bg}}:1），其余品牌色不变。

## 主色色阶

<div class="swatches compact" style="--cols:10">
<div style="--c:{{var:color.primary-scale.50}}"><b>50</b></div><div style="--c:{{var:color.primary-scale.100}}"><b>100</b></div><div style="--c:{{var:color.primary-scale.200}}"><b>200</b></div><div style="--c:{{var:color.primary-scale.300}}"><b>300</b></div><div style="--c:{{var:color.primary-scale.400}}"><b>400</b></div><div style="--c:{{var:color.primary-scale.500}}"><b>500</b></div><div style="--c:{{var:color.primary-scale.600}}"><b>600</b></div><div style="--c:{{var:color.primary-scale.700}}"><b>700</b></div><div style="--c:{{var:color.primary-scale.800}}"><b>800</b></div><div style="--c:{{var:color.primary-scale.900}}"><b>900</b></div>
</div>

50 至 100 用于表头、提示框底色；200 用于图表中的非重点柱；300 至 400 用于深色背景上的辅助元素；700 至 900 慎用。

## 图表色序

<div class="swatches compact" style="--cols:6">
<div style="--c:{{var:color.chart.0}}"><b>1</b><code>{{color.chart.0}}</code></div><div style="--c:{{var:color.chart.1}}"><b>2</b><code>{{color.chart.1}}</code></div><div style="--c:{{var:color.chart.2}}"><b>3</b><code>{{color.chart.2}}</code></div><div style="--c:{{var:color.chart.3}}"><b>4</b><code>{{color.chart.3}}</code></div><div style="--c:{{var:color.chart.4}}"><b>5</b><code>{{color.chart.4}}</code></div><div style="--c:{{var:color.chart.5}}"><b>6</b><code>{{color.chart.5}}</code></div>
</div>

- 所有图表都按 [shadcn/ui Chart](https://ui.shadcn.com/charts) 的官方图表块（基于 Recharts）绘制：图表放在 shadcn 的 Card 里，顶部写图表名和说明，底部写数据来源。支持柱状、折线、面积、环形、雷达五种。HTML 里可以交互，PDF 里是矢量图，PPT 里是同一张图表的高清图片。
- 多系列按 1→6 顺序取色，超过 6 个系列请合并为“其他”。
- 单系列图表用 **色阶 200 打底 + 主色高亮关键项**，让读者一眼看到结论。
- 网格线用 border 色，坐标文字用 muted 色；图下方注明“来源：…”。
- **图卡标题写结论**：写“松烟对白底的对比度最高”，不写“图表色对比度”。说明行写范围和单位。

## 对比度规则

| 组合 | 对比度 | 允许用法 |
|---|---:|---|
| fg {{color.light.fg}} / bg {{color.light.bg}} | {{contrast:color.light.fg|color.light.bg}} | 所有文字 |
| muted {{color.light.muted}} / bg | {{contrast:color.light.muted|color.light.bg}} | 次要文字、注释 |
| 松烟 {{color.brand.primary}} / 白 | {{contrast:color.brand.primary|#FFFFFF}} | 标题、强调、小号彩色文字、链接 |
| 白 / 松烟 {{color.brand.primary}} | {{contrast:#FFFFFF|color.brand.primary}} | 章节页、品牌色块上的文字 |
| 亮松烟 {{color.dark.primary}} / 深色 bg | {{contrast:color.dark.primary|color.dark.bg}} | 深色页面上的强调、大数字 |
| 灰绿 {{color.brand.secondary}} / 白 | {{contrast:color.brand.secondary|#FFFFFF}} | 只用于图形，不用于文字 |
| 暗金 {{color.brand.accent}} / 白 | {{contrast:color.brand.accent|#FFFFFF}} | 只用于图形，不用于文字 |

# 字体

<p class="lead">三套开源字体（SIL OFL，可免费商用、可嵌入文档），中文统一使用思源黑体。</p>

| 角色 | 西文 | 中文 | 用途 |
|---|---|---|---|
| 标题 Display | Space Grotesk Bold | 思源黑体 Bold | 封面、标题、大数字 |
| 正文 Body | Inter Regular / SemiBold | 思源黑体 Regular / Medium | 正文、表格、说明 |
| 等宽 Mono | JetBrains Mono Regular / Medium | 思源黑体 | 代码和命令，以及标记位置和数量的数字：章节号、图号、页码、日期、表格里的数值列 |

大数字（数据条、大数字页）仍用标题字体；等宽字只排编号和表格里的数字，不排正文里的数字。

## 字号层级

| 层级 | PPT（pt） | PDF A4（pt） | 行高 |
|---|---:|---:|---:|
| 封面 Display | 54 | 34 | 1.1 |
| 标题 Title / H1 | 36 | 20 | 1.15 至 1.3 |
| 小标题 Heading / H2 | 24 | 14 | 1.25 至 1.4 |
| 正文 Body | 18 | 10.5 | 1.5 至 1.75 |
| 注释 Caption | 12 | 8 | 1.4 至 1.5 |
| 眉题 Kicker（可选） | 14 | 9 | 1.2 |
| 大数字 Stat | 72 至 140 | 22 | 1.0 |

## 中文排版

- 中文与英文、数字之间加半角空格：“提升 38%”、“使用 AI 工具”。
- 使用全角中文标点；数字、单位、英文用半角。
- 正文两端对齐，每行约 38 个汉字；段间距约 0.3 行。
- 强调用 **加粗** 或品牌色，不用下划线、斜体（中文没有真正的斜体）。

# 图卡与封面图形

<p class="lead">页面本身只用中性色和少量品牌色，颜色集中在图表、配图和封面图形上。所有图都放在同一种卡片里，封面图形由标志的切角方块生成。</p>

## 图卡和图号

- 图表和图片用同一种卡片：surface 底色、border 描边、圆角，卡片底部写图号和说明。
- 报告里的图按出现顺序自动编号“图 1”“图 2”，图号用等宽字，后面接来源或说明，正文可以写“见图 2”。
- 单独成行的图片写成 `![说明](图片.png)`，方括号里的文字既是图注也是 alt 文本，只写纯文本。没有说明的图片会让构建停止；图片后面要空一行，紧跟文字也会停止。连续几行各放一张图，每张都是单独的图。
- 截图和照片保持原样，不加滤镜、阴影或装饰边框。

## 封面图形

报告封面的下方和演示稿封面的右侧，是由 `scripts/motif.py` 生成的图形，不需要手画或另找图片。

- **组成**：两到三块面板。一块是方格纸加一个大的切角方块，一块是品牌色平涂加一个白色切角方块，一块是一排小切角方块，其中一个用暗金。
- **颜色**：只用主色色阶、灰绿、暗金和图表蓝，暗金每张最多一处。
- **由标题决定**：同一个标题每次生成的图形一样，换标题就换图形，不需要额外设置。
- **不用的东西**：照片、渐变、3D 渲染、AI 生成图，都不能作为封面或装饰图。

# 版式

<p class="lead">PPT 和 HTML 演示稿共用一套 16:9 网格，PDF 报告用 A4。</p>

## PPT（16:9，13.33 × 7.5 英寸）

- 左右边距 0.75 in，顶部 0.6 in，底部 0.5 in；12 栏网格，栏间距 0.25 in。
- 固定元素：左上角标志，右上角页码 `03 / 12`，右下角演示标题。页码用等宽字，标题用正文字体，都用次要文字色。
- 封面右侧的面板是封面图形，见“图卡与封面图形”。
- 节奏：深色封面 → 浅色内容页 → 墨绿章节页 → 深色重点页（大数字）→ 深色结尾页。
- 每页结构：标题（一句话结论）→ 内容区。用 `[[…]]` 给一个词上色只用在封面标题，内容页的标题整句同色。眉题可选，一份演示里最多用两三次。

可用的页面类型：封面、目录、章节、要点、卡片（2 至 4 列）、图表、表格、大数字、引言、结尾。

## PDF（A4）

- 页边距：上 24 mm、下 20 mm、左右 22 mm。
- 页眉：标志和文档类型；页脚：文档标题和页码 `2 / 8`。
- 每个一级标题新起一页，自动编号 `01`。
- 组件：导语、数据条、提示框（引用块）、图表、图片、表格、代码块。

## 网页版报告

- 正文栏宽 680 px，正文直接放在页面底色上；图表和图片的卡片加宽到 880 px，和封面同宽。
- 目录可选：front matter 写 `toc: true` 时，宽屏左侧显示编号目录，滚动时标出当前一节；默认不显示，PDF 里也没有。

# 文案

文案要让读者一眼看出这份文档讲的是什么，凭什么可信。下面这些规则来自 taste-skill 的文案规范，`mq.py` 构建前会用 `copy_lint.py` 检查一遍，出现 FAIL 就停止构建。

## 写法

- **标题写结论或名称**（图卡标题也一样），里面要有具体的名词或数字，例如“松烟对白底的对比度是 {{contrast:color.brand.primary|#FFFFFF}}:1”。不写“三阶段方法，6 个月见效”这种两段式口号。
- **数字必须有来源**，写进句子里并带单位。没有来源的百分比、客户数、案例和引言一律不写。
- **不加“示例数据”“仅供参考”之类的标注。** 没有真实数据，就不放这张图表或这个数字。
- **用事实代替形容词。** 不写“专业”“高效”“用心”，改写成它们指向的具体事实。
- **结尾页不写口号**，放联系方式或下一步。
- **只写真实的联系方式。** 网址、邮箱、电话没有确定之前就不写。

## 每份文档的用量上限

| 写法 | 上限 | 例子 |
|---|---:|---|
| 两段式标题 | 1 | “瓶颈不在模型，而在数据与组织” |
| “不是……而是……”“而非”这类对比句 | 2 | “重点不是工具，而是流程” |
| 冒号揭晓式标题 | 1 | “节省来自哪里：客服问答” |
| 眉题 | 2 至 3 | 标题上方的小标签 |
| 数据条 | 只放算出来或有来源的数字 | 本规范的对比度 |

## 禁用词

`赋能` `抓手` `闭环` `底层逻辑` `打通` `全链路` `一站式` `无缝` `极致` `颠覆` `革命性` `重塑` `引领` `助力` `赛道` `沉淀` `心智` `护城河` `降本增效`，以及“在当今……时代”“随着……的快速发展”“让……成为可能”这类开头。完整列表见 `scripts/copy_lint.py`。

# 工具与文件

颜色、字体和 PPT 字号都定义在 `tokens/tokens.json`；`tokens.css`、标志、示例和配色变体由脚本从它生成。本规范里的色值和对比度也从这里读取。`templates/` 下的 HTML 和 PDF 样式表是手写的，改字号或版式时要同步修改。

每份内容只写一次：演示稿输出 **PPT、HTML、PDF**，报告输出 **HTML 和 PDF**（需要 PPT 时另写一份演示稿）。

| 内容 | 写法 | 输出 |
|---|---|---|
| 演示 / 提案 | JSON 页面描述（参考 `templates/deck/example-deck.json`） | `mq.py deck`，生成 .pptx、.html 和 .pdf |
| 报告 / 文档 | Markdown（参考 `templates/report/example-report.md`） | `mq.py report`，生成 .html 和 .pdf |
| 图表 | 在 JSON 或 Markdown 的 ```` ```chart ```` 里写图表描述 | shadcn 图表，三种格式共用 |
| 网页组件 | 引用 `tokens/tokens.css`，使用 `--mq-*` 变量 | |
| 头像 / 图标 | `logo/png/` 下的 PNG | |

HTML 是单个文件，CSS、JS、标志和西文字体都内嵌在里面，可以直接发给别人。

字体文件在 `fonts/`（西文）。中文字体请安装 [思源黑体 Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC)。
