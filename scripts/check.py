"""Repo check: every skill is well formed, listed in the marketplace, and its tests pass.

  python scripts/check.py            (stdlib only; a skill's own tests may need its requirements.txt)
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
errors: list[str] = []


def frontmatter(skill_md: Path) -> dict[str, str]:
    text = skill_md.read_text(encoding="utf-8")
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not m:
        errors.append(f"{skill_md}: no YAML frontmatter")
        return {}
    return dict(re.findall(r"^(\w[\w-]*):[ \t]*(.+)$", m.group(1), re.M))


skills = sorted(p.parent for p in (ROOT / "skills").glob("*/SKILL.md"))
for s in skills:
    fm = frontmatter(s / "SKILL.md")
    rel = s.relative_to(ROOT)
    if fm.get("name") != s.name:
        errors.append(f"{rel}: frontmatter name {fm.get('name')!r} must equal the folder name")
    for key, value in fm.items():
        # strict YAML parsers (npx skills, Codex) skip a skill whose unquoted value has these; Claude Code doesn't
        if value[0] not in "'\"" and (": " in value or " #" in value or value.endswith(":") or value[0] in "[]{}&*!|>%@`?-,#"):
            errors.append(f"{rel}: frontmatter {key} isn't valid as an unquoted YAML value; reword it or quote it")
    desc = fm.get("description", "")
    if not desc or len(desc) > 1024:
        errors.append(f"{rel}: description must be 1 to 1024 characters (has {len(desc)})")
    # a real token path left in braces means the skill was not rebuilt; {{color.x.y}}-style examples are docs
    real = r"\{\{\s*(?:var:|contrast:)?color\.(?:brand|light|dark|chart|primary-scale|semantic)\.[^}]*\}\}"
    if left := re.findall(real, (s / "SKILL.md").read_text(encoding="utf-8")):
        errors.append(f"{rel}: SKILL.md has unrendered token placeholders {left[:3]}")

listed: set[Path] = set()
market = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
for plugin in market["plugins"]:
    base = (ROOT / plugin["source"]).resolve()
    for rel in plugin.get("skills", []):
        path = (base / rel).resolve()
        if not (path / "SKILL.md").exists():
            errors.append(f"plugin {plugin['name']}: {rel} has no SKILL.md")
        listed.add(path)
for s in skills:
    if s.resolve() not in listed:
        errors.append(f"{s.relative_to(ROOT)}: not listed in any plugin in .claude-plugin/marketplace.json")

for s in skills:
    if any((s / "tests").glob("test*.py")):
        r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", str(s / "tests"), "-t", str(s / "tests")],
                           capture_output=True, text=True, env={"PYTHONDONTWRITEBYTECODE": "1", **dict(__import__("os").environ)})
        last = (r.stderr.strip().splitlines() or ["?"])[-1]
        print(f"{s.relative_to(ROOT)} tests: {last}")
        if r.returncode:
            errors.append(f"{s.relative_to(ROOT)}: tests failed\n{r.stderr[-2000:]}")
    # Node skills: tests/*.test.mjs run with node --test (needs `npm ci` in the skill first)
    if node_tests := sorted(str(p) for p in (s / "tests").glob("*.test.mjs")):
        if (s / "package.json").exists() and not (s / "node_modules").is_dir():
            errors.append(f"{s.relative_to(ROOT)}: run `npm ci` in {s.relative_to(ROOT)} before the checks")
            continue
        r = subprocess.run(["node", "--test", *node_tests], capture_output=True, text=True, cwd=s)
        tail = [l for l in r.stdout.splitlines() if l.startswith(("ℹ pass", "ℹ fail"))]
        print(f"{s.relative_to(ROOT)} node tests: {', '.join(t[2:] for t in tail) or '?'}")
        if r.returncode:
            errors.append(f"{s.relative_to(ROOT)}: node tests failed\n{r.stdout[-3000:]}{r.stderr[-1000:]}")

print(f"{len(skills)} skill(s) checked")
if errors:
    print("\n".join(f"FAIL {e}" for e in errors))
    sys.exit(1)
print("OK")
