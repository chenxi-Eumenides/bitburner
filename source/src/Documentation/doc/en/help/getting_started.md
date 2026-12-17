# 编程初学者入门指南

_注意_：本指南中的[脚本](../basic/scripts.md)和策略未必最优，也不一定全面。
本指南面向编程基础较少的玩家，帮助大家在游戏早期阶段体验 Bitburner。

如果你对游戏感到困惑或不知所措，尤其是在编程和脚本方面，这份指南非常适合你！

## 简介

Bitburner 是一款赛博朋克题材的增量 RPG。
你可以通过提升[属性](../basic/stats.md)、赚取金钱来推进游戏，并在实践中提高现实中的编程技能。
满足一定条件后，你会收到游戏内[派系](../basic/factions.md)的邀请。
加入[派系](../basic/factions.md)并为其工作可以解锁各种[强化](../basic/augmentations.md)，
这些强化需要购买并“安装”，安装后会为[属性](../basic/stats.md)和其他能力提供永久加成。与派系合作并安装强化，是推进 Bitburner 的基本步骤。

游戏拥有开放而简约的剧情，可以通过多种方式达成目标。
由于本指南只是 Bitburner 的基础入门介绍，不会揭示游戏的全部内容或剧情。

## 第一步

假设你刚开始游戏时完成了介绍教程。
在介绍教程中，你创建了一个名为 `n00dles.js` 的[脚本](../basic/scripts.md)，并在 `n00dles` 服务器上运行了它。
现在，我们来终止这个[脚本](../basic/scripts.md)。有两种方式：

- 你可以前往终端并输入：`kill n00dles.js`
- 你可以前往 `Active Scripts` 页面（Alt + s），按下 `n00dles.js` 对应的 `Kill Script` 按钮。

如果你跳过了介绍教程，请忽略上面的内容。
转而前往 `Hacknet Nodes` 页面（Alt + h），购买一个[Hacknet 节点](../basic/hacknet_nodes.md)，开始获得被动收入。

## 创建第一个脚本

现在，我们创建一个通用的[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)，它可以在游戏早期使用（如果你愿意，也可以贯穿整个游戏）。这个脚本通常被称为“early hack template”（早期入侵模板，简称 EHT）。

在编写这个[脚本](../basic/scripts.md)之前，你需要先熟悉以下内容：

- `hacking`
- `security`
- `hack`
- `grow`
- `weaken`
- `brutessh`
- `nuke`

简要概括：每台[服务器](../basic/servers.md)都有一个安全等级，决定入侵它的难度。
每台[服务器](../basic/servers.md)也有一定数量的资金，以及可持有资金的上限。
[入侵](../basic/hacking.md)一台[服务器](../basic/servers.md)会窃取该[服务器](../basic/servers.md)资金的一定比例。
`hack()` 函数用于入侵[服务器](../basic/servers.md)。
`grow()` 函数用于增加[服务器](../basic/servers.md)上的可用资金。
`weaken()` 函数用于降低[服务器](../basic/servers.md)的安全等级。

现在我们开始实际创建这个[脚本](../basic/scripts.md)。
返回家用电脑，然后前往[终端](../basic/terminal.md)输入以下两条命令，创建一个名为 `early-hack-template.js` 的[脚本](../basic/scripts.md)：

```text
$ home
$ nano early-hack-template.js
```

这会带你进入[脚本](../basic/scripts.md)编辑器，你可以用它编写和创建[脚本](../basic/scripts.md)。

在[脚本](../basic/scripts.md)编辑器中输入以下代码：

```js
/** @param {NS} ns */
export async function main(ns) {
  // Defines the "target server", which is the server
  // that we're going to hack. In this case, it's "n00dles"
  const target = "n00dles";

  // Defines how much money a server should have before we hack it
  // In this case, it is set to the maximum amount of money.
  const moneyThresh = ns.getServerMaxMoney(target);

  // Defines the minimum security level the target server can
  // have. If the target's security level is higher than this,
  // we'll weaken it before doing anything else
  const securityThresh = ns.getServerMinSecurityLevel(target);

  // If we have the BruteSSH.exe program, use it to open the SSH Port
  // on the target server
  if (ns.fileExists("BruteSSH.exe", "home")) {
    ns.brutessh(target);
  }

  // Get root access to target server
  ns.nuke(target);

  // Infinite loop that continously hacks/grows/weakens the target server
  while (true) {
    if (ns.getServerSecurityLevel(target) > securityThresh) {
      // If the server's security level is above our threshold, weaken it
      await ns.weaken(target);
    } else if (ns.getServerMoneyAvailable(target) < moneyThresh) {
      // If the server's money is less than our threshold, grow it
      await ns.grow(target);
    } else {
      // Otherwise, hack it
      await ns.hack(target);
    }
  }
}
```

上面的[脚本](../basic/scripts.md)已用注释说明了它的作用，但我们还是逐步讲解一遍。

```js
const target = "n00dles";
```

