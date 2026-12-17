# 当前工作区状态（2026-12-18 更新）

2026-12-18 滚动稳定性修复：`TerminalRoot` 改为仅在用户位于底部时自动跟随新输出（`useLayoutEffect` + `onScroll`，距底阈值 24px）；`DocumentationRoot` 与 `DocumentationPopUp` 的回顶 effect 仅在 `history.page` / `path` 变化时执行，避免父级 `GameRoot` 随 250ms 镜像 patch 重渲染时重置滚动。仅重建并替换 `web-client/` 静态产物（网关即时读盘生效），未修改/重启运行中服务、配置或 `data/runtime`；最近观察到的运行实例为 pid `3006478`，监听 `0.0.0.0:9990`（`config.json` 仍 `port=9990`、`fileServer.enabled=true`）。

2026-12-18 缓存更新修复：刷新后仍复现旧滚动问题是浏览器继续命中旧 `main.bundle.js`——网关对 `/dist/*` 返回 `Cache-Control: public, max-age=3600`，而 webpack 产物文件名固定为 `main.bundle.js`/`vendor.bundle.js`。`tools/build-client.sh` 现在在 `index.html` 的脚本引用上追加构建哈希 `?v=<12位sha256>`（`index.html` 本身 `no-cache`），正常刷新即请求新 URL；当前线上首页已输出带版本查询的脚本引用。已重新部署 `web-client/` 并按约定重启服务。

2026-12-18 全站滚动审计：逐个检查了所有 `scrollTo`/`scrollTop`/`scrollIntoView` 调用点与无依赖 `useEffect`，并在隔离实例上用真实 Chromium 遍历侧栏页面、设置各标签页、派系页与主题浏览器。除已修复的终端/文档外，发现并修复：
- 主题浏览器：原 `useEffect` 无依赖，每次镜像重渲染都会把窗口滚回 `previousScrollY`；改为显式 `scrollRestoreToken`，仅在主题切换/撤销、截图预览打开/关闭后恢复滚动。
- Bladeburner 控制台：日志原先按 `entries.length` 变化强制滚底；改为与终端一致的“仅在底部时跟随新输出”，上滚阅读不被新日志打断。
其余页面/弹窗滚动位置在镜像 patch 下保持稳定（`verify-scroll-browser.mjs` 已扩展到 8/8，覆盖主题浏览器滚动与预览关闭）。

2026-12-18 终端命令提交跳转：终端输入非空命令按回车时发出 `TerminalScrollToBottomEvents`，`TerminalRoot` 立即滚动到最新输出并恢复“粘底跟随”，即使提交前处于上滚查看历史状态；命令结果返回后的新输出继续保持在底部。

2026-12-18 双栏文件管理器：侧栏“黑客”分组新增“文件管理器”（位于“终端”与“脚本编辑器”之间，`SimplePage.FileManager = "File Manager"`，原生中文标签“文件管理器”）。左右面板各自维护服务器列表/当前服务器/目录/面包屑路径，宽屏两列、窄屏（`md` 断点以下）上下堆叠；默认列出拥有管理员权限且非 `darkweb` 的服务器，点击进入根目录、点击文件夹继续进入。显示服务器全部文件类型（脚本/文本/程序/合约/消息/暗网缓存）；可编辑脚本/文本文件点击按 `nano` 语义进入脚本编辑器（携带 hostname/路径）。新建对话框允许 `/` 相对路径隐式生成目录、必须带合法脚本/文本扩展名（无扩展名拒绝）、不允许单独新建空文件夹；删除有确认且只操作文件，目录内最后一个文件删除后目录自然消失。跨栏拖拽只作用于可编辑脚本/文本文件，**只允许投放到另一面板当前目录区域**，所有文件/文件夹条目行带 `data-file-manager-item` 不接收 drop；同服务器调用 `file.move`（移动）、不同服务器调用 `file.copy`（复制），目标同路径忽略、目标已存在先确认覆盖。服务端新增 FIFO 命令 `file.copy`/`file.move`（校验、运行中脚本拒绝、`fileChanged` 广播、可选保存）。交付前已重建 `source/server-build/` 与 `web-client/` 并按约定重启游戏。

