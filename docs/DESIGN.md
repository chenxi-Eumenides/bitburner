# Bitburner 服务端单引擎 · 设计方案

状态：设计已确认，待实施。

源码基线：Bitburner `v3.0.2`（commit `5b36fe2`），位于 `source/`。下文行号均以该版本为准。

## 1. 目标

把 Bitburner 做成一个由服务端持有一切、浏览器原生显示的持续运行游戏：

- 服务端只有一个游戏实例（单引擎进程），持续运行游戏循环和 Netscript，不依赖浏览器在线。
- 一个实例绑定唯一一份服务端存档；存档、进度、实例都在服务端。
- 用户浏览器打开原生原版页面直接游玩；自己的自动化代理也直接连服务端引擎。
- 无账号、登录、房间、权限：谁打开页面都可以直接读取和操作。
- 游戏内行为与原版一致：界面、玩法、数值、脚本 API、存档格式、中文显示都不改。
- 多客户端可以同时打开；读取状态同步共享、互不干扰；写操作通过服务端顺序执行并同步到所有客户端。
- 同步规则不追求严格：后写覆盖先写，冲突用口头约定避免，不加锁。

## 2. 非目标（明确不做）

- 不做多实例、多房间、多存档、账号注册、权限体系、控制权抢占、操作锁。
- 不保留常驻无头 Chromium + 画面流作为主访问方式（旧方案已移除）。
- 不在浏览器本地跑引擎循环或 Netscript；不使用浏览器 IndexedDB 作为权威存档。
- 不引入严格并发控制或状态冲突自动合并。

## 3. 总体结构

```
浏览器 A（原版 React UI，镜像状态）
浏览器 B（原版 React UI，镜像状态） ─┐
其他浏览器/手机                  ├─ WS/HTTP → 服务端网关（单实例，命令队列）
代理（HTTP/WS API）─────────────┘                │
                                        服务端游戏引擎（Node）
                                    原版游戏模块 + 引擎循环 + Netscript
                                                 │
                                        服务端存档（当前档 + 3 份快照）
```

运行形态：一个 Node 服务进程承载网关、引擎与存档（或网关/引擎同机分进程，逻辑上单实例），单端口对外提供页面、静态资源和 WebSocket；代理另有本机/直连 HTTP/WS 接口。

## 4. 服务端引擎

1. 复用原版游戏模块与 `Engine.updateGame` 循环（周期 `CONSTANTS.MilliPerCycle = 200ms`，`src/Constants.ts:18`、`src/engine.tsx:412/427/438`）。
2. 移除浏览器依赖：
   - `src/db.ts`（`load`/`save`/`deleteGame`，141 行，全部 IndexedDB）替换为服务端存档模块。
   - `window.setTimeout` 改 Node 定时器；`ReactDOM.unstable_batchedUpdates`、React 元素/JSX 弹窗、Toast、音效等改为输出事件（`src/engine.tsx:34/355/432/438`）。
   - 与界面输出有关的调用（Snackbar、弹窗、日志框、终端 UI、路由提示）改为事件总线输出，由客户端渲染。
3. Netscript 运行在服务端：
   - 编译/执行从 `Blob URL + 动态 import`（`src/NetscriptJSEvaluator.ts:16/43/204`）改为 Node 可用的加载方式（如 `vm`/`data:` URL + 动态 import）。
   - 复用原版 `NetscriptWorker.ts`、`WorkerScript.ts`、`killWorkerScript.ts` 逻辑；脚本计时、报错、运行脚本列表都在服务端。
   - 与界面交互的 ns API（`ns.ui`、`alert`、`prompt`、确认框、开日志框、终端输出等，`src/NetscriptFunctions/UserInterface.tsx:41/126/262`）改为“交互请求”发给客户端，客户端回传结果；无客户端在线时按原版默认/超时行为处理，不阻塞引擎。
