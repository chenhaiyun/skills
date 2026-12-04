"""HTML assembly shared by the report and deck builders.

Two modes:
  linked  - <link>/<script src> to files on disk (fast; used for PDF printing and PNG export)
  inline  - one self-contained .html: CSS, JS, SVG logos and subset Latin fonts embedded
"""
from __future__ import annotations

import base64
import html
import io
import json
import re
import shutil
from contextlib import contextmanager
from pathlib import Path

from brandlib import BRAND, THEME, css_path

CHARTS_DIST = BRAND / "charts" / "dist"
CHART_JS = CHARTS_DIST / "mq-charts.js"
CHART_CSS = CHARTS_DIST / "mq-charts.css"
BASE_TOKENS_CSS = BRAND / "tokens" / "tokens.css"


def hl(s: str) -> str:
    """Escape text and turn [[...]] into <span class="hl"> highlights; \\n becomes <br>."""
    return re.sub(r"\[\[(.+?)\]\]", r'<span class="hl">\1</span>', html.escape(str(s))).replace("\n", "<br>")


def strip_hl(s: str) -> str:
    return re.sub(r"\[\[(.+?)\]\]", r"\1", str(s))


def chromium() -> str:
    for name in ("chromium", "chromium-browser", "google-chrome"):
        if p := shutil.which(name):
            return p
    raise SystemExit("Chromium not found; install it or add it to PATH.")


# No network for rendered pages: every request goes to a proxy that refuses it, loopback included (Chromium
# skips the proxy for localhost unless told "<-loopback>"), and WebRTC may not send UDP around the proxy.
# This covers what page.route can't see (WebSockets from service code, prerendering, popups, STUN).
_OFFLINE = {"server": "http://127.0.0.1:9", "bypass": "<-loopback>"}
_OFFLINE_ARGS = ["--webrtc-ip-handling-policy=disable_non_proxied_udp"]


def launch(pw):
    """Chromium with its sandbox on (Playwright turns it off unless asked) and no network.

    The pages it renders carry HTML that came with a document, so it never runs without the sandbox:
    when the browser can't start, the build stops with the browser's own reason instead of falling back.
    """
    try:
        return pw.chromium.launch(executable_path=chromium(), chromium_sandbox=True, proxy=_OFFLINE, args=_OFFLINE_ARGS)
    except Exception as e:  # the browser's own words are its [err] lines in Playwright's call log
        msg = str(e)
        why = [ln.strip() for ln in re.findall(r"\]\[err\] (.*)", msg) if ln.strip()][:4]
        if code := re.search(r"process did exit: exitCode=(\d+)", msg):
            why.append(f"(the browser exited with code {code.group(1)})")
        why = why or msg.strip().splitlines()[:1]
        raise SystemExit("Chromium did not start (the toolkit runs it only with its sandbox on):\n  "
                         + "\n  ".join(why) + "\n  If the sandbox is the reason: run as a normal user, not root; on "
                         "Ubuntu 23.10 and later AppArmor can block it, see https://chromium.googlesource.com/chromium/"
                         "src/+/main/docs/security/apparmor-userns-restrictions.md") from None


def may_load(url: str, folders: list[Path], files: set[Path] = frozenset()) -> bool:
    """data:, blob: and about: URLs; file:// URLs of one of `files` or of a file under one of `folders`
    (all resolved). `..` and symlinks are resolved before the check."""
    from urllib.parse import unquote, urlparse

    if url.startswith(("data:", "blob:", "about:")):
        return True
    if not url.startswith("file:"):
        return False
    f = Path(unquote(urlparse(url).path)).resolve()
    return f in files or any(f.is_relative_to(r) for r in folders)


class Fence:
    """What a rendered page may load: data:, blob:, about:, the skill folder, and the given folders and
    files. A document's HTML passes through to the page, so without this an <iframe>, <object> or CSS
    url() could print a private file into the PDF. Requests are aborted on the page's context (popups
    included) and WebSockets are refused; `with fence(where):` around loading stops the build listing
    what was blocked, also when a blocked navigation broke the page."""

    def __init__(self, pg, *folders: Path, files=()):
        self.folders = [Path(r).resolve() for r in folders] + [BRAND.resolve()]
        self.files = {Path(f).resolve() for f in files}
        self.blocked: list[str] = []
        pg.context.route("**/*", self._request)
        pg.context.route_web_socket("**/*", self._socket)

    def _request(self, route):
        url = route.request.url
        if may_load(url, self.folders, self.files):
            return route.continue_()
        self.blocked.append(url)
        return route.abort()

    def _socket(self, ws):
        self.blocked.append(ws.url)
        ws.close()

    def check(self, where: str) -> None:
        if self.blocked:
            shown = "\n  ".join(dict.fromkeys(u[:160] for u in self.blocked))
            raise SystemExit(f"{where}: the page tried to load something outside the document's files\n  {shown}\n"
                             "  Images must be files in the source's folder, linked from the source; the build reaches no network.")

    @contextmanager
    def __call__(self, where: str):
        try:
            yield
        except Exception:
            self.check(where)  # a blocked navigation shows up as a broken page: report the block, not the symptom
            raise
        self.check(where)


