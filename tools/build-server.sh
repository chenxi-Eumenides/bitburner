#!/usr/bin/env bash
# Build the headless server engine bundle (see docs/DEVELOPMENT.md).
# Uses only dependencies already present in source/node_modules (webpack/babel).
# Output: dist/dev/engine/server.js (+ .map for development; release builds omit maps). Client dist/ is untouched.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/source"
node node_modules/webpack/bin/webpack.js --config webpack.server.config.js "$@"