阶段 0→1→2→3 已实现并实测；玩家代理与教程代理均已实际游玩。之后完成了改动代码审计、问题修复、代码/目录结构整理、项目清理与单根 Git 仓库提交。当前磁盘上的本地 `config.json` 为 `port=9990`、`fileServer.enabled=true`（运行时本地配置，已忽略不提交），已有服务进程 **pid 2912164** 监听 `0.0.0.0:9990`；本次中文化未停止、重启或修改该运行进程及其 `data/runtime`。正式 `web-client/` 与 `source/server-build/` 已重新构建为最新原生简体中文代码（`web-client/index.html` 不再加载 `/zh` 动态注入脚本）：网关静态服务即时读取到新的 `web-client/`，服务端引擎/网关新构建在下次人工重启（`tools/bitburner.sh restart`）后生效。当前 runtime 仍是全新新档状态，已完成 `PLAY_GUIDE.md` 阶段 0+1（`first-hack.js` 3 线程，PID 1）。

## 当前运行实例

- 启动/管理：`tools/bitburner.sh start|status|restart|stop`（默认读 `config.json` 的 `port`/`dataDir`）。
- 本地配置：`config.json`（缺失自动生成；**已加入 `.gitignore` 不提交**）：新生成默认值为 `port=8000`、`host=0.0.0.0`、`dataDir=data/runtime`、`remoteApiPort=0`（关闭独立端口，`/remote-api` 同主端口）、`noLegacyImport=false`、`fileServer.enabled=false`、`fileServer.token=""`、`fileServer.workspaceDir=data/workspace`；当前本地文件被改为 `port=9990`、`fileServer.enabled=true`（未提交）。
- 网络监听：当前实例监听 `0.0.0.0:9990`（`/dav` `/files` 已启用）；默认配置为 `0.0.0.0:8000`；`8080`/`12525` 不监听。页面、`/ws`、`/api/*`、`/remote-api`、可选 `/dav` `/files` 始终同主端口。
- 当前存档：`data/runtime/bitburnerSave.json.gz`（干净新档，identifier `12c7dbd958dcae`，起始约 $1,262、Hacking 1、home 8GB、仅 `NUKE.exe`）。
- 教程代理完成后状态：`n00dles` 已 root，`home/first-hack.js` 已保存并运行（PID 1、3 线程、2.40GB/线程共 7.20GB）；Hacking 经验/等级增长（实测从 0 → 10.7+，等级 1→2 并继续），n00dles 金钱经 grow 从 $70,000 → $95,869；资金保持 $1,262（符合 n00dles 初始仅 4% 金钱、先 grow 再 weaken 的机制）。进程在服务重启后自动恢复运行。
- 旧档迁移验证：功能已在早期实测（`data/legacy-import/bitburner-save-v3.0.2.json.gz`，sha256 `d1d5aeb4d86d30763ca43223b2dd15062bcb02a2547b9673586b4f5c8065ae32` 始终只读未改；导入后 identifier `15c681442b98b8`、72 台服务器、金钱/等级一致），之后按用户要求清空运行时存档用于干净教程验收；删除 `data/runtime/.legacy-seed-done` 并清空 runtime 后不带 `BITBURNER_NO_LEGACY_IMPORT=1` 启动即可重新验证旧档导入。
- 日志/快照：`data/runtime/server.log`、`engine.log`、`snapshots/bitburnerSave.{1,2,3}.json.gz`（新档持续检查点/存档）；`data/runtime/` 与 `data/workspace/` 均不提交。
- 仓库：根目录单 Git 仓库统一跟踪项目与 `source/`（上游基线 `5b36fe2`，`source/.git` 已移除以避免嵌套仓库）；提交内容见 `git log`。

## 文档

