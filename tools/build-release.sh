#!/usr/bin/env bash
# Build the single-folder release package:
#   dist/release/bitburner-server/   (or $BITBURNER_RELEASE_OUT)
#
# The package is self-contained except for Node.js >= 24 (or Bun) on the target machine:
#   bitburner.sh / bitburner.cmd / bitburner.mjs, README.md,
#   server/** (gateway/engine host), engine/server.js,
#   web/** (built client), docs/** (player/agent guides),
#   node_modules/** (ws + @swc/wasm-web runtime deps).
# It does not depend on the repository source/ tree or source/node_modules at runtime.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/source"
NM="$SRC/node_modules"

OUT="${BITBURNER_RELEASE_OUT:-$ROOT/dist/release/bitburner-server}"
case "$OUT" in
  /*) OUT="$(realpath -m "$OUT")" ;;
  *) OUT="$(realpath -m "$ROOT/$OUT")" ;;
esac

# Refuse obviously dangerous cleanup targets.
case "$OUT" in
  "" | "/" | "$ROOT" | "$SRC" | "$ROOT/tools" | "$ROOT/dist" | "$ROOT/dist/dev" | "$ROOT/dist/release" | "$ROOT/source/static" | "$ROOT/source/steam-assets")
    echo "[release] ERROR: refusing to use unsafe output directory: $OUT" >&2
    exit 1
    ;;
esac

# ------------------------------------------------------------------ preflight
missing=0
if [ ! -d "$NM" ]; then
  echo "[release] ERROR: $NM not found" >&2
  missing=1
else
  for dep in ws @swc/wasm-web webpack; do
    if [ ! -d "$NM/$dep" ]; then
      echo "[release] ERROR: missing dependency: $NM/$dep" >&2
      missing=1
    fi
  done
fi
if [ "$missing" != 0 ]; then
  echo "[release] Install dependencies first: cd source && npm ci" >&2
  exit 1
fi
if [ ! -f "$NM/@swc/wasm-web/wasm_bg.wasm" ]; then
  echo "[release] ERROR: missing $NM/@swc/wasm-web/wasm_bg.wasm" >&2
  exit 1
fi
for doc in "$ROOT/docs/PLAY_GUIDE.md" "$ROOT/docs/AGENT_PLAY_GUIDE.md"; do
  if [ ! -f "$doc" ]; then
    echo "[release] ERROR: required documentation missing: $doc" >&2
    exit 1
  fi
done

# --------------------------------------------------------------------- cleanup
echo "[release] output: $OUT"
rm -rf "$OUT"
mkdir -p "$OUT"

# ----------------------------------------------------------------- engine build
echo "[release] building engine bundle -> $OUT/engine/server.js"
(
  cd "$SRC"
  BITBURNER_RELEASE_BUILD=1 BITBURNER_ENGINE_OUT_DIR="$OUT/engine" \
    node node_modules/webpack/bin/webpack.js --config webpack.server.config.js
)

# ----------------------------------------------------------------- client build
echo "[release] building browser client -> $OUT/web"
BITBURNER_WEB_CLIENT_OUT="$OUT/web" BITBURNER_NO_SOURCEMAP=1 "$ROOT/tools/build-client.sh"

# --------------------------------------------------------------------- server
echo "[release] copying gateway files"
mkdir -p "$OUT/server"
cp -R "$SRC/src/gateway/." "$OUT/server/"

# ------------------------------------------------------------------------ docs
echo "[release] copying guides -> docs/"
mkdir -p "$OUT/docs"
cp "$ROOT/docs/PLAY_GUIDE.md" "$OUT/docs/"
cp "$ROOT/docs/AGENT_PLAY_GUIDE.md" "$OUT/docs/"

# ----------------------------------------------------------------- node_modules
echo "[release] copying runtime dependencies"
mkdir -p "$OUT/node_modules/@swc"
cp -R "$NM/ws" "$OUT/node_modules/ws"
cp -R "$NM/@swc/wasm-web" "$OUT/node_modules/@swc/wasm-web"

# ------------------------------------------------------------------- launcher
echo "[release] copying bitburner launchers and writing README.md"
cp "$ROOT/tools/bitburner.sh" "$OUT/bitburner.sh"
cp "$ROOT/tools/bitburner.mjs" "$OUT/bitburner.mjs"
cp "$ROOT/tools/bitburner.cmd" "$OUT/bitburner.cmd"
chmod +x "$OUT/bitburner.sh" "$OUT/bitburner.mjs"

cat > "$OUT/README.md" <<'EOF'
# Bitburner 单文件夹发布版

在服务端持续运行的 Bitburner v3.0.2（原生简体中文）。不内置 Node.js，也不依赖仓库
`source/` 或 `source/node_modules/`。

## 运行要求

- 系统已安装 Node.js >= 24（`node -v` 检查）或 Bun 1.4+。
- 引擎内置纯 WASM 的脚本转译器（`@swc/wasm-web`），不依赖平台原生模块；同一发布目录可在 Windows/Linux/macOS 的 Node/Bun 上运行（启动脚本分别用 `bitburner.cmd` / `bitburner.sh`）。

## 启动与管理

Linux/macOS：

```bash
./bitburner.sh start     # 后台启动
./bitburner.sh status    # 查看状态
./bitburner.sh restart   # 重启服务
./bitburner.sh stop      # 停止服务
```

Windows（cmd 或 PowerShell）：

```bat
bitburner.cmd start
bitburner.cmd status
bitburner.cmd restart
bitburner.cmd stop
```

也可以直接运行 `node bitburner.mjs <command>` 或 `bun bitburner.mjs <command>`。
可用环境变量 `BITBURNER_RUNTIME` 指定 node/bun 可执行文件路径。

默认监听 `0.0.0.0:8000`，浏览器访问 `http://127.0.0.1:8000/`（局域网用服务器 IP 替换
`127.0.0.1`）。可用环境变量 `PORT`、`HOST`、`BITBURNER_DATA_DIR`、`BITBURNER_CONFIG` 覆盖默认值。

## 配置与数据

所有运行时文件都在 `runtime/` 下：

- `runtime/config.json`：首次启动自动生成；可修改 `port`、`host`、`fileServer`
  等配置，修改后执行 `bitburner restart` 生效。
- `runtime/`：存放存档、快照、工作区、`server.log`、`engine.log` 与 PID 文件。

## 目录内容

- `bitburner.sh` / `bitburner.cmd` / `bitburner.mjs`：跨平台启停管理脚本（`start|stop|restart|status`）
- `server/`：网关、引擎宿主与配置/WebDAV 模块
- `engine/server.js`：编译后的游戏引擎 bundle
- `web/`：浏览器客户端（`index.html`、`favicon.ico`、`dist/`）
- `docs/`：玩法与代理指南（`PLAY_GUIDE.md`、`AGENT_PLAY_GUIDE.md`）
- `runtime/`：运行数据与配置（首次启动自动生成）
- `node_modules/`：最小运行时依赖（`ws`、`@swc/wasm-web`）
EOF

# ------------------------------------------------------------------- verify
for f in "$OUT/bitburner.sh" "$OUT/bitburner.cmd" "$OUT/bitburner.mjs" "$OUT/README.md" "$OUT/server/index.mjs" "$OUT/server/engine-host.mjs" \
  "$OUT/engine/server.js" "$OUT/web/index.html" \
  "$OUT/docs/PLAY_GUIDE.md" "$OUT/docs/AGENT_PLAY_GUIDE.md" \
  "$OUT/node_modules/ws/package.json" \
  "$OUT/node_modules/@swc/wasm-web/package.json" "$OUT/node_modules/@swc/wasm-web/wasm_bg.wasm"; do
  if [ ! -f "$f" ]; then
    echo "[release] ERROR: expected output missing: $f" >&2
    exit 1
  fi
done
if find "$OUT" -name '*.map' -print -quit | grep -q .; then
  echo "[release] WARNING: found .map files in release output" >&2
fi

# -------------------------------------------------------------------- summary
echo
echo "[release] done: $OUT"
du -sh "$OUT" 2>/dev/null || true
du -sh "$OUT/server" "$OUT/engine" "$OUT/web" "$OUT/docs" "$OUT/node_modules" 2>/dev/null || true
echo "[release] engine/server.js: $(du -h "$OUT/engine/server.js" | cut -f1)"
