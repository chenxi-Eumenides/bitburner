## 自动化 IPvGO

IPvGO 是一个战略性的领地控制小游戏，可从New Tokyo的 DefComm 或 Sector-12 的 CIA 访问。在网格上组建路由器网络来控制空白区域，获得属性倍率和人脉，但要确保敌对派系不会包围并摧毁你的网络！

关于基础说明，请前往 DefComm 或 CIA 访问当前子网，并查看“How to Play”部分。本文档特别侧重于编写脚本来自动化子网接管，在你玩过几个子网后会更适用。

关于所有 IPvGO 方法及其说明和文档的完整列表，可以使用游戏的 [IPvGO API 文档页面](../../../../../markdown/bitburner.go.md)。

&nbsp;

#### 概述

围棋的规则本质上非常简单。因此，可以用它来编写一个非常简单的脚本，自动从 IPvGO 子网收集节点能量。

这个脚本可以迭代改进，逐步为它提供更多工具和要寻找的走法类型，使其在当前子网上圈占领地时更加稳定。

本文档一开始会提供大量细节和示例代码帮助你起步，但随着进展会转向更高层次的算法设计和伪代码。如果你在实现这些想法时遇到困难，欢迎到[官方 Discord 服务器](https://discord.gg/TFc3hKD)讨论。

&nbsp;

### 脚本大纲：从基础开始

&nbsp;

#### 测试有效性

`ns.go` API 提供了许多有用的工具来理解当前子网状态。

`ns.go.analysis.getValidMoves()` 返回一个布尔值二维数组，表示你能否在当前格子上放置路由器。

你可以用类似下面的测试来判断某个走法 `x,y` 是否有效：

```js
const validMoves = ns.go.analysis.getValidMoves();

if (validMoves[x][y] === true) {
  // Do something
}
```

&nbsp;

#### 随机选择走法

最简单的走法类型，也是找不到其他走法时的后备方案，就是随机选择一个有效走法。

如上所述，可以使用 `getValidMoves()` 获取 `validMoves` 网格。`board` 来自 `ns.go.getBoardState()`，稍后会详细说明。

不过，填满棋盘上的每一个节点会带来问题。如果网络与任何空节点失去接触，它们就会被摧毁！因此，通过从随机选择的走法中排除某些位置来留出一些“空气空间”。

一种方法是排除 X 坐标和 y 坐标都为偶数的节点：

```js
/**
 * Choose one of the empty points on the board at random to play
 */
const getRandomMove = (board, validMoves) => {
  const moveOptions = [];
  const size = board[0].length;

  // Look through all the points on the board
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      // Make sure the point is a valid move
      const isValidMove = validMoves[x][y] === true;
      // Leave some spaces to make it harder to capture our pieces.
      // We don't want to run out of empty node connections!
      const isNotReservedSpace = x % 2 === 1 || y % 2 === 1;

      if (isValidMove && isNotReservedSpace) {
        moveOptions.push([x, y]);
      }
    }
  }

  // Choose one of the found moves at random
  const randomIndex = Math.floor(Math.random() * moveOptions.length);
  return moveOptions[randomIndex] ?? [];
};
```

这个想法还可以改进，先聚焦于特定区域或角落，而不是立即分散到整个棋盘。

&nbsp;

#### 执行走法

既然有了简单的走法类型，就可以用它来在子网上落子了！

`await ns.go.makeMove(x, y)` 可用于执行选定的走法 `x,y`。注意它返回 `Promise`，意味着需要与 `await` 一起使用。

如果找不到走法，可以使用 `await ns.go.passTurn()`。如果 AI 也停一手（或刚刚停过一手），游戏将结束。

`makeMove()` 和 `passTurn()` 在被 await 时都会返回一个对象，告诉你 AI 的响应以及游戏是否结束。

```js
{
  // If the opponent moved or passed, or if the game is now over.
  type: "move" | "pass" | "gameOver";
  x: number | null; // Opponent move's x coord (if applicable)
  y: number | null; // Opponent move's y coord (if applicable)
}
```

&nbsp;

与上面实现的 `getRandomMove()` 配合使用时，脚本框架就准备好了。下面是一个实现此功能的 `main()` 示例。使用 UI 搜索一个新子网，然后启动你正在编写的脚本，看它开始落子！

```js
/** @param {NS} ns */
export async function main(ns) {
  let result, x, y;

  do {
    const board = ns.go.getBoardState();
    const validMoves = ns.go.analysis.getValidMoves();

    const [randX, randY] = getRandomMove(board, validMoves);
    // TODO: more move options

    // Choose a move from our options (currently just "random move")
    x = randX;
    y = randY;

    if (x === undefined) {
      // Pass turn if no moves are found
      result = await ns.go.passTurn();
    } else {
      // Play the selected move
      result = await ns.go.makeMove(x, y);
    }

    // Log opponent's next move, once it happens
    await ns.go.opponentNextTurn();

    await ns.sleep(200);

    // Keep looping as long as the opponent is playing moves
  } while (result?.type !== "gameOver");

  // TODO: add a loop to keep playing
  // TODO: reset board, e.g. `ns.go.resetBoardState("Netburners", 7)`
}
```

&nbsp;

### 添加网络扩张走法

不过，只走随机走法并不太有效。下一步是利用棋盘状态来尝试占领领地。

`ns.go.getBoardState()` 返回一个简单的网格，表示当前棋盘的样子。玩家的路由器用 `X` 标记，对手的用 `O` 标记。

5x5 棋盘状态示例，包含每位玩家的多个网络：

```text
[  "XX.O.",
   "X..OO",
   ".XO..",
   "XXO..",
   ".XOO.", ]
```

通过查看相邻的坐标对，可以利用棋盘状态查看与给定点接触的所有节点。

例如，当前点 `x, y` “北边”的点可以通过 `board[x + 1]?.[y]` 获取。如果它是友方路由器，其值将为 `"X"`。（如果 `x,y` 位于子网的北边缘，则为 undefined）

这些信息可用于决定在哪里放置路由器。

为了扩张玩家网络控制的区域，连接友方路由器（在可能时）是一步强手。这可以用与 `getRandomMove()` 非常相似的实现完成，只是额外检查是否存在相邻的友方路由器。对棋盘上的每个点：

```text
Detect expansion moves:
   For each point on the board:
      * If the empty point is a valid move, and
      * If the point is not an open space reserved to protect the network [see getRandomMove()], and
      * If a point to the north, south, east, or west is a friendly router

      Then, the move will expand an existing network
```

在可能时，应优先使用这样的扩张走法而不是随机走法。两者都找不到时，停一手。

这个想法可以改进：如果节点属于不同网络，可以跳过保留空间。参见 `ns.go.analysis.getChains()`

实现这一点后，脚本将能在大多数对手面前稳定地在子网上取得点数（至少在较大的棋盘上），有时甚至能走运击败最简单的派系。

&nbsp;

#### 后续步骤

我们还可以做很多事情来改进脚本。其一，它目前只玩一局游戏，每次都必须重新启动！另外，它还没有在游戏结束后重置子网。

此外，脚本只知道少数几种走法，还不懂得如何吃掉或防守网络。

&nbsp;

#### 杀死重复脚本

由于任意时刻只有一个子网处于活动状态，你不希望脚本的多个副本同时运行并相互竞争。在启动时杀死与你的 IPvGO 脚本同名的其他脚本可能会有帮助。这可以使用 `ns.getRunningScript()` 获取脚本详情，并用 `ns.kill()` 移除脚本的旧副本。

&nbsp;

### 走法选项：吃掉对手的网络

如果敌对派系的网络只剩下最后一个开放端口，在那个空节点放置路由器就会吃掉并摧毁整个网络。

要找出哪些网络有被吃掉的风险，`ns.go.analysis.getLiberties()` 显示每个网络有多少个空节点/开放端口。与 `getBoardState()` 和 `getValidMoves()` 一样，给定点所在网络的气数（开放端口数）可以通过 `getLiberties()` 返回网格上的坐标 `[x][y]` 获取。

```text
Detect moves to capture the opponent's routers:
   For each point on the board:
      * If the empty point is a valid move, and
      * If a point to the north, south, east, or west is a router with exactly 1 liberty, and
      * That point is controlled by the opponent [it is a "O" via getBoardState()]

      Then, playing that move will capture the opponent's network.
```

&nbsp;

### 走法选项：防守你的网络免被吃掉

`getLiberties()` 也可用于检测你自己的网络是否有被吃掉的风险，并寻找走法来尝试挽救它。

```text
Detect moves to defend a threatened network:
   For each point on the board:
      * If the empty point is a valid move, and
      * If a point to the north, south, east, or west is a router with exactly 1 liberty, and
      * That point is controlled by the player [it is a "X" via getBoardState()]

      Then, that network is in danger of being captured.


To detect if that network can be saved:

* Ensure the new move will not immediately allow the opponent to capture:
  * That empty point ALSO has two or more empty points adjacent to it [a "." via getBoardState()], OR
  * That empty point has a friendly network adjacent to it, and that network has 3+ liberties

  Then, playing that move will prevent your network from being captured (at least for a turn or two)
```

&nbsp;

### 走法选项：扼杀对手的网络

在某些情况下，对手的网络还**不能**被吃掉，但通过在它周围放置路由器，可以在未来的一步吃掉它。（或者至少迫使对手花步数防守其网络。）

有很多方法可以实现这一点，但最简单的是寻找剩余气数最少的对方网络（理想情况为 2），并找到一个与它接触的安全位置来放置路由器。

为了确保这一步不会立即被反吃，要确保你落子的点有两个相邻的空节点，或者接触一个拥有 3 个以上气数的友方网络。（这与防守友方链走法中的检查相同。）

&nbsp;

### 走法选项：扩展你网络与空节点的连接

网络接触的空节点越多，它就越强，影响的领地就越多。因此，放置既能接触友方网络、又能接触尽可能多开放节点的路由器，通常是一步强手。

这类似于防守网络免被立即吃掉的逻辑。寻找开放端口最少的友方网络，并找到一个与它相邻且接触多个其他空节点的空节点。

&nbsp;

### 走法选项：包围空间以控制空节点

围棋策略的一个关键部分是完整包围成组的空节点。本文档开头的示例只是简单地留出特定节点并希望它们保持为空，但这可以用更好的方式完成。

作为一种简单方法，寻找满足以下条件的可能走法：

- 与两个独立的空节点相邻（它会将这些开放区域分割开）
- 与一枚友方棋子以及棋盘边缘相邻（或者与来自不同链的第二枚友方棋子相邻）

这会找到将你的链连接在一起、或连接到棋盘边缘，并在此过程中分割空白空间的走法。这让你能控制空间，在此过程中让对手更难吃掉你的链。

&nbsp;

### 选择好的走法选项

有多个合理走法可供选择是有帮助的，但选择正确的选项对于写出强大的围棋脚本很重要。在某些情况下，如果某种走法类型可用，几乎总是值得执行（例如防守你的网络免被立即吃掉，或吃掉脆弱的敌方网络）

每个 IPvGO 派系都有几种他们几乎总是会选择的走法（例如 The Black hand 总是在可能时选择吃子）。想出一个简单的优先级列表是开始与这些脚本竞争的好方法。实验一下，看看什么最有效！

不过，这个想法可以通过加入诸如被威胁或易被吃掉的网络规模等信息来改进。例如，牺牲一个路由器来吃掉一个大型敌方网络可能很值得。为一个大型网络增加两个新的开放端口很有帮助，但把对手的网络限制到一个开放端口可能更好。

&nbsp;

### 其他类型的走法选项

**准备入侵对手**

完全被单个玩家包围并控制的空白区域可以通过 `ns.go.analysis.getControlledEmptyNodes()` 查看。然而，仅仅因为该区域目前被对手控制，并不意味着它不能被攻击！先从外部包围对手的网络，然后通过攻击它所包围和控制的空白区域就可以吃掉它。（注意，这仅适用于内部只有一个空节点的网络：如果它们有多个内部空点，自杀规则会阻止你填入其中任何一个）

**包裹空白空间**

起始脚本使用一些非常简单的逻辑来在网络内部留出开放的空节点（只是排除 `x % 2 === 0 && y % 2 === 0` 的点）。然而，主动寻找包围空白空间的方法非常强。

寻找将网络连接到棋盘边缘且接触空节点的走法，或者寻找连接两个网络并接触空节点的走法。或者，寻找接触友方网络并分割一串空节点的走法。

**跳跃与马步**

派系目前在大多数情况下只考虑直接连接到友方或敌方网络的走法。不过，尤其是在较大的棋盘上，把路由器放在离现有线/网络几个格子远的位置，比一次连接一个相邻节点的较慢走法能让玩家影响更多领地。考虑跳过一个或两个节点，或斜着走，或组合它们形成 L 形跳跃（像国际象棋中的马步）

**模式匹配**

围棋中有很多强大的形状，值得尝试重现。派系会寻找从玩家网络之间斜插并将它们切开的方法。它们也会寻找包裹孤立敌方路由器的方法。考虑建立一个小型强形状库，然后在棋盘上寻找匹配它们的形状（或它们的旋转、镜像）。确切的形状需要对围棋做一些研究，但网上有大量关于这个想法的优秀文档。

**制造“眼”**

如果单个网络完整包围两个不同的、不相连的空节点，它就永远无法被吃掉。（如果它只有一个内部空气空间，对手最终可以包围并填入以吃掉网络。但如果有两个，自杀规则会阻止他们填入任一内部空白空间。）检测能形成 8 字形或把被包围的一串空节点分成两串更小空节点的走法，非常强。

此外，如果对手只有唯一这样的走法，先下在那里挡住它通常极具破坏性，甚至可能导致其网络被吃掉。

&nbsp;

更深入地研究这个想法会涉及编写自己的代码来识别棋子链（以及连续的空节点）。

- 找出所有像上面“包围空白空间”想法那样分割空白空间并连接两条链、或一条链与边缘的走法
- 在内存中的示例棋盘上逐一应用这些走法
- 识别结果棋盘中的所有链和连续空节点组，以及哪些颜色的棋子包围了新的空节点组
- 优先选择让你的玩家颜色完全包围最多空节点组的走法
- 或者，计算每条友方链接触多少个空节点组，并优先选择为友方链创建第二个此类“眼”的走法