| 文档 | 内容 |
|---|---|
| `README.md` | 启动、接口、验证命令、目录索引 |
| `docs/AUDIT.md` | 代码审计发现、修复结果、残留风险、结构整理与验证记录 |
| `docs/DESIGN.md` | 设计方案 + 第 15 节实现落地、偏差与验收摘要（含默认 8000、WebDAV/workspace、审计修复） |
| `docs/PROTOCOL.md` | 视图快照/增量/事件/命令/IPC/WS/HTTP/Remote API 契约（含保存门、重启屏障、文本旧档、busy 语义） |
| `docs/API.md` | API 操作说明：`config.json`、HTTP/WS/Remote API、命令/action 清单、WebDAV 挂载文件服务器、REST `/files`、示例 |
| `docs/PLAY_GUIDE.md` | 中文新手指南/教学：游戏目标、界面地图、系统图鉴、阶段路线图与完成标准、常见卡点、Milestones、v3 差异、官方/社区来源 |
| `docs/NOTES.md` | 当前状态、实测记录、已知限制、复现命令 |
| `docs/DEVELOPMENT.md` | 开发目标/约束、环境、构建与忽略项 |
| `docs/LOCALIZATION.md` | 原生简体中文翻译规范与术语表（源自社区 PR #3068，已合入源码） |

## 已完成的关键实现

1. **服务端单引擎**：Node 子进程运行原版 `Engine.updateGame`（200ms）、全部玩法模块与 Netscript（`data:` URL + 原生动态 import）；无头 UI 事件/离线弹窗/路由拆为事件；无浏览器持续运行与实时落盘。
2. **服务端存档**：官方 SaveData 原子写、写锁、3 份快照轮转、离线收益、导入/导出/回退/重置、首启 legacy 迁移（只播种一次标记 `.legacy-seed-done`）。审计修复后：临时新档+目录 fsync、旧 current 保住到原子替换、文本 `.json`/gzip 魔数读取、统一完整校验、`.reset-intent` 标记、current 缺失自动恢复最近有效快照、保存门/重启屏障阻止旧引擎覆盖新档。
3. **同步协议与镜像 UI**：独立视图 DTO + JSON Patch + 事件 + session/version；客户端原版 React UI 中文，纯 hydration（无本地引擎/Netscript/IndexedDB）；`GameOptionsRoot` 等同步渲染修复；双向设置/终端/文件同步。审计修复后终端/编辑器并发与跨端同步问题、终端 RawOutput HTML 的跨客户端 XSS（白名单净化）。
4. **写命令层**：核心命令 + 约 140 个白名单 `action`（`actions/` 按 `helpers` + world/faction/trading/script/corp/gang/bladeburner/sleeve/go/stanek 拆分）；Settings Proxy；同步 XHR RPC 回灌快照；`navigate` 按来源连接定向投递；`PromptEvent` 经 `interaction`/`script.respond` 往返（10s 默认）；编辑器 `serverCode` 冲突提示与自动刷新。审计修复后 `settings.update` 原子校验、`script.run` 参数/重复检查、`terminal.execute` busy 拒绝。
5. **默认端口与配置**：默认端口统一 `8000`；`config.json` 自动生成/读取（优先级 默认 < `config.json` < 环境变量；本地生成、忽略不提交），`tools/bitburner.sh` 也读取配置端口/数据目录；`PORT/HOST/...` 环境变量仍可临时覆盖。
6. **可选文件服务器**（默认关闭、无令牌，`fileServer.enabled=true` 或 `BITBURNER_FILE_SERVER=1`）：
   - **WebDAV `/dav/`**：根目录只读，动态列出 `hasAdminRights` 的服务器文件夹（home、已 root 服务器、已购云服务器；排除隐藏 `darkweb`）；每个服务器目录可写，路径与游戏文件 1:1（`/dav/home/scripts/a.js` ↔ `home:scripts/a.js`）；`workspace/` 非服务器文件夹映射宿主 `data/workspace`，任意目录/文件、独立于游戏存档，不随软重置/击穿 BitNode/导入存档清除。支持 PROPFIND/GET/PUT/DELETE/MKCOL/MOVE/COPY/PROPPATCH/LOCK/UNLOCK；所有服务器写入走引擎 FIFO 命令队列。根目录/服务器文件夹本层拒绝写/删/改名（403）；只有游戏 root 后服务器文件夹才出现。审计修复后模块拆分为 `server/lib/webdav/{index,game-tree,workspace,shared}.mjs`；工作区逐组件拒绝 symlink/越界；同路径与目录自身子路径 MOVE/COPY 拒绝，失败不丢源/旧目标；锁按超时清理。
   - **REST `/files`**：`?server=` 直连读写删列表；`tools/game-files.mjs ls/get/put/rm` CLI。`/files` 与 `/dav` 共用 `server/lib/file-auth.mjs` 的可选 token 校验（HTTP Bearer、Basic 密码=令牌、`X-Bitburner-File-Token`）。
   - 文件服务器启用后同 `8000` 端口提供，不新开端口；静态资源处理器使用安全解码 + realpath containment 检查；WS 慢客户端超过发送积压阈值被断开（`BITBURNER_WS_MAX_BUFFERED_BYTES`，默认 8MB）。
