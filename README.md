# Bitburner 服务端单引擎项目

Bitburner v3.0.2（官方源码基线 `5b36fe2`）服务端权威单实例：Node 引擎持续运行游戏循环、全部玩法模块与 Netscript；浏览器只打开原版 React 界面并渲染服务端镜像（简体中文为源码原生翻译，不加载动态注入脚本）；多客户端共享读取、写操作经服务端 FIFO 顺序执行并广播；无账号/房间/权限/锁。

> 本项目为可信局域网内的共享单实例设计：`/api`、`/ws`、`/remote-api` 默认无账号鉴权，Netscript 在服务端宿主进程中执行；不要直接暴露到公网。文件服务器的可选令牌只保护 `/dav` 与 `/files`。

## 快速启动

依赖位于 `source/node_modules`（已加入 `.gitignore`，不提交；新环境需在 `source/` 按 `package-lock.json` 安装）。服务端 bundle 与浏览器客户端是生成物：`source/server-build/`、`web-client/` 已加入 `.gitignore`，当前工作区已构建，可随时用下方构建命令重建。

```bash
# 1) 前台启动（默认 0.0.0.0:8000，Remote API 兼容路径 /remote-api 同端口）
node server/index.mjs

# 或后台守护管理
tools/bitburner.sh start     # 启动
tools/bitburner.sh status    # 状态
tools/bitburner.sh restart   # 重启（自动重载当前存档并结算离线收益）
tools/bitburner.sh stop      # 停止
```

访问 `http://<主机IP>:8000/`（本机 `http://127.0.0.1:8000/`）。首次启动且数据目录无当前档时，默认会把 `data/legacy-import/bitburner-save-v3.0.2.json.gz`（只读、已提交）导入为初始存档 `data/runtime/bitburnerSave.json.gz`；设置 `BITBURNER_NO_LEGACY_IMPORT=1` 可禁用并开全新档。运行数据、引擎/网关日志、3 份快照在 `data/runtime/`（不提交）。

全局配置写在项目根目录 `config.json`（首次启动自动生成；不提交，避免提交本地端口/令牌/工作区设置），优先级：内置默认 < `config.json` < 环境变量。默认配置：`port=8000`、`host=0.0.0.0`、`dataDir=data/runtime`、`remoteApiPort=0`、`fileServer.enabled=false`、`workspaceDir=data/workspace`。字段说明见 [`docs/API.md`](docs/API.md) 第 0 节。

常用环境变量：`PORT`（8000）、`HOST`（0.0.0.0）、`BITBURNER_DATA_DIR`（`data/runtime`）、`REMOTE_API_PORT`（默认 `0`；`/remote-api` 始终在 `PORT` 可用）、`BITBURNER_FILE_SERVER=1`（启用 WebDAV `/dav/` + REST `/files`，默认关闭）、`BITBURNER_FILE_TOKEN`（可选令牌）、`BITBURNER_CONFIG`（指定其他配置文件）、`BITBURNER_WEB_CLIENT_DIR`（服务其他客户端构建目录）、`BITBURNER_WS_MAX_BUFFERED_BYTES`（慢 WS 客户端积压阈值，默认 8MB）、`RESTART_BASE_MS/RESTART_MAX_MS`（引擎崩溃退避）。

重新构建（源码改动后）：

```bash
tools/build-server.sh        # Node 引擎 bundle -> source/server-build/server.js（约 4 秒）
tools/build-client.sh        # 浏览器客户端 -> web-client/（约 80 秒；index.html 的 bundle URL 自动追加 ?v=<构建哈希> 防缓存；清理 webpack 生成的 bundle/worker/assets 与 source/index.html，保留 source/dist 上游静态资源）
# 可选：BITBURNER_WEB_CLIENT_OUT=/tmp/bb-client tools/build-client.sh 输出到临时目录，不覆盖当前 web-client/
```

## 接口

- 浏览器：`http://127.0.0.1:8000/`（原版 React UI，简体中文原生渲染）。
- WebSocket 同步：`ws://127.0.0.1:8000/ws`（连接即全量 `snapshot`，之后 `patch` + `events`，客户端发 `command` 收 `ack`；慢客户端发送积压超过阈值会被断开）。
- HTTP 代理接口：
  - `GET /api/version`、`GET /api/status`、`GET /api/state`、`GET /api/snapshots`
  - `POST /api/command`（`/api/action`）：`{cmdId?, type, payload, baseVersion?, sync?}`；支持核心命令与 `type:"action", payload:{name,args}` 白名单领域操作
  - `GET /api/save/export`（官方 .json.gz 附件；`?base64=1` 返回 JSON）
  - `POST /api/save/import`（raw `.json.gz`、文本 `.json` 或 JSON/base64；校验通过后导入并重启引擎）
  - `POST /api/save/restore` `{index:1|2|3}`（快照回退并重启引擎）
- Remote API 兼容 WebSocket：`ws://127.0.0.1:8000/remote-api`（独立端口默认关闭，可用 `REMOTE_API_PORT` 指定），原版消息格式 `{id, method, params}`。
- 文件管理器：侧栏“黑客”分组中位于“终端”和“脚本编辑器”之间，提供左右独立双栏（宽屏两列、窄屏上下堆叠）；默认列出拥有管理员权限的服务器，可浏览目录、新建/删除文件、跨栏拖拽（同服务器移动、跨服务器复制），点击可编辑脚本/文本文件直接进入脚本编辑器。

完整协议字段见 [`docs/PROTOCOL.md`](docs/PROTOCOL.md)，接口示例与 action 清单见 [`docs/API.md`](docs/API.md)。可选外部文件服务器默认关闭；`fileServer.enabled=true`（或 `BITBURNER_FILE_SERVER=1`）后在 `http://127.0.0.1:8000/dav/` 提供 WebDAV 文件视图（根目录只读、动态显示已 root 服务器文件夹、服务器内可写，另有独立的 `workspace/` 非服务器目录），并在 `/files` 提供 REST 读写接口（详见 `docs/API.md` 第 9 节）。

