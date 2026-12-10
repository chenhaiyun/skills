<img src="logo/logo.svg" height="40" alt="Magic">

# Magic 品牌系统

这里集中管理 Magic 的品牌色、字体、标志、版式，以及生成文档的工具。每份内容只写一次：演示稿输出 **PPT、HTML、PDF**，报告输出 **HTML 和 PDF**，图表统一使用 [shadcn/ui Chart](https://ui.shadcn.com/charts)。

完整规范见 **[Magic-brand-guidelines.pdf](Magic-brand-guidelines.pdf)**（网页版 [Magic-brand-guidelines.html](Magic-brand-guidelines.html)，源文件 [guidelines.md](guidelines.md)）。

## 速查（海蓝 · Magic Blue）

| | |
|---|---|
| 主色 海蓝 | `#174F96`（深色背景上用 `#84BCF4`） |
| 辅色 钢蓝 | `#497CB4`（仅用于图形） |
| 强调 天蓝 | `#4EA5DC`（仅用于图形） |
| 浅色中性 | bg `#F5F8FC` · surface `#FFFFFF` · border `#D7E3F1` · muted `#536A82` · fg `#162B42` |
| 深色中性 | bg `#0D1C30` · surface `#162A44` · border `#2D4763` · muted `#A4BCD3` · fg `#EAF3FC` |
| 图表色序 | `#174F96` `#4E88C7` `#86BCE7` `#355C93` `#6497B1` `#7D8FA9` |
| 字体 | 标题 Space Grotesk · 正文 Inter · 代码 JetBrains Mono · 中文 思源黑体 |
| 用色比例 | 中性 70% / 深色 20% / 品牌色 10% |

## 生成文档

下面的命令都在这个 skill 文件夹里运行。首次使用先准备环境（需要系统里有 Chromium），`setup.sh` 可以重复运行，最后一行输出要用的 Python：

```bash
PY=$(bash setup.sh | tail -1)
```

**演示 / 提案**：用 JSON 描述每一页（参考 [example-deck.json](templates/deck/example-deck.json)，页面类型见 [templates/deck/README.md](templates/deck/README.md)）。

```bash
$PY scripts/mq.py deck deck.json -o out/deck        # → deck.pptx  deck.html  deck.pdf
```

调研报告在 Markdown 文件头启用 `sources: true`。正文的引用会保留为可点击的链接，文末按首次引用顺序列出完整网址，重复来源只出现一次。

**报告 / 文档**：用 Markdown 写（参考 [example-report.md](templates/report/example-report.md)）。

```bash
$PY scripts/mq.py report report.md -o out/report    # → report.html  report.pdf
$PY scripts/mq.py report report.md -o out/report --cover dark
```

报告里单独成行的图片写成 `![说明](图片.png)`，和图表一起按顺序自动编号“图 1、图 2”，方括号里的说明就是图注，不写会停止构建。图片最多按像素宽度的一半显示，所以截图和 PNG 要按 2 倍导出，宽 1680 px 正好铺满图卡。长报告在文件头启用 `toc: true`，即可生成网页目录和 PDF 章节书签。封面图形由标题自动生成。

**插画和配图**：正文里的图都用同一个框架：底色画布、图里写结论的标题、白色面板，只强调一处。图表用 ```` ```chart ```` 代码块，在报告里自动套上框架，`threshold`、`note`、`conclusion` 三个字段用来在图上标出结论。其他图（散点、流程图、架构图、对话……）用 `scripts/figures.py` 里的 `Figure` 画，保存时会检查字有没有重叠、出界或压线。每类图怎么做写在品牌规范的“插画与配图”一节，[templates/figures/](templates/figures/) 里的样板都是用 `Figure` 画的。

只构建你信任的源文件：Markdown 里写的 HTML（包括 `<script>`）会原样进入输出；图片只能引用报告所在文件夹里的图片文件，否则构建会停止。

用 `--formats pptx,html,pdf` 可以只生成其中几种格式。构建前会自动运行文案检查 `scripts/copy_lint.py`，发现套话、占位符残留、"示例数据"标注之类的问题（FAIL）就停止构建，规则见品牌规范的"文案"一节。三种格式的特点：

| 格式 | 特点 |
|---|---|
| HTML | 单个文件，CSS、JS、标志和字体都内嵌在里面，可以直接发给别人。图表可以交互；演示稿用 ← → 翻页，按 P 进入全屏演示。 |
| PDF | 报告是 A4 版式，带封面、页眉页脚和页码；演示稿是 16:9。图表是矢量图，放大不失真。 |
| PPT | 文字可以直接编辑。品牌色和字体写进了 PPT 主题；图表是同一张 shadcn 图表的高清图片。 |

**图表**：在 JSON 的 `chart` 页里，或在 Markdown 的 ```` ```chart ```` 块里写图表描述。支持柱状、横向柱状、堆叠、折线、面积、环形、雷达，字段说明见 [templates/deck/README.md](templates/deck/README.md#图表shadcnui-chart)。

**网页组件**：在页面里引用 `tokens/tokens.css`，然后使用 `var(--mq-primary)` 等变量。在容器上加 `data-theme="dark"` 切换到深色。

## 目录

```
brand/
├── SKILL.md                ← 生成：skill 说明（源文件 templates/skill/SKILL.src.md）
├── setup.sh                ← 准备 Python 环境、检查 Chromium
├── references/             ← 生成：给 agent 读的品牌规范
├── tokens/tokens.json      ← 颜色、字体和 PPT 字号的唯一来源
├── tokens/tokens.css       ← 生成：CSS 变量 --mq-*（含 @font-face）
├── tokens/themes/          ← 配色变体：ochre（原 A6 赭石）、moss、ink-teal、ink-dai
├── logo/                   ← 生成：SVG 标志（文字已转曲）+ png/ 头像、favicon
├── fonts/                  ← 西文字体 TTF + OFL 许可证
├── charts/                 ← shadcn 图表组件（React + Recharts），dist/ 是打包好的产物
├── templates/deck/         ← 演示样式 deck.css、示例 JSON、页面类型说明
├── templates/report/       ← 报告样式 report.css、示例 Markdown
├── templates/figures/      ← 生成：插画，以及用 Figure 画的流程图、架构图、散点、哑铃、热力图和对话样板
├── variants/<变体>/        ← 生成：各配色变体的标志和示例输出
├── scripts/mq.py           ← 生成文档的命令入口
└── guidelines.md           ← 品牌规范源文件，其中的色值直接引用 token
```

示例输出（演示稿和报告的 HTML、PDF、PPT）在仓库的 [`docs/brand-examples/`](../../docs/brand-examples/)，不在 skill 文件夹里，安装时不会带上。

## 修改品牌

只改 `tokens/tokens.json`，然后重新构建：

```bash
PY=$PY scripts/build_all.sh                           # 默认品牌的示例输出 → 仓库的 docs/brand-examples/
```

`build_all.sh` 也会重新生成 `SKILL.md` 和 `references/`。品牌规范和 SKILL.md 里的色值和对比度都通过 `{{color.brand.primary}}`、`{{contrast:a|b}}` 这样的写法引用 token，重新构建时会自动更新。图表的颜色在运行时读取，也不需要重新打包。

改了脚本以后，先跑一遍快速测试（不需要浏览器，约 1 秒）：

```bash
$PY -m unittest discover tests
```

## 配色变体

`tokens/themes/` 下的文件是备选配色，只覆盖颜色，字体和版式不变。在命令前加 `MQ_THEME=<名称>` 就会使用对应的变体：

```bash
PY=$PY MQ_THEME=ochre scripts/build_all.sh            # 变体的示例输出 → variants/ochre/
MQ_THEME=ochre $PY scripts/mq.py deck deck.json -o out/deck
```

## 字体安装

- 西文：安装 `fonts/` 下全部 TTF。
- 中文：安装 [思源黑体 Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC)（Adobe 版名为 Source Han Sans SC，效果相同）。
- 所有字体均为 SIL Open Font License，可免费商用，也可以嵌入文档。HTML 输出会自动内嵌西文字体的子集，中文使用系统字体。