7. **修复历史**：`HeadlessServer.runScript` 现在应用 `threads`（此前 `script.run`/`-t` 被忽略，已由教程代理 `-t 3` 验证 3 线程 7.2GB）；网关新连接/重同步始终取最新快照（修复旧快照+新版本错配、resync 循环）；审计修复详见 `docs/AUDIT.md`。
8. **原生简体中文化（2026-12-17）**：移除 `index.html` 对 `zh/bitburner-zh-cn.user.js` 的动态注入（旧资源文件保留磁盘但不加载）；三方合并上游原生源码汉化 PR #3068（500 文件）并保留 fork 逻辑；新增 `Sidebar/ui/PageLabels.ts` 原生映射页面标签（不改路由枚举值）；补译所有残留界面/设置/开发菜单/客户端 fallback/脚本运行日志与时间格式（`convertTimeMsToTimeElapsedString` 输出“天/小时/分钟/秒”）；63 个游戏内非 changelog 文档原地译为中文并保持 Markdown 结构；`artifacts/final-ui-terminal-zh.png`、`artifacts/final-ui-settings-zh.png` 已更新为无动态浮层的原生中文界面截图。
9. **滚动稳定性修复（2026-12-18）**：终端仅当用户处于底部（24px 阈值）时跟随新输出，上滚后保持位置，回到底部后恢复跟随，清屏时重置回底；文档主页/弹窗仅在页面变化时回到顶部/恢复保存位置，不再随镜像快照 patch 重渲染重置滚动。回归脚本 `tools/tests/verify-scroll-browser.mjs`（真实 Chromium）：新客户端 6/6 PASS，旧客户端同用例 4/6（复现两项原问题）。
10. **客户端缓存破除（2026-12-18）**：`tools/build-client.sh` 对 index.html 中 `dist/*.bundle.js` 的 `src` 追加 12 位构建哈希查询（`?v=<sha256前12位>`），解决固定文件名 + `/dist/*` 一小时缓存导致的刷新仍执行旧脚本；`verify-client-static.mjs` 新增检查（41/41）。

11. **主题浏览器与 Bladeburner 控制台滚动修复（2026-12-18）**：`ThemeBrowser` 去掉每次渲染都执行的 `requestAnimationFrame(scrollTo(previousScrollY))`，改为仅在页面自身动作后恢复滚动；`Bladeburner/ui/Console.tsx` 日志列表改为粘底跟随（`useLayoutEffect` + `onScroll`，距底 24px），上滚保持位置。全站扫描未发现其他会重置滚动的页面代码。


12. **终端提交命令跳到最新（2026-12-18）**：`TerminalInput` 在提交非空命令时触发 `TerminalScrollToBottomEvents`，`TerminalRoot` 立即 `scrollTop = scrollHeight` 并将 `stickToBottom` 重新置为 true；原有上滚保持/回底跟随逻辑不变，命令执行后的新输出继续跟随底部。`verify-scroll-browser.mjs` 新增该项检查（9/9）。


13. **双栏文件管理器（2026-12-18）**：新增 `source/src/FileManager/`（`FileManagerRoot`、`FilePanel`、`FileDialogs`、`fileManagerUtils`）并接入侧栏/路由；新增服务端 `file.copy`/`file.move` 命令。真实 Chromium 回归 `verify-file-manager-browser.mjs` 19/19 PASS（侧栏顺序/管理员服务器过滤/双栏响应式、主题对比度、新建无扩展名拒绝与 `/` 隐式目录、当前目录相对路径与 `/` 根路径、即时刷新、点击可编辑文件进编辑器、删空目录后目录消失、条目行非投放目标、同服务器左右双向移动、跨服务器复制与覆盖确认）。
14. **文件管理器配色遵循主题（2026-12-18）**：用户反馈部分文字与背景过近后，排查为 FileManager 使用了主题未配置的 MUI 默认 `text.secondary`/`action`/`divider`/`action.hover`（在暗色背景上接近黑色）。改为与其它页面一致的显式 `Settings.theme.*`：主文本/文件名/路径 `primary`，次级说明/文件 meta/面包屑分隔符/删除图标默认色 `secondary`，面板/对话框背景 `backgroundsecondary` 或 `well`，边框 `welllight`，按钮使用 `button`/`primary`/`warning`/`error` 对应主题色；不可编辑文件移除 `disabled` 0.38 透明度改用 `aria-disabled` 保持可读。`verify-file-manager-browser.mjs` 新增主题对比度断言（当前 19/19 PASS）。

