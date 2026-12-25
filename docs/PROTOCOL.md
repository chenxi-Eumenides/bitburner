# 服务端引擎 / 网关 / 客户端协议（实现契约）

本文件定义服务端引擎、网关、浏览器客户端和代理共用的接口与同步协议。版本 1。

## 1. 进程模型

- **网关/守护** `source/src/gateway/index.mjs`：Node 进程；提供 HTTP + WebSocket + 静态页面；持有当前视图版本缓存；监听子进程退出并自动重启。
- **引擎子进程** `source/src/gateway/engine-host.mjs`：由网关 fork；加载 `dist/dev/engine/server.js`（`BITBURNER_HEADLESS_LIBRARY=1`）并运行原版引擎/Netscript/存档。网关通过 Node IPC（`process.send` / `message` 事件）与其通信。
- 所有游戏写操作只进入引擎子进程内的单一 FIFO 命令队列；网关只转发，不直接改游戏状态。读取使用视图快照/镜像，可不经队列。
- 引擎崩溃或被杀：网关自动重新 fork，引擎从最后成功写入的服务端存档加载并结算离线收益。导入/回退存档命令会让引擎在回复后主动退出，由网关重新拉起，从而完整重新加载原版模块。
- 运行数据目录由环境变量 `BITBURNER_DATA_DIR` 指定（默认 `<项目>/runtime`，由启动脚本传入）。当前档 `bitburnerSave.json.gz`（官方 SaveData；读取时按 gzip 魔数或文本格式自动兼容 `.json`），`snapshots/bitburnerSave.{1,2,3}.json.gz` 为最近 3 份历史快照（1 最新）。不得修改 `runtime/legacy-import/`（该目录仓库未内置，测试夹具在 `tools/tests/fixtures/bitburner-save-v3.0.2.json.gz`）。
- 存档安全：`db.ts` 保存时先在目标目录写临时新档并 fsync，再从旧 current 复制/硬链接生成快照临时文件、轮转旧快照，随后原子 rename 替换 current 并 fsync 目录；失败时保留旧 current 并将错误返回命令调用方。`save-validation.ts` 为启动、导入、快照恢复共享完整校验（根对象/必需模块类型/JSON 可解析）；`save-gate.ts` 在 `game.import`/`game.restoreSnapshot`/`game.reset` 成功切换档案时关闭保存门，阻止旧引擎后续命令、checkpoint、原版自动保存和 SIGTERM final save，失败则重新打开。`game.reset` 将最新内存状态写入快照 1、旧快照链后移，写内部标记 `.reset-intent` 后删除 current；新引擎按该标记开新档，新档首次保存清除标记；current 缺失且无 reset 标记时自动恢复最近有效快照，损坏的 current 保留原文件并拒绝静默开新档。

## 2. 视图快照 `ViewSnapshot`

实时同步协议独立于官方存档格式，不使用 `BitburnerSaveObject` / `PlayerSave` 等官方存档封装。

