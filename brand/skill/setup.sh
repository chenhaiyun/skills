#!/usr/bin/env bash
# One-time (idempotent) setup for the mingfeiq-brand skill: a Python venv with the toolkit's
# dependencies, plus a check for Chromium. Prints the Python to use on its last line.
#   bash ~/.claude/skills/mingfeiq-brand/setup.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
VENV="${MQ_VENV:-$HOME/.local/share/mingfeiq-brand/venv}"
REQ="$DIR/brand/requirements.txt"
STAMP="$VENV/.mq-requirements"

if [[ ! -x "$VENV/bin/python" ]]; then
  python3 -m venv "$VENV" || { echo "setup: python3 -m venv failed; install python3-venv first" >&2; exit 1; }
fi
if ! cmp -s "$REQ" "$STAMP"; then
  "$VENV/bin/pip" install --quiet --upgrade pip
  "$VENV/bin/pip" install --quiet -r "$REQ"
  cp "$REQ" "$STAMP"
fi
if ! command -v chromium >/dev/null && ! command -v chromium-browser >/dev/null && ! command -v google-chrome >/dev/null; then
  echo "setup: Chromium or Google Chrome is needed for HTML/PDF and chart images; install one and rerun" >&2
  exit 1
fi
command -v soffice >/dev/null || echo "setup: note: LibreOffice (soffice) is not installed; PPT pages can't be previewed as images" >&2
echo "$VENV/bin/python"
