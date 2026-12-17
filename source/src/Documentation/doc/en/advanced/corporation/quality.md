# 质量

## 基础术语

我们先定义一些术语：

- `AvgInputQuality`：输入材料的平均质量。
- `MaxOutputQuality`：输出材料质量的最大值。
- `OutputQuality`：输出材料质量的最终值。该值始终小于或等于 `MaxOutputQuality`。
- `MaxOutputRating`：输出产品评级的最大值。
- `OutputRating`：输出产品评级的最终值。该值始终小于或等于 `MaxOutputRating`。

每个行业都有一组输入材料及其系数，例如，农业需要水和化学品，它们的系数分别是 [0.5, 0.2]。这些系数不影响 `AvgInputQuality`。`AvgInputQuality` 是仓库中所有输入材料质量的平均值。例如，如果农业部门的仓库中有水（质量 1）和化学品（质量 11），则 `AvgInputQuality` 为 (1+11)/2。

购买来的材料是低质量的，其质量始终为 1。

当你在不同部门之间导入/导出材料时，你会看到某些输入材料的质量不断变化。EXPORT 状态后质量较高，但 PURCHASE 状态后质量会下降。仓库中材料的质量会在这 2 个状态中重新计算。

在 PURCHASE 状态，材料质量会被低质量的购买材料（质量 1）稀释。

$$
Quality = \frac{Quality\ast CurrentQuantity + BuyAmount}{CurrentQuantity + BuyAmount}
$$

在 PRODUCTION 状态，“稀释后”的质量值用于计算 `AvgInputQuality`。

在 EXPORT 状态：

$$
Quality = \frac{Quality\ast CurrentQuantity + ImportQuality\ast ImportAmount}{CurrentQuantity + ImportAmount}
$$

支援部门的生产能力应该保持平衡。`ImportAmount`（支援部门导出的材料单位数量）不需要等于所需的输入材料单位数量，但也不能太小。

## 材料

`MaxOutputQuality` 是 3 项值之和：

- Engineer 项：
  - `EngineerProduction = office.employeeProductionByJob["Engineer"]`

$$
EngineerSummand = \frac{EngineerProduction}{90}
$$

- 研究点数项：

$$
ResearchPointSummand = (RP)^{IndustryScienceFactor}
$$

- AI Cores 项（如果仓库中有 AI Cores）：

$$
AICoresSummand = AICoresQuantity^{IndustryAICoreFactor}\ast{0.001}
$$

输出质量：

$$
OutputQuality = \sqrt{MaxOutputQuality}\ast AvgInputQuality
$$

根据上述公式，我们得到以下结论：

- 在早期轮次，提高 RP 是提升 `MaxOutputQuality` 的最佳方式。对于科学因子高的行业（如化工）尤其如此。
- 在后期轮次（第 3 轮及以后），我们有大量资金升级办公室。这种情况下，`MaxOutputQuality` 最重要的因素是 `EngineerProduction`。“Engineer”比“Research & Development”更重要。
- `OutputQuality` 从 `MaxOutputQuality` 的平方根开始。`AvgInputQuality` 会把它提升，直到达到 `MaxOutputQuality`。
- 下面是一个用于检查是否需要提高 `AvgInputQuality` 的简单策略：
  - 如果 `AvgInputQuality` 的平方大于或等于当前输出质量，就没问题。
  - 如果不是，则需要提高输入材料质量。这通常意味着你需要改进支援部门。

## 产品

`MaxOutputRating` 即 product.rating。

游戏界面把 `OutputRating` 显示为“Effective rating”。

输出评级：

$$
OutputRating = \sqrt{MaxOutputRating}\ast AvgInputQuality
$$

使用与材料相同的策略来检查 `AvgInputQuality`。