```jsonc
{
  "protocol": 1,
  "gameVersion": "3.0.2",
  "version": 12,
  "serverTime": 1797437908000,
  "modules": {
    // 每个字段都是已解析的 JSON 数据（非字符串），客户端用 JSON.stringify 后交给原版
    // load* 反序列化函数；键与官方 SaveObject 模块对应，但协议本身不是官方存档：
    "player": {},          // JSON.parse(JSON.stringify(Player, Replacer))；客户端 loadPlayer
    "servers": {},         // JSON.parse(saveAllServers())、但运行时脚本另由 activeScripts 还原
    "companies": {},       // getCompaniesSave() 经 Replacer 序列化（loadCompanies）
    "factions": {},        // getFactionsSave() 经 Replacer 序列化（loadFactions）
    "aliases": {},         // Object.fromEntries(Aliases)（loadAliases）
    "globalAliases": {},   // Object.fromEntries(GlobalAliases)（loadGlobalAliases）
    "stockMarket": {},     // StockMarket 经 Replacer
    "settings": {},        // Settings 经 Replacer（loadSettings）
    "gangs": null,         // Player.gang 存在时为 AllGangs 经 Replacer
    "staneksGift": {},     // staneksGift 经 Replacer
    "go": {},              // getGoSave()
    "darknet": {},         // getDarkNetSave()
    "infiltrations": {}    // InfiltrationState 经 Replacer
  },
  "terminal": {
    "currDir": "",         // Terminal.currDir
    "commandHistory": [],  // 最近命令历史
    "output": [            // 原版 outputHistory 的结构化 DTO
      // {"kind":"output","text":"...","color":"primary"}
      // {"kind":"link","path":"...","text":"...","dashes":"..."}
      // {"kind":"raw","html":"...","text":"..."}  // RawOutput：不能序列化的 React 节点给出可读文本；HTML 经 sanitizeHtml 白名单净化后再输出/注入
    ],
    "busy": false          // Terminal.action !== null
  },
  "tutorial": { "isRunning": false, "currStep": 0 },
  "activeScripts": [
    // 服务端 workerScripts 中的运行实例，客户端用于原样还原 server.runningScriptMap，
    // 不启动本地 WorkerScript/Netscript：
    // {
    //   "pid": 1, "hostname": "home",
    //   "serialized": {},   // RunningScript 经 Replacer 的 JSON 对象（ctor 包装格式，Reviver 可还原）
    //   "pidField": 1, "parent": 0, "temporary": false,
    //   "logs": ["..."],    // 日志字符串数组（非字符串转可读文本）
    //   "ramUsedByServer": 3.2 // 可选；也可在 runtime.servers 中提供 ramUsed
    // }
  ],
  "runtime": {
    "serverRam": { "home": 10.5 } // hostname -> ramUsed；如客户端可由 activeScripts 推算也可提供
  },
  "meta": {
    "money": 0, "hacking": 1, "bitNodeN": 1, "totalPlaytime": 0,
    "runningScripts": 0, "activeScriptCount": 0
  }
}
```

- `version` 是服务端单调递增的状态版本号；每次有状态或事件变化时递增。
- 引擎重启后 `version` 回到新序列，网关用 `session`（每次引擎启动生成的随机 ID）区分，客户端看到不同 `session` 必须用完整快照重置镜像。
- 客户端 hydration 不得调用 `Engine.load`、`Engine.start`、`loadGame`、`importGame`、`loadAllRunningScripts` 或任何真实启动脚本的路径；只调用纯 loader 并显式设置 `Terminal` 等运行态、还原 `server.runningScriptMap`/`ramUsed`。所有 reads 来自镜像。
- 对外发送的 `snapshot`（`/api/state`、`/ws` snapshot/patch、`/api/command` 的 `sync` 响应）均经过服务端公开投影；隐藏状态不出引擎，规则见 6.3。

## 3. 引擎 IPC（网关 ↔ `source/src/gateway/engine-host.mjs`）

网关 → 引擎（`child.send`）：
```jsonc
{ "kind": "request", "id": "req-1", "method": "<method>", "params": {} }
```
引擎 → 网关（`process.send`）：
- 启动完成：`{ "kind": "ready", "session": "e-...", "version": 1, "snapshot": {}, "state": {} }`
- 请求响应：`{ "kind": "response", "id": "req-1", "ok": true, "result": {} }`，失败 `{ "kind": "response", "id": "req-1", "ok": false, "error": "..." }`。
- 非请求同步消息：`{ "kind": "sync", "session": "e-...", "version": 2, "patches": [...], "events": [...], "snapshot": null }`。`patches` 为 JSON Patch 子集：`{ "op": "set" | "delete", "path": ["modules","player","money"], "value": ... }`；若发生整档替换/重新加载，可直接给完整 `snapshot` 而不给 patches。`events` 见第 5 节。

方法：
| method | params | result |
|---|---|---|
| `getSnapshot` | — | `{ session, version, snapshot, state }` |
| `command` | `{ cmdId, type, payload, baseVersion?, includeSnapshot? }` | `{ cmdId, ok, result?, error?, version, session, snapshot? }`。命令错误返回 `ok:false`，不使 IPC 请求失败 |
| `getStatus` | — | `{ session, version, gameVersion, engineRunning, player, servers, scripts, save: {...} }` |
| `exportSave` | — | `{ binary: boolean, saveBase64: string, fileName: string, playerIdentifier }`（官方 SaveData 原始字节/字符串） |
| `listSnapshots` | — | `{ snapshots: [{ index: 1|2|3, exists: boolean, savedAt?: number, size?: number }] }` |
| `ping` | — | `{ pong: true }` |

