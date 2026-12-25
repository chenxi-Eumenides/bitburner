# Bitburner 代理游玩指南

面向**实际游玩的 AI 代理**（不是开发者）。本文不列逐步操作清单，而是提供系统地图、关键机制、进度节点、协作边界和查资料路线，供代理自行侦察、决策、执行与验证。

版本基线：Bitburner v3.0.2（源码基线 `5b36fe2`）。实时状态、游戏内文档与源码优先于本文；旧攻略（尤其 NS1、旧股票/云服务器 API）不要照搬。

## 1. 开始前确认什么

- **入口**：由任务提供；项目默认 `http://127.0.0.1:8000/`，本地 `runtime/config.json` 可能修改监听端口或启用文件服务器。先读 `runtime/config.json` 或任务给出的地址，不要硬编码端口。
- **实时状态**：先 `GET /api/version`、`GET /api/status`、`GET /api/state`，确认 `engineAlive`、`session`、`version`，再读玩家属性、home 空闲 RAM、可 root 的服务器、所有文件/运行脚本、派系/消息/增强队列。旧摘要只能作为线索。
- **服务不可达**：先核对地址与端口；游玩角色不要自行重启、杀死或改动服务进程与 `runtime`。
- **不确定规则时**：`docs/PLAY_GUIDE.md` 提供完整中文图鉴与玩法说明，`docs/API.md` 提供接口/action 细节，源码是最终真值；索引见第 8 节。

## 2. 角色与共享存档约束

你是**玩家代理**，不是开发者：不修改源码、构建产物、配置、运行数据或服务进程，不调用调试/作弊入口。

这是**单一权威共享存档**：无账号、无锁、所有写入进入同一 FIFO 队列，其他玩家/代理可能随时改变状态。每次关键操作前重读实时状态；发现 `session` 变化时丢弃旧缓存并重新读取（可能有人导入/回退或引擎重启）。

硬约束：

- 长期文件统一放在 `home` 的 `scripts/agent/` 下，文件名不需要前缀，可在其中自行组织子目录与命名；`scripts/user/` 下的任何文件都不要改动、覆盖或删除。不要覆盖或删除他人的文件。
- 不执行 `killall`、不清空终端、不批量杀脚本。需要替换策略时，按此顺序：记录旧脚本 PID/文件/作用 → 准备好替代脚本 → 启动替代（保证至少一个收益脚本在线）→ 停旧脚本 → 核对新脚本 running。只停自己的脚本或确认要升级的脚本。
- 保留约 `$10k` 周转资金；购买前看实时价格与收益/回本周期；不要一次花光。软重置会清空金钱，安装前确认已买好本轮想装的 Aug 与购买顺序。
- 正常软重置用 `augmentation.install` / `game.installAugmentations`。**不要**调用 `game.reset`、`game.import`、`game.restoreSnapshot`、`/api/save/import`、`/api/save/restore`、`game.killAllScripts` 或重启/杀服务进程。
- 完成后保留你启动的收益脚本，并报告执行记录、前后指标、完成标准证据和当前运行状态。

## 3. 操作面：读状态、下命令、跑脚本

### 3.1 读写通道

