# 最优售价与 Market-TA2

## 市场价格与加价上限

市场价格：

- 材料：`material.marketPrice`。
- 产品：`product.productionCost`。该值基于 `ProductMarketPriceMult`、输入材料的 `MarketPrice` 和 `Coefficient`。
  - $n = {Number\ of\ input\ materials}$
  - $ProductMarketPriceMult = 5$

$$
ProductMarketPrice = ProductMarketPriceMult\ast\sum_{i = 1}^{n}{MaterialMarketPrice_i\ast MaterialCoefficient_i}
$$

加价上限：这是你在销量受到负面影响之前，最多能把价格提高到市场价格之上的幅度。
例如：假设某产品的 MarketPrice = 5000，MarkupLimit = 700。如果你把价格设为小于或等于 5700，该产品的销量就不会受到惩罚。

- 材料：

$$
MaterialMarkupLimit = \frac{MaterialQuality}{MaterialMarkup}
$$

- 产品：

$$
ProductMarkupLimit = \frac{Max(ProductEffectiveRating,0.001)}{ProductMarkup}
$$

## 销量

`MaxSalesVolume` 是你在 SALE 状态下最多可以售出的物品数量。

`PotentialSalesVolume` 是理论销量。

`MarkupMultiplier` 由分段函数定义，取决于售价、市场价格和加价上限。

$$
MaxSalesVolume = PotentialSalesVolume\ast MarkupMultiplier
$$

### 潜在销量

`PotentialSalesVolume` 取决于：

- 材料的质量和产品的有效评级。
- Business 员工数量。
- Advert。
- Demand 和 Competition。
- ABC SalesBots。

它是 6 个倍率的乘积：

$$
PotentialSalesVolume = \ ItemMultiplier\ast BusinessFactor\ast AdvertFactor\ast MarketFactor\ast SaleBotsBonus\ast ResearchBonus
$$

- 质量/有效评级倍率：
  - 材料：
    $$ItemMultiplier = MaterialQuality + 0.001$$
  - 产品：
    $$ItemMultiplier = 0.5\ast(ProductEffectiveRating)^{0.65}$$
- Business 因子：
  - `BusinessProduction = 1 + office.employeeProductionByJob["Business"]`

$$
{BusinessFactor = (BusinessProduction)}^{0.26} + \left({BusinessProduction}\ast{0.0001}\right)
$$

- Advert 因子：

$$
AwarenessFactor = (Awareness + 1)^{IndustryAdvertisingFactor}
$$

$$
PopularityFactor = (Popularity + 1)^{IndustryAdvertisingFactor}
$$

$$
RatioFactor = \begin{cases}Max(0.01,\frac{Popularity + 0.001}{Awareness}), & Awareness \neq 0 \newline 0.01, & Awareness = 0 \end{cases}
$$

$$
AdvertFactor = (AwarenessFactor\ast PopularityFactor\ast RatioFactor)^{0.85}
$$

- 市场因子：

$$
MarketFactor = Max\left(0.1,{Demand\ast(100 - Competition)}\ast{0.01}\right)
$$

- 企业的升级加成：`SalesBots` 加成。
- 部门的研究加成：始终为 1。目前没有任何研究能提高销售加成。

### 加价倍率

$$
MarkupMultiplier = \begin{cases}10^{12} & SellingPrice \in (-\infty, 0] \newline \frac{MarketPrice}{SellingPrice} & SellingPrice \in (0, MarketPrice] \newline 1 & SellingPrice \in (MarketPrice, MarketPrice + MarkupLimit] \newline \left(\frac{MarkupLimit}{SellingPrice - MarketPrice}\right)^{2} & SellingPrice \in (MarketPrice + MarkupLimit, \infty) \end{cases}
$$

按上述公式顺序分析 4 个区间：

- 区间 1：我们可以把 `SellingPrice` 设为 0，获得极高的 `MarkupMultiplier`。有了这个高值，无论其他因素如何，我们都能售出所有单位。这是丢弃库存单位最快的方式。
- 区间 2：`MarkupMultiplier` 是“加成倍率”。它能提升 `PotentialSalesVolume`。这意味着你可以通过把 `SellingPrice` 设在 `MarketPrice` 以下来提高销量。
- 区间 3：`MaxSalesVolume` = `PotentialSalesVolume`（无加成，无惩罚）。Market TA1 总是把 `SellingPrice` 设为 `MarketPrice + MarkupLimit`。这意味着你可以以高于市场的价格出售，同时确保销量不受负面影响。
- 区间 4：`MarkupMultiplier` 是惩罚修正。稍后再详细讨论这种情况。

