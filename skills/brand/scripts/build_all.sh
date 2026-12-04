#!/usr/bin/env bash
# Rebuild every generated brand artefact from tokens/tokens.json, including this skill's SKILL.md.
#   PY=.venv/bin/python scripts/build_all.sh               # default brand  -> the repo's docs/brand-examples/
#   PY=.venv/bin/python MQ_THEME=moss scripts/build_all.sh  # colour variant -> variants/moss/
# The chart bundle (charts/dist) is prebuilt; rebuild it with `npm ci && npm run build` in charts
# only when chart code changes (colours come from tokens.css at runtime).
set -euo pipefail
PY="${PY:-python3}"
B="$(cd "$(dirname "$0")/.." && pwd)"
MQ="$PY $B/scripts/mq.py"
"$PY" "$B/scripts/build_assets.py"
if [[ -n "${MQ_THEME:-}" ]]; then
  OUT="$B/variants/$MQ_THEME"
else
  OUT="$(cd "$B/../.." && pwd)/docs/brand-examples"  # outside the skill, so installs don't carry 4 MB of samples
  "$PY" "$B/scripts/figures.py" >/dev/null  # sample figures in templates/figures, drawn from the default tokens
  $MQ report "$B/guidelines.md" -o "$B/MingfeiQ-brand-guidelines"
  # SKILL.md and the agent-readable guidelines quote live token values through the placeholders
  "$PY" "$B/scripts/render_skill.py"
fi
$MQ deck "$B/templates/deck/example-deck.json" -o "$OUT/MingfeiQ-example-deck"
$MQ report "$B/templates/report/example-report.md" -o "$OUT/MingfeiQ-example-report"
$MQ report "$B/templates/report/example-report.md" -o "$OUT/MingfeiQ-example-report-dark" --cover dark --formats pdf
