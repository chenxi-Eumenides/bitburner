# 浏览器 UI 脚本（.bui）

`.bui` 是一种在浏览器隔离窗口中运行的界面脚本，用来制作状态面板、监控仪表盘或 TUI 风格的交互界面。它不是 Netscript，不能使用 `ns`，也不能直接修改游戏状态。

`.bui` 文件和其他文本文件一样保存在服务器的文件系统中，可以在终端或文件管理器中创建、编辑、复制、移动和删除。引擎不会执行 `.bui` 文件；在终端中运行时不会占用 RAM，也不会出现在“运行中的脚本”里。

## 创建并运行

创建一个 `.bui` 文件，例如：

```text
$ nano ui.bui
```

编辑并保存后，在终端中运行：

```text
$ run ui.bui
```

也可以在脚本编辑器中打开 `.bui` 文件，然后点击“运行”。如果文件在子目录中，使用相对或绝对路径即可。例如，游戏中的 TUI 演示脚本位于：

```text
$ run scripts/user/demo-tui.bui
```

运行后会在发起操作的浏览器页面内打开一个窗口。窗口可以拖动、调整大小、最小化和最大化；关闭窗口（点击标题栏的关闭按钮）会立即停止并销毁脚本。窗口样式跟随游戏主题，与日志窗口类似。

## 隔离窗口

`.bui` 脚本运行在独立的隔离窗口中：

- 脚本操作的是窗口自己的 `document`，不能访问游戏主页面的 DOM、Cookie 或本地存储。
- 不能访问网络，`fetch`、WebSocket 和外部表单提交都会被浏览器拦截。
- 窗口内容由脚本自己绘制；游戏只提供窗口边框、标题栏和最小化、最大化、关闭按钮。
- 关闭窗口或刷新页面会结束脚本；脚本运行状态不会写入存档。

## `rns` 接口

面板内提供受限的全局对象 `rns`。它使用与 Netscript 相同的命名和参数规则，但：

- **所有 `rns` 方法都返回 Promise，需要使用 `await`。**
- 读取类和受解锁限制的接口直接复用游戏实现，未解锁时的报错和返回值与原版 `ns` 一致。
- 只提供安全的只读数据、端口通信和明确的脚本控制；不提供 `hack`、`grow`、`weaken`、文件写入、购买、工作、旅行、安装强化等操作。

### 状态读取

例如，一个最简单的状态面板：

```js
document.body.style.cssText = "margin: 0; padding: 12px; font-family: monospace;";
document.body.innerHTML = "<h3>状态</h3><pre id='out'>加载中…</pre>";

async function refresh() {
  const player = await rns.getPlayer();
  document.getElementById("out").textContent =
    `资金：${Math.round(player.money)}\n` +
    `Hacking：${player.skills.hacking}`;
}

rns.onUpdate(() => {
  refresh().catch((err) => {
    document.getElementById("out").textContent = err.message;
  });
});
refresh();
```

`rns` 支持读取玩家、服务器、脚本、端口、股票、暗网、派系、帮派、Bladeburner、分身、Hacknet、Stanek 等白名单中的只读接口；同时提供 `rns.onUpdate()` 在公开状态变化时通知面板刷新，`rns.onLog()` 接收脚本日志，`rns.setTitle()` 设置窗口标题。

### 启动和停止脚本

可以在面板中启动同一服务器上已有的脚本，或操作指定服务器：

```js
const pid = await rns.run("worker.js", 1, ["arg"]);
const pid2 = await rns.exec("worker.js", "home", 1);
const killed = await rns.kill(pid);
```

- `rns.run()` 等价于在 `.bui` 所在服务器上运行已有脚本。
- `rns.exec()` 可以在指定服务器上运行已有脚本，保留原版的权限和连接校验。
- `rns.kill()` 支持按 PID 或脚本名与服务器停止脚本，返回值和报错与原版 `ns.kill` 一致。

### 端口通信

`rns.port` 提供 `write`、`tryWrite`、`read`、`peek`、`nextWrite`、`clear`、`isEmpty` 和 `isFull`，用于和其他脚本通过游戏端口传递消息；所有调用同样需要 `await`。

## 注意事项

- `.bui` 不是 Netscript 脚本，不能调用 `ns`，也不能通过 `script.run` 或 `run` 交给引擎执行。
- 面板内可以自由使用 `document`、CSS 和 Canvas 绘制 UI，但不能访问游戏主页面。
- 关闭面板会停止该 `.bui` 脚本，但通过 `rns.run` 或 `rns.exec` 启动的普通脚本会继续在服务端运行。
- 避免在面板中编写持续占用主线程的死循环；需要复杂计算时请拆分刷新频率。