### 最大化销量

要提高 `MaxSalesVolume`，你可以：

- 提升材料质量和产品有效评级。
- 雇佣更多 Business 员工。
- 提高 Advert 等级。
- 提高 ABC SalesBots 等级。
- 把价格定得低于市场价格。注意，在大多数情况下你不应该这样做。如果需要这样做，很可能是你的策略有缺陷，需要修正。

## 最优售价

假设我们想卖掉所有库存单位。定义：

$$
ExpectedSalesVolume = \frac{StoredUnits}{10}
$$

假设我们可以卖掉所有库存单位。

$$
MaxSalesVolume = ExpectedSalesVolume
$$

≡

$$
PotentialSalesVolume\ast MarkupMultiplier = ExpectedSalesVolume
$$

≡

$$
PotentialSalesVolume\ast\left(\frac{MarkupLimit}{SellingPrice - MarketPrice}\right)^{2} = ExpectedSalesVolume
$$

≡

$$
\frac{MarkupLimit}{SellingPrice - MarketPrice} = \sqrt{\frac{ExpectedSalesVolume}{PotentialSalesVolume}}
$$

≡

$$
SellingPrice = \frac{MarkupLimit\ast\sqrt{PotentialSalesVolume}}{\sqrt{ExpectedSalesVolume}} + MarketPrice
$$

有两种情况：

- 当 `PotentialSalesVolume` > `ExpectedSalesVolume` 时，我们可以接受惩罚修正（`MarkupMultiplier` < 1），并把价格提高到 `MarketPrice + MarkupLimit` 以上。
- 当 `PotentialSalesVolume` <= `ExpectedSalesVolume` 时：`MarketPrice` <= `SellingPrice` <= `MarketPrice + MarkupLimit`。
  - 售价仍然高于市场价格。
  - 没有惩罚修正。在这种情况下，我们本来就无法卖掉所有物品，所以没有惩罚修正至少意味着情况不会更糟。

这就是 Market-TA2 的做法。它假设我们可以毫无问题地卖掉所有库存单位（`PotentialSalesVolume` > `ExpectedSalesVolume`），并且可以接受惩罚修正。如果是这样，它假设 `MaxSalesVolume = ExpectedSalesVolume`，“利用”上一部分的区间 4，找出尽可能高的价格。否则，价格位于区间 3，`MaxSalesVolume` 不会受到负面影响。

这也是我们不必理会 Market-TA1 的原因。它只是设置 `SellingPrice = MarketPrice + MarkupLimit`。这意味着 Market-TA1 只是为我们设置了一个“安全”的 `SellingPrice`，并保证不会因定价过高而受罚。然而，在大多数情况下（高质量材料、好产品、高 Advert 等），`PotentialSalesVolume` 远高于 `ExpectedSalesVolume`。这种情况下，Market-TA1 给出的“安全”`SellingPrice` 太低了，而用 Market-TA2 可以找到高得多的 `SellingPrice`。

要使用 Market-TA2 的公式，我们需要 `MarkupLimit`。对于产品，我们需要 `ProductMarkup` 来计算 `MarkupLimit`，但 `ProductMarkup` 无法通过 NS API 访问。我们有两种解决方案：

- 计算近似值。查看上一节了解如何做。
- 直接计算 `MarkupLimit`：
  - 把 `SellingPrice` 设为一个非常高的值。它必须高到我们无法卖掉所有产出单位（`MaxSalesVolume < ExpectedSalesVolume`）。这会迫使游戏施加包含 `MarkupLimit` 的惩罚修正。
  - 等待 1 个周期以获取 `ActualSalesVolume`。它是 `product.actualSellAmount` 和 `material.actualSellAmount`。
  - 用 `ActualSalesVolume` 代替前面公式中的 `ExpectedSalesVolume`：$MarkupLimit = (SellingPrice - MarketPrice)\ast\sqrt{\frac{ActualSalesVolume}{PotentialSalesVolume}}$
  - 由 `MarkupLimit` 计算 `ProductMarkup`，保存 `ProductMarkup` 以便以后复用。`ProductMarkup` 永远不会变化。
