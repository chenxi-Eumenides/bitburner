# `.bui` 浏览器 UI 脚本

`.bui` 是运行在浏览器隔离窗口中的 UI 脚本，不是 Netscript：

- 引擎不会执行 `.bui`；`ns.run`、`script.run` 和终端 `run` 中的 `.bui` 会改为在发起操作的浏览器页面中打开 UI 窗口。
- `.bui` 文件作为文本文件保存在游戏服务器文件系统中，可用终端编辑器（`nano x.bui`）、文件管理器创建、编辑、复制、移动和删除，也可通过 `/api/file`、`/api/query` 读取。
- 面板关闭（浏览器刷新、关闭窗口或会话断开）即结束脚本；不占 RAM、不出现在 `activeScripts`，不写入官方存档运行态。

## 使用方式

1. 在游戏终端执行 `nano ui.bui`（或在文件管理器中新建 `.bui` 文件）并编辑。
2. 在终端执行 `run ui.bui [参数...]`，或在脚本编辑器中打开 `.bui` 后点击“运行”。
3. 发起操作的浏览器页面会打开一个游戏内窗口：
   - 拖动标题栏移动，拖动右下角调整大小，支持最大化/还原、最小化/展开；
   - 标题栏只有**关闭**按钮；关闭即停止并销毁该窗口的脚本；
   - 窗口跟随游戏主题，采用类似日志窗口的边框与配色。
4. 脚本拿到的 `document` 是面板自己的隔离文档；不能访问游戏主页面 DOM、Cookie、本地存储或网络（`fetch`/WebSocket 被 CSP 禁止）。

## `rns` 运行时

面板内全局对象 `rns` 是受限的 Netscript 风格接口。所有 `rns` 方法都返回 Promise，使用 `await`；成功返回值、参数校验、未解锁时的报错文案和原版 `ns` 同源（服务端直接调用原版 Netscript 实现）。

```js
// 简单监控面板示例
document.body.style.cssText = "margin:0;padding:12px;font-family:sans-serif";
document.body.innerHTML = `
  <h3>状态</h3>
  <div id="money">加载中…</div>
  <button id="run">运行 worker.js</button>
  <pre id="out"></pre>
`;
const money = document.getElementById("money");
const out = document.getElementById("out");

async function refresh() {
  const p = await rns.getPlayer();
  money.textContent = `资金：${Math.round(p.money)}`;
}
rns.onUpdate(() => {
  refresh().catch((e) => (out.textContent = e.message));
});
refresh().catch((e) => (out.textContent = e.message));

document.getElementById("run").addEventListener("click", async () => {
  try {
    const pid = await rns.run("worker.js", 1, ["from-ui"]);
    out.textContent = pid ? `已启动 pid=${pid}` : "启动失败（查看日志）";
  } catch (e) {
    out.textContent = e.message;
  }
});
```

### 允许的能力

- 只读数据：`getPlayer`、`getServer*`、`getScriptRam`、`ps`、`ls`、`read`、`scan`、`getRunningScript`、`getFileMetadata`，以及 `format.*`、`cloud.*`、`stock.*`、`dnet.*`、`singularity.*`、`gang.*`、`bladeburner.*`、`sleeve.*`、`hacknet.*`、`go.*`、`stanek.*`、`grafting.*` 白名单中的读取方法。
- 解锁行为：需要 4S、TIX、源文件 4/8/etc、暗网访问等门槛的方法与原版 `ns` 使用同一套校验；未解锁时得到相同报错，不会绕过。
- 端口通信：`rns.port.write`、`tryWrite`、`read`、`peek`、`nextWrite`、`clear`、`isEmpty`、`isFull`，以及 `rns.port.getHandle(n)`。
- 脚本控制：
  - `rns.run(script, threadsOrOptions?, ...args)`：在 `.bui` 所在服务器上运行已有脚本，行为同 `ns.run`；
  - `rns.exec(script, hostname, threadsOrOptions?, ...args)`：在指定服务器上运行（相同的暗网/权限校验）；
  - `rns.kill(scriptOrPid, hostname?, ...args)`：行为同 `ns.kill`，可按 pid 或脚本名+服务器定位。
- 本地 UI：`rns.setTitle(title)`、`rns.onUpdate(fn)`、`rns.onLog(fn)`；`rns.args`、`rns.hostname`、`rns.filename`、`rns.theme` 在初始化后可用。

### 未提供

`hack`、`grow`、`weaken`、`write`/`rm`、`exec` 以外的写入、购买/出售、工作/旅行、安装强化、terminal 命令、`restore`/`import`/导出、`killall`、`ns.ui`、`ns.prompt` 等均不提供；未知/未授权方法返回错误。`rns` 不提供任意 JS/CSS/HTML 注入接口，脚本只能操作自己的隔离文档。
