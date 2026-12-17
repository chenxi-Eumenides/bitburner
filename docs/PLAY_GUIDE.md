# Bitburner 新手上路与阶段目标指南

本指南面向第一次打开 Bitburner v3.0.2 的玩家，结合官方内置文档、官方仓库最新说明与社区常见新手路线编写。**网上很多旧攻略基于 v1/v2（例如 `.script`、`ns.purchaseServer`、旧版股票 API），已不适用于 v3；凡有出入，以游戏内 Documentation 和文末“版本差异”为准。** 目标不是把全部内容一次塞给你，而是让你始终知道：

1. **这游戏在玩什么、最终目标是什么**；
2. **现在能做什么、下一步做什么**；
3. **什么情况算完成了当前阶段**；
4. **遇到问题该在游戏里/文档哪里查**。

> 本服务的说明：服务端持续运行游戏和脚本，浏览器只是原版中文界面镜像；多客户端共享同一存档，刷新/断线不会停止游戏。当前新档由无头引擎创建，原版交互式教程默认已直接结束，因此请直接按本指南从“阶段 0”开始。自动化/API 接入见 [`API.md`](./API.md)。

---

## 1. 一句话认识 Bitburner

Bitburner 是赛博朋克题材的**增量/放置 RPG + 编程自动化游戏**。官方设定中，你身处被 Enders 创造的一个个模拟现实 **BitNode** 中；你从一台只有 8GB RAM 的家用电脑起步，在终端里入侵服务器赚取金钱与经验，编写 JavaScript（Netscript）脚本自动执行入侵、成长和削弱，随后建立服务器网络、加入派系、购买增强（Augmentation），通过“安装增强”软重置角色换取永久成长。最终目标是夺取 Red Pill、攻破当前 BitNode 的 `w0r1d_d43m0n`，获得跨周目生效的 **Source File**，再进入新的 BitNode。

- 你**不需要**很会编程才能玩：初期可以手动执行终端命令，边玩边学。
- 但游戏真正好玩的地方是**写脚本让收益自动滚起来**；中后期内容大多围绕“写/优化自动化策略”。
- 这游戏没有固定线性剧情结局；官方用 **Milestones（里程碑）** 给出一条主线目标链。

### 三层目标

| 层级 | 目标 | 说明 |
|---|---|---|
| 当前阶段（本 BitNode） | 从入侵 `n00dles` 起步 → 建立收益脚本和服务器网络 → 加入派系拿 Augmentation → 安装增强变强 → 获得 Red Pill 并击破 BitNode | 这是一个不断“变强 → 软重置 → 更快变强”的循环 |
| 长期成长（跨周目） | 击破当前 BitNode 后获得 **Source File**，永久解锁/强化能力，进入新的 BitNode | BitNode 有不同规则/倍率；1 号 BitNode（默认）是新手起点 |
| 玩家目标 | 学习 Netscript/API、优化脚本、探索各玩法系统 | 官方没有唯一最优解，自动化方式由你决定 |

---

## 2. 界面地图：什么东西在哪里看

左侧导航栏（中文汉化只翻译界面标签，终端命令和脚本 API 仍是英文）：

| 页面 | 用途 | 什么时候用 |
|---|---|---|
| **终端 Terminal** | 输入命令、连接/入侵服务器、运行程序与脚本 | 最常用；不知道干什么先来输 `help` |
| **脚本编辑器 Script Editor** | 编辑 `.js/.jsx/.ts/.tsx` 脚本与文本文件；Monaco 编辑器 | 写自动化脚本 |
| **运行中的脚本 Active Scripts** | 查看所有服务器上运行的脚本、在线收益/经验速率；可杀脚本、打开日志窗 | 检查“钱为什么没涨/脚本是否在跑” |
| **创建程序 Create Programs** | 花时间创建 `.exe` 程序（开端口、自动连接等） | 黑客等级到 50 后开放 |
| **角色 / 属性 Stats** | 查看各属性、倍率、Hacking 等级与经验、当前工作等 | 判断升级目标、查看永久倍率 |
| **派系 Factions** | 接受邀请、加入派系、工作赚声望、买 Augmentation | 中前期开始 |
| **增强 Augmentations**（角色/ faction 页面内） | 购买/安装 Augmentation | 决定何时软重置 |
| **Hacknet 网络** | 购买/升级 Hacknet 节点，获得被动收入与 hash | 有余钱后 |
| **世界 / 城市 / 旅行** | 六座城市地图、公司、大学、健身房、医院、Tech Vendor、Travel Agency、股市等 | 找工作/训练/买 TOR/买云服务器/旅行 |
| **帮助 Help** | 游戏内入门说明与命令帮助 | 不清楚系统时 |
| **里程碑 Milestones** | 官方主线目标列表与完成状态 | 不知道“下一步目标是什么”时 |
| **文档 Documentation** | 官方内置手册（终端、脚本、RAM、派系、增强、股市等） | 最权威的机制查询入口 |
| **成就 Achievements** | 各种挑战/收集目标 | 想找额外目标 |
| **设置 Options** | 界面、数值显示、远程 API、主题、快捷键、存档等 | 调整体验；不要把游戏难度设置误认为进度 |