15. **文件管理器新建路径解析与即时刷新（2026-12-18）**：`validateNewFileInput` 按用户约定解析：以 `/` 开头从服务器根目录解析；不以 `/` 开头按当前目录相对解析（使用 `resolveFilePath("./" + input, currentBase)`，修正原版路径 helper 会把无 `./` 前缀的路径按根目录处理的问题）；仍允许 `/` 作为目录分隔符隐式生成文件夹，无扩展名/空段/`.`/`..`/结尾 `/` 拒绝。新建成功后 `CreateFileDialog` 调用 `onCreated` 触发父面板重新渲染当前目录并立即显示新文件/新文件夹，再关闭对话框。回归脚本新增“文件夹内相对路径新建”和“前导 `/` 根路径新建”检查，当前 19/19 PASS。

## 实测记录

### 自动化回归（2026-12-17 整理后，全部在临时目录/独立端口运行）

| 检查 | 结果 |
|---|---|
| `cd source && node node_modules/typescript/bin/tsc --noEmit` | 0 错误 |
| `cd source && node node_modules/jest/bin/jest.js --runTestsByPath src/mirror/sanitizeHtml.test.ts` | 24/24 PASS（DOMParser + Node fallback） |
| `node tools/tests/verify-phase0.mjs --skip-build` | 26/26 PASS |
| `node tools/tests/verify-phase1-engine.mjs --skip-build` | 93/93 PASS（真实 fork IPC、视图/补丁/命令/导入导出/快照回退/杀进程恢复） |
| `node tools/tests/verify-gateway.mjs --port 18180 --remote-port 18181` | 58/58 PASS（真实 engine-host，HTTP/WS/Remote API/守护/静态） |
| `node tools/tests/verify-client-static.mjs`（隔离网关） | 41/41 PASS（原生中文入口 + bundle 构建哈希查询缓存破除检查） |
| `BITBURNER_GATEWAY=http://127.0.0.1:18280 node tools/tests/test-ws-clients.mjs` | 24/24 PASS（隔离临时网关双 WS 客户端） |
| `node tools/tests/verify-browser.mjs`（隔离临时实例 18293） | 9/9 PASS（真实 Chromium 双页：原生中文 UI 且无动态注入脚本/浮层、终端广播、设置双向同步、nano 路由本地化、编辑器保存与自动刷新） |
| `node tools/tests/verify-audit-core.mjs` | 48/48 PASS（文本/gzip 导入、损坏/缺失档恢复、轮转失败、import/reset 重启屏障、settings 原子、script.run 校验、busy terminal） |
| `node tools/tests/verify-webdav.mjs` | 104/104 PASS（隔离 mock 网关：token、WebDAV 全方法、symlink 逃逸、MOVE/COPY 保护与回滚、静态边界、慢 WS） |
| `node tools/tests/verify-ws-slow.mjs` | PASS（慢 WS 单元检查） |
| `BITBURNER_URL=http://127.0.0.1:18296 node tools/tests/verify-scroll-browser.mjs`（隔离临时实例，新客户端） | 9/9 PASS（终端起始滚底、上滚后新输出/镜像 patch 不弹底、提交命令跳最新、回底恢复跟随；文档跨 patch 保持滚动、站内跳转回顶、切页恢复位置；主题浏览器跨 patch 保持滚动、关闭截图预览后恢复位置） |
| `BITBURNER_URL=http://127.0.0.1:18311 node tools/tests/verify-file-manager-browser.mjs`（隔离临时实例，管理员服务器含 home+n00dles 等） | 19/19 PASS（文件管理器侧栏位置/服务器过滤/双栏响应式、主题文字/图标对比度、无扩展名拒绝、`/` 路径隐式文件夹、当前目录相对路径与 `/` 根路径、新建即时刷新、点击文件打开编辑器、删空目录后目录消失、文件夹行不可拖放/非投放目标、同服务器双向移动、跨服务器复制+覆盖确认、无浏览器异常） |

