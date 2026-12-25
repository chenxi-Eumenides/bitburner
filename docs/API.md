# Bitburner 服务端 API 使用说明

本项目默认只监听一个对外端口 **`8000`**（`0.0.0.0:8000`），页面、主同步 WebSocket 与 HTTP API 都在这个端口上；无账号/Token，所有接口直接操作同一服务端实例。完整字段契约见 [`PROTOCOL.md`](./PROTOCOL.md)。

> 安全边界：本服务按可信局域网共享单实例设计；`/api`、`/ws` 无鉴权，Netscript 在服务端宿主进程中执行，文件服务器可选令牌只保护 `/dav` 与 `/files`。不要直接暴露到公网。公开快照与只读查询经服务端白名单投影/可见性校验，隐藏状态不出引擎；存档导出/导入/备份保留为玩家能力，导出官方整档会包含完整游戏状态。

- 基础地址：`http://127.0.0.1:8000`
- 主同步 WS：`ws://127.0.0.1:8000/ws`

## 0. 配置文件 `runtime/config.json`（推荐）

网关启动时读取项目根目录下的 `runtime/config.json`（可用 `BITBURNER_CONFIG` 指定其他路径）；文件不存在会自动生成默认配置。优先级：内置默认值 < `runtime/config.json` < 环境变量（环境变量用于临时覆盖）。修改配置后重启 `tools/bitburner.sh restart` 生效（`tools/bitburner.sh` 也会读取其中的 `port` 与 `dataDir`）。

默认生成的 `runtime/config.json`：

```json
{
  "port": 8000,
  "host": "0.0.0.0",
  "dataDir": "runtime",
  "legacySavePath": "runtime/legacy-import/bitburner-save-v3.0.2.json.gz",
  "noLegacyImport": false,
  "bodyLimitBytes": 52428800,
  "fileServer": {
    "enabled": false,
    "token": "",
    "workspaceDir": "runtime/workspace"
  }
}
```

- `port`/`host`：页面 + WS + HTTP API 主端口，默认 `8000` / `0.0.0.0`。
- `dataDir`：服务端存档、3 份快照、日志、pid；相对项目根目录。
- `legacySavePath`/`noLegacyImport`：首次启动无当前档时是否导入旧档（`runtime/legacy-import/` 目录仓库未内置，测试夹具在 `tools/tests/fixtures/bitburner-save-v3.0.2.json.gz`）；当前干净新档运行目录以 `.legacy-seed-done` 标记决定只播种一次。
- `fileServer.enabled`：是否启用可选文件服务器（`/dav` + `/files`）；默认 `false`。
- `fileServer.token`：可选令牌；空为无令牌（与游戏无账号设计一致）。
- `fileServer.workspaceDir`：非服务器工作区目录，默认 `runtime/workspace`；启用文件服务器时自动创建。
- 环境变量仍可覆盖同名配置：`PORT`、`HOST`、`BITBURNER_DATA_DIR`、`BITBURNER_FILE_SERVER=1|0`、`BITBURNER_FILE_TOKEN`、`BITBURNER_WORKSPACE_DIR`、`BITBURNER_NO_LEGACY_IMPORT`、`BITBURNER_BODY_LIMIT`、`BITBURNER_WS_MAX_BUFFERED_BYTES`（WS 慢客户端发送积压阈值，默认 8MB）。
- `runtime/config.json` 为本地运行配置（可能包含令牌），随 `/runtime/` 一起被 `.gitignore` 忽略，提交仓库时只保留上面示例作为默认值参考。

## 1. 读取状态（只读）

```bash
curl http://127.0.0.1:8000/api/version      # 协议/游戏版本、session、version、engineAlive
curl http://127.0.0.1:8000/api/status       # 玩家摘要、服务器摘要、运行脚本、存档信息
curl http://127.0.0.1:8000/api/state        # { ok, session, version, snapshot } 公开投影后的视图状态
curl http://127.0.0.1:8000/api/snapshots    # 最近 3 份快照是否存在/大小/时间
```

`snapshot` 是独立视图 DTO（不是官方存档 JSON），字段结构见 `PROTOCOL.md` 第 2 节；`/api/state`、`/ws` 快照/补丁与 `/api/command` 的 `sync` 快照均经过服务端公开投影（见第 6 节）。代理只需要读状态时用 `/api/state`，不需要自己运行引擎；需要文件内容、合约题目详情等按需数据时用第 6 节的只读查询接口。