4. 引擎与 UI 的耦合（当前离线提示 JSX、周期事件批处理等）拆到事件层；游戏逻辑本身不改。
5. 所有写操作进入同一个服务端命令队列，单线程事件循环按到达顺序执行，天然串行、无锁。

## 5. 状态同步与客户端

### 5.1 同步协议

- 客户端连接后先收到全量“视图快照”（带单调递增版本号 `version`）。
- 之后服务端在引擎周期或状态变更时节流广播增量 patch 与事件（带版本号）。
- 客户端只应用比自己更新的版本；重连或版本落后时拉全量快照。
- 读取全部在本地镜像完成，不逐次向服务端请求，多客户端读取互不干扰。
- 协议独立于官方存档格式；**存档 JSON 只用于持久化、恢复和导入导出，不作实时状态通道**（`src/SaveObject.ts:477/482/542` 的 `loadGame` 会替换全局状态并可能弹 UI 提示；`src/engine.tsx:239/354` 的 `Engine.load` 还会继续启动引擎、结算离线进度、恢复脚本）。

### 5.2 客户端（浏览器原生原版 UI）

- 原版 React 页面、组件、路由、样式保留；简体中文采用源码原生翻译（直接写入 `source/`，页面不再加载 `zh/` 油猴脚本）。
- 启动流程改为：连接服务端 → 应用全量快照 → 挂载原版 UI；不再读 IndexedDB、不初始化本地引擎/脚本（原流程见 `src/ui/LoadingScreen.tsx:37/50`）。
- 客户端保留原版全局对象作为镜像容器；把服务端快照/增量写入这些对象；视图状态（Player、服务器、文件、终端、设置等）由镜像驱动。
- 原版组件本来就基于全局对象 + 事件/钩子重渲染（`src/ui/React/hooks.ts:7` 的 `useCycleRerender` 订阅 `GameCycleEvents`，`hooks.ts:24` 的 `useRerender` 轮询）；客户端增加“服务端状态版本”事件，更新镜像后触发同样的重渲染。
- 纯界面状态留在各客户端本地，不同步：当前页面路由、弹窗开合、输入框草稿、编辑器未保存内容、本地布局等。
- 快照/反序列化走拆出的“纯数据应用”路径，复用原版序列化结构，但不触发页面刷新、兼容性弹窗、脚本启动等副作用。

### 5.3 同步内容范围

- 同步：所有游戏状态（玩家、服务器与文件、脚本运行态、终端输出与历史、设置、公司/派系/黑市/赌场等全部玩法模块）。
- 广播事件：Toast、提示弹窗、终端输出、脚本日志/报错、文件变更、设置变更、导入导出结果。
- 交互请求：需要用户确认/输入的脚本 UI，定向发给客户端（可广播给所有端，由最先应答者返回）。

## 6. 写命令层（最大改造项）

源码事实：原版 UI 没有统一 action/dispatch 层。按钮回调直接调用游戏对象方法、模块函数或改全局对象（例如 `src/ui/GameRoot.tsx:194/221` 路由切页时调用 `Player.gotoLocation`、`stopFocusing`；`src/ui/ActiveScripts/ActiveScriptsPage.tsx:30` 直接改 `Settings`；`src/ScriptEditor/ui/utils.ts:82` 直接写服务器文件）。已有事件总线（`SnackbarEvents`、`GameCycleEvents`、`UIEventEmitter`、`LogBoxEvents`）只做通知/刷新，不是命令层。直接赋值搜索命中约 6 个文件/9 行，只是下限；还需覆盖所有方法调用与领域操作。

设计：