- **只读**：`GET /api/version`、`/api/status`、`/api/state`、`/api/snapshots`、`/api/files?hostname=...`、`/api/file?hostname=...&filename=...`、`/api/definitions`、`/api/domains/<domain>`；按需查询 `POST /api/query`（`{name, params}`，支持 `file.list`/`file.read`/`file.stat`/`script.calculateRam`/`contract.inspect`/`darknet.serverDetails`/`definitions.get`）。
- **写入**：`POST /api/command`（`/api/action` 是别名），请求体 `{type, payload, sync?}`。HTTP 状态码 200 下仍可能 `ok:false`，以 `ok/error` 为准；`sync:true` 会附带执行后的完整快照。
- **状态形状**：`/api/state` 的 `snapshot` 是视图 DTO，不是官方存档。字段多在 `snapshot.modules.*`，大量对象包成 `{ctor, data}`（包括服务器、`activeScripts[].serialized`），取值前先解包；完整字段见 `docs/PROTOCOL.md`。快照经服务端公开投影：暗网 `password` 永不出现（仅 `passwordLength`/`passwordFormat`），不可见/未认证暗网节点的文件/缓存/合约隐藏；股票隐藏预测字段不出现，无 4S data 时 `mv`/`b`/`otlkMag` 为中性值；合约题目 `state` 不进快照，题目详情用 `/api/query` 的 `contract.inspect` 按需读取。存档导出/导入/回退/备份接口保留，官方整档导出包含完整游戏状态（玩家备份能力）。
- **实时推送**：`ws://<host>:<port>/ws`，连接收全量 `snapshot`，之后是 `patch` + `events`；版本缺口发 `resync`；`session` 变了必须重置镜像。读状态不要靠轮询存档导出。
- **公开快照/域数据**：需要全量状态用 `/api/state` 或 `/ws`，需要分段或文件/合约/暗网详情用 `/api/domains/<domain>`、`/api/files`、`/api/file`、`/api/query`；Remote API 兼容层已移除，不再有 `/remote-api` 连接。
- **文件服务器**：`/files` 与 `/dav` 仅在 `runtime/config.json` 的 `fileServer.enabled=true` 或环境变量开启时可用，映射游戏内已 root 服务器文件与独立 `workspace/`；未启用时不要依赖。完整用法见 `docs/API.md` 第 9 节。

常用命令（完整 payload 校验与清单见 `docs/API.md` 第 2、5 节）：

| type | payload | 说明 |
|---|---|---|
| `terminal.execute` | `{command}` | 等价终端输入；计时动作异步执行，不阻塞队列 |
| `file.write` / `file.delete` / `file.copy` / `file.move` | 主机与文件名/内容 | 写文件用 `file.write`；跨服复制用 `file.copy` 或终端 `scp` |
| `script.run` | `{hostname, filename, args?, threads?, preventDuplicates?}` | 启动脚本；`threads` 生效；需目标有 root、文件已在该主机、RAM 足够 |
| `script.kill` | `{pid}` | 终止运行脚本 |
| `script.respond` | `{requestId, response}` | 应答 `ns.prompt` 等交互；10 秒无应答按默认值继续 |
| `action` | `{name, args:[...]}` | 白名单领域操作：`world.*`、`faction.*`、`augmentation.install`、`hacknet.*`、`stock.*`、`corp.*`、`gang.*`、`bladeburner.*`、`sleeve.*`、`go.*`、`stanek.*`、`game.installAugmentations` 等 |

### 3.2 终端语义（v3.0.2 易错点）

- `connect <host>` 只能去**相邻**或已装后门的服务器；`home` 随时返回 home。
- 无参 `analyze` / `hack` / `grow` / `weaken` 作用于**当前连接的服务器**，不再接受目标参数。
- `run`、`scp`、`backdoor`、`grow`、`weaken`、`hack` 等可能是计时动作，执行时 `terminal.busy=true`，期间再发终端命令可能被拒绝（`Terminal is busy`）。输出异步追加到 `snapshot.terminal.output`，不要假设 API 返回即执行完毕。
- `backdoor` 定时安装后门，并触发派系邀请检查；`cat` 会打开对话框/触发 UI 事件，纯文本读取优先用 API/状态。
- `scp <文件...> <目标>` 用于把脚本送到目标服务器；之后才能在目标上 `script.run`/`run`。

### 3.3 脚本运行模型

- 脚本在服务端按真实时间运行，关闭浏览器不会停止；无限循环必须 `await` 耗时调用（`hack/grow/weaken/sleep`）。
- 只有 `home` 上的文件需要长期保留和目录组织，统一放在 `scripts/agent/` 下（路径可含子目录）；其他服务器内的文件按需临时存放即可，无需考虑保留或层级结构。软重置后只保留 `home` 上的文件。
- 脚本运行在哪个服务器，文件就必须已存在于哪个服务器；跨服务器运行需先用 `scp`/`file.copy` 复制到目标主机。
- 浏览器只在确实需要原版中文 UI 时使用；仓库提供 `tools/lib/cdp.mjs` 驱动 Chromium。优先 HTTP/WS。