fence = Fence


# ------------------------------------------------------------------ charts
# chart -> the renderer's type and flags (mq-charts.tsx ChartSpec)
CHART_KINDS = {"bar": {"type": "bar"}, "hbar": {"type": "bar", "horizontal": True},
               "stacked": {"type": "bar", "stacked": True}, "line": {"type": "line"},
               "area": {"type": "area"}, "pie": {"type": "pie"}, "radar": {"type": "radar"}}
CHART_FIELDS = ("categories", "series", "labels", "unit", "yAxis", "highlight", "donut", "center", "card", "source",
                "figure", "threshold", "note", "conclusion")


def normalize_chart(spec: dict, where: str = "chart") -> dict:
    """Check a chart spec and turn it into the renderer's ChartSpec. Bad specs stop the build."""
    def bad(msg: str):
        raise SystemExit(f"{where}: {msg}")

    kind = spec.get("chart")
    if kind not in CHART_KINDS:
        bad(f'"chart" must be one of {", ".join(CHART_KINDS)}; got {kind!r}')
    cats, series = spec.get("categories"), spec.get("series")
    if not isinstance(cats, list) or not cats:
        bad('"categories" must be a non-empty list')
    if not isinstance(series, list) or not series:
        bad('"series" must be a non-empty list of {"name", "values"}')
    for n, ser in enumerate(series, start=1):
        vals = ser.get("values") if isinstance(ser, dict) else None
        if not isinstance(vals, list) or len(vals) != len(cats):
            bad(f"series {n} needs {len(cats)} values, one per category; got {vals!r}")
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vals):
            bad(f"series {n} values must be numbers; got {vals!r}")
    hi = spec.get("highlight")
    if hi is not None and hi != "last" and not (isinstance(hi, int) and 0 <= hi < len(cats)):
        bad(f'"highlight" must be "last" or an index from 0 to {len(cats) - 1}; got {hi!r}')
    th = spec.get("threshold")
    if th is not None:
        if kind in ("pie", "radar"):
            bad(f'"threshold" draws a line across the value axis; a {kind} chart has none')
        if not (isinstance(th, dict) and set(th) <= {"value", "label"} and isinstance(th.get("value"), (int, float))
                and not isinstance(th.get("value"), bool) and isinstance(th.get("label", ""), str)):
            bad(f'"threshold" must be {{"value": 4.5, "label": "..."}}; got {th!r}')
    note = spec.get("note")
    if note is not None:
        if kind in ("pie", "radar", "stacked"):
            bad(f'"note" marks one value on a bar, line or area chart; not on {kind}')
        at = note.get("at") if isinstance(note, dict) else None
        if not (isinstance(note, dict) and set(note) <= {"at", "text"} and isinstance(note.get("text"), str)
                and note["text"].strip() and (at == "last" or (isinstance(at, int) and not isinstance(at, bool)
                                                              and 0 <= at < len(cats)))):
            bad(f'"note" must be {{"at": "last" or 0 to {len(cats) - 1}, "text": "..."}}; got {note!r}')
        if kind in ("bar", "hbar") and len(series) > 1:
            bad('"note" marks one bar; with several series, say it in the card title or the text instead')
        if len(set(cats)) != len(cats):
            bad('"note" needs every category name to be different, it finds its value by name')
        last = len(cats) - 1
        if hi is not None and (last if hi == "last" else hi) != (last if at == "last" else at):
            bad('"note" and "highlight" point at different values; a chart highlights one thing')
    if "conclusion" in spec and not (isinstance(spec["conclusion"], str) and spec["conclusion"].strip()):
        bad(f'"conclusion" must be one line of text; got {spec["conclusion"]!r}')
    card = spec.get("card")
    if card is not None and not (isinstance(card, dict) and set(card) <= {"title", "description"}
                                 and all(isinstance(v, str) for v in card.values())):
        bad(f'"card" must be {{"title": "...", "description": "..."}}; got {card!r}')
    for key in ("source", "figure"):
        if key in spec and not isinstance(spec[key], str):
            bad(f'"{key}" must be text; got {spec[key]!r}')
    return {**CHART_KINDS[kind], **{k: spec[k] for k in CHART_FIELDS if k in spec}}


