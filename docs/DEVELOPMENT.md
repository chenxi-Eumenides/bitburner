# 构建与开发

## 安装依赖与构建

依赖仅安装在 `source/node_modules/`（不全局安装）：

```bash
cd source && npm ci && cd ..
tools/build-server.sh   # 构建 Node 引擎 -> build/server/server.js
tools/build-client.sh   # 构建浏览器客户端 -> build/web-client/
```

隔离构建客户端（不覆盖当前 `build/web-client/`）：

```bash
BITBURNER_WEB_CLIENT_OUT=/tmp/bb-client tools/build-client.sh
```

前台运行网关：

```bash
node source/server/index.mjs
```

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
node tools/tests/verify-browser.mjs        # 真实 Chromium 双页验收（需运行中服务）
```

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `source/server/` | 网关（HTTP/WS/静态资源）、引擎宿主子进程与 WebDAV 模块 |
| `source/src/headless/` | 服务端引擎适配（存档写入/校验/屏障、快照投影、命令与 action 注册表） |
| `source/src/mirror/` | 浏览器客户端镜像（hydration、事件桥接、HTML 净化） |
| `tools/` | 启停/构建脚本、`game-files.mjs` CLI、`lib/cdp.mjs` 与 `tests/` |
| `build/` | 构建产物（`server/`、`web-client/`），不提交 |
| `runtime/` | 运行数据（存档、快照、日志、PID、工作区），不提交 |

## 开发约束

- 上游基线：Bitburner v3.0.2（commit `5b36fe2`），单根 Git 仓库统一跟踪。
- 存档沿用官方 JSON 格式，自动保留最近 3 份快照。
- 简体中文为源码原生翻译，不加载动态注入脚本，翻译规范见 [`LOCALIZATION.md`](./LOCALIZATION.md)。
- 忽略规则以根 `.gitignore` 为准；`source/dist/` 中上游跟踪的静态资源（图标、manifest）保留提交。

## 相关文档

- 协议契约：[`PROTOCOL.md`](./PROTOCOL.md)
- HTTP/WS API 与配置项：[`API.md`](./API.md)
- 中文翻译规范：[`LOCALIZATION.md`](./LOCALIZATION.md)
