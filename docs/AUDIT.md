# 改动代码审计与整理记录（2026-12-17）

审计范围：以 `source/` 上游 Bitburner v3.0.2 基线 `5b36fe2` 为参照，审计本项目 164 个变更文件，重点覆盖 `source/src/headless/**`、`source/src/mirror/**`、`server/**`、`tools/**` 及关键 UI/逻辑改动；追踪了网关→引擎 IPC→存档→WebDAV→浏览器镜像调用链。审计为只读，随后按发现分四路修复并统一验证。

## 一、必须修复项与处理结果

### 高优先级

1. **跨信任边界与终端 HTML 注入** — *部分修复 + 明确边界*
   - 现状：默认监听 `0.0.0.0`，`/api`、`/ws`、`/remote-api` 无鉴权；Netscript 在引擎宿主进程执行且文件服务令牌只保护对应端点。这是“单实例共享、无账号/无房间”设计约束，本次不引入账号体系/进程沙箱，已在 `README.md`、`docs/API.md`、`docs/NOTES.md` 明确可信局域网边界与禁止公网暴露。
   - 可修部分已修复：终端 `tprintRaw`/RawOutput 的 HTML 原先直接进入共享快照并在其他客户端用 `dangerouslySetInnerHTML` 注入，可跨客户端执行脚本。新增 `source/src/mirror/sanitizeHtml.ts`，在引擎视图（`headless/view.ts`，纯 JS fallback）和客户端 hydration（`mirror/hydrate.ts`，DOMParser 白名单）双重净化：仅保留安全文本/基础格式标签与受校验的有限样式、安全链接/字体颜色；移除事件处理器、`javascript:`、危险标签/任意 CSS/外链资源等，未知标签降级为文本。附 `SANITIZE_HTML.md` 与 24 项 jest 用例。

2. **存档轮转崩溃/保存失败仍报成功** — *已修复*
   - `db.ts` 改为先写同目录临时新档并 fsync，再从旧 current 复制/硬链接准备快照并轮转旧快照，最后原子 rename 替换 current 并 fsync 目录；任何写入/轮转失败保留旧 current，不先移走当前档。`SaveObject.ts` 的 `saveGame` 不再吞异常，`game.saveNow` 等命令收到失败会返回 `ok:false`；reset/import/restore 失败不破坏当前档。`game.reset` 明确为“先把最新内存状态保留到 snapshot 1、旧快照链后移、写 `.reset-intent` 后删除 current”；新引擎识别 `.reset-intent` 开新档，首次保存清除标记。current 缺失且无 reset 标记时自动恢复最近有效快照，快照全部无效则拒绝静默开新档。

3. **导入/恢复/重置后旧引擎仍能写盘覆盖新档** — *已修复*
   - 新增 `source/src/headless/save-gate.ts` 保存写入门与重启屏障：`game.import`/`restoreSnapshot`/`reset` 成功时关闭保存门，排空已开始的保存，再在独占写锁内完成档案切换；成功后标记 restart pending，后续命令被拒绝，checkpoint、原版自动保存与 SIGTERM/SIGINT final save 均跳过写盘，然后退出进程；命令失败则重新打开保存门并保留原档/后续保存能力。`host.ts`、`commands.ts`、`Server.ts`、`SaveObject.ts`、`engine.tsx`、`server/engine-host.mjs` 均已接入。

4. **WebDAV 工作区父目录符号链接越界** — *已修复*
   - `server/lib/webdav/workspace.mjs` 初始化时固定真实 workspaceRoot；路径解析逐组件 `lstat` 拒绝符号链接与根外路径，并用 realpath containment 校验；GET/HEAD/PUT/DELETE/MKCOL/MOVE/COPY/PROPFIND 统一走安全检查；PUT 用 `O_NOFOLLOW` 临时文件+原子 rename，创建父目录逐级检查，目录删除遇 symlink 拒绝；MOVE/COPY 源/目标子树含 symlink 拒绝。
   - `server/lib/static-handler.mjs` 同步加固：安全解码（拒绝非法 URI 编码、NUL、`..` 段），`web-client/` 与 `zh/` 内词法边界 + realpath containment 检查防 symlink 逃逸，保持 SPA fallback 与 `/api` `/ws` 优先路由。

