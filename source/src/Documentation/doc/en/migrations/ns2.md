# “Netscript 2”迁移指南

在之前的版本中，游戏支持两种脚本格式：

- `.script`（有时也称为“Netscript 1”或“NS1”）文件由基于 2009 年版本 Javascript（ES5）的解释器运行。

- `.js`（有时也称为“Netscript 2”或“NS2”）文件是原生 javascript，由网页浏览器直接运行。你的网页浏览器支持的现代 javascript 特性在 `.js` 文件中都受支持，因为它们作为原生 js 运行。

运行 `.script` 文件的支持在 3.0 版本中已移除。

## 为什么我需要进行修改？

由于所有 ES5 代码仍然是合法的 Javascript，你可能会疑惑，为什么把旧代码重命名为 `.js` 后不能直接运行。本节将解释一些关键差异。

- **API 访问方式**：在 `.script` 文件中，游戏 API 可在文件的顶层作用域中直接使用，就像它们处于全局作用域中一样。在 `.js` 文件中，游戏 API 作为参数传入脚本的 `main` 函数，顶层作用域中不可用。
- **执行方式差异**：运行 `.script` 文件时，代码从文件顶部开始执行。运行 `.js` 文件时，则调用 `main` 函数（将游戏 API 作为第一个参数传入，通常命名为 `ns`）。
- **计时差异**：在 `.script` 文件中，代码执行会在每条语句之间自动延迟。在 `.js` 文件中，代码原生运行，没有内置延迟，因此任何需要的延迟都必须手动添加。

## 脚本迁移的基本步骤

1. 将整个脚本包裹在一个导出的 main 函数内，如下所示：

```js
/** @param {NS} ns */
export async function main(ns) {
  // your code here
}
```

2. 为所有游戏函数或对象添加 `ns.` 前缀（例如 `ns.hack()` 或 `ns.args`）。
3. 如果函数返回 `Promise`，你需要在它前面加上 `await` 关键字（借助 JSDoc 注释，你可以将鼠标悬停在函数上查看返回类型）。注意，只有声明为 `async` 的函数才允许 `await` 任何内容，而且通常你也应该 await 对你自己 `async` 函数的调用。
4. 由于没有强制延迟，如果不手动添加延迟，无限循环会导致游戏卡死。此类循环应至少 `await` 一次函数（通常是 `ns.sleep()`）以避免这种情况。
5. `var` 关键字在现代 js 中很少用于声明变量。更推荐使用 `let` 或 `const` 关键字（如果变量从不重新赋值）。此更改并非必需。

## 迁移示例

原始（`early-hacking-template.script`）：

```js
var target = "n00dles";
var moneyThresh = getServerMaxMoney(target) * 0.9;
var securityThresh = getServerMinSecurityLevel(target) + 5;

while (true) {
  if (getServerSecurityLevel(target) > securityThresh) {
    weaken(target);
  } else if (getServerMoneyAvailable(target) < moneyThresh) {
    grow(target);
  } else {
    hack(target);
  }
}
```

迁移后（`early-hacking-template.js`）：

```js
/** @param {NS} ns */
export async function main(ns) {
  const target = "n00dles";
  const moneyThresh = ns.getServerMaxMoney(target) * 0.9;
  const securityThresh = ns.getServerMinSecurityLevel(target) + 5;

  while (true) {
    if (ns.getServerSecurityLevel(target) > securityThresh) {
      await ns.weaken(target);
    } else if (ns.getServerMoneyAvailable(target) < moneyThresh) {
      await ns.grow(target);
    } else {
      await ns.hack(target);
    }
  }
}
```

## 其他问题或边界情况

如需获得有关迁移的更多帮助，请加入[官方 Discord 服务器](https://discord.gg/TFc3hKD)。