def chart_slot(spec: dict, cls: str = "mq-chart-slot", style: str = "", where: str = "chart") -> str:
    data = json.dumps(normalize_chart(spec, where), ensure_ascii=False).replace("</", "<\\/")
    st = f' style="{style}"' if style else ""
    return f'<div class="{cls}" data-mq-chart{st}><script type="application/json">{data}</script></div>'


# ------------------------------------------------------------------ page assembly
def page(title: str, body: str, css: list[Path], *, inline: bool, charts: bool, static: bool = False,
         extra_head: str = "", body_attrs: str = "", description: str = "") -> str:
    """Build a full HTML document. `css` are brand stylesheets (theme override appended automatically)."""
    sheets = list(css)
    if THEME:
        sheets.append(css_path())  # variant overrides the --mq-* variables
    for f in sheets + _local_files(body):
        if not f.exists():
            hint = f" (run `MQ_THEME={THEME} python scripts/build_assets.py`)" if THEME else ""
            raise SystemExit(f"missing {f}{hint}")
    if charts:
        sheets.append(CHART_CSS)
        if not CHART_JS.exists():
            raise SystemExit("Chart bundle missing: run `npm ci && npm run build` in charts")
    head = [f'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
            f"<title>{html.escape(strip_hl(title))}</title>"]
    if description:
        head.append(f'<meta name="description" content="{html.escape(strip_hl(description))}">')
    if inline:
        text = _visible_text(title + body)
        css_text = "\n".join(inline_css(p, text) for p in sheets)
        head.append(f"<style>{css_text}</style>")
    else:
        head += [f'<link rel="stylesheet" href="{p.as_uri()}">' for p in sheets]
    if static:
        head.append("<script>window.MQ_STATIC = true</script>")
    head.append(extra_head)
    scripts = ""
    if charts:
        if inline:
            js = CHART_JS.read_text(encoding="utf-8").replace("</script", "<\\/script")
            scripts = f"<script>{js}</script>"
        else:
            scripts = f'<script src="{CHART_JS.as_uri()}"></script>'
    body = inline_images(body, svg_only=not inline)
    return (f'<!doctype html><html lang="zh-CN"><head>{"".join(head)}</head>'
            f"<body {body_attrs}>{body}{scripts}</body></html>")


def _visible_text(s: str) -> str:
    return re.sub(r"<[^>]+>", " ", html.unescape(s))


# ------------------------------------------------------------------ inlining
_URL = re.compile(r"url\((['\"]?)([^'\")]+)\1\)")
_IMPORT = re.compile(r"@import\s+url\((['\"]?)([^'\")]+)\1\)\s*;")


def inline_css(path: Path, text_for_subset: str, _seen: set | None = None) -> str:
    """Resolve @import recursively and embed url() assets as data URIs (fonts are subset)."""
    _seen = _seen if _seen is not None else set()
    if path in _seen:
        return ""
    _seen.add(path)
    css = path.read_text(encoding="utf-8")
    css = _IMPORT.sub(lambda m: inline_css((path.parent / m.group(2)).resolve(), text_for_subset, _seen), css)

    def repl(m):
        ref = m.group(2)
        if ref.startswith(("data:", "http:", "https:", "#")):
            return m.group(0)
        f = (path.parent / ref).resolve()
        if not f.exists():
            raise SystemExit(f"{path.name}: url({ref}) points at a missing file {f}")
        if f.suffix.lower() in (".ttf", ".otf"):
            return f"url(data:font/woff2;base64,{_subset_font(f, text_for_subset)})"
        return f"url({data_uri(f)})"

    return _URL.sub(repl, css).replace("format('truetype')", "format('woff2')")  # the subsets are WOFF2


