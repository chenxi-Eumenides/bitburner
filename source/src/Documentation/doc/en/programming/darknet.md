# 暗网（The Dark Web Network）

轻松的财富……秘密的强化……所谓“暗”网络的诱惑呼喊已在传闻中回响了多年。深入互联网未知而隐秘的部分，有望摆脱压迫性的权威与监视。

然而，离开互联网、转向暗网也有风险……以及潜在回报。掌握正确知识（并且有足够魅力仅凭机智生存）的人，可以在那个不受监管的网络中找到进入不那么安全的电脑的方法。也许就是你这样的人。

关于该 API 的完整 NS 文档，可以前往 [API 文档页面](../../../../../markdown/bitburner.darknet.md)。

### 访问需要 DarkscapeNavigator.exe

它可以通过 [TOR 路由器](../basic/programs.md)购买，或在Chongqing的一个隐秘地点获得。

### 网络结构

与传统的 BitBurner 网络不同，暗网不断变化。服务器有时可能重启、调整其位置或与其他服务器的连接，甚至无限期离线。这个网络也不是简单的树结构：它包含连接环路、回退路径以及相互隔离的服务器孤岛等待探索。

由于暗网的变异，远距离通信往往困难或不可能。暗网上的服务器不能自由访问，只有你的脚本运行在已认证的会话中时才能与它们交互或修改它们，而这通常需要直接连接到附近。这意味着你需要想办法让你的脚本有效地：部署、探测、漫游，并在彼此之间复制自身，往返于那些经常与已知暗网其余部分完全隔离的服务器。

在某些情况下，通往暗网更深处的唯一方式是搭上某台服务器，随它一起移动到另一个位置！

### 太长不看：暗网 API 摘要

**本文档底部有一个示例入门脚本，可让你看到其中一些 API 方法的实际使用。**

- `ns.dnet.getServerDetails(hostname)`：告诉你服务器的密码提示和格式，以及该服务器是否离线或是否连接到当前服务器。
- `ns.dnet.probe()`：让你找到与脚本所在服务器直接相连的暗网服务器。用它来寻找可破解的目标，并把脚本复制上去。
- `await ns.dnet.authenticate(hostname, password)`：让你猜测并检查与脚本所在服务器直接相连的服务器的密码。如果猜对，你会获得管理员权限，并可以用 `ns.exec()` 和 `ns.scp()` 将脚本移动到该服务器上。
- `await ns.dnet.heartbleed(hostname)`：让你在尝试密码后抓取服务器日志。有些服务器会在日志中提供必要线索或交互式反馈。
- `ns.dnet.connectToSession(hostname, password)`：让你使用已经知道的密码远程登录暗网服务器。在无直接连接的情况下远程 `ns.scp()` 文件时需要它。
- `ns.dnet.memoryReallocation(hostname)`：让你解锁目标服务器上被封锁的 RAM。如果服务器有被封锁的 RAM，其数量可通过上面的服务器详情或 `ns.dnet.getBlockedRam(hostname)` 获取。
- `ns.dnet.openCache(fileName)`：让你打开暗网服务器上的 `.cache` 文件，其内容可能极有价值。
- `ns.dnet.phishingAttack()`：让你发动可产生金钱或有时产生 `.cache` 文件的攻击，效果随你的魅力和犯罪成功率属性缩放。
- `ns.dnet.setStasisLink(boolean)`：让你把暗网服务器锁定在当前位置。这可防止它移动或离线，也让你可以远程用 `ns.exec()` 向该服务器运行脚本。
- `ns.dnet.induceServerMigration(hostname)`：可用于指定一台已连接的服务器，使用足够多次后会强制它移动到暗网上的新位置。
- `ns.dnet.promoteStock(stockSymbol)`：通过宣传提高目标股票的波动性，从而增加交易它的潜在利润。

### 术语表

- **Dark Web（暗网）** - 由 [TOR 路由器](../basic/programs.md)提供的基础设施。