## 2. 提交写命令

所有写操作都进入服务端引擎单 FIFO 队列，按到达顺序执行并广播到所有客户端。终端/脚本/文件/设置/存档等核心命令：

```bash
curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"terminal.execute","payload":{"command":"ls"}}'
```

请求体字段：

| 字段 | 说明 |
|---|---|
| `cmdId` | 可选，客户端生成的唯一 id；不填网关会生成 |
| `type` | 命令类型，见下表 |
| `payload` | 命令参数对象 |
| `baseVersion` | 可选，基于的状态版本（仅记录，宽松覆盖，不做严格冲突拒绝） |
| `sync` | 可选 `true`：响应附带执行后的完整 `snapshot`，便于同步读取结果 |

响应：`{"ok":true,"cmdId":"...","result":...,"session":"...","version":N}`；失败为 `{"ok":false,"cmdId":"...","error":"原因","version":N}`。HTTP 状态码 200 下 `ok:false` 表示游戏命令校验/执行失败（例如 RAM 不足、未知 action、文件不存在）。

核心命令：

| type | payload | 作用 |
|---|---|---|
| `terminal.execute` | `{command:"ls"}` | 等价终端输入；打印提示行并执行命令，不阻塞队列等待计时动作 |
| `terminal.clear` | `{}` | 清空终端 |
| `script.run` | `{hostname, filename, args?, threads?, temporary?, preventDuplicates?, ramOverride?}` | 按原版 RAM/权限校验后运行脚本 |
| `script.kill` | `{pid}` | 终止运行脚本 |
| `file.write` | `{hostname, filename, content}` | 写脚本/文本文件（原版支持扩展名） |
| `file.delete` | `{hostname, filename}` | 删除文件 |
| `file.copy` | `{sourceHostname, sourceFilename, targetHostname, targetFilename}` | 复制脚本/文本内容文件（可跨服务器），返回 `{copied:true, overwritten}` |
| `file.move` | `{sourceHostname, sourceFilename, targetHostname, targetFilename}` | 移动脚本/文本内容文件（同路径/运行中脚本拒绝），返回 `{moved:true, overwritten}` |
| `settings.update` | `{key, value}` 或 `{key, path, value}` | 更新原版 Settings 已有键 |
| `game.saveNow` | `{emitToast?: false}` | 立即保存当前官方存档 |
| `game.export` | `{}` | 返回官方存档 base64/base64 与文件名 |
| `game.import` | `{saveBase64?, saveText?, binary?}` | 校验导入并重启引擎（通常用 `/api/save/import`） |
| `game.restoreSnapshot` | `{index:1\|2\|3}` | 回退到历史快照并重启引擎 |
| `game.reset` | `{}` | 归档当前档并重启新游戏 |
| `script.respond` | `{requestId, response}` | 应答服务端脚本交互请求（`ns.prompt` / 命令行确认） |
| `action` | `{name, args:[...]}` | 白名单领域操作（阶段 2 UI 迁移用，见第 5 节） |

### 示例：写文件并运行脚本

```bash
curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"file.write","payload":{"hostname":"home","filename":"demo.js","content":"/** @param {NS} ns */\nexport async function main(ns) { ns.tprint(\"hello\"); }\n"},"sync":true}'

curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"script.run","payload":{"hostname":"home","filename":"demo.js","args":[],"threads":1}}'
```

`file.write` / `script.run` 等命令成功后立即返回快照或通过 WS patch 广播；`terminal.execute` 的输出追加会在后续同步中可见。

## 3. 存档导入导出与快照

```bash
# 下载官方存档（可直接导入原版 Bitburner）
curl -o bitburnerSave.json.gz http://127.0.0.1:8000/api/save/export

# JSON(base64) 形式
curl 'http://127.0.0.1:8000/api/save/export?base64=1'

# 导入官方 .json.gz（成功后引擎重启，新 session 广播全量快照）
curl -X POST http://127.0.0.1:8000/api/save/import \
  -H 'Content-Type: application/gzip' --data-binary @bitburnerSave.json.gz

# 回退第 1 份最近快照
curl -X POST http://127.0.0.1:8000/api/save/restore \
  -H 'Content-Type: application/json' -d '{"index":1}'
```

服务端当前档与 3 份快照在 `runtime/bitburnerSave.json.gz` 与 `runtime/snapshots/bitburnerSave.{1,2,3}.json.gz`。导出文件是官方 `BitburnerSaveObject`，不改变存档格式。