第一条命令定义了一个字符串，其中保存我们的目标[服务器](../basic/servers.md)。
也就是我们要[入侵](../basic/hacking.md)的[服务器](../basic/servers.md)。
目前它被设为 `"n00dles"`，因为这是唯一一台所需入侵等级为 `1` 的[服务器](../basic/servers.md)。
如果你想[入侵](../basic/hacking.md)另一台[服务器](../basic/servers.md)，只需将这个变量改为另一台[服务器](../basic/servers.md)的主机名。

```js
const moneyThresh = ns.getServerMaxMoney(target);
```

第二条命令定义了一个数值，表示目标[服务器](../basic/servers.md)上至少要有多少资金，我们的[脚本](../basic/scripts.md)才会[入侵](../basic/hacking.md)它。
如果目标[服务器](../basic/servers.md)上的可用资金低于这个值，我们的[脚本](../basic/scripts.md)将对[服务器](../basic/servers.md)执行 `grow()`，而不是[入侵](../basic/hacking.md)它。
该值被设为[服务器](../basic/servers.md)上可拥有的最大资金量。
`getServerMaxMoney()` 函数用于获取这个值。

```js
const securityThresh = ns.getServerMinSecurityLevel(target);
```

第三条命令定义了一个数值，表示目标[服务器](../basic/servers.md)可达到的最低安全等级。
如果目标[服务器](../basic/servers.md)的安全等级高于这个值，我们的[脚本](../basic/scripts.md)会先执行 `weaken()`，再进行其他操作。

```js
if (ns.fileExists("BruteSSH.exe", "home")) {
  ns.brutessh(target);
}

ns.nuke(target);
```

这段代码用于获取目标[服务器](../basic/servers.md)的 root 权限。
这是进行[入侵](../basic/hacking.md)所必需的。

```js
while (true) {
  if (ns.getServerSecurityLevel(target) > securityThresh) {
    // If the server's security level is above our threshold, weaken it
    await ns.weaken(target);
  } else if (ns.getServerMoneyAvailable(target) < moneyThresh) {
    // Otherwise, if the server's money is less than our threshold, grow it
    await ns.grow(target);
  } else {
    // Otherwise, hack it
    await ns.hack(target);
  }
}
```

这是驱动我们[脚本](../basic/scripts.md)的主要部分。
它决定[脚本](../basic/scripts.md)的逻辑并执行[入侵](../basic/hacking.md)操作。
`while (true)` 创建一个无限循环，会持续运行[入侵](../basic/hacking.md)逻辑，直到[脚本](../basic/scripts.md)被终止。

`hack()` / `grow()` / `weaken()` 需要使用 await 关键字，因为这些命令与其他命令不同，执行需要时间。
如果忘记 await 这些命令，就会收到异常，提示你试图同时执行多项操作，因为代码会立即结束函数调用而不等待操作完成。
另一点也很重要：await 只能用于标记为 `async` 的函数中（注意 `main()` 标记了 `async`）。

## 运行我们的脚本

现在我们要开始运行[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)，让它为我们赚取金钱和经验。
我们的家用电脑只有 8GB [RAM](../basic/ram.md)，而且稍后还要用于其他用途。
因此，我们改为利用其他机器上的 [RAM](../basic/ram.md)。

前往 `Terminal` 并输入以下命令：

```text
$ scan-analyze 2
```

这会显示网络中部分[服务器](../basic/servers.md)的详细信息。

**_网络是随机生成的，所以每个人的结果都会不同。_**

这是我编写本指南时屏幕上的显示：

```text
[home ~]> scan-analyze 2
┕ home
    ┃   Root Access: YES, Required hacking skill: 1
    ┃   Number of open ports required to NUKE: 5
    ┃   RAM: 8.00GB
    ┣ n00dles
    ┃ ┃   Root Access: YES, Required hacking skill: 1
    ┃ ┃   Number of open ports required to NUKE: 0
    ┃ ┃   RAM: 4.00GB
    ┃ ┕ nectar-net
    ┃       Root Access: NO, Required hacking skill: 20
    ┃       Number of open ports required to NUKE: 0
    ┃       RAM: 16.00GB
    ┣ foodnstuff
    ┃ ┃   Root Access: NO, Required hacking skill: 1
    ┃ ┃   Number of open ports required to NUKE: 0
    ┃ ┃   RAM: 16.00GB
    ┃ ┕ zer0
    ┃       Root Access: NO, Required hacking skill: 75
    ┃       Number of open ports required to NUKE: 1
    ┃       RAM: 32.00GB
    ┣ sigma-cosmetics
    ┃ ┃   Root Access: NO, Required hacking skill: 5
    ┃ ┃   Number of open ports required to NUKE: 0
    ┃ ┃   RAM: 16.00GB
    ┃ ┕ max-hardware
    ┃       Root Access: NO, Required hacking skill: 80
    ┃       Number of open ports required to NUKE: 1
    ┃       RAM: 32.00GB
    ┣ joesguns
    ┃     Root Access: NO, Required hacking skill: 10
    ┃     Number of open ports required to NUKE: 0
    ┃     RAM: 16.00GB
    ┣ hong-fang-tea
    ┃     Root Access: NO, Required hacking skill: 30
    ┃     Number of open ports required to NUKE: 0
    ┃     RAM: 16.00GB
    ┣ harakiri-sushi
    ┃     Root Access: NO, Required hacking skill: 40
    ┃     Number of open ports required to NUKE: 0
    ┃     RAM: 16.00GB
    ┕ iron-gym
    ┃   Root Access: NO, Required hacking skill: 100
    ┃   Number of open ports required to NUKE: 1
    ┃   RAM: 32.00GB
    ┕ CSEC
            Root Access: NO, Required hacking skill: 55
            Number of open ports required to NUKE: 1
            RAM: 8.00GB
```

