# 财务报表

## 总资产

`TotalAssets` 是以下各项之和：

- 资金。
- 每个部门：
  - 部门的 `RecoupableValue`。它是以下各项之和的一半：
    - 行业的初始成本。
    - 该部门扩展到的每座城市（不包括 Sector-12）：
      - 办公室的初始成本。
      - 仓库的初始成本。
  - 输出材料：`material.stored * material.averagePrice`。
  - 产品：`product.stored * product.productionCost`。

这个值由 `TotalAssets` 和 `PreviousTotalAssets` 记录。

每次“动作”（买茶、举办派对、购买升级等）都会通过 `gainFunds`/`loseFunds` 增减资金。每个动作要么是“长期”（`FundsSourceLongTerm`），要么是“短期”（`FundsSourceShortTerm`）。如果动作是“长期”的，它会修改 `totalAssets`。

```typescript
if (LongTermFundsSources.has(source)) {
  this.totalAssets += amt;
}
this.funds += amt;
```

`FundsSourceLongTerm` 和 `FundsSourceShortTerm` 位于 `FundsSource.ts`。

## 估值

周期估值：

- AssetDelta：

$$
AssetDelta = \frac{TotalAssets - PreviousTotalAssets}{10}
$$

- 上市前：
  - 如果 `AssetDelta` 大于 0，则用于计算估值。
  - 公式：
    $$Valuation = \left( 10^{10} + \frac{Funds}{3} + AssetDelta\ast 315000 \right)\ast\left( \sqrt[12]{1.1} \right)^{NumberOfOfficesAndWarehouses}$$
  - 估值向下取整到最近的百万。
- 上市后：
  - `AssetDelta` 会受到 `DividendRate` 影响：
    $$AssetDelta = AssetDelta\ast(1 - DividendRate)$$
  - 公式：

$$
Valuation = (Funds + AssetDelta\ast 85000)\ast\left(\sqrt[12]{1.1}\right)^{NumberOfOfficesAndWarehouses}
$$

- 估值的最小值为 $10^{10}$。
- 估值会乘以 `CorporationValuation`。许多 BitNode 会通过这个倍率削弱企业。

企业的估值是最近 10 个周期估值的平均值。

当企业估值大于或等于 100e12 时，解锁贿赂派系换取声望的功能。兑换比例：1e9/声望。

## 投资报价

共有 4 轮投资。

每轮都有自己的 `FundingRoundShares` 和 `FundingRoundMultiplier`。

- $FundingRoundShares = [0.1, 0.35, 0.25, 0.2]$
- $FundingRoundMultiplier = [3, 2, 2, 1.5]$

公式：

$$
Offer = CorporationValuation\ast FundingRoundShares\ast FundingRoundMultiplier
$$

分析：

- 报价取决于 `Funds`、`AssetDelta` 和 `NumberOfOfficesAndWarehouses`。
  - `Funds` 通常会被耗尽以改善部门。
  - `NumberOfOfficesAndWarehouses` 是乘数的指数，可以通过创建[占位部门](./miscellany.md)来增加。在第 3 轮及以后，当资金充足时，这是获得更高报价的简单办法。
  - `AssetDelta` 乘以 315000，因此它是报价的主要来源。
- 假设我们能卖出所有产出的单位并且不再购买增产材料，那么 `AssetDelta` 就是资金增量，而资金增量就是利润。这就是我们尽力提升利润的原因。

## 股息与 Tribute modifier

你的股息会受到一种名为 `TributeModifier` 的惩罚修正的负面影响。`TributeModifier` 取决于 `CorporationSoftcap`。在 BN3 中，`CorporationSoftcap` 为 1。

$$
TributeModifier = 1.15 - CorporationSoftcap
$$

`ShadyAccounting` 将 `TributeModifier` 降低 0.05。

`GovernmentPartnership` 将 `TributeModifier` 降低 0.1。

公式：

$$
TotalDividends = DividendRate\ast(Revenue - Expenses)\ast 10
$$

