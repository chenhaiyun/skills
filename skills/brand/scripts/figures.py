"""Body figures drawn to guidelines.md (插画与配图), and the samples in templates/figures/.

    python scripts/figures.py        # build_all.sh runs it before building the guidelines

Draw a figure for a report with the Figure class, not by hand-writing SVG: it lays out the frame every
body figure shares (a 960-wide canvas in the tint colour, a centred title that states the finding, a
white panel, an optional takeaway band), takes colours from tokens, and checks the layout when saved.

    import sys; sys.path.insert(0, "<skill>/scripts")
    from figures import Figure
    f = Figure("构建只读你的文档", sub="网页和 PDF 写到 -o 指定的文件夹")
    x0, y0, x1, y1 = f.area                       # the content area inside the panel
    a = f.box(x0, y0, 200, 110, "文档", "正文、图注和数据", tag="doc.md")
    b = f.box(x0 + 300, y0, 240, 110, "构建脚本", "排版，检查文案和溢出", tag="mq.py", hot=True)
    f.arrow(a.right, b.left, label="读取")
    f.save("build.svg")                           # stops with the reason when the layout is broken

save() stops when text, a mark, a box or a line leaves the content area (24 inside the panel), two texts
or two boxes overlap, text crosses a box edge, a connector runs through text, a box or a dot or isn't
straight or right-angled, a box's text doesn't fit, more than one thing is highlighted, or a size is
below the minimum. Fix the layout, not the check. Draw everything through these methods: markup added
by hand isn't checked.

The illustrations (illus-*.svg) are flat geometry from motif.py and don't use the frame.
"""
from __future__ import annotations

import html
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import motif
from brandlib import BRAND, THEME, contrast, load_tokens, luminance

OUT = BRAND / "templates" / "figures"
T = load_tokens()
C, F = T["color"], T["font"]
P = C["primary-scale"]
L = C["light"]
PRI, ACC = C["brand"]["primary"], C["brand"]["accent"]
WHITE = "#FFFFFF"

# ------------------------------------------------------------------ the frame (guidelines.md, 配图框架)
W = 960                     # canvas width; the default height is 540 (16:9), at most W * 2 / 3
EDGE = 22                   # canvas edge to panel
TITLE, SUB, BAND_TEXT = 30, 16, 19
MIN_TEXT = 15               # 7 pt in the PDF column, 13 px on the web card
INSET = 24                  # panel edge to the content area
BAND = 52                   # takeaway band height, inside the panel's bottom edge
CANVAS, PANEL, ZONE = L["tint"], WHITE, L["bg"]
FG, MUTED, BORDER, LINE = L["fg"], L["muted"], L["border"], P["300"]


@lru_cache(maxsize=None)
def _advances(face: str):
    from fontTools.ttLib import TTFont

    font = TTFont(str(BRAND / "fonts" / f"{face}.ttf"))
    upm, cmap, hmtx = font["head"].unitsPerEm, font.getBestCmap(), font["hmtx"]
    adv = {cp: hmtx[g][0] / upm for cp, g in cmap.items()}
    font.close()
    return adv


def _face(font: str, weight: int) -> str:
    if font == "mono":
        return "JetBrainsMono-" + ("Bold" if weight >= 700 else "Medium" if weight >= 500 else "Regular")
    if font == "display":
        return "SpaceGrotesk-" + ("Bold" if weight >= 600 else "Medium")
    return "Inter-" + {400: "Regular", 500: "Medium", 600: "SemiBold"}.get(weight, "Bold" if weight > 600 else "Regular")


def text_width(s: str, size: float, font: str = "body", weight: int = 400) -> float:
    """Width of one line: Latin from the shipped font's advances, CJK and full-width forms 1 em."""
    adv = _advances(_face(font, weight))
    return sum(adv.get(ord(ch), 1.0 if ord(ch) >= 0x2E80 else 0.6) for ch in s) * size


_NO_START = set("，。、；：！？）》」』”’%")
_NO_END = set("（《「『“‘")


def wrap(s: str, width: float, size: float, font: str = "body", weight: int = 400) -> list[str]:
    """Greedy line breaks: anywhere between CJK characters, at spaces in Latin text; closing punctuation
    stays on the line before."""
    lines: list[str] = []
    for para in s.split("\n"):
        cur = ""
        for tok in re.findall(r"[⺀-￿]|[^\s⺀-￿]+|\s+", para.strip()):
            if cur and tok not in _NO_START and not tok.isspace() and \
                    text_width((cur + tok).rstrip(), size, font, weight) > width:
                carry = ""
                while cur and cur[-1] in _NO_END:  # an opening bracket or quote goes down with what it opens
                    carry, cur = cur[-1] + carry, cur[:-1]
                lines.append(cur.rstrip())
                cur = carry + tok
            else:
                cur += tok
        lines.append(cur.rstrip())
    return lines


