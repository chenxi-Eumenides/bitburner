# 构建与开发

## 安装依赖与构建

依赖仅安装在 `source/node_modules/`（不全局安装）：

```bash
cd source && npm ci && cd ..
tools/build-server.sh   # 构建 Node 引擎 -> dist/dev/engine/server.js
tools/build-client.sh   # 构建浏览器客户端 -> dist/dev/web-client/
```

隔离构建客户端（不覆盖当前 `dist/dev/web-client/`）：

```bash
BITBURNER_WEB_CLIENT_OUT=/tmp/bb-client tools/build-client.sh
```

## 发布构建（单文件夹发布版）

```bash
tools/build-release.sh   # 生成 dist/release/bitburner-server/
```

生成的 `dist/release/bitburner-server/` 是独立发布目录：

- 需要目标机器安装系统 Node.js >= 24，不内置 Node。
- 不依赖仓库 `source/` 或 `source/node_modules/`；运行时 `runtime/config.json` 与 `runtime/` 在发布目录内自动生成/读取。
- 内含 `bitburner.sh` / `bitburner.cmd` / `bitburner.mjs`、`server/`、`engine/server.js`、`web/`、`docs/`（`PLAY_GUIDE.md`、`AGENT_PLAY_GUIDE.md`）、最小 `node_modules/`（`ws`、纯 WASM 的 `@swc/wasm-web`）与 `README.md`；不依赖平台原生模块，发布目录可在 Windows/Linux/macOS 上使用对应启动脚本运行。
- 在发布目录执行 `./bitburner.sh start`，默认端口 `8000`。可用 `BITBURNER_RELEASE_OUT` 覆盖输出目录。
- 发布构建不生成 `.map` 文件（引擎 `devtool: false`，客户端设置 `BITBURNER_NO_SOURCEMAP=1`）。

前台运行网关：

```bash
node source/src/gateway/index.mjs
```

## Docker

容器构建文件位于 `tools/docker/`（`Dockerfile`、`docker-compose.yml`、`Dockerfile.dockerignore`）。
镜像采用多阶段构建：构建阶段在 Node >= 24 环境中执行 `tools/build-release.sh` 生成发布包，运行阶段只复制 `dist/release/bitburner-server` 到 `/app`，并挂载 `/app/runtime` 持久化存档与配置。

```bash
# 构建并后台启动，默认映射 8000 端口
docker compose -f tools/docker/docker-compose.yml up -d --build

# 查看状态与日志
docker compose -f tools/docker/docker-compose.yml ps
docker compose -f tools/docker/docker-compose.yml logs -f

# 停止
docker compose -f tools/docker/docker-compose.yml down
```

容器启动后直接运行 `node server/index.mjs`，`config.json` 与运行数据位于挂载的 `/app/runtime` 下。

## 管理脚本

启停逻辑统一在 `tools/bitburner.mjs`，支持 `start|stop|restart|status`：

- Linux/macOS：`tools/bitburner.sh <command>`
- Windows：`tools\bitburner.cmd <command>`
- 直接调用：`node tools/bitburner.mjs <command>` 或 `bun tools/bitburner.mjs <command>`
- 可用 `BITBURNER_RUNTIME` 指定 node/bun 可执行文件路径。

Windows 下 `stop` 直接终止进程（不使用 POSIX 信号），依赖服务端自动存档。

## 验证与检查

在 `source/` 下可执行上游检查：

```bash
npm run typecheck   # TypeScript 类型检查
npm test            # Jest 单元测试
npm run lint        # ESLint 检查与修复
```

端到端脚本位于 `tools/tests/`（隔离测试请使用独立端口和临时 `BITBURNER_CONFIG` / `BITBURNER_DATA_DIR`）：

```bash
node tools/tests/verify-gateway.mjs        # HTTP / WS / 快照 / 查询 / 投影白名单
node tools/tests/verify-client-static.mjs  # 客户端构建产物静态检查
node tools/tests/verify-webdav.mjs         # WebDAV / 文件鉴权 / 静态边界 / 慢 WS
node tools/tests/verify-bui.mjs            # 浏览器 UI（.bui）脚本与 rns 运行时
node tools/tests/verify-browser.mjs        # 真实 Chromium 双页验收（需运行中服务）
```

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `source/` | 上游 Bitburner 源码与依赖（`source/node_modules/`），不在仓库外修改 |
| `source/src/gateway/` | 网关（HTTP/WS/静态资源）、引擎宿主子进程与 WebDAV 模块 |
| `source/src/headless/` | 服务端引擎适配（存档写入/校验/屏障、快照投影、命令与 action 注册表） |
| `source/src/mirror/` | 浏览器客户端镜像（hydration、事件桥接、HTML 净化） |
| `tools/` | 启停/构建脚本、`game-files.mjs` CLI、`lib/cdp.mjs`、`tests/`、`upstream/`（上游自带工具）与 `docker/`（容器文件） |
| `docs/` | 玩法/代理指南、协议/API 文档；历史文档在 `docs/history/`，经验记录在 `docs/experience/`（不提交） |
| `dist/dev/` | 开发构建产物（`engine/server.js`、`web-client/`），不提交 |
| `dist/release/` | 单文件夹发布版输出（`bitburner-server/`，由 `tools/build-release.sh` 生成），不提交 |
| `runtime/` | 开发模式运行数据与配置（`config.json`、存档、快照、日志、PID、工作区），不提交 |

## 开发约束

- 上游基线：Bitburner v3.0.2（commit `5b36fe2`），单根 Git 仓库统一跟踪。
- 存档沿用官方 JSON 格式，自动保留最近 3 份快照。
- 简体中文为源码原生翻译，不加载动态注入脚本，翻译规范见 [`LOCALIZATION.md`](./LOCALIZATION.md)。
- 忽略规则以根 `.gitignore` 为准；`source/static/` 中上游跟踪的静态资源（图标、manifest）与 `source/steam-assets/` 的 Steam 资源保留提交。

## 相关文档

- 协议契约：[`PROTOCOL.md`](./PROTOCOL.md)
- HTTP/WS API 与配置项：[`API.md`](./API.md)
- 浏览器 UI 脚本：[`BUI.md`](./BUI.md)
- 中文翻译规范：[`LOCALIZATION.md`](./LOCALIZATION.md)