## 4. 机制速查

### 4.1 服务器入侵循环

一台可入侵服务器关注：`requiredHackingSkill`、`numOpenPortsRequired`、`minDifficulty`、`hackDifficulty`、`moneyAvailable/moneyMax`、`serverGrowth`、`maxRam`、`cpuCores`、`hasAdminRights`、`backdoorInstalled`。

**取得 root 与后门**

1. 满足 `requiredHackingSkill`（同时是 hack/backdoor 技能门槛）。
2. 在当前连接目标上运行已拥有的端口程序补足端口数：`BruteSSH.exe`(SSH)、`FTPCrack.exe`(FTP)、`RelaySMTP.exe`(SMTP)、`HTTPWorm.exe`(HTTP)、`SQLInject.exe`(SQL)。
3. 运行 `NUKE.exe` 取得 root，之后才能 `scp`/跑脚本/`backdoor`。
4. 端口程序：买 TOR 路由器（$200k）后可从 Darkweb 购买（如 BruteSSH.exe $500k）；或在达到对应 Hacking 等级后于「创建程序」中制作（如 BruteSSH.exe 需 Hacking 50，具体要求以游戏内为准）。

**hack / grow / weaken 的收益与代价**

- 时间：`hackTime = 5 × (2.5 × reqHack × hackDifficulty + 500) / (hacking + 50)` 秒；`growTime = 3.2 × hackTime`；`weakenTime = 4 × hackTime`。
- 成功率：约 `clamp((1.75×hacking − reqHack)/(1.75×hacking) × (100 − hackDifficulty)/100, 0, 1)`，再乘相关倍率。
- 单线程 hack 成功偷取当前资金的约 `(hacking − reqHack + 1)/hacking × (100 − hackDifficulty)/100 ÷ 240`（技能≈要求时约 0.4%）；按成功率结算，`hack` 失败不拿钱但有 25% 经验。
- 经验：每线程 `3 + 0.3 × baseDifficulty`（grow/weaken 成功执行给全额；hack 失败给 25%）。等级由 `hacking = floor(32×ln(exp+534.6)−200)` 决定；单次经验随 `baseDifficulty` 增加，实际经验/秒还取决于上式的动作耗时。
- 安全：成功 hack +`0.002`/线程，grow 最多 +`0.004`/线程，weaken −`0.05`/线程（受 `cpuCores` 影响，核心加成 `1+(cores-1)/16`）。远离最低安全会降低成功率并拉长时间。
- 成长：单线程 grow 的 log 增量 ≈ `min(ln(1+0.03/security), ln(1+0.0035)) × serverGrowth/100 × 相关倍率 × 核心加成`。因为存在上限，`n00dles`（成长值 3000）在最低安全时每线程约 **+11%**，不是无限指数；升级/换目标前先按实时安全算。
- 线程配比关系（单核、同一目标）：
  - 安全不漂移时，weaken 吞吐量约抵消 hack/grow 的安全增量：`weaken线程 ≈ 0.16×hack线程 + 0.1×grow线程`。
  - 资金接近上限时，grow 对数增长约抵消 hack 抽水；`n00dles` 成功率接近 100% 时约为 `grow线程 ≈ hack线程 / 8`。目标 `moneyAvailable` 与 `hackDifficulty` 可直接从实时状态读取。
- **终端加速动作**：手动终端 `hack` 用时约为脚本的 1/4；`grow`/`weaken` 约为 1/16；终端 `grow` 一次按 25 线程结算，终端 `hack` 成功会直接装上后门。它们受 `terminal.busy` 串行限制。

### 4.2 RAM 与脚本成本

- 脚本单线程 RAM = `1.6GB 基础 + 调用的 ns API 成本`；线程数线性放大。
- 单动作 worker（只调用一个主要 API）每线程约 `hack 1.70GB`、`grow 1.75GB`、`weaken 1.75GB`；在一个循环里调用多个 API 的脚本每线程可达 2.4GB 以上。
- 可用 RAM 来自 `home`、已 root 普通服务器和云服务器；`home RAM` 升级在软重置后保留，其他服务器与云服务器在安装 Aug 后清空/失效。多核服务器提高 grow/weaken 效果。
- 用 `/api/state` 的 `activeScripts`、`runtime.serverRam`、终端 `mem`/`free`/`ps` 核对占用；`script.run` 报 RAM/权限/文件错误时先看这三项。

