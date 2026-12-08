"""Build tokens.css and all logo files (SVG + PNG) from tokens.json.

Usage: python scripts/build_assets.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import os  # noqa: E402

from brandlib import (  # noqa: E402
    BRAND, DARK_VARS, FONTS, MARK_BODY, MARK_TAIL, MARK_VIEW, css_path, load_tokens, logo_dir, mark_svg, text_paths,
)

LOGO = logo_dir()
PNG = LOGO / "png"


# ------------------------------------------------------------------ tokens.css
def build_css(t: dict) -> Path:
    c = t["color"]
    lines = ["/* Generated from tokens.json by build_assets.py. Do not edit by hand. */"]
    out = css_path()
    out.parent.mkdir(parents=True, exist_ok=True)
    lines.append(_font_faces(Path(os.path.relpath(FONTS, out.parent)).as_posix()))
    root = {
        "--mq-primary": c["brand"]["primary"],
        "--mq-primary-text": c["brand"]["primary-text"],
        "--mq-secondary": c["brand"]["secondary"],
        "--mq-accent": c["brand"]["accent"],
        **{f"--mq-primary-{k}": v for k, v in c["primary-scale"].items()},
        **{f"--mq-chart-{i + 1}": v for i, v in enumerate(c["chart"])},
        **{f"--mq-{k}": v for k, v in c["semantic"].items()},
        "--mq-font-display": t["font"]["display"]["stack"],
        "--mq-font-body": t["font"]["body"]["stack"],
        "--mq-font-mono": t["font"]["mono"]["stack"],
        **{f"--mq-radius-{k}": f"{v}px" for k, v in t["layout"]["radius-px"].items()},
        "--mq-chart-muted": c["primary-scale"]["200"],  # non-highlighted bars
        "--mq-ink": c["dark"]["bg"],  # dark-mode bg/fg, usable inside light pages (code blocks etc.)
        "--mq-ink-fg": c["dark"]["fg"],
        "--mq-on-primary": "#FFFFFF",  # text on brand-colour surfaces
        **{f"--mq-dark-{k}": c["dark"][k] for k in DARK_VARS},
    }
    mode = lambda m: {f"--mq-{k}": v for k, v in c[m].items()}  # noqa: E731
    dark_chart = {  # the primary is too dark to read on dark backgrounds: lift series 1
        "--mq-chart-1": c["dark"]["primary"],
        "--mq-chart-muted": _mix(c["dark"]["primary"], c["dark"]["bg"], 0.62),
    }
    lines.append(":root {\n" + _decls({**root, **mode("light")}) + "}")
    lines.append('[data-theme="dark"] {\n' + _decls({**mode("dark"), **dark_chart}) + "}")
    out.write_text("\n\n".join(lines) + "\n", encoding="utf-8")
    return out


def _mix(a: str, b: str, t: float) -> str:
    from brandlib import hex_to_rgb

    return "#%02X%02X%02X" % tuple(round(x * (1 - t) + y * t) for x, y in zip(hex_to_rgb(a), hex_to_rgb(b)))


def _decls(d: dict) -> str:
    return "".join(f"  {k}: {v};\n" for k, v in d.items())


def _font_faces(rel: str) -> str:
    faces = [
        ("Space Grotesk", "SpaceGrotesk-Medium.ttf", 500),
        ("Space Grotesk", "SpaceGrotesk-Bold.ttf", 700),
        ("Inter", "Inter-Regular.ttf", 400),
        ("Inter", "Inter-Medium.ttf", 500),
        ("Inter", "Inter-SemiBold.ttf", 600),
        ("Inter", "Inter-Bold.ttf", 700),
        ("JetBrains Mono", "JetBrainsMono-Regular.ttf", 400),
        ("JetBrains Mono", "JetBrainsMono-Medium.ttf", 500),
        ("JetBrains Mono", "JetBrainsMono-Bold.ttf", 700),
    ]
    return "\n".join(
        f"@font-face {{ font-family: '{fam}'; src: url('{rel}/{f}') format('truetype'); "
        f"font-weight: {w}; font-style: normal; font-display: swap; }}"
        for fam, f, w in faces
    )


# ------------------------------------------------------------------ logos
def wordmark_group(text_color: str, accent_color: str):
    """SVG <g> for 'Magic' in font units (baseline y=0). Returns (svg, width, cap, ink)."""
    glyphs, width, _upm, cap, ink = text_paths(load_tokens()["$meta"]["brand"], FONTS / "SpaceGrotesk-Bold.ttf", tracking_em=-0.01)
    parts = []
    for ch, d, _x in glyphs:
        parts.append(f'<path d="{d}" fill="{accent_color if ch == "M" else text_color}"/>')
    return "".join(parts), width, cap, ink


def lockup_svg(text_color: str, accent_color: str, mark_color: str, pad: float = 0) -> str:
    g, width, cap, ink = wordmark_group(text_color, accent_color)
    m = cap * 1.22  # mark height, a touch taller than the capitals
    gap = m * 0.42
    s = m / MARK_VIEW
    # vertically centre the mark on the capitals: caps span y in [-cap, 0]
    my = -cap / 2 - m / 2
    total_w = m + gap + width
    top = min(my, ink[0])
    h = max(my + m, ink[1]) - top
    vb = f"{-pad:.1f} {top - pad:.1f} {total_w + 2 * pad:.1f} {h + 2 * pad:.1f}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">'
        f'<g transform="translate(0 {my:.2f}) scale({s:.5f})">'
        f'<path d="{MARK_BODY}" fill="{mark_color}"/><path d="{MARK_TAIL}" fill="{mark_color}"/></g>'
        f'<g transform="translate({m + gap:.2f} 0)">{g}</g></svg>'
    )


def wordmark_svg(text_color: str, accent_color: str) -> str:
    g, width, _cap, ink = wordmark_group(text_color, accent_color)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {ink[0]:.0f} {width:.0f} {ink[1] - ink[0]:.0f}">{g}</svg>'


def avatar_svg(bg: str, mark: str) -> str:
    inner = 0.5  # mark occupies 50% of the tile
    off = (1 - inner) / 2 * 512
    s = inner * 512 / MARK_VIEW
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
        f'<rect width="512" height="512" fill="{bg}"/>'
        f'<g transform="translate({off:.1f} {off:.1f}) scale({s:.4f})">'
        f'<path d="{MARK_BODY}" fill="{mark}"/><path d="{MARK_TAIL}" fill="{mark}"/></g></svg>'
    )


def build_logos(t: dict) -> list[Path]:
    c = t["color"]
    P, DP = c["brand"]["primary"], c["dark"]["primary"]
    FG, DFG = c["light"]["fg"], c["dark"]["fg"]
    LBG, DBG = c["light"]["bg"], c["dark"]["bg"]
    files = {
        "mark.svg": mark_svg(P),
        "mark-on-dark.svg": mark_svg(DP),
        "mark-black.svg": mark_svg("#000000"),
        "mark-white.svg": mark_svg("#FFFFFF"),
        "logo.svg": lockup_svg(FG, P, P),
        "logo-on-dark.svg": lockup_svg(DFG, DP, DP),
        "logo-black.svg": lockup_svg("#000000", "#000000", "#000000"),
        "logo-white.svg": lockup_svg("#FFFFFF", "#FFFFFF", "#FFFFFF"),
        "wordmark.svg": wordmark_svg(FG, P),
        "wordmark-on-dark.svg": wordmark_svg(DFG, DP),
        "avatar.svg": avatar_svg(LBG, P),
        "avatar-dark.svg": avatar_svg(DBG, DP),
        "avatar-primary.svg": avatar_svg(P, "#FFFFFF"),
    }
    LOGO.mkdir(parents=True, exist_ok=True)
    written = []
    for name, svg in files.items():
        p = LOGO / name
        p.write_text(svg + "\n", encoding="utf-8")
        written.append(p)
    return written


def export_pngs() -> None:
    """Rasterise SVGs with headless Chromium (transparent background)."""
    from htmlkit import fence, launch
    from playwright.sync_api import sync_playwright

    jobs = [  # (svg, png, height px)
        ("logo.svg", "logo@1200.png", 240),
        ("logo-on-dark.svg", "logo-on-dark@1200.png", 240),
        ("logo-white.svg", "logo-white@1200.png", 240),
        ("mark.svg", "mark@512.png", 512),
        ("mark-on-dark.svg", "mark-on-dark@512.png", 512),
        ("mark-white.svg", "mark-white@512.png", 512),
        ("avatar.svg", "avatar@512.png", 512),
        ("avatar-dark.svg", "avatar-dark@512.png", 512),
        ("avatar-primary.svg", "avatar-primary@512.png", 512),
        ("avatar.svg", "favicon@64.png", 64),
    ]
    PNG.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = launch(pw)
        page = browser.new_page()
        fenced = fence(page)
        for svg, png, h in jobs:
            src = (LOGO / svg).read_text(encoding="utf-8")
            html = (
                "<html><body style='margin:0;background:transparent'>"
                f"<div id='x' style='display:inline-block;height:{h}px'>"
                + src.replace("<svg ", f"<svg height='{h}' ", 1)
                + "</div></body></html>"
            )
            page.set_content(html)
            page.locator("#x svg").screenshot(path=str(PNG / png), omit_background=True)
            fenced.check(png)
        browser.close()



if __name__ == "__main__":
    tokens = load_tokens()
    print("css  ", build_css(tokens).relative_to(BRAND.parent))
    for p in build_logos(tokens):
        print("logo ", p.relative_to(BRAND.parent))
    export_pngs()
    print("png  ", PNG.relative_to(BRAND.parent))
