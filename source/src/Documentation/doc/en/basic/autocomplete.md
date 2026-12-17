# 自动补全

Bitburner 终端提供 Tab 补全：输入命令后按 Tab，会提示可传入的参数。你可以为脚本自定义这一行为。

这依赖一个导出的名为 "autocomplete" 的函数，它位于 main _之外_，处于脚本的基础作用域中。

该函数必须返回一个数组，其内容组成自动补全选项。

一个完整脚本的基础示例：

```js
/**
 * @param {AutocompleteData} data - context about the game, useful when autocompleting
 * @param {string[]} args - current arguments, not including "run script.js"
 * @returns {string[]} - the array of possible autocomplete options
 */
export function autocomplete(data, args) {
  return ["argument0", "argument1", "argument2"];
}

/** @param {NS} ns */
export function main(ns) {
  const args = ns.args;
  ns.tprint(args[0], args[1], args[2]);
}
```

从终端运行此脚本（如 `run script.js` 或 `./script.js`）并按 Tab，会提示 "argument0"、"argument1" 和 "argument2" 作为自动补全选项。

## AutocompleteData

为了让此功能更有用，会向 autocomplete 函数传入一个 [AutocompleteData](../../../../../markdown/bitburner.autocompletedata.md) 对象，其中包含通常作为脚本参数传入的信息，例如服务器名和文件名。

AutocompleteData 是一个具有以下属性的对象：

```js
  {
    // The command being run, as seen on the terminal.
    command:
    // The ns.enums object with various in-game strings.
    enums:
    // The name of the script file containing the autocomplete function.
    filename:
    // The name of the host server the script would be running on.
    hostname:
    // List of all processes running on the current server.
    processes:
    // List of all servers in the game. Some servers are hidden until you satisfy their requirements. This array does not
    // contain those servers if you do not satisfy their requirements.
    servers:
    // List of all text files on the current server.
    txts:
    // List of all scripts on the current server.
    scripts:
    // A function similar to ns.flags(). Calling this function adds all the flags as autocomplete arguments.
    flags:
  }
```

下面是一个更完整的示例，使用并返回 AutocompleteData 对象中的信息。

```js
/**
 * @param {AutocompleteData} data - context about the game, useful when autocompleting
 * @param {string[]} args - current arguments, not including "run script.js"
 * @returns {string[]} - the array of possible autocomplete options
 */
export function autocomplete(data, args) {
  const scripts = data.scripts;
  const servers = data.servers;

  const gymTypesObject = data.enums.GymType; // The data.enums holds the enum information as objects.
  const gymTypes = Object.values(gymTypesObject); // We are only interested in the string values from the enums object.

  // Offer a list of all servers, all scripts on the current server, and gym jobs ("str", "agi" etc) as autocomplete options.
  return [...scripts, ...servers, ...gymTypes];
}
```

## args

args 数组也会作为第二个参数传给 autocomplete 函数。与普通脚本中传给 `main` 的 ns.args 类似，该数组包含当前已在终端中输入的参数。

可用它从补全建议中移除已经传入的参数。

例如：

```js
/**
 * @param {AutocompleteData} data - context about the game, useful when autocompleting
 * @param {string[]} args - current arguments, not including "run script.js"
 * @returns {string[]} - the array of possible autocomplete options
 */
export function autocomplete(data, args) {
  const servers = data.servers;
  const serversWithArgsRemoved = servers.filter((server) => !args.includes(server));

  return serversWithArgsRemoved;
}
```

在这个例子中，输入 `run script.js` 并按 Tab，起初会建议所有服务器。之后若将 "n00dles" 添加到参数中并再次按 Tab，"n00dles" 就不会再出现在后续的补全建议中。

## data.flags

这是一个工作方式与 `ns.flags()` 几乎完全相同的函数。唯一区别是它允许未知选项。例如：

```js
export function autocomplete(data, args) {
  const parsedFlags = data.flags([["foo", true]]);
  return [];
}

/** @param {NS} ns */
export async function main(ns) {
  const parsedFlags = ns.flags([["foo", true]]);
}
```

如果在终端中输入 `run a.js --f` 并按 Tab，`autocomplete` 中的 `parsedFlags` 为 `{_: ["--f"], foo: true}`。

- `f` 未在 schema 中定义，因此会被添加到 `_`。
- 命令未指定 `foo`，因此 `foo` 被设为默认值。

如果在终端中输入 `run a.js --f` 并按 Enter，则会抛出错误：

```text
ArgError: unknown or unexpected option: --f
```

这是因为 `f` 未在 schema 中定义，而 `ns.flags` 不允许未知选项。

# 备注

- 每当在终端中 `run file.js` 或 `./file.js` 后按 Tab 键时，都会调用文件中的 autocomplete 函数。
- autocomplete 函数独立于 `main`，不会以参数形式接收 `ns` 上下文。这意味着任何 `ns` 游戏命令都无法在 autocomplete 函数中使用。
- 返回多元素数组时会显示多个选项；返回单元素数组时，该元素会自动填入终端。例如，这对 "--tail" 运行参数很方便。