### 4.3 金钱、投资与编程合约

- 金钱来源包括：入侵服务器、编程合约、犯罪、工作、Infiltration、Hacknet、股市等；各来源的可用条件与数值按实时状态。
- 云服务器成本约随 RAM 线性增长（`$55k/GB` 量级，受倍率影响）；home RAM 升级成本随升级次数指数增长，软重置后保留。具体价格与新增线程数按实时状态计算。
- **编程合约**：服务器上的 `.cct`（`contracts` 字段可见 `type/state/reward/rewardScaling/tries`）。
  - 解法：写脚本调用 `ns.codingcontract.attempt(answer, filename, host)`（该 API 10GB RAM，单线程脚本共约 11.6GB，需要腾出 RAM 或在 32GB 服务器上跑），或走原版终端/UI 弹窗。答错消耗尝试次数（通常 10 次）。
  - 奖励类型：`Money`、`FactionReputation`、`FactionReputationAll`、`CompanyReputation`。**回退规则**：声望类奖励若当前没有合格派系/工作，会转成金钱；金钱回退会再次做缩放，v3.0.2 实测一张难度 1 的 `FactionReputationAll` 合约在未加入派系时给了约 **$8.33M**。加入派系后，同类合约可给数百点派系声望（实测 `zer0` 合约给 CyberSec 833 点）。

### 4.4 派系、声望、Augmentation 与软重置

- **邀请**：关键服务器装后门会触发派系邀请（如 `CSEC` → CyberSec）；Hacking 50 起 home 会收到 `.msg` 提示主线派系。用 `faction.join(factionName)` 加入。
- **声望**：`faction.startWork(factionName, workType)`，`workType` 为 `hacking` / `field` / `security`；会同时设置专注（全速）。`hacking` 工作每周期基础声望约 `(hacking + intelligence/3)/975`，每秒 5 周期，随 Hacking 等级增长。`field/security` 看战斗/魅力属性。`faction.donate` 需派系 Favor ≥150。
- **购买 Aug**：`faction.purchaseAugmentation(factionName, augName)`。需同时满足派系声望与金钱；购买只进入 `queuedAugmentations`，**安装后才生效**。每购买一个普通 Aug，之后普通 Aug 的金钱价格乘约 1.9 倍。`NeuroFlux Governor` 可重复购买，还有独立的 `1.14^当前等级` 成本倍率，多次购买逐级叠加。购买前查清实时价格与顺序（源码 `AugmentationHelpers.getAugCost`）。
- **安装（软重置）**：`augmentation.install` / `game.installAugmentations`。会安装所有已购 Aug，然后：
  - 保留：已安装 Aug、`home` 上的文件、`home` RAM/核心、Source File、Favor、WSE/TIX 权限等。
  - 失去：属性/技能与经验（回到初始）、金钱、非 home 服务器上的文件/root/脚本、云服务器、Hacknet 节点、派系成员/声望（转 Favor）、工作、程序/TOR、股票等。
  - 安装前确认：想买的 Aug 已买好，`home` 上已保留需要长期使用的脚本/文本。安装后 `home` 文件与 RAM 保留，可重新 root 服务器并启动脚本。
- 不要把 `game.installAugmentations` 与 `game.reset` 混淆：前者是正常增强软重置，后者是清空重开。

### 4.5 里程碑与周目推进

官方 Milestones 主线：root `CSEC` → 后门 `CSEC` → 加入 CyberSec → 安装 CyberSec 全部 Aug → 加入/安装 NiteSec（`avmnite-02h`）→ The Black Hand（`I.I.I.I`）→ BitRunners（`run4theh111z`）→ 满足 `fl1ght.exe` 条件加入 Daedalus → 购买/安装 The Red Pill → 找到并攻克 `w0r1d_d43m0n`（世界守护进程，Hacking 需求约 3000+，5 端口）→ 击破当前 BitNode，获得跨周目 Source File。`fl1ght.exe` 的当前要求直接在游戏内运行它查看，不要背旧数值。