请留意以下服务器：

- `sigma-cosmetics`
- `joesguns`
- `nectar-net`
- `hong-fang-tea`
- `harakiri-sushi`
- `foodnstuff`

这些服务器都有 16GB [RAM](../basic/ram.md)。
此外，这些服务器执行 NUKE 都不需要开放任何端口。
换句话说，我们可以获取所有这些服务器的 root 权限，然后在上面运行[脚本](../basic/scripts.md)。

首先，我们来确定[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)可以运行多少个线程。
（有关多线程的更多信息，请参阅[脚本](../basic/scripts.md)页面。）

我们编写的[脚本](../basic/scripts.md)占用 2.6GB [RAM](../basic/ram.md)。
你可以通过以下 `Terminal` 命令查看：

```text
$ mem early-hack-template.js
```

这意味着在一台 16GB 服务器上可以运行 6 个线程。
现在，要在所有这些服务器上运行我们的[脚本](../basic/scripts.md)，需要执行以下步骤：

1. 使用 `scp` 命令将我们的[脚本](../basic/scripts.md)复制到每台服务器。
2. 使用 `connect` 命令连接到服务器。
3. 使用 `run` 命令运行 `NUKE.exe` 程序并获取 root 权限。
4. 再次使用 `run` 命令运行我们的[脚本](../basic/scripts.md)。
5. 对每台服务器重复步骤 2-4。

以下是我为此使用的 `Terminal` 命令顺序：

```text
$ home
$ scp early-hack-template.js n00dles
$ scp early-hack-template.js sigma-cosmetics
$ scp early-hack-template.js joesguns
$ scp early-hack-template.js nectar-net
$ scp early-hack-template.js hong-fang-tea
$ scp early-hack-template.js harakiri-sushi
$ scp early-hack-template.js foodnstuff
$ connect n00dles
$ run NUKE.exe
$ run early-hack-template.js -t 1
$ home
$ connect sigma-cosmetics
$ run NUKE.exe
$ run early-hack-template.js -t 6
$ home
$ connect joesguns
$ run NUKE.exe
$ run early-hack-template.js -t 6
$ home
$ connect hong-fang-tea
$ run NUKE.exe
$ run early-hack-template.js -t 6
$ home
$ connect harakiri-sushi
$ run NUKE.exe
$ run early-hack-template.js -t 6
$ home
$ connect n00dles
$ connect nectar-net
$ run NUKE.exe
$ run early-hack-template.js -t 6
$ home
$ connect foodnstuff
$ run NUKE.exe
$ run early-hack-template.js -t 6
```

在输入终端命令时按下 `Tab` 键会尝试自动补全命令。
例如，输入 `scp ea` 然后按 `Tab`，[脚本](../basic/scripts.md)名称的剩余部分应该会自动填入。
游戏中的大多数命令都支持这一功能！

`home` 命令用于连接到家用电脑。使用 `run early-hack-template.js -t 6` 命令运行我们的[脚本](../basic/scripts.md)时，`-t 6` 表示该[脚本](../basic/scripts.md)应以 6 个线程运行。

请注意，`nectar-net` [服务器](../basic/servers.md)不在家用电脑的直接网络中。
这意味着你无法从 home 直接连接它，必须在网络内部查找。
我们之前运行的 `scan-analyze 2` 命令结果会显示它的位置。
在我的示例中，可以通过 `n00dles` -> `nectar-net` 连接它。
不过，你的路径很可能不同。

执行完所有这些 `Terminal` 命令后，我们的[脚本](../basic/scripts.md)就运行起来了。
它们会随着时间推移赚取金钱和入侵经验。
目前收益会非常缓慢，但随着入侵技能提高并运行更多[脚本](../basic/scripts.md)，收益会增加。

## 提升入侵等级

除了 `n00dles`，还有很多可入侵的[服务器](../basic/servers.md)，但它们所需入侵等级更高。
因此，我们应该提升自己的入侵等级。
这不仅能让我们入侵更多[服务器](../basic/servers.md)，还会提高我们[入侵](../basic/hacking.md) `n00dles` 的效率。

训练入侵等级最简单的方法是前往 Rothman University。
你可以通过左侧导航菜单中的 `City` 页签（Alt + w）前往。
Rothman University 应该是右下角附近的“U”。
点击“U”前往该地点。

进入 Rothman University 后，你会看到一个有若干选项的界面。
这些选项描述了你可能选修的不同课程。
你应该点击第一个按钮：`Study Computer Science (free)`。