- **Darknet（暗网网络）** - 暗网上的“暗”网络，通过 `DarkscapeNavigator.exe` 访问。我们将要讨论的一切都发生在这里。

- **“darkweb”** - 暗网中存在的一台服务器的名称，不要与暗网（Dark Web）本身混淆。

- **变异（Mutation）** - 暗网中的一次变化实例。服务器可以改变位置或与其他服务器的连接，有时会重启或离线。

- **不稳定性（Instability）** - 应用于身份验证行为的一项惩罚的名称。

- **已认证（Authenticated）** - 当脚本使用正确密码调用 dnet.authenticate 时，会发生两件事。首先，你获得该服务器的管理员权限（与 nuke 相同）。其次，调用 authenticate 的脚本获得与目标服务器的会话。某些 dnet API 方法需要目标服务器上的会话。

- **会话（Session）** - 脚本需要在暗网服务器上拥有会话，才能以该服务器为目标执行 `ns.scp()` 或 `ns.exec()`。脚本使用正确密码调用 `ns.dnet.authenticate()` 后会获得会话。在任何脚本于该服务器上成功认证至少一次后，其他脚本也可以通过调用 `ns.dnet.connectToSession()`（一个低 RAM 成本的同步 API）获得会话。注意，会话是按 PID（脚本的运行实例）区分的——每个脚本都需要单独获取特定暗网服务器的会话，才能向该服务器执行 `ns.exec()` 或 `ns.scp()`。

- **已连接（Connected）** - 网络上的每台服务器都与其特定的其他服务器相连。这些就是 UI 中看到的链接、在终端中使用“scan”时出现的服务器，或通过调用 `ns.dnet.probe()` 看到的服务器。大多数 dnet API 方法都需要这种直接连接。`ns.exec()` 需要直接连接，或者在目标暗网服务器上有后门或静滞链接。

- **离线（Offline）** - 有时暗网服务器会离线。实际上，该服务器会被删除，其上运行的所有脚本都会被杀死。最终，具有相同名称的服务器可能重新上线，但它会拥有不同的密码，并且会被完全清理，脚本也会被清除。对离线服务器使用 API 调用会产生默认/失败响应，而不是对不存在的服务器通常会得到的异常。请小心处理，因为离线服务器列表会在安装强化和重新加载游戏时清空。

### 暗网脚本设计考虑

在设计暗网脚本时，以下是一些在你决定方案时值得牢记的想法。

#### 暗网会发生变异，脚本有时会被杀死，或者服务器会消失。

- 如何保存密码，以免持有它们的脚本被杀时丢失密码？
- 如何监视已重启的相邻服务器？
- 如果许多或所有正在运行的脚本都被杀死，你如何恢复？

#### 暗网是一张杂乱的网，你无法轻易远程穿越。

- 如何找到通往某台服务器的路径，以便通过终端连接到那里？
- 当你的脚本发布新版本时，你如何更新它们？
- 如何把脚本送入网络中没有与你所在区域相连的部分？

#### 暗网上有很多 RAM，但比标准网络更难访问。

- 如何最好地利用所有这些 RAM？
- 当情况变化时，你如何协调使用这些 RAM 的脚本？

#### 暗网是数据的宝库，如果你知道去哪里找。

- 暗网服务器上的一些数据文件包含身份验证信息。
- 有时一台服务器会认证另一台服务器，而这些凭据会在服务器日志或活动数据包中可见。
- 在一些数据文件中可以找到常用重复使用密码的列表。

### 使用 dnet.probe() 导航暗网

暗网服务器为了躲避官方审查，使用 `ns.scan()` 时不会显示出来。（这就是“暗网”名称的由来！）
要找到它们，你首先需要 [程序](../basic/programs.md) `DarkscapeNavigator.exe`。它提供对 `ns.dnet` API 的访问。然后，你可以使用 `ns.dnet.probe()` 查看与当前服务器相连的暗网服务器列表。注意，probe 不能远距离工作：它不能像 `ns.scan()` 那样指定远处的服务器。要探索暗网，你需要逐个服务器地把脚本放进去。

