# Bitburner 中文服务端版

在服务端持续运行的 Bitburner v3.0.2（原生简体中文）。浏览器打开即可游玩，关闭页面后游戏继续在后台运行，多设备共享同一进度。

## 快速开始

Linux/macOS：

```bash
tools/bitburner.sh start     # 后台启动
tools/bitburner.sh status    # 查看状态
tools/bitburner.sh restart   # 重启服务
tools/bitburner.sh stop      # 停止服务
```

Windows：`tools\bitburner.cmd start|status|restart|stop`（或 `node tools/bitburner.mjs <command>`）。

访问 `http://127.0.0.1:8000/`（局域网用服务器 IP 替换 `127.0.0.1`）。

## 发布构建

```bash
tools/build-release.sh   # 生成 dist/release/bitburner-server/
```

发布目录可整体复制到目标机器独立运行，需要系统 Node.js >= 24（不内置 Node），不依赖仓库 `source/` 或 `source/node_modules/`。在发布目录中执行 `./bitburner.sh start`，默认端口 `8000`，配置 `runtime/config.json` 与运行数据 `runtime/` 在发布目录内自动生成；发布目录还包含 `docs/PLAY_GUIDE.md` 与 `docs/AGENT_PLAY_GUIDE.md`。详见 [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)。

## 配置

首次启动在 `runtime/` 下自动生成 `runtime/config.json`，常用项：

- `port`：监听端口，默认 `8000`
- `fileServer.enabled`：是否开启外部文件读写接口，默认 `false`

修改后执行 `tools/bitburner.sh restart` 生效。

## Docker

Docker 相关文件位于 `tools/docker/`（`Dockerfile`、`docker-compose.yml`），用法见 [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)。

## 文档

- 玩法指南：[`docs/PLAY_GUIDE.md`](docs/PLAY_GUIDE.md)
- 接口与高级配置：[`docs/API.md`](docs/API.md)
- 构建与开发：[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)