- 网关按到达顺序逐个发送命令请求（或保证引擎侧 FIFO），引擎侧也必须有 FIFO 队列。回复中包含 `version`；如请求 `includeSnapshot:true`，命令处理完成后附当前完整 `snapshot`（用于客户端同步 XHR RPC 立即刷新镜像）。
- 网关应暴露引擎存活状态；引擎子进程异常退出时要自动重启（带小退避），重启期间 HTTP `/api/status` 可返回 `engineAlive:false`，WS 客户端保持连接并等待新 `session` 的完整快照。
- 引擎对 `process.on("disconnect")` 应退出，避免网关被 kill 后留下孤儿引擎。

## 4. 阶段 1/2 命令类型（写入统一 FIFO）

所有命令 `{ cmdId, type, payload, baseVersion? }`；`cmdId` 为客户端生成唯一字符串。引擎校验参数后调用原版逻辑，变更通过同步流广播。命令执行器至少包含：

| type | payload | 语义 |
|---|---|---|
| `terminal.execute` | `{ command: string }` | 原版 Terminal 输入：记录历史、打印提示行 `[hostname /cwd]> command`、调用 `Terminal.executeCommands`。不得因计时动作阻塞命令队列（调用后让原版异步动作自行完成）。若 `Terminal.action` 正在执行另一个计时动作，命令在打印/执行前被拒绝并返回 `Terminal is busy: ...`，不影响原动作。 |
| `terminal.clear` | `{}` | 原版 `Terminal.clear()` |
| `script.run` | `{ hostname, filename, args?, threads?, temporary?, preventDuplicates?, ramOverride? }` | 原版 RAM/源码校验 + RunningScript/WorkerScript 启动。`threads` 必须为 1..2^31-1 整数；`ramOverride` 为有限数且不小于原版 baseCost（按原版 `roundToTwo`）；`preventDuplicates` 按原版在创建实例后检查相同脚本与参数是否已运行，重复则不启动并返回错误。 |
| `script.kill` | `{ pid: number }` | 原版 killWorkerScriptByPid |
| `file.write` | `{ hostname, filename, content }` | 原版 BaseServer.writeToContentFile；支持脚本/文本文件；如需保存按原版 Settings.SaveGameOnFileSave 执行 |
| `file.delete` | `{ hostname, filename }` | 原版 BaseServer.removeFile |
| `file.copy` | `{ sourceHostname, sourceFilename, targetHostname, targetFilename }` | 读取源脚本/文本内容 → 目标 `writeFile` 覆盖/创建；源保留；触发目标 `fileChanged/write`；保存遵循 `Settings.SaveGameOnFileSave`；返回 `{ copied: true, overwritten }` |
| `file.move` | `{ sourceHostname, sourceFilename, targetHostname, targetFilename }` | 同 `file.copy` 前置校验（含同路径拒绝、运行中脚本拒绝），写目标后删除源并触发目标 `fileChanged/write`、源 `fileChanged/delete`；返回 `{ moved: true, overwritten }` |
| `settings.update` | `{ key, value }` 或 `{ key, path: [...], value }` | 仅允许 Settings 已有键；先在深拷贝上完成 path 遍历、对象合并与全部类型校验，通过后一次性应用到原版 Settings；失败不产生部分修改 |
| `game.import` | `{ saveBase64?: string, saveText?: string, binary?: boolean }` | 读取 gzip/文本/JSON（按实际编码）→ 与启动一致的完整校验（必需模块如 `PlayerSave`/`AllServersSave` 等可解析）→ 关闭保存门并等待在途保存 → 独占写锁下旋转快照/原子写当前档 → 回复成功并排定退出，由网关重启加载；失败返回错误、原档和后续保存能力不受影响 |
| `game.restoreSnapshot` | `{ index: 1|2|3 }` | 统一编码检测与完整校验快照 → 保存门/独占切换 → 当前档替换 → 回复后重启引擎；失败不进入屏障 |
| `game.export` | `{}` | 返回 `{ binary, saveBase64, fileName }`（可走 HTTP 专用接口） |
| `game.saveNow` | `{}` | 原版 saveGame()（手动保存）；保存失败会返回 `ok:false` 错误 |
| `game.reset` | `{}` | 将最新内存状态保留到快照 1、旧快照链后移、写 `.reset-intent` 后删除当前档并重启为新档；切换失败则返回错误并重新打开保存门 |
| `script.respond` | `{ requestId, response }` | 应答 Netscript UI 交互请求（阶段 2） |
| `action` / 其他语义命令 | 按阶段 2 扩展 | 客户端 UI 写入口迁移用；未实现类型返回 `ok:false, error:"Unknown command type: ..."`，客户端不得本地执行 |

