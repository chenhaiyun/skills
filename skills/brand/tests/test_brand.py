"""Fast checks for the brand toolkit (no browser). Run: .venv/bin/python -m unittest discover tests"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

BRAND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BRAND / "scripts"))

import brandlib  # noqa: E402
import copy_lint  # noqa: E402
import htmlkit  # noqa: E402
import mq  # noqa: E402


def lint_text(text: str, suffix: str = ".md") -> dict[str, list[str]]:
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / f"doc{suffix}"
        f.write_text(text, encoding="utf-8")
        return {x.id: x.hits for x in copy_lint.lint_file(f) if x.level == "FAIL"} | {
            f"warn:{x.id}": x.hits for x in copy_lint.lint_file(f) if x.level == "WARN"}


def png(width: int = 1680, height: int = 900) -> bytes:
    """The start of a PNG: enough for the report to read its size."""
    return b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + width.to_bytes(4, "big") + height.to_bytes(4, "big") + b"\x08\x02\x00\x00\x00"


def slot_specs(body: str) -> list[dict]:
    """The chart specs in a report body, read back from their slots."""
    import re

    return [json.loads(s.replace("<\\/", "</")) for s in
            re.findall(r'data-mq-chart><script type="application/json">(.*?)</script>', body, re.S)]


class CopyLint(unittest.TestCase):
    def test_shipped_sources_have_no_fail(self):
        for f in ("guidelines.md", "templates/report/example-report.md", "templates/deck/example-deck.json"):
            fails = [x for x in copy_lint.lint_file(BRAND / f) if x.level == "FAIL"]
            self.assertEqual(fails, [], f)

    def test_quoted_banned_word_is_a_mention(self):
        self.assertNotIn("slop-word", lint_text("规则：不写“赋能”。"))
        self.assertIn("slop-word", lint_text("我们赋能客户。"))

    def test_overlapping_virtue_words_count_once(self):
        found = lint_text("我们值得信赖，有温度。")
        self.assertNotIn("virtue", found)  # 2 hits is a WARN, not a FAIL
        self.assertEqual(len(found["warn:virtue"]), 2)

    def test_markdown_image_is_not_an_exclamation(self):
        self.assertNotIn("warn:exclaim", lint_text("![图](a.png)"))

    def test_deck_contacts_and_table_cells_are_read(self):
        deck = {"slides": [{"type": "closing", "contacts": ["reader@example.org"]},
                           {"type": "table", "title": "t", "columns": ["a"], "rows": [["赋能"]]}]}
        found = lint_text(json.dumps(deck, ensure_ascii=False), ".json")
        self.assertIn("slop-word", found)
        self.assertIn("warn:contact", found)


    def test_chart_card_text_is_read_in_decks_and_reports(self):
        chart = {"chart": "bar", "categories": ["a"], "series": [{"name": "s", "values": [1]}],
                 "card": {"title": "t", "description": "示例数据"}, "source": "赋能"}
        deck = {"slides": [{"type": "chart", "title": "x", **chart}]}
        md = "# x\n\n```chart\n" + json.dumps(chart, ensure_ascii=False).replace("[1]", "[{{contrast:color.chart.0|#FFFFFF}}]") + "\n```\n"
        for found in (lint_text(json.dumps(deck, ensure_ascii=False), ".json"), lint_text(md)):
            self.assertIn("sample-note", found)
            self.assertIn("slop-word", found)


    def test_text_inside_framed_svg_figures_is_read(self):
        import figures

        with tempfile.TemporaryDirectory() as td:
            figures.Figure("我们赋能客户").save(Path(td) / "f.svg")
            (Path(td) / "doc.md").write_text("# x\n\n![来源：x](f.svg)\n", encoding="utf-8")
            fails = {x.id for x in copy_lint.lint_file(Path(td) / "doc.md") if x.level == "FAIL"}
        self.assertIn("slop-word", fails)

    def test_chart_annotations_are_read(self):
        chart = {"chart": "bar", "categories": ["a"], "series": [{"name": "s", "values": [1]}],
                 "note": {"at": 0, "text": "我们赋能客户"}, "conclusion": "示例数据"}
        found = lint_text("# x\n\n```chart\n" + json.dumps(chart, ensure_ascii=False) + "\n```\n")
        self.assertIn("slop-word", found)
        self.assertIn("sample-note", found)


class Placeholders(unittest.TestCase):
    def test_contrast_and_values(self):
        self.assertEqual(brandlib.token_placeholders("{{contrast:#000000|#FFFFFF}}"), "21.0")
        self.assertEqual(brandlib.token_placeholders("{{color.brand.primary}}"),
                         brandlib.load_tokens()["color"]["brand"]["primary"].lower())

    def test_var_maps_to_defined_css_variables(self):
        css = (BRAND / "tokens" / "tokens.css").read_text(encoding="utf-8")
        for path, var in (("color.light.bg", "--mq-bg"), ("color.dark.bg", "--mq-dark-bg"),
                          ("color.chart.0", "--mq-chart-1"), ("color.primary-scale.200", "--mq-primary-200")):
            self.assertEqual(brandlib.token_placeholders(f"{{{{var:{path}}}}}"), f"var({var})")
            self.assertIn(f"{var}:", css)

    def test_bad_paths_stop(self):
        for bad in ("{{color.brand.primay}}", "{{var:color.dark.tint}}", "{{var:font.body}}"):
            with self.assertRaises(SystemExit, msg=bad):
                brandlib.token_placeholders(bad)

    def test_backslash_keeps_a_placeholder_literal(self):
        self.assertEqual(brandlib.token_placeholders(r"\{{contrast:a|b}}"), "{{contrast:a|b}}")

    def test_skill_text_renders(self):
        out = brandlib.token_placeholders((BRAND / "templates" / "skill" / "SKILL.src.md").read_text(encoding="utf-8"))
        self.assertIn(brandlib.load_tokens()["color"]["brand"]["primary"].lower(), out)

    def test_committed_skill_md_matches_tokens(self):
        import render_skill

        for path, text in render_skill.rendered().items():
            self.assertEqual(path.read_text(encoding="utf-8"), text, f"{path.name} is stale: run scripts/build_all.sh")

    def test_contents_list_skips_code_and_needs_front_matter(self):
        import render_skill

        src = "---\ntitle: t\n---\n\n# A\n## a1\n```sh\n# not a heading\n```\n# B\n"
        self.assertIn("目录\n\n- A：a1\n- B\n\n# A", render_skill.with_contents(src))
        with self.assertRaises(SystemExit):
            render_skill.with_contents("# A\n")

    def test_guidelines_leave_no_placeholder(self):
        out = brandlib.token_placeholders((BRAND / "guidelines.md").read_text(encoding="utf-8"))
        self.assertNotIn("{{", out)


class Charts(unittest.TestCase):
    base = {"categories": ["a", "b"], "series": [{"name": "s", "values": [1, 2]}]}

    def test_kinds_map_to_renderer_flags(self):
        self.assertEqual(htmlkit.normalize_chart({**self.base, "chart": "hbar"})["horizontal"], True)
        self.assertEqual(htmlkit.normalize_chart({**self.base, "chart": "stacked"})["type"], "bar")
        spec = htmlkit.normalize_chart({**self.base, "chart": "bar", "highlight": "last", "title": "x", "native": True})
        self.assertEqual(spec, {"type": "bar", **self.base, "highlight": "last"})

    def test_card_text_reaches_the_renderer(self):
        card = {"title": "季度营收", "description": "单位：万元"}
        spec = htmlkit.normalize_chart({**self.base, "chart": "bar", "card": card, "source": "财务报表"})
        self.assertEqual((spec["card"], spec["source"]), (card, "财务报表"))

    def test_bad_specs_stop(self):
        bad = [{**self.base, "chart": "donut"},
               {**self.base, "chart": "bar", "series": [{"name": "s", "values": [1]}]},
               {**self.base, "chart": "bar", "series": [{"name": "s", "values": [1, "2"]}]},
               {**self.base, "chart": "bar", "highlight": 2},
               {**self.base, "chart": "bar", "card": "标题"},
               {**self.base, "chart": "bar", "card": {"title": "x", "footer": "y"}},
               {**self.base, "chart": "bar", "source": 3},
               {**self.base, "chart": "bar", "figure": 2},
               {"chart": "bar", "categories": ["a"]}]
        for spec in bad:
            with self.assertRaises(SystemExit, msg=spec):
                htmlkit.normalize_chart(spec)

    def test_annotation_fields_reach_the_renderer(self):
        extra = {"threshold": {"value": 1.5, "label": "线"}, "note": {"at": "last", "text": "这里"}, "conclusion": "结论"}
        spec = htmlkit.normalize_chart({**self.base, "chart": "line", **extra})
        self.assertEqual({k: spec[k] for k in extra}, extra)

    def test_bad_annotations_stop(self):
        bad = [{"chart": "pie", "threshold": {"value": 1}},
               {"chart": "bar", "threshold": {"value": "1"}},
               {"chart": "bar", "threshold": {"value": 1, "color": "red"}},
               {"chart": "bar", "note": {"at": 2, "text": "x"}},
               {"chart": "bar", "note": {"at": 0, "text": " "}},
               {"chart": "stacked", "note": {"at": 0, "text": "x"}},
               {"chart": "bar", "note": {"at": 0, "text": "x"}, "highlight": 1},
               {"chart": "bar", "note": {"at": 0, "text": "x"}, "series": [{"name": "s", "values": [1, 2]}] * 2},
               {"chart": "bar", "categories": ["a", "a"], "note": {"at": 1, "text": "x"}},
               {"chart": "bar", "conclusion": ""}]
        for extra in bad:
            with self.assertRaises(SystemExit, msg=extra):
                htmlkit.normalize_chart({**self.base, **extra})
        htmlkit.normalize_chart({**self.base, "chart": "bar", "note": {"at": 1, "text": "x"}, "highlight": 1})
        htmlkit.normalize_chart({**self.base, "chart": "bar", "note": {"at": 1, "text": "x"}, "highlight": "last"})

    def test_script_close_in_spec_cannot_break_the_page(self):
        slot = htmlkit.chart_slot({**self.base, "chart": "bar", "categories": ["</script><b>", "b"]})
        self.assertEqual(slot.count("</script>"), 1)
        self.assertEqual(htmlkit.hl("<b>[[x]]</b>"), '&lt;b&gt;<span class="hl">x</span>&lt;/b&gt;')


class Deck(unittest.TestCase):
    def test_renderers_and_check_share_slide_types(self):
        import deck_html
        import deck_pptx

        self.assertEqual(set(deck_html.TYPES), set(deck_pptx.TYPES))
        self.assertEqual(set(deck_html.TYPES), set(mq.SLIDE_FIELDS))

    def test_example_deck_passes_the_check(self):
        spec = json.loads(brandlib.token_placeholders(
            (BRAND / "templates" / "deck" / "example-deck.json").read_text(encoding="utf-8")))
        mq.check_deck(spec)

    def test_typos_and_short_rows_stop(self):
        for slide in ({"type": "cover", "title": "t", "subtitel": "x"},
                      {"type": "table", "title": "t", "columns": ["a", "b"], "rows": [["1"]]},
                      {"type": "stat", "value": "1"}):
            with self.assertRaises(SystemExit, msg=slide):
                mq.check_deck({"slides": [slide]})


class Fit(unittest.TestCase):
    """Text that overflowed its slot in real runs must stop the build before rendering."""

    def deck(self, slide):
        mq.check_deck({"slides": [slide]})

    def test_long_big_numbers_stop(self):
        chart = {"type": "chart", "title": "t", "chart": "bar", "categories": ["a"], "series": [{"name": "s", "values": [1]}]}
        for v in ("+14 个百分点", "−510ms"):
            with self.assertRaises(SystemExit, msg=v):
                self.deck({**chart, "takeaway": {"value": v, "label": "x"}})
        self.deck({**chart, "takeaway": {"value": "+14", "label": "检出率提升的百分点"}})
        with self.assertRaises(SystemExit):
            self.deck({"type": "stat", "value": "+14 个百分点", "label": "x"})
        self.deck({"type": "stat", "value": "4.5 个月", "label": "x"})

    def test_cover_title_fits_two_lines(self):
        with self.assertRaises(SystemExit):
            self.deck({"type": "cover", "title": "检索服务 v2 上线，P95 延迟降到 310ms，调用量增长 43%"})
        self.deck({"type": "cover", "title": "Magic\n[[文档系统]]"})

    def test_card_labels_are_not_counted_as_eyebrows(self):
        import deck_html

        spec = {"slides": [{"type": "cards", "title": "t", "cards": [{"label": f"L{n}", "title": "x"} for n in range(4)]}]}
        html, _ = deck_html.render_slides(spec)
        self.assertEqual(copy_lint.read_html(html).eyebrows, [])


class Security(unittest.TestCase):
    """A shared HTML report must never carry a private file from the machine that built it."""

    def test_only_images_inside_the_report_folder_embed(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            base = Path(td) / "doc"
            base.mkdir()
            (base / "ok.png").write_bytes(b"png")
            (Path(td) / "secret.txt").write_text("x")
            self.assertTrue(report._local_image("ok.png", base).startswith("file://"))
            for ref in ("../secret.txt", f"{td}/secret.txt", f"file://{td}/secret.txt", "notes.txt", "../ok.png"):
                with self.assertRaises(SystemExit, msg=ref):
                    report._local_image(ref, base)

    def test_markdown_cannot_point_an_image_at_a_private_file(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            with self.assertRaises(SystemExit):
                report.body_html("![x](/etc/hostname)", Path(td))


class Figures(unittest.TestCase):
    def test_charts_and_images_share_one_numbering(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(png())
            md = ('```chart\n{"chart": "bar", "categories": ["x"], "series": [{"name": "s", "values": [1]}], "card": {"title": "t"}}\n```\n\n'
                  "![标准组合标志](a.png)\n")
            body, charts = report.body_html(md, Path(td))
        self.assertTrue(charts)
        self.assertEqual(slot_specs(body)[0]["figure"], "图 1")
        self.assertIn('<figcaption><span class="fig-no">图 2</span>标准组合标志</figcaption>', body)
        self.assertIn('alt="标准组合标志"', body)

    def test_numbers_follow_reading_order(self):
        import report

        chart = '```chart\n{"chart": "bar", "categories": ["</script><b>"], "series": [{"name": "s", "values": [1]}], "card": {"title": "t"}}\n```'
        with tempfile.TemporaryDirectory() as td:
            for f in ("a.png", "b.png", "c.png"):
                (Path(td) / f).write_bytes(png())
            body, _ = report.body_html(f"![甲](a.png)\n\n{chart}\n\n![乙](b.png)\n![丙](c.png)\n", Path(td))
        self.assertLess(body.index("图 1</span>甲"), body.index("图 3</span>乙"))
        self.assertIn("图 4</span>丙", body)  # one image per line: each its own figure
        spec = slot_specs(body)[0]
        self.assertEqual((spec["figure"], spec["categories"]), ("图 2", ["</script><b>"]))
        self.assertEqual(body.count("</script>"), 1)

    def test_chart_inside_markdown_html_is_numbered(self):
        import report

        chart = '```chart\n{"chart": "bar", "categories": ["x"], "series": [{"name": "s", "values": [1]}], "card": {"title": "t"}}\n```'
        body, _ = report.body_html(f'<div markdown="1">\n\n{chart}\n\n</div>\n', BRAND)
        self.assertEqual(slot_specs(body)[0]["figure"], "图 1")

    def test_image_without_caption_stops(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(png())
            for md in ("![](a.png)\n", "![ ](a.png)\n", "![甲](a.png) ![](a.png)\n", "[![](a.png)](https://x.y)\n",
                       "- ![](a.png)\n", "![甲](a.png)\n紧跟一行说明\n"):
                with self.assertRaises(SystemExit, msg=md):
                    report.body_html(md, Path(td))

    def test_image_inside_a_sentence_is_not_a_figure(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(png())
            body, _ = report.body_html("图标 ![标志](a.png) 在这里。\n", Path(td))
        self.assertNotIn("mq-figure", body)

    def test_bitmaps_show_at_most_half_their_pixel_width(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "wide.png").write_bytes(png(1680))
            (Path(td) / "small.png").write_bytes(png(800, 600))
            (Path(td) / "d.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 200"/>')
            body, _ = report.body_html("![宽](wide.png)\n\n![窄](small.png)\n\n![矢量](d.svg)\n", Path(td))
        self.assertIn('<img style="max-width: min(100%, 840px)" alt="宽"', body)
        self.assertIn('<img style="max-width: min(100%, 400px)" alt="窄"', body)
        self.assertNotIn('style="max-width: min(100%, ', body.split('alt="矢量"')[0].rsplit("<img", 1)[1])

    def test_pdf_page_still_embeds_svg_figures(self):
        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "d.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"><text font-family="Inter">x</text></svg>')
            (Path(td) / "p.png").write_bytes(png())
            body = f'<img src="{(Path(td) / "d.svg").as_uri()}"><img src="{(Path(td) / "p.png").as_uri()}">'
            out = htmlkit.page("t", body, [], inline=False, charts=False)
        self.assertIn('src="data:image/svg+xml;base64,', out)
        self.assertIn(f'src="{(Path(td) / "p.png").as_uri()}"', out)  # a linked page keeps linking bitmaps

    def test_report_chart_needs_a_one_line_title(self):
        import report

        for card in ("", ', "card": {"description": "d"}', ', "card": {"title": "' + "很长的标题" * 7 + '"}'):
            md = '```chart\n{"chart": "bar", "categories": ["x"], "series": [{"name": "s", "values": [1]}]' + card + '}\n```\n'
            with self.assertRaises(SystemExit, msg=card):
                report.body_html(md, BRAND)

    def test_framed_svg_drops_card_padding_and_keeps_its_title_in_alt(self):
        import figures
        import report

        with tempfile.TemporaryDirectory() as td:
            figures.Figure("只有松烟能写小字").save(Path(td) / "f.svg")
            (Path(td) / "d.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 200"/>')
            body, _ = report.body_html("![来源：tokens.json](f.svg)\n\n![矢量](d.svg)\n", Path(td))
        self.assertIn('<figure class="mq-figure framed">', body)
        self.assertIn('alt="只有松烟能写小字。来源：tokens.json"', body)
        self.assertIn("图 1</span>来源：tokens.json</figcaption>", body)
        self.assertEqual(body.count("mq-figure framed"), 1)

    def test_user_style_on_an_image_is_kept(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(png(1000))
            body, _ = report.body_html('![甲](a.png){style="max-height: 200px"}\n', Path(td))
        self.assertIn('style="max-width: min(100%, 500px); max-height: 200px"', body)
        self.assertEqual(body.count("style="), 1)

    def test_pixel_width_reads_each_bitmap_format(self):
        import report

        jpeg = (b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
                b"\xff\xff\xc2\x00\x11\x08\x01\x2c\x02\x58\x03\x01\x22\x00\x02\x11\x01\x03\x11\x01")
        vp8 = b"RIFF\x00\x00\x00\x00WEBPVP8 \x00\x00\x00\x00\x00\x00\x00\x9d\x01\x2a\xd2\x04\x10\x00"
        vp8l = b"RIFF\x00\x00\x00\x00WEBPVP8L\x00\x00\x00\x00\x2f" + (1233).to_bytes(4, "little")
        files = {"a.png": png(1234), "a.gif": b"GIF89a\xd2\x04\x10\x00", "a.jpg": jpeg,
                 "a.webp": b"RIFF\x00\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x00\x00\x00\x00\xd1\x04\x00\x0f\x00\x00",
                 "b.webp": vp8, "c.webp": vp8l}
        with tempfile.TemporaryDirectory() as td:
            for name, data in files.items():
                (Path(td) / name).write_bytes(data)
            self.assertEqual({n: report.pixel_width(Path(td) / n) for n in files},
                             {"a.png": 1234, "a.gif": 1234, "a.jpg": 600, "a.webp": 1234, "b.webp": 1234, "c.webp": 1234})
            self.assertIsNone(report.pixel_width(Path(td) / "x.svg"))
            (Path(td) / "bad.png").write_bytes(b"not a png")
            (Path(td) / "cut.png").write_bytes(png()[:16])
            for name in ("bad.png", "cut.png", "gone.png"):  # unreadable, truncated, missing
                with self.assertRaises(SystemExit, msg=name):
                    report.pixel_width(Path(td) / name)

    def test_svg_carries_the_brand_fonts_it_names(self):
        import base64

        def fonts(svg: str) -> str:
            with tempfile.TemporaryDirectory() as td:
                f = Path(td) / "f.svg"
                f.write_text(svg, encoding="utf-8")
                uri = htmlkit.svg_with_fonts(f)
            return base64.b64decode(uri.split(",", 1)[1]).decode("utf-8")

        body = brandlib.load_tokens()["font"]["body"]["stack"]
        out = fonts(f'<svg xmlns="http://www.w3.org/2000/svg" font-family="{body}"><text font-weight="500">节点 A</text></svg>')
        self.assertEqual(out.count("@font-face { font-family: 'Inter'"), 4)  # every Inter face; the subsets are tiny
        self.assertIn("format('woff2')", out)
        self.assertNotIn("JetBrains Mono", out)
        tricky = fonts('<!-- from <svg> tool --><svg xmlns="http://www.w3.org/2000/svg" aria-label="a > b" '
                       'font-family="Inter"><text>x</text></svg>')
        self.assertIn('aria-label="a > b" font-family="Inter"><style>@font-face', tricky)  # after the whole root tag
        mono = fonts('<svg xmlns="http://www.w3.org/2000/svg"><text font-family="JetBrains Mono">x</text></svg>')
        self.assertIn("font-family: 'JetBrains Mono'", mono)
        self.assertNotIn("'Inter'", mono)
        plain = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'
        self.assertEqual(fonts(plain), plain)

    def test_contents_lists_the_numbered_sections(self):
        import report

        body, nav = report.contents('<h1>方法</h1><p>x</p><h1 id="res">结果 <em>A</em></h1><h1>R&amp;D</h1>')
        self.assertIn('<h1 id="res">结果 <em>A</em></h1>', body)
        self.assertIn('<h1 id="s3">R&amp;D</h1>', body)
        self.assertIn('<a href="#s1"><b>01</b>方法</a>', nav)
        self.assertIn('<a href="#res"><b>02</b>结果 A</a>', nav)
        self.assertIn('<a href="#s3"><b>03</b>R&amp;D</a>', nav)  # escaped once, as in the heading
        with self.assertRaises(SystemExit):
            report.contents("<p>no sections</p>")

    def test_toc_takes_true_or_false(self):
        import report

        with self.assertRaises(SystemExit):
            report.web_page({"title": "t", "toc": "yes"}, "<h1>a</h1>", "none", False)
        with tempfile.TemporaryDirectory() as td:  # a PDF-only build checks it too, before any browser starts
            src = Path(td) / "r.md"
            src.write_text("---\ntoc: yes\n---\n\n# a\n", encoding="utf-8")
            with self.assertRaises(SystemExit):
                report.build(src, Path(td) / "r", {"pdf"})


class SourceAppendix(unittest.TestCase):
    def test_each_external_destination_appears_once_with_its_title_and_full_url(self):
        import report

        body, _ = report.body_html(
            '| 资料 |\n|---|\n| [**公告**][a] |\n\n[再读][a]、[视频](https://example.org/video)、'
            '[章节](#s1)\n\n[a]: https://example.org/news?a=1&b=2 "AWS & partners"', Path("."))
        appendix = report.append_sources(body)[len(body):]
        self.assertEqual(appendix.count("<li>"), 2)
        self.assertIn('AWS &amp; partners<a href="https://example.org/news?a=1&amp;b=2">'
                      'https://example.org/news?a=1&amp;b=2</a>', appendix)
        self.assertIn('视频<a href="https://example.org/video">', appendix)
        self.assertNotIn("#s1", appendix)
        self.assertEqual(report.append_sources("<p>无外部链接</p>"), "<p>无外部链接</p>")


class Motif(unittest.TestCase):
    def test_same_title_same_cover(self):
        import motif

        self.assertEqual(motif.svg("品牌[[规范]]", 210, 101), motif.svg("品牌规范", 210, 101))
        self.assertEqual(motif.shapes("一行\n两行", 4.8, 7.5, True), motif.shapes("一行 两行", 4.8, 7.5, True))
        self.assertNotEqual(motif.svg("品牌规范", 210, 101), motif.svg("文档系统", 210, 101))

    def test_shapes_stay_inside_and_use_the_accent_once(self):
        import motif

        accent = brandlib.load_tokens()["color"]["brand"]["accent"]
        for n in range(40):
            for w, h, dark in ((210, 101, False), (880, 200, False), (390, 200, False), (4.8, 7.5, True),
                               (4.8, 7.5 - 150 / 96, True)):
                sh = motif.shapes(f"标题 {n}", w, h, dark)
                pts = [p for s in sh if s[0] == "poly" for p in s[1]]
                pts += [(s[1], s[2]) for s in sh if s[0] == "rect"] + [(s[1] + s[3], s[2] + s[4]) for s in sh if s[0] == "rect"]
                for x, y in pts:
                    self.assertTrue(-1e-6 <= x <= w + 1e-6 and -1e-6 <= y <= h + 1e-6, (n, w, h, x, y))
                self.assertLessEqual(sum(1 for s in sh if s[0] == "poly" and s[2] == accent), 2)  # body + tail


    def test_pptx_and_html_covers_get_the_same_shapes(self):
        import deck_html
        import deck_pptx
        import motif

        for panel_text in (False, True):
            w, h = deck_html.cover_panel(panel_text)
            self.assertAlmostEqual(w, deck_pptx.SW * deck_pptx.LAY["cover-panel-ratio"])
            self.assertAlmostEqual(h * 96, 720 - (deck_html.PANEL_TEXT_H if panel_text else 0))
        spec = {"title": "Magic\n[[文档系统]]"}
        ctx = deck_html.Ctx({"slides": [spec]})
        html_cover = deck_html.s_cover(ctx, spec, 1)
        art = motif.svg("Magic 文档系统", *deck_html.cover_panel(False), dark=True, cls="abs cover-art")
        self.assertIn(art.split(">", 1)[1], html_cover)
        self.assertNotIn('class="abs panel"', html_cover)
        self.assertIn('class="abs panel"', deck_html.s_cover(ctx, {**spec, "panel_text": "x"}, 1))

    def test_every_theme_draws_from_its_tokens(self):
        import motif

        old = brandlib.THEME
        try:
            for theme in [None] + [f.stem for f in (BRAND / "tokens" / "themes").glob("*.json")]:
                brandlib.THEME = theme
                c = brandlib.load_tokens()["color"]
                allowed = ({v for k in ("brand", "light", "dark") for v in c[k].values()}
                           | set(c["primary-scale"].values()) | set(c["chart"]) | {"#FFFFFF"})
                for dark in (False, True):
                    used = {s[5] if s[0] == "line" else s[-1] for s in motif.shapes("配色", 210, 101, dark)}
                    self.assertLessEqual(used, allowed, theme)
        finally:
            brandlib.THEME = old

    def test_bad_sizes_stop(self):
        import motif

        with self.assertRaises(SystemExit):
            motif.shapes("t", 0, 10)


class RenderFence(unittest.TestCase):
    def test_only_data_the_skill_and_the_linked_files_load(self):
        with tempfile.TemporaryDirectory() as td:
            doc = Path(td) / "doc"
            doc.mkdir()
            (doc / "a.png").write_bytes(png())
            (doc / "notes.txt").write_text("x")  # next to the source, but not linked from it
            (Path(td) / "secret.txt").write_text("x")
            (doc / "link.png").symlink_to(Path(td) / "secret.txt")
            folders, files = [BRAND.resolve()], {(doc / "a.png").resolve()}
            self.assertTrue(htmlkit.may_load((doc / "a.png").as_uri(), folders, files))
            self.assertTrue(htmlkit.may_load((BRAND / "fonts" / "Inter-Regular.ttf").as_uri(), folders, files))
            self.assertTrue(htmlkit.may_load("data:image/png;base64,AAAA", folders, files))
            for url in ((doc / "notes.txt").as_uri(), (Path(td) / "secret.txt").as_uri(), (doc / "link.png").as_uri(),
                        f"file://{doc}/../secret.txt", "http://127.0.0.1:8000/x.png", "https://example.com/a.png",
                        "http://169.254.169.254/latest/", "ws://127.0.0.1:1/x", "ftp://x/y", "chrome://version"):
                self.assertFalse(htmlkit.may_load(url, folders, files), url)

    def test_report_pages_may_load_only_the_images_the_source_links(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "img").mkdir()
            (Path(td) / "img" / "a.png").write_bytes(png())
            body, _ = report.body_html("![甲](img/a.png)\n", Path(td))
            self.assertEqual(report.linked_files(body), {(Path(td) / "img" / "a.png").resolve()})


class FigureSamples(unittest.TestCase):
    def test_committed_samples_match_tokens(self):
        import figures

        for name, svg in figures.render().items():
            self.assertEqual((figures.OUT / name).read_text(encoding="utf-8"), svg,
                             f"templates/figures/{name} is stale: run scripts/figures.py")

    def test_samples_use_only_token_colours_and_the_frame(self):
        import re

        import figures

        c = brandlib.load_tokens()["color"]
        allowed = {v.upper() for group in ("brand", "light", "primary-scale") for v in c[group].values()}
        allowed |= {v.upper() for v in c["chart"]} | {c["dark"]["bg"].upper(), "#FFFFFF"}
        for name, svg in figures.render().items():
            used = {h.upper() for h in re.findall(r"#[0-9A-Fa-f]{6}\b", svg)}
            self.assertLessEqual(used, allowed, name)
            if not name.startswith("illus"):
                self.assertIn(f'viewBox="0 0 {figures.W} ', svg, name)
                self.assertIn('data-mq-frame="1"', svg, name)
                h = float(re.search(r'viewBox="0 0 [\d.]+ ([\d.]+)"', svg).group(1))
                self.assertLessEqual(h, figures.W * 2 / 3, f"{name}: taller than two thirds of its width")
                self.assertFalse([v for v in re.findall(r'font-size="([\d.]+)"', svg) if float(v) < figures.MIN_TEXT], name)


class FigureKit(unittest.TestCase):
    def fig(self, **kw):
        import figures

        return figures.Figure("标题", **kw)

    def stops(self, f, words):
        with self.assertRaises(SystemExit) as e:
            f.svg()
        self.assertIn(words, str(e.exception))

    def test_overlapping_text_stops(self):
        f = self.fig()
        x, y, *_ = f.area
        f.text(x, y + 20, "第一段文字")
        f.text(x + 30, y + 24, "第二段文字")
        self.stops(f, "overlaps")

    def test_text_off_the_content_area_stops(self):
        f = self.fig()
        f.text(940, 300, "太靠右了")
        self.stops(f, "leaves the content area")

    def test_text_across_a_box_edge_stops(self):
        f = self.fig()
        x, y, *_ = f.area
        f.box(x, y, 200, 100, "框")
        f.text(x + 180, y + 50, "压在框线上")
        self.stops(f, "crosses the edge")

    def test_connector_through_a_box_stops(self):
        f = self.fig()
        x, y, *_ = f.area
        f.box(x + 100, y, 200, 100, "框")
        f.arrow((x, y + 50), (x + 400, y + 50))
        self.stops(f, "runs through a box")

    def test_diagonal_and_crowded_boxes_stop_at_once(self):
        f = self.fig()
        x, y, *_ = f.area
        with self.assertRaises(SystemExit):
            f.arrow((x, y), (x + 100, y + 100))
        with self.assertRaises(SystemExit):
            f.box(x, y, 120, 60, "名称", "一句很长很长的说明文字，放不进这么矮的框", tag="tag.py")
        with self.assertRaises(SystemExit):
            f.text(x, y, "小字", 12)

    def test_overlapping_boxes_and_stray_lines_stop(self):
        f = self.fig()
        x, y, *_ = f.area
        f.box(x, y, 200, 140, "甲")
        f.box(x + 150, y + 90, 200, 140, "乙")
        self.stops(f, "overlaps a box")
        f = self.fig()
        f.polyline([(f.area[0], f.area[1]), (f.area[0], 10)])
        self.stops(f, "leaves the content area")
        f = self.fig()
        x, y, *_ = f.area
        f.dot(x + 100, y + 50)
        f.arrow((x, y + 50), (x + 300, y + 50))
        self.stops(f, "through a mark")

    def test_one_highlight_only(self):
        f = self.fig()
        x, y, *_ = f.area
        f.box(x, y, 200, 100, "甲", hot=True)
        with self.assertRaises(SystemExit):
            f.note(x + 300, y + 40, "乙")

    def test_long_title_and_bad_height_stop(self):
        import figures

        with self.assertRaises(SystemExit):
            figures.Figure("这一行标题写得太长了，" * 4)
        with self.assertRaises(SystemExit):
            figures.Figure("标题", height=700)

    def test_wrap_keeps_punctuation_and_words(self):
        import figures

        rows = figures.wrap("把同一份网页，按 A4 分页 print_preview 打印。", 150, 15)
        self.assertFalse([r for r in rows if r[:1] in "，。"])
        self.assertIn("print_preview", "".join(rows))
        self.assertTrue(all(figures.text_width(r, 15) <= 150 for r in rows if " " not in r.strip()))

    def test_takeaway_band_shrinks_the_area(self):
        a, b = self.fig().area, self.fig(takeaway="结论").area
        self.assertEqual(a[3] - b[3], 52)


class DeckPptx(unittest.TestCase):
    def test_pptx_builds_without_a_browser(self):
        """Without chart slides the PPTX builder never starts Chromium, so its shapes and fonts can be read here."""
        import deck_pptx
        import motif
        from pptx import Presentation

        spec = json.loads(brandlib.token_placeholders(
            (BRAND / "templates" / "deck" / "example-deck.json").read_text(encoding="utf-8")))
        spec["slides"] = [s for s in spec["slides"] if s["type"] != "chart"]
        spec["slides"][0]["panel_text"] = "2026 年 12 月"
        with tempfile.TemporaryDirectory() as td:
            out = deck_pptx.build(spec, Path(td) / "d.pptx")
            prs = Presentation(str(out))
        cover = prs.slides[0]
        w, h = deck_pptx.cover_panel(True)
        polys = sum(1 for s in motif.shapes(spec["slides"][0]["title"], w, h, True) if s[0] == "poly")
        self.assertEqual(sum(1 for s in cover.shapes if s.shape_type == 5), polys)  # MSO_SHAPE_TYPE.FREEFORM
        strip_top, strip_h = deck_pptx.Inches(h), deck_pptx.Inches(deck_pptx.SH - h)
        self.assertTrue(any(s.shape_type == 1 and abs(s.top - strip_top) < 2 and abs(s.height - strip_h) < 2
                            for s in cover.shapes))  # the panel_text strip under the motif

        def faces(slide, text):
            return {r.font._rPr.find(deck_pptx.qn("a:latin")).get("typeface")
                    for s in slide.shapes if s.has_text_frame for p in s.text_frame.paragraphs for r in p.runs
                    if r.text == text}

        mono = brandlib.load_tokens()["font"]["mono"]["latin"]
        self.assertEqual(faces(cover, spec["slides"][0]["date"]), {mono})
        self.assertEqual(faces(prs.slides[1], f"02 / {len(spec['slides']):02d}"), {mono})
        self.assertEqual(faces(prs.slides[1], "01"), {mono})  # agenda number


class Themes(unittest.TestCase):
    def test_unknown_theme_key_stops(self):
        with self.assertRaises(SystemExit):
            brandlib._merge({"color": {"brand": {"primary": "#000"}}}, {"color": {"brand": {"primay": "#111"}}})

    def test_shipped_themes_merge(self):
        base = json.loads(brandlib.TOKENS_PATH.read_text(encoding="utf-8"))
        for f in (BRAND / "tokens" / "themes").glob("*.json"):
            brandlib._merge(base, json.loads(f.read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