### 游戏内查询优先顺序

1. **不知道现在能做什么** → 打开「里程碑 Milestones」看下一条未完成目标；再打开「角色 Stats」「创建程序」「派系」看有没有新解锁。
2. **不知道某个系统/名词** → 游戏侧栏「文档 Documentation」对应章节（本指南就是它的中文提炼）。
3. **不知道某个终端命令** → 终端输入 `help`，或 `help 命令名` 看用法。
4. **不知道服务器情况** → 先 `connect 主机名` 再在终端输入无参 `analyze`（只分析当前连接的服务器），或用 `scan-analyze 2` 看网络概览；脚本里用 `ns.getServer...`。
5. **不知道脚本要多少内存/为什么跑不起来** → `mem 脚本名`、`free`；编辑器工具栏会显示 RAM，或看 Active Scripts 报错。
6. **不知道存档/接口** → 本项目的 [`API.md`](./API.md) 与 [`PROTOCOL.md`](./PROTOCOL.md)；正常游玩不需要看它们。

---

## 3. 核心循环与核心术语

### 3.1 入侵服务器四件事

对每台服务器，你主要关心：

| 概念 | 含义 |
|---|---|
| `requiredHackingSkill` | 需要的最低 Hacking 等级（`analyze` 里显示） |
| 开放端口需求 | `NUKE.exe` 需要目标已有足够端口打开；不足时先运行端口程序 |
| Root 权限（hasAdminRights） | 有 root 后才能 `hack/grow/weaken` 和运行脚本；`NUKE.exe` 或端口程序 + `run NUKE.exe` 获得 |
| 安全等级 & 金钱 | 服务器有最低安全等级和最大金钱；`hack` 偷钱但会提高安全等级并减少金钱，`grow` 增加金钱但提高安全等级，`weaken` 降低安全等级 |

核心 API/命令对应：

- `hack(target)`：按成功率偷取一定比例金钱，获得经验；手动终端 `hack` 比脚本里的 `ns.hack` 快。
- `grow(target)`：提高目标当前金钱（接近上限才值得 hack）。
- `weaken(target)`：降低目标安全等级（越接近最低值，hack 成功率/偷钱比例越好）。
- `nuke(target)` + 端口程序（`BruteSSH.exe`、`FTPCrack.exe`、`RelaySMTP.exe`、`HTTPWorm.exe`、`SQLInject.exe`）：取得 root / 打开端口。

**脚本运行前必须有 root 权限且目标脚本文件在该服务器上（`scp` 复制或 `ns.scp`/`ns.exec`）。**

### 3.2 脚本与 RAM

- 脚本不是“越写越长越好”：**每个 `ns.xxx` 调用都要消耗 RAM**，脚本占用 RAM = 单线程 RAM × 线程数。
- 每台服务器有独立 RAM；家用电脑 `home` 初始 8GB；其他服务器有 16/32/64GB 等。
- `run 脚本.js -t N` 或 `ns.exec(脚本, host, N, ...args)` 用 N 个线程运行；对 `hack/grow/weaken`，线程数越高效果越强、耗时不变。
- 无限循环里**必须 `await` 耗时操作**（`ns.hack/grow/weaken/sleep` 等），否则脚本会空转报错/瞬间结束。
- 编辑器保存快捷键 `Ctrl+S`，运行快捷键 `Ctrl+Q`（可在设置里改）。

### 3.3 钱、经验与时间

- 你的金钱、Hacking 经验、属性是角色共享的；脚本在后台持续运行，即使关闭浏览器，本服务端也会继续推进并在重启时按原版结算离线收益。
- 早期最缺的是 **RAM** 和 **Hacking 等级**；金钱优先用于扩大生产能力，不要一开始全砸进昂贵增强。
- 不要长时间空等：可以同时用脚本刷钱 + 角色学习/工作/犯罪赚经验，或探索其他系统。

---

## 4. 阶段路线图：每一步做什么、何时算完成

下面把官方里程碑（Milestones）与社区新手路线融合成可执行的阶段。**每一阶段的“完成标准”都给了可检查的结果**；完成后再进入下一阶段，不必提前焦虑后期系统。

### 阶段 0：认识终端与第一台服务器（约 5–15 分钟）

**目标**：会用终端侦察、连接、拿 root、手动入侵；知道界面各页面在哪。

1. 打开「终端」，输入 `help`、`scan` 看当前网络。
2. 输入 `connect n00dles` 连到目标，再输入无参 `analyze`：查看所需 Hacking 等级（1）、需要打开的端口数（0）、当前金钱（$70,000，非上限）与安全等级（最低 1）。
   - 终端 `analyze` / `hack` / `grow` / `weaken` 都**不带目标参数**，作用于当前连接的服务器；`scan-analyze 2` 可以看多台服务器概览。