```js
const nearbyDarknetServers = ns.dnet.probe();
for (const hostname of nearbyDarknetServers) {
  /* do something with each server here */
}
```

### 获取服务器访问权限

暗网服务器不能仅靠几个现成的端口开启器就轻松闯入。相反，你必须找到破解每台服务器密码的方法，才能在其上运行脚本并穿过它。幸运的是，每台服务器的日志在你尝试猜测密码时会给出一些提示和反馈，而且你会发现类似型号的计算机具有相似的漏洞。如果你不确定如何猜测服务器的认证码，可以在已经解锁的暗网服务器上寻找笔记；它们可能有解决某些谜题的提示（有时还有其他的有用数据文件。）

### 使用 dnet.authenticate() 和 dnet.heartbleed() 破解服务器

暗网服务器需要密码才能交互。首先，使用 `ns.dnet.getServerDetails()` 了解服务器的关键信息。它会给出密码提示，并告诉你服务器是否仍在线。

你可以使用 `await ns.dnet.authenticate()` 检查猜测的密码是否正确。（记得 await 它，网络请求需要时间！）你的魅力越高，就越能更快地凭口才绕过这些脆弱服务器的安全防护。使用更多线程也能加速此过程。如果你能协调多个脚本，把工作分摊给它们可能更快。（注意，**`ns.dnet.authenticate()` 只能指定附近已连接的服务器**。你可以使用 `ns.dnet.probe()` 或 `ns.dnet.getServerDetails()` 验证服务器是否与当前服务器相连。）

```js
const details = ns.dnet.getServerDetails(hostname);
if (!details.isConnectedToCurrentServer || !details.isOnline) {
  /* If the server isn't connected or is offline, we can't authenticate */
  return false;
}

if (details.modelId === "ZeroLogon") {
  /* Try to guess the password, based on the model ID and static password hint */
  ns.print(details.passwordHint);
}
```

当你尝试寻找密码时，可以使用漏洞利用 `await ns.dnet.heartbleed()` 提取服务器日志。这会提取目标服务器最近的日志，在某些情况下让你看到额外提示或上次密码尝试失败的线索。除了你的认证尝试之外，服务器自身的流量也会记录一些日志。它们通常没什么用，但有时会有有趣的提示，甚至包含其他服务器的密码！（这些与你在暗网 UI 中点击服务器时看到的日志相同。）

一旦你使用正确密码成功运行 `ns.dnet.authenticate()`，你就获得该服务器的管理员权限（类似于 NUKE.EXE 的作用）。它还会让你的脚本获得与该服务器的会话，因此你可以用 `ns.scp()` 和 `ns.exec()` 修改该服务器。

一旦找出正确密码，你之后会需要它（以便其他脚本连接，或者服务器重启后你需要重新启动脚本）。确保把密码保存在持久的地方，这样如果脚本之后被停止，密码也不会丢失。

```js
const result = await ns.dnet.authenticate(hostname, passwordToAttempt);
if (result.success === false) {
  const recentLogResult = await ns.dnet.heartbleed(server, { peek: true });
  ns.print(recentLogResult.logs);
}
```

### 使用 ns.exec() 和 ns.scp() 修改服务器

暗网服务器受密码保护。这意味着你需要获得会话才能拥有管理员权限，或者用 `ns.scp()` 传输文件到其上，或在其上用 `ns.exec()` 运行脚本。使用 `ns.dnet.authenticate()` 成功找到密码会自动授予运行该命令的脚本会话。

一旦你至少认证过一次，其他脚本就可以使用 `ns.dnet.connectToSession()` 和服务器的密码连接到同一台服务器。这是同步的，并且可以在任意距离进行，意味着你不必等待 authenticate 调用。