击破 BitNode 只保留 Source File、`home` 上的文件和 Intelligence 等，Aug/等级/资源重来；不同 BitNode 有不同规则/倍率与解锁系统（见 4.6 与第 6 节）。

### 4.6 BitNode 周目与终局循环

- **击破与结算**：摧毁当前 BitNode 的常用条件：加入 Daedalus、购买并安装 `The Red Pill`，随后找到并手动 hack/后门 `w0r1d_d43m0n`（世界守护进程；Hacking 约 3000+，受当前 `WorldDaemonDifficulty` 影响；5 个端口）。另一条路线：拥有 Bladeburner 并完成全部 Black Operations（Bladeburner 由 BitNode 6/7 或 Source File 6/7 解锁）。
- **摧毁后的保留**：只保留 Source File、`home` 上的文件与 Intelligence；Aug、等级、金钱、home RAM/核心、程序、派系、服务器等全部重置。对应 BitNode 的 Source File 升 1 级（1–3 级；SF12 无上限）。
- **BitVerse 选择**：击破后进入 BitVerse，可选择 BitNode 1–15，没有强制顺序；界面显示各源文件等级、将进入的 `BNx.y`（y 为下一源文件等级）以及该 BitNode 的倍率说明与高级选项。进入后想立刻离开可运行 `b1t_flum3.exe` 返回 BitVerse，当前周目进度丢失且不结算源文件。
- **反复通关**：可重新进入任意 BitNode 提升其 Source File 等级；除 SF12 外最高 3 级。各 BitNode 的规则与对应 Source File 效果如下（具体倍率以传送门界面/游戏内文档为准）：

| BitNode | 规则 / 机制 | Source File 效果 |
|---|---|---|
| 1 源之创世 | 无特殊规则或倍率修正 | 新 BitNode 的 home 初始 32GB RAM；全倍率 1/2/3 级 +16%/+24%/+28% |
| 2 地下世界的崛起 | 开放 Gang 帮派系统 | 其他 BitNode 可在指定 karma 条件下创建帮派；提升犯罪成功率/金钱与魅力 |
| 3 企业统治 | 开放 Corporation 公司系统 | 其他 BitNode 可创建公司（3 级解锁完整 API）；提升魅力与公司薪水 |
| 4 奇点 | 开放 Singularity API（脚本控制工作、购买、安装 Aug 等） | 其他 BitNode 可使用 Singularity API；RAM 成本按 1/2/3 级为 16x/4x/1x |
| 5 人工智能 | 引入永久属性 Intelligence | 其他 BitNode 保留 Intelligence；解锁 `Formulas.exe`、`getBitNodeMultipliers()` 与 Stats 倍率显示；提升黑客倍率 |
| 6 Bladeburners | 开放 Bladeburner 部门与行动 | 其他 BitNode 可使用 Bladeburner；提升战斗属性等级/经验倍率 |
| 7 Bladeburners 2079 | 开放 Bladeburner 部门与行动 | 其他 BitNode 可使用 Bladeburner 并强化其倍率；3 级加入部门时获得 `The Blade's Simulacrum` |
| 8 华尔街幽灵 | 初始 $250M；自带 WSE 会员与 TIX API；可做空股票、下限价/止损单 | 1/2/3 级分别永久解锁 WSE/TIX、做空、限价/止损单；提升 grow 倍率 |
| 9 黑客统治 | 开放 Hacknet Servers（产出 hash） | 1/2/3 级：解锁 Hacknet Servers、新 BitNode home 初始 128GB RAM、开局带升级过的 Hacknet Server；强化 Hacknet 产量/成本 |
| 10 数字碳基 | 开放 Sleeve 义体与 Grafting 移植 | 其他 BitNode 解锁 Sleeve 与 Grafting API；每级额外 +1 Sleeve |
| 11 大崩溃 | 经济危机规则：多数收入来源、服务器金钱与成长降低，weaken 更容易 | 提升公司薪水/声望与公司人脉收益；降低连续购买 Aug 的价格涨幅 |
| 12 递归 | 每次击破都会使该 BitNode 进一步变难 | 无等级上限；每级在任意 BitNode 开局获得等量 NeuroFlux Governor |
| 13 他们都是疯子 | 开放 Stanek's Gift（在 Chongqing 的 Church of the Machine God 接受，条件见游戏内） | 其他 BitNode 出现 Church of the Machine God；每级增大 Stanek 礼物尺寸 |
| 14 IPvGO 子网接管 | IPvGO 主题规则（IPvGO 本身开局即可从城市入口接触） | 强化 IPvGO 节点能量收益、解锁 `go.cheat` API、提高派系连胜人脉收益 |
| 15 暗网的秘密 | Darknet 主题；`The Red Pill` 不在 Daedalus，而在 Darknet 深处获取 | 1 级开局自带 TOR 与 `DarkscapeNavigator.exe` 并解锁完整 Darknet；2/3 级强化魅力、认证速度与 cache 收益 |

