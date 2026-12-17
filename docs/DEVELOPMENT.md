# 开发目标与约束

设计方案见 [`DESIGN.md`](./DESIGN.md)，代码审计与修复记录见 [`AUDIT.md`](./AUDIT.md)。

## 目标

把 Bitburner 做成服务端持有的持续运行游戏：

- 服务端单个引擎实例运行游戏循环与 Netscript，绑定唯一服务端存档；实例、存档、进度都在服务端。
- 浏览器打开原生原版页面直接游玩；代理直接连服务端引擎；无账号、房间、权限。
- 多客户端同时连接：状态共享读取；写操作经服务端命令队列顺序执行并广播；不严格、不加锁。
- 游戏行为保持原版：界面、玩法、数值、脚本 API、存档格式、中文显示。

## 约束

- 源码与开发依赖只在项目内：源码 `source/`（v3.0.2，上游基线 `5b36fe2`），依赖在 `source/node_modules`（忽略，不提交）。
- 项目内不使用全局安装；构建与运行均限制在项目目录内。
- 设计变更先更新 `docs/DESIGN.md`，再实施。
- 存档格式沿用官方 JSON，保留最近 3 份快照。
- 不再使用旧的无头 Chromium 画面流方案作为访问入口。
- 简体中文为源码原生翻译：UI 文案、运行消息与游戏内文档直接写在 `source/` 中，入口不加载动态注入脚本（规范见 `docs/LOCALIZATION.md`）；旧 `zh/` 资源保留在磁盘但不再加载。
- 单根 Git 仓库统一跟踪 `source/` 修改与项目文件；上游基线 `5b36fe2` 记录在文档与 `artifacts/source-v3.0.2-changes.patch`，`source/.git` 不再保留。

## 开发环境

- Node v26.13.1、npm 12.2.2、git 2.56.1。
- 项目根目录构建（推荐）：
  - `tools/build-server.sh` — webpack Node 引擎 bundle → `source/server-build/server.js`（约 4 秒）
  - `tools/build-client.sh` — webpack 生产客户端 → `web-client/`（约 80 秒；复制后清理 webpack 生成的 bundle/worker/assets 与 `source/index.html`，保留 `source/dist` 上游静态资源）
  - `BITBURNER_WEB_CLIENT_OUT=/tmp/bb-client tools/build-client.sh` — 输出到临时目录，供隔离验证而不覆盖当前 `web-client/`
  - 服务端/浏览器测试分别用 `tools/tests/verify-*.mjs`；临时实例请用独立端口、临时 `BITBURNER_CONFIG`/`BITBURNER_DATA_DIR`，不要影响运行中的 8000 服务与 `data/runtime`。
- `source/` 内仍可使用上游工具：`npm run typecheck` / `npm test` / `npm run lint`；类型检查 `./node_modules/.bin/tsc --noEmit`。
- 级别与结构：
  - `docs/`：全部项目文档（除根 `README.md`）。
  - `server/`：网关与引擎子进程；`server/lib/webdav/` 按路由、游戏树、宿主工作区、共享 DTO 拆分。
  - `tools/`：构建/服务/CLI 与 `lib/cdp.mjs`；`tools/tests/` 验收与审计回归脚本，`tools/tests/lib/` 测试用 mock。
  - `source/src/headless/`：服务端引擎适配（存档写入/校验/屏障分别在 `db.ts`、`save-validation.ts`、`save-gate.ts`；action 注册表在 `actions/` 按领域分文件）。
  - `source/src/mirror/`：客户端镜像（hydration、事件、HTML 净化）。

## 忽略项（不提交）

见根 `.gitignore`：`source/node_modules/`、`source/server-build/`、`source/index.html`、`web-client/`、`config.json`、`data/runtime/`、`data/workspace/`、`*.log`/`*.pid`/`*.tmp`/`*.bak`、`artifacts/test-results/` 与编辑器/OS 元数据。`source/dist/` 里上游跟踪的静态资源（favicon/icons/manifest）仍提交，构建生成的 bundle/worker/assets 由 `source/.gitignore` 忽略并在 `tools/build-client.sh` 复制后清理。
