"""Sample figures drawn to the rules in guidelines.md (插画与配图), written to templates/figures/.

    python scripts/figures.py        # build_all.sh runs it before building the guidelines

Agents copy these when they draw an illustration or an SVG figure for a report. Colours and fonts come
from tokens, and every number plotted is computed from tokens, so the samples are real data. The sizes
here are the ones guidelines.md lists: change a value in both places.
"""
from __future__ import annotations

import html
from pathlib import Path

import motif
from brandlib import BRAND, THEME, contrast, load_tokens, luminance

OUT = BRAND / "templates" / "figures"
T = load_tokens()
C, F = T["color"], T["font"]
P = C["primary-scale"]
L = C["light"]
WHITE = "#FFFFFF"
W = 760  # viewBox width: fits the web card (840 px) and the PDF column (158 mm) with 12-unit text readable


# ------------------------------------------------------------------ illustrations (rect/line/poly only)
def illus_key() -> list[tuple]:
    """Permissions: a key whose bow is the logo's cut square, on grid paper; a flat panel beside it."""
    s = 400 / 9
    out = motif.grid(0, 0, 236, 400, s, P["50"], P["200"])
    out += motif._mark(28, 144, 112, C["brand"]["primary"])
    out += [("rect", 56, 172, 32, 32, WHITE),
            ("rect", 128, 186, 86, 18, C["brand"]["primary"]),
            ("rect", 168, 204, 13, 24, C["brand"]["primary"]), ("rect", 194, 204, 13, 34, C["brand"]["primary"])]
    out += [("rect", 236, 0, 164, 400, C["brand"]["primary"])] + motif._mark(278, 160, 80, WHITE)
    return out


def illus_ruler() -> list[tuple]:
    """Evaluation: a field of small marks with one in the accent, and a ruler on grid paper."""
    out: list[tuple] = [("rect", 0, 0, 176, 400, P["100"])]
    for r in range(5):
        for c in range(2):
            on = (r, c) == (3, 1)
            out += motif._mark(34 + c * 72, 34 + r * 72, 36, C["brand"]["accent"] if on else P["300"], tail=on)
    out += motif.grid(176, 0, 224, 400, 400 / 9, P["50"], P["200"])
    out.append(("rect", 200, 172, 176, 56, C["brand"]["primary"]))
    for i in range(1, 10):
        x = 200 + i * 17.6
        out.append(("line", x, 172, x, 172 + (24 if i % 5 == 0 else 13), WHITE, 2))
    return out


def illus_funnel() -> list[tuple]:
    """Filtering: a field of small marks, a funnel on grid paper, and one accent mark out of it."""
    out: list[tuple] = [("rect", 0, 0, 200, 400, P["100"])]
    for r in range(5):
        for c in range(3):
            out += motif._mark(30 + c * 54, 40 + r * 70, 32, P["300"], tail=False)
    out += motif.grid(200, 0, 200, 400, 400 / 9, P["50"], P["200"])
    out.append(("poly", [(222, 104), (378, 104), (318, 214), (318, 286), (282, 304), (282, 214)], C["brand"]["primary"]))
    out += motif._mark(287, 322, 26, C["brand"]["accent"])
    return out


def illus_key_wide() -> list[tuple]:
    """The key illustration composed again for 16:9, not cropped from the square one."""
    s = 400 / 9
    out = motif.grid(0, 0, 320, 400, s, P["50"], P["200"])
    out += motif._mark(50, 144, 112, C["brand"]["primary"])
    out += [("rect", 78, 172, 32, 32, WHITE),
            ("rect", 150, 186, 110, 18, C["brand"]["primary"]),
            ("rect", 202, 204, 13, 24, C["brand"]["primary"]), ("rect", 230, 204, 13, 34, C["brand"]["primary"])]
    out += [("rect", 320, 0, 200, 400, C["brand"]["primary"])] + motif._mark(380, 160, 80, WHITE)
    out.append(("rect", 520, 0, 191, 400, P["100"]))
    for r in range(5):
        for c in range(2):
            out += motif._mark(552 + c * 74, 40 + r * 70, 32, P["300"], tail=False)
    return out


ILLUSTRATIONS = {"illus-key": illus_key, "illus-ruler": illus_ruler, "illus-funnel": illus_funnel}
EXPORT = 1280 / 400  # the square samples are drawn on 400 and exported at 1280 x 1280 (16:9: 2000 x 1125)