5. **WebDAV MOVE/COPY 同路径删源/覆盖失败丢目标/目录复制部分写入** — *已修复*
   - `server/lib/webdav/game-tree.mjs`：拒绝规范化后 source==destination 及目录复制/移动到自身子路径；预检所有源可读与目标路径合法；写入失败按逆序回滚本次新建（删除）或覆盖（写回旧内容）的目标并保留源；MOVE 完成全部目标写入后才删除源，删源失败尽量恢复已删源并回滚目标。
   - `server/lib/webdav/workspace.mjs`：拒绝同路径/目录自身子路径；不预先删除旧目标，COPY 先写目标同目录临时路径、MOVE 同盘先备份/rename 提交，失败恢复旧目标且不丢源；拒绝 symlink 源/目标；overwrite: F 返回 412。

### 中优先级

1. **文本旧档导入无法启动/导入校验弱于启动校验** — *已修复*：`db.ts` 对 current 与快照按 gzip 魔数或文本格式统一解码；新增 `save-validation.ts`，让 `game.import`、启动加载、快照恢复共用完整校验（根对象、必需模块类型、JSON 可解析性）。
2. **第二客户端终端命令会取消正在执行的计时任务** — *已修复*：`commands.ts` 在 `Terminal.action` 非空时于打印/执行前拒绝并返回 `Terminal is busy: ...`；`Terminal.ts` 用局部 `ownAction` 追踪本次调用 action，仅清理/取消自己的 action；`TerminalInput.tsx` 等 ACK 成功且输入未变才清空，失败保留输入并提示错误。
3. **编辑器旧内容覆盖服务端更新/保存失败仍运行旧脚本/删除与直接写入不同步** — *已修复*：`saveScript` 返回布尔值，失败时 `run()` 直接返回；新增 `deletedOnServer` 状态并统一 `reconcileOpenScripts`，在挂载、`GameCycleEvents`（快照/补丁/重连）与 `EditorEvents` 时核对服务端基线：无草稿自动刷新、有草稿保留并提示冲突、服务端删除关闭干净标签或给草稿打标记；`hydrate.ts` 比较前后快照服务器文件差异并发出 write/delete，覆盖终端 `cp`/`mv`/`rm` 等绕过 `fileChanged` 的写入；`EditorData.ts` 事件类型补充可选 action。
4. **settings.update 部分生效 / script.run 参数校验不足** — *已修复*：`settings.update` 在深拷贝上完成 path 遍历、对象合并与全部校验后一次性赋值，失败无部分修改；`script.run` 校验 threads 为 1..2^31-1 整数、ramOverride 为有限数且不小于原版 baseCost（原版 `roundToTwo`）、`preventDuplicates` 按原版检查相同脚本与参数重复运行。
5. **长期运行状态积累 / 慢客户端积压** — *已修复*：`engine-manager.mjs` ready 计时器在就绪/响应/退出路径 `clearTimeout`；`Server.ts` 在脚本退出/pump 发现已结束 PID/dispose 时清理 `scriptLogIndex`；WebDAV 锁表存 `{token, expiresAt}` 并按请求/LOCK/UNLOCK 清理过期锁（仍最小兼容应答）；`util.mjs` 的 `wsSend` 检查 `bufferedAmount`，超过阈值（默认 8MB，`BITBURNER_WS_MAX_BUFFERED_BYTES` 可覆盖）终止/关闭慢连接并跳过发送。

## 二、结构调整

- **actions 领域拆分**：删除 865 行 `source/src/headless/actions/advanced.ts`，拆为 `helpers.ts` + `corp.ts` / `gang.ts` / `bladeburner.ts` / `sleeve.ts` / `go.ts` / `stanek.ts`，由 `index.ts` 汇总；拆分前后 74 个 action 名称与顺序完全一致，行为/参数/错误信息不变。
- **WebDAV 模块拆分**：删除 915 行单文件 `server/lib/webdav.mjs`，拆为 `server/lib/webdav/{index,game-tree,workspace,shared}.mjs` 并删除未使用 `deleteFileTree`/重复删除逻辑；抽公共 `server/lib/file-auth.mjs` 供 `/dav` 与 `/files` 复用；`gateway.mjs` 更新 import。
- **目录整理**：根目录 6 个项目文档迁入 `docs/`（保留根 `README.md`）；6 个验证脚本迁入 `tools/tests/`，新增审计回归 `verify-audit-core.mjs`、`verify-webdav.mjs`、`verify-ws-slow.mjs` 与测试 mock；`tools/lib/cdp.mjs` 临时目录改用 `os.tmpdir()`；测试脚本 ROOT 按新层级调整，`verify-client-static.mjs` 支持 `BITBURNER_WEB_CLIENT_DIR` 指向临时构建。
- **构建/仓库**：`tools/build-client.sh` 支持 `BITBURNER_WEB_CLIENT_OUT` 输出覆盖，复制后自动清理 webpack 生成的 bundle/worker/assets 与 `source/index.html` 中间产物（保留 `source/dist` 中上游跟踪的 favicon/icons/manifest 静态资源），避免双份 119MB 构建产物；`source/webpack.config.js` 的 commit hash 获取增加非 git 环境 fallback；根 `.gitignore` 忽略依赖、生成物、`config.json`、`data/runtime`、`data/workspace`、日志/pid、`artifacts/test-results` 等；移除嵌套 `source/.git` 后初始化单根 Git 仓库并提交（`source/src/index.html` 等上游跟踪但被上游 `.gitignore` 通配忽略的文件需 `git add -f`），上游基线保留在文档与 `artifacts/source-v3.0.2-changes.patch`。

