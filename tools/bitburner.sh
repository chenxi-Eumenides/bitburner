#!/usr/bin/env bash
# Cross-platform management CLI wrapper (Linux/macOS).
#   bitburner.sh start|stop|restart|status
# The actual logic lives in bitburner.mjs (also usable from Windows via bitburner.cmd
# or directly with `node bitburner.mjs <command>` / `bun bitburner.mjs <command>`).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -n "${BITBURNER_RUNTIME:-}" ]; then
  RUNTIME="$BITBURNER_RUNTIME"
elif command -v node >/dev/null 2>&1; then
  RUNTIME="node"
elif command -v bun >/dev/null 2>&1; then
  RUNTIME="bun"
else
  echo "[bitburner] ERROR: node or bun not found in PATH" >&2
  exit 1
fi

exec "$RUNTIME" "$SCRIPT_DIR/bitburner.mjs" "$@"
