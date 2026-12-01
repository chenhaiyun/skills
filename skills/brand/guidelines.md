---
title: MingfeiQ [[品牌]]规范
subtitle: MingfeiQ 在 PPT、HTML 和 PDF 里使用的颜色、字体、标志、版式和文案规则
kicker: 品牌规范 v1.3
author: MingfeiQ
date: 2026.12
footer: 品牌规范 v1.3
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

50 至 100 用于表头、提示框底色；200 用于图表中的非重点柱；300 用于图形里的次要元素和分组线；400 用于深色背景上的辅助元素；700 至 900 慎用。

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

# 插画与配图

<p class="lead">页面本身只用中性色和少量品牌色，颜色集中在图表、配图和封面图形上。图分两种：插画只点题，正文里不放；正文配图都要有内容，每类图有固定的做法。所有图都放在同一种卡片里。</p>

## 图卡和图号

- 图表和图片用同一种卡片：surface 底色、border 描边、圆角，卡片底部写图号和说明。
- 报告里的图按出现顺序自动编号“图 1”“图 2”，图号用等宽字，后面接来源或说明，正文可以写“见图 2”。
- 单独成行的图片写成 `![说明](图片.png)`，方括号里的文字既是图注也是 alt 文本，只写纯文本。没有说明的图片会让构建停止；图片后面要空一行，紧跟文字也会停止。连续几行各放一张图，每张都是单独的图。
- 位图最多按像素宽度的一半显示，最宽到卡片宽：1680 px 宽的 2 倍图铺满卡片，800 px 宽的图显示成 400 px，不会被放大发糊。SVG 按它自己的 width 显示，比卡片宽时缩到卡片宽。
- SVG 里的文字直接写品牌字体的名字（`font-family` 用正文或等宽字体栈），网页和 PDF 都会把用到的字体子集嵌进图里，没装这些字体的机器上也一样。

## 封面图形

报告封面的下方和演示稿封面的右侧，是由 `scripts/motif.py` 生成的图形，不需要手画或另找图片。

- **组成**：两到三块面板。一块是方格纸加一个大的切角方块，一块是品牌色平涂加一个白色切角方块，一块是一片小切角方块，其中一个用暗金。
- **颜色**：只用主色色阶、灰绿、暗金、图表蓝和白色，深色封面的底色和格线换成深色中性色；暗金每张最多一处。
- **由标题决定**：同一个标题每次生成的图形一样，换标题就换图形，不需要额外设置。

## 插画

插画只点题，不承载数据，用在这套工具以外需要配图的地方：文章和网页的头图、社交媒体的分享图、其他平台上的封面。报告和演示稿的封面用上面自动生成的封面图形；正文里不放装饰插画，正文的图都要有内容。

![三张插画样板：钥匙讲权限，尺子讲评测，漏斗讲筛选](templates/figures/illustrations.svg)

| 项目 | 规则 |
|---|---|
| 构成 | 两到三块面板，每块只用一种材料：方格纸、平涂色块、小切角方块阵列。面板沿长边切分，不叠放、不倾斜。 |
| 隐喻物件 | 一张最多一个，用平涂几何形画，不描边、不加阴影，填主色或白色。物件和主题一一对应，例如锁对应安全、钥匙对应权限、尺子对应评测、漏斗对应筛选。 |
| 颜色 | 只用主色色阶、灰绿、图表蓝、暗金和白色；暗金每张最多一处。没有渐变，也没有半透明叠色。 |
| 方格纸 | 格距是短边的 1/9，线宽是格距的 1/40，线色是色阶 200，和封面图形一样。 |
| 方图和横图 | 方图 1280 × 1280，横图 2000 × 1125，分别构图，不从一张裁出另一张（见下面的 `illus-key.svg` 和 `illus-key-wide.svg`）。 |
| 不用的东西 | 照片拼贴、渐变和发光、3D 渲染、AI 生成图、图库人物和握手、机器人、大脑、电路板光效、地球、火箭、emoji 和卡通图标。 |

![同一把钥匙按 16:9 重新构图，多了一块小方块面板，不是从方图裁出来的](templates/figures/illus-key-wide.svg)

画插画时从样板 `templates/figures/illus-*.svg` 改起，保留面板和方格纸，只换物件。

## 正文配图的通用规则

