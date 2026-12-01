"""Deck spec (JSON) -> on-brand MingfeiQ PowerPoint (.pptx). Used through `mq.py deck`.

A spec is {"title": "...", "footer": "...", "slides": [ {"type": ..., ...}, ... ]}.
Slide types and fields: templates/deck/README.md; every type: templates/deck/example-deck.json.
Charts are rendered with the shadcn chart bundle (charts) and placed as high-res images;
add "native": true to a chart slide to get an editable PowerPoint chart instead.
"""
from __future__ import annotations

import copy
import re
import sys
from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

sys.path.insert(0, str(Path(__file__).parent))
import motif  # noqa: E402
from brandlib import contrast, load_tokens, logo_dir, width  # noqa: E402
from deck_html import cover_panel  # noqa: E402
from htmlkit import ChartRenderer, normalize_chart  # noqa: E402

T = load_tokens()
C = T["color"]
F = T["font"]
LAY = T["layout"]["slide"]
TY = T["type"]["slide-pt"]
LOGO_PNG = logo_dir() / "png"

SW, SH = LAY["size-in"]
MX = LAY["margin-in"]["x"]
CW = SW - 2 * MX  # content width

LIGHT = {**C["light"], "primary": C["brand"]["primary"], "primary_text": C["brand"]["primary-text"],
         "logo": LOGO_PNG / "logo@1200.png"}
DARK = {**C["dark"], "primary_text": C["dark"]["primary"], "logo": LOGO_PNG / "logo-on-dark@1200.png"}


def strip_marks(s: str) -> str:
    return str(s).replace("[[", "").replace("]]", "").replace("\n", " ")


def rgb(h: str) -> RGBColor:
    return RGBColor.from_string(h.lstrip("#"))


# ---------------------------------------------------------------- primitives
def font_family(role: str) -> tuple[str, str]:
    f = F[role]
    return f["latin"], f.get("cjk", F["body"]["cjk"])


def style_run(run, role: str, size: float, color: str, bold: bool = False, tracking: float = 0.0):
    latin, cjk = font_family(role)
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = rgb(color)
    rpr = run._r.get_or_add_rPr()
    for tag in ("a:latin", "a:ea", "a:cs"):
        el = rpr.find(qn(tag))
        if el is not None:
            rpr.remove(el)
    for tag, face in (("a:latin", latin), ("a:ea", cjk), ("a:cs", latin)):
        el = etree.SubElement(rpr, qn(tag))
        el.set("typeface", face)
    if tracking:
        rpr.set("spc", str(int(tracking * size * 100)))  # hundredths of a point