1. 新增命令协议：`{cmdId, type, payload, baseVersion?}`；服务端有对应命令执行器（校验 → 调用原版逻辑 → 产生状态变化/事件 → 广播）。
2. 客户端所有写操作统一改为发命令，不再本地改状态；收到服务器广播的变更后更新镜像。原版交互形态不变，局域网延迟为毫秒级。
3. 覆盖范围：各玩法页面按钮/表单、终端命令输入、设置修改、脚本起停、文件保存/删除、导入/重置存档、以及路由切换等会改游戏状态的副作用。
4. 按模块灰度迁移：已迁移模块可写；未迁移模块先只读/禁用，避免本地执行造成状态分叉；全部迁移完成后移除旧本地写路径。
5. 迁入命令层的入口尽量与原版函数一一对应，保留原版校验与报错语义。

候选集中入口（可复用）：终端 `Terminal.executeCommands/executeCommand`（`src/Terminal/Terminal.ts:288/334`）；文件写入 `BaseServer.writeToContentFile` 等（`src/Server/BaseServer.ts:256/273/288`）。

## 7. 多客户端同时操作

| 场景 | 规则 |
|---|---|
| 读取 | 所有客户端共享同一版本序列的镜像，直接本地读取；自动追到最新版本 |
| 写入 | 客户端发命令 → 服务端队列按到达顺序执行 → 状态变化广播给所有客户端 |
| 同时点同一操作 | 服务端逐条按原版逻辑执行（类似原版连点，可能成功或失败） |
| 同时改文件/设置 | 以最后保存为准；保存后广播变更，其他端刷新或提示 |
| 冲突 | 不严格：后写覆盖先写，服务端状态为最终事实；不加锁、不排他；可选对基于旧版本的文件保存给“已更新”提醒 |
| 断线/刷新 | 重连拉全量快照；服务端不受影响，游戏继续运行 |
| 代理与界面同时操作 | 同一命令队列、同一状态，同样按序执行 |

服务端单线程串行执行是同步正确性的核心保证；不需要分布式协议或锁。

## 8. 存档与恢复

1. 服务端唯一权威存档，沿用官方存档格式（`getSaveData`，`src/SaveObject.ts:168`；可导出、可在原版导入）。
2. 实时落盘：原版每次 `saveGame`（`src/SaveObject.ts:196`）直接写服务端文件（临时文件 + 原子重命名）。
3. 自动保留最近 3 份快照（当前档之外），用于坏档/误操作回退；支持手动导出。
4. 启动/重启从当前存档加载；停机期间按原版“加载存档计算离线收益”规则结算（原版逻辑保留）。无存档则开新游戏。
5. 守护：引擎崩溃/机器重启后自动拉起，加载最近成功写入的存档，最多丢失最后保存点之后的进度。
6. 导入存档：先快照旧档，再替换当前档并广播全量刷新给所有客户端。
7. 初始迁移：现有 `data/legacy-import/bitburner-save-v3.0.2.json.gz` 作为服务端初始存档导入验证（已确认可解析：金钱、hacking 等级、服务器数量完整）。

## 9. 代理接口

- 原版 Remote API 语义由服务端引擎直接提供：文件读写、运行/停止脚本、查询状态、获取/导入存档等，不再依赖无头浏览器。
- 另提供轻量 HTTP/WS 接口：读取当前状态快照、提交命令（等同界面操作）、导出存档、查询版本。
- 代理与浏览器操作共用同一命令队列和状态；代理读取不干扰界面。

## 10. 源码关键事实（改造依据）

