#!/usr/bin/env bash
# Build the browser mirror client (DESIGN.md section 11, phase 1).
# Uses only dependencies already present in source/node_modules (no global webpack).
# Output: web-client/ (index.html + dist/*) for the gateway to serve statically.
# The project zh/ directory stays where it is; the gateway serves it at /zh.
#
# Optional: BITBURNER_WEB_CLIENT_OUT=/path/to/out writes the client there instead
# (useful for isolated verification without touching the live web-client/).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/source"

node node_modules/.bin/webpack --mode production "$@"

WEB="${BITBURNER_WEB_CLIENT_OUT:-$ROOT/web-client}"
rm -rf "$WEB"
mkdir -p "$WEB"
cp "$ROOT/source/index.html" "$WEB/index.html"
cp "$ROOT/source/favicon.ico" "$WEB/favicon.ico"
cp -r "$ROOT/source/dist" "$WEB/dist"

# source/dist mixes upstream-tracked static assets (icons/manifest/favicon) with
# webpack-generated bundles (also ignored by source/.gitignore). The gateway
# serves web-client/, so after copying remove only the generated intermediates
# and keep the tracked static assets in source/dist.
find "$ROOT/source/dist" -maxdepth 1 -type f \( -name '*.bundle.js*' -o -name '*.worker.js*' \) -delete
rm -rf "$ROOT/source/dist/assets" "$ROOT/source/dist/mathjax" "$ROOT/source/index.html"

echo "Client build copied to $WEB"
