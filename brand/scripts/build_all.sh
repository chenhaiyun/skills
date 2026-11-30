#!/usr/bin/env bash
# Rebuild every generated brand artefact from tokens/tokens.json.
#   PY=.venv/bin/python brand/scripts/build_all.sh               # default brand  -> brand/examples/
#   PY=.venv/bin/python MQ_THEME=moss brand/scripts/build_all.sh  # colour variant -> brand/variants/moss/
# The chart bundle (brand/charts/dist) is prebuilt; rebuild it with `npm ci && npm run build` in brand/charts
# only when chart code changes (colours come from tokens.css at runtime).
set -euo pipefail
PY="${PY:-python3}"
B="$(cd "$(dirname "$0")/.." && pwd)"
MQ="$PY $B/scripts/mq.py"
"$PY" "$B/scripts/build_assets.py"
if [[ -n "${MQ_THEME:-}" ]]; then
  OUT="$B/variants/$MQ_THEME"
else
  OUT="$B/examples"
  $MQ report "$B/guidelines.md" -o "$B/MingfeiQ-brand-guidelines"
fi
$MQ deck "$B/templates/deck/example-deck.json" -o "$OUT/MingfeiQ-example-deck"
$MQ report "$B/templates/report/example-report.md" -o "$OUT/MingfeiQ-example-report"
$MQ report "$B/templates/report/example-report.md" -o "$OUT/MingfeiQ-example-report-dark" --cover dark --formats pdf
