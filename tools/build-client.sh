#!/usr/bin/env bash
# Build the browser mirror client (DESIGN.md section 11, phase 1).
# Uses only dependencies already present in source/node_modules (no global webpack).
# Output: build/web-client/ (index.html + dist/*) for the gateway to serve statically.
# The project zh/ directory stays where it is; the gateway serves it at /zh.
#
# Optional: BITBURNER_WEB_CLIENT_OUT=/path/to/out writes the client there instead
# (useful for isolated verification without touching the live build/web-client/).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

OUT="${BITBURNER_WEB_CLIENT_OUT:-$ROOT/build/web-client}"
case "$OUT" in
  /*) OUT="$(realpath -m "$OUT")" ;;
  *) OUT="$(realpath -m "$ROOT/$OUT")" ;;
esac
export BITBURNER_WEB_CLIENT_OUT="$OUT"

# Clean output before building; webpack writes index.html and dist/* directly.
rm -rf "$OUT"
mkdir -p "$OUT"

cd "$ROOT/source"
node node_modules/.bin/webpack --mode production "$@"

# Copy tracked static assets from source/dist into the built client dist.
cp "$ROOT/source/favicon.ico" "$OUT/favicon.ico"
cp -r "$ROOT/source/dist/." "$OUT/dist/"

# The gateway serves /dist/* with a one-hour cache while webpack keeps stable
# bundle filenames (main.bundle.js / vendor.bundle.js). Append a build hash
# query to the script tags in index.html so a normal reload after a rebuild
# fetches the new client instead of a browser-cached old bundle. index.html
# itself is served with Cache-Control: no-cache.
BUNDLE_VERSION="$(sha256sum "$OUT"/dist/*.bundle.js | sha256sum | cut -c1-12)"
sed -i -E \
  -e "s#src=\"dist/([A-Za-z0-9._-]+\.bundle\.js)\"#src=\"dist/\1?v=${BUNDLE_VERSION}\"#g" \
  -e "s#src='dist/([A-Za-z0-9._-]+\.bundle\.js)'#src='dist/\1?v=${BUNDLE_VERSION}'#g" \
  -e "s#src=\"/dist/([A-Za-z0-9._-]+\.bundle\.js)\"#src=\"/dist/\1?v=${BUNDLE_VERSION}\"#g" \
  -e "s#src='/dist/([A-Za-z0-9._-]+\.bundle\.js)'#src='/dist/\1?v=${BUNDLE_VERSION}'#g" \
  -e "s#src=dist/([A-Za-z0-9._-]+\.bundle\.js)#src=\"dist/\1?v=${BUNDLE_VERSION}\"#g" \
  -e "s#src=/dist/([A-Za-z0-9._-]+\.bundle\.js)#src=\"/dist/\1?v=${BUNDLE_VERSION}\"#g" \
  "$OUT/index.html"
if ! grep -q "dist/main.bundle.js?v=${BUNDLE_VERSION}" "$OUT/index.html"; then
  echo "WARNING: failed to attach client build hash to bundle URLs in index.html" >&2
fi

echo "Client build copied to $OUT"
