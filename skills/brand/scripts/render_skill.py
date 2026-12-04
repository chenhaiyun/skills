"""Render SKILL.md and references/brand-guidelines.md (with a contents list on top) from their sources through the token placeholders.

Run by build_all.sh; `--check` exits 1 when the committed files are out of date (used by the tests).
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from brandlib import BRAND, token_placeholders  # noqa: E402

TARGETS = {  # rendered file -> source
    BRAND / "SKILL.md": BRAND / "templates" / "skill" / "SKILL.src.md",
    BRAND / "references" / "brand-guidelines.md": BRAND / "guidelines.md",
}


def with_contents(text: str) -> str:
    """Put a contents list after the front matter: agents often read only the top of a long file."""
    head, sep, body = text.partition("\n---\n")  # the front matter's closing line
    if not text.startswith("---\n") or not sep:
        raise SystemExit("render_skill: guidelines.md must start with front matter")
    sections: list[tuple[str, list[str]]] = []
    fenced = False
    for line in body.splitlines():
        if line.startswith("```"):
            fenced = not fenced
        elif fenced:
            continue
        elif line.startswith("# "):
            sections.append((line[2:].strip(), []))
        elif line.startswith("## ") and sections:
            sections[-1][1].append(line[3:].strip())
    rows = [f"- {h1}" + (f"：{'、'.join(h2)}" if h2 else "") for h1, h2 in sections]
    return f"{head}{sep}\n目录\n\n" + "\n".join(rows) + "\n" + body


def rendered() -> dict[Path, str]:
    out = {dst: token_placeholders(src.read_text(encoding="utf-8")) for dst, src in TARGETS.items()}
    out[BRAND / "references" / "brand-guidelines.md"] = with_contents(out[BRAND / "references" / "brand-guidelines.md"])
    return out


if __name__ == "__main__":
    want = rendered()
    if "--check" in sys.argv:
        stale = [str(p.relative_to(BRAND)) for p, text in want.items() if not p.exists() or p.read_text(encoding="utf-8") != text]
        if stale:
            raise SystemExit(f"out of date (run scripts/build_all.sh): {', '.join(stale)}")
        sys.exit(0)
    for p, text in want.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
        print(p.relative_to(BRAND))