- **说明写结论**：一到两句，60 字以内，写读者该看到什么，例如“迁移后 p99 延迟从 120 ms 降到 35 ms”，不写“延迟对比”。数据图在说明后写“来源：…”。
- **图里不写标题**：图表卡片顶部、图片卡片底部的说明已经是标题，图里再写一遍就有两个标题。
- **尺寸**：SVG 的 viewBox 宽约 760，文字不小于 12；高度不超过宽度的 2/3，太高的图拆成两张，或只截要看的一段。
- **底色**：透明，或者用 surface 色，让图直接落在卡片上。
- **颜色**：系列按图表色序取色；单系列用色阶 200 打底、主色标出重点；用深浅表示大小时只用主色色阶 50 到 500。颜色之间的对比度大多不到 3:1（见下面的热力图），所以系列要靠位置和直接标注区分，不能只靠颜色。
- **文字**：坐标和数据标签用正文字体，和 shadcn 图表一致；代码、命令、文件名、服务名，以及像表格那样成列对照的数字（差值列、热力图格内的数值、色阶编号）用等宽字。系列名直接写在线尾或点旁，少用图例。
- **图表和摘录分开放**：一张图里既有图表又有对话或日志摘录时，拆成两部分：图表做成一张图，摘录用引用块放在图后面。
- **能写成文字的不做成图**：对话、代码、表格写成文字，能搜索、能复制，PDF 里也清楚。

## 正文配图的类型

正文配图分四大类：数据图表、图解、文字、图像。下面四张表每种图一行，写清什么时候用、用什么做、要点。这些类型来自对 Anthropic Research 889 张正文配图的逐张归类，其中数据图表约占六成。

### 数据图表

| 类型 | 什么时候用 | 用什么做 | 要点 |
|---|---|---|---|
| 柱状、条形 | 比较几个类别的数值 | `chart`：`bar` `hbar` `stacked` | 类别名长或超过 6 个用条形；类别没有先后顺序就按数值排序；直接标数值；堆叠最多 4 段。 |
| 折线、面积 | 数值随时间变化 | `chart`：`line` `area` | 时间放横轴；最多 4 条线；关键日期用竖直虚线加一句标注；面积图只画累计量。 |
| 环形 | 2 到 5 个部分占整体 | `chart`：`pie` | 超过 5 个部分改用条形图。 |
| 雷达 | 同一对象在 5 到 8 个维度上的轮廓 | `chart`：`radar` | 最多 2 个系列。 |
| 散点 | 两个数值之间的关系 | SVG，从 `scatter.svg` 改 | 点半径 5，白色 1.5 描边；重点点用主色，其余用色阶 300；只给重点点和极值点写标签，最多 8 个；阈值线或趋势线用 1 px 虚线加文字。 |
| 点图、哑铃图 | 同一类别的两个值对比，比如前后、两组 | SVG，从 `dumbbell.svg` 改 | 两端圆点半径 6，按图表色序 1、2，在第一行两端直接写它们代表什么，不用图例；连线 3 px，色阶 200；右侧一列写差值，用等宽字。 |
| 分布 | 看一组数值的离散程度，用直方图或箱线图 | SVG | 箱体填色阶 100、描边色阶 400，中位线 2 px 主色；叠加原始点时点半径 2，用色阶 300。 |
| 热力图 | 两组类别交叉的数值 | SVG，从 `heatmap.svg` 改 | 只用主色色阶 50 到 500，分 5 到 6 档，按格内显示的数值分档；格内写数值，色阶 400 以上的格子用白字；格间留 2 px 缝；行和列都写编号，不只靠色块。 |
| 地图 | 按地区比较 | SVG | 用等大方块拼的瓦片地图，不画真实地形；主色色阶分 4 档；图例写清每档的区间。 |
| 树图、桑基 | 很多部分占整体，或从一组类别流到另一组 | SVG | 少用。树图在部分超过 5 个时代替环形；桑基的流带用色阶 200，要讲的那条用主色。 |

![主色色阶从 400 起对白底超过 4.5:1，可以写字；300 及更浅的只能用于图形。来源：按 tokens.json 计算](templates/figures/scatter.svg)

![松烟在浅色底上是 {{contrast:color.chart.0|color.light.bg}}:1，在深色底上只有 {{contrast:color.chart.0|color.dark.bg}}:1，深色页面要改用亮松烟。来源：按 tokens.json 计算](templates/figures/dumbbell.svg)

![图表色两两之间的对比度大多不到 3:1，系列要靠位置和标注区分。来源：按 tokens.json 计算](templates/figures/heatmap.svg)

### 图解

