#!/usr/bin/env bash
# Build the browser mirror client (see docs/PROTOCOL.md and docs/DEVELOPMENT.md).
# Uses only dependencies already present in source/node_modules (no global webpack).
# Output: dist/dev/web-client/ (index.html + dist/*) for the gateway to serve statically.
#
# Optional: BITBURNER_WEB_CLIENT_OUT=/path/to/out writes the client there instead
# (useful for isolated verification without touching the live dist/dev/web-client/).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

OUT="${BITBURNER_WEB_CLIENT_OUT:-$ROOT/dist/dev/web-client}"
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

# Copy tracked static assets from source/static into the built client dist.
cp "$ROOT/source/static/favicon.ico" "$OUT/favicon.ico"
cp -r "$ROOT/source/static/." "$OUT/dist/"

# The gateway serves /dist/* with a one-hour cache while webpack keeps stable
# bundle filenames (main.bundle.js / vendor.bundle.js). Append a build hash
# query to the script tags in index.html so a normal reload after a rebuild
# fetches the new client instead of a browser-cached old bundle. index.html
# itself is served with Cache-Control: no-cache.
BUNDLE_VERSION="$(
  node -e '
    const crypto = require("crypto");
    const fs = require("fs");
    const path = require("path");
    const dist = process.argv[1];
    const names = fs.readdirSync(dist).filter((n) => n.endsWith(".bundle.js")).sort();
    const outer = crypto.createHash("sha256");
    for (const name of names) {
      const digest = crypto.createHash("sha256").update(fs.readFileSync(path.join(dist, name))).digest("hex");
      outer.update(`${digest}  ${name}\n`);
    }
    process.stdout.write(outer.digest("hex").slice(0, 12));
  ' "$OUT/dist"
)"
node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const version = process.argv[2];
  const html = fs.readFileSync(file, "utf8");
  const next = html.replace(
    /(src=)(["\x27]?)(\/?dist\/[A-Za-z0-9._-]+\.bundle\.js)\2/g,
    (_, attr, _quote, url) => `${attr}"${url}?v=${version}"`,
  );
  fs.writeFileSync(file, next);
' "$OUT/index.html" "$BUNDLE_VERSION"
if ! grep -q "dist/main.bundle.js?v=${BUNDLE_VERSION}" "$OUT/index.html"; then
  echo "WARNING: failed to attach client build hash to bundle URLs in index.html" >&2
fi

echo "Client build copied to $OUT"
