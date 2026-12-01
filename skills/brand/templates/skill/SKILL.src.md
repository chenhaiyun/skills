---
name: brand
description: MingfeiQ's brand visual system (墨绿·松烟 palette, Space Grotesk / Inter / 思源黑体, the MingfeiQ logo) plus the toolkit that turns one source into an on-brand PPT, HTML and PDF with shadcn charts. Use this whenever the user wants any document, deck, slides, proposal, 提案, 汇报, 演示稿, PPT, 报告, 周报, 白皮书, PDF, one-pager or HTML page that goes out under the MingfeiQ name, or asks for brand colours, logo files, fonts, chart styling or the brand guidelines, even if they don't say "brand" or "MingfeiQ", because the user's documents are always meant to share this look.
---

# MingfeiQ brand

The user's personal tech and AI consulting brand. Everything they send out should look the same, so documents are never styled by hand here. The colours, fonts, layout, charts and copy rules all live in this skill's folder, and one command builds every format from one source.

`<skill>` below means the folder this SKILL.md is in. Its location depends on how the skill was installed (a plugin cache, `~/.claude/skills/`, `~/.agents/skills/` …), so always build paths from it.

## The look in one screen

| | |
|---|---|
| Primary 松烟 | `{{color.brand.primary}}` (on dark backgrounds `{{color.dark.primary}}`) |
| Secondary 灰绿 / accent 暗金 | `{{color.brand.secondary}}` / `{{color.brand.accent}}`, for graphics only, never text |
| Neutrals | light bg `{{color.light.bg}}`, text `{{color.light.fg}}`, muted `{{color.light.muted}}`; dark bg `{{color.dark.bg}}` |
| Chart order | `{{color.chart.0}}` `{{color.chart.1}}` `{{color.chart.2}}` `{{color.chart.3}}` `{{color.chart.4}}` `{{color.chart.5}}` |
| Type | titles Space Grotesk Bold, body Inter, Chinese 思源黑体 (Noto Sans SC); JetBrains Mono for code and for numbers that label or count (section, figure and page numbers, dates, table figures) |
| Logo | `<skill>/logo/` has SVG and PNG; `logo-on-dark` on dark, `logo-white` on brand green, `mark` for small spaces |
| Area | about 70% neutral, 20% dark, 10% brand colour, with at most 3 brand-colour accents a page |
| Figures | charts and images share one card with a numbered footer (图 1, 图 2); each kind of figure has one way to make it (below); the cover graphic is drawn from the title by `scripts/motif.py` |

The values above were filled in from `<skill>/tokens/tokens.json` when the skill was built. The full guidelines are `references/brand-guidelines.md`, rendered for people as `<skill>/MingfeiQ-brand-guidelines.pdf`.

## Making a document

1. **Set up once per machine.** Run `bash <skill>/setup.sh`. It creates a Python venv, installs the dependencies, checks for Chromium, and prints the Python to use. It is idempotent, so run it again whenever you aren't sure. Use that Python for every command below; call it `$PY`.

2. **Pick the source format by what the user is making.**
   - Slides, a proposal, a pitch or anything the user calls a PPT: a JSON deck spec. The slide types and chart fields are in `<skill>/templates/deck/README.md`, and `<skill>/templates/deck/example-deck.json` uses every type.
   - A report, memo or guide: Markdown. The syntax is in the docstring of `<skill>/scripts/report.py`, and `<skill>/templates/report/example-report.md` is a worked example.
   - Only when the user asks for slides or a PPT as well as the report, write a deck spec too. A report does not turn into a deck by itself.

   Write the source in the user's working folder, not inside the skill. A report can only embed images that sit in its own folder (copy them there), and HTML written in the Markdown goes into the output as-is, so build only sources the user wrote or trusts.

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

## Copy rules

These rules are why the documents don't read as machine-made. `mq.py` enforces the countable ones through `scripts/copy_lint.py`.

- **Every number has a source.** Use the user's data, or compute it from tokens with `\{{contrast:a|b}}` or `\{{color.x.y}}`. When there's no real data, leave the chart or figure out. Never invent clients, cases, percentages or quotes, and never label anything 示例数据 or 仅供参考.
- **Each title states the conclusion, or names the thing,** with a concrete noun or number; a chart card's title too ("松烟对白底的对比度最高", not "图表色对比度"). Don't write slogan shapes: two fragments ("三阶段方法，6 个月见效"), a colon reveal, or "不是……而是……".
- **Highlight sparingly.** `[[...]]` colours one word, and only in the cover title; content titles stay one colour. Kickers (small labels above a title) are optional, two or three a document at most, and never uppercase English.
- **Write facts, not virtue words** (专业, 高效, 用心, 赋能, 闭环 …). The full banned list is in `copy_lint.py`.
- **Only print contact details the user gave.** Don't invent a domain or an email, and don't end on a slogan; end on a next step or the contacts.
- **Chinese typography:** a half-width space between Chinese and Latin text or numbers, and full-width Chinese punctuation.

