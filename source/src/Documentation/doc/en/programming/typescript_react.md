# 如何在游戏中使用 TypeScript 和 React

Bitburner 开箱即支持 TypeScript 和 React。

你可以在 `.ts` 文件中编写 TypeScript 脚本，并在 `.jsx` 和 `.tsx` 文件中使用 jsx 语法。你可以像运行普通 JS 文件一样通过 `run` CLI 运行它们。例如，你可以在终端标签页中运行 `run timer.tsx` 来运行下一节中的 `timer.tsx` 文件。

## 示例

使用 `ns.printRaw` 和 `ns.tprintRaw` 在日志和终端中渲染 React 元素。

```tsx
// timer.tsx
function Timer() {
  const [seconds, setSeconds] = React.useState(0);

  React.useEffect(() => {
    const interval = setInterval(() => {
      setSeconds((seconds) => seconds + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return <div>Seconds: {seconds}</div>;
}

export async function main(ns: NS) {
  ns.ui.openTail();
  ns.printRaw(<Timer />);
  await ns.asleep(10000);
}
```
