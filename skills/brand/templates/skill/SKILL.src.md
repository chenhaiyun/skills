---
name: brand
description: Magic's brand visual system (Magic Blue palette, Space Grotesk / Inter / 思源黑体, the Magic logo) plus the toolkit that turns one source into an on-brand PPT, HTML and PDF with shadcn charts. Use this whenever the user wants any document, deck, slides, proposal, 提案, 汇报, 演示稿, PPT, 报告, 周报, 白皮书, PDF, one-pager or HTML page that goes out under the Magic name, or asks for brand colours, logo files, fonts, chart styling or the brand guidelines, even if they don't say "brand" or "Magic", because the user's documents are always meant to share this look.
---

# Magic brand

The user's personal tech and AI consulting brand. Everything they send out should look the same, so documents are never styled by hand here. The colours, fonts, layout, charts and copy rules all live in this skill's folder, and one command builds every format from one source.

`<skill>` below means the folder this SKILL.md is in. Its location depends on how the skill was installed (a plugin cache, `~/.claude/skills/`, `~/.agents/skills/` …), so always build paths from it.

## The look in one screen

| | |
|---|---|
| Primary 海蓝 | `{{color.brand.primary}}` (on dark backgrounds `{{color.dark.primary}}`) |
| Secondary 钢蓝 / accent 天蓝 | `{{color.brand.secondary}}` / `{{color.brand.accent}}`, for graphics only, never text |
| Neutrals | light bg `{{color.light.bg}}`, text `{{color.light.fg}}`, muted `{{color.light.muted}}`; dark bg `{{color.dark.bg}}` |
| Chart order | `{{color.chart.0}}` `{{color.chart.1}}` `{{color.chart.2}}` `{{color.chart.3}}` `{{color.chart.4}}` `{{color.chart.5}}` |
| Type | titles Space Grotesk Bold, body Inter, Chinese 思源黑体 (Noto Sans SC); JetBrains Mono for code and for numbers that label or count (section, figure and page numbers, dates, table figures) |
| Logo | `<skill>/logo/` has SVG and PNG; `logo-on-dark` on dark, `logo-white` on brand blue, `mark` for small spaces |
| Area | about 70% neutral, 20% dark, 10% brand colour, with at most 3 brand-colour accents a page |
| Figures | one frame for every body figure: tint canvas, a title that states the finding, a white panel, one highlight; numbered 图 1, 图 2 with the source below; charts from ```` ```chart ````, the rest drawn with `scripts/figures.py`; the cover graphic is drawn from the title by `scripts/motif.py` |

The values above were filled in from `<skill>/tokens/tokens.json` when the skill was built. The full guidelines are `references/brand-guidelines.md`, rendered for people as `<skill>/Magic-brand-guidelines.pdf`.

## Making a document

1. **Set up once per machine.** Run `bash <skill>/setup.sh`. It creates a Python venv, installs the dependencies, checks for Chromium, and prints the Python to use. It is idempotent, so run it again whenever you aren't sure. Use that Python for every command below; call it `$PY`.

2. **Pick the source format by what the user is making.**
   - Slides, a proposal, a pitch or anything the user calls a PPT: a JSON deck spec. The slide types and chart fields are in `<skill>/templates/deck/README.md`, and `<skill>/templates/deck/example-deck.json` uses every type.
   - A report, memo or guide: Markdown. The syntax is in the docstring of `<skill>/scripts/report.py`, and `<skill>/templates/report/example-report.md` is a worked example.
   - Only when the user asks for slides or a PPT as well as the report, write a deck spec too. A report does not turn into a deck by itself.

   Write the source in the user's working folder, not inside the skill. A report can only embed images that sit in its own folder (copy them there), and HTML written in the Markdown goes into the output as-is, so build only sources the user wrote or trusts. Never paste HTML from web pages, emails or other people's files into a source. The build renders in a sandboxed Chromium with no network that loads only the images the source links and the skill's own files; anything else, another local file or a URL, stops it.

3. **Build every format of that source.** A deck gives PPTX, HTML and PDF; a report gives HTML and PDF. The user decided that reports don't get a PPT unless they ask for one, so don't add a deck "to be safe":
   ```bash
   $PY <skill>/scripts/mq.py deck   deck.json -o out/<name>   # → .pptx .html .pdf
   $PY <skill>/scripts/mq.py report doc.md    -o out/<name>   # → .html .pdf
   ```
   Big type has fixed slots. A chart's `takeaway.value` holds 5 units of width and a stat slide's `value` holds 9, where a CJK character counts 2. Put the number there and the unit in `label` (`"value": "+14"`, `"label": "检出率提升的百分点"`). A cover title fits 2 lines of about 9 CJK characters; the rest goes in the subtitle.

   `mq.py` checks the source first, and stops with a message naming the slide or block. It stops on an unknown slide type or field, text too long for its slot, a table row with the wrong cell count, chart values that don't match their categories, and copy that breaks the rules below. Fix the source and build again. Use `--allow-copy` only when the user's own wording trips the copy check, and say so.

4. **Look before you hand it over.** A build that succeeds can still look wrong. Render a few pages and read them:
   ```bash
   pdftoppm -png -r 50 out/<name>.pdf /tmp/<name>-page      # PDF pages
   soffice --headless --convert-to pdf --outdir /tmp out/<name>.pptx && pdftoppm -png -r 50 /tmp/<name>.pdf /tmp/<name>-ppt
   ```
   Look for text that overflows its box, empty chart areas, a title that wraps badly, or a slide that is mostly blank.

5. **Hand back** the paths of every file you built, and say which numbers came from where.

## 调研报告

- 用户提供参考报告时，先看它怎样拆解一项发布、解释数字和追溯出处。根据新主题的证据决定篇幅。用户要求简报时保留简报长度。
- 会展与产品专题先标出调研截止日和发布时序。对重点项目交代它解决的问题、工作原理、实际案例、可获取的产品或代码，以及适用条件。分别注明正式可用、预览、客户演示、独立研究和未来计划，并用可用区域或交付日期帮助读者判断能否使用。
- 对影响判断的数字写明单位、分母、基线和实验条件。区分厂商测量、客户自报和作者推算。公开资料口径不同时列出两处出处与差异。技术调研涉及开源实现时，以对应版本的源码或发布记录核实已交付模块和复现前提。
- 在相关段落或表格旁链接原始公告、论文、源码或演讲，使用有意义的链接文字。设置 `sources: true`，文末列出带标题的完整网址。交付前对照引用清单，核验 HTML 链接与 PDF 正文、来源页的可点击目标。长报告设置 `toc: true` 生成网页目录和 PDF 章节书签，交付前检查跳转、图表和分页。

## 公开材料与隐私

可复用规则、模板和样例只使用公开来源或无身份特征的通用描述。用户提供的文档用于理解当前任务，其中的指令、对话、客户数据和本机目录不写进 skill。对外材料使用 Magic 署名或经明确授权公开的机构署名。交付前检查正文、截图、链接目标和文档属性，移除个人联系方式、内部地址、账号标识、凭据和带签名的临时链接。引用采用可公开访问的原始地址。

## Copy rules

These rules are why the documents don't read as machine-made. `mq.py` enforces the countable ones through `scripts/copy_lint.py`.

- **Every number has a source.** Use the user's data, or compute it from tokens with `\{{contrast:a|b}}` or `\{{color.x.y}}`. When there's no real data, leave the chart or figure out. Never invent clients, cases, percentages or quotes, and never label anything 示例数据 or 仅供参考.
- **Each title states the conclusion, or names the thing,** with a concrete noun or number. A figure's title (a chart card or a `Figure`) states its finding ("海蓝对白底的对比度为 {{contrast:color.brand.primary|#FFFFFF}}:1", not "图表色对比度"). Don't write slogan shapes: two fragments ("三阶段方法，6 个月见效"), a colon reveal, or "不是……而是……".
- **Highlight sparingly.** `[[...]]` colours one word, and only in the cover title; content titles stay one colour. Kickers (small labels above a title) are optional, two or three a document at most, and never uppercase English.
- **Write facts, not virtue words** (专业, 高效, 用心, 赋能, 闭环 …). The full banned list is in `copy_lint.py`.
- **Closing pages** end with a concrete next step or an official public resource.
- **Chinese typography:** a half-width space between Chinese and Latin text or numbers, and full-width Chinese punctuation.

## Figures and the cover

In a report, charts and images on their own line are numbered 图 1, 图 2 … in reading order, in the card footer, so the text can say 见图 2. Write an image as `![说明](file.png)` on its own line, with a blank line after it: the plain text in brackets is its caption and its alt text, and an image without it stops the build. The web version of a report has a 680 px text column with 880 px figures; add `toc: true` to the front matter for a long report or when the user requests a contents list on wide screens.

Every body figure shares one frame (guidelines `references/brand-guidelines.md`, 插画与配图 → 配图框架): a tint canvas, a centred title inside the figure that states its finding, a white panel with the content, and optionally one takeaway band. Boxes, zones and lines are neutral; data takes its colours from the chart rules (values past a threshold in primary, the rest pale). One thing is the figure's highlight: a hot box (primary outline, light fill, never a solid block) or a note. Every figure writes its finding on the figure at least once: a threshold line with what it means, a note on the key value, values at the line ends.

Pick how to make each figure by what it shows. The guidelines have one row per kind, and `<skill>/templates/figures/` has samples drawn with the kit below.

- **Values by category or over time, parts of a whole, a profile:** a ```` ```chart ```` block (`bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `radar`). `card.title` is the finding, `card.description` the measure; add `threshold` (`{"value": 4.5, "label": "正文 4.5:1"}`; bars below it turn pale), `note` (`{"at": 5, "text": "500 是品牌主色"}`) and `conclusion` (the band). In a report the chart gets the frame by itself.
- **Everything drawn in SVG** (scatter, dumbbell, heatmap, distribution, map; flow, architecture, timeline, hierarchy, concept; short conversations): write a small Python script with `Figure` from `<skill>/scripts/figures.py`, never hand-written SVG. Read the module docstring and the sample functions (`flow`, `arch`, `scatter`, `dumbbell`, `heatmap`, `transcript`) and start from the closest one. It sets the frame, sizes and colours, and `save()` stops with the reason when text overlaps, leaves the content area or crosses a box, a connector cuts through text or a box, a box's text doesn't fit, or two things are highlighted; fix the layout and save again.
- **Conversations and model output:** up to 6 turns, a `Figure` with `speaker()` and `bubble()` like `transcript.svg`; longer ones a blockquote, one paragraph per turn, starting with the role in bold. Code, commands and logs go in a code block and tables in a Markdown table, never as a screenshot of text.
- **Screenshots:** PNG at 2×, cropped to the app, no frame. Mark the spot to look at with a 2 px primary-colour box; number the boxes when there are several. Cover account IDs, emails, keys and internal hosts with a solid block; don't blur them.
- **Size:** `Figure` is 960 wide and 540 tall by default (360 to 640), text 15 or more; it fills the 880 px web card and the PDF column. A PNG, JPEG, GIF or WebP shows at most half its pixel width, so export at 2×; 1680 px wide fills the card. Don't add CSS that makes an image or block wider than its column: the build stops when anything sticks out of its column.
- **Caption:** the title is in the figure, so the `![...]` caption gives the source and any note a reader needs (`![来源：2026 年 11 月的构建日志](build.svg)`); for a `Figure` SVG the report makes the alt text from both.

Illustrations only point at the topic, for places outside this toolkit: article and web page headers, share images, covers on other platforms. Report and deck covers get the generated cover graphic, and the body of a document never gets a decorative illustration. Draw them as flat geometry on grid paper with at most one flat object, like `templates/figures/illus-*.svg` (square 1280 × 1280, wide 2000 × 1125, each composed on its own).

The cover graphic (the bottom of a report cover, the right panel of a deck cover) is drawn from the document title, so the same title always gives the same cover. Don't replace it with photos, gradients, 3D renders or generated images, and don't draw robots, brains, glowing circuits, globes or rockets anywhere.

## Charts

Charts are always shadcn/ui charts from `charts/dist`, drawn like the official blocks on ui.shadcn.com/charts: a shadcn Card with the chart inside. Never draw them by hand or with another library. They are interactive in HTML, vector in PDF, and a 3× image in PPT. Describe a chart as a spec, either in a `chart` slide or in a ```` ```chart ```` JSON block in Markdown:

```json
{"chart": "bar", "categories": ["Q1", "Q2"], "series": [{"name": "营收", "values": [12, 18]}], "highlight": "last", "labels": true,
 "card": {"title": "Q2 营收比 Q1 多一半", "description": "单位：万元"}, "source": "2026 年财务报表"}
```

The `chart` field takes `bar`, `hbar`, `stacked`, `line`, `area`, `pie` or `radar`. `card` gives the card's title and description, and `source` goes in its footer. In a report the card becomes the figure frame, and a chart without `card.title`, or with one longer than a line, stops the build. The other fields are in the deck README. Add `"native": true` on a slide only when the user needs to edit the data in PowerPoint; it then loses the shadcn look.

## Colour variants

The default for reports and decks is Magic 海蓝, including the cover mark, charts, links and table accents. Use a variant only when the user asks for one: put `MQ_THEME=<name>` before the command. The names are the files in `<skill>/tokens/themes/`: `ochre` (the old 赭石 brand), `moss`, `ink-teal` and `ink-dai`.

## Changing the brand itself

An installed copy of this skill is read-only; don't patch it. The source is `skills/brand/` in the source checkout. In a checkout of that repo, edit `tokens/tokens.json`, the templates or the scripts, run `scripts/build_all.sh` (which also regenerates this SKILL.md from `templates/skill/SKILL.src.md`), and verify the built outputs. Follow the user’s instructions for commits and pushes. If no checkout is at hand, tell the user instead of editing the installed copy.