| 主题 | 事实 | 位置 |
|---|---|---|
| 状态架构 | 无 Redux/统一 store；全局单例对象 + 组件局部 state | 多模块 |
| UI 刷新 | `useCycleRerender` 订阅周期事件；`useRerender` 定时器；领域事件/手动 rerender | `src/ui/React/hooks.ts:7/24` |
| 引擎循环 | 200ms `updateGame`，`window.setTimeout` 递归 | `src/engine.tsx:412/427/438` |
| 引擎 UI 耦合 | 导入 React/ReactDOM/Toast/Alert；离线提示 JSX；周期批处理 | `src/engine.tsx:34/355/432` |
| 存档 | `db.ts` 全部 IndexedDB；`SaveObject` 负责序列化/导入导出/加载 | `src/db.ts`、`src/SaveObject.ts:168/196/477` |
| 启动 | `LoadingScreen` 读 IndexedDB → 初始化 SWC → `Engine.load` → 挂载 UI | `src/ui/LoadingScreen.tsx:37/50` |
| Netscript | 非 Web Worker，AST 转译后 Blob URL 动态 import 直接执行 | `src/NetscriptJSEvaluator.ts:16/43/204`、`src/NetscriptWorker.ts:46/53` |
| ns UI API | 操作 LogBoxEvents、读 `window`、调用 Router | `src/NetscriptFunctions/UserInterface.tsx:41/126/262` |
| 文件/终端 | 文件在各 `BaseServer.scripts/textFiles`；终端逐条调用命令执行器 | `src/Server/BaseServer.ts:256/273`、`src/Terminal/Terminal.ts:288/334` |
| 现有多人能力 | 无多人/账号/服务端模块；Remote API 是游戏内客户端 | `src/RemoteFileAPI/Remote.ts:18` |

## 11. 实施阶段

### 阶段 0：引擎无头化（风险最高，先验证）
- Node 加载原版游戏模块，跑通 `updateGame` 循环与状态推进。
- `db.ts` 替换为服务端存档；实时写入当前档 + 3 份快照；加载时结算离线收益。
- Netscript 在 Node 中编译运行；脚本定时、日志、报错走事件通道占位。
- 守护与崩溃恢复。
- 产出：不接界面也能通过脚本/接口让游戏持续运行、存档、重启恢复。

### 阶段 1：同步协议 + 最小客户端
- 定义全量视图快照、增量 patch、事件、命令的消息格式与版本机制；网关 WS 服务。
- 客户端启动改为连接服务端 + 镜像渲染；提供状态版本重渲染钩子。
- 先迁移核心写命令：终端输入、脚本文件读写、脚本起停、设置、导入导出、脚本交互请求。
- 产出：两个浏览器能同时看到同一游戏状态并操作核心功能。

### 阶段 2：UI 写入口全量迁移
- 按玩法模块把各页面操作入口接入命令层；未迁移模块先只读/禁用。
- 弹窗/Toast/脚本交互应答、文件编辑器多端同步（保存广播、冲突提示）。
- 清理旧本地写路径与旧无头浏览器/画面流残留。
- 产出：全玩法可由原生页面操作，多端状态一致。

### 阶段 3：代理接口、收尾与验收
- 服务端 Remote API 兼容 + 轻量 HTTP/WS 接口。
- 断线重连、多端并发实测、增量节流与性能优化。
- 旧存档迁移、导入导出校验、文档更新。

## 12. 验收标准

1. 不打开任何浏览器：引擎持续运行，Netscript 脚本与进度推进；打开页面直接看到最新进度并可操作原版界面。
2. 两个浏览器/标签页同时在线：任一端的购买、运行脚本、改设置、保存文件，另一端立即同步；同时操作按顺序生效，不产生分叉。
3. 刷新、断网重连后与服务端一致；代理与界面同时操作同一状态。
4. 杀引擎/重启服务/整机重启：自动恢复，离线收益按原版结算，最多回退到最后保存点，3 份快照可回退。
5. 导出存档能在原版 Bitburner 导入继续玩；旧存档迁移后进度不丢。
6. 中文界面、玩法数值、存档格式、脚本 API 与原版一致。

## 13. 默认细节与风险

默认细节：
- 状态同步以全量快照兜底、增量/事件做即时刷新；广播节流与增量粒度在阶段 1 按实测确定。
- 需要客户端应答的脚本交互无客户端在线时按原版默认值处理，不阻塞引擎。
- 交互请求可广播给所有客户端，最先应答者生效。