完整规则与倍率见游戏内文档 `source/src/Documentation/doc/en/advanced/bitnodes.md`、`sourcefiles.md` 及两份 `bitnode_recommendation_*_guide.md`。

## 5. 进度检查点与首个软重置

| 检查点 | 目标 | 可检查的完成标准 |
|---|---|---|
| 0 首次 root | 读状态、扫描网络、root `n00dles`、手动 hack 一次 | `n00dles` root；观察到 Hacking 经验/等级增长 |
| 1 首份自动化 | 写单动作脚本并持续运行，理解 grow/weaken 的必要性 | 有脚本 running（PID、在线时间/经验增长）；资金或等级高于起点 |
| 2 多服务器并行生产 | 随 Hacking 提升 root 更多 0 端口/1 端口服务器，把线程铺到多台机器；升级 home RAM 或买云服务器；Hacking 50 解锁程序 | ≥3 台服务器跑收益脚本；Hacking ≥50 且有/在造 BruteSSH.exe；完成过 home RAM 升级或购买云服务器；在线收益稳定 |
| 3 首次安装增强并恢复生产 | 后门 CSEC、加入 CyberSec、赚声望、买 Aug、准备并执行安装、恢复生产 | 已加入派系并获声望；已买 ≥1 个 Aug；已执行 Install Augmentations；重置后收益脚本在跑且倍率/属性可见提升 |
| 4 持续增强与系统探索 | 进行多轮“买 Aug → 安装”循环，并按可用入口自行选择系统探索 | 稳定自动化收益；完成一轮增强循环并有明显倍率成长 |
| 5 按里程碑推进周目目标 | 按游戏内 Milestones 推进并击破当前 BitNode | 完成对应 Milestones；击破 BitNode、获得 Source File |

**一次实测的首个软重置流程（样本，非固定步骤）**

1. root `n00dles` 后，用单动作 worker 使用已 root 服务器的 RAM；随 Hacking 升级 root 了 `foodnstuff`、`sigma-cosmetics`、`joesguns`、`nectar-net`、`hong-fang-tea`、`harakiri-sushi` 等 0 端口服务器（以实时技能/网络路径为准），并由 grow/weaken 线程维持目标资金与安全。
2. 解了 `hong-fang-tea` 上的声望类合约：当时未加入派系，奖励回退为 $8.33M；用这笔资金购买了 TOR（$200k）、Darkweb 的 `BruteSSH.exe`（$500k）并升级 home RAM。
3. Hacking 达到要求后 root 了 1 端口服务器 `neo-net`、`CSEC`（路径取自 `/api/state` 的服务器邻接图）；在 `CSEC` 上执行 `run BruteSSH.exe` → `run NUKE.exe` → `backdoor`，接受 CyberSec 邀请并开始 `hacking` 工作。
4. root `zer0` 后解其合约，获得 833 点 CyberSec 声望。
5. 购买顺序：`Neurotrainer I`（$4M）、`NeuroFlux Governor`（约 $1.43M）、`NeuroFlux Governor`（约 $3.09M），合计约 $8.51M；确认 `home` 文件保留后执行 `game.installAugmentations`，队列清空，安装结果为 Neurotrainer I Lv1 与 NeuroFlux Governor Lv2。随后重新 root `n00dles`、`foodnstuff` 并启动脚本，核对 `mults` 与在线收益。