### 历史真实浏览器与交互实测（整理前）

- 中文界面：Chromium 打开 `http://127.0.0.1:8000/` 无异常；DOM 含“概览/黑客/终端/脚本编辑器/运行中的脚本/世界/城市/旅行/设置”等中文；历史截图 `artifacts/final-ui-terminal-zh.png` 等已在原生中文化后更新为无动态浮层的版本。
- 双端操作：终端输出广播、Settings 开关 A/B/服务端双向同步、脚本编辑器 A 保存后 B Monaco 自动刷新、`nano` 仅打开发起端、ns.prompt 弹窗应答 `PROMPT_RESULT=true`（`artifacts/ui-prompt.png`）。
- UI 购买：城市 → Alpha Enterprises → 买云服务器成功并同步（`artifacts/ui-purchase-a/b.png`）。
- 崩溃/重启/离线：SIGKILL 引擎后网关自动重启新 session、页面继续可操作、购机/文件/脚本恢复（`artifacts/ui-after-engine-crash.png`）；服务停机 3 秒重启离线日志 `offlineForMs=3000 hackingIncome=16`；重启后页面不刷新自动重连。
- 快照/导入导出：3 份快照；`restore index=1` 重启并恢复；导出 17KB 官方 gzip（`1f8b`、`BitburnerSaveObject`，`artifacts/exported-save.json.gz`）raw 导入后 identifier/文件/购机恢复；Remote API `/remote-api` getFileNames/pushFile/getFile/deleteFile 原始信封通过。
- 教程代理阶段 0+1（干净新档）：全部完成标准 PASS；记录 `artifacts/tutorial-stage1/RESULT.md`，截图 `artifacts/tutorial-stage1/tutorial-*.png`；`first-hack.js` 保持运行。
- 玩家代理自由游玩（清理前旧档）：nuke 7 台 0 端口服务器，在 8 台服务器上启动 40 个 `play-farm.js` 线程，资金 $161k→$1.51M、Hacking 54→67；期间发现 `script.run threads` bug（已修复）。

### 文件服务器/配置/工作区测试（独立临时实例，不污染当前 runtime）

- 早期临时服务 `PORT=18095 BITBURNER_FILE_SERVER=1 BITBURNER_WORKSPACE_DIR=/tmp/...`：验证 OPTIONS/PROPFIND/PUT/MKCOL/MOVE/DELETE、根只读 403、n00dles root 后出现、`workspace` 落盘、REST `/files` + `tools/game-files.mjs`。
- 审计后 `tools/tests/verify-webdav.mjs` 覆盖 104 项隔离回归（mock 引擎、独立端口 18437、临时 workspace/data/config）：token（无 token 401、Bearer/Basic/X 令牌 200）、workspace 与 `/dav` symlink 全方法拒绝且外部文件不变、游戏/工作区同路径与子路径拒绝且源保留、覆盖失败回滚、静态 symlink/穿越/NUL/坏编码拒绝、SPA fallback 与 `/api` `/ws` 不吞、慢 WS 保护。
- 默认 `config.json` 的 `fileServer.enabled=false`；启用后同端口 `/dav` `/files`；当前正式实例未开启文件服务器（`GET /dav/` 返回 403 提示如何开启），符合“默认关闭无令牌”。

## 已知限制