一旦建立会话，`ns.scp()` 文件传输可以在任意距离进行。然而，`ns.exec()` 要求目标要么与脚本所在服务器直接相连，要么已应用后门或静滞链接。
你可以使用 `ns.dnet.probe()` 或 `ns.dnet.getServerDetails()` 识别直接连接。

```js
// the darknet server in "hostname" must be either backdoored, stasis linked, or directly connected to the server this
// script is running on to allow exec calls from the current server
if (ns.dnet.getServerDetails(hostname).isConnectedToCurrentServer) {
  ns.dnet.connectToSession(hostname, previouslyDiscoveredPassword);
  ns.scp("my_script.js", hostname);
  ns.exec("my_script.js", hostname, {
    preventDuplicates: true, // This prevents running multiple copies of this script, if there is already one on that server
  });
}
```

### 使用 dnet.openCache() 和 dnet.phishingAttack() 掠夺服务器

有时你会在解锁服务器的 `.cache` 文件中发现有价值的数据。它们可能包含金钱或经验、程序，甚至股票市场访问密钥。你可以通过终端中的 `run`，或服务器上脚本中的 `ns.dnet.openCache()` 打开它们。你可以使用 `ns.ls(ns.getHostname(), '.cache')` 来判断当前服务器上是否存在 `.cache` 文件。

一旦你能访问某台暗网服务器，你就可以开始将其用于自己的目的。一种选择是运行 `ns.dnet.phishingAttack()` 来提高你的魅力等级，并试图从那些不太懂技术的中层管理者那里骗取金钱。有时你甚至能从尝试中获取 `.cache` 数据文件！

### 使用 dnet.memoryReallocation() 释放更多 RAM

暗网服务器已经属于某人，而且他们通常已经在使用它们。当你第一次认证某些服务器时，一部分 RAM 会被所有者的（显然很浪费的）用途“占用”，需要被……解放。你可以通过反复调用 `ns.dnet.memoryReallocation()` 为自己完全释放那部分 RAM。在所有 RAM 被清理后，你通常会发现留下的有价值 `.cache` 文件。

### 使用 dnet.setStasisLink() 稳定服务器

暗网上的服务器出了名地不可靠。变异后它们可能重启或离线，杀死其上所有正在运行的脚本。它们也可能移出你正在工作的区域。为了解决这个问题，你拥有有限数量的“静滞链接”可用，可以通过 `ns.dnet.setStasisLink()` 应用于当前服务器（或从中移除）。在服务器上放置静滞链接会锁定该服务器在暗网中的位置，并防止它离线。它还允许你远程对其执行 `ns.exec()` 脚本，并从终端 `connect` 到它。

你可以用 `ns.dnet.getStasisLinkedServers()` 查看当前已建立静滞链接的服务器，并用 `ns.dnet.getStasisLinkLimit()` 查看当前上限。

### 后门与 dnet.getDarknetInstability()

在暗网服务器上安装后门不仅能让你通过终端连接到该服务器，还能让你远程在任意距离用 `ns.exec()` 在其上启动脚本。对于一个无法保证在任何时刻都有直接连接的网络来说，这是一个巨大的优势。

然而，安装后门也有一个显著缺点。“不稳定性”会改变认证行为，并随暗网上现有后门的数量缩放。你可以使用 `ns.dnet.getDarknetInstability()` 查看暗网当前的不稳定性惩罚值。

### 使用 dnet.induceServerMigration() 移动服务器

暗网的某些部分与其他部分断开，形成“空气间隙”。只能通过搭上服务器在变异中移动来跨越它们。等待一次方便的移动可能不稳定——但你可以加速它。

反复调用 `ns.dnet.induceServerMigration()` 会在目标服务器上积累充能，最终强制它移动。（它通常会向网络更深处移动，但移动方向无法保证。）`ns.dnet.induceServerMigration()` 只能指定与脚本当前服务器直接相连的服务器，但如果多台服务器都以同一台为目标，效果会叠加。