3. 仍连接在 n00dles 上时输入 `run NUKE.exe`（`home` 初始自带 `NUKE.exe`）→ 再输入 `analyze` 确认 **Root Access: YES**。
4. 输入无参 `hack` 手动入侵一次（第一次可能需要几十秒，期间可以做别的；`home` 命令可回到 home）。即使失败也会获得少量经验。
5. 逛一遍左侧各页面，知道「运行中的脚本」「文档」「里程碑」「角色」「城市」在哪。

**完成标准（打勾）**
- [ ] `scan`（或 `scan-analyze 1`）能看到 `n00dles`。
- [ ] 已 `connect n00dles` 并拿到 root：在 n00dles 上 `analyze` 显示 Root Access YES（`scan-analyze` 也能看到 Root Access）。
- [ ] 至少手动执行过一次无参 `hack`，知道 Hacking 经验会增长（成功才拿钱，失败也有经验）。

### 阶段 1：第一份自动化脚本（约 15–30 分钟）

**目标**：创建并保存 `first-hack.js`，让它自动循环 `weaken → grow → hack` 刷 `n00dles`，并在「运行中的脚本」看到它。

代码（在编辑器里新建 `first-hack.js`，或终端 `nano first-hack.js`）：

```js
/** @param {NS} ns */
export async function main(ns) {
  const target = "n00dles";

  while (true) {
    const minSec = ns.getServerMinSecurityLevel(target);
    const maxMoney = ns.getServerMaxMoney(target);

    if (ns.getServerSecurityLevel(target) > minSec) {
      await ns.weaken(target);
    } else if (ns.getServerMoneyAvailable(target) < maxMoney) {
      await ns.grow(target);
    } else {
      await ns.hack(target);
    }
  }
}
```

操作：

1. 编辑并保存（`Ctrl+S` 或 Save 按钮）。
2. 终端 `home`（确保在 home），执行 `mem first-hack.js` 看单线程 RAM（实测约 **2.40GB**，以 `mem` 显示为准）。
3. 执行 `run first-hack.js -t 3` 或编辑器 Run 按钮（默认单线程）。8GB 的 home 可跑 3 线程（3 × 2.40GB = 7.20GB，剩 0.8GB）；用 `run first-hack.js -t 2` 等也可，超过 RAM 会报错。
4. **重要预期管理**：`n00dles` 初始当前金钱只有 **$70,000**，而金钱上限是 **$1,750,000**（约 4%），安全等级已是最低 1。所以 `first-hack.js` 第一轮不是直接 `hack`，而是：
   - 先执行 `grow`（Hacking 1 级时约 2 分 37 秒）；
   - 金钱补高后安全等级略升，接着执行 `weaken`（约 3 分 17 秒）；
   - 之后才进入 `hack`。
   因此**前几分钟玩家资金可能一直停留在约 $1,262 不变**，这是正常的；grow/weaken 也会给 Hacking 经验。判断脚本是否正常：看「运行中的脚本」里 `first-hack.js` 的 PID 在运行、在线时间/经验在涨（测试中前几分钟经验从 0 涨到约 10.7），不要因为没立刻进钱就杀脚本。
5. 打开「运行中的脚本」确认 `first-hack.js` 正在运行（点开 `home` 行可看到脚本名/PID/线程/RAM）。
6. 可选加速：去「城市」→ Sector-12 地图上的 **Rothman University（U 标记）** 点击 `Study Computer Science (free)` 免费学习，1 经验/秒，提升 Hacking 等级以缩短入侵/成长时间。

> 说明：本服务新档实际起始资金显示约 $1,262（以界面为准），完成标准里的“高于起始值”即可。

**完成标准（阶段目标）**
- [ ] `home` 上存在已保存的 `first-hack.js`（文件可在终端 `ls` 或编辑器中确认）。
- [ ] `first-hack.js` 正在「运行中的脚本」中显示（有 PID、不再立刻报错退出）。
- [ ] 已产生第一笔可见成长/收益：已观察到 **Hacking 经验增长或等级提升**（打开「角色/属性」确认），或资金已高于起始值（约 $1,262）。注意首批资金可能在 grow/weaken 数分钟后才出现。
- [ ] 能解释：为什么不能一直 `hack` 而不 `weaken/grow`？（安全等级升高、金钱耗尽，收益变差）

> 提示：初始 Hacking 1 级执行一次 grow 约 2.5 分钟、weaken 约 3 分钟、hack 约 1 分钟；本阶段重点是“跑通自动化流程并让它持续运行”，不是马上暴富。等级上去后速度会加快。

### 阶段 2：扩大网络与生产规模（早期主体）

**目标**：利用更多服务器 RAM 并行跑脚本，开始自动化购买云服务器/升级 home RAM，进入“钱生钱”。

