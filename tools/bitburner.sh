#!/usr/bin/env bash
# Manage the bitburner gateway/daemon (source/server/index.mjs).
#   tools/bitburner.sh start|stop|restart|status
#
# Runs the gateway in the background with nohup; logs go to <dataDir>/server.log
# and the engine's own output to <dataDir>/engine.log. A pid file lives in the
# data dir. `node source/server/index.mjs` still works for foreground runs.
#
# Defaults come from config.json; env overrides: PORT (8000), HOST (0.0.0.0), BITBURNER_DATA_DIR
# (<root>/runtime), REMOTE_API_PORT (0 = disabled; /remote-api is on PORT),
# BITBURNER_NO_LEGACY_IMPORT.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Read defaults from config.json (auto-generated if missing); env still wins.
if [ -f "$ROOT/source/server/lib/config.mjs" ]; then
  eval "$(cd "$ROOT" && node --input-type=module -e '
    import { loadConfig } from "./source/server/lib/config.mjs";
    const c = loadConfig(process.env);
    const q = JSON.stringify;
    console.log(`CFG_PORT=${q(c.port)}`);
    console.log(`CFG_DATA_DIR=${q(c.dataDir)}`);
    console.log(`CFG_WORKSPACE_DIR=${q(c.workspaceDir)}`);
  ')"
fi
PORT="${PORT:-${CFG_PORT:-8000}}"
HOST="${HOST:-0.0.0.0}"
DATA_DIR="${BITBURNER_DATA_DIR:-${CFG_DATA_DIR:-$ROOT/runtime}}"
PID_FILE="$DATA_DIR/bitburner-gateway.pid"
LOG_FILE="$DATA_DIR/server.log"

mkdir -p "$DATA_DIR"

pid_alive() {
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

ensure_builds() {
  if [ ! -f "$ROOT/build/server/server.js" ]; then
    echo "[bitburner] engine bundle missing (build/server/server.js); building (no packages installed)..."
    "$ROOT/tools/build-server.sh" || echo "[bitburner] WARNING: build failed; gateway will keep retrying and serve 503"
  fi
  if [ ! -f "$ROOT/build/web-client/index.html" ]; then
    echo "[bitburner] NOTE: build/web-client/ is not built yet; static pages will 503 until built (APIs unaffected)"
  fi
}

start() {
  if pid_alive; then
    echo "[bitburner] already running (pid $(cat "$PID_FILE"), port $PORT)"
    return 0
  fi
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$pid" ]; then
    echo "[bitburner] removing stale pid file (pid $pid not alive)"
    rm -f "$PID_FILE"
  fi
  ensure_builds
  echo "[bitburner] starting gateway on ${HOST}:${PORT} (data dir: $DATA_DIR)"
  cd "$ROOT"
  # shellcheck disable=SC2086
  nohup env PORT="$PORT" HOST="$HOST" BITBURNER_DATA_DIR="$DATA_DIR" \
    node source/server/index.mjs >> "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
  sleep 1
  if pid_alive; then
    echo "[bitburner] started (pid $(cat "$PID_FILE")); logs: $LOG_FILE + $DATA_DIR/engine.log"
  else
    echo "[bitburner] FAILED to start; last log lines:"
    tail -n 20 "$LOG_FILE" || true
    rm -f "$PID_FILE"
    return 1
  fi
}

stop() {
  if pid_alive; then
    local pid
    pid="$(cat "$PID_FILE")"
    echo "[bitburner] stopping pid $pid..."
    kill -TERM "$pid"
    local i=0
    while kill -0 "$pid" 2>/dev/null && [ $i -lt 100 ]; do
      sleep 0.1
      i=$((i + 1))
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "[bitburner] did not exit in 10s; SIGKILL"
      kill -KILL "$pid" 2>/dev/null || true
    fi
    echo "[bitburner] stopped"
  else
    echo "[bitburner] not running"
  fi
  rm -f "$PID_FILE"
}

status() {
  if pid_alive; then
    echo "[bitburner] running (pid $(cat "$PID_FILE"), port $PORT, data dir $DATA_DIR)"
    if command -v curl >/dev/null 2>&1; then
      curl -fsS --max-time 3 "http://127.0.0.1:${PORT}/api/version" 2>/dev/null | head -c 400 || \
        echo "[bitburner] (HTTP /api/version not answering yet)"
      echo
    fi
  else
    echo "[bitburner] stopped"
    [ -f "$LOG_FILE" ] && { echo "--- last log lines ---"; tail -n 5 "$LOG_FILE"; }
    return 1
  fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  *)
    echo "usage: $0 start|stop|restart|status" >&2
    exit 2
    ;;
esac