## 6. 系统地图

| 系统 | 可用性 / 解锁条件 | 入口 / 操作 |
|---|---|---|
| 服务器、终端、脚本、RAM | 初始可用 | 终端 `scan/connect/run/scp`；脚本与 Netscript API；`docs/PLAY_GUIDE.md` 第 3–4 节；状态字段与公式见源码 |
| 程序、TOR、Darkweb、Tech Vendor、城市、旅行 | 初始可接触；端口程序在达到对应 Hacking 等级后可创建，或买 TOR 后在 Darkweb 购买；各城市地点可用 | `world.purchaseTor`、`world.buyDarkwebItem`、`world.purchaseServer`、`world.purchaseHomeRam`、`world.startProgramWork`、`world.travel`；v3 云 API 为 `ns.cloud.*` |
| Coding Contracts | 服务器存在 `.cct` 时可用 | `ns.codingcontract.*` 或终端/UI；奖励与尝试次数见 4.3 |
| 派系、声望、Augmentation | 收到派系邀请后可加入；软重置通过安装已购买的 Aug 执行 | `faction.join/startWork/purchaseAugmentation/donate`；`augmentation.install` |
| Hacknet | 节点购买入口可用；Hacknet Server 解锁条件：BitNode 9 或 Source File 9 | Character → Hacknet；`hacknet.purchaseHacknet` 等 action |
| 股市 WSE/TIX/4S | WSE 账户、TIX API、4S 数据可分别购买（需资金） | `ns.stock.*` 与 `stock.*` action |
| 工作、犯罪、大学、健身房、公司、Infiltration | 城市对应地点可用 | `world.startUniversityWork`、`world.commitCrime`、`world.applyForJob`、`world.initInfiltration` 等；犯罪会降低 karma |
| Go / IPvGO、Stanek's Gift | Go：从城市入口（New Tokyo DefComm、Sector-12 CIA 等）发现；Stanek：解锁条件为 BitNode 13 或 Source File 13（Church of the Machine God） | `go.*`、`stanek.*` action；`world.acceptStaneksGift` |
| Bladeburner、Corporation、Gang | Bladeburner 解锁条件：BitNode 6/7 或 Source File 6/7（另有条件见游戏内）；Corporation：BitNode 3 或 Source File 3；Gang：BitNode 2 或 Source File 2（其他 BitNode 另有 karma 条件，以游戏内为准） | `bladeburner.*`、`corp.*`、`gang.*` action |
| Sleeve、Grafting | 解锁条件：BitNode 10 或 Source File 10；Grafting 地点为 New Tokyo VitaLife | `sleeve.*` action；`world.startGraftingWork` |
| Darknet | 解锁条件：Source File 15 或拥有 `DarkscapeNavigator.exe` | `ns.dnet.*`；BN15 的 Red Pill 在此获取；与 Darkweb 商店不同 |
| BitNode、Source File、Red Pill | 完成 `fl1ght.exe` 条件可加入 Daedalus 并购买 The Red Pill；击破当前 BitNode 后获得 Source File 并进入新 BitNode | 游戏内 Milestones/Documentation；不同 BitNode 有不同规则/倍率；详见 4.6 |

各系统的详细说明与术语可查 `docs/PLAY_GUIDE.md` 第 5 节及游戏内 Documentation（`source/src/Documentation/doc/en/`，当前为中文）。

## 7. 诊断与验证

**每个检查点都要留下可检查证据**：新鲜 `/api/state` 的关键字段、终端输出、`activeScripts` 的 `onlineMoneyMade/onlineExpGained/onlineRunningTime`，以及行动前后的对比值。不要只凭“命令返回 ok”判断玩法动作已生效（计时动作与派系工作异步推进）。