def illustrations_row() -> str:
    """The three illustrations side by side, for the guidelines page."""
    gap, k = 20, (W - 40) / 3 / 400
    items = []
    for n, fn in enumerate(ILLUSTRATIONS.values()):
        dx = n * (400 * k + gap)
        for sh in fn():
            if sh[0] == "rect":
                _, x, y, w, h, fill = sh
                items.append(("rect", dx + x * k, y * k, w * k, h * k, fill))
            elif sh[0] == "line":
                _, x1, y1, x2, y2, stroke, lw = sh
                items.append(("line", dx + x1 * k, y1 * k, dx + x2 * k, y2 * k, stroke, lw * k))
            else:
                items.append(("poly", [(dx + x * k, y * k) for x, y in sh[1]], sh[2]))
    return _plain(motif.draw(items, W, 400 * k, cls="figure"))


def _plain(svg: str, scale: float = 1) -> str:
    """A stand-alone file: no class, and an explicit size (the export size) so an <img> knows its ratio."""
    import re

    w, h = (float(v) for v in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups())
    return (svg.replace(' class="figure"', "").replace(' preserveAspectRatio="xMidYMid slice"', "")
            .replace(' aria-hidden="true"', f' width="{round(w * scale)}" height="{round(h * scale)}"', 1))


# ------------------------------------------------------------------ SVG figures with text
def _t(x, y, s, size=12, fill=None, weight=400, anchor="start", mono=False) -> str:
    fam = f' font-family="{html.escape(F["mono"]["stack"])}"' if mono else ""
    return (f'<text x="{x:g}" y="{y:g}" font-size="{size}" font-weight="{weight}" fill="{fill or L["fg"]}" '
            f'text-anchor="{anchor}"{fam}>{html.escape(str(s))}</text>')


def _svg(h: float, inner: str, label: str) -> str:
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h:g}" width="{W}" height="{h:g}" role="img" '
            f'aria-label="{html.escape(label)}" font-family="{html.escape(F["body"]["stack"])}">{inner}</svg>\n')


ARROW = (f'<defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">'
         f'<path d="M0 0L8 4L0 8Z" fill="{L["muted"]}"/></marker></defs>')


def _arrow(x1, y1, x2, y2) -> str:
    return (f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" stroke="{L["muted"]}" stroke-width="1.5" '
            f'marker-end="url(#ah)"/>')


def _node(x, y, w, name, sub, n=None, hot=False, h=64) -> str:
    """A flow or architecture node: radius 8, primary-50 fill, 1 px border; the one key node in primary."""
    fill, stroke, tc, sc = ((C["brand"]["primary"], C["brand"]["primary"], WHITE, P["100"]) if hot
                            else (P["50"], L["border"], L["fg"], L["muted"]))
    o = (f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h}" rx="8" fill="{fill}" stroke="{stroke}"/>'
         + _t(x + w / 2, y + (28 if sub else h / 2 + 5), name, 14, tc, 500, "middle"))
    if sub:
        o += _t(x + w / 2, y + 47, sub, 12, sc, 400, "middle", mono=True)
    if n is not None:
        dot = C["brand"]["accent"] if hot else C["brand"]["primary"]
        o += (f'<circle cx="{x:g}" cy="{y:g}" r="11" fill="{dot}"/>'  # white on the accent is 2.4:1, so fg there
              + _t(x, y + 4, n, 12, L["fg"] if hot else WHITE, 500, "middle", mono=True))
    return o


def _group(x, y, w, h, label) -> str:
    """A boundary or group: 1 px dashed primary-300 box, radius 10, its name inside the top-left corner."""
    return (f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="10" fill="none" stroke="{P["300"]}" '
            f'stroke-dasharray="5 4"/>' + _t(x + 14, y + 22, label, 12, L["muted"]))


def flow() -> str:
    """How `mq.py report` builds a document, as a four-step flow."""
    steps = [("检查文案", "copy_lint", False), ("写出网页", "report.py", False),
             ("检查溢出", "check_overflow", True), ("打印 PDF", "Chromium", False)]
    nw, gap, x0, y = 148, 46, 16, 70
    o = ARROW + _group(x0 - 8 + 2 * (nw + gap), 28, 2 * nw + gap + 16, 124, "在浏览器里")
    for i, (name, sub, hot) in enumerate(steps):
        x = x0 + i * (nw + gap)
        o += _node(x, y, nw, name, sub, i + 1, hot)
        if i:
            o += _arrow(x - gap, y + 32, x - 2, y + 32)
    o += _t(x0 + 2 * (nw + gap) + nw / 2, 178, "块比所在的栏宽就停止构建", 12, L["muted"], anchor="middle")
    return _svg(196, o, "mq.py report 的四个步骤：检查文案、写出网页、在浏览器里检查溢出、打印 PDF")


def _elbow(*pts) -> str:
    """A right-angled connector through the points, with an arrowhead at the last one."""
    return (f'<polyline points="{" ".join(f"{x:g},{y:g}" for x, y in pts)}" fill="none" stroke="{L["muted"]}" '
            f'stroke-width="1.5" marker-end="url(#ah)"/>')


