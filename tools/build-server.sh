#!/usr/bin/env bash
# Build the phase-0 headless server bundle (DESIGN.md section 11, phase 0).
# Uses only dependencies already present in source/node_modules (webpack/babel).
# Output: source/server-build/server.js (+ .map). Client dist/ is untouched.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/source"
node node_modules/webpack/bin/webpack.js --config webpack.server.config.js "$@"