风险：
- UI 写入口分散，全量迁移面大；按模块灰度推进，未迁移模块只读，避免分叉。
- 引擎与 React/UI 耦合需逐点拆分；阶段 0 先暴露全部耦合点。
- Netscript 执行环境从浏览器换 Node 有兼容细节（Blob/import、依赖 window 的 API）；阶段 0 优先验证。
- 浏览器端状态镜像需要按模块拆出纯数据反序列化，避免 `loadGame` 副作用。

## 14. 当前工作区结构

```
bitburner/
├── README.md              # 项目说明与文档索引
├── docs/                  # 全部项目文档（DESIGN/DEVELOPMENT/NOTES/API/PROTOCOL/PLAY_GUIDE/AUDIT）
├── server/                # 网关 + engine-host + lib/（webdav/ 子模块、file-auth 等）
├── tools/                 # 构建/服务脚本、game-files CLI、lib/cdp.mjs
│   └── tests/             # verify-*/test-* 验收与审计回归脚本
├── source/                # Bitburner v3.0.2 源码（由根仓库统一跟踪）+ 修改
│   ├── src/headless/      # 服务端引擎适配（含 save-gate/save-validation、actions/ 领域文件）
│   ├── src/mirror/        # 客户端镜像（含 sanitizeHtml）
│   ├── node_modules/      # 本地依赖（忽略）
│   └── server-build/      # 生成物（忽略）
├── web-client/            # 客户端生成物（忽略）
├── data/
│   ├── legacy-import/     # 旧存档（迁移输入，提交）
│   ├── runtime/           # 运行态（忽略）
│   └── workspace/         # 非服务器工作区（忽略）
├── artifacts/             # 验证证据、导出存档、源码 patch（test-results 忽略）
├── zh/                    # 旧版社区油猴汉化资源（保留不加载；原生中文在 source/）
└── .gitignore
```

## 15. 实现落地与验收记录（2026-12-17）

阶段 0→1→2→3 已全部实施并经真实引擎/网关/Chromium 浏览器验证。实现细节以 `PROTOCOL.md` 为准，本节记录落地形态与已知边界。

### 15.1 落地架构