| 类型 | 什么时候用 | 用什么做 | 要点 |
|---|---|---|---|
| 流程图 | 有先后顺序的步骤 | SVG，从 `flow.svg` 改 | 只走一个方向，从左到右或从上到下；最多 12 个节点；按下面的数值表画。 |
| 架构图 | 系统由哪些部分组成、怎么连接 | SVG，从 `arch.svg` 改 | 边界（账号、网络、文件夹）用虚线框，组件用实线节点；连线上的协议和文件名用等宽字。AWS 架构图用 AWS 官方图标，其余元素按数值表。 |
| 时间线 | 里程碑和计划 | SVG | 横向 1 px 时间轴，年份用等宽字；里程碑是半径 6 的主色圆点，用竖线标出“今天”；已发生的用实线，计划用虚线，图注写明虚线是计划。 |
| 层级图 | 分类、组织结构 | SVG | 从左到右展开，最多 3 层，节点和流程图一样。 |
| 概念示意图 | 解释一个机制，图表和流程图都不合适时 | SVG | 用几何形和少量文字讲一件事；颜色按插画的规则，文字标注用 12 号 muted 色；不画写实图标和人物。 |

![mq.py report 先检查文案，写出网页后在浏览器里检查溢出，再打印 PDF](templates/figures/flow.svg)

![构建读工作文件夹里的文档和图片，用 skill 里的样式和图表包，写到 -o 指定的文件夹](templates/figures/arch.svg)

| 元素 | 数值 |
|---|---|
| 节点 | 圆角 8，填色阶 50，1 px border 色描边；名称用正文字体 14 号 Medium，下面的命令或文件名用等宽字 12 号、muted 色。 |
| 重点节点 | 主色填充，名称白字、副行色阶 100，每张最多 1 个；它的编号圆点用暗金、数字用 fg 色（白字压暗金只有 {{contrast:#FFFFFF|color.brand.accent}}:1），算作这张图唯一的暗金。 |
| 分组和边界 | 1 px 虚线框，色阶 300，圆角 10；组名写在框内左上角，12 号 muted 色。 |
| 连线 | 1.5 px，muted 色，实心三角箭头；只画直线和直角折线，不画曲线。 |
| 步骤编号 | 半径 11 的主色圆点，放在节点左上角，白色等宽数字。 |

### 文字

| 类型 | 什么时候用 | 用什么做 | 要点 |
|---|---|---|---|
| 对话、模型输出 | 展示人和模型的往来 | 引用块 | 每轮一段，段首加粗写角色，例如 **用户**、**模型**；原话不改，省略处写“……”；每段最多加粗一句关键句；超过 6 轮只截关键部分。 |
| 代码、命令、日志 | 展示要执行或已经输出的内容 | 代码块 | 不贴终端截图；长输出只留相关的几行。 |
| 表格 | 精确数值、多维对比 | Markdown 表格 | 数值列右对齐，自动用等宽字；变化值写成 ▲0.15、▼1.76，不只靠颜色；最多 7 列。 |
| 文字卡片 | 并列比较两三种做法，或给一个要点 | 表格或提示框 | 并列比较用表格，单个要点用引用块写成提示框。 |
| 文本高亮 | 标出一段文字里的哪些词有特别含义 | SVG | 只用主色色阶 100、200、300 三档底色，图注写清每档的含义。 |

### 图像

| 类型 | 什么时候用 | 用什么做 | 要点 |
|---|---|---|---|
| 截图 | 产品和界面 | PNG，2 倍分辨率 | 只截应用内容，不带浏览器边框和桌面；用 2 px 主色矩形框出要看的地方，旁边放编号圆点；账号 ID、邮箱、密钥、内部域名用 fg 色实心块盖住，不用模糊；不加阴影和设备外框；一份文档里的截图都用浅色界面或都用深色界面。 |
| 照片 | 真实的现场和设备 | JPG，长边 2000 px，质量 85 | 保持原色，不加滤镜；拍到人要先征得同意；只放在正文里，不做装饰。 |
| 动图 | 不用 | 2 到 4 张静态截图 | 按步骤各放一张图；PDF 里动图只显示第一帧。 |

## 导出规格

| 类型 | 格式 | 尺寸 |
|---|---|---|
| 插画 | SVG，或 PNG | 方图 1280 × 1280，横图 2000 × 1125 |
| 图解和 SVG 图表 | SVG | viewBox 宽约 760，文字不小于 12 |
| 截图、PNG 图表 | PNG | 宽至少 1680 px（网页卡片内容宽 840 px 的 2 倍，在 PDF 里约 270 dpi） |
| 照片 | JPG | 长边 2000 px |

网页版会把图片嵌进 HTML，每张图最好不超过 1 MB。

# 版式

<p class="lead">PPT 和 HTML 演示稿共用一套 16:9 网格，PDF 报告用 A4。</p>

## PPT（16:9，13.33 × 7.5 英寸）

- 左右边距 0.75 in，顶部 0.6 in，底部 0.5 in；12 栏网格，栏间距 0.25 in。
- 固定元素：左上角标志，右上角页码 `03 / 12`，右下角演示标题。页码用等宽字，标题用正文字体，都用次要文字色。
- 封面右侧的面板是封面图形，见“插画与配图”。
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