### 使用 dnet.promoteStock() 提高股票波动性

股票的波动性决定了每次股票市场更新时价格能上涨或下跌多少。反复调用 `ns.dnet.promoteStock()` 让你可以指定一只股票并大幅提高其波动性。这不会像在 `ns.hack()` 或 `ns.grow()` 中使用股票选项那样改变其预测——股票仍将沿相同的大致上涨或下跌轨迹运行。然而，对关键股票（你持有的、想买入的或持有期权的股票）谨慎使用 `ns.dnet.promoteStock()` 可以增加你从股票市场获得的利润。

## 示例脚本

### **警告：如果你想完全从头开始编写代码，请在此停止。**

（或者不要停在这里，由你决定 :)

（这是为了帮助你快速起步——你可以决定是否使用它）

（用你的眼睛看这个，即表示你同意学习完全不被禁止的知识）

这是一个简单的自我复制脚本，演示了如何使用暗网 API。

它还需要大量改进，目前只适用于一种型号。请查看代码中的 `// TODO` 获取建议和想法。

```js
/** @param {NS} ns */
export async function main(ns) {
  while (true) {
    // Get a list of all darknet hostnames directly connected to the current server
    const nearbyServers = ns.dnet.probe();

    // Attempt to authenticate with each of the nearby servers, and spread this script to them
    for (const hostname of nearbyServers) {
      const authenticationSuccessful = await serverSolver(ns, hostname);
      if (!authenticationSuccessful) {
        continue; // If we failed to auth, just move on to the next server
      }

      // If we have successfully authenticated, we can now copy and run this script on the target server
      ns.scp(ns.getScriptName(), hostname);
      ns.exec(ns.getScriptName(), hostname, {
        preventDuplicates: true, // This prevents running multiple copies of this script
      });
    }

    // TODO: free up blocked RAM on this server using ns.dnet.memoryReallocation(hostname)

    // TODO: look for .cache files on this server and open them with ns.dnet.openCache(filename)

    // TODO: take advantage of the extra RAM on darknet servers to run ns.dnet.phishingAttack() calls for money

    await ns.sleep(5000);
  }
}

/** Attempts to authenticate with the specified server using the Darknet API.
 * @param {NS} ns
 * @param {string} hostname - the name of the server to attempt to authorize on
 */
export const serverSolver = async (ns, hostname) => {
  // Get key info about the server, so we know what kind it is and how to authenticate with it
  const details = ns.dnet.getServerDetails(hostname);
  if (!details.isConnectedToCurrentServer || !details.isOnline) {
    // If the server isn't connected or is offline, we can't authenticate
    return false;
  }
  // If you are already authenticated to that server with this script, you don't need to do it again
  if (details.hasSession) {
    return true;
  }

  switch (details.modelId) {
    case "ZeroLogon":
      return authenticateWithNoPassword(ns, hostname);

    // TODO: handle other models of darknet servers here

    // TODO: get recent server logs with `await ns.dnet.heartbleed(hostname)` for more detailed logging on
    // failed auth attempts

    default:
      ns.tprint(`Unrecognized modelId: ${details.modelId}`);
      return false;
  }
};

/** Authenticates on 'ZeroLogon' type servers, which always have an empty password.
 *  @param {NS} ns
 *  @param {string} hostname - the name of the server to attempt to authorize on
 */
const authenticateWithNoPassword = async (ns, hostname) => {
  const result = await ns.dnet.authenticate(hostname, "");
  // TODO: store discovered passwords somewhere safe, in case we need them later
  return result.success;
};

/** This lets you tab-complete putting "--tail" on the run command so you can see the script logs as it runs, if you want
 *  If you add support to the script to take other arguments, you can add them here as well for convenience
 *  @param {AutocompleteData} data */
export function autocomplete(data) {
  return ["--tail"];
}
```