## 5. 同步事件 DTO（`events` 数组）

事件用于一次性 UI 副作用，快照负责持久状态。至少定义：
```jsonc
{ "type": "toast", "message": "Game Saved!", "variant": "info", "duration": 2000 }
{ "type": "alert", "message": "..." }                  // 模态 AlertManager / dialogBox
{ "type": "dialog", "message": "..." }                 // dialogBoxCreate
{ "type": "offlineProgress", "timeOfflineMs": 0, "hackingIncome": 0, "hacknetProduction": 0, "reputation": 0 }
{ "type": "fileChanged", "action": "write"|"delete", "hostname": "home", "filename": "a.js" }
{ "type": "scriptLog", "pid": 1, "filename": "a.js", "server": "home", "message": "..." }
{ "type": "scriptFinished", "pid": 1 }                  // 可选
{ "type": "navigate", "page": "ScriptEditor", "context": { ... } } // 服务端 UI 路由副作用（可选）
{ "type": "interaction", "requestId": "x", "kind": "prompt"|"confirm"|"alert", "message": "...", "choices": ... } // 阶段 2
```
服务器端原始事件（SnackbarEvents/AlertEvents/dialogBoxCreate 等）要桥接到该队列；ReactNode 消息转为可读字符串（优先 string，其次提取文本/纯文本占位）。客户端通过 `mirror` 事件桥接调用原版 UI emitter（SnackbarEvents.emit、AlertEvents.emit、dialogBoxCreate 等）。

## 6. 网关对外接口

默认监听 `0.0.0.0:8000`（`PORT`/`HOST` 可覆盖）。

### 6.1 WebSocket 主同步 `/ws`
- 服务端连接后立即发送：`{ "type": "snapshot", "session": "...", "version": 1, "snapshot": {...} }`。
- 之后：`{ "type": "patch", "session": "...", "version": 2, "patches": [...], "events": [...] }`（引擎重启/整档替换时重新发 `snapshot` 消息）。
- 客户端发送命令：`{ "type": "command", "cmd": { "cmdId": "...", "type": "...", "payload": {...}, "baseVersion": 1 } }`；服务端回复 `{ "type": "ack", "cmdId": "...", "ok": true, "result": ..., "version": 2 }` 或 `{ "type":"ack","cmdId":"...","ok":false,"error":"..." }`。
- 客户端可发 `{ "type": "resync" }` 请求全量快照；`{ "type": "ping" }` → `{ "type":"pong" }`。
- 断线重连：客户端重连后重新收 snapshot；服务端不保留每客户端状态。心跳可选。
- 慢客户端保护：`wsSend` 在发送前检查 `ws.bufferedAmount`，超过阈值（默认 8MB，可用 `BITBURNER_WS_MAX_BUFFERED_BYTES` 覆盖）则主动终止/关闭该连接并跳过本条发送，避免广播使网关内存无限增长。
- 静态资源边界：对路径安全解码（拒绝非法 URI 编码、NUL、`..` 段），在 `dist/dev/web-client/` 内做词法 + realpath containment 校验，拒绝符号链接逃逸；`/api`、`/ws` 始终优先于 SPA fallback。

