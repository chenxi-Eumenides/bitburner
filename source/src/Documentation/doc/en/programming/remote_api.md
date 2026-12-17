# 远程 API

Bitburner 可以连接到 WebSocket 服务器，然后该服务器可以通过一些 API 读写 Bitburner 数据。此功能最常见的用途是在 Bitburner 和外部系统之间同步文件。借助远程 API 工具，你可以在任何文本编辑器中编写脚本，并将脚本与 Bitburner 同步。

你只需要做两件事：

- 启动远程 API 工具。
- 在 Bitburner 中，设置 -> 远程 API。设置“hostname”和“port”，然后按“连接”。

## 社区工具

所有这些工具都支持将脚本同步到 Bitburner。有些工具支持将 TypeScript/JSX 转译为 JavaScript。
注意，Bitburner 原生支持 TypeScript/JSX。

链接：

- [typescript-template](https://github.com/bitburner-official/typescript-template)：用于将你电脑上的 Typescript/Javascript 同步到游戏的模板。
- [viteburner](https://github.com/Tanimodori/viteburner)：使用 vite 的 bitburner 守护进程工具，用于脚本转换、文件同步、RAM 监控等！
- [bb-external-editor](https://github.com/shyguy1412/bb-external-editor)：此工具使用 esbuild 转译并打包你的脚本。开箱即支持 JS、TS 和 React，以及从任何浏览器兼容的 npm 库导入。
- [BitburnerGoFilesync](https://github.com/CTNOriginals/BitburnerGoFilesync)：一个独立的二进制 CLI 工具，不需要任何设置或第三方库。它被设计得非常精简且开箱即用。
- [VS Code 扩展：Bitburner File Sync Plugin](https://github.com/ficocelliguy/bitburner-file-sync-plugin)：一个 VS Code 扩展，可将你本地的脚本文件同步到 Bitburner。

`typescript-template` 和 `BitburnerGoFilesync` 都只有少量选项和功能，它们的简洁是刻意设计的。
`viteburner`、`bb-external-editor` 和 `VS Code Extension: Bitburner File Sync Plugin` 拥有更多花哨功能，可能为特定用例提供更多控制。

## 故障排除提示

- 尝试更新工具并重启它。查看终端中打印的错误消息，了解哪里出了问题。
- 当你关闭机器或使其进入睡眠模式时，Bitburner 与工具之间的连接会关闭。你必须重新连接。
- 某些外部程序或浏览器扩展可能会干扰连接。例如，某些杀毒程序和广告拦截扩展可能会阻止 WebSocket 连接。
- 有些工具支持通常称为“镜像”的功能。使用前必须仔细阅读说明。此功能允许双向同步，但如果设置错误，它可能会覆盖**你机器上**的脚本或其他文件。
- 如果你需要更多帮助，请在 [external-editors](https://discord.com/channels/415207508303544321/923428435618058311) 频道向我们提问。

## 工作原理

![remote-file-api-sequence-diagram.svg](../../../images/remote-file-api-sequence-diagram.svg)

## API 规范

### 概述

所有 API 都使用类似于 JSON RPC 2.0 协议的请求/响应格式。

请求中的未知参数会被忽略。

不支持分页。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": string,
  "params": any
}
```

成功响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": any
}
```

错误响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "error": string
}
```

### API 列表

#### pushFile

创建或更新文件。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "pushFile",
  "params": {
    "filename": string,
    "content": string,
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": "OK"
}
```

#### getFile

读取文件及其内容。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getFile",
  "params": {
    "filename": string,
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": string
}
```

#### getFileMetadata

读取文件的元数据。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getFileMetadata",
  "params": {
    "filename": string,
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": {
    "filename": string,
    "size": number,
    "atime": number,
    "btime": number,
    "mtime": number
  }
}
```

#### deleteFile

删除文件。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "deleteFile",
  "params": {
    "filename": string,
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": "OK"
}
```

#### getFileNames

列出服务器上的所有文件名。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getFileNames",
  "params": {
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": string[]
}
```

#### getAllFiles

获取服务器上所有文件的内容。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getAllFiles",
  "params": {
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": {
    "filename": string,
    "content": string
  }[]
}
```

#### getAllFileMetadata

获取服务器上所有文件的内容。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getAllFileMetadata",
  "params": {
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": {
    "filename": string,
    "size": number,
    "atime": number,
    "btime": number,
    "mtime": number
  }[]
}
```

#### calculateRam

计算脚本在游戏内的 RAM 成本。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "calculateRam",
  "params": {
    "filename": string,
    "server": string
  }
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": number
}
```

#### getDefinitionFile

获取 NS API 的定义文件。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getDefinitionFile"
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": string
}
```

#### getSaveFile

获取存档数据。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getSaveFile"
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": {
    "identifier": string,
    "binary": boolean,
    "save": string
  }
}
```

#### getAllServers

获取所有服务器。

请求：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "method": "getAllServers"
}
```

响应：

```text
{
  "jsonrpc": "2.0",
  "id": number,
  "result": {
    "hostname": string,
    "hasAdminRights": boolean,
    "purchasedByPlayer": boolean
  }[]
}
```