## 4. WebSocket 主同步

连接 `ws://127.0.0.1:8000/ws` 后立即收到：

```json
{"type":"snapshot","session":"e-...","version":12,"snapshot":{...}}
```

之后收到增量与事件：

```json
{"type":"patch","session":"e-...","version":13,"patches":[{"op":"set","path":["modules","player","data","money"],"value":1234}],"events":[{"type":"toast","message":"Game Saved!","variant":"info","duration":2000}]}
```

发送命令并接收 ack：

```json
{"type":"command","cmd":{"cmdId":"abc","type":"terminal.execute","payload":{"command":"ls"}}}
{"type":"ack","cmdId":"abc","ok":true,"version":14,"session":"e-..."}
```

- 若 `session` 变化（引擎重启/导入/回退），必须用新 `snapshot` 重置镜像。
- 若发现版本缺口，客户端发 `{"type":"resync"}` 拉最新全量快照；`ping`/`pong` 可用于探活。
- 命令队列按网关接收顺序串行执行；多个代理/浏览器同时写，先到的先执行，最终状态唯一。

Node.js 最小示例（`ws` 来自 `source/node_modules/ws`）：

```js
import WebSocket from "./source/node_modules/ws/index.js";
const ws = new WebSocket("ws://127.0.0.1:8000/ws");
ws.on("message", (data) => {
  const msg = JSON.parse(data);
  if (msg.type === "snapshot") {
    console.log("version", msg.version, "money", msg.snapshot.modules.player.data.money);
    ws.send(JSON.stringify({ type: "command", cmd: { cmdId: "1", type: "terminal.execute", payload: { command: "ls" } } }));
  }
});
```

## 5. 领域 `action` 白名单

请求格式：

```bash
curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"action","payload":{"name":"world.purchaseServer","args":["agent-cloud",2]}}'
```

`action` 参数只能用 JSON 值（字符串/数字/布尔/数组/对象），不要传游戏类实例；服务端在引擎内查真实对象并执行原版逻辑。未知 action 返回 `ok:false`。

### world（购买/旅行/工作/程序等）

`world.purchaseServer`, `world.purchaseHomeRam`, `world.purchaseHomeCores`, `world.upgradeCloudServer`, `world.renameCloudServer`, `world.purchaseTor`, `world.buyDarkwebItem`, `world.buyAllDarkwebItems`, `world.buyDarkscapeNavigator`, `world.gotoLocation`, `world.travel`, `world.hospitalHeal`, `world.initInfiltration`, `world.applyForJob`, `world.quitJob`, `world.finishWork`, `world.startFocusing`, `world.stopFocusing`, `world.startGymWork`, `world.startUniversityWork`, `world.startCompanyWork`, `world.startProgramWork`, `world.commitCrime`, `world.startGraftingWork`, `world.acceptStaneksGift`, `world.eatNoodles`

### faction / augmentation

`faction.join(factionName)`, `faction.purchaseAugmentation(factionName, augName, singularity?)`, `faction.startWork(factionName, workType)`, `faction.startGang(factionName, isHacking)`, `faction.donate(factionName, amount)`, `faction.shareRam(ram)`, `augmentation.install(force?)`

### hacknet / stock

`hacknet.purchaseHacknet()`, `hacknet.purchaseLevelUpgrade(nodeIndex, levels?)`, `hacknet.purchaseRamUpgrade(nodeIndex, levels?)`, `hacknet.purchaseCoreUpgrade(nodeIndex, levels?)`, `hacknet.purchaseCacheUpgrade(nodeIndex, levels?)`, `hacknet.purchaseHashUpgrade(upgName, upgTarget, count?)`, `hacknet.updateHashManagerCapacity()`,
`stock.buyStock(symbol, shares, {suppressDialog?})`, `stock.sellStock(...)`, `stock.shortStock(...)`, `stock.sellShort(...)`, `stock.placeOrder(...)`, `stock.cancelOrder(order)`, `stock.purchaseWseAccount()`, `stock.purchaseTixApiAccess()`, `stock.purchase4SMarketData()`, `stock.purchase4SMarketDataTixApi()`

### game / terminal / script

