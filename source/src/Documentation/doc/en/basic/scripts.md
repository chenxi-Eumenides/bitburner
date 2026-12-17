# 开始之前

在开始编写脚本之前，强烈建议你对编程概念有一些基本了解，例如 [`for`/`while` 循环](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/for)、[`if`/`else` 条件判断](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/if...else)、[`functions` 函数](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions)、[`arrays` 数组](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter)和[`variables` 变量](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/const)，不过你也可以从基础技能开始，在实践中学习。

如果你想先学一点编程知识，请看[这个页面](../programming/learn.md)。

# 脚本

你在 Bitburner 中编写的脚本是真实可运行的 JavaScript，可以用来自动化基础入侵逻辑，以及游戏中几乎任何机制。

运行任何脚本都需要游戏内的 [RAM](ram.md)，每个脚本最低消耗 1.6 GB。
更复杂的脚本和 API 函数通常需要更多 [RAM](ram.md)，你可以通过多种方式获得。
脚本可以在任何你拥有 root 权限的[服务器](servers.md)上运行，但并非你找到的所有服务器都有可用 RAM。

## 脚本如何离线工作

由于是真正的 JavaScript，Bitburner 也存在一些特殊行为和限制。
因此，Bitburner 脚本无法在所有时候都以相同方式运行。
不过，当 Bitburner 未运行时，你仍会继续获得金钱和经验，只是速度较慢。
详情参见[脚本如何离线工作](../programming/offlineandbonustime.md)。

## 识别脚本

许多命令和函数以同一台或另一台服务器上运行的其他脚本为目标。
因此，必须有办法指定你想影响的脚本。

识别脚本的一种方式是使用其唯一的 PID（进程标识符）。
`ns.run()`、`ns.exec()` 等函数会返回 PID 编号；`ns.ps()` 的输出中也会显示 PID。

识别脚本的第二种方式是使用文件名、主机名**和**参数。
不过，你可能会运行多个参数相同的脚本副本，因此这种方式不一定对脚本是**唯一**的。
存在多个匹配时，大多数函数会返回其中任意一个（通常是最早的）。

按文件名搜索时，参数必须**精确**匹配——你提供的参数顺序和[类型](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof)都很重要。

## 引用其他脚本

为了引用文件，`functions` 需要**完整**的绝对文件路径。
例如

```js
ns.run("/scripts/hacking/helpers.myHelperScripts.js");
ns.rm("/logs/myHackingLogs.txt");
ns.rm("thisIsAFileInTheRootDirectory.txt");
```

如果文件不在根目录中，完整文件路径**必须**以正斜杠（/）开头。
有关终端命令中引用的详细信息，请参见[终端](terminal.md)。

## 脚本参数

运行脚本时，你可以使用[标志](../../../../../markdown/bitburner.ns.flags.md)和[参数](../../../../../markdown/bitburner.ns.args.md)，脚本逻辑可以访问并处理它们，从而让你的脚本设计更灵活。例如，无需重写代码就能获得不同结果或攻击不同目标：

```text
$ run hack.js "harakiri-sushi"
$ run hack.js "silver-helix"
```

## 多线程脚本

脚本可以使用多个线程运行，我们称之为“多线程”。
多线程会影响每一次对 `ns.hack()`、`ns.grow()` 和 `ns.weaken()` 方法的调用，使其效果乘以所用线程数。
例如，如果以 1 个线程运行的脚本能入侵 \$10,000，那么同一脚本以 5 个线程运行就能入侵 \$50,000。

[注意——脚本实际上不会在现实意义上变成多线程——JavaScript 是一种“单线程”编程语言。]

“多线程”运行脚本时，总 [RAM](ram.md) 消耗只需将脚本单实例的 [RAM](ram.md) 消耗乘以所用线程数即可。[参见 [`ns.getScriptRam()`](../../../../../markdown/bitburner.ns.getscriptram.md) 或下文详述的 `mem` 终端命令]

## 永不结束的脚本

有时脚本可能需要永不结束，持续执行某项任务。
在这种情况下，你会希望把脚本写成永不结束的循环，例如 `while (true)`。

不过，如果不小心，这可能会导致游戏崩溃。
如果循环内的代码没有 `await` 一段时间，就永远不会给其他脚本和游戏本身留下处理时间。

为了帮助你发现这个潜在问题，任何内部没有 `await` 语句的 `while (true)` 循环都会被标记。
脚本编辑器左侧会出现红色标记，告知你此问题。

如果你非常确定这不是疏忽，可以使用紧贴循环上方的注释 `// @ignore-infinite` 来抑制该警告。

## 在终端中使用脚本

以下是一些在处理脚本时很有用的[终端](terminal.md)命令：

**check [script] [args...]**

将按名称和参数指定的脚本日志打印到[终端](terminal.md)。
记住，脚本由名称和参数共同唯一标识，
参数之间应以空格分隔。
例如，如果你运行了带参数 `foodnstuff` 的脚本 `foo.js`，那么为了“check”它，你必须也把 `foodnstuff` 作为 `check` 命令的参数添加：

```text
$ check foo.js foodnstuff
```

**free**

显示当前服务器的 [RAM](ram.md) 使用情况和可用量

**kill [pid]** 或 **kill [script] [args...]**

停止以指定 PID，或指定脚本名和参数运行的脚本。
记住，脚本由其名称和参数共同标识，
参数之间应以空格分隔。
例如，如果你运行了带参数 `1` 和 `2` 的脚本 `foo.js`，只输入 `kill foo.js` 不会生效。
而应使用：

```text
$ kill foo.js 1 2
```

**mem [script] [-t] [n]**

查看脚本以“n”个线程运行时需要多少 [RAM](ram.md)

```text
$ mem [scriptname] -t n
$ mem hack.js -t 500
```

**nano [script]**

创建/编辑脚本。
脚本名称必须以脚本扩展名结尾（.js、.jsx、.ts、.tsx）。你还可以创建文本扩展名的文本文件（.txt、.json、.css）。

**ps**

显示当前[服务器](servers.md)上所有正在运行的脚本

**rm [script]**

从[服务器](servers.md)永久删除脚本。只能通过导入存档撤销。

**run [script] [-t] [n] [args...]**

以 n 个线程和指定参数运行脚本。
每个参数应以空格分隔。
线程数和参数都是可选的。
如果都不指定，脚本将以单线程、无参数运行。

示例：

以单线程、无参数运行 `foo.js`：

```text
$ run foo.js
```

以 10 个线程、无参数运行 `foo.js`：

```text
$ run foo.js -t 10
```

以单线程、三个参数运行 `foo.js`：`[foodnstuff, sigma-cosmetics, 10]`：

```text
$ run foo.js foodnstuff sigma-cosmetics 10
```

以 50 个线程、一个参数运行 `foo.js`：`foodnstuff`：

```text
$ run foo.js -t 50 foodnstuff
```

**tail [pid]** 或 **tail [script] [args...]**

显示按 PID，或按文件名和参数指定的脚本日志。
记住，脚本由文件名和参数共同标识。
例如，如果你运行了带参数 `foodnstuff` 的脚本 `foo.js`，为了对它执行 `tail`，你还必须把 `foodnstuff` 参数添加到 `tail` 命令中，如下：

```text
$ tail foo.js foodnstuff
```

**top**

打印服务器上运行的所有脚本及其 [RAM](ram.md) 使用情况。

```text
$ top
```
