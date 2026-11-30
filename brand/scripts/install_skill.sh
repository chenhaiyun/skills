#!/usr/bin/env bash
# Assemble the mingfeiq-brand skill from this repo (the single source) into ~/.claude/skills/mingfeiq-brand.
# Rerun after changing the brand or the toolkit; it copies over the previous install.
#   PY=.venv/bin/python brand/scripts/install_skill.sh      (any python3 works: only the stdlib is used here)
set -euo pipefail
PY="${PY:-python3}"
B="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${MQ_SKILL_DIR:-$HOME/.claude/skills/mingfeiq-brand}"
X=(--exclude __pycache__ --exclude .hallmark)

mkdir -p "$DEST/brand/charts" "$DEST/brand/variants" "$DEST/references"
for d in scripts tokens logo fonts templates; do rsync -a "${X[@]}" "$B/$d/" "$DEST/brand/$d/"; done
rsync -a "$B/charts/dist/" "$DEST/brand/charts/dist/"
cp "$B/charts/README.md" "$DEST/brand/charts/README.md"
cp "$B/requirements.txt" "$B/guidelines.md" "$B/README.md" "$B/MingfeiQ-brand-guidelines.pdf" "$B/MingfeiQ-brand-guidelines.html" "$DEST/brand/"
# colour variants: only what mq.py reads (tokens.css and logos), not their example outputs
rsync -a "${X[@]}" --include '*/' --include 'tokens.css' --include 'logo/***' --exclude '*' "$B/variants/" "$DEST/brand/variants/"
cp "$B/skill/setup.sh" "$DEST/setup.sh"; chmod +x "$DEST/setup.sh"
# SKILL.md and the guidelines are rendered through the token placeholders, so they quote live values
render() { "$PY" -c 'import sys; sys.path.insert(0, sys.argv[1]); from brandlib import token_placeholders; sys.stdout.write(token_placeholders(open(sys.argv[2], encoding="utf-8").read()))' "$B/scripts" "$1"; }
render "$B/skill/SKILL.md" > "$DEST/SKILL.md"
render "$B/guidelines.md" > "$DEST/references/brand-guidelines.md"
echo "installed $DEST ($(du -sh "$DEST" | cut -f1))"