- 网关/守护：`server/index.mjs`（HTTP + WS + 静态页面 + 引擎子进程守护 + 首启 legacy 存档种子）；引擎：`server/engine-host.mjs` 加载 `source/server-build/server.js`。两者通过 Node IPC 通信，网关不直接改游戏状态，所有写命令进入引擎 FIFO 队列。
- 视图同步：`source/src/headless/view.ts` 生成独立视图 DTO（`modules/terminal/tutorial/activeScripts/runtime/meta`，不是官方 SaveData 封装）；`sync.ts` 生成 JSON Patch 子集；客户端 `source/src/mirror/*` 只读镜像、纯数据 hydration、版本重渲染。客户端不调用 `Engine.load/start/loadGame/loadAllRunningScripts/startWorkerScript`，不读写 IndexedDB 存档。
- 存档：`source/src/headless/db.ts` 原子写入官方 SaveData；当前档 `<dataDir>/bitburnerSave.json.gz`（也兼容文本 `.json` 读取），最近 3 份 `snapshots/bitburnerSave.{1,2,3}.json.gz`；写锁串行化检查点/命令保存。审计修复后采用“先写临时新档+fsync → 从旧 current 复制/链接生成快照并轮转 → 原子 rename 替换 current → 目录 fsync”的流程，失败保留旧 current 并向上抛错；`save-validation.ts` 为启动/导入/快照恢复提供统一完整校验；`save-gate.ts` 在 import/restore/reset 成功后关闭保存门并阻止旧引擎 checkpoint/自动保存/SIGTERM final save，失败则重新打开。reset 先写 `.reset-intent` 标记再删除 current，新引擎识别标记开新档；current 缺失且无 reset 标记时自动恢复最近有效快照。首启通过 `.legacy-seed-done` 标记导入 `data/legacy-import/bitburner-save-v3.0.2.json.gz`（只读，不修改源文件）。
- 命令层：核心命令（terminal/script/file/settings/import/export/restore/reset/remoteApi 等）之外，阶段 2 新增白名单 `action` 命令注册表 `source/src/headless/actions/*.ts`，按领域分文件合并（`helpers` + `world`/`faction`/`trading`/`script`/`corp`/`gang`/`bladeburner`/`sleeve`/`go`/`stanek`），未知/重复 action 拒绝。UI helper 在 `IS_CLIENT` 分支通过 `source/src/mirror/actions.ts` 发送可序列化参数；客户端同步 XHR 命令立即回灌服务端快照并返回原版结果语义。审计修复后：`settings.update` 先整体校验再应用；`script.run` 校验 threads 正整数/上界、ramOverride 下限与 `preventDuplicates`；`terminal.execute` 在已有计时动作时返回 busy 错误而不取消原任务。
- 路由与事件：服务端 `Router.toPage` 发 `navigate` 事件；网关按命令来源 WS 连接 id 定向投递，路由仍是各客户端本地状态（`nano` 只打开发起端编辑器）。Toast/Alert/Dialog/Offline/FileChanged/ScriptLog 经事件流广播；`PromptEvent` 经 `interaction` + `script.respond` 往返，无客户端 10 秒后按原版默认值放行。
- 编辑器多端同步：`OpenScript.serverCode` 记录服务端基准；另一客户端保存触发 `fileChanged` 后，无本地草稿的已打开文件自动刷新 Monaco；有本地未保存草稿时保留并提示冲突，保存后按“后写覆盖”处理。
- 中文界面：采用源码原生简体中文翻译（合并 PR #3068 原生源码翻译、补全残留界面文案、翻译 63 个游戏内非 changelog 文档、页面标签经 `Sidebar/ui/PageLabels.ts` 原生渲染）；`source/src/index.html` 不再加载 `zh/` 动态注入脚本，旧 `zh/` 资源仅保留磁盘；真实 Chromium DOM 验证侧边栏/设置/终端/地点等中文标签。
- 默认网络端口：统一使用 `8000`（页面、`/ws`、`/api/*`、`/remote-api` 同端口）；独立 `REMOTE_API_PORT` 默认关闭（`0`）。
- 配置文件：项目根目录 `config.json`（缺失自动生成；默认值 < config.json < 环境变量），集中配置端口/数据目录/文件服务器/工作区/旧档导入等；`tools/bitburner.sh` 同步读取其 `port`/`dataDir`。
- 可选外部文件服务器：`fileServer.enabled`（或环境变量 `BITBURNER_FILE_SERVER=1`）启用同端口 WebDAV `/dav/`（根目录只读，按游戏状态动态提供已 root 服务器文件夹，文件夹内可写、路径与游戏文件 1:1；另含非服务器 `workspace/` 映射宿主 `data/workspace`，任意文件跨游戏重置保留）和 REST `/files`，默认关闭无令牌；写入仍进入引擎 FIFO 队列，不引入第二份状态。`tools/game-files.mjs` 提供 `ls/get/put/rm` CLI。审计修复后 WebDAV 拆分为 `server/lib/webdav/{index,game-tree,workspace,shared}.mjs`；工作区路径逐组件拒绝符号链接与越界，MOVE/COPY 拒绝同路径/目录到自身子路径、写作失败不丢源/旧目标，锁定表按超时清理；静态资源校验 realpath containment；`file-auth.mjs` 共享 `/files` 与 `/dav` 令牌鉴权；WS 慢客户端发送积压超阈值（默认 8MB）被断开。终端 RawOutput HTML 在引擎与客户端 hydration 均经 `sanitizeHtml` 白名单净化。接口文档见 `docs/API.md`，新手指南见 `docs/PLAY_GUIDE.md`。

### 15.2 与原始设计的偏差/边界