1. 用 `scan-analyze 2` 找 0 端口且等级够的服务器（如 `foodnstuff`、`sigma-cosmetics`、`joesguns` 等，网络随机但名字固定）。`connect 主机名` 后先 `run NUKE.exe` 拿 root（否则脚本无法运行），再在 home `scp first-hack.js 主机名`，连接对方后 `run first-hack.js -t N`（按对方 RAM 与脚本 RAM 算线程数；终端 `scp`/`run` 主机名是参数，不同于 `hack/analyze`）。
2. 用 `free` 查看网络总空闲 RAM，`ps` 查看所有脚本；把脚本复制到新 root 的服务器并行运行。
3. 当 Hacking 等级达到 50：解锁「创建程序 Create Programs」页面，先创建 `BruteSSH.exe`（开 SSH 端口，创建约 10 分钟，进度可保存/挂机）。之后可创建其他程序：AutoLink（Hacking 25，可点击 `scan-analyze` 里的主机名自动连接）、DeepScan/ServerProfiler（75）、FTPCrack（100）、RelaySMTP（250）、HTTPWorm（500）、SQLInject（750），以当前版本游戏内所需等级为准。存够 $200,000 可在 Tech Vendor 买 TOR 路由器，随后能在 Darkweb 用 `buy` 买程序或探索 Darknet。
4. 有钱后优先升级 **home RAM**（城市 → Tech Vendor，如 Sector-12 的 Alpha Enterprises，`Upgrade 'home' RAM`）与购买 **云服务器**（同一页面，2GB 约 $110k 起，可运行更多脚本线程）。写一个自动购买云服务器的脚本很值得（用 `ns.cloud.getServerNames/getServerLimit/getServerCost/purchaseServer`，v3 的云 API 在 `ns.cloud` 命名空间下）。官方入门攻略建议早期把 home RAM 升到至少 128GB——这是攻略建议而非硬性规则，但能显著提升脚本并发。
5. 余钱可探索 Hacknet 节点（被动收入；早期只升 level 即可，不要单独指望它支撑推进）、犯罪/打工（The Slums 犯罪早期收益可观，但成功率和收益看对应属性；犯罪会降低 karma），或买更好目标所需程序；`home` 的 Autoexec 可自动启动启动脚本（Options → System → Autoexec Script + Args）。

**完成标准**
- [ ] 至少有 **3 台以上**服务器在跑你的收益脚本（含 home 或云服务器）。
- [ ] Hacking 等级达到 50，已开始创建 `BruteSSH.exe` 或已有它。
- [ ] 完成过一次 home RAM 升级或购买过一台云服务器（或已用脚本自动购买）。
- [ ] 「运行中的脚本」能看到稳定的在线收益速率（$/sec），即使关闭页面服务端也继续推进。

### 阶段 3：派系、声望与第一次增强（前中期核心）

**目标**：加入第一个派系，赚取声望，买并**安装**第一批 Augmentation，体验软重置循环。

1. 达到 Hacking 50 后留意 home 的邮件文件（如 `csec-test.msg`，可在 home 用 `ls`/`cat 文件名` 看；`cat` 会弹出内容窗口）。按提示找对应服务器（如 `CSEC`），root 后 `backdoor` 安装后门，收到派系邀请。去「派系」接受邀请。
   - 官方里程碑主线：CSEC → CyberSec；NiteSec；The Black Hand；BitRunners；再通过 `fl1ght.exe` 加入 Daedalus。
2. 在派系页面选择工作（Hacking Contracts / Field Work / Security Work）赚声望；也可以捐赠金钱换声望。工作期间可“同时做别的事”（速度降低），取消无惩罚。不同工作看不同属性。
3. 声望和金钱足够后，在派系页面购买 Augmentation（每个派系卖的不同；声望不够/有前置条件的会锁定）。
   - **重要规则**：购买后必须“安装”才生效；每购买一个 Augmentation，后续购买价格会显著上涨（官方指南写约 +90%，游戏内说明/不同版本有“约翻倍”的表述，源码为约 1.9 倍；记住“越买越贵、安装后恢复原价”即可），所以通常先买最贵/最想要的，再买便宜的；同一 Aug 通常只能买一次（`NeuroFlux Governor` 可无限重复购买）。
   - 推荐早期优先投资 home RAM/云服务器，再买增强；增强 multiplier 会乘算，越堆越强。
4. 准备好了就到「角色 → 增强」或 Faction 页面点击 **Install Augmentations** 进行软重置。
   - **何时安装**：官方没有规定必须攒多少个；官方新手攻略建议先升级 home RAM/扩大生产，再买第一批增强（如 `Neurotrainer I`、`BitWire` 和若干级 `NeuroFlux Governor`）。社区常见经验是第一次攒约 **8–20 个**有意义的 Augmentation 再安装，避免刚装一两个就丢掉积攒的等级/资源；这是社区建议，不是硬规则。安装前建议先写好启动脚本，并导出/备份存档（本服务端还有最近 3 份快照，见 API 文档）。
   - 安装前尽量把会被清空的钱花在不会被清空的项目上（如 home RAM/核心升级）。