def textbox(slide, x, y, w, h, *, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = None
    tf.vertical_anchor = anchor
    for side in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(tf, side, 0)
    return tb, tf


def add_runs(p, line, role: str, size: float, color: str, bold=False, highlight=None, tracking=0.0):
    """Runs for one paragraph; [[...]] segments take `highlight` (or `color` when none is given)."""
    for k, chunk in enumerate(re.split(r"\[\[(.+?)\]\]", str(line))):
        if chunk:
            r = p.add_run()
            r.text = chunk
            style_run(r, role, size, (highlight or color) if k % 2 else color, bold, tracking)


def text(slide, x, y, w, h, content, style: str, color: str, *, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, size=None, bold=None, highlight=None, font=None):
    """content: str (\\n = new paragraph). Segments wrapped in [[...]] get `highlight` color."""
    st = TY[style]
    size = size or st["size"]
    bold = st["weight"] >= 600 if bold is None else bold
    tb, tf = textbox(slide, x, y, w, h, anchor=anchor)
    for i, line in enumerate(str(content).split("\n")):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = st["line"]
        add_runs(p, line, font or st["font"], size, color, bold, highlight, st.get("tracking", 0))
    return tb


def bullets(slide, x, y, w, h, items, th, size=None):
    st = TY["body"]
    size = size or st["size"]
    tb, tf = textbox(slide, x, y, w, h)
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.line_spacing = st["line"]
        p.space_after = Pt(size * 0.6)
        ppr = p._p.get_or_add_pPr()
        ppr.set("marL", str(Emu(Inches(0.32))))
        ppr.set("indent", str(-Emu(Inches(0.32))))
        bu_clr = etree.SubElement(ppr, qn("a:buClr"))
        etree.SubElement(bu_clr, qn("a:srgbClr")).set("val", th["primary"].lstrip("#"))
        etree.SubElement(ppr, qn("a:buFont")).set("typeface", "Arial")
        etree.SubElement(ppr, qn("a:buChar")).set("char", "■")
        hl = th["primary_text"]
        if isinstance(item, dict):  # {"title": ..., "text": ...}
            add_runs(p, f'{item["title"]}  ', "body", size, th["fg"], True, hl)
            add_runs(p, item.get("text", ""), "body", size, th["muted"], False, hl)
        else:
            add_runs(p, item, "body", size, th["fg"], False, hl)
    return tb


def rect(slide, x, y, w, h, fill, line=None, shape=MSO_SHAPE.RECTANGLE):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    s.shadow.inherit = False
    if fill:
        s.fill.solid(); s.fill.fore_color.rgb = rgb(fill)
    else:
        s.fill.background()
    if line:
        s.line.color.rgb = rgb(line); s.line.width = Pt(0.75)
    else:
        s.line.fill.background()
    style = s._element.find(qn("p:style"))  # drop theme style refs (shadow/effects) entirely
    if style is not None:
        s._element.remove(style)
    return s


def draw_motif(slide, seed: str, x0: float, y0: float, w: float, h: float, dark: bool):
    """motif.shapes() as native shapes, in inches, so the PPT cover matches the HTML and PDF one."""
    for sh in motif.shapes(seed, w, h, dark):
        if sh[0] == "rect":
            _, x, y, rw, rh, fill = sh
            rect(slide, x0 + x, y0 + y, rw, rh, fill)
        elif sh[0] == "line":
            _, x1, y1, x2, y2, stroke, lw = sh
            ln = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x0 + x1), Inches(y0 + y1),
                                            Inches(x0 + x2), Inches(y0 + y2))
            ln.line.color.rgb = rgb(stroke); ln.line.width = Pt(lw * 72)
        else:
            pts = [(int(Inches(x0 + px)), int(Inches(y0 + py))) for px, py in sh[1]]
            fb = slide.shapes.build_freeform(*pts[0], scale=1.0)
            fb.add_line_segments(pts[1:], close=True)
            shp = fb.convert_to_shape()
            shp.fill.solid(); shp.fill.fore_color.rgb = rgb(sh[2])
            shp.line.fill.background(); shp.shadow.inherit = False


def background(slide, color):
    bg = slide.background.fill
    bg.solid(); bg.fore_color.rgb = rgb(color)


def picture_h(slide, path, x, y, h):
    return slide.shapes.add_picture(str(path), Inches(x), Inches(y), height=Inches(h))


# ---------------------------------------------------------------- chrome
class Deck:
    def __init__(self, spec: dict):
        self.spec = spec
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(SW), Inches(SH)
        apply_theme(self.prs)
        self.blank = self.prs.slide_layouts[6]
        self.total = len(spec["slides"])
        self.footer = spec.get("footer", "")
        self.charts = ChartRenderer(font_px=18)

    def new(self, th):
        s = self.prs.slides.add_slide(self.blank)
        background(s, th["bg"])
        return s

    def chrome(self, s, th, idx):
        picture_h(s, th["logo"], MX, 0.42, 0.26)
        text(s, SW - MX - 2.5, 0.47, 2.5, 0.25, f"{idx:02d} / {self.total:02d}", "meta", th["muted"],
             align=PP_ALIGN.RIGHT, font="mono")
        if self.footer:
            text(s, MX, SH - 0.5, 6, 0.25, self.footer, "meta", th["muted"])
        if self.spec.get("title"):
            text(s, SW - MX - 6, SH - 0.5, 6, 0.25, strip_marks(self.spec["title"]), "meta", th["muted"], align=PP_ALIGN.RIGHT)

    def heading(self, s, th, d, y=1.15):
        if d.get("kicker"):
            text(s, MX, y, CW, 0.3, d["kicker"], "kicker", th["primary_text"])
        text(s, MX, y + 0.32, CW, 1.0, d["title"], "title", th["fg"], highlight=th["primary_text"])
        return y + 1.45

    def save(self, out: Path):
        self.prs.save(str(out))