def _subset_font(f: Path, text: str, *, exact: bool = False) -> str:
    """WOFF2 subset of a font for `text`. A page keeps every feature and a spare Latin set, since its
    scripts can change text; `exact` (a figure's fixed labels) keeps only those glyphs and the default
    features, unhinted."""
    from fontTools import subset

    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = [*opts.layout_features, "tnum"] if exact else ["*"]
    opts.name_IDs = ["*"]
    opts.hinting = not exact
    font = subset.load_font(str(f), opts)
    sub = subset.Subsetter(opts)
    chars = set(text) | (set(" ") if exact else set(" 0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.,:;%+-–—/()[]·×#@&'\"!?$€¥"))
    sub.populate(text="".join(sorted(chars)))
    sub.subset(font)
    buf = io.BytesIO()
    subset.save_font(font, buf, opts)
    font.close()
    return base64.b64encode(buf.getvalue()).decode()


def data_uri(f: Path) -> str:
    mime = {".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
            ".webp": "image/webp", ".gif": "image/gif"}.get(f.suffix.lower(), "application/octet-stream")
    return f"data:{mime};base64,{base64.b64encode(f.read_bytes()).decode()}"


def _local_files(body: str) -> list[Path]:
    from urllib.parse import unquote, urlparse

    return [Path(unquote(urlparse(u).path)) for u in re.findall(r'src="(file://[^"]+)"', body)]


_FACE = re.compile(r"@font-face\s*\{[^}]*\}")


def svg_with_fonts(f: Path) -> str:
    """An SVG file as a data URI that carries the brand fonts its text uses.

    An SVG drawn through <img> can't see the page's @font-face rules, so its text would fall back to
    whatever fonts the reader's (or the PDF builder's) system has. Every face of each brand family the
    SVG names is embedded, subset to the SVG's text. CJK text uses system fonts, as it does on the page.
    """
    svg = re.sub(r"<!--.*?-->", "", f.read_text(encoding="utf-8"), flags=re.S)
    root = re.search(r"""<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>""", svg)
    if "<text" not in svg or not root:
        return data_uri(f)
    text = html.unescape(re.sub(r"<[^>]+>", "", " ".join(re.findall(r"<text\b[^>]*>(.*?)</text>", svg, re.S))))
    named = html.unescape(svg)
    css = css_path()
    faces = []
    for face in _FACE.findall(css.read_text(encoding="utf-8")):
        family = re.search(r"font-family:\s*'([^']+)'", face).group(1)
        if re.search(rf"(?<![\w-]){re.escape(family)}(?![\w-])", named):
            face = _URL.sub(lambda m: f"url(data:font/woff2;base64,{_subset_font((css.parent / m.group(2)).resolve(), text, exact=True)})",
                            face)
            faces.append(face.replace("format('truetype')", "format('woff2')"))
    if faces:
        svg = f"{svg[:root.end()]}<style>{''.join(faces)}</style>{svg[root.end():]}"
    return f"data:image/svg+xml;base64,{base64.b64encode(svg.encode('utf-8')).decode()}"


def inline_images(body: str, svg_only: bool = False) -> str:
    """Embed local images as data URIs; `svg_only` (a PDF page, which links its files) still embeds
    SVGs, because that is how they get the brand fonts."""
    def repl(m):
        src = m.group(1)
        if src.startswith("file://"):
            from urllib.parse import unquote, urlparse

            f = Path(unquote(urlparse(src).path))
            if f.exists() and f.suffix.lower() == ".svg":
                return f'src="{svg_with_fonts(f)}"'
            if f.exists() and not svg_only:
                return f'src="{data_uri(f)}"'
        return m.group(0)

    return re.sub(r'src="([^"]+)"', repl, body)


# ------------------------------------------------------------------ browser helpers
def wait_for_charts(pg) -> None:
    pg.evaluate("document.fonts.ready")
    if pg.evaluate("!!document.querySelector('[data-mq-chart]')"):
        pg.wait_for_function("window.MQ_CHARTS_READY === true", timeout=15000)
        _chart_errors(pg)