### 6.2 HTTP API
- `GET /api/version` → `{ ok:true, protocol:1, gameVersion:"3.0.2", session, version }`
- `GET /api/status` → `{ ok:true, engineAlive, session, version, player:{...}, servers:[...], scripts:[...], save:{...} }`（等同引擎 `getStatus` 加上网关状态）
- `GET /api/state` → `{ ok:true, session, version, snapshot }`
- `POST /api/command`（含 `/api/action` 别名）JSON `{ cmdId?, type, payload, baseVersion?, sync? }` → `{ ok, cmdId, result?, error?, session, version, snapshot? }`（`sync:true` 时附命令执行后的完整快照，供客户端同步 XHR RPC 立刻刷新镜像）
- `GET /api/save/export` → 下载官方存档文件；`Content-Disposition: attachment; filename="bitburnerSave_...json.gz"`；`?base64=1` 时返回 JSON `{ok, binary, saveBase64, fileName}`
- `POST /api/save/import` → 原始请求体（官方 .json.gz / base64 文本）或 JSON `{saveBase64, saveText, binary}`；触发导入并重启引擎，返回 `{ok, restarting:true}`
- `POST /api/save/restore` JSON `{index:1|2|3}` → 回退并重启引擎
- `GET /api/snapshots` → 快照列表
- `POST /api/query` JSON `{name, params}` → 公开按需只读查询，响应 `{ok, query, result, session, version}`（失败 `{ok:false, error}`）
- `GET /api/files?hostname=<host>` → `{ok, result:{hostname, files:[{filename, kind, size?, metadata?}]}, session, version}`
- `GET /api/file?hostname=<host>&filename=<path>` → `{ok, result:{filename, kind, size, metadata, content}, session, version}`
- `GET /api/definitions` → 纯文本 `NetscriptDefinitions.d.ts`
- `GET /api/domains/<domain>` → `{ok, session, version, domain:{name, data}}`（未知域 404）
- 静态资源：`/` → `dist/dev/web-client/index.html`；`/dist/...` → `dist/dev/web-client/dist/...`；spa 回退到 index.html（不得吞掉 `/api`、`/ws`）。

### 6.3 公开投影与按需查询

公开快照投影（所有广播/HTTP 快照出口统一应用）：
- 暗网 `password` 永不出现，只提供派生 `passwordLength`/`passwordFormat`；不可见暗网节点（按玩家已拥有节点深度 + 可见边距）中和隐藏，未认证暗网节点的文件/缓存/合约/消息/程序不出现。
- 股票市场隐藏二阶预测字段永不出现；未拥有 4S data 时 `b`/`mv`/`otlkMag` 置为中性值（`false`/`0`/`0`）。
- 合约题目 `state` 不进入广播快照（快照中仅保留 `fn` 与 `state: null`），仅可通过按需查询 `contract.inspect` 读取。
- 官方存档导出/导入/回退/备份接口（`/api/save/export`、`game.export`、`/api/save/import`、`/api/save/restore`、`/api/snapshots`）不受投影限制：整档导出保留完整游戏状态，属玩家备份能力。

`POST /api/query` 请求体 `{name, params}`，响应 `{ok:true, query:name, result, session, version}`；查询只读、不进入命令 FIFO、不改变状态，沿用游戏 UI/NS 可见性与权限校验：
- `file.list {hostname}` → `{hostname, files:[{filename, kind, size?, metadata?}]}`；`kind` ∈ `script`/`text`/`contract`/`message`/`program`/`cache`
- `file.read {hostname, filename}` → `{filename, kind, size, metadata, content}`
- `file.stat {hostname, filename}` → `{filename, kind, size?, metadata?}`
- `script.calculateRam {hostname, filename}` → `{hostname, filename, ramUsage}`
- `contract.inspect {hostname, filename}` → `{hostname, filename, type, data, description, difficulty, tries, maxTries}`
- `darknet.serverDetails {hostname}` → 可见暗网节点公开字段（`modelId`、`staticPasswordHint`、`passwordHintData`、`passwordLength`、`passwordFormat`、`requiredCharismaSkill`、`difficulty`、`depth`、`blockedRam`、`logTrafficInterval`、`isStationary`、`hasAdminRights`），不含原始密码
- `definitions.get {}` → `{definitions}`（`NetscriptDefinitions.d.ts` 文本）

