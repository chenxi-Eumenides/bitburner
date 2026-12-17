# 游戏冻结或卡住了？

## 脚本中的无限循环

### 概述

如果你的游戏以任何方式冻结或卡住，最可能的原因就是脚本中的无限循环。
要从冻结中恢复，请在 URL 中附加 `?noScripts` 来运行游戏：

[无冻结启动链接](https://bitburner-official.github.io?noScripts)

如果你玩的是 Steam 版本，可以通过菜单选项重新加载游戏而不运行脚本：重新加载 => 重新加载并终止所有脚本。

如果你从命令行运行可执行文件，可以使用 `--no-scripts` 参数。

### 修复无限循环

然后，要修复你的脚本，请确保任何无限循环中都包含 `sleep()` 或任何其他计时函数，例如 `hack()` 或 `grow()`：

```js
// This is an infinite loop that does something
while (true) {
  // Other code
  doSomething();
  // Add a 1s sleep to prevent freezing
  await ns.sleep(1000);
}
```

还要确保每个 while 循环都能到达被 `await` 的函数或 `break`，例如下面这段代码虽然有一个 `sleep()` 函数，但永远无法到达它，也无法到达任何可能的条件 break，因此会导致游戏崩溃：

```js
while (true) {
  let currentMoney = ns.getServerMoneyAvailable("n00dles");
  const maxMoney = ns.getServerMaxMoney("n00dles");
  if (currentMoney < maxMoney / 2) {
    await ns.grow("n00dles");
  }
  if (currentMoney === maxMoney) {
    break;
  }
}
```

如果 `n00dles` 的当前金钱是比如最大金钱的 75%，脚本既不会到达 `grow()` 也不会到达 `break`，游戏就会崩溃。
像第一个例子那样添加一个 sleep，或修改代码使被 `await` 的函数或 `break` 总能被到达，就能避免崩溃。

将新手指南中的服务器购买脚本文本翻译成脚本时，一个常见的无限循环是使用 while 循环，而条件的改变却是有条件的：

```js
const ram = 8;
let i = ns.cloud.getServerNames().length;

while (i < ns.cloud.getServerLimit()) {
  if (ns.getServerMoneyAvailable("home") > ns.cloud.getServerCost(ram)) {
    const hostname = ns.cloud.purchaseServer("cloud-server-" + i, ram);
    ns.scp("early-hack-template.js", hostname);
    ns.exec("early-hack-template.js", hostname, 3);
    ++i;
  }
}
```

如果玩家当前没有足够的钱购买服务器，`if` 的条件将为 false，`++i` 就不会被执行。
由于脚本没有 `sleep()`，且 `if` 不为 true 时 `i` 的值不会改变，这会导致游戏崩溃。
添加一个总能到达的 `sleep()` 就能避免崩溃。

### 使用调试器

如果你找不到无限循环在哪里，可以使用调试器中的暂停按钮。

第一步是打开浏览器的内置开发者工具：

- 网页版：
  - Windows/Linux：Ctrl + Shift + I 或 F12
  - macOS：Cmd + Option + I
- Steam 版：
  - 菜单：调试 => 激活
  - 快捷键：
    - Windows/Linux：F12
    - macOS：Cmd + Option + I

在开发者工具中：

- 打开“Sources”标签页（Chrome/Safari）或“Debugger”标签页（Firefox）。
- 点击暂停按钮。它通常看起来像这样：⏸，位于“Sources/Debugger”标签页的右侧。

这会暂停执行，让你可以调试无限循环。调用栈也非常有用。

## 黑屏

如果游戏窗口变成黑屏但游戏本身没有崩溃，这是因为游戏同时运行了太多并发脚本（游戏运行在浏览器上，每个标签页能使用的内存有限，超出就会崩溃）。
取决于正在运行的脚本和你的硬件，这个数量在 50000 到 100000 个实例之间变化（在 2.0.2 版本中。更早版本中这个数字大约是其 1/5）。
为了防止这种情况，请确保尽可能对脚本进行多线程化。

## Bug

否则，游戏可能是因为某个 bug 而冻结/卡住。
要报告 bug，请遵循[此处](../../../../../CONTRIBUTING.md#reporting-bugs)的指南。