$$
Dividend = \left(OwnedShares\ast\frac{TotalDividends}{TotalShares}\right)^{1 - TributeModifier}
$$

留存收益：

$$
RetainedEarning = (1 - DividendRate)\ast(Revenue - Expenses)\ast 10
$$

股息会加到玩家的钱里。留存收益会加到企业的资金里。这意味着提高 `DividendRate` 会降低企业估值。

## 股份

自筹资金：

- 花费 150b。
- 总股份：1b。
- 初始持有股份：1b。

使用启动资金：

- 不花钱。
- 总股份：1.5b。
- 初始持有股份：1b。

在每轮投资中，投资者会拿走初始持有股份的一定比例。每轮的比例在 `FundingRoundShares` 中。

如果你的企业是自筹资金的，并且你卖掉了 CEO 职位，那么创建下一个企业只需要 50b。

`TargetSharePrice`：

$$
OwnershipPercentage = \frac{OwnedShares}{TotalShares}
$$

$$
TargetSharePrice = \frac{CorporationValuation*\left(0.5+\sqrt{OwnershipPercentage}\right)}{TotalShares}
$$

企业上市时，初始股价为 `TargetSharePrice`。

股价在 START 状态更新。

$$
SharePrice = \begin{cases} SharePrice\ast(1 + Math.random()\ast 0.01), & SharePrice \leq TargetSharePrice \newline SharePrice\ast(1 - Math.random()\ast 0.01), & SharePrice > TargetSharePrice\end{cases}
$$

最低股价为 0.01。

发行新股：

- 新发行股份的最大数量为总股份的 20%。
- 发行的新股数量必须是 1000 万的倍数。
- 新股价格：

$$
NewOwnershipPercentage = \frac{OwnedShares}{TotalShares+NewShares}
$$

$$
NewSharePrice = \frac{CorporationValuation\ast\left(0.5+\sqrt{NewOwnershipPercentage}\right)}{TotalShares}
$$

- 利润：

$$
Profit = {NewShares\ast(SharePrice + NewSharePrice)}\ast{0.5}
$$

- 利润会加到企业的资金里。
- `DefaultCooldown` 为 4 小时。
- 冷却时间：

$$
Cooldown = DefaultCooldown\ast\frac{TotalShares}{10^{9}}
$$

- 部分新股会加入 `InvestorShares`，其余加入 `IssuedShares`。
  - `MaxPrivateShares`：
    $$MaxPrivateShares = {NewShares}\ast{0.5}\ast\frac{InvestorShares}{TotalShares}$$
  - `PrivateShares` 在 0 到 `MaxPrivateShares` 之间随机取值，四舍五入到最近的 1000 万。
  - `InvestorShares`：
    $$InvestorShares = InvestorShares + PrivateShares$$
  - `IssuedShares`：
    $$IssuedShares = IssuedShares + NewShares - PrivateShares$$

出售股份：

- 我们不能卖掉自己全部的股份。
- 一次出售不能超过 $10^{14}$ 股。
- 冷却时间为 1 小时。
- 卖出的股份会加入 `IssuedShares`。

回购股份：

- 我们只能回购已发行的股份。政府持有的股份（使用启动资金时）和投资者持有的股份无法回购。
- 必须以市场价格 10% 的溢价回购股份。
- 我们不能使用企业的资金回购股份，必须用自己的钱购买。
- 一次回购不能超过 $10^{14}$ 股。

卖出/回购的股份会分多个“迭代”处理。

- 每次迭代处理的股份数量为 shareSalesUntilPriceUpdate。默认值为 $10^6$。
- 每次迭代都会重新计算股价。

$$
OwnershipPercentage = \frac{OwnedShares - ProcessedShares}{TotalShares}
$$

$$
TargetSharePrice = \frac{CorporationValuation\ast\left(0.5 + \sqrt{OwnershipPercentage}\right)}{TotalShares}
$$

$$
SharePrice = \begin{cases} SharePrice\ast 1.005, SharePrice \leq TargetSharePrice \newline SharePrice\ast 0.995, SharePrice > TargetSharePrice\end{cases}
$$
