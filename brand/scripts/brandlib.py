"""Shared helpers for the MingfeiQ brand build: token loading, color math, logo geometry."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

BRAND = Path(__file__).resolve().parents[1]
TOKENS_PATH = BRAND / "tokens" / "tokens.json"
FONTS = BRAND / "fonts"

# Optional colour variant: MQ_THEME=moss merges tokens/themes/moss.json over tokens.json
# and sends generated files to brand/variants/moss/ instead of the default locations.
THEME = os.environ.get("MQ_THEME", "").strip() or None


def _merge(base: dict, over: dict, where: str = "") -> dict:
    """Theme values over the base; a key the base does not have is a typo and stops the build."""
    out = dict(base)
    for k, v in over.items():
        if k not in base and not k.startswith("$"):
            raise SystemExit(f"MQ_THEME={THEME}: unknown token {where}{k} (tokens.json has no such key)")
        out[k] = _merge(base[k], v, f"{where}{k}.") if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


def load_tokens() -> dict:
    tokens = json.loads(TOKENS_PATH.read_text(encoding="utf-8"))
    if THEME:
        path = BRAND / "tokens" / "themes" / f"{THEME}.json"
        if not path.exists():
            raise SystemExit(f"MQ_THEME={THEME}: {path} not found")
        tokens = _merge(tokens, json.loads(path.read_text(encoding="utf-8")))
    return tokens


def width(text: str) -> int:
    """Display width of slide text: a CJK character counts 2, [[...]] marks count nothing."""
    import unicodedata

    plain = str(text).replace("[[", "").replace("]]", "")
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1 for ch in plain)


def variant_dir() -> Path | None:
    """Output folder for the active variant, or None for the default brand."""
    return BRAND / "variants" / THEME if THEME else None


def css_path() -> Path:
    v = variant_dir()
    return v / "tokens.css" if v else BRAND / "tokens" / "tokens.css"


def logo_dir() -> Path:
    v = variant_dir()
    return v / "logo" if v else BRAND / "logo"


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _lin(v: float) -> float:
    v /= 255
    return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4


def luminance(h: str) -> float:
    r, g, b = (_lin(c) for c in hex_to_rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


# ---------------------------------------------------------------- logo geometry
# The mark: a square with its bottom-right corner cut away; the cut corner
# "flies" off along the diagonal (飞), reading as the tail of a Q.
MARK_VIEW = 112
MARK_BODY = "M0 0H100V62L62 100H0Z"
MARK_TAIL = "M112 74V112H74Z"


def mark_svg(color: str, tail: str | None = None, size: int | None = None) -> str:
    dim = f' width="{size}" height="{size}"' if size else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {MARK_VIEW} {MARK_VIEW}"{dim}>'
        f'<path d="{MARK_BODY}" fill="{color}"/>'
        f'<path d="{MARK_TAIL}" fill="{tail or color}"/></svg>'
    )


def text_paths(text: str, font_file: Path, tracking_em: float = 0.0):
    """Return (list of (char, svg_path_d, x_offset)), advance width, units-per-em, cap height.

    Glyph outlines are emitted in font units with y flipped (SVG y-down, baseline at 0).
    Also returns (y_top, y_bottom): the ink extent in that flipped space.
    """
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont

    font = TTFont(str(font_file))
    upm = font["head"].unitsPerEm
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    hmtx = font["hmtx"]
    cap = getattr(font["OS/2"], "sCapHeight", int(upm * 0.7))
    x = 0.0
    out = []
    y_top, y_bot = 0.0, 0.0
    for ch in text:
        gname = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[gname].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        out.append((ch, pen.getCommands(), x))
        bp = BoundsPen(gs)
        gs[gname].draw(bp)
        if bp.bounds:
            y_top, y_bot = min(y_top, -bp.bounds[3]), max(y_bot, -bp.bounds[1])
        x += hmtx[gname][0] + tracking_em * upm
    return out, x - tracking_em * upm, upm, cap, (y_top, y_bot)


DARK_VARS = ("bg", "surface", "border", "muted", "fg", "primary")  # mirrored at :root as --mq-dark-*


def token_placeholders(src: str) -> str:
    """{{color.brand.primary}} -> token value (hex in lower case); {{contrast:a|b}} -> ratio, one decimal;
    {{var:color.light.bg}} -> the CSS variable tokens.css defines for that token, e.g. var(--mq-bg).

    Lets documents such as guidelines.md quote live token values instead of hand-copied hex codes.
    A path that does not exist stops the build and names the placeholder. Write \\{{...}} to show one literally.
    """
    tokens = load_tokens()

    def look(path: str):
        path = path.strip()
        if path.startswith("#"):
            return path
        node = tokens
        try:
            for part in path.split("."):
                node = node[int(part)] if isinstance(node, list) else node[part]
        except (KeyError, IndexError, ValueError, TypeError):
            raise SystemExit(f"token placeholder: {path!r} is not a path in tokens.json")
        return node

    def css_var(path: str) -> str:
        """Token path -> the CSS variable tokens.css defines for it."""
        look(path)  # the token must exist
        group, _, key = path.removeprefix("color.").partition(".")
        names = {"brand": key, "light": key, "semantic": key, "dark": f"dark-{key}",
                 "primary-scale": f"primary-{key}", "chart": f"chart-{int(key) + 1}" if key.isdigit() else None}
        if group == "dark" and key not in DARK_VARS:
            raise SystemExit(f"token placeholder: var:{path}: tokens.css only mirrors dark {', '.join(DARK_VARS)}")
        if not names.get(group):
            raise SystemExit(f"token placeholder: var:{path} has no CSS variable (use a color.* token)")
        return f"var(--mq-{names[group]})"

    def repl(m):
        expr = m.group(1).strip()
        if expr.startswith("var:"):
            return css_var(expr[4:].strip())
        if expr.startswith("contrast:"):
            a, b = expr[len("contrast:"):].split("|")
            return f"{contrast(look(a), look(b)):.1f}"
        v = str(look(expr))
        return v.lower() if re.fullmatch(r"#[0-9A-Fa-f]{3,8}", v) else v  # hex reads as a value, not a capital label

    # \{{...}} is a literal (documentation that shows the syntax); everything else is filled in
    return re.sub(r"(?<!\\)\{\{([^{}]+)\}\}", repl, src).replace("\\{{", "{{")