`game.gotoLocation`, `game.stopFocusing`, `game.prestigeWorkerScripts`, `game.calculateAchievements`, `game.killAllScripts`, `game.reactivateTutorial`, `game.installAugmentations(force?)`, `game.softReset`, `game.iTutorialNextStep`, `game.iTutorialPrevStep`, `game.iTutorialEnd`, `game.rerunScript({...})`, `game.enterBitNode(...)`, `terminal.cancel`, `terminal.print(text)`

### corp / gang / bladeburner / sleeve / go / stanek

- Corporation：`corp.createCorporation`, `corp.createDivision`, `corp.removeDivision`, `corp.purchaseOffice`, `corp.issueDividends`, `corp.goPublic`, `corp.issueNewShares`, `corp.acceptInvestmentOffer`, `corp.sellMaterial`, `corp.sellProduct`, `corp.setSmartSupply`, `corp.setSmartSupplyOption`, `corp.buyMaterial`, `corp.clearBuyMaterial`, `corp.bulkPurchase`, `corp.sellShares`, `corp.buyBackShares`, `corp.upgradeOfficeSize`, `corp.buyTea`, `corp.throwParty`, `corp.purchaseWarehouse`, `corp.upgradeWarehouse`, `corp.hireAdVert`, `corp.makeProduct`, `corp.research`, `corp.exportMaterial`, `corp.removeExport`, `corp.limitProductProduction`, `corp.limitMaterialProduction`, `corp.setMaterialMarketTA1`, `corp.setMaterialMarketTA2`, `corp.setProductMarketTA1`, `corp.setProductMarketTA2`, `corp.bribe`, `corp.purchaseUpgrade`, `corp.purchaseUnlock`, `corp.hireEmployee`, `corp.autoAssignJob`, `corp.discontinueProduct`, `corp.getStarterGuide`
- Gang：`gang.recruitMember`, `gang.ascendMember`, `gang.assignTask`, `gang.buyUpgrade`, `gang.setTerritoryWarfareEngaged`, `gang.setNotifyMemberDeath`
- Bladeburner：`bladeburner.startAction`, `bladeburner.stopAction`, `bladeburner.setCity`, `bladeburner.setActionLevel`, `bladeburner.setAutolevel`, `bladeburner.setTeamSize`, `bladeburner.upgradeSkill`, `bladeburner.joinFaction`, `bladeburner.consoleCommand`
- Sleeve：`sleeve.stopWork`, `sleeve.workForCompany`, `sleeve.workForFaction`, `sleeve.commitCrime`, `sleeve.takeUniversityCourse`, `sleeve.workoutAtGym`, `sleeve.bladeburner`, `sleeve.shockRecovery`, `sleeve.synchronize`, `sleeve.travel`, `sleeve.purchaseAugmentation`, `sleeve.purchaseSleeve`, `sleeve.purchaseMemoryUpgrade`
- Go：`go.makeMove`, `go.passTurn`, `go.newGame`
- Stanek：`stanek.placeFragment`, `stanek.removeFragment`, `stanek.clearGift`


## 6. 公开快照投影与按需只读接口

Remote API 兼容层已移除（`/remote-api`、独立端口、`remoteApi.request` 与 Options 远程 API 页面均不再存在）。外部集成改用同一端口上的 HTTP 公开接口；所有读取仍遵循游戏内可见性，写操作仍走 `/api/command` 的 FIFO 队列。

### 6.1 快照公开投影

`GET /api/state`、`/ws` 的 `snapshot`/`patch` 以及 `/api/command` 的 `sync:true` 响应中的 `snapshot` 均经过服务端白名单投影：

- 暗网服务器对象永不包含原始 `password`；只提供派生的 `passwordLength`/`passwordFormat`。不可见暗网节点被中和隐藏，未取得管理员权限的暗网节点不暴露文件/缓存/合约/消息/程序列表。
- 股票市场对象不包含隐藏的二阶预测字段；玩家未拥有 4S data 时 `b`/`mv`/`otlkMag` 以中性值（`false`/`0`/`0`）广播。
- 编程合约只保留 `fn` 与占位的 `state: null`，题目内部状态不进入广播快照。
- 官方存档的导出/导入/回退/快照接口（`/api/save/export`、`game.export`、`/api/save/import`、`/api/save/restore`、`/api/snapshots`）及对应 UI 保持不变；整档导出是玩家备份能力，会包含完整游戏状态（含隐藏字段）。

需要快照之外、但游戏内可合法获取的数据时，使用下列按需查询接口；它们只读、不进入命令队列、不改变状态。

### 6.2 `POST /api/query`