安装增强的**保留/失去**（官方规则）：

| 会失去 / 重置 | 会保留 |
|---|---|
| 属性/技能等级、金钱、除 home 外所有服务器上的脚本、云服务器、Hacknet 节点、公司/派系声望（声望会转成 Favor）、工作与派系成员身份、程序、股票、TOR 路由器 | 已安装的 Augmentation、home 上的脚本、home RAM/核心升级、WSE 账户与 TIX API 访问权限、Source File（永久）、Favor |

> 已购买的 Augmentation 会在安装时全部一起安装并生效；安装后 Aug 购买价格恢复原价。

> 软重置前建议：写好一个 `startup.js` 自动重新部署脚本，安装后一键恢复生产；并确认你买好了这一轮想装的增强再点安装。

**完成标准**
- [ ] 已加入至少一个派系（如 CyberSec），完成过派系工作/声望获取。
- [ ] 已购买至少一个 Augmentation。
- [ ] 已执行过一次 **Install Augmentations** 软重置，重置后重新跑起收益脚本并能看到角色属性/倍率提升。
- [ ] 理解“购买 ≠ 生效；安装才会生效并重置”。

### 阶段 4：中期系统选择（不要全学，按兴趣选）

到这一阶段你已经能自给自足，游戏开始展开多个系统。**每次选 1–2 个系统深入了解即可**，其余知道入口和作用：

| 系统 | 入口 / 何时接触 | 作用 |
|---|---|---|
| Coding Contracts 编程合约 | 服务器上出现 `.cct` 文件；终端或脚本处理 | 解编程题换钱/声望/研究等奖励 |
| Stock Market 股市 | 城市地图 World Stock Exchange；需先买 WSE 账户，TIX API/4S 数据（v3 起独立购买） | 用资金交易获利/做空；有风险，先了解机制 |
| Hacknet | Character → Hacknet；有余钱时 | 买节点/升级产生被动收入与 hash；Hacknet Server 需 BitNode 9 或 Source File 9 解锁 |
| Bladeburner | BitNode 6/7 或 Source File 6/7 解锁（另有条件见游戏内） | 行动、技能、城市清剿，是另一条可击破 BitNode 的成长线 |
| Corporation 公司 | BitNode 3 或 Source File 3 解锁；启动资金较高 | 经营公司、部门/产品/市场/股票，大型经营系统 |
| Gang 帮派 | BitNode 2 或 Source File 2 解锁；其他 BitNode 还需 karma ≤ -54000 | 招募成员、分配任务/装备、领地，赚声望与钱 |
| Sleeve 义体 | BitNode 10 或 Source File 10 解锁 | 多个可独立工作/训练的义体，可穿 Aug；义体增强不随软重置清空 |
| Stanek's Gift | BitNode 13（重庆 Church of the Machine God）/ SF13 | 网格放置碎片产生加成（加入条件见地点说明） |
| Go / IPvGO | 从 New Tokyo DefComm 或 Sector-12 CIA 等入口发现；后期含 SF14 加成 | 围棋式棋盘 Subnet 玩法，有独立收益与策略 |
| Darknet | 很后期，需 Source File 15 或有 `DarkscapeNavigator.exe`（TOR 后可买） | v3 深层网络：破解密码、迁移、开 cache 与收益；BN15 中 Red Pill 藏于此 |
| Infiltration | 城市公司地点里的“潜入” | 小游戏获取公司情报/声望/金钱 |
| Grafting 移植 | BitNode 10 / Source File 10；New Tokyo VitaLife | 用金钱/时间直接移植 Augmentation，另带 debuff 与特殊增强机制 |

**完成标准（中期）**
- [ ] 至少能稳定运行一套自动赚钱/自动启动脚本，资金达到可购买多套增强的量级。
- [ ] 至少深入体验过一个中期系统（比如股市/合约/Hacknet/Bladeburner 等），并知道其余系统的入口。
- [ ] 完成多轮“买增强 → 安装重置”循环，Hacking 等级和收益明显提升。

### 阶段 5：Red Pill、击破 BitNode 与 Source File（主线终点）

官方里程碑最后一条主线：