## 验证命令

验证脚本位于 `tools/tests/`，均使用临时目录/临时数据；涉及网关的脚本使用独立临时端口（默认不碰 8000 或 `data/runtime`）。浏览器与客户端静态检查测试新构建时可先设置 `BITBURNER_WEB_CLIENT_OUT` 并用 `BITBURNER_WEB_CLIENT_DIR` 指向它。

```bash
node tools/tests/verify-phase0.mjs              # 无头引擎循环/Netscript/实时存档/离线收益/崩溃恢复
node tools/tests/verify-phase1-engine.mjs       # 视图快照/增量/命令/IPC/导入/快照回退/杀进程恢复
node tools/tests/verify-gateway.mjs             # HTTP/WS/Remote API/守护重启/静态服务
node tools/tests/verify-client-static.mjs       # 客户端产物与无本地引擎约束
BITBURNER_GATEWAY=http://127.0.0.1:8000 node tools/tests/test-ws-clients.mjs # 双客户端协议
node tools/tests/verify-browser.mjs             # 真实 Chromium 双页中文 UI/终端/设置/编辑器同步
node tools/tests/verify-scroll-browser.mjs      # 真实 Chromium 滚动回归：终端（含提交命令跳最新）、文档、主题浏览器滚动保持/跟随/恢复
node tools/tests/verify-file-manager-browser.mjs # 真实 Chromium 双栏文件管理器：新建/删除/打开编辑器/跨栏拖拽/响应式
node tools/tests/verify-audit-core.mjs          # 审计回归：存档轮转/重启屏障/文本旧档/命令校验
node tools/tests/verify-webdav.mjs              # WebDAV/文件服务器/静态边界/符号链接/同路径保护
node tools/tests/verify-ws-slow.mjs             # 慢 WebSocket 客户端发送保护单元检查
```

- `verify-client-static.mjs` 可用 `BITBURNER_WEB_CLIENT_DIR=/tmp/bb-client` 检查临时构建（默认检查 `web-client/`）。
- `verify-browser.mjs` 可用 `BITBURNER_URL=http://127.0.0.1:<port>` 与 `BITBURNER_ARTIFACTS=/tmp/...` 指向隔离实例。
- `verify-scroll-browser.mjs` 会清空终端并构造输出，需指向隔离实例（`BITBURNER_URL=http://127.0.0.1:<port>`），勿对共享正式实例运行。
- `verify-file-manager-browser.mjs` 会创建/移动/复制/删除测试文件，必须指向隔离实例（`BITBURNER_URL=http://127.0.0.1:<port>`）；跨服务器复制断言需要实例至少有 2 台拥有管理员权限的服务器，否则打印 SKIP。
- 审计记录与验收结果见 [`docs/AUDIT.md`](docs/AUDIT.md) 与 [`docs/NOTES.md`](docs/NOTES.md)。

## 目录

| 路径 | 说明 |
|---|---|
| `docs/PLAY_GUIDE.md` | 中文新手指南：游戏目标、系统图鉴、阶段目标与完整体验路线 |
| `docs/API.md` | API 使用方式、配置、HTTP/WS/Remote API 示例、action 清单与可选文件服务器 |
| `docs/DESIGN.md` | 权威设计方案 + 落地记录与边界 |
| `docs/PROTOCOL.md` | 视图快照/增量/事件/命令/IPC/WS/HTTP 契约 |
| `docs/DEVELOPMENT.md` | 开发约束、环境与构建说明 |
| `docs/NOTES.md` | 当前状态、实测记录、已知限制 |
| `docs/AUDIT.md` | 代码审计发现、修复结果、残留风险与结构整理记录 |
| `docs/LOCALIZATION.md` | 原生简体中文翻译规范、术语表（源自社区 PR #3068，界面/文档直接写入源码中文） |
| `source/` | Bitburner v3.0.2 上游源码基线 `5b36fe2` + 本项目修改（单根 Git 仓库统一跟踪） |
| `source/src/headless/` | 服务端引擎适配、存档、快照/同步、命令与 action 注册表（actions 按领域拆分） |
| `source/src/mirror/` | 客户端镜像连接、hydration、事件桥接、action 调用、HTML 净化 |
| `server/` | `index.mjs` 网关守护、`gateway.mjs`、`lib/*`（含 `webdav/` 子模块）、`engine-host.mjs` |
| `tools/` | 构建脚本、服务脚本、`game-files.mjs` CLI、`lib/cdp.mjs` 浏览器辅助 |
| `tools/tests/` | 各验收与审计回归脚本（临时目录/独立端口运行） |
| `config.json` | 首次启动自动生成的本地配置（已 `.gitignore`，不提交） |
| `web-client/` | 客户端生产构建产物（由 `tools/build-client.sh` 生成，已 `.gitignore`） |
| `source/server-build/` | 服务端引擎 bundle（由 `tools/build-server.sh` 生成，已 `.gitignore`） |
| `data/legacy-import/` | 旧存档迁移输入（只读保留、已提交） |
| `data/runtime/` | 当前服务端存档、3 份快照、日志、pid（运行时生成，已 `.gitignore`） |
| `data/workspace/` | 文件服务器非服务器工作区（本地用户数据，已 `.gitignore`） |
| `zh/` | 旧版社区油猴汉化资源（保留在磁盘、不再注入页面；当前中文为源码原生翻译） |
| `artifacts/` | 验收截图、导出的存档、源码基线 patch（测试运行日志 `artifacts/test-results/` 已 `.gitignore`） |