## Figures and the cover

In a report, charts and images on their own line are numbered 图 1, 图 2 … in reading order, in the card footer, so the text can say 见图 2. Write an image as `![说明](file.png)` on its own line, with a blank line after it: the plain text in brackets is its caption and its alt text, and an image without it stops the build. The web version of a report has a 680 px text column with 880 px figures; add `toc: true` to the front matter only when the user wants a contents list beside it on wide screens.

Draw each image for the figure card: about 840 px of drawing room on the web and 158 mm (about 600 px) in the PDF. An SVG with a viewBox about 760 wide and text of 12 units or more reads in both. A wider drawing gets scaled down until its labels are too small to read, so split a large diagram into several figures. Don't add CSS that makes an image or block wider than its column: the build opens the web page and the PDF and stops when anything sticks out of its column or gets cut off by a figure card.

Pick how to make each figure by what it shows. The guidelines (`references/brand-guidelines.md`, 插画与配图) have one row per kind with its sizes and colours, and `<skill>/templates/figures/` has SVG samples drawn to them; copy the closest one and change the data.

- **Values by category or over time, parts of a whole, a profile:** a ```` ```chart ```` block (`bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `radar`).
- **Two values against each other, before-and-after pairs, a cross table, a distribution, a map:** an SVG drawn like `scatter.svg`, `dumbbell.svg` or `heatmap.svg`.
- **Steps, the parts of a system, a timeline:** an SVG drawn like `flow.svg` or `arch.svg`.
- **Conversations and model output:** a blockquote, one paragraph per turn, starting with the role in bold. Code, commands and logs go in a code block and tables in a Markdown table, never as a screenshot of text.
- **Screenshots:** PNG at 2×, cropped to the app. Frame the spot to look at in a 2 px primary-colour box with a numbered dot. Cover account IDs, emails, keys and internal hosts with a solid block; don't blur them.
- **Size:** a PNG, JPEG, GIF or WebP shows at most half its pixel width, so export at 2×; 1680 px wide fills the card. Keep a figure no taller than two thirds of its width; split a taller one.
- **Title and caption:** don't put a title inside the image. The caption is the title and states the conclusion. A chart with transcript excerpts beside it becomes the chart figure plus a blockquote after it.
- **Fonts:** text in an SVG names the brand font stacks (`font-family` from tokens); the web and PDF builds embed the fonts it uses.

Illustrations only point at the topic, for places outside this toolkit: article and web page headers, share images, covers on other platforms. Report and deck covers get the generated cover graphic, and the body of a document never gets a decorative illustration. Draw them as flat geometry on grid paper with at most one flat object, like `templates/figures/illus-*.svg` (square 1280 × 1280, wide 2000 × 1125, each composed on its own).

The cover graphic (the bottom of a report cover, the right panel of a deck cover) is drawn from the document title, so the same title always gives the same cover. Don't replace it with photos, gradients, 3D renders or generated images, and don't draw robots, brains, glowing circuits, globes or rockets anywhere.

## Charts

Charts are always shadcn/ui charts from `charts/dist`, drawn like the official blocks on ui.shadcn.com/charts: a shadcn Card with the chart inside. Never draw them by hand or with another library. They are interactive in HTML, vector in PDF, and a 3× image in PPT. Describe a chart as a spec, either in a `chart` slide or in a ```` ```chart ```` JSON block in Markdown:

```json
{"chart": "bar", "categories": ["Q1", "Q2"], "series": [{"name": "营收", "values": [12, 18]}], "highlight": "last", "labels": true,
 "card": {"title": "季度营收", "description": "单位：万元"}, "source": "2026 年财务报表"}
```

The `chart` field takes `bar`, `hbar`, `stacked`, `line`, `area`, `pie` or `radar`. `card` gives the card's title and description, and `source` goes in its footer. The other fields are in the deck README. Add `"native": true` on a slide only when the user needs to edit the data in PowerPoint; it then loses the shadcn look.

## Colour variants

The default is 墨绿·松烟. Use a variant only when the user asks for one: put `MQ_THEME=<name>` before the command. The names are the files in `<skill>/tokens/themes/`: `ochre` (the old 赭石 brand), `moss`, `ink-teal` and `ink-dai`.

## Changing the brand itself

An installed copy of this skill is read-only; don't patch it. The source is `skills/brand/` in the user's skills repo (github.com/tyyzqmf/skills). In a checkout of that repo, edit `tokens/tokens.json`, the templates or the scripts, run `scripts/build_all.sh` (which also regenerates this SKILL.md from `templates/skill/SKILL.src.md`), and commit. Installs then update from the repo. If no checkout is at hand, tell the user instead of editing the installed copy.
