# 终端

终端是一个控制台模拟程序，让你与游戏中的其他[服务器](servers.md)交互。
点击游戏左侧导航菜单中的 `Terminal` 页签即可打开（你可能需要先展开“入侵”标题才能看到 `Terminal` 页签）。
也可以使用 Alt + t 快捷键打开终端。

## 文件系统（目录）

终端包含一个非常基础的文件系统，帮助你按目录组织文件。
注意这**不是**一个_真正_的文件系统实现，而是几乎完全依赖字符串操作。
因此，真实文件系统中的某些功能在我们的终端中并不存在。例如：

- Tab 自动补全不适用于相对路径
- **`mv` 和 `rm` 命令的参数只接受完整文件路径。**
  **它们不对目录进行操作。**

这些功能通常存在于 Linux 文件系统中，尚未加入游戏。

## 目录

要创建目录，只需用完整的 Linux 风格绝对路径命名文件：

```text
/scripts/myScript.js
```

这会自动创建一个名为 `scripts` 的“目录”。
也适用于子目录：

```text
/scripts/hacking/helpers/myHelperScripts.js
```

根目录中的文件不需要以正斜杠开头：

```text
thisIsAFileInTheRootDirectory.txt
```

注意，**无法手动创建或删除目录。**
在游戏中创建、重命名或删除文件时，“目录”的创建与删除会自动处理。

## 绝对路径与相对路径

许多终端命令同时接受绝对路径和相对路径来指定文件。

绝对路径从根目录（/）开始指定文件位置。
任何以正斜杠开头的路径都是绝对路径：

```text
$ nano /scripts/myScript.js
$ cat /serverList.txt
```

相对路径以当前工作目录为基准指定文件位置。
任何**不**以正斜杠开头的路径都是相对路径。
注意 Linux 风格的圆点符号也可用于相对路径：

```text
. (a single dot) - represents the current directory
.. (two dots) - represents the parent directory
```

```text
$ cd ..
$ nano ../scripts/myScript.js
$ nano ../../helper.js
```

有关在脚本中指定路径和引用的更多细节，请参见[脚本](scripts.md)。

## 参数解析

求值终端命令时，参数最初按空白字符（通常是空格）解析。
每个空白字符表示一个参数的结束，也可能表示下一个参数的开始。
对大多数终端命令来说，了解这些就够了。

不过，运行脚本时，了解具体细节可能很重要，尤其是以下两点：

- 引号可用于包裹单个参数，强制将其解析为字符串。
  引号内的任何空白字符都不会导致解析出新参数。
- 任何能表示数字的内容都会自动转换为数字，除非它被引号包裹。

下面用一个示例展示这些规则如何工作。
考虑以下脚本 `argType.js`：

```js
export async function main(ns) {
  ns.tprint("Number of args: " + ns.args.length);
  for (var i = 0; i < ns.args.length; ++i) {
    ns.tprint(typeof ns.args[i]);
  }
}
```

然后运行以下终端命令：

```text
$ run argType.js 123 1e3 "5" "this is a single argument"
```

终端中将显示：

```text
Running script with 1 thread(s), pid 1 and args: [123, 1000, "5", "this is a single argument"].
argType.js: Number of args: 4
argType.js: number
argType.js: number
argType.js: string
argType.js: string
```

## 串联命令

可以通过用分号（;）分隔各条命令，一次运行多条终端命令。例如：

```text
$ run foo.js; tail foo.js
```

串联的命令**不会**等待 `hack` 或 `wget` 等函数执行完毕，因此不一定总按预期工作。

## 特殊行为

当你的脚本在终端或日志窗口（tail）中渲染一个带 `autoFocus` 属性的文本框（例如 `<input>`、`<textarea>`）时，它可能不会按预期自动聚焦。准确地说，文本框会获得焦点，但终端可能立即重新夺回焦点。这取决于渲染的具体时机。
