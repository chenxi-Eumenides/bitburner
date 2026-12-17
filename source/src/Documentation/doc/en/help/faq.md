# 常见问题

## 新手问题

### 我没有 JavaScript/编程经验，这会有问题吗？

完全不会！事实上，这款游戏就是为新手设计的。在编写脚本遇到困难时，你还可以参考 [MDN Web Docs](https://developer.mozilla.org/en-US/) 以及其他 JavaScript 教程。

---

### 如何创建目录/文件夹？

目录只是文件名的一部分。游戏没有显式创建目录的命令，带有相同前缀“目录”字符串的文件会被归为一组。

---

### 我应该给所有服务器安装后门吗？

简短回答：
耗时多而收益小。

详细回答：
为服务器安装后门需要一定时间，持续时间取决于你执行 backdoor 命令时的入侵等级和该服务器的状态。

考虑到网络中服务器的数量，以及每次安装强化后都必须重新做一遍，不建议无必要地执行这些可能很耗时的操作。

---

### 如何通过脚本安装后门？

只有借助终局能力或利用漏洞才可能做到。

---

### 我应该同时针对多台服务器，还是只针对一台？

[EHT（Early Hacking Templates，早期入侵模板）](../programming/hackingalgorithms.md)在非常后期阶段能稍微受益于此：那时玩家的入侵等级极高，几个线程的 `ns.hack()` 就能取走网络中哪怕最强服务器的全部资金。

不过，多目标对批处理算法尤其不可行，因为这类算法不会受到过度入侵的影响（过度入侵指目标服务器的预留资金被全部抽干的非严格说法）。

---

### 线程和进程有什么区别？

运行脚本时，你会生成一个运行代码的“进程”。每个进程可以指定若干线程（默认为 1）。

“线程”只是作用于某些操作效果（例如 hack、grow、weaken）的乘数。使用更多线程会倍增效果，但同时也会倍增运行脚本所需的 RAM。

---

### 游戏内的线程/进程与现实中的计算机线程/进程有关吗？

没有，事实上游戏运行在单线程的 JavaScript 上。

---

## 一般问题

### 我可以向项目捐款吗？

不可以，本项目不接受捐款。

如果你仍想捐赠，可以去当地血站献血，或向[电子前哨基金会](https://www.eff.org/)或[无国界医生](https://www.msf.org/)捐款。

---

### 我需要帮助 / 在哪里可以学习？

获取帮助的最佳方式是加入[官方 Discord 服务器](https://discord.gg/TFc3hKD)。各个水平的人都能为你提供提示和技巧。

---

### 我可以在浏览器和 Steam 上玩同一个存档吗？

可以，只需从设置菜单导出存档文件，再在另一个平台导入即可。

---

### 运行脚本后游戏卡住了！

你可能创建了没有 sleep 的死循环。需要通过终止所有脚本来重启游戏。

- 浏览器：在 URL 末尾加上 `?noScript`
- Steam：
  - 在菜单中依次选择“Reloads”->“Reload & Kill All Scripts”。
  - 如果仍不行，在启动游戏时使用终止所有脚本的选项。

---

### Steam：存档文件在哪里？

为了与网页版保持兼容，存档不会以文件形式保存在文件系统中，而是存放在 WebKit 实例的 localStorage 中。请在设置菜单中导出存档（并做好备份！）。

---

### Steam：游戏不会停止 / 游戏显示为“Running”

由于 Steam 跟踪游戏方式的限制，如果你打开外部链接（例如文档），即使游戏已关闭，Steam 仍可能将其显示为“Running”。关闭网页浏览器即可解决。

---

### Steam：如何找到游戏文件？

在 Steam 库中右键点击游戏，然后进入“管理”->“浏览本地文件”。如果使用 Steam 遇到问题，可以直接从该位置启动游戏。

---

### Steam：游戏无法启动

#### **Windows 上**

如果游戏安装在网络驱动器上，由于 [Chromium 的限制](https://github.com/electron/electron/issues/27356)，将无法启动。

如果无法将游戏移到其他驱动器，就必须在启动选项中添加 `--no-sandbox`。在 Steam 库中右键点击游戏并选择“属性”，然后在“常规”窗口中可以看到“启动选项”区域。

#### **Linux 上**

游戏原生构建。除非原生版本无法运行，否则不要使用 Proton。

启动游戏时会弹出三个选项。如果标准启动不起作用，可以尝试 `--disable-seccomp-filter-sandbox` 或 `--no-sandbox` 启动选项。如果仍然不行，直接启动游戏或通过终端启动应该能正常运行。参见“如何找到游戏文件？”。

---

### Steam：文件位置

#### 日志（使用 [electron-log](https://github.com/megahertz/electron-log#readme)）

你可能需要查看日志来获取崩溃等信息。

- Linux：`~/.config/bitburner/logs/main.log`
- macOS：`~/Library/Logs/bitburner/main.log`
- Windows：`%USERPROFILE%\AppData\Roaming\bitburner\logs\main.log`

#### 配置（使用 [electron-store](https://github.com/sindresorhus/electron-store#readme)）

配置文件位于应用的数据目录中。

- Linux：`~/.config/bitburner/config.json`
- macOS：`~/Library/Application\ Support/bitburner/config.json`
- Windows：`%USERPROFILE%\AppData\Roaming\bitburner\config.json`