# ---------------------------------------------------------------- slide types
def s_cover(deck, d, idx):
    th = DARK
    s = deck.new(th)
    pw = SW * LAY["cover-panel-ratio"]
    art_w, art_h = cover_panel(bool(d.get("panel_text")))
    draw_motif(s, d["title"], SW - art_w, 0, art_w, art_h, dark=True)
    if art_h < SH:  # the solid strip that carries panel_text
        rect(s, SW - art_w, art_h, art_w, SH - art_h, C["brand"]["primary"])
    picture_h(s, th["logo"], MX, 0.6, 0.34)
    lw = SW - pw - MX - 0.6
    if d.get("kicker"):
        text(s, MX, 2.35, lw, 0.3, d["kicker"], "kicker", th["primary"])
    text(s, MX, 2.75, lw, 2.4, d["title"], "display", th["fg"], highlight=th["primary"])
    if d.get("subtitle"):
        text(s, MX, 5.0, lw, 0.8, d["subtitle"], "body", th["muted"])
    if d.get("author"):
        text(s, MX, SH - 1.0, lw, 0.3, d["author"], "meta", th["muted"], size=12)
    if d.get("date"):
        text(s, MX, SH - 1.0 + (0.3 if d.get("author") else 0), lw, 0.3, d["date"], "meta", th["muted"], size=12,
             font="mono")
    if d.get("panel_text"):
        text(s, SW - pw + 0.6, SH - 0.95, pw - 1.2, 0.4, d["panel_text"], "meta", "#FFFFFF")