## 三、验证结果

| 检查 | 结果 |
|---|---|
| `cd source && node node_modules/typescript/bin/tsc --noEmit` | 0 错误 |
| `jest src/mirror/sanitizeHtml.test.ts` | 24/24 PASS |
| `tools/tests/verify-phase0.mjs --skip-build` | 26/26 PASS |
| `tools/tests/verify-phase1-engine.mjs --skip-build` | 93/93 PASS |
| `tools/tests/verify-gateway.mjs --port 18180 --remote-port 18181` | 58/58 PASS |
| `tools/tests/verify-audit-core.mjs` | 48/48 PASS |
| `tools/tests/verify-webdav.mjs` | 104/104 PASS |
| `tools/tests/verify-ws-slow.mjs` | PASS |
| `tools/tests/verify-client-static.mjs`（隔离网关 `BITBURNER_GATEWAY`） | 40/40 PASS（原生中文入口检查） |
| `BITBURNER_GATEWAY=http://127.0.0.1:18280 tools/tests/test-ws-clients.mjs` | 24/24 PASS（隔离临时网关） |
| `tools/tests/verify-browser.mjs`（隔离临时实例 18293） | 9/9 PASS（真实 Chromium：中文 UI、无 `/zh` 注入脚本/浮层、终端广播、设置双向同步、nano 路由、编辑器保存/自动刷新） |

所有验证使用 `/tmp` 临时目录、临时配置/数据/客户端构建与独立端口；运行中的 8000 服务、`data/runtime`、`config.json`、live `web-client/` 未被重启或修改。

## 四、残留风险与说明

1. **信任边界按设计保留**：无可信网络内的账号/鉴权，Netscript 宿主进程执行未沙箱隔离；HTML sanitizer 是跨客户端终端输出 XSS 的纵深防御，不替代进程/网络隔离。不要公网暴露。
2. **存档轮转非整体事务**：若 current 已原子替换后在后续目录 fsync/清理备用文件/清除 reset 标记阶段发生 I/O 错误，命令可能返回失败但新 current 已生效（旧 current 保留在快照中，不丢档）；快照链逐个 rename 中途失败可能产生部分移位/重复槽位，但 current 不受影响。
3. **损坏 current 不自动回退**：本实现仅对“current 缺失且非主动 reset”自动恢复最近有效快照；文件存在但内容损坏时启动失败并保留原文件，需人工用快照恢复，避免把损坏误当重置。
4. **workspace 极端失败间隙**：同盘 MOVE 在备份与提交之间进程崩溃可能留下目标同目录 `.bak` 临时项（运行期失败路径已恢复清理）；跨文件系统 EXDEV MOVE 在目标提交后删除源失败时源可能被部分删除（已尝试回滚目标并恢复旧目标，非原子）。
5. **WebDAV 锁**：仅内存最小兼容应答，按超时清理，不实际阻塞其它客户端请求。
6. **HTML 净化取舍**：有意不保留任意布局 CSS、外链图片/字体、class/id 与非白名单标签，这些降级为安全文本/基础格式；已在 `source/src/mirror/SANITIZE_HTML.md` 记录。
7. **测试覆盖边界**：新增审计核心与 WebDAV 回归覆盖上述修复主路径；编辑器冲突/删除/重连边界以单测、类型检查与既有 8 项浏览器 e2e 覆盖，未逐一做真实浏览器多场景 e2e。