点击按钮后，你会开始学习并赚取入侵经验。
在此期间，在你点击 `Stop taking course` 或 `Do something else simultaneously` 之前，无法与游戏的其他部分交互。

现在，我们想要达到 10 级入侵。
达到 10 级大约需要 174 点入侵经验。
你可以通过左侧导航菜单中的 `Stats` 页签（Alt + c）查看当前有多少入侵经验。
由于在 Rothman University 学习每秒获得 1 点经验，这需要 174 秒，约 3 分钟。
同时你可以随意做点别的事！

## 编辑我们的入侵脚本

现在我们的入侵等级达到 10 级，可以入侵 `joesguns` [服务器](../basic/servers.md)了。
这台[服务器](../basic/servers.md)的收益会比 `n00dles` 略高。
因此，我们要修改[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)，把目标从 `n00dles` 改为 `joesguns`。

前往 `Terminal`，输入以下命令编辑[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)：

```text
$ home
$ nano early-hack-template.js
```

在[脚本](../basic/scripts.md)顶部，将 `target` 变量改为 `"joesguns"`：

```js
const target = "joesguns";
```

请注意，这**不会**影响任何已经在运行的[脚本](../basic/scripts.md)实例。
它只会影响从此以后运行的[脚本](../basic/scripts.md)实例。

## 创建用于访问云服务器的新脚本

接下来，我们要创建一个[脚本](../basic/scripts.md)，自动购买额外云[服务器](../basic/servers.md)的使用权。
这些云[服务器](../basic/servers.md)将用于运行大量[脚本](../basic/scripts.md)。
运行这个[脚本](../basic/scripts.md)起初会非常昂贵，因为购买云[服务器](../basic/servers.md)需要花钱，但长期来看是值得的。

为了创建这个[脚本](../basic/scripts.md)，你应该先熟悉以下函数，其中一部分位于[Cloud API](../../../../../markdown/bitburner.cloud.md)：

- `cloud.purchaseServer()`
- `cloud.getServerCost()`
- `cloud.getServerLimit()`
- `cloud.getRamLimit()`
- `getServerMoneyAvailable()`
- `scp()`
- `exec()`

前往 `Terminal` 并输入以下命令来创建这个[脚本](../basic/scripts.md)：

```text
$ home
$ nano purchase-server-8gb.js
```

将以下代码粘贴到[脚本](../basic/scripts.md)编辑器中：

```js
/** @param {NS} ns */
export async function main(ns) {
  // How much RAM each cloud server will have. In this case, it'll be 8GB.
  const ram = 8;

  // Iterator we'll use for our loop
  let i = ns.cloud.getServerNames().length;

  // Continuously try to purchase cloud servers until we've reached the maximum
  // amount of servers
  while (i < ns.cloud.getServerLimit()) {
    // Check if we have enough money to purchase access to a server
    if (ns.getServerMoneyAvailable("home") > ns.cloud.getServerCost(ram)) {
      // If we have enough money, then:
      //  1. Purchase the server
      //  2. Copy our hacking script onto the newly purchased cloud server
      //  3. Run our hacking script on the newly purchased cloud server with 3 threads
      //  4. Increment our iterator to indicate that we've bought a new server
      const hostname = ns.cloud.purchaseServer("cloud-server-" + i, ram);
      ns.scp("early-hack-template.js", hostname);
      ns.exec("early-hack-template.js", hostname, 3);
      ++i;
    }
    // Make the script wait for a second before looping again.
    // Removing this line will cause an infinite loop and crash the game.
    await ns.sleep(1000);
  }
}
```

这段代码使用 while 循环，通过 `purchaseServer()` 函数购买最大数量的云[服务器](../basic/servers.md)。
每台[服务器](../basic/servers.md)都有 8GB [RAM](../basic/ram.md)，由 `ram` 变量定义。
注意，该[脚本](../basic/scripts.md)使用命令 `getServerMoneyAvailable("home")` 获取你当前拥有的资金。
然后用它检查你是否有能力购买一台云[服务器](../basic/servers.md)。

每当脚本购买一台新云[服务器](../basic/servers.md)，它会使用 `scp()` 函数将我们的[脚本](../basic/scripts.md)复制到这台新[服务器](../basic/servers.md)上，然后使用 `exec()` 函数在这台云[服务器](../basic/servers.md)上执行它。

要运行这个[脚本](../basic/scripts.md)，前往 `Terminal` 并输入：

```text
$ run purchase-server-8gb.js
```

购买过程会持续运行，直到购买到最大数量的云[服务器](../basic/servers.md)。
完成后，你就拥有了一批新的[服务器](../basic/servers.md)，它们都在针对 `joesguns` [服务器](../basic/servers.md)运行[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)！

我们使用这么多[脚本](../basic/scripts.md)来入侵 `joesguns`，而不是针对其他[服务器](../basic/servers.md)，是因为这样更高效。
在游戏早期，我们没有足够的 [RAM](../basic/ram.md) 来高效入侵多个目标，试图这样做会因为资源分散而变得很慢。
不过，后期你绝对应该尝试多个目标！