def s_agenda(deck, d, idx):
    th = LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    y0 = deck.heading(s, th, {"kicker": d.get("kicker"), "title": d.get("title", "目录")})
    items = d["items"]
    cols = 2 if len(items) > 4 else 1
    per = -(-len(items) // cols)
    cw = (CW - 0.6 * (cols - 1)) / cols
    for i, it in enumerate(items):
        c, r = divmod(i, per)
        x, y = MX + c * (cw + 0.6), y0 + 0.2 + r * 0.95
        rect(s, x, y, cw, 0.012, th["border"])
        text(s, x, y + 0.2, 0.9, 0.5, f"{i + 1:02d}", "heading", th["primary"], bold=False, font="mono")
        text(s, x + 1.0, y + 0.2, cw - 1.0, 0.6, it, "heading", th["fg"], bold=False)


def s_section(deck, d, idx):
    s = deck.prs.slides.add_slide(deck.blank)
    background(s, C["brand"]["primary"])
    picture_h(s, LOGO_PNG / "logo-white@1200.png", MX, 0.42, 0.26)
    text(s, MX, 1.6, 6, 2.2, d.get("number", f"{idx:02d}"), "stat", "#FFFFFF", size=150)
    text(s, MX, 4.25, CW * 0.7, 1.2, d["title"], "title", "#FFFFFF", size=44)
    if d.get("subtitle"):
        text(s, MX, 5.45, CW * 0.6, 0.8, d["subtitle"], "body", C["primary-scale"]["100"])
    text(s, SW - MX - 2.5, 0.47, 2.5, 0.25, f"{idx:02d} / {deck.total:02d}", "meta",
         C["primary-scale"]["100"], align=PP_ALIGN.RIGHT, font="mono")


def s_bullets(deck, d, idx):
    th = DARK if d.get("dark") else LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    y0 = deck.heading(s, th, d)
    note = d.get("note")
    bw = CW * (0.58 if note else 0.8)
    bullets(s, MX, y0 + 0.15, bw, SH - y0 - 0.9, d["bullets"], th)
    if note:
        nx, nw = MX + CW * 0.64, CW * 0.36
        ny, nh = y0 + 0.15, 3.3
        rect(s, nx, ny, nw, nh, th["tint"], th["border"])
        top = 0.3
        if note.get("kicker"):
            text(s, nx + 0.35, ny + 0.3, nw - 0.6, 0.3, note["kicker"], "kicker", th["primary_text"])
            top = 0.7
        text(s, nx + 0.35, ny + top, nw - 0.6, nh - top - 0.2, note["text"], "heading", th["fg"], size=20, bold=False)


def s_cards(deck, d, idx):
    th = LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    y0 = deck.heading(s, th, d)
    cards = d["cards"]
    n = len(cards)
    gap = 0.3
    cw = (CW - gap * (n - 1)) / n
    ch = min(SH - y0 - 1.0, 2.9)  # cards fit their content, like the HTML deck
    palette = [C["brand"]["primary"], C["brand"]["secondary"], C["brand"]["accent"], C["chart"][3]]
    for i, cd in enumerate(cards):
        x = MX + i * (cw + gap)
        col = palette[i % len(palette)]
        rect(s, x, y0 + 0.15, cw, ch, th["surface"], th["border"])
        rect(s, x, y0 + 0.15, cw, 0.07, col)
        label_col = col if contrast(col, th["surface"]) >= 4.5 else th["muted"]  # light accents: bar only
        # the label sits under the title as its meta line, never above it as an eyebrow
        text(s, x + 0.35, y0 + 0.5, cw - 0.7, 0.8, cd["title"], "heading", th["fg"])
        text(s, x + 0.35, y0 + 1.2, cw - 0.7, 0.3, cd.get("label", f"{i + 1:02d}"), "kicker", label_col)
        text(s, x + 0.35, y0 + 1.75, cw - 0.7, ch - 1.8, cd.get("text", ""), "small", th["muted"])


NATIVE = {"bar": XL_CHART_TYPE.COLUMN_CLUSTERED, "hbar": XL_CHART_TYPE.BAR_CLUSTERED,
          "stacked": XL_CHART_TYPE.COLUMN_STACKED, "line": XL_CHART_TYPE.LINE_MARKERS, "area": XL_CHART_TYPE.AREA,
          "pie": XL_CHART_TYPE.DOUGHNUT, "radar": XL_CHART_TYPE.RADAR}


def s_chart(deck, d, idx):
    where = f"slide {idx}"
    spec = normalize_chart(d, where)  # one check for both the native chart and the shadcn picture
    th = LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    y0 = deck.heading(s, th, d)
    side = d.get("takeaway")
    cw = CW * (0.66 if side else 1.0)
    native = bool(d.get("native"))
    bottom = 1.05 if native and d.get("source") else 0.85  # a shadcn chart shows the source in its card footer
    ch_h = SH - y0 - 0.1 - bottom
    if native:
        cd = CategoryChartData()
        cd.categories = spec["categories"]
        for ser in spec["series"]:
            cd.add_series(ser["name"], ser["values"])
        kind = NATIVE[d["chart"]]
        gf = s.shapes.add_chart(kind, Inches(MX), Inches(y0 + 0.1), Inches(cw), Inches(ch_h), cd)
        hi = spec.get("highlight")
        style_chart(gf.chart, th, kind, len(spec["series"]), len(spec["categories"]) - 1 if hi == "last" else hi)
    else:  # shadcn chart, same renderer as the HTML/PDF outputs
        png = deck.charts.png(d, round(cw * 96), round(ch_h * 96), dark=False, where=where)
        s.shapes.add_picture(str(png), Inches(MX), Inches(y0 + 0.1), Inches(cw), Inches(ch_h))
    if side:
        x = MX + cw + 0.5
        w = CW - cw - 0.5
        text(s, x, y0 + 0.4, w, 1.3, side["value"], "stat", th["primary"])
        text(s, x, y0 + 1.75, w, 0.5, side["label"], "heading", th["fg"], size=18)
        if side.get("text"):
            text(s, x, y0 + 2.35, w, 2.0, side["text"], "small", th["muted"])
    if native and d.get("source"):
        text(s, MX, SH - 0.9, CW, 0.25, "来源：" + d["source"], "caption", th["muted"])


def style_chart(chart, th, kind, n_series, highlight):
    """Brand colours on a native chart; `highlight` is the index of the emphasised bar or None."""
    chart.has_title = False
    chart.font.size = Pt(TY["caption"]["size"])
    chart.font.color.rgb = rgb(th["muted"])
    chart.font.name = F["body"]["latin"]
    pie = kind == XL_CHART_TYPE.DOUGHNUT
    chart.has_legend = n_series > 1 or pie
    if chart.has_legend:
        chart.legend.position = XL_LEGEND_POSITION.BOTTOM if pie else XL_LEGEND_POSITION.TOP
        chart.legend.include_in_layout = False
        chart.legend.font.size = Pt(TY["caption"]["size"])
    plot = chart.plots[0]
    if pie:  # one colour per slice, no axes
        for i, pt in enumerate(plot.series[0].points):
            pt.format.fill.solid(); pt.format.fill.fore_color.rgb = rgb(C["chart"][i % len(C["chart"])])
        return
    if kind in (XL_CHART_TYPE.COLUMN_CLUSTERED, XL_CHART_TYPE.BAR_CLUSTERED, XL_CHART_TYPE.COLUMN_STACKED):
        plot.gap_width = 60
        plot.overlap = 100 if kind == XL_CHART_TYPE.COLUMN_STACKED else -10
    single = n_series == 1 and highlight is not None
    for i, ser in enumerate(plot.series):
        col = C["chart"][i % len(C["chart"])]
        if kind in (XL_CHART_TYPE.LINE_MARKERS, XL_CHART_TYPE.RADAR):
            ser.format.line.color.rgb = rgb(col); ser.format.line.width = Pt(2.5)
            if kind == XL_CHART_TYPE.LINE_MARKERS:
                ser.smooth = False
                ser.marker.format.fill.solid(); ser.marker.format.fill.fore_color.rgb = rgb(col)
                ser.marker.format.line.color.rgb = rgb(col)
        else:
            ser.format.fill.solid()
            ser.format.fill.fore_color.rgb = rgb(C["primary-scale"]["200"] if single else col)
            if single:
                pt = ser.points[highlight]
                pt.format.fill.solid(); pt.format.fill.fore_color.rgb = rgb(th["primary"])
    if kind == XL_CHART_TYPE.RADAR:
        return
    va, ca = chart.value_axis, chart.category_axis
    va.has_major_gridlines = True
    va.major_gridlines.format.line.color.rgb = rgb(th["border"])
    va.format.line.fill.background()
    ca.format.line.color.rgb = rgb(th["border"])
    for ax in (va, ca):
        ax.tick_labels.font.size = Pt(TY["caption"]["size"])
        ax.tick_labels.font.color.rgb = rgb(th["muted"])


def s_stat(deck, d, idx):
    th = DARK if d.get("dark", True) else LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    if d.get("kicker"):
        text(s, MX, 1.6, CW, 0.3, d["kicker"], "kicker", th["primary"])
    text(s, MX, 2.0, CW, 2.2, d["value"], "stat", th["primary"], size=140)
    text(s, MX, 4.35, CW * 0.75, 1.2, d["label"], "title", th["fg"], size=32)
    if d.get("text"):
        text(s, MX, 5.5, CW * 0.6, 1.0, d["text"], "body", th["muted"])


def s_quote(deck, d, idx):
    th = LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    rect(s, MX, 1.9, 0.08, 3.2, th["primary"])
    text(s, MX + 0.6, 1.8, CW * 0.8, 3.0, d["quote"], "title", th["fg"], size=34, bold=False,
         anchor=MSO_ANCHOR.MIDDLE, highlight=th["primary_text"], font="body")
    if d.get("by"):
        text(s, MX + 0.6, 5.3, CW * 0.8, 0.3, d["by"], "small", th["muted"])


def s_table(deck, d, idx):
    th = LIGHT
    s = deck.new(th); deck.chrome(s, th, idx)
    y0 = deck.heading(s, th, d)
    rows, cols = len(d["rows"]) + 1, len(d["columns"])
    row_h = 0.5
    gt = s.shapes.add_table(rows, cols, Inches(MX), Inches(y0 + 0.15), Inches(CW), Inches(row_h * rows))
    tbl = gt.table
    # columns share the width by their longest text, like the HTML table, instead of equally
    need = [max(width(v) for v in [d["columns"][c]] + [r[c] for r in d["rows"]]) + 4 for c in range(cols)]
    for c in range(cols):
        tbl.columns[c].width = Emu(int(Inches(CW) * need[c] / sum(need)))
    tbl_pr = gt._element.graphic.graphicData.tbl.tblPr
    style_id = tbl_pr.find(qn("a:tableStyleId"))
    if style_id is None:
        style_id = etree.SubElement(tbl_pr, qn("a:tableStyleId"))
    style_id.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"  # No Style, No Grid
    tbl.first_row = True
    numeric = d.get("numeric", [])
    for r in range(rows):
        tbl.rows[r].height = Inches(row_h)
        for c in range(cols):
            cell = tbl.cell(r, c)
            val = d["columns"][c] if r == 0 else d["rows"][r - 1][c]
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(C["primary-scale"]["50"] if r == 0 else (th["surface"] if r % 2 else th["bg"]))
            cell.margin_left = cell.margin_right = Inches(0.18)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame
            p = tf.paragraphs[0]
            p.alignment = PP_ALIGN.RIGHT if c in numeric else PP_ALIGN.LEFT
            run = p.add_run(); run.text = str(val)
            if r == 0:
                style_run(run, "body", 12, th["primary_text"], True)
            else:
                style_run(run, "mono" if c in numeric else "body", 13 if c in numeric else 14, th["fg"],
                          c == 0 and c not in numeric)
    if d.get("source"):
        text(s, MX, SH - 0.9, CW, 0.25, "来源：" + d["source"], "caption", th["muted"])


def s_closing(deck, d, idx):
    th = DARK
    s = deck.new(th)
    picture_h(s, th["logo"], MX, 0.6, 0.34)
    text(s, MX, 2.4, CW, 1.4, d.get("title", "谢谢"), "display", th["fg"], highlight=th["primary"])
    if d.get("subtitle"):
        text(s, MX, 3.75, CW * 0.6, 0.8, d["subtitle"], "body", th["muted"])
    for i, line in enumerate(d.get("contacts", [])):
        text(s, MX, 4.9 + i * 0.42, CW, 0.35, line, "body", th["fg"], size=16)


TYPES = {"cover": s_cover, "agenda": s_agenda, "section": s_section, "bullets": s_bullets, "cards": s_cards,
         "chart": s_chart, "stat": s_stat, "quote": s_quote, "table": s_table, "closing": s_closing}


# ---------------------------------------------------------------- theme
def apply_theme(prs):
    """Write brand colours and fonts into the theme so PowerPoint pickers/defaults are on-brand."""
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT

    master = prs.slide_masters[0]
    theme_part = master.part.part_related_by(RT.THEME)
    root = etree.fromstring(theme_part.blob)
    ns = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
    root.set("name", "MingfeiQ")
    scheme = root.find(".//a:clrScheme", ns)
    scheme.set("name", "MingfeiQ")
    slots = {"dk1": C["light"]["fg"], "lt1": "#FFFFFF", "dk2": C["brand"]["secondary"], "lt2": C["light"]["bg"],
             **{f"accent{i + 1}": C["chart"][i] for i in range(6)},
             "hlink": C["brand"]["primary-text"], "folHlink": C["brand"]["secondary"]}
    for name, hexv in slots.items():
        el = scheme.find(f"a:{name}", ns)
        for child in list(el):
            el.remove(child)
        etree.SubElement(el, qn("a:srgbClr")).set("val", hexv.lstrip("#"))
    fs = root.find(".//a:fontScheme", ns)
    fs.set("name", "MingfeiQ")
    for tag, role in (("a:majorFont", "display"), ("a:minorFont", "body")):
        fe = fs.find(tag, ns)
        fe.find("a:latin", ns).set("typeface", F[role]["latin"])
        fe.find("a:ea", ns).set("typeface", F[role]["cjk"])
        for f in fe.findall("a:font", ns):
            if f.get("script") in ("Hans", "Hant"):
                f.set("typeface", F[role]["cjk"])
    theme_part._blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def build(spec: dict, out: Path) -> Path:
    deck = Deck(spec)
    try:
        for i, sd in enumerate(spec["slides"], start=1):
            sd = copy.deepcopy(sd)
            fn = TYPES.get(sd.pop("type"))
            if fn is None:
                raise SystemExit(f"slide {i}: unknown type; choose from {sorted(TYPES)}")
            fn(deck, sd, i)
    finally:
        deck.charts.close()
    props = deck.prs.core_properties  # otherwise the default template's author shows up
    props.author = props.last_modified_by = "MingfeiQ"
    props.title = strip_marks(spec.get("title", ""))
    out.parent.mkdir(parents=True, exist_ok=True)
    deck.save(out)
    return out
