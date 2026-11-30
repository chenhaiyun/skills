"""Render SKILL.md and references/brand-guidelines.md from their sources through the token placeholders.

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


def rendered() -> dict[Path, str]:
    return {out: token_placeholders(src.read_text(encoding="utf-8")) for out, src in TARGETS.items()}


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