1. 完成 `fl1ght.exe` 的要求（jump3r 会在游戏早期通过消息把该程序加到 home；运行它可查看加入 Daedalus 的进度：约 30 个 Augmentation、$100b 资金、Hacking 2500 或四项战斗属性 1500；满足后获得 Daedalus 派系邀请）→ 加入 **Daedalus**。
2. 在 Daedalus 赚取大量声望（声望够后购买，通常还需声望条件）并购买特殊增强 **The Red Pill**。
3. 安装 The Red Pill 后，找到并攻克 **`w0r1d_d43m0n`**（世界守护进程；需要极高 Hacking，约 3000+，具体以游戏内 analyze 为准；可用终端/脚本扫描查找），完成最终入侵/后门。安装 Red Pill 后，也可通过后门/入侵路线达成 Milestones 最后一项。
4. 击破当前 BitNode 后进入 BitVerse，结算并授予对应 **Source File**（每击败一次可升级对应 SF，多数最高 3 级）。**摧毁 BitNode 时只保留 Source Files、home 上的脚本和 Intelligence**；Augmentation、home RAM 升级等都会被清空，重新开始。默认推荐先通关 BitNode 1（Source Genesis，无特殊修正、教学关）；之后没有唯一最优顺序，可按游戏内 BitNode 推荐指南选择。

**完成标准**
- [ ] 完成「里程碑」中的 CSEC / NiteSec / The Black Hand / BitRunners / Daedalus 主线相关项。
- [ ] 获得并安装 The Red Pill。
- [ ] 击破 `w0r1d_d43m0n`，获得至少 Source File 1（在 Augmentations 页面可查看已有 Source File）。
- [ ] 知道下一步可进入新 BitNode，重新走循环但带着永久增强。

---


### 官方里程碑（Milestones）完整主线

游戏内「帮助 → 里程碑」会把主线目标逐条列出（源码 `Milestones.ts`）。当你迷茫“接下来该做什么”，直接看这里：

1. 获得 `CSEC` 的 root 权限；
2. 在 `CSEC` 安装后门；
3. 加入 `csec-test.msg` 提示的派系（CyberSec）；
4. 安装 CyberSec 的全部 Augmentation；
5. 加入 `nitesec-test.msg` 提示的派系（NiteSec，通常对应 `avmnite-02h`）；
6. 安装 NiteSec 的全部 Augmentation；
7. 加入 `j3.msg` 提示的派系（The Black Hand，通常对应 `I.I.I.I`）；
8. 安装 The Black Hand 的全部 Augmentation；
9. 加入 `19dfj3l1nd.msg` 提示的派系（BitRunners，通常对应 `run4theh111z`）；
10. 安装 BitRunners 的全部 Augmentation；
11. 完成 `fl1ght.exe`（即满足条件加入 Daedalus）；
12. 安装 Daedalus 的特殊 Augmentation（**The Red Pill**；在 BitNode 15 中改为在 Darknet 找 Red Pill）；
13. 安装最终后门，解放自己（击破 `w0r1d_d43m0n`/完成 BitNode）。

> 说明：这些“加入派系被暗示的消息文件”会保存在 home 上，用 `ls` 找、`cat 文件名` 查看；找不到服务器时用 `scan-analyze` 找路径。主线不是限时任务，你可以按自己的节奏探索支线（股市、公司、Hacknet 等）。

### 社区经验与官方规则的区分

- **官方明确规则**：hack/grow/weaken 机制、端口/NUKE 规则、安装 Aug 的保留/失去清单、摧毁 BitNode 只保留 Source File/home 脚本/Intelligence、Daedalus/Red Pill 流程、Milestones 列表。
- **官方攻略建议**（Getting Started 作者建议，不是系统强制）：早期优先 home RAM/云服务器再考虑 Aug；home RAM 建议至少 128GB；先买最贵的 Aug；开一个自动部署/自动购买脚本。
- **社区共识（非硬规则）**：第一次安装 Aug 前攒约 8–20 个有意义增强再重置；把 EHT 拆成 weaken/grow/hack 单动作脚本 + 主控调度；用 `ns.getHackTime/getGrowTime/getWeakenTime` 或 Formulas 计算批处理配比（没有固定 hack:grow:weaken 数值）；早期 Hacknet 只升 level；安装前导出存档备份。不同流派没有绝对对错。

### v3.0.2 版本差异与过时攻略信号

看到以下旧写法请以当前游戏内 Documentation 和 API 为准：

- `.script` 文件、无 `ns` 前缀的 NS1 写法已被移除（v3 仅 Netscript 2）——旧中文指南常踩这个坑。
- `ns.purchaseServer()`/`ns.getPurchasedServers()` 已迁移到 **`ns.cloud.*`**；云服务器成本/升级用 `ns.cloud`。
- 股票 API 已统一为 `ns.stock.*`，TIX API 与 WSE 账户在 v3 起可独立购买。
- `RelaySMTP.exe` 的 Hacking 要求为 250（不是旧版的 150）；AutoLink 25、DeepScan/ServerProfiler 75、FTPCrack 100、HTTPWorm 500、SQLInject 750。
- Hacknet 入口在 **Character → Hacknet**（不在 Hacking 分组）。
- v3 新增/改动了 **Darknet**（`DarkscapeNavigator.exe`、`ns.dnet.*`）；不要把 darkweb 当作旧攻略里的可 hack 服务器。
- Infiltration、BitNode 倍率/程序数值在 v3 有平衡调整；旧 readthedocs（1.6.4）和 Fandom Wiki 只可查名词，数值不要照抄。