请求体 `{ "name": "查询名", "params": { ... } }`，响应：

```json
{"ok":true,"query":"file.stat","result":{"filename":"a.js","kind":"script","size":42,"metadata":{}},"session":"e-...","version":12}
```

失败时返回 `{"ok":false,"error":"原因"}`（查询校验/未找到等为 `ok:false`）。

| name | params | result |
|---|---|---|
| `file.list` | `{hostname}` | `{hostname, files:[{filename, kind, size?, metadata?}]}`；`kind` 为 `script`/`text`/`contract`/`message`/`program`/`cache` |
| `file.read` | `{hostname, filename}` | `{filename, kind, size, metadata, content}` |
| `file.stat` | `{hostname, filename}` | `{filename, kind, size?, metadata?}` |
| `script.calculateRam` | `{hostname, filename}` | `{hostname, filename, ramUsage}` |
| `contract.inspect` | `{hostname, filename}` | `{hostname, filename, type, data, description, difficulty, tries, maxTries}` |
| `darknet.serverDetails` | `{hostname}` | 可见暗网节点的公开详情（`modelId`、`staticPasswordHint`、`passwordHintData`、`passwordLength`、`passwordFormat`、`requiredCharismaSkill`、`difficulty`、`depth`、`blockedRam`、`logTrafficInterval`、`isStationary`、`hasAdminRights`），不含原始密码 |
| `definitions.get` | `{}` | `{definitions}`（`NetscriptDefinitions.d.ts` 文本） |

### 6.3 文件与定义接口

```bash
# 列出服务器文件
curl 'http://127.0.0.1:8000/api/files?hostname=home'
# 读取单个脚本/文本文件（含元数据与内容）
curl 'http://127.0.0.1:8000/api/file?hostname=home&filename=a.js'
# 下载 Netscript 定义文件（纯文本）
curl 'http://127.0.0.1:8000/api/definitions'
```

- `GET /api/files?hostname=<host>` → `{ok, result:{hostname, files:[{filename, kind, size?, metadata?}]}, session, version}`
- `GET /api/file?hostname=<host>&filename=<path>` → `{ok, result:{filename, kind, size, metadata, content}, session, version}`（仅脚本/文本内容文件；合约/程序/消息等列出但不返回内容）
- `GET /api/definitions` → `Content-Type: text/plain; charset=utf-8` 的 `NetscriptDefinitions.d.ts` 原文

### 6.4 域快照接口

`GET /api/domains/<domain>` → `{ok, session, version, domain:{name, data}}`，返回公开投影后快照的指定分段；未知域返回 404 `{ok:false, error:"unknown domain: ..."}`。

支持 domain：`core`（`protocol`/`gameVersion`/`serverTime`/`meta`/`runtime`/`tutorial`）、`player`、`servers`、`companies`、`factions`、`aliases`、`globalAliases`、`stockMarket`（别名 `market`）、`settings`、`gangs`、`staneksGift`、`go`、`darknet`、`infiltrations`、`terminal`、`tutorial`、`activeScripts`（别名 `scripts`）、`runtime`、`meta`。

## 7. 脚本交互（`ns.prompt` / 确认框）

引擎在服务端遇到 `PromptEvent` 时会广播事件：

```json
{"type":"interaction","requestId":"prompt-1","kind":"prompt","message":"...","options":{"type":"boolean"}}
```

任一在线客户端/代理应答：

```bash
curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"script.respond","payload":{"requestId":"prompt-1","response":true}}'
```

首个应答生效；10 秒无应答按原版默认值（text/select 为 `""`，boolean 为 `false`）继续，不阻塞引擎队列。

## 8. 代理接入建议

1. 先 `GET /api/state`（或 `GET /api/domains/<domain>` 取分段）读当前 `version/session/player/servers/activeScripts`。
2. 写操作用 `/api/command` 或维持 `/ws`；读取镜像用本地缓存 + WS patch，不要轮询导出存档当状态源。
3. 导入/回退/重置会使引擎进程重启并改变 `session`，重连后先拉 `/api/state`。
4. 若只做文件只读自动化（外部编辑器/脚本），用 `GET /api/files`、`GET /api/file` 或 `POST /api/query`（`file.list`/`file.read`/`script.calculateRam` 等）；写文件仍用 `file.write`/`file.copy`/`file.move`/`file.delete` 命令或 `/api/save/*` 存档接口。
5. 当前服务端无鉴权，同一实例状态对所有连接共享；不要同时导入/回退存档，除非明确要中断当前进度。仅在可信局域网使用，不要将 8000 端口直接暴露公网；公开投影只防止隐藏状态从同步/查询接口泄露，不替代访问控制；如需隔离外部文件访问，可启用文件服务器令牌，但它不保护 `/api`、`/ws` 与游戏脚本执行。官方整档导出包含完整游戏状态，请妥善保管导出文件。