def arch() -> str:
    """What a report build reads and writes: the user's folder, the skill folder, the output folder."""
    o = ARROW + _group(10, 10, 190, 214, "你的工作文件夹") + _group(250, 10, 260, 214, "skill 文件夹")
    o += _group(570, 10, 180, 214, "-o 指定的文件夹")
    o += _node(30, 40, 150, "文档", "doc.md") + _node(30, 140, 150, "图片", "*.png *.svg")
    o += _node(290, 40, 180, "构建", "scripts/mq.py", hot=True)
    o += _node(270, 140, 100, "样式", "tokens.css") + _node(390, 140, 100, "图表包", "charts/dist")
    o += _arrow(320, 140, 320, 106) + _arrow(440, 140, 440, 106)
    o += _arrow(180, 72, 288, 72) + _elbow((180, 172), (230, 172), (230, 92), (288, 92))
    o += _node(590, 40, 140, "网页", "*.html") + _node(590, 140, 140, "PDF", "*.pdf")
    o += _arrow(470, 72, 588, 72) + _elbow((470, 92), (540, 92), (540, 172), (588, 172))
    return _svg(234, o, "report 构建读工作文件夹里的文档和图片，用 skill 文件夹里的样式和图表包，写出网页和 PDF")


def _axes(x0, y0, x1, y1, ticks, fmt, label) -> str:
    """Horizontal grid lines in the border colour with muted tick labels on the left."""
    o = ""
    lo, hi = ticks[0], ticks[-1]
    for v in ticks:
        y = y1 - (v - lo) / (hi - lo) * (y1 - y0)
        o += f'<line x1="{x0}" y1="{y:.1f}" x2="{x1}" y2="{y:.1f}" stroke="{L["border"]}"/>'
        o += _t(x0 - 8, y + 4, fmt(v), 12, L["muted"], anchor="end")
    return o + _t(x0, y0 - 14, label, 12, L["muted"])


def scatter() -> str:
    """The primary scale: each step's luminance against its contrast with white."""
    pts = [(k, luminance(v), contrast(v, WHITE), v) for k, v in P.items()]
    first = next(k for k, _, cr, _ in pts if cr >= 4.5)
    keys = [k for k, *_ in pts]
    labelled = {keys[0], keys[-1], first, keys[keys.index(first) - 1]}
    x0, x1, y0, y1 = 64, 740, 44, 300
    X = lambda v: x0 + v * (x1 - x0)
    Y = lambda v: y1 - v / 20 * (y1 - y0)
    o = _axes(x0, y0, x1, y1, [0, 5, 10, 15, 20], lambda v: f"{v:g}", "对白底的对比度")
    o += (f'<line x1="{x0}" y1="{Y(4.5):.1f}" x2="{x1}" y2="{Y(4.5):.1f}" stroke="{L["muted"]}" stroke-dasharray="4 4"/>'
          + _t(x1, Y(4.5) - 6, "正文 4.5:1", 12, L["muted"], anchor="end"))
    for k, lum, cr, _ in pts:
        hot = cr >= 4.5
        o += (f'<circle cx="{X(lum):.1f}" cy="{Y(cr):.1f}" r="5" fill="{C["brand"]["primary"] if hot else P["300"]}" '
              f'stroke="{WHITE}" stroke-width="1.5"/>')
        if k in labelled:  # the two steps either side of 4.5:1 and the two ends
            o += _t(X(lum) + 9, Y(cr) - 7, k, 12, L["fg"] if hot else L["muted"], mono=True)
    for v in (0, 0.25, 0.5, 0.75, 1):
        o += _t(X(v), y1 + 20, f"{v:g}", 12, L["muted"], anchor="middle")
    o += _t(x1, y1 + 40, "相对亮度", 12, L["muted"], anchor="end")
    return _svg(350, o, "主色色阶十级的相对亮度和对白底对比度的散点图")


