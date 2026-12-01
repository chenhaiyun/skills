"""Cover motif: the logo's cut square on grid paper and flat brand panels, seeded by the document title.

The same title always gives the same picture, and different titles give different ones, so a cover
needs no extra field. shapes() is the one geometry; svg() draws it for HTML and PDF, and deck_pptx.py
draws the same shapes as native PowerPoint shapes. figures.py builds its sample illustrations from the
same pieces (grid(), _mark(), draw()).

Rules the generator keeps (guidelines.md, 封面图形):
  - colours come from tokens: the primary scale, secondary, the chart blue and, once at most, the accent
  - the area is split into 2 or 3 panels along its long side: grid paper with one large mark, a flat
    brand panel with one white mark, and a field of small marks with one picked out in the accent
  - every shape stays inside its panel
"""
from __future__ import annotations

import hashlib
import random
import re

from brandlib import MARK_BODY, MARK_TAIL, MARK_VIEW, load_tokens


def _points(path: str) -> list[tuple[float, float]]:
    """Corner points of an absolute M/H/V/L/Z path such as the logo's mark."""
    pts: list[tuple[float, float]] = []
    x = y = 0.0
    if re.search(r"[^MHVLZ0-9.\s-]", path):
        raise SystemExit(f"motif: the mark path {path!r} uses commands other than absolute M/H/V/L/Z")
    for cmd, args in re.findall(r"([MHVLZ])([^MHVLZ]*)", path):
        nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", args)]
        if cmd in "ML":
            x, y = nums[0], nums[1]
        elif cmd == "H":
            x = nums[0]
        elif cmd == "V":
            y = nums[0]
        elif cmd == "Z":
            continue
        pts.append((x, y))
    return pts


BODY, TAIL = _points(MARK_BODY), _points(MARK_TAIL)


def _mark(x: float, y: float, size: float, fill: str, tail: bool = True) -> list[tuple]:
    """The logo mark with its top-left corner at (x, y); `size` is the whole mark, tail included."""
    k = size / MARK_VIEW
    out = [("poly", [(x + px * k, y + py * k) for px, py in BODY], fill)]
    if tail:
        out.append(("poly", [(x + px * k, y + py * k) for px, py in TAIL], fill))
    return out


def _palette(dark: bool) -> dict:
    c = load_tokens()["color"]
    p = c["primary-scale"]
    if dark:
        return {"grid_bg": c["dark"]["bg"], "grid_line": c["dark"]["border"], "big": c["dark"]["primary"],
                "flat": [c["brand"]["primary"]], "field": c["dark"]["surface"],
                "small": p["400"], "accent": c["brand"]["accent"]}
    return {"grid_bg": p["50"], "grid_line": p["200"], "big": c["brand"]["primary"],
            "flat": [c["brand"]["primary"], c["brand"]["secondary"], c["chart"][3]], "field": p["100"],
            "small": p["300"], "accent": c["brand"]["accent"]}


def grid(x: float, y: float, w: float, h: float, step: float, bg: str, line: str) -> list[tuple]:
    """Grid paper: a filled box ruled every `step`, with lines 1/40 of the step wide."""
    out: list[tuple] = [("rect", x, y, w, h, bg)]
    gx = x + step
    while gx < x + w - step * 1e-3:
        out.append(("line", gx, y, gx, y + h, line, step / 40))
        gx += step
    gy = y + step
    while gy < y + h - step * 1e-3:
        out.append(("line", x, gy, x + w, gy, line, step / 40))
        gy += step
    return out


def shapes(seed: str, w: float, h: float, dark: bool = False) -> list[tuple]:
    """Shapes filling a w x h box: ("rect", x, y, w, h, fill), ("line", x1, y1, x2, y2, stroke, width),
    ("poly", [(x, y), ...], fill). Units are whatever w and h are in."""
    if not (w > 0 and h > 0):
        raise SystemExit(f"motif: the area must be wider and taller than 0; got {w} x {h}")
    pal = _palette(dark)
    seed = " ".join(seed.replace("[[", "").replace("]]", "").split())  # same seed however a builder wraps the title
    rng = random.Random(int.from_bytes(hashlib.sha256(seed.encode("utf-8")).digest()[:8], "big"))
    n = rng.choice((2, 3))
    along_x = w >= h
    span = w if along_x else h
    cuts = [0.0] + sorted(span * (i / n + rng.uniform(-0.06, 0.06)) for i in range(1, n)) + [span]
    kinds = ["grid", "flat", "field"]
    rng.shuffle(kinds)
    step = min(w, h) / 9
    out: list[tuple] = []
    for i in range(n):
        a, b = cuts[i], cuts[i + 1]
        x, y, pw, ph = (a, 0.0, b - a, h) if along_x else (0.0, a, w, b - a)
        kind = kinds[i]
        if kind == "grid":
            out += grid(x, y, pw, ph, step, pal["grid_bg"], pal["grid_line"])
            s = min(pw, ph) * 0.46
            mx = x + rng.uniform(0.12 * pw, max(0.12 * pw, pw - s - 0.12 * pw))
            my = y + rng.uniform(0.12 * ph, max(0.12 * ph, ph - s - 0.12 * ph))
            out += _mark(mx, my, s, pal["big"])
        elif kind == "flat":
            out.append(("rect", x, y, pw, ph, rng.choice(pal["flat"])))
            s = min(pw, ph) * 0.5
            out += _mark(x + (pw - s) / 2, y + (ph - s) / 2, s, "#FFFFFF")
        else:
            out.append(("rect", x, y, pw, ph, pal["field"]))
            s = min(pw, ph) / 5
            cols, rows = max(1, int(pw / (s * 1.7))), max(1, int(ph / (s * 1.7)))
            gap_x, gap_y = (pw - cols * s) / (cols + 1), (ph - rows * s) / (rows + 1)
            pick = rng.randrange(cols * rows)
            for r in range(rows):
                for c in range(cols):
                    on = r * cols + c == pick
                    out += _mark(x + gap_x + c * (s + gap_x), y + gap_y + r * (s + gap_y), s,
                                 pal["accent"] if on else pal["small"], tail=on)
    return out


def svg(seed: str, w: float, h: float, dark: bool = False, cls: str = "motif") -> str:
    """Inline SVG of shapes(); it scales to its box and crops rather than stretches the marks."""
    return draw(shapes(seed, w, h, dark), w, h, cls)


def draw(items: list[tuple], w: float, h: float, cls: str = "motif") -> str:
    """SVG of rect/line/poly shapes in a w x h box (figures.py draws its illustrations with it too)."""
    parts = []
    for sh in items:
        if sh[0] == "rect":
            _, x, y, rw, rh, fill = sh
            parts.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{rw:.2f}" height="{rh:.2f}" fill="{fill}"/>')
        elif sh[0] == "line":
            _, x1, y1, x2, y2, stroke, lw = sh
            parts.append(f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" stroke="{stroke}" '
                         f'stroke-width="{lw:.3f}"/>')
        else:
            pts = " ".join(f"{px:.2f},{py:.2f}" for px, py in sh[1])
            parts.append(f'<polygon points="{pts}" fill="{sh[2]}"/>')
    return (f'<svg class="{cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" '
            f'preserveAspectRatio="xMidYMid slice" aria-hidden="true">{"".join(parts)}</svg>')