## 5. 系统图鉴（快速查“这是什么”）

| 系统 | 一句话说明 | 何时/在哪接触 |
|---|---|---|
| Terminal 终端 | 输入命令控制服务器、运行程序/脚本 | 全程，左侧「终端」 |
| Servers 服务器/网络 | 每台服务器有等级/端口/安全/金钱/RAM；`home` 是你的起点 | 全程；`scan`、`analyze`、`scan-analyze` |
| Hacking 属性 | 决定可入侵目标、速度、成功率、偷钱比例 | 全程；「角色/属性」 |
| Scripts/Netscript | 用 JavaScript 写自动化；API 在编辑器和 Documentation 里 | 阶段 1 起；「脚本编辑器」 |
| RAM | 脚本资源上限；升级 home RAM 是最保值的早期投资 | 全程；`mem`、`free`、TechVendor |
| Programs 程序 | `.exe`：NUKE/开端口/AutoLink 等；可创建或 Darkweb 买 | Hacking 50 解锁创建；城市 TechVendor 买 TOR 后 Darkweb |
| Factions 派系 | 工作赚声望，购买该派系独有 Augmentation，提供主线推进 | Hacking 50 左右收到邀请/安装后门 |
| Reputation 声望 | 派系购买增强的门槛；安装增强后转成 Favor（保留少量） | Factions 页面 |
| Augmentations 增强 | 永久倍率，购买后需安装；安装会软重置 | 阶段 3 起；Factions / Augmentations |
| Hacknet | 花金钱升级节点，被动产钱/产 hash | 早期有余钱即可；侧栏 Hacknet |
| World/Cities | 六城市：公司、大学、健身房、医院、TechVendor、TravelAgency、Slum、股市等 | 城市页/旅行 |
| Stats/Work/Companies | 属性、工作赚钱/经验/公司声望；大学训练、健身房训练 | 城市地点；侧栏角色 |
| Crimes | Slums 犯罪：快速赚小钱与经验，降低 karma（部分派系要求低 karma） | 城市 The Slums |
| Coding Contracts | `.cct` 编程题，提交拿奖励 | 中期；终端查看/脚本处理 |
| Stock Market | WSE 股票交易、做空、TIX/4S 数据 | 中期；城市股市 |
| Infiltration | 公司潜入小游戏，拿情报/钱/声望 | 城市公司地点；高风险高回报 |
| Sleeve | 多个可独立工作/训练的义体槽 | 中后期 Source File/BitNode 解锁 |
| Bladeburner | 反恐/打击犯罪行动、技能与城市系统 | 中后期对应 Source File/BitNode |
| Corporation | 建立公司、部门/产品/市场/股票经营 | 后期对应 Source File/BitNode，需大额资金 |
| Gang | 招募帮派成员、任务、装备、领地战争 | 后期对应 Source File/BitNode + 低 karma 条件 |
| Stanek's Gift | 网格放置碎片获得增益 | 后期对应 Source File/BitNode；城市 Church of Stanek |
| Go / IPvGO | 围棋式棋盘策略小游戏/Subnet | 后期解锁；侧栏 Go |
| Grafting | 移植系统（Source File 10 / 对应 BitNode） | 中后期 |
| Darknet | 深层网络破解，Source File 15 或 DarkscapeNavigator | 大后期 |
| Achievements / Milestones | 收集/挑战/主线阶段目标 | 全程，迷茫时看 Milestones |

---

## 6. 常见卡点与排查

| 症状 | 原因 / 解决 |
|---|---|
| 终端 `hack`/脚本不涨钱 | 目标没钱了或安全等级太高：先 `grow` 补钱、`weaken` 降安全；目标需要有 root |
| `NUKE.exe` 失败 / 不能 root | Hacking 等级不足，或开放端口数量不够：先 `connect 目标`，在目标上运行对应端口程序（`run BruteSSH.exe` 等，终端里作用于当前连接）再 `run NUKE.exe`；用无参 `analyze` 查看当前目标要求 |
| 脚本启动失败 / 找不到文件 | 文件不在当前服务器：`scp 脚本 目标`；脚本需要有 root 权限；检查 `run` 时的当前服务器（`home` 命令回家） |
| 报 RAM 不足 | `free` 看空闲 RAM，`mem 脚本.js` 看单线程占用；减少线程数 `-t`、杀脚本 `kill`、升级 home RAM 或买云服务器 |
| 脚本一启动就退出/报无限循环 | `while(true)` 里必须有 `await ns.sleep()` 或 `await ns.hack/grow/weaken`；检查拼写/括号；看 Active Scripts 的 Recent Errors/脚本日志 |
| Hacking 等级涨得慢 | 早期正常：多开脚本线程、去 Rothman University 免费学 Computer Science、做 Hacknet 被动收益、别只盯着一个目标；等级起来后指数变快 |
| 没有派系邀请 | 推进 Milestones / 读取 home 邮件文件了解触发条件；检查 Factions 页是否已有邀请未接受；部分需要给对应服务器装后门 |
| 买了增强没变强 | 增强必须 **Install Augmentations** 才生效；安装会重置大部分进度，先确认要装哪些 |
| 安装增强后脚本全没了 | 只有 home 上的脚本文件保留；安装后需要重新部署/启动脚本（建议提前写 startup 自动脚本；本服务端游戏持续运行，不会因关浏览器停止） |
| 钱该花在哪 | 早期：home RAM/云服务器 → 端口程序/目标升级 → 增强；不要在钱少时买昂贵但收益低的增强；保留一点周转资金 |
| 不知道下一步 | 打开「Milestones」看下一条；看「Character Stats」等级；看「Create Programs」可创建项目；看城市/公司/派系解锁；读 Documentation 对应章节 |