## 五、后续改动：原生简体中文化（2026-12-17）

用户反馈：中文不应以动态注入方式出现在页面上，应与英文原版一样是源码原生文本；同时补全未翻译文本。处理如下：

- **移除动态注入**：`source/src/index.html` 移除 `<script defer src="/zh/bitburner-zh-cn.user.js">`；浏览器不再加载油猴脚本或其后处理面板/MutationObserver。`zh/bitburner-zh-cn.user.js` 作为旧资源保留在磁盘（原约束不删除），但 `web-client` 不再引用。
- **合并原生源码翻译 PR #3068**：以三方合并方式把上游 BitBurner 原生汉化 PR #3068（`b68cee8`，491 个源码文件修改 + 1 个新增 `LOCALIZATION.md`）合入当前 fork，保留所有镜像/服务端/审计改动并采用其中文译文；57 个因 fork 或 v3.0.2 漂移产生的冲突文件由四组独立修复逐段解决。术语规范存于 [`LOCALIZATION.md`](./LOCALIZATION.md)。
- **页面标签原生映射**：`src/ui/Enums.ts` 中 `SimplePage`/`ComplexPage` 的值是路由与协议标识，不能改为中文；新增 `source/src/Sidebar/ui/PageLabels.ts` 并在 `SidebarItem.tsx` 渲染时映射为中文标签，使侧边栏语言与其余原生文案一致。
- **残留 UI 英文补译**：清理 fork 客户端分支（`IS_CLIENT`/`tryAction`/`rpcCommand`）复制的旧英文错误提示与对话框、v3.0.2 新文案、以及页面级未覆盖文本（设置、开发菜单、企业模态框、股市、地点、派系、帮派、Bladeburner、分身、Go、CotMG、DarkNet、镜像事件等）；准则同 `LOCALIZATION.md`，不翻译标识符/命令名/API 名称/URL。
- **游戏内文档中文化**：`source/src/Documentation/doc/en/` 下 63 个非 changelog 文档（基础、进阶、企业、编程、迁移、帮助与首页）全部原地翻译为中文，保留标题层级、列表、表格、链接目标、代码块与公式结构；4 个历史 changelog（`changelog*.md`）与自动生成的 Netscript API 参考 `source/markdown/` 保留英文原文。
- **静态检查同步**：`tools/tests/verify-client-static.mjs` 改为断言 `index.html` 不注入 `/zh` 动态脚本、侧边栏中文标签映射存在、旧 `zh` 资源仅保留磁盘；`verify-gateway` 仍验证 `/zh` 旧资源静态服务与路径穿越防护；`verify-browser.mjs` 增加“原生中文 UI（无注入 `/zh` 脚本或浮层）”断言（9/9）。
- **时间与脚本日志补译**：`StringHelperFunctions.convertTimeMsToTimeElapsedString` 输出改为 `天/小时/分钟/秒` 原生中文；补译 `NetscriptFunctions.ts`、`NetscriptWorker.ts`、`NetscriptJSEvaluator.ts` 及 `NetscriptFunctions/*.ts` 中玩家可见的脚本日志/参数错误，避免终端出现 `Sleeping for ... seconds` 等混合语言输出。
- **最终中文化验证**：`tsc --noEmit` 0 错误；`verify-client-static` 40/40、`verify-browser` 9/9、`verify-phase0` 26/26、`verify-phase1-engine` 93/93、`verify-gateway` 58/58、`verify-audit-core` 48/48、`verify-webdav` 104/104、`test-ws-clients` 24/24、`jest sanitizeHtml` 24/24、`verify-ws-slow` 通过；真实浏览器遍历终端/脚本编辑器/运行中的脚本/创建程序/属性/Hacknet/城市/旅行/里程碑/文档/成就/设置页面，仅剩 `Bitburner` 品牌、`nano FILENAME` 命令、`scan-analyze`/`formulas API`/`root` 等术语及城市 ASCII 地图专名等预期保留项；原动态浮层（“中文：开 / 显示：直接 / 阅读”）已完全消失。
- **中文化已知边界**：4 个历史 changelog 文档（`changelog*.md`）与自动生成的 Netscript API 参考 `source/markdown/bitburner.*.md` 保留英文原文；专有名词、API/命令标识、枚举值、ASCII 地图标签按翻译规范保留原文，确保脚本/存档/协议兼容。