1. **Infiltration 实时小游戏未迁移到镜像命令层**：客户端 `InfiltrationRoot`/`Infiltration` 禁止本地状态写并显示只读提示；普通 `Player.initInfiltration` 入口走服务端 action，但完整实时键盘小游戏交互未实现。
2. **DevMenu**：`DevMenu/ui/*` 在客户端统一只读禁用（不开放任意状态改写）；`DevMenuRoot` 的进入副作用经 `world.giveExploit` action 走服务端。
3. **终端本地文件类命令**：`nano`/`vim` 已通过定向 `navigate` 打开客户端编辑器；`download`/`upload` 等依赖浏览器下载/文件选择器的服务器终端命令未做专门文件传输往返，属已知限制。
4. **CodingContract UI 交互**：合约弹窗/答题提交仍依赖原版事件，未建立完整 `CodingContractEventEmitter` 客户端应答往返；服务端脚本 API 其余保持原版。
5. **ns.tail/LogBox 控制类 API**：`tail` 日志数据随快照同步可见于 ActiveScripts/日志；跨端主动开/关/移动日志窗事件未做定向往返。
6. **浏览器设置页嵌套对象**：Settings 顶层读写全部经 Proxy/命令；个别嵌套对象已在 UI 中改为整对象替换（如 EditorTheme/KeyBindings）；若未来新增 `Settings.nested.x =` 写法需按整对象更新或补命令。
7. **终端输出性能**：仓库 500 条输出达上限触发头部截断时同步为整组 patch（几十 KB 级瞬时）；250ms 节流下已实测可用，未再做窗口化增量优化。
8. 网关引擎缓存不做增量回放：新连接/重同步总是向引擎请求最新完整快照（避免版本号与陈旧快照错配），高并发新连接由 `ensureSnapshot` 请求合并。

### 15.3 验证结果

- `tsc --noEmit`：0 错误（`source` 全量）。
- `tools/tests/verify-phase0.mjs`：26/26。
- `tools/tests/verify-phase1-engine.mjs`：93/93（真实 fork IPC，含视图快照/增量事件/命令/导入导出/快照回退/崩溃恢复/离线收益）。
- `tools/tests/verify-gateway.mjs`：58/58（真实 engine-host，含 WS 快照/补丁/并发 FIFO/导入导出/Remote API/杀引擎自动重启）。
- `tools/tests/verify-client-static.mjs`：40/40（构建产物、原生中文化检查、客户端无本地引擎/存档/IndexedDB 违禁调用；支持 `BITBURNER_WEB_CLIENT_DIR` 指向临时构建）。
- `tools/tests/test-ws-clients.mjs`：24/24（双 WS 客户端镜像同步/命令/文件）。
- `tools/tests/verify-browser.mjs`：9/9（真实 Chromium 双页：原生中文界面且无动态注入脚本/浮层、终端广播、设置双向同步、nano 路由本地化、编辑器保存与自动刷新），截图在 `artifacts/`。
- `tools/tests/verify-audit-core.mjs`：48/48（审计回归：gzip/文本导入、损坏/缺失档恢复、轮转失败、import/reset 后重启屏障、settings 原子、script.run 校验、busy terminal）。
- `tools/tests/verify-webdav.mjs`：104/104（隔离开关/令牌、WebDAV 全方法、workspace/游戏 MOVE/COPY 保护与回滚、symlink 逃逸、静态边界、慢 WS）；`verify-ws-slow.mjs` 单元检查通过。
- 代码审计与结构整理详见 [`AUDIT.md`](./AUDIT.md)。
- 其他人工/脚本实测：UI 购买云服务器并同步（`artifacts/ui-purchase-a.png`/`ui-purchase-b.png`）、离线重启（`offlineProgress` 结算日志）、杀引擎 SIGKILL 自动重启后 UI 继续操作并恢复购机/文件/脚本、HTTP 导出官方 SaveData（gzip `1f8b`, `BitburnerSaveObject`）并回导成功、3 份快照回退成功、Remote API `/remote-api` 文件读写删成功、`ns.prompt` 弹窗应答成功（`artifacts/ui-prompt.png`）。
