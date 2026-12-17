# 基础玩法 – 术语

## 基础玩法

你的家用服务器上有一本 `corporation-management-handbook.lit`，读一读它。

如果你愿意，也可以前往 Sector-12 的市政厅并通过界面创建企业。不过，你确实应该用脚本完成所有操作。

在 BN3 中创建企业时可以使用启动资金（seed money）。

你可以扩展到多个行业。为此，需要选择一个行业并创建一个部门。农业是最好的起始行业。详情请查看这一[节](./industry-supply-chain.md)。

每个部门最多可以扩展到 6 座城市。

每个行业都有不同的输入材料和输出材料/产品。例如：农业需要水和化学品来生产植物和食物。每种材料旁边的数字是它的“系数”（你也可以叫它“权重”或“因子”）。

$$
0.5\ \textit{Water}+0.2\ \textit{Chemicals} \Rightarrow 1\ \textit{Plants}+1\ \textit{Food}
$$

企业中没有“离线进度”。当你下线时，企业会累积奖励时间（bonus time）。

企业在 5 个状态之间持续循环：START → PURCHASE → PRODUCTION → EXPORT → SALE → START。动作发生在状态被*进入*时，也就是说，当状态为 PURCHASE 时，表示采购刚刚发生。一个周期（走完一轮这些状态转换）需要 10 秒。如果你有足够的奖励时间，则只需要 1 秒。详情请查看这一[节](./miscellany.md)。

每个部门都有自己的“部门生产倍率”（division product multiplier）。这个倍率可以通过购买[增产材料](./boost-material.md)来提升：AI Cores、Hardware、Real Estate 和 Robots。

你应该四处看看以熟悉界面。新手容易困惑的地方是如何设置购买材料的“buy value”。我们有“采购”（Purchase）和“批量采购”（Bulk purchase）两种方式：

- 采购：这是“每秒购买量”。例如：在第 1 个周期输入“100”，那么在第 2 个周期进入 PURCHASE 状态时，你的库存中会有 100\*10 个单位。使用此选项可以购买超过现有资金的量（并进入负债）。重要提示：当你拥有足够数量的材料后，必须按下“Clear purchase”，否则它会一直购买，直到耗尽仓储空间。
- 批量采购：精确购买你想要的量，必须预先付款。

如果你想购买东西，写个脚本来做。手动操作太容易出错了。

将鼠标悬停在“Storage space”上，就能看到材料/产品占用的空间以及仓库中的单位数量。

## 术语

Smart Supply：自动购买最优数量的输入材料单位。

Export：允许在部门之间导出/导入材料。

Wilson：Wilson Analytics 升级。

Market-TA2：自动为输出材料/产品设置最优价格。

RP：研究点数。