注意，购买一台云[服务器](../basic/servers.md)相当昂贵，买满最大数量的云[服务器](../basic/servers.md)更是如此。
在编写本指南时，上面的[脚本](../basic/scripts.md)需要 \$11 million 才能买完所有 8GB [服务器](../basic/servers.md)。
因此，我们需要寻找其他赚钱方式来加快进度！
下一节会介绍这些方式。

## 额外收入来源

除了[脚本](../basic/scripts.md)和[入侵](../basic/hacking.md)，游戏中还有其他赚钱方式。

## Hacknet 节点

如果你完成了介绍教程，就已经接触过这种方法：[Hacknet 节点](../basic/hacknet_nodes.md)。
有了足够的资金后，你可以开始升级[Hacknet 节点](../basic/hacknet_nodes.md)，以增加被动收入来源。
这完全是可选的。
由于每次升级[Hacknet 节点](../basic/hacknet_nodes.md)都需要一定时间才能“回本”，使用它们未必对你最有利。

尽管如此，[Hacknet 节点](../basic/hacknet_nodes.md)在游戏早期仍是良好的收入来源，只是后期效果会逐渐减弱。
如果你最终决定购买并升级[Hacknet 节点](../basic/hacknet_nodes.md)，我建议目前只升级它们的等级。
暂时不用考虑 [RAM](../basic/ram.md) 和核心升级，留到后期再说。

## 犯罪

目前最好的收入来源是[犯罪](../basic/crimes.md)。
因为它不仅能给你大量金钱，还能提升你的入侵等级。
要实施[犯罪](../basic/crimes.md)，前往 `City` 页签（Alt + w）。
然后点击名为 `The Slums` 的链接。

在贫民窟，你可以尝试实施各种[犯罪](../basic/crimes.md)，每种犯罪成功后都会提供特定类型的经验和金钱。
详情请参阅[犯罪](../basic/crimes.md)。

尝试犯罪并不总是成功。
失败一项[犯罪](../basic/crimes.md)不会发生什么坏事，但你不会获得任何金钱，获得的经验也会减少。
提高属性可以增加成功实施[犯罪](../basic/crimes.md)的几率。

目前，最佳选择是 `Rob Store` [犯罪](../basic/crimes.md)。
它需要 60 秒尝试，成功可获得 \$400k，并提供入侵经验（这在当前非常重要）。

另外，你也可以选择 `Shoplift` [犯罪](../basic/crimes.md)。
它需要 2 秒尝试，成功可获得 \$15k。
这种[犯罪](../basic/crimes.md)比 `Rob Store` 稍简单、收益也更高，但不提供入侵经验。

## 为公司工作

如果你不想实施[犯罪](../basic/crimes.md)，还有另一种选择：为[公司](../basic/companies.md)工作。
这远不如[犯罪](../basic/crimes.md)赚钱，但会提供[公司](../basic/companies.md)[声望](../basic/reputation.md)。

前往左侧导航菜单中的 `City` 页签，然后前往 `Joe's Guns`。
在 `Joe's Guns`，会有一个选项写着 `Apply to be an Employee`。
点击它获得工作。
然后会出现一个新选项，只写着 `Work`。
点击它开始工作。
在 `Joe's Guns` 工作每秒赚取 \$110，并为除入侵以外的每项属性提供一些经验。

为[公司](../basic/companies.md)工作与[犯罪](../basic/crimes.md)一样，完全是被动的。
你可以选择专注于工作、同时做其他事，或在两者之间切换。
专注工作时，你无法在游戏中做其他任何事情。
如果同时做其他事，你获得[声望](../basic/reputation.md)的速度会降低。
你可以随时取消工作。

当你的入侵达到 75 级后，可以访问城里的 `Carmichael Security`，获得一份软件职位。
这份工作工资更高，也能获得入侵经验。

`City` 页签中还有更多公司，提供更高的工资和更多游戏功能。
欢迎自由探索！

## 购买新云服务器之后

当你累计赚到 \$11 million 后，自动购买云[服务器](../basic/servers.md)的[脚本](../basic/scripts.md)应该运行完毕。
这会释放家用电脑上的一些 [RAM](../basic/ram.md)。
我们不想浪费这些 [RAM](../basic/ram.md)，所以要把它利用起来。
前往 `Terminal` 并输入以下命令：

```text
$ home
$ run early-hack-template.js -t 3
```

## 达到 50 级入侵

当你的入侵等级达到 50 级时，游戏中会开放两个重要的新内容。

## 创建你的第一个程序：BruteSSH.exe

在左侧导航菜单中，你会注意到 `Create Program` 页签（Alt + p）带有红色通知图标。
这表示有可以创建的程序。
前往该页签，你会看到当前可创建的所有程序列表。
将鼠标悬停在程序上会显示其功能的简要说明。
只需点击一个程序即可开始创建。

目前，我们要创建的程序是 `BruteSSH.exe`。
该程序用于打开[服务器](../basic/servers.md)上的 SSH 端口。
这会让你能够入侵更多[服务器](../basic/servers.md)，因为游戏中的许多[服务器](../basic/servers.md)需要开放一定数量的端口，`NUKE.exe` 才能取得 root 权限。