def dumbbell() -> str:
    """Each chart colour's contrast on the light and on the dark page background."""
    rows = [(f"图表色 {i + 1}", v, contrast(v, L["bg"]), contrast(v, C["dark"]["bg"])) for i, v in enumerate(C["chart"])]
    x0, x1, top, step = 120, 620, 56, 40
    X = lambda v: x0 + (v - 1) / 9 * (x1 - x0)
    a, b = C["chart"][0], C["chart"][1]
    o = _t(W - 10, 20, "差值", 12, L["muted"], anchor="end")
    for v in (1, 3, 5, 7, 9):
        x = X(v)
        o += f'<line x1="{x:.1f}" y1="{top - 8}" x2="{x:.1f}" y2="{top + step * len(rows) - 20}" stroke="{L["border"]}"/>'
        o += _t(x, top + step * len(rows), f"{v:g}", 12, L["muted"], anchor="middle", mono=True)
    for i, (name, col, lt, dk) in enumerate(rows):
        y = top + i * step
        o += f'<rect x="10" y="{y - 7}" width="14" height="14" rx="3" fill="{col}"/>' + _t(32, y + 4, name, 12)
        o += f'<line x1="{X(lt):.1f}" y1="{y}" x2="{X(dk):.1f}" y2="{y}" stroke="{P["200"]}" stroke-width="3"/>'
        o += f'<circle cx="{X(lt):.1f}" cy="{y}" r="6" fill="{a}"/><circle cx="{X(dk):.1f}" cy="{y}" r="6" fill="{b}"/>'
        if i == 0:  # name the two ends where they are, instead of a legend
            o += _t(X(lt), y - 14, "浅色底", 12, L["muted"], anchor="middle") + _t(X(dk), y - 14, "深色底", 12, L["muted"], anchor="middle")
        o += _t(W - 10, y + 4, f"{dk - lt:+.1f}", 12, anchor="end", mono=True)
    o += _t(x1, top + step * len(rows) + 20, "对比度", 12, L["muted"], anchor="end")
    return _svg(top + step * len(rows) + 30, o, "六个图表色在浅色底和深色底上的对比度哑铃图")


def heatmap() -> str:
    """Contrast between every pair of chart colours, binned onto the primary scale."""
    cols = C["chart"]
    n, cell, x0, y0 = len(cols), 52, 120, 48
    bins = [(1.5, "50"), (2, "100"), (2.5, "200"), (3, "300"), (4, "400"), (99, "500")]
    o = ""
    for i, a in enumerate(cols):
        o += f'<rect x="{x0 - 40}" y="{y0 + i * cell + 19}" width="14" height="14" rx="3" fill="{a}"/>'
        o += _t(x0 - 12, y0 + i * cell + 31, i + 1, 12, L["muted"], anchor="end", mono=True)
        o += f'<rect x="{x0 + i * cell + 19}" y="{y0 - 36}" width="14" height="14" rx="3" fill="{a}"/>'
        o += _t(x0 + i * cell + 26, y0 - 6, i + 1, 12, L["muted"], anchor="middle", mono=True)
        for j, b in enumerate(cols):
            v = round(contrast(a, b), 1)  # binned on the value printed in the cell
            step = next(k for lim, k in bins if v < lim)
            x, y = x0 + j * cell, y0 + i * cell
            o += f'<rect x="{x}" y="{y}" width="{cell - 2}" height="{cell - 2}" fill="{P[step]}"/>'
            o += _t(x + cell / 2 - 1, y + cell / 2 + 3, f"{v:.1f}", 12, WHITE if int(step) >= 400 else L["fg"], anchor="middle", mono=True)
    lx = x0 + n * cell + 40
    o += _t(lx, y0 + 12, "对比度", 12, L["muted"])
    lo = 1.0
    for k, (lim, step) in enumerate(bins):
        y = y0 + 26 + k * 28
        text = f"{lo:g} – {lim:g}" if lim < 99 else f"≥ {lo:g}"
        o += f'<rect x="{lx}" y="{y}" width="18" height="18" fill="{P[step]}"/>' + _t(lx + 28, y + 14, text, 12, mono=True)
        lo = lim
    return _svg(y0 + n * cell + 10, o, "六个图表色两两之间的对比度热力图")


SVGS = {"flow": flow, "arch": arch, "scatter": scatter, "dumbbell": dumbbell, "heatmap": heatmap}


def render() -> dict[str, str]:
    """Every sample, by file name."""
    out = {f"{name}.svg": _plain(motif.draw(fn(), 400, 400, cls="figure"), EXPORT) + "\n" for name, fn in ILLUSTRATIONS.items()}
    out["illus-key-wide.svg"] = _plain(motif.draw(illus_key_wide(), 711, 400, cls="figure"), 2000 / 711) + "\n"
    out["illustrations.svg"] = illustrations_row() + "\n"
    out |= {f"{name}.svg": fn() for name, fn in SVGS.items()}
    return out


def build() -> list[Path]:
    if THEME:
        raise SystemExit("figures.py draws the default brand into templates/figures; run it without MQ_THEME")
    OUT.mkdir(parents=True, exist_ok=True)
    written = []
    for name, svg in render().items():
        p = OUT / name
        p.write_text(svg, encoding="utf-8")
        written.append(p)
    return written


if __name__ == "__main__":
    for p in build():
        print(p.relative_to(BRAND))