### 新手三条黄金建议

1. **先让脚本体系稳定，再考虑重置**：RAM 和生产规模 > 早期昂贵增强；有稳定收益后再买增强并安装。
2. **花钱前先看 API/文档，写自动化代替点按钮**：云服务器购买、脚本部署、自动启动都能脚本化。
3. **不要害怕软重置**：安装增强是游戏正常循环；保留的 home 脚本、RAM 升级、已装增强和 Source File 会让你每轮更快。

---

## 7. 自动化与项目 API（给想写代理/外部工具的玩家）

- 项目 API 使用说明：[`API.md`](./API.md)（HTTP `/api/command`、WS `/ws`、Remote API `/remote-api`、命令与 action 列表、示例）。
- 完整传输协议：[`PROTOCOL.md`](./PROTOCOL.md)。
- 游戏内 API 参考：侧栏「脚本编辑器」编辑器自动补全与悬停文档；「文档 → Programming」；`ns` 全局对象。
- v3.0.2 注意：云服务器 API 在 `ns.cloud`（如 `ns.cloud.purchaseServer`、`ns.cloud.getServerCost`），旧版本的 `ns.purchaseServer` 已迁移；遇到社区旧教程时注意版本差异。

---

## 8. 参考来源

### 官方来源（事实依据）

- 官方在线版：<https://bitburner-official.github.io/> ；开发版：<https://bitburner-official.github.io/bitburner-src/> ；Steam：<https://store.steampowered.com/app/1812820/Bitburner/>
- 官方仓库：<https://github.com/bitburner-official/bitburner-src>
- 官方 Getting Started：<https://github.com/bitburner-official/bitburner-src/blob/dev/src/Documentation/doc/en/help/getting_started.md>
- 官方 FAQ：<https://github.com/bitburner-official/bitburner-src/blob/dev/src/Documentation/doc/en/help/faq.md>
- 官方 API 文档：<https://github.com/bitburner-official/bitburner-src/blob/dev/markdown/bitburner.md>
- 官方 Discord：<https://discord.gg/TFc3hKD> ；官方脚本示例库（更新较慢）：<https://github.com/bitburner-official/bitburner-scripts>
- 本仓库内置同源文档：`source/src/Documentation/doc/en/help/getting_started.md`、`help/faq.md`、`basic/*.md`、`advanced/*.md`、`programming/*.md`（游戏内 Documentation 页面直接加载这些文件）；主线目标见 `source/src/Milestones/Milestones.ts`。

### 社区来源（经验/共识，可能随版本变化）

- Steam 指南《Early game progression guide》：<https://steamcommunity.com/sharedfiles/filedetails/?id=2680357274>（单动作脚本 + 主控思路；部分链接指向旧版）
- Steam 指南《Bitburner Hacking for Dummies》：<https://steamcommunity.com/sharedfiles/filedetails/?id=2860828429>
- Steam 指南《Bitburner 中文指南》：<https://steamcommunity.com/sharedfiles/filedetails/?id=2693544193>（仅有中文术语参考价值，代码/机制基于旧版，已过时，不要照抄）
- Steam 讨论：增强重置经验 <https://steamcommunity.com/app/1812820/discussions/0/5219148331317152758> 、<https://steamcommunity.com/app/1812820/discussions/0/5545618081292753730>
- 社区脚本合集：<https://github.com/alainbryden/bitburner-scripts>（默认安装增强阈值等经验值）
- 社区 Wiki：<https://bitburner.fandom.com/wiki/Bitburner>（更新落后，仅查名词）
- 旧版官方文档镜像（v1.6.4，已过时）：<https://bitburner-fork-oddiz.readthedocs.io/>

> 说明：Reddit / Discord 的部分内容在本次调研环境中无法直接抓取，因此社区结论统一标注为“社区常见建议”，不冒充官方规则；实际游玩以游戏内 Documentation、Milestones 与当前版本源码为准。
