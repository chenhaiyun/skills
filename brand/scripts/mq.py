"""MingfeiQ document builder: one source, every format.

  python brand/scripts/mq.py deck   SPEC.json -o out/name [--formats pptx,html,pdf]
  python brand/scripts/mq.py report DOC.md    -o out/name [--formats html,pdf] [--cover light|dark|none]

`-o` is the output path without extension; each format adds its own (.pptx/.html/.pdf).
Defaults: decks -> pptx,html,pdf; reports -> html,pdf.
Set MQ_THEME=<name> to use a colour variant from brand/tokens/themes/.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="kind", required=True)
    d = sub.add_parser("deck", help="JSON slide spec -> pptx / html / pdf")
    d.add_argument("spec", type=Path)
    d.add_argument("-o", "--out", type=Path, required=True)
    d.add_argument("--formats", default="pptx,html,pdf")
    d.add_argument("--allow-copy", action="store_true", help="build even when copy_lint reports a FAIL")
    r = sub.add_parser("report", help="Markdown report -> html / pdf")
    r.add_argument("markdown", type=Path)
    r.add_argument("-o", "--out", type=Path, required=True)
    r.add_argument("--formats", default="html,pdf")
    r.add_argument("--cover", choices=["light", "dark", "none"], default="light")
    r.add_argument("--allow-copy", action="store_true", help="build even when copy_lint reports a FAIL")
    a = ap.parse_args(argv)

    formats = {f.strip().lower() for f in a.formats.split(",") if f.strip()}
    src = a.spec if a.kind == "deck" else a.markdown
    _copy_check(src, a.allow_copy)
    out = a.out.with_suffix("") if a.out.suffix in (".pptx", ".html", ".pdf") else a.out  # "deck-v1.2" stays whole
    written: list[Path] = []
    if a.kind == "deck":
        bad = formats - {"pptx", "html", "pdf"}
        if bad:
            raise SystemExit(f"deck formats: pptx, html, pdf (got {', '.join(sorted(bad))})")
        from brandlib import token_placeholders

        spec = json.loads(token_placeholders(a.spec.read_text(encoding="utf-8")))
        check_deck(spec)
        if "pptx" in formats:
            import deck_pptx

            written.append(deck_pptx.build(spec, Path(f"{out}.pptx")))
        if formats & {"html", "pdf"}:
            import deck_html

            written += deck_html.build(spec, out, formats & {"html", "pdf"})
    else:
        bad = formats - {"html", "pdf"}
        if bad:
            raise SystemExit(f"report formats: html, pdf (got {', '.join(sorted(bad))}); for slides use `mq.py deck`")
        import report

        written += report.build(a.markdown, out, formats, a.cover)
    for p in written:
        print(p)


# Every field a slide type reads (brand/templates/deck/README.md); a typo would otherwise vanish silently.
CHART = {"chart", "categories", "series", "highlight", "labels", "unit", "yAxis", "center", "donut", "native"}
SLIDE_FIELDS = {
    "cover": ({"title"}, {"kicker", "subtitle", "author", "date", "panel_text"}),
    "agenda": ({"items"}, {"title", "kicker"}),
    "section": ({"title"}, {"number", "subtitle"}),
    "bullets": ({"title", "bullets"}, {"kicker", "note", "dark"}),
    "cards": ({"title", "cards"}, {"kicker"}),
    "chart": ({"title", "chart", "categories", "series"}, CHART | {"kicker", "takeaway", "source"}),
    "table": ({"title", "columns", "rows"}, {"kicker", "numeric", "source"}),
    "stat": ({"value", "label"}, {"kicker", "text", "dark"}),
    "quote": ({"quote"}, {"by"}),
    "closing": (set(), {"title", "subtitle", "contacts"}),
}


def check_deck(spec: dict) -> None:
    unknown_top = set(spec) - {"title", "footer", "slides"}
    if unknown_top or not spec.get("slides"):
        raise SystemExit(f"deck spec: needs \"slides\"; unknown top-level fields {sorted(unknown_top)}")
    for i, sd in enumerate(spec["slides"], start=1):
        kind = sd.get("type")
        if kind not in SLIDE_FIELDS:
            raise SystemExit(f"slide {i}: unknown type {kind!r}; choose from {sorted(SLIDE_FIELDS)}")
        need, may = SLIDE_FIELDS[kind]
        if missing := need - set(sd):
            raise SystemExit(f"slide {i} ({kind}): missing {sorted(missing)}")
        if extra := set(sd) - need - may - {"type"}:
            raise SystemExit(f"slide {i} ({kind}): unknown fields {sorted(extra)}; allowed {sorted(need | may)}")
        if kind == "table" and any(len(r) != len(sd["columns"]) for r in sd["rows"]):
            raise SystemExit(f"slide {i} (table): every row needs {len(sd['columns'])} cells, one per column")
        _check_fit(i, kind, sd)


# Big type has fixed slots on the 16:9 grid. Measured in display width (a CJK character counts 2):
# beyond these the text wraps over the line below it in the PPT. Measured from the slot sizes.
FIT = {"takeaway": 5, "stat": 9, "cover_line": 18, "cover_lines": 2}


def _check_fit(i: int, kind: str, sd: dict) -> None:
    from brandlib import width

    def stop(what: str, text, limit: int, fix: str):
        raise SystemExit(f"slide {i} ({kind}): {what} {text!r} is {width(text)} wide, the slot holds {limit} "
                         f"(a CJK character counts 2). {fix}")

    tk = sd.get("takeaway") or {}
    if "value" in tk and width(tk["value"]) > FIT["takeaway"]:
        stop("takeaway value", tk["value"], FIT["takeaway"], "Keep just the number there and put the unit in the label.")
    if kind == "stat" and width(sd["value"]) > FIT["stat"]:
        stop("value", sd["value"], FIT["stat"], "Keep just the number there and put the unit in the label.")
    if kind == "cover":
        lines = str(sd["title"]).split("\n")
        wrapped = sum(-(-max(width(l), 1) // FIT["cover_line"]) for l in lines)
        if wrapped > FIT["cover_lines"]:
            raise SystemExit(f"slide {i} (cover): the title takes {wrapped} lines; the cover holds "
                             f"{FIT['cover_lines']} of about {FIT['cover_line'] // 2} CJK characters. "
                             "Shorten it and move the rest into the subtitle.")


def _copy_check(path: Path, allow: bool) -> None:
    """taste-skill style copy lint (copy_lint.py) on the source; FAILs stop the build."""
    import copy_lint

    findings = copy_lint.lint_file(path)
    if not findings:
        return
    print(copy_lint.report(path, findings), file=sys.stderr)
    if any(f.level == "FAIL" for f in findings) and not allow:
        raise SystemExit("copy_lint: fix the FAILs above (or rerun with --allow-copy to build anyway)")


if __name__ == "__main__":
    main()