1. **可信局域网边界（架构保留）**：无账号/鉴权设计，`/api`、`/ws`、`/remote-api` 对能访问 8000 端口的客户端开放；Netscript 在服务端宿主进程中运行（可执行宿主能力），未做低权限进程隔离；文件服务器 token 仅保护 `/dav`、`/files`。不要将服务直接暴露公网。跨客户端终端 RawOutput HTML 已做白名单净化，但整体隔离仍需靠可信环境。
2. **Infiltration 实时小游戏**：客户端禁止本地写并显示只读提示；`Player.initInfiltration` 入口走服务端 action，但完整键盘/计时小游戏未迁入命令层。
3. **DevMenu**：客户端子页只读禁用；入口副作用经 `world.giveExploit` 服务端 action。
4. 终端 `download`/`upload` 未做浏览器文件传输往返；`nano`/`vim` 已定向导航到编辑器。
5. CodingContract UI 弹窗与 `ns.tail`/LogBox 控制类跨端定向事件尚未补齐；脚本 API/存档保持原版。
6. Settings 顶层赋值由 Proxy 捕获；嵌套对象写入已改为整对象提交；新增嵌套写法需同步改命令。
7. 文件服务器 `workspace/` 与游戏服务器目录之间不支持服务端跨区 MOVE/COPY（本地复制即可）；`workspace` 空目录真实存在，游戏服务器空目录是进程内临时虚拟目录；WebDAV `LOCK` 仅最小应答不做强制跨端锁（服务端按超时清理记录，遵循后写覆盖设计）；`workspace/` 不支持符号链接。
8. 当前运行环境未安装 `davfs2`，因此 WebDAV 用隔离脚本/HTTP 完整验证协议响应与读写行为，未实际执行内核挂载；支持 WebDAV 的系统可用 Finder/资源管理器/davfs2 挂载 `/dav/`。
9. **审计残留风险**：见 `docs/AUDIT.md` 末节（存档轮转非整体事务、损坏 current 不自动回退、workspace 跨文件系统 MOVE/崩溃间隙临时项、sanitizer 有意丢弃任意 CSS/外链资源、部分编辑器边界场景仅单测/类型检查/既有 9 项浏览器 e2e 覆盖）。
10. **中文化边界**：4 个历史 changelog（`source/src/Documentation/doc/en/changelog*.md`）与自动生成的 Netscript API 参考 `source/markdown/bitburner.*.md` 保留英文原文；专有名词/API 命令/枚举标识与城市 ASCII 地图标签按规范保留英文，以保证脚本、存档与协议兼容。
11. **文件管理器边界**：拖拽/复制/移动仅支持脚本与文本内容文件（与终端 `cp`/`mv` 的文件类型一致）；程序/合约/消息/暗网缓存等不可编辑文件只展示，删除仍经服务端 `file.delete` 按其支持类型处理（`.msg`/暗网缓存等原版 `removeFile` 不支持的会返回错误）；文件夹不可单独新建/删除/拖动，也不作为投放目标，只由文件路径推导，删除其内全部文件后自动消失；不能把文件拖放到文件夹条目，只能投到另一栏当前目录；空文件夹不写入存档（与原版一致）。

## 复现构建与回归

```bash
tools/build-server.sh
tools/build-client.sh          # 可选 BITBURNER_WEB_CLIENT_OUT=/tmp/bb-client 输出到临时目录
node tools/tests/verify-phase0.mjs
node tools/tests/verify-phase1-engine.mjs
node tools/tests/verify-gateway.mjs --port 18180 --remote-port 18181
node tools/tests/verify-audit-core.mjs
node tools/tests/verify-webdav.mjs
node tools/tests/verify-ws-slow.mjs
BITBURNER_WEB_CLIENT_DIR=/tmp/bb-client node tools/tests/verify-client-static.mjs
# 浏览器/双客户端协议需对已启动实例运行；建议先启动临时隔离实例，避免污染正式 runtime：
# PORT=18280 HOST=127.0.0.1 BITBURNER_DATA_DIR=/tmp/bb-data BITBURNER_NO_LEGACY_IMPORT=1 node server/index.mjs
# BITBURNER_URL=http://127.0.0.1:18280 node tools/tests/verify-browser.mjs
# BITBURNER_URL=http://127.0.0.1:18280 node tools/tests/verify-scroll-browser.mjs   # 会清空终端，仅用于隔离实例
# BITBURNER_URL=http://127.0.0.1:18306 node tools/tests/verify-file-manager-browser.mjs  # 仅隔离实例；至少 2 台管理员服务器可测跨服复制
# BITBURNER_GATEWAY=http://127.0.0.1:18280 node tools/tests/test-ws-clients.mjs
```