| 症状 | 可检查项与处理 |
|---|---|
| 钱不涨/很慢 | 目标 `moneyAvailable` 是否被抽空、`hackDifficulty` 是否过高、成功率与在线线程；grow/weaken 线程配比；终端 `grow` 是可用动作之一 |
| 经验涨得慢 | 脚本是否在跑/在失败；目标按经验公式的 exp/耗时；grow/weaken 配比；派系 `hacking` 工作也提供经验 |
| 脚本立即退出/报错 | `mem` 与可用 RAM、目标 root、脚本文件是否在目标主机、语法与 `await`；看 `activeScripts` 的日志/错误与终端输出 |
| 无法 root / connect | `requiredHackingSkill`、所需端口数、端口程序是否在该目标上运行、`NUKE.exe`、网络邻接（从 `/api/state` 算路径或 `scan-analyze`） |
| 终端命令被拒 | `terminal.busy` 是否因 `backdoor/grow/run` 等计时动作占用；等状态空闲再发；看 `terminal.output` 的错误行 |
| 没收到派系邀请 | 对应服务器是否已 root 并 `backdoor`（如 CSEC）；home 的 `.msg`/提示是否出现；`fl1ght.exe` 条件是否满足 |
| 买了 Aug 没变强 | 区分 `queuedAugmentations` 与 `augmentations`；需执行安装；安装会重置大部分进度 |
| 脚本/状态突变 | 可能 `session` 变了（引擎重启/其他代理导入回退）或有人改了共享档；重新读 `/api/state`，检查文件/脚本/资金后恢复生产 |

常见机制而非 bug：`n00dles` 初始只有 $70k（上限 $1.75M），先 grow/weaken 属于正常机制；grow 有成长上限；hack 失败仍有 25% 经验；`connect` 不是全局传送；`cat` 会开 UI 对话框；软重置会停掉所有运行中的脚本并清除非 home 文件，`home` 文件保留，需要重新启动脚本。

## 8. 参考文档与源码索引

| 需要什么 | 去哪里 |
|---|---|
| 接口细节、命令/action 白名单、公开投影与按需查询、文件服务器 | `docs/API.md`；字段/同步契约与并发语义：`docs/PROTOCOL.md` |
| 完整中文玩法图鉴、v3.0.2 差异、常见卡点、来源 | `docs/PLAY_GUIDE.md` |
| 游戏内教程与规则（当前为中文） | `source/src/Documentation/doc/en/help/getting_started.md`、`help/faq.md`、`basic/*.md`、`advanced/*.md`、`programming/*.md` |
| Netscript API 签名与 RAM 成本 | `source/src/ScriptEditor/NetscriptDefinitions.d.ts`、`source/src/Netscript/RamCostGenerator.ts` |
| 入侵/成长/安全/时间公式 | `source/src/Hacking.ts`、`source/src/Netscript/NetscriptHelpers.tsx`、`source/src/Server/ServerHelpers.ts`、`source/src/Server/data/Constants.ts` |
| Aug 价格/效果/安装重置 | `source/src/Augmentation/Augmentations.ts`、`source/src/Augmentation/AugmentationHelpers.ts` |
| 派系邀请/工作/声望/捐赠 | `source/src/Faction/FactionInfo.tsx`、`source/src/Faction/FactionHelpers.tsx`、`source/src/PersonObjects/formulas/reputation.ts` |
| 编程合约题目与奖励 | `source/src/CodingContract/contracts/`、`source/src/PersonObjects/Player/PlayerObjectGeneralMethods.ts` |
| Milestones 主线 | `source/src/Milestones/Milestones.ts`；游戏内帮助/里程碑 |
| BitNode 规则、源文件与周目选择 | `source/src/Documentation/doc/en/advanced/bitnodes.md`、`sourcefiles.md`、`bitnode_recommendation_short_guide.md`、`bitnode_recommendation_comprehensive_guide.md` |
| action 的参数与真实行为 | `source/src/headless/actions/`；终端命令：`source/src/Terminal/commands/` |
| 服务启动、开发、当前工作区状态 | `README.md`、`docs/DEVELOPMENT.md`（开发/运维任务再读） |

当文档与实测不一致时，依次以：实时 `/api/state` 与终端输出 → 游戏源码实现 → 游戏内 Documentation → 社区攻略 为准。