你可以随时取消创建程序的工作，进度会被保存，之后可以继续。
`BruteSSH.exe` 大约需要 10 分钟完成。

## 可选：创建 AutoLink.exe

在 `Create Programs` 页面，你会注意到另一个可以创建的程序，名为 `AutoLink.exe`。
如果你不介意再等 10-15 分钟，应该继续创建这个程序。
它让连接其他[服务器](../basic/servers.md)变得不那么繁琐，但并非推进游戏所必需。

## 加入你的第一个派系：CyberSec

在你达到 50 级入侵后不久，你应该会收到这样一条消息：

```text
Message received from unknown sender:

We've been watching you. Your skills are very impressive. But you're wasting your talents.
If you join us, you can put your skills to good use and change the world for the better.
If you join us, we can unlock your full potential.

But first, you must pass our test. Find and install the backdoor on our server.

-CyberSec

This message was saved as csec-test.msg onto your home computer.
```

如果你没有收到，或者不小心关闭了它，也没关系！
消息会保存到你的家用电脑上。
输入以下 `Terminal` 命令查看消息：

```text
$ home
$ cat csec-test.msg
```

这条消息是游戏主线“任务线”的一部分。
它来自 `CyberSec` [派系](../basic/factions.md)，要求你通过他们的考验。
通过考验很简单，只需找到他们的[服务器](../basic/servers.md)，入侵它，然后通过 `Terminal` 安装后门。
他们的[服务器](../basic/servers.md)名为 `CSEC`。
为此，我们像之前一样使用 `scan-analyze` 终端命令：

```text
$ home
$ scan-analyze 2
```

这会显示距离家用电脑最多 2 个“节点”的所有[服务器](../basic/servers.md)网络。
请记住，网络是随机生成的，所以每个人的结果都不同。
以下是我的 `scan-analyze` 结果中相关的部分：

```text
┕ home
    ┃   Root Access: YES, Required hacking skill: 1
    ┃   Number of open ports required to NUKE: 5
    ┃   RAM: 8.00GB
    ┣ harakiri-sushi
    ┃     Root Access: NO, Required hacking skill: 40
    ┃     Number of open ports required to NUKE: 0
    ┃     RAM: 16.00GB
    ┕ iron-gym
    ┃   Root Access: NO, Required hacking skill: 100
    ┃   Number of open ports required to NUKE: 1
    ┃   RAM: 32.00GB
    ┕ CSEC
                Root Access: NO, Required hacking skill: 55
            Number of open ports required to NUKE: 1
            RAM: 8.00GB
```

这说明我可以途经 `iron-gym` 到达 `CSEC`：

```text
$ connect iron-gym
$ connect CSEC
```

如果你之前创建了 `AutoLink.exe` 程序，则有更简单的连接 `CSEC` 的方法。
你会注意到，在 `scan-analyze` 结果中，所有[服务器](../basic/servers.md)主机名都是白色并带下划线。
你只需点击其中一个[服务器](../basic/servers.md)主机名即可连接它。
所以，直接点击 `CSEC`！

请务必注意 `CSEC` [服务器](../basic/servers.md)所需的入侵等级。
这是一个 51 到 60 之间的随机值。
虽然入侵达到 50 级就会收到 CSEC 的消息，但在你的入侵等级足够高、能在他们的[服务器](../basic/servers.md)上安装后门之前，实际上无法通过考验。

连接到 `CSEC` [服务器](../basic/servers.md)后，你就可以安装后门。
请注意，这台[服务器](../basic/servers.md)需要开放一个端口才能取得 root 权限。
我们可以用之前创建的 `BruteSSH.exe` 程序打开 SSH 端口。
在 `Terminal` 中：

```text
$ run BruteSSH.exe
$ run NUKE.exe
$ backdoor
```

成功安装后门后，你应该很快就会收到来自 `CyberSec` 的[派系](../basic/factions.md)邀请。
接受它。
如果你不小心拒绝了邀请，也没关系。
只要前往 `Factions` 页签（Alt + f），应该会看到允许你接受邀请的选项。

恭喜！
你刚刚加入了第一个[派系](../basic/factions.md)。
暂时不用担心要对这个[派系](../basic/factions.md)做什么，我们稍后再回来处理。

## 使用额外服务器入侵 Joesguns

拥有 `BruteSSH` 程序后，你就能获取更多[服务器](../basic/servers.md)的 root 权限。
这些[服务器](../basic/servers.md)有更多 [RAM](../basic/ram.md)，可用于运行[脚本](../basic/scripts.md)。
我们将利用这些[服务器](../basic/servers.md)上的 [RAM](../basic/ram.md)运行更多以 `joesguns` 为目标的[脚本](../basic/scripts.md)。

## 复制我们的脚本

我们将用于运行[脚本](../basic/scripts.md)的[服务器](../basic/servers.md)有：

- `neo-net`
- `zer0`
- `max-hardware`
- `iron-gym`

