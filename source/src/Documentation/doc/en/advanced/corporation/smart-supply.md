# Smart Supply（智能供应）

## 逻辑

创建一个名为 `getLimitedRawProduction` 的函数：

- 计算 `RawProduction`。
- 把 `RawProduction` 乘以 10。
- 计算 `RequiredStorageSpaceOfEachOutputUnit`。它是生产一个输出单位时仓库仓储空间的净变化。
- 如果 `RequiredStorageSpaceOfEachOutputUnit` 大于 0：
  - 计算 `MaxNumberOfOutputUnits`。它是我们在仓库空闲空间中最多能生产并存储的单位数量。
  - 如有需要，将 `RawProduction` 限制为 `MaxNumberOfOutputUnits`。

创建一个名为 `SmartSupplyData` 的映射。它的键是 `${divisionName}|${city}`，值是稍后会计算的 `TotalRawProduction`。

在 PURCHASE 状态之后：

- 用 0 初始化 `TotalRawProduction`。
- 如果部门生产材料：调用 `getLimitedRawProduction`，然后把返回值加到 `TotalRawProduction`。
- 如果部门生产产品：
  - 遍历该部门的所有产品。
  - 如果产品已完成，调用 `getLimitedRawProduction`，然后把返回值加到 `TotalRawProduction`。
- 把 `TotalRawProduction` 设置到 `SmartSupplyData`。

在 PURCHASE 状态之前：

- 检查仓库是否拥堵。如果拥堵，提醒玩家并尝试缓解情况。
- 找出生产材料/产品所需的每种输入材料数量：
  - 从 `SmartSupplyData` 获取 `TotalRawProduction`。
  - 把 `TotalRawProduction` 乘以输入材料的系数。
- 找出哪种输入材料产生的输出单位最少。
- 把所有输入材料对齐到最小的数量。
- 计算我们尝试购买的所有输入材料的总体积。
- 如果空闲空间不足，对所需数量应用一个倍率，避免仓库溢出。
- 从所需数量中扣除仓库中已存储的输入材料单位数量。
- 购买输入材料。

## 检测仓库拥堵

仓库可能因多种原因发生拥堵。一种常见情况是：计算输入材料所需数量的逻辑没有考虑空闲空间和仓库中已存储的输入材料单位。此时，仓库会被过量的输入材料填满，生产流程会因为产出单位没有空闲空间而完全停止。

对于每种情况，我们都需要找到检测拥堵并缓解它的方法。对于上述情况，我们可以使用这个简单的启发式方法：

- 创建一个名为 `WarehouseCongestionData` 的映射。它的键是 `${divisionName}|${city}`，值是我们怀疑仓库拥堵的次数。
- 每个周期检查输出材料/产品的 `material.productionAmount` 和 `product.productionAmount`。
  - 如果 `productionAmount` 为 0，则把映射中该仓库条目的值加 1。否则，把该条目的值设为 0。
  - 如果条目的值大于 5，仓库非常可能已经拥堵。
- 这个启发式方法基于以下观察：当仓库被过量输入材料填满时，生产流程完全停止，这意味着 `productionAmount` 为 0。我们等待 5 次以减少误报。
- 当我们启动 Smart Supply 脚本时，输出材料/产品的 `productionAmount` 可能为 0，因为之前的周期里没有任何东西控制生产流程。

当输入材料过量时，丢弃所有输入材料是最简单的缓解措施。它效率不高，但能让生产线最快重启。