## 9. 可选文件服务器（WebDAV 挂载 + REST）

目标：外部代理/编辑器可以把游戏文件当成“本地文件”读写，保存后直接在游戏里或通过 API 运行脚本。**默认关闭，无令牌**（与游戏无账号设计一致）；开启后任何能访问 `8000` 端口的客户端均可读写，请只在可信网络使用。

### 9.1 启用

```bash
BITBURNER_FILE_SERVER=1 tools/bitburner.sh restart
# 可选令牌（默认无）：BITBURNER_FILE_SERVER=1 BITBURNER_FILE_TOKEN=secret tools/bitburner.sh restart
```

启用后，**同一 `8000` 端口**提供：

- WebDAV 挂载根：`http://<host>:8000/dav/`（支持 `OPTIONS/PROPFIND/GET/HEAD/PUT/DELETE/MKCOL/MOVE/COPY/PROPPATCH/LOCK/UNLOCK`）
- REST 直连接口：`/files`（见 9.4）

存储权威仍是服务端游戏状态（原版 `BaseServer.scripts/textFiles` + 官方存档），WebDAV/REST 与界面文件管理器都不是第二份副本：读来自当前视图快照，写/删/移动/复制通过引擎 `file.write`/`file.delete`/`file.move`/`file.copy` FIFO 命令执行并广播给所有客户端；本轮修改后“游戏状态为唯一权威”的架构不变。

### 9.2 默认挂载目录结构

根目录**只读**，列出当前游戏状态中“已解锁”的服务器文件夹（`hasAdminRights === true`，含 `home`、已 root 的服务器、已购买云服务器；隐藏服务 `darkweb` 不展示）以及一个**非服务器的 `workspace/`**：

```text
/dav/                      # 根目录只读：只能在这里看到文件夹，不能新建/删除/重命名
├── home/                  # 永远存在、可写；映射 home 服务器文件系统（游戏可见）
│   ├── first-hack.js      # ↔ 游戏 home:first-hack.js
│   ├── scripts/lib.js     # ↔ 游戏 home:scripts/lib.js（目录由路径隐含）
│   └── notes.txt
├── n00dles/               # 取得 root 后自动出现、可写；映射 n00dles 文件系统
├── joesguns/              # 同上
├── <cloud-server>/        # 购买的云服务器出现后自动出现、可写
└── workspace/             # 非服务器：映射宿主目录 runtime/workspace；可自由建目录/文件
```

- **`home/` 已经会跨重置保留**：官方规则下，安装 Aug 只清除非 home 服务器上的脚本；击破 BitNode 也会保留 home 脚本（以及 Source File/Intelligence）。所以放在 `home/` 的脚本会一直在游戏里；但它仍是游戏服务器文件：只能是游戏支持的文件类型（`.js/.jsx/.ts/.tsx`、文本类等），会出现在游戏终端 `ls`/存档中，并且会随导入其它存档/清空存档目录而变化。
- **`workspace/` 是额外提供的非服务器文件夹**：真实落在 `runtime/workspace/`，保存任意类型文件、子目录，适合草稿/资料/外部整理；**不随软重置、击破 BitNode、导入存档或替换游戏存档而清除**，也不会出现在游戏终端里，游戏不能直接运行其中文件；要运行时把文件复制到 `home/`（或某个已 root 服务器文件夹）后调用 `script.run`/终端 `run`。
- `workspace/` 是真实文件系统目录：支持 `MKCOL`、`MOVE/COPY`、删除目录递归删除；`workspace` 与游戏服务器文件夹之间不支持服务端 MOVE/COPY（可在客户端/本地复制文件）。只读根目录和服务器目录仍按上面的动态规则。