这些[服务器](../basic/servers.md)都有 32GB [RAM](../basic/ram.md)。
你可以使用 `Terminal` 命令 `scan-analyze 3` 亲自查看。
要把我们的[入侵](../basic/hacking.md)[脚本](../basic/scripts.md)复制到这些[服务器](../basic/servers.md)上，前往 `Terminal` 并运行：

```text
$ home
$ scp early-hack-template.js neo-net
$ scp early-hack-template.js zer0
$ scp early-hack-template.js max-hardware
$ scp early-hack-template.js iron-gym
```

由于这些[服务器](../basic/servers.md)每台都有 32GB [RAM](../basic/ram.md)，我们可以在每台[服务器](../basic/servers.md)上以 12 个线程运行[入侵](../basic/hacking.md)脚本。
到现在，你应该知道如何连接[服务器](../basic/servers.md)了。
所以使用 `scan-analyze 3` `Terminal` 命令找到并连接上述每台[服务器](../basic/servers.md)。
然后，使用以下 `Terminal` 命令以 12 个线程运行我们的[入侵](../basic/hacking.md)脚本：

```text
$ run early-hack-template.js -t 12
```

记住，如果你有 `AutoLink` 程序，运行 `scan-analyze` 后只需点击[服务器](../basic/servers.md)的主机名即可连接它。

## 从脚本获利并积累 CyberSec 声望

现在该玩等待游戏了。
你的[脚本](../basic/scripts.md)需要一段时间才开始赚钱。
记住，你的大部分[脚本](../basic/scripts.md)都以 `joesguns` 为目标。
它们需要先花一点时间对[服务器](../basic/servers.md)执行 `grow()` 和 `weaken()`，将其调整到合适的数值，然后才开始[入侵](../basic/hacking.md)它。
不过，一旦开始，这些[脚本](../basic/scripts.md)就会非常赚钱。

作为参考，在我运行第一个[脚本](../basic/scripts.md)大约两小时后，我的[脚本](../basic/scripts.md)产出达到每秒 \$20k，累计赚取了 \$70 million。
（你可以在 `Active Scripts` 页签查看这些统计数据。）

又过 15 分钟后，产出率提高到每秒 \$25k，[脚本](../basic/scripts.md)又额外赚了 \$55 million。

实际结果会因你通过[犯罪](../basic/crimes.md)/[工作](../basic/companies.md)/[Hacknet 节点](../basic/hacknet_nodes.md)赚钱的速度而有所不同，但希望这能让你大致了解这些[脚本](../basic/scripts.md)能赚多少。

与此同时，我们要积累 `CyberSec` [派系](../basic/factions.md)的声望。
前往左侧导航菜单中的 `Factions` 页签（Alt + f），然后选择 `CyberSec`。
页面中间应该有一个 `Hacking Contracts` 按钮。
点击它开始为 `CyberSec` [派系](../basic/factions.md)赚取[声望](../basic/reputation.md)（也会获得一些入侵经验）。
入侵等级越高，获得的[声望](../basic/reputation.md)越多。
注意，在为一个[派系](../basic/factions.md)工作时，你可以选择完全不与游戏其他部分交互，以全速获得[声望](../basic/reputation.md)。
你也可以选择同时做其他事，这样获得[声望](../basic/reputation.md)会稍慢一些，直到你重新专注。
你可以随时取消[派系](../basic/factions.md)工作，不会扣除已获得的[声望](../basic/reputation.md)。

## 购买升级和强化

正如我之前提到的，我在 1-2 小时内就赚了超过 \$200 million。
现在，是时候把这些钱花在一些永久升级上来帮助推进游戏了！

## 升级家用电脑的 RAM

现在最重要的升级是家用电脑上的 [RAM](../basic/ram.md)。
这会让你能够运行更多[脚本](../basic/scripts.md)。

要升级 [RAM](../basic/ram.md)，前往 `City` 页签并访问公司 `Alpha Enterprises`。
会有一个按钮写着 `Upgrade 'home' RAM (8.00GB -> 16.00GB) - $1.010m`。
点击它升级你的 [RAM](../basic/ram.md)。

我建议将家用电脑的 [RAM](../basic/ram.md)升级到**至少** 128GB。
更高当然更好。

## 购买你的第一个强化

当你与 `CyberSec` [派系](../basic/factions.md)的[声望](../basic/reputation.md)达到约 1000 后，就可以从他们那里购买第一个[强化](../basic/augmentations.md)。

为此，前往左侧导航菜单中的 `Factions` 页签（Alt + f）并选择 `CyberSec`。
页面底部附近有一个按钮写着 `Purchase Augmentations`。
点击后会打开一个页面，显示 `CyberSec` 提供的所有[强化](../basic/augmentations.md)。
其中一些目前可能处于锁定状态。
要解锁它们，你需要获得更多与 `CyberSec` 的[声望](../basic/reputation.md)。

[强化](../basic/augmentations.md)以乘数形式提供永久升级。
在游戏早期它们不算很强，因为乘数较小。
不过，[强化](../basic/augmentations.md)的效果会**彼此**乘算叠加，所以随着你不断安装许多[强化](../basic/augmentations.md)，它们的效果会显著增强。

