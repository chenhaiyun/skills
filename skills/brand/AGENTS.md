# brand: developer notes

Paths are relative to this skill's folder. `$PY` is the Python that `bash setup.sh` prints.

## Making documents (HTML, PDF, PPT)

Anything that goes out under the MingfeiQ name uses this skill's toolkit. Don't hand-pick colours or fonts, and don't hand-draw charts. Decks ship as **PPTX, HTML and PDF**. Reports ship as **HTML and PDF**; add a deck only when the user asks for slides or a PPT.

- **Slides / proposals**: write a JSON spec and run `scripts/mq.py deck spec.json -o out/name`. That produces `.pptx`, `.html` and `.pdf`. Slide types and chart fields are in `templates/deck/README.md`, and `templates/deck/example-deck.json` uses every type.
- **Reports / documents**: write Markdown and run `scripts/mq.py report doc.md -o out/name`. That produces `.html` and `.pdf`. Only when the user asks for a PPT too, write a deck spec for it as well. Syntax: the docstring in `scripts/report.py` and `templates/report/example-report.md`.
- **Charts** always use the shadcn chart bundle (`charts`). Describe them as a spec (`chart` slides, or ```` ```chart ```` JSON blocks in Markdown); the bundle renders them in all three formats. Every chart is an official block from ui.shadcn.com/charts (a shadcn `Card` around the chart), and each type in `charts/src/mq-charts.tsx` names the block it follows. Copy the block's props from the registry (`https://ui.shadcn.com/r/styles/new-york-v4/<block>.json`) rather than tuning your own, and list any deliberate difference in the file's header comment. If a chart type is missing, add it to `charts/src/mq-charts.tsx` and run `npm ci && npm run build` in `charts` (it also regenerates `dist/THIRD_PARTY_NOTICES.txt`). Commit the rebuilt `dist/`.
- If a slide type is missing, add it to both `deck_pptx.py` and `deck_html.py` (+ `templates/deck/deck.css`) so the formats stay in step.
- **Cover graphic**: `scripts/motif.py` is the one geometry (`shapes()`), seeded by the title. `svg()` draws it for report and deck HTML/PDF covers, and `deck_pptx.draw_motif` draws the same shapes natively, so change the geometry only in `motif.py`.
- **Figures**: `report.number_figures` numbers charts and stand-alone images (one per line) in reading order; a chart gets the number through the spec's `figure` field, which only the report builder sets. Every image in a report needs a caption, and an image line followed straight by text stops the build. Decks don't number slides' charts.
- **Figure rules and samples**: guidelines.md, 插画与配图, has one row per kind of figure. `scripts/figures.py` draws the samples in `templates/figures/` from tokens (the data plotted is computed from tokens too), and `build_all.sh` runs it for the default brand (it refuses `MQ_THEME`); when you change a size in the guidelines, change it in `figures.py` as well. Its illustrations reuse `motif.grid`, `motif._mark` and `motif.draw`.
- **Images in reports**: `report.number_figures` caps a bitmap at half its pixel width (`pixel_width` reads PNG, GIF, WebP and JPEG headers, and an unreadable file stops the build). `htmlkit.svg_with_fonts` embeds subsets of the brand faces an SVG names, in web pages and in the PDF's linked page alike, because an SVG inside `<img>` can't see the page's fonts.
- **Overflow check**: `report.py` opens the built web page at 1280 px and the PDF body at its column width, and stops when an element in `<main>` sticks out of its parent's content box (`htmlkit.check_overflow`). Only `.mq-figure` and `.mq-chart-slot` may use their negative margins to widen to 880 px. Boxes that scroll are skipped; boxes that clip (figure cards, print `pre`) are checked inside. Fix the figure or the HTML, not the check.
- **Mono**: JetBrains Mono sets code and the numbers that label or count: section numbers, figure numbers, page numbers, cover dates, agenda numbers and numeric table columns (`---:` in Markdown, `numeric` in a deck table). Big stat numbers stay in the display font.
- **HTML components**: link `tokens/tokens.css` and use the `--mq-*` variables.
- The default brand is 墨绿 · 松烟 (Pine Ink). `MQ_THEME=<name>` switches to a variant in `tokens/themes/` (ochre, moss, ink-teal, ink-dai). Use a variant only when the user asks for it.
- Values live in `tokens/tokens.json`. After editing it, run `PY=<python> scripts/build_all.sh`, which also regenerates `SKILL.md` and `references/` (edit `templates/skill/SKILL.src.md`, never `SKILL.md`). `guidelines.md` reads tokens via `{{...}}` placeholders, so don't paste hex codes into it.
- Run the fast checks before committing: `$PY -m unittest discover tests` (no browser, a second or two), and `npx tsc --noEmit -p tsconfig.app.json` in `charts` when chart code changed.
- Python dependencies are in `requirements.txt`. Rendering also needs a system Chromium. Node is only needed to rebuild the chart bundle.
- Check results visually before handing them over: render PDF pages with `pdftoppm`, and PPTX via LibreOffice → PDF.
- HTML outputs pass Hallmark's sweep (installed at `~/.claude/skills/hallmark`): `CHROME_PATH=/usr/local/bin/chromium node ~/.claude/skills/hallmark/scripts/sloplint.mjs <html files> --genre modern-minimal --render` must stay at 0 FAIL, 0 REFLEX. The waivers and dismissals live in the stamp at the top of `templates/report/report.css` and `templates/deck/deck.css`; add one only with a real reason, in English words that appear on the page.

Copy rules (guidelines.md, section 文案, adapted from taste-skill's copy layer). `mq.py` runs `scripts/copy_lint.py` on every source before building and stops on a FAIL. Fix the copy; use `--allow-copy` only when the user's own wording trips it, and say so.

- Every number has a source or is computed from tokens (`{{contrast:a|b}}`, `{{color.x.y}}`, and `{{var:color.x.y}}` for a CSS variable in `style=""`, work in decks and reports). Never invent figures, clients, cases or quotes, and never label anything "示例数据". With no real data, leave the chart out.
- Each title states the conclusion or names the thing. Don't use slogan shapes: two-fragment titles ("X，Y"), colon reveals, "不是……而是……" (each has a small per-document budget the lint counts).
- Kickers (eyebrows) are optional, 2–3 per document at most, and sentence case: no uppercase English labels.
- No virtue words about ourselves (专业, 高效, 用心). Write the fact instead.
- Closing pages give contact details or a next step, never a slogan. Print only contact details the user gave: no invented domains or emails.
- Put a half-width space between Chinese and Latin text or numbers, and use full-width Chinese punctuation.