- 服务器文件夹出现/消失随游戏状态变化：`NUKE.exe` 拿 root 后出现；软重置/失去 root 后自动消失。
- **所有服务器文件夹内均可写**；根目录不可写/删除/重命名（`PUT/DELETE/MKCOL/MOVE/COPY` 在根或服务器目录本层返回 403）。根目录下新建服务器文件夹不允许，只能通过游戏内获取 root。
- 服务器目录内部的路径与游戏文件名 **1:1**，不强制 `scripts/` 等前缀；例如写 `/dav/home/scripts/lib.js` 后游戏内路径就是 `scripts/lib.js`，`/dav/n00dles/foo.js` 对应 `n00dles:foo.js`。
- 游戏本身没有持久空目录；`MKCOL` 在服务器目录内会创建**进程内临时虚拟目录**（用于满足编辑器保存路径需要），首次写入文件后成为普通路径，服务重启或文件删除后空目录消失。
- 外层目录只读 + 动态服务器文件夹：WebDAV `PROPFIND` 每次按当前快照生成；若客户端缓存目录，重新挂载/刷新可见新 root 的服务器。

### 9.3 挂载与运行示例

```bash
# Linux（需本机安装 davfs2，挂载点自备）
sudo mount -t davfs http://127.0.0.1:8000/dav /mnt/bitburner -o uid=$(id -u),gid=$(id -g)
# 之后像本地文件一样编辑：
#   /mnt/bitburner/home/scripts/my-script.js
# 保存/创建即通过命令队列写入游戏状态。

# 运行刚写好的脚本（等价游戏终端 `run scripts/my-script.js`）
curl -X POST http://127.0.0.1:8000/api/command \
  -H 'Content-Type: application/json' \
  -d '{"type":"script.run","payload":{"hostname":"home","filename":"scripts/my-script.js","threads":1}}'
```

- macOS Finder：`前往 → 连接服务器` 填 `http://<host>:8000/dav/`；Windows：映射网络驱动器指向该 WebDAV URL。未安装/不支持 WebDAV 的环境可改用下面的 REST `/files`，或使用只读文件接口 `GET /api/files`、`GET /api/file` 与 `POST /api/query`。
- 修改扩展名需使用原版支持的类型（脚本 `.js/.jsx/.ts/.tsx`，文本 `.txt/.json/.css` 等）；不支持的路径游戏命令会返回 400 错误。
- 同时有多个客户端/代理写入同一文件时：按命令队列到达顺序执行，后写覆盖（与设计一致，不提供锁合并）；WebDAV `LOCK` 仅做最小应答，不做跨客户端强制锁，服务端仅按超时清理锁记录。
- MOVE/COPY 保护：游戏文件与 `workspace/` 均拒绝源与目标相同的请求（返回错误且不删除源），也拒绝把目录复制/移动到自身子路径；overwrite 默认 `T`，`F` 在目标存在时返回 412。游戏路径会预检源可读/目标合法并在写入失败时尽量回滚目标；`workspace/` 复制/移动先写临时路径再交换提交，失败恢复旧目标与源。
- `workspace/` 不支持符号链接：任何包含符号链接组件的读/写/建目录/删除/MOVE/COPY/PROPFIND 都会被拒绝，防止越界访问宿主其他目录。静态资源路径也做同样的边界校验。

### 9.4 REST `/files`（非挂载直连，默认映射 home，可指定 server）

```bash
# 列出 home 上文件
curl 'http://127.0.0.1:8000/files?server=home'
# 读取文件（text/plain）
curl 'http://127.0.0.1:8000/files/scripts/my-script.js?server=home'
# 写入/覆盖（请求体即文件内容）
curl -X PUT 'http://127.0.0.1:8000/files/scripts/my-script.js?server=home' \
  -H 'Content-Type: text/plain' --data-binary @my-script.js
# 删除
curl -X DELETE 'http://127.0.0.1:8000/files/scripts/my-script.js?server=home'
```

便利 CLI（需先启用文件服务器）：

```bash
node tools/game-files.mjs ls home
node tools/game-files.mjs get scripts/my-script.js home > /tmp/my-script.js
node tools/game-files.mjs put scripts/my-script.js home ./local-script.js
node tools/game-files.mjs rm old.js home
```

> 文件服务器与公开只读文件接口（`/api/files`、`/api/file`、`POST /api/query`）读取的是同一份服务端游戏状态；写入仍统一进入引擎 FIFO 命令队列。Remote API 兼容层已移除，文件读写自动化请使用本节的 WebDAV/REST、`/api/command` 或第 6 节的只读查询接口。若环境有令牌，WebDAV 支持 `Authorization: Bearer <token>`、HTTP Basic（密码为令牌值）或 `X-Bitburner-File-Token`。