因此，我建议早期更多投资家用电脑的 [RAM](../basic/ram.md) 升级，而不是[强化](../basic/augmentations.md)。
拥有足够的 [RAM](../basic/ram.md) 来运行大量[脚本](../basic/scripts.md)能让你赚更多钱，之后你可以回来购买所有这些[强化](../basic/augmentations.md)。

目前，我建议至少从 `CyberSec` 购买 `Neurotrainer I` [强化](../basic/augmentations.md)。
如果有多余资金，我还建议购买 `BitWire` 和若干等级的 `NeuroFlux Governor`（`NFG`）[强化](../basic/augmentations.md)。
注意，每次购买一个[强化](../basic/augmentations.md)，**下一个强化的价格会提高 90%**，所以请务必先购买最贵的[强化](../basic/augmentations.md)。
不用担心，一旦你选择安装[强化](../basic/augmentations.md)，它们的价格会重置回原始值。

## 下一步

本指南的流程讲解到此结束！
你应该继续探索游戏所提供的丰富内容。
本指南没有涵盖或提及相当多的功能，随着你继续游玩还会解锁更多！

另外，请查看 API 文档，了解其中提供的内容。
编写[脚本](../basic/scripts.md)来执行和自动化各种任务，是游戏最大的乐趣来源之一（至少在我看来）！

以下是你近期可能想要考虑的几件事。

## 安装强化（并重置）

如果你购买了任何[强化](../basic/augmentations.md)，需要先安装它们才能真正获得效果。
安装[强化](../basic/augmentations.md)是游戏的“软重置”或“转生”机制。

要安装你的[强化](../basic/augmentations.md)，前往左侧导航菜单中的 `Augmentations` 页签（Alt + a）。
你会看到已购买的所有[强化](../basic/augmentations.md)列表。
在下方，你会看到一个写着 `Install Augmentations` 的按钮。
请注意，点击后将无法撤销（除非载入较早的存档）。

## 自动化脚本启动流程

每当你安装[强化](../basic/augmentations.md)时，所有[脚本](../basic/scripts.md)都会被终止，你必须重新运行它们。
每次安装[强化](../basic/augmentations.md)都手动操作会非常繁琐和烦人，所以你应该编写一个[脚本](../basic/scripts.md)来自动化这个过程。
以下是一个简单的启动[脚本](../basic/scripts.md)示例。
你可以随意调整成自己喜欢的样子。

```js
/** @param {NS} ns */
export async function main(ns) {
  // Array of all servers that don't need any ports opened
  // to gain root access. These have 16 GB of RAM
  const servers0Port = ["sigma-cosmetics", "joesguns", "nectar-net", "hong-fang-tea", "harakiri-sushi"];

  // Array of all servers that only need 1 port opened
  // to gain root access. These have 32 GB of RAM
  const servers1Port = ["neo-net", "zer0", "max-hardware", "iron-gym"];

  // Copy our scripts onto each server that requires 0 ports
  // to gain root access. Then use nuke() to gain admin access and
  // run the scripts.
  for (let i = 0; i < servers0Port.length; ++i) {
    const serv = servers0Port[i];

    ns.scp("early-hack-template.js", serv);
    ns.nuke(serv);
    ns.exec("early-hack-template.js", serv, 6);
  }

  // Wait until we acquire the "BruteSSH.exe" program
  while (!ns.fileExists("BruteSSH.exe")) {
    await ns.sleep(60000);
  }

  // Copy our scripts onto each server that requires 1 port
  // to gain root access. Then use brutessh() and nuke()
  // to gain admin access and run the scripts.
  for (let i = 0; i < servers1Port.length; ++i) {
    const serv = servers1Port[i];

    ns.scp("early-hack-template.js", serv);
    ns.brutessh(serv);
    ns.nuke(serv);
    ns.exec("early-hack-template.js", serv, 12);
  }
}
```

## 随机提示

- 在游戏早期，与其把钱花在[强化](../basic/augmentations.md)上，不如用于升级 [RAM](../basic/ram.md)和购买新的云[服务器](../basic/servers.md)
- [服务器](../basic/servers.md)上的可用资金越多，`hack()` 和 `grow()` 函数的效果越好。
  这是因为这两个函数都使用百分比而非固定数值。
  `hack()` 窃取[服务器](../basic/servers.md)总可用资金的一定比例，而 `grow()` 会让[服务器](../basic/servers.md)的资金增加 X%。
- [服务器](../basic/servers.md)上的资金存在上限。
  这个值因[服务器](../basic/servers.md)而异。
  `getServerMaxMoney()` 函数会告诉你这个最大值。
- 在游戏当前阶段，你的战斗属性（力量、防御等）远不如入侵属性有用。
  不要在获取战斗属性经验上投入太多时间或金钱。
- 经验法则：你的入侵目标应该是 `MaxMoney / MinimumSecurityLevel` 比值最高，且其 `RequiredHackingLevel` 低于你入侵等级一半的[服务器](../basic/servers.md)。