其它只读 HTTP 接口：
- `GET /api/files?hostname=<host>`（`server` 为兼容别名）等价 `file.list`；响应 `{ok, result, session, version}`
- `GET /api/file?hostname=<host>&filename=<path>`（`server`/`file` 为兼容别名）等价 `file.read`；响应 `{ok, result, session, version}`
- `GET /api/definitions` 等价 `definitions.get` 的文本正文，`Content-Type: text/plain; charset=utf-8`
- `GET /api/domains/<domain>` 返回公开投影后快照指定分段：`{ok, session, version, domain:{name, data}}`；支持 `core`（`protocol`/`gameVersion`/`serverTime`/`meta`/`runtime`/`tutorial`）、`player`、`servers`、`companies`、`factions`、`aliases`、`globalAliases`、`stockMarket`/`market`、`settings`、`gangs`、`staneksGift`、`go`、`darknet`、`infiltrations`、`terminal`、`tutorial`、`activeScripts`/`scripts`、`runtime`、`meta`

## 7. 客户端启动与命令层

- `LoadingScreen` 不再 `initSwc + db.load + Engine.load`；改为建立 `/ws` 连接 → 收全量快照 → `mirror` 纯数据 hydration → 挂载 `GameRoot`。加载期间保留原版 Loading 样式；断线显示重连提示但保留最后镜像。
- 客户端不导入/不启动 `engine` 循环、不启动 Netscript、不访问 IndexedDB（`db.ts` 不调用 `db.load/save/deleteGame`）；Remote API/远程文件连接（`RemoteFileAPI`、Options 远程 API 页）已移除，客户端只通过 `/ws` 与服务端 HTTP API 交互；简体中文为源码原生翻译（`index.html` 不再加载 `bitburner-zh-cn.user.js` 动态注入脚本；原 `zh` 静态目录已移除）。
- 客户端收到的快照/补丁是服务端公开投影结果（规则见 6.3）；隐藏字段不进入镜像，按需读取使用 `/api/query`、`/api/files`、`/api/file`、`/api/domains/<domain>` 等只读接口。
- 镜像 hydration 后发 `GameCycleEvents.emit()`；`useRerender`/`useCycleRerender` 保证收到服务端版本更新时重渲染。初次挂载后 `UIEventEmitter.emit(MainUILoaded)`（如原版组件确实订阅）。
- 写操作：客户端发 `cmd`，不先改本地镜像（除纯 UI 状态如输入框/弹窗开关/路由）。对原版事件回调必须同步返回结果的关键写入口，使用同步 XHR `POST /api/command` 带 `sync:true`，把返回快照立即灌入镜像后再返回（例如文件保存、脚本运行、设置更新、通用领域 helper RPC）。同一 UI 动作的多步写操作应在服务端一次命令完成或按序发送；不得在客户端执行游戏写逻辑。
- 终端/编辑器审计约定：终端提交命令仅在服务端 ACK 成功且输入未被继续修改时清空，失败保留输入并提示错误；`Terminal.executeCommands` 只清理/取消本次调用自己的 action。`OpenScript.serverCode` 为服务端基线；编辑器在挂载、`GameCycleEvents`（快照/补丁/重连）和 `EditorEvents` 时核对服务端文件：无本地草稿自动刷新，有草稿保留并提示冲突，服务端删除关闭干净标签或给草稿标记 `deletedOnServer`。`hydrate` 在快照前后比较服务器文件差异并发 `EditorEvents`（覆盖终端 `cp`/`mv`/`rm` 等绕过 `fileChanged` 的写入）；RawOutput HTML 在引擎视图与客户端 hydration 都经白名单 `sanitizeHtml` 净化（禁止脚本/事件处理器/危险 URL/任意 CSS）。
- 阶段 1 必迁：Terminal 输入/clear、脚本文件保存/删除、脚本运行/停止、Settings 所有直接赋值、导入/导出/重置/快照回退、新档结束教程。
- 阶段 2 按 UI 清单继续迁移全部玩法写入口；未迁移模块保持只读/禁用（禁止本地写），完成后移除本地写路径。