# Elements that stick out of the content box their parent gives them. Report figures and charts widen
# past the text column on purpose, through negative margins (report.css), so theirs count as room; no
# other element's do (a too-wide block centred with margin: auto gets a negative used margin too).
# A box that scrolls (a web pre, a table on a phone) keeps its content reachable, so the walk stops there;
# a box that clips (a figure card, a print pre) would cut content off, so its children are checked too.
_OVERFLOW_JS = """() => {
  const main = document.querySelector('main');
  if (!main) return [];
  const out = [];
  const px = (v) => parseFloat(v) || 0;
  const walk = (el) => {
    const r = el.getBoundingClientRect(), ps = getComputedStyle(el);
    const inL = r.left + px(ps.borderLeftWidth) + px(ps.paddingLeft), inR = r.right - px(ps.borderRightWidth) - px(ps.paddingRight);
    for (const c of el.children) {
      const b = c.getBoundingClientRect(), cs = getComputedStyle(c);
      if (!b.width || cs.position === 'fixed') continue;
      const bleed = c.matches('.mq-figure, .mq-chart-slot');
      const left = inL + (bleed ? Math.min(0, px(cs.marginLeft)) : 0) - 1, right = inR - (bleed ? Math.min(0, px(cs.marginRight)) : 0) + 1;
      // a transform (a deliberately stretched logo) moves the drawing, not the layout: compare its layout width
      const over = cs.transform !== 'none' ? (c.offsetWidth ?? b.width) > right - left : b.left < left || b.right > right;
      if (over) {
        const name = c.tagName.toLowerCase() + (typeof c.className === 'string' && c.className.trim() ? '.' + c.className.trim().split(/\\s+/).join('.') : '');
        const what = c.getAttribute('alt') || (c.textContent || '').trim().slice(0, 40);
        out.push(`<${name}> ${Math.round(b.width)}px wide in a ${Math.round(right - left - 2)}px column` + (what ? `: "${what}"` : ''));
      } else if (cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') walk(c);
    }
  };
  walk(main);
  return out;
}"""


def check_overflow(pg, where: str) -> None:
    """Stop when a block in <main> is wider than the column it sits in (a figure or HTML block that breaks out)."""
    bad = pg.evaluate(_OVERFLOW_JS)
    if bad:
        raise SystemExit(f"{where}: wider than the column\n  " + "\n  ".join(bad) +
                         "\n  Draw figures at the column width, don't add CSS that widens a block past it, and break up"
                         " text that can't wrap (a long URL or path in a table cell: shorten it or give it link text).")


def _chart_errors(pg) -> None:
    errors = pg.evaluate("window.MQ_CHARTS_ERRORS || []")
    if errors:
        raise SystemExit("charts failed to draw:\n  " + "\n  ".join(errors))


class ChartRenderer:
    """Render chart specs to transparent PNGs with the same shadcn bundle (used for PPT)."""

    def __init__(self, font_px: int = 16, scale: int = 3):
        self.font_px, self.scale, self._page, self._n = font_px, scale, None, 0

    def _ensure(self):
        if self._page:
            return
        import tempfile

        from playwright.sync_api import sync_playwright

        self._cm = sync_playwright()
        pw = self._cm.__enter__()
        self._browser = launch(pw)
        self._page = self._browser.new_page(device_scale_factor=self.scale)
        self._tmp = Path(tempfile.mkdtemp(prefix="mq-charts-"))
        self._fence = fence(self._page, self._tmp)
        style = (f"<style>html,body{{margin:0;background:transparent}}"
                 f".mq-chart{{font-size:{self.font_px}px}}</style>")
        host = self._tmp / "host.html"
        host.write_text(page("charts", '<div id="stage"></div>', [BASE_TOKENS_CSS], inline=False, charts=True,
                             static=True, extra_head=style), encoding="utf-8")
        with self._fence("chart renderer"):
            self._page.goto(host.as_uri())
            self._page.evaluate("document.fonts.ready")

    def png(self, spec: dict, w_px: int, h_px: int, dark: bool = False, where: str = "chart") -> Path:
        self._ensure()
        self._n += 1
        out = self._tmp / f"chart-{self._n}.png"
        self._page.evaluate(
            """async ([spec, w, h, dark]) => {
                const st = document.getElementById('stage'); st.replaceChildren();
                const wrap = document.createElement('div'); if (dark) wrap.dataset.theme = 'dark';
                const el = document.createElement('div');
                el.setAttribute('data-mq-chart', JSON.stringify(spec));
                el.style.width = w + 'px'; el.style.height = h + 'px';
                // the card's 1px ring is drawn outside its box: keep it inside the screenshot
                el.style.boxSizing = 'border-box'; el.style.padding = '1px';
                wrap.appendChild(el); st.appendChild(wrap);
                await window.MQCharts.mountAll(st);
            }""",
            [normalize_chart(spec, where), w_px, h_px, dark],
        )
        _chart_errors(self._page)
        self._page.locator("#stage [data-mq-chart]").screenshot(path=str(out), omit_background=True)
        self._fence.check(where)
        return out

    def close(self):
        if self._page:
            self._browser.close()
            self._cm.__exit__(None, None, None)
            shutil.rmtree(self._tmp, ignore_errors=True)
            self._page = None