@dataclass
class Box:
    """A placed rectangle, with the midpoints of its edges for connectors."""
    x: float
    y: float
    w: float
    h: float

    @property
    def left(self): return (self.x, self.y + self.h / 2)

    @property
    def right(self): return (self.x + self.w, self.y + self.h / 2)

    @property
    def top(self): return (self.x + self.w / 2, self.y)

    @property
    def bottom(self): return (self.x + self.w / 2, self.y + self.h)

    @property
    def x1(self): return self.x + self.w

    @property
    def y1(self): return self.y + self.h


def _overlap(a, b, pad=0.5) -> bool:
    return a[0] < b[2] - pad and b[0] < a[2] - pad and a[1] < b[3] - pad and b[1] < a[3] - pad


def _inside(a, b, pad=0.5) -> bool:
    return a[0] >= b[0] - pad and a[1] >= b[1] - pad and a[2] <= b[2] + pad and a[3] <= b[3] + pad


class Figure:
    """One body figure: canvas, title, panel and what is drawn inside the panel."""

    def __init__(self, title: str, sub: str | None = None, takeaway: str | None = None, height: float = 540):
        if not 360 <= height <= W * 2 / 3:
            raise SystemExit(f"figure height {height:g}: use 360 to {W * 2 / 3:g} (540 is 16:9)")
        self.title, self.sub, self.takeaway, self.H = title, sub, takeaway, height
        for s, size, weight, font in ((title, TITLE, 700, "display"), (sub or "", SUB, 400, "body"),
                                      (takeaway or "", BAND_TEXT, 600, "display")):
            if text_width(s, size, font, weight) > W - 2 * EDGE - 40:
                raise SystemExit(f"figure: {s!r} is longer than one line; shorten it")
        self.panel_top = 104 if sub else 80
        self.panel = (EDGE, self.panel_top, W - EDGE, height - EDGE)
        bottom = height - EDGE - (BAND if takeaway else 0)
        self.area = (EDGE + INSET, self.panel_top + INSET, W - EDGE - INSET, bottom - INSET)
        self.parts: list[str] = []
        self.texts: list[tuple] = []       # (bbox, text, over): over = drawn on purpose over a mark or cell
        self.rects: list[tuple] = []       # (bbox, kind): box, zone, group, bubble
        self.marks: list[tuple] = []       # bboxes of dots and bars
        self.segments: list[tuple] = []    # connector segments
        self.lines_free: list[tuple] = []  # leaders and data lines: kept in the area, not checked against text
        self.hot = 0

    # -------------------------------------------------------------- primitives
    def text(self, x, y, s, size=16, color=None, weight=400, anchor="start", font="body", halo=False, over=False):
        """One line of text at baseline y. color: None (fg), "muted", "primary" or a token hex."""
        if size < MIN_TEXT:
            raise SystemExit(f"figure: text {s!r} is {size:g}; the smallest is {MIN_TEXT}")
        fill = {None: FG, "muted": MUTED, "primary": PRI}.get(color, color)
        w = text_width(str(s), size, font, weight)
        x0 = x - (w / 2 if anchor == "middle" else w if anchor == "end" else 0)
        self.texts.append(((x0, y - size * 0.8, x0 + w, y + size * 0.22), str(s), over))
        fam = html.escape(F[font]["stack"])
        hl = f' stroke="{PANEL}" stroke-width="5" stroke-linejoin="round" paint-order="stroke"' if halo else ""
        self.parts.append(f'<text x="{x:g}" y="{y:g}" font-family="{fam}" font-size="{size:g}" font-weight="{weight}" '
                          f'fill="{fill}" text-anchor="{anchor}"{hl}>{html.escape(str(s))}</text>')
        return x0 + w

    def lines(self, x, y, rows, size=15, color=None, weight=400, anchor="start", lh=1.45):
        for i, r in enumerate(rows):
            if r:
                self.text(x, y + i * size * lh, r, size, color, weight, anchor)
        return y + (len(rows) - 1) * size * lh

    def _hot(self):
        self.hot += 1
        if self.hot > 1:
            raise SystemExit("figure: highlight one thing; a second hot= or note() would compete with the first")

    def box(self, x, y, w, h, name, desc="", tag=None, hot=False) -> Box:
        """A diagram box: bold name, a plain description (wrapped to fit), an optional mono tag at the bottom.
        hot=True is the one highlight: primary outline, tint fill, primary name."""
        if hot:
            self._hot()
        fill, stroke, sw, nc = (P["50"], PRI, 1.8, "primary") if hot else (ZONE, LINE, 1.2, None)
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" fill="{fill}" '
                          f'stroke="{stroke}" stroke-width="{sw}"/>')
        self.rects.append(((x, y, x + w, y + h), "box"))
        inner = w - 32
        name_rows = wrap(name, inner, 18, weight=600)
        rows = wrap(desc, inner, 15) if desc else []
        need = 18 + 18 * 1.3 * len(name_rows) + (6 + 15 * 1.45 * len(rows) if rows else 0) + (30 if tag else 14)
        if need > h + 0.5:
            raise SystemExit(f"figure: box {name!r} needs {need:.0f} of height, it has {h:g}; make it taller or wider, "
                             "or shorten the text")
        if tag and text_width(tag, 15, "mono") > inner:
            raise SystemExit(f"figure: box {name!r}: tag {tag!r} is wider than the box")
        cy = y + 18 + 18 * 0.85
        for r in name_rows:
            self.text(x + 16, cy, r, 18, nc, 600)
            cy += 18 * 1.3
        if rows:
            self.lines(x + 16, cy + 3, rows, 15, None if hot else "muted")
        if tag:
            self.text(x + 16, y + h - 13, tag, 15, "primary" if hot else "muted", font="mono")
        return Box(x, y, w, h)

    def zone(self, x, y, w, h, label=None) -> Box:
        """A filled region that holds a column of boxes (one side of a system); its name sits above it."""
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="10" fill="{ZONE}"/>')
        self.rects.append(((x, y, x + w, y + h), "zone"))
        if label:
            self.text(x + 2, y - 12, label, 16, None, 600)
        return Box(x, y, w, h)

    def group(self, x, y, w, h, label=None) -> Box:
        """A boundary drawn round boxes: 1 px dashed primary-300, its name inside the top-left corner."""
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="12" fill="none" '
                          f'stroke="{LINE}" stroke-dasharray="5 5"/>')
        self.rects.append(((x, y, x + w, y + h), "group"))
        if label:
            self.text(x + 16, y + 26, label, 15, "muted", 500)
        return Box(x, y, w, h)

    def arrow(self, *pts, label=None, at=0, side="above", dashed=False, head=True):
        """A connector through the points (straight or right-angled segments only), with an open arrowhead.
        label sits by segment `at`: above or below a horizontal one, right or left of a vertical one."""
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            if abs(ax - bx) > 0.5 and abs(ay - by) > 0.5:
                raise SystemExit(f"figure: connector {pts}: draw straight or right-angled lines, not diagonals")
            self.segments.append(((ax, ay), (bx, by)))
        d = " ".join(f"{x:g},{y:g}" for x, y in pts)
        dash = ' stroke-dasharray="4 4"' if dashed else ""
        mk = ' marker-end="url(#mq-ch)"' if head else ""
        self.parts.append(f'<polyline points="{d}" fill="none" stroke="{MUTED}" stroke-width="1.3"{dash}{mk}/>')
        if label:
            (ax, ay), (bx, by) = pts[at], pts[at + 1]
            mx, my = (ax + bx) / 2, (ay + by) / 2
            if abs(ay - by) < 0.5:
                self.text(mx, my - 8 if side == "above" else my + 20, label, 15, "muted", anchor="middle")
            else:
                self.text(mx + 8 if side == "right" else mx - 8, my + 5, label, 15, "muted",
                          anchor="start" if side == "right" else "end")

    def note(self, x, y, s, anchor="start", sub=None, leader=None):
        """The figure's one annotation of its finding, in primary; leader=(x, y) draws a line to the point."""
        self._hot()
        if leader:
            self.lines_free.append(((leader[0], leader[1]), (x, y + 6)))
            self.parts.append(f'<line x1="{leader[0]:g}" y1="{leader[1]:g}" x2="{x:g}" y2="{y + 6:g}" '
                              f'stroke="{PRI}" stroke-width="1.3"/>')
        self.text(x, y, s, 17, "primary", 600, anchor, halo=True)
        if sub:
            self.text(x, y + 22, sub, 15, "primary", 400, anchor, halo=True)

    def rule(self, x1, y1, x2, y2, dashed=True, color=None):
        """A threshold or reference line (fg, dashed); not checked against text: give labels halo=True."""
        dash = ' stroke-dasharray="4 4"' if dashed else ""
        self.parts.append(f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" stroke="{color or FG}" '
                          f'stroke-width="1.2"{dash}/>')

    def grid(self, x1, y1, x2, y2):
        self.parts.append(f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" stroke="{BORDER}"/>')

    def fill(self, x, y, w, h, color=None):
        """A flat area behind the data (a range below a threshold, a highlighted row); not checked."""
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" fill="{color or ZONE}"/>')

    def bar(self, x, y, w, h, color, track=None):
        """A bar; track= the full length, drawn behind it in the zone colour."""
        if track:
            self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{track:g}" height="{h:g}" rx="4" fill="{ZONE}"/>')
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{max(w, 0):g}" height="{h:g}" rx="4" fill="{color}"/>')
        self.marks.append((x, y, x + w, y + h))

    def dot(self, x, y, r=6, kind="solid", color=None):
        """solid (primary or color), hollow (white, muted ring) or muted (primary-300)."""
        fill, stroke = {"solid": (color or PRI, WHITE), "hollow": (WHITE, MUTED), "muted": (P["300"], WHITE)}[kind]
        sw = 1.8 if kind == "hollow" else 1.5
        self.parts.append(f'<circle cx="{x:g}" cy="{y:g}" r="{r:g}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')
        self.marks.append((x - r, y - r, x + r, y + r))

    def polyline(self, pts, color=None, width=2.5):
        self.lines_free += list(zip(pts, pts[1:]))
        d = " ".join(f"{x:g},{y:g}" for x, y in pts)
        self.parts.append(f'<polyline points="{d}" fill="none" stroke="{color or PRI}" stroke-width="{width:g}" '
                          'stroke-linejoin="round"/>')

    def stick(self, x1, y1, x2, y2, width=1.5):
        """The bar between two dots of a dumbbell."""
        self.parts.append(f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" stroke="{MUTED}" stroke-width="{width:g}"/>')

    def cell(self, x, y, w, h, step, s):
        """A heatmap cell in primary-scale `step` with a label in the higher-contrast text colour."""
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" fill="{P[step]}"/>')
        self.marks.append((x, y, x + w, y + h))
        self.text(x + w / 2, y + h / 2 + 5, s, 15, WHITE if contrast(P[step], WHITE) >= contrast(P[step], FG) else FG, 500, "middle", "mono", over=True)

    def swatch(self, x, y, color, size=16):
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{size}" height="{size}" rx="3" fill="{color}"/>')
        self.marks.append((x, y, x + size, y + size))

    def legend(self, x, y, items):
        """A boxed legend: items are (kind, label), kind as in dot()."""
        w = 44 + max(text_width(s, 15) for _, s in items)
        h = 14 + 24 * len(items)
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" fill="{WHITE}" stroke="{BORDER}"/>')
        self.rects.append(((x, y, x + w, y + h), "box"))
        for i, (kind, s) in enumerate(items):
            self.dot(x + 18, y + 19 + 24 * i, 6, kind)
            self.text(x + 32, y + 24 + 24 * i, s, 15)
        return Box(x, y, w, h)

    def speaker(self, x, y, name):
        """The role above a transcript bubble (用户, 助手, 构建)."""
        self.text(x, y, name, 15, "muted", 500)

    def bubble(self, x, y, w, s, hot=False, dashed=False, mono=False) -> Box:
        """A transcript turn, wrapped to the width; hot marks the turn the figure is about. Returns its box."""
        if hot:
            self._hot()
        font = "mono" if mono else "body"
        rows = wrap(s, w - 32, 15, font)
        h = 26 + 15 * 1.5 * len(rows)
        fill, stroke, sw = (P["50"], PRI, 1.8) if hot else (WHITE, LINE if dashed else BORDER, 1.2)
        dash = ' stroke-dasharray="5 4"' if dashed else ""
        self.parts.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" fill="{fill}" '
                          f'stroke="{stroke}" stroke-width="{sw}"{dash}/>')
        self.rects.append(((x, y, x + w, y + h), "bubble"))
        for i, r in enumerate(rows):
            if r:
                self.text(x + 16, y + 28 + i * 15 * 1.5, r, 15, None, 400, font=font)
        return Box(x, y, w, h)

    # -------------------------------------------------------------- output
    def check(self):
        bad = []
        for bb, s, _ in self.texts:
            if not _inside(bb, self.area):
                bad.append(f"text {s!r} leaves the content area {tuple(round(v) for v in self.area)}")
        for bb in self.marks:
            if not _inside(bb, self.area):
                bad.append(f"a mark at {bb[0]:.0f},{bb[1]:.0f} leaves the content area")
        for bb, kind in self.rects:
            if not _inside(bb, self.area):
                bad.append(f"a {kind} at {bb[0]:.0f},{bb[1]:.0f} leaves the content area")
        solid = [(r, k) for r, k in self.rects if k in ("box", "bubble")]
        for i, (a, ka) in enumerate(solid):
            for b, kb in solid[i + 1:]:
                if _overlap(a, b):
                    bad.append(f"a {ka} at {a[0]:.0f},{a[1]:.0f} overlaps a {kb} at {b[0]:.0f},{b[1]:.0f}")
        for (ax, ay), (bx, by) in self.segments + self.lines_free:
            if not _inside((min(ax, bx), min(ay, by), max(ax, bx), max(ay, by)), self.area, 1):
                bad.append(f"a line from {ax:.0f},{ay:.0f} to {bx:.0f},{by:.0f} leaves the content area")
        for i, (a, s, _) in enumerate(self.texts):
            for b, t, _ in self.texts[i + 1:]:
                if _overlap(a, b):
                    bad.append(f"text {s!r} overlaps {t!r}")
            for r, kind in self.rects:
                if _overlap(a, r) and not _inside(a, r, 1):
                    bad.append(f"text {s!r} crosses the edge of a {kind}")
        for a, s, over in self.texts:
            if not over and any(_overlap(a, m, 1) for m in self.marks):
                bad.append(f"text {s!r} sits on a bar, dot or cell")
        for (ax, ay), (bx, by) in self.segments:
            seg = (min(ax, bx) - 0.6, min(ay, by) - 0.6, max(ax, bx) + 0.6, max(ay, by) + 0.6)
            for a, s, _ in self.texts:
                if _overlap(seg, a, 1.5):
                    bad.append(f"a connector runs through {s!r}")
            for r, kind in self.rects:
                if kind in ("box", "bubble") and _overlap(seg, r, 3):
                    bad.append(f"a connector runs through a {kind} at {r[0]:.0f},{r[1]:.0f}")
            for m in self.marks:
                if _overlap(seg, m, 1):
                    bad.append(f"a connector runs through a mark at {m[0]:.0f},{m[1]:.0f}")
        if bad:
            raise SystemExit(f"figure {self.title!r}:\n  " + "\n  ".join(dict.fromkeys(bad)))

    def svg(self) -> str:
        self.check()
        x0, y0, x1, y1 = self.panel
        head = [f'<rect width="{W}" height="{self.H:g}" fill="{CANVAS}"/>',
                _txt(W / 2, 54, self.title, TITLE, FG, 700, "middle", "display")]
        if self.sub:
            head.append(_txt(W / 2, 86, self.sub, SUB, FG, 400, "middle", "body"))
        head.append(f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="14" fill="{PANEL}"/>')
        if self.takeaway:
            b = y1 - BAND
            head.append(f'<path d="M{x0} {b}H{x1}V{y1 - 14}a14 14 0 0 1-14 14H{x0 + 14}a14 14 0 0 1-14-14Z" '
                        f'fill="{ACC}" fill-opacity="0.22"/>')
            head.append(_txt(W / 2, b + 33, self.takeaway, BAND_TEXT, FG, 600, "middle", "display"))
        defs = (f'<defs><marker id="mq-ch" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" '
                f'orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="{MUTED}" stroke-width="1.6" '
                f'stroke-linecap="round" stroke-linejoin="round"/></marker></defs>')
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {self.H:g}" width="{W}" height="{self.H:g}" '
                f'role="img" aria-label="{html.escape(self.title)}" data-mq-frame="1">{defs}{"".join(head)}'
                f'{"".join(self.parts)}</svg>\n')

    def save(self, path) -> Path:
        p = Path(path)
        p.write_text(self.svg(), encoding="utf-8")
        return p


def _txt(x, y, s, size, fill, weight, anchor, font):
    return (f'<text x="{x:g}" y="{y:g}" font-family="{html.escape(F[font]["stack"])}" font-size="{size}" '
            f'font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{html.escape(s)}</text>')


class Axes:
    """A plot area inside a figure: maps values to positions and draws ticks, grid lines and axis names."""

    def __init__(self, fig: Figure, box, x=(0, 1), y=(0, 1)):
        self.f, (self.x0, self.y0, self.x1, self.y1) = fig, box
        self.xr, self.yr = x, y

    def X(self, v):
        lo, hi = self.xr
        return self.x0 + (v - lo) / (hi - lo) * (self.x1 - self.x0)

    def Y(self, v):
        lo, hi = self.yr
        return self.y1 - (v - lo) / (hi - lo) * (self.y1 - self.y0)

    def xticks(self, ticks, fmt=lambda v: f"{v:g}", grid=False, label=None, strong=()):
        for v in ticks:
            if grid:
                self.f.grid(self.X(v), self.y0, self.X(v), self.y1)
            self.f.text(self.X(v), self.y1 + 24, fmt(v), 15, None if v in strong else "muted",
                        600 if v in strong else 400, "middle")
        if label:
            self.f.text((self.x0 + self.x1) / 2, self.y1 + 50, label, 15, "muted", anchor="middle")

    def yticks(self, ticks, fmt=lambda v: f"{v:g}", grid=True, label=None):
        for v in ticks:
            if grid:
                self.f.grid(self.x0, self.Y(v), self.x1, self.Y(v))
            self.f.text(self.x0 - 12, self.Y(v) + 5, fmt(v), 15, "muted", anchor="end")
        if label:
            self.f.text(self.x0 - 12 - 24, self.y0 - 18, label, 15, "muted")


# ------------------------------------------------------------------ illustrations (rect/line/poly only)
def illus_key() -> list[tuple]:
    """Permissions: a key whose bow is the Magic monogram, on grid paper; a flat panel beside it."""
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
ROW = 760            # width of the three illustrations side by side on the guidelines page


def illustrations_row() -> str:
    """The three illustrations side by side, for the guidelines page."""
    gap, k = 20, (ROW - 40) / 3 / 400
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
    return _plain(motif.draw(items, ROW, 400 * k, cls="figure"))


def _plain(svg: str, scale: float = 1) -> str:
    """A stand-alone file: no class, and an explicit size (the export size) so an <img> knows its ratio."""
    w, h = (float(v) for v in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups())
    return (svg.replace(' class="figure"', "").replace(' preserveAspectRatio="xMidYMid slice"', "")
            .replace(' aria-hidden="true"', f' width="{round(w * scale)}" height="{round(h * scale)}"', 1))


# ------------------------------------------------------------------ samples drawn with Figure
NAMES = ["海蓝", "湖蓝", "冰蓝", "靛蓝", "雾蓝", "蓝灰"]  # the chart colours in order, as guidelines.md names them


def flow() -> Figure:
    """How `mq.py report` builds a document."""
    f = Figure("一份报告从 Markdown 到 PDF 要过四步", sub="前一步没过，后面就不跑",
               takeaway="一条命令跑完四步：mq.py report doc.md")
    steps = [("检查文案", "禁用词和套话，有一个就停", "copy_lint.py"),
             ("写出网页", "Markdown 转成 HTML，套上品牌样式", "report.py"),
             ("检查溢出", "量每一块的宽度，超出栏宽就停", "check_overflow"),
             ("打印 PDF", "把同一份网页按 A4 分页打印", "Chromium")]
    x0, y0, x1, _ = f.area
    gap = 40
    bw, bh = (x1 - x0 - 3 * gap - 14) / 4, 150   # the group reaches 14 past the last box
    gy = y0 + (f.area[3] - y0 - (bh + 98)) / 2   # the group and its boxes, centred in the area
    by = gy + 84
    f.group(x0 + 2 * (bw + gap) - 14, gy, 2 * bw + gap + 28, bh + 98, "在浏览器里")
    boxes = []
    for i, (name, desc, tag) in enumerate(steps):
        x = x0 + i * (bw + gap)
        f.text(x, by - 12, f"第 {i + 1} 步", 15, "primary" if i == 2 else "muted", 500)
        boxes.append(f.box(x, by, bw, bh, name, desc, tag, hot=i == 2))
        if i:
            f.arrow((boxes[i - 1].x1 + 4, by + bh / 2), (x - 4, by + bh / 2))
    return f


def arch() -> Figure:
    """What a report build reads and writes."""
    f = Figure("构建只读你的文档和 skill 自带的文件", sub="网页和 PDF 写到 -o 指定的文件夹，你的文件不会被改动")
    x0, y0, x1, y1 = f.area
    top = y0 + 34
    cols = [f.zone(x0, top, 236, y1 - top, "你的文件夹"), f.zone(x0 + 276, top, 316, y1 - top, "skill 自带"),
            f.zone(x1 - 236, top, 236, y1 - top, "-o 指定的文件夹")]
    a, mid, out = cols
    bh, r1 = 108, top + 22
    r2 = y1 - 22 - bh
    doc = f.box(a.x + 20, r1, a.w - 40, bh, "文档", "正文、图注和数据", "doc.md")
    img = f.box(a.x + 20, r2, a.w - 40, bh, "图片", "截图和导出的图", "*.png *.svg")
    build = f.box(mid.x + 20, r1, mid.w - 40, bh, "构建脚本", "排版，检查文案和溢出", "scripts/mq.py", hot=True)
    css = f.box(mid.x + 20, r2, 130, bh, "样式", "颜色和字体", "tokens.css")
    charts = f.box(mid.x1 - 150, r2, 130, bh, "图表包", "画图表", "charts/")
    web = f.box(out.x + 20, r1, out.w - 40, bh, "网页", "图片内嵌，一个文件", "*.html")
    pdf = f.box(out.x + 20, r2, out.w - 40, bh, "PDF", "A4，可以打印", "*.pdf")
    f.arrow((doc.x1 + 2, doc.y + 40), (build.x - 4, doc.y + 40), label="读取")
    f.arrow((img.x1 + 2, img.y + 54), (a.x1 + 20, img.y + 54), (a.x1 + 20, build.y + 76), (build.x - 4, build.y + 76))
    f.arrow((css.top[0], css.y - 2), (css.top[0], build.y1 + 4), label="套用", side="left")
    f.arrow((charts.top[0], charts.y - 2), (charts.top[0], build.y1 + 4), label="调用", side="right")
    f.arrow((build.x1 + 2, build.y + 40), (web.x - 4, web.y + 40), label="写出")
    f.arrow((build.x1 + 2, build.y + 76), (mid.x1 + 20, build.y + 76), (mid.x1 + 20, pdf.y + 54), (pdf.x - 4, pdf.y + 54))
    return f


def scatter() -> Figure:
    """The primary scale: each step's luminance against its contrast with white."""
    first = next(k for k, v in P.items() if contrast(v, WHITE) >= 4.5)
    f = Figure(f"主色色阶从 {first} 起能在白底上写小字", sub="十级色阶的相对亮度和对白底的对比度")
    x0, y0, x1, y1 = f.area
    ax = Axes(f, (x0 + 56, y0 + 30, x1 - 12, y1 - 56), x=(0, 1), y=(0, 20))
    ax.yticks([0, 5, 10, 15, 20], label="对白底的对比度")
    ax.xticks([0, 0.25, 0.5, 0.75, 1], label="相对亮度")
    f.fill(ax.x0, ax.Y(4.5), ax.x1 - ax.x0, ax.y1 - ax.Y(4.5))
    f.rule(ax.x0, ax.Y(4.5), ax.x1, ax.Y(4.5))
    f.text(ax.x0 + 12, ax.Y(4.5) + 24, "低于 4.5:1，只做底色和线", 15, "muted")
    pts = [(k, luminance(v), contrast(v, WHITE)) for k, v in P.items()]
    for k, lum, cr in pts:
        f.dot(ax.X(lum), ax.Y(cr), 7 if k == first else 5.5, "solid" if cr >= 4.5 else "muted")
        if k != first:
            f.text(ax.X(lum) + 10, ax.Y(cr) - 8, k, 15, "muted", halo=True)
    lum_first, ratio = next((lum, cr) for k, lum, cr in pts if k == first)
    f.note(ax.X(lum_first) + 46, ax.Y(ratio) - 76, f"{first} 是第一个过线的", sub=f"对白底 {ratio:.1f}:1，能写小字",
           leader=(ax.X(lum_first) + 6, ax.Y(ratio) - 8))
    return f


def dumbbell() -> Figure:
    """Each chart colour's contrast on the light and on the dark page background."""
    f = Figure(f"海蓝在深色页面上只有 {contrast(C['chart'][0], C['dark']['bg']):.1f}:1",
               sub="六个图表色对两种页面背景的对比度；深色页面改用亮海蓝")
    rows = [(n, contrast(c, L["bg"]), contrast(c, C["dark"]["bg"])) for n, c in zip(NAMES, C["chart"])]
    x0, y0, x1, y1 = f.area
    ax = Axes(f, (x0 + 70, y0 + 34, x1 - 120, y1 - 56), x=(1, 10))
    step = (ax.y1 - ax.y0) / (len(rows) - 1)
    ax.xticks([1, 3, 4.5, 7, 10], grid=True, label="对页面背景的对比度", strong=(4.5,))
    f.fill(x0, ax.y0 - 20, x1 - x0, 40, P["50"])
    for i, (n, lt, dk) in enumerate(rows):
        y = ax.y0 + i * step
        f.text(ax.x0 - 18, y + 5, n, 16, None, 600 if i == 0 else 400, "end")
        f.stick(ax.X(lt), y, ax.X(dk), y)
        f.dot(ax.X(lt), y, 6.5, "solid")
        f.dot(ax.X(dk), y, 6.5, "hollow")
        f.text(ax.X(max(lt, dk)) + 14, y + 5, f"浅 {lt:.1f}  深 {dk:.1f}", 15, None, 500, font="mono", halo=True)
    f.legend(x1 - 150, ax.y0 + 3 * step - 14, [("solid", "浅色页面"), ("hollow", "深色页面")])
    return f


def heatmap() -> Figure:
    """Contrast between every pair of chart colours, binned onto the primary scale."""
    f = Figure("图表色两两之间大多不到 3:1", sub="所以系列要靠位置和直接标注区分，不能只靠颜色", height=600)
    cols = C["chart"]
    x0, y0, x1, y1 = f.area
    n = len(cols)
    cell = min((y1 - y0 - 40) / n, 64)
    gx = x0 + 150
    gy = y0 + 40
    bins = [(1.5, "50"), (2, "100"), (2.5, "200"), (3, "300"), (4, "400"), (99, "500")]
    for i, a in enumerate(cols):
        f.swatch(gx - 40, gy + i * cell + cell / 2 - 8, a)
        f.text(gx - 50, gy + i * cell + cell / 2 + 5, NAMES[i], 15, "muted", anchor="end")
        f.swatch(gx + i * cell + cell / 2 - 8, gy - 30, a)
        for j, b in enumerate(cols):
            v = round(contrast(a, b), 1)  # binned on the value printed in the cell
            f.cell(gx + j * cell, gy + i * cell, cell - 2, cell - 2, next(k for lim, k in bins if v < lim), f"{v:.1f}")
    lx = gx + n * cell + 40
    f.text(lx, gy - 14, "对比度", 15, "muted")
    lo = 1.0
    for k, (lim, step) in enumerate(bins):
        y = gy + 6 + k * 34
        f.swatch(lx, y, P[step], 20)
        f.text(lx + 32, y + 16, f"{lo:g} – {lim:g}" if lim < 99 else f"≥ {lo:g}", 15, font="mono")
        lo = lim
    return f


def transcript() -> Figure:
    """Building the example report: the request, what copy_lint printed, and the reply."""
    f = Figure("文案检查会提醒数据条缺来源", sub="构建 templates/report/example-report.md 时 copy_lint 的输出", height=530)
    x0, y0, x1, y1 = f.area
    w = x1 - x0
    f.speaker(x0, y0 + 16, "用户")
    a = f.bubble(x0, y0 + 28, w, "把 example-report.md 做成网页和 PDF。")
    f.speaker(x0, a.y1 + 34, "构建")
    b = f.bubble(x0, a.y1 + 46, w, COPY_WARNING, hot=True, mono=True)
    f.speaker(x0, b.y1 + 34, "助手")
    f.bubble(x0, b.y1 + 46, w, "网页和 PDF 都写好了，有一条提醒：数据条里的三个比值要写来源。它们都按 tokens.json 算出，"
             "我在下面补一句再构建。", dashed=True)
    return f


# What copy_lint prints for templates/report/example-report.md (scripts/copy_lint.py), line by line.
COPY_WARNING = ("== example-report.md  0 FAIL, 1 WARN\n"
                "WARN stat-strip     数据条：只放有来源的事实，否则把数字写进它要证明的句子里\n"
                "- 1 处 .stats")

SAMPLES = {"flow": flow, "arch": arch, "scatter": scatter, "dumbbell": dumbbell, "heatmap": heatmap,
           "transcript": transcript}


def render() -> dict[str, str]:
    """Every sample, by file name."""
    out = {f"{name}.svg": _plain(motif.draw(fn(), 400, 400, cls="figure"), EXPORT) + "\n" for name, fn in ILLUSTRATIONS.items()}
    out["illus-key-wide.svg"] = _plain(motif.draw(illus_key_wide(), 711, 400, cls="figure"), 2000 / 711) + "\n"
    out["illustrations.svg"] = illustrations_row() + "\n"
    out |= {f"{name}.svg": fn().svg() for name, fn in SAMPLES.items()}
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
