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
        deck = {"slides": [{"type": "closing", "contacts": ["hi@fake.com"]},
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
               {"chart": "bar", "categories": ["a"]}]
        for spec in bad:
            with self.assertRaises(SystemExit, msg=spec):
                htmlkit.normalize_chart(spec)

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
        self.deck({"type": "cover", "title": "MingfeiQ\n[[文档系统]]"})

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
            (Path(td) / "a.png").write_bytes(b"png")
            md = ('```chart\n{"chart": "bar", "categories": ["x"], "series": [{"name": "s", "values": [1]}]}\n```\n\n'
                  "![标准组合标志](a.png)\n")
            body, charts = report.body_html(md, Path(td))
        self.assertTrue(charts)
        self.assertIn('"figure": "图 1"', body)
        self.assertIn('<figcaption><span class="fig-no">图 2</span>标准组合标志</figcaption>', body)
        self.assertIn('alt="标准组合标志"', body)

    def test_image_without_caption_stops(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(b"png")
            with self.assertRaises(SystemExit):
                report.body_html("![](a.png)\n", Path(td))

    def test_image_inside_a_sentence_is_not_a_figure(self):
        import report

        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "a.png").write_bytes(b"png")
            body, _ = report.body_html("图标 ![标志](a.png) 在这里。\n", Path(td))
        self.assertNotIn("mq-figure", body)

    def test_contents_lists_the_numbered_sections(self):
        import report

        body, nav = report.contents("<h1>方法</h1><p>x</p><h1>结果 <em>A</em></h1>")
        self.assertIn('<h1 id="s2">结果 <em>A</em></h1>', body)
        self.assertIn('<a href="#s1"><b>01</b>方法</a>', nav)
        self.assertIn('<a href="#s2"><b>02</b>结果 A</a>', nav)

    def test_toc_takes_true_or_false(self):
        import report

        with self.assertRaises(SystemExit):
            report.web_page({"title": "t", "toc": "yes"}, "<h1>a</h1>", "none", False)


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
            for w, h, dark in ((210, 101, False), (880, 200, False), (4.8, 7.5, True)):
                sh = motif.shapes(f"标题 {n}", w, h, dark)
                pts = [p for s in sh if s[0] == "poly" for p in s[1]]
                pts += [(s[1], s[2]) for s in sh if s[0] == "rect"] + [(s[1] + s[3], s[2] + s[4]) for s in sh if s[0] == "rect"]
                for x, y in pts:
                    self.assertTrue(-1e-6 <= x <= w + 1e-6 and -1e-6 <= y <= h + 1e-6, (n, w, h, x, y))
                self.assertLessEqual(sum(1 for s in sh if s[0] == "poly" and s[2] == accent), 2)  # body + tail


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
