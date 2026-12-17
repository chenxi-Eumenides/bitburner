# 解锁项、升级与研究

## 解锁项

| **名称**                  | **价格**   | **描述**                                                                                                                                            |
| ------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export                    | 20e9      | 允许在不同部门之间导出材料。极其重要。在第 2 轮开始时购买。                                                 |
| Smart Supply              | 25e9      | 启用“Smart Supply”功能。只有在你没有实现自定义 [Smart Supply](./smart-supply.md) 脚本时才购买。                                    |
| Market Research - Demand  | 5e9       | 解锁 [Demand](./demand-competition.md) 数据。实现自定义 [Market-TA2](./optimal-selling-price-market-ta2.md) 脚本时需要它。      |
| Market Data - Competition | 5e9       | 解锁 [Competition](./demand-competition.md) 数据。实现自定义 [Market-TA2](./optimal-selling-price-market-ta2.md) 脚本时需要它。 |
| Shady Accounting          | 500e12    | 将 [TributeModifier](./financial-statement.md) 降低 0.05                                                                                                 |
| Government Partnership    | 2e15      | 将 [TributeModifier](./financial-statement.md) 降低 0.1                                                                                                  |

&nbsp;

## 升级

每个升级都有不同的 `BasePrice`、`PriceMult`、`Benefit`。

大多数升级会影响所有部门。

有 3 种特殊升级。这些升级只影响所属部门，并且成本和收益公式不同。

- 仓库。查看这一[部分](./warehouse.md)。
- 办公室。查看这一[部分](./office.md)。
- Advert。查看这一[部分](./wilson-analytics-advert.md)。

普通升级的公式：

- 升级成本：

$$
UpgradeCost = BasePrice\ast{PriceMult}^{CurrentLevel}
$$

- 从等级 0 升级到等级 n 的成本：

$$
UpgradeCost_{From\ 0\ to\ n} = \sum_{k = 0}^{n - 1}{BasePrice\ast {PriceMult}^k}
$$

≡

$$
UpgradeCost_{From\ 0\ to\ n} = BasePrice\ast\left( \frac{1 - {PriceMult}^{n}}{1 - PriceMult} \right)
$$

≡

$$
UpgradeCost_{From\ 0\ to\ n} = BasePrice\ast\left( \frac{{PriceMult}^{n} - 1}{PriceMult - 1} \right)
$$

- 从等级 a 升级到等级 b 的成本：

$$
UpgradeCost_{From\ a\ to\ b} = \sum_{k = 0}^{b - 1}{BasePrice\ast {PriceMult}^k} - \sum_{k = 0}^{a - 1}{BasePrice\ast {PriceMult}^k}
$$

≡

$$
UpgradeCost_{From\ a\ to\ b} = BasePrice\ast\left( \frac{{PriceMult}^{b} - 1}{PriceMult - 1} \right) - BasePrice\ast\left( \frac{{PriceMult}^{a} - 1}{PriceMult - 1} \right)
$$

≡

$$
UpgradeCost_{From\ a\ to\ b} = BasePrice\ast\left( \frac{{PriceMult}^{b} - {PriceMult}^{a}}{PriceMult - 1} \right)
$$

- 给定 `MaxCost` 时的最大升级等级：

$$
MaxUpgradeLevel = \log_{PriceMult}\left( MaxCost\ast\frac{PriceMult - 1}{BasePrice} + (PriceMult)^{CurrentLevel} \right)
$$

- 收益：所有收益都是倍率。`BaseBenefit` 为 1。

$$
Benefit = BaseBenefit + Benefit\ast CurrentLevel
$$

&nbsp;  
普通升级：

| **名称**                           | **基础价格** | **价格倍率**         | **收益**    | **类型**                |
| ---------------------------------- | -------------- | -------------------- | ----------- | ----------------------- |
| SmartFactories                     | 2e9            | 1.06                 | 0.03        | 生产              |
| SmartStorage                       | 2e9            | 1.06                 | 0.1         | 仓储                |
| WilsonAnalytics                    | 4e9            | 2                    | 0.005       | Advert 收益       |
| NuoptimalNootropicInjectorImplants | 1e9            | 1.06                 | 0.1         | 员工创造力   |
| SpeechProcessorImplants            | 1e9            | 1.06                 | 0.1         | 员工魅力     |
| NeuralAccelerators                 | 1e9            | 1.06                 | 0.1         | 员工智力 |
| FocusWires                         | 1e9            | 1.06                 | 0.1         | 员工效率   |
| ABCSalesBots                       | 1e9            | 1.07                 | 0.01        | 销售                   |
| ProjectInsight                     | 5e9            | 1.07                 | 0.05        | RP                      |

&nbsp;  
特殊升级：

| **名称**  | **基础价格** | **价格倍率** | **类型**             |
| --------- | -------------- | -------------------- | -------------------- |
| Warehouse | 1e9            | 1.07                 | 仓储              |
| Office    | 4e9            | 1.09                 | 办公室大小        |
| Advert    | 1e9            | 1.06                 | Awareness/Popularity |

&nbsp;  
建议：

- 第 1 轮：
  - SmartStorage 和 Warehouse 是这一轮最重要的升级。
  - 只购买 1 或 2 级 Advert。
- 第 2 轮：
  - SmartFactories、SmartStorage 和 Warehouse 是这一轮最重要的升级。
  - 只为农业部门购买 1 级 Office 和几级 Advert。
  - 不要为化工部门购买 Office/Advert。
- 查看更多建议请查看这一[节](./general-advice.md)，尤其是第 3 轮及以后。

## 研究

每项研究都有一组倍率。例如：`sciResearchMult`、`productionMult` 等。

某一类型研究的收益是所有同类型研究倍率的乘积。

| **类型**              | **研究**                                  | **倍率**       | **效果**              |
| --------------------- | --------------------------------------------- | -------------- | ----------------------- |
| advertisingMult       | 无研究                                   | 1              | Advert 收益       |
| employeeChaMult       | CPH4 Injections                               | 1.1            | 员工魅力     |
| employeeCreMult       | CPH4 Injections                               | 1.1            | 员工创造力   |
| employeeEffMult       | CPH4 Injections, Overclock                    | 1.1\*1.25      | 员工效率   |
| employeeIntMult       | CPH4 Injections, Overclock                    | 1.1\*1.25      | 员工智力 |
| productionMult        | Drones -- Assembly Self-Correcting Assemblers | 1.2\*1.1       | 生产              |
| productProductionMult | uPgrade: Fulcrum                              | 1.05           | 产品产量    |
| salesMult             | 无研究                                   | 1              | 销售                   |
| sciResearchMult       | Hi-Tech R&D Laboratory                        | 1.1            | RP                      |
| storageMult           | Drones - Transport                            | 1.5            | 仓储                 |

&nbsp;  
研究列表：

| **名称**                      | **成本**   | **描述**                                                                                                                               |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Hi-Tech R&D Laboratory        | 5000     | 最高优先级。提高 RP 获取速率。它是所有其他研究升级的前置条件。                                                   |
| Market-TA.I                   | 20000    | 无用。它是 Market-TA.II 的前置条件。                                                                                              |
| Market-TA.II                  | 50000    | 如果你不写自定义脚本，则为最高优先级。查看这一[节](./optimal-selling-price-market-ta2.md)了解如何编写自定义脚本。 |
| Automatic Drug Administration | 10000    | 它是 Go-Juice 和 CPH4 Injections 的前置条件。                                                                                       |
| Go-Juice                      | 25000    | 有用。提高最大精力。                                                                                                              |
| CPH4 Injections               | 25000    | 有用。提高员工属性。                                                                                                          |
| Overclock                     | 15000    | 有用。提高员工属性。它是 Sti.mu 的前置条件。                                                                          |
| Sti.mu                        | 30000    | 有用。提高最大士气。                                                                                                              |
| Drones                        | 5000     | 它是 Drones - Assembly 和 Drones - Transport 的前置条件。                                                                           |
| Drones - Assembly             | 25000    | 有用。提高所有产量。                                                                                                             |
| Drones - Transport            | 30000    | 有用。提高仓库的仓储空间。                                                                                                    |
| Self-Correcting Assemblers    | 25000    | 有用。提高所有产量。                                                                                                             |
| uPgrade: Fulcrum              | 10000    | 有用。提高产品产量。                                                                                                        |
| uPgrade: Capacity.I           | 20000    | 没用。成本相对平庸的收益太高。将产品数量上限提高 1（从 3 提高到 4）。                            |
| uPgrade: Capacity.II          | 30000    | 没用。成本相对平庸的收益太高。将产品数量上限提高 1（从 4 提高到 5）。                            |
| uPgrade: Dashboard            | 5000     | 无用。                                                                                                                                      |
| AutoBrew                      | 12000    | 无用。                                                                                                                                      |
| AutoPartyManager              | 15000    | 无用。                                                                                                                                      |
| HRBuddy-Recruitment           | 15000    | 无用。                                                                                                                                      |
| HRBuddy-Training              | 20000    | 无用。                                                                                                                                      |

&nbsp;  
建议：

- 不要为了购买研究而耗尽整个 RP 池。只有当研究的成本低于 RP 池的一半时才应该购买。就我个人而言，我购买研究升级的条件是：
  - 对于精力/士气和员工属性：如果成本低于 RP 池的 20%。
  - 对于生产：如果成本低于 RP 池的 10%。
- 如果你没有自定义 Market-TA2 脚本，必须优先考虑 Market-TA1 和 Market-TA2。Market-TA1 无用，购买它的唯一原因是它是 Market-TA2 的前置条件。如果需要购买它们，应该先囤积 RP 再一起购买。不过，我建议尽快实现自定义 Market-TA2。Market-TA1 和 Market-TA2 共需 70000 RP，在第 3 轮及以后开始时这是一笔巨大的 RP。**实现自定义 Market-TA2 脚本是第 3 轮及以后最好的优化。**
- 之后，应该优先购买提高最大精力/士气和员工属性的研究升级，而不是生产类研究。生产类研究有则更好，但远不如精力/士气/员工属性重要。
- 我购买提高最大精力/士气和员工属性的研究顺序：Overclock → Sti.mu → Automatic Drug Administration → Go-Juice → CPH4 Injections。
- 不要购买这些无用的研究：
  - uPgrade: Dashboard
  - AutoBrew
  - AutoPartyManager
  - HRBuddy-Recruitment
  - HRBuddy-Training
- 在大多数情况下，uPgrade: Capacity.I 和 uPgrade: Capacity.II 都没用。新产品通常比旧产品好得多，因此提高产品数量上限没有意义。唯一的例外是达到终局时。在终局中，新产品只比旧产品略好一点，因此拥有更多产品槽位可能有好处。不过，即使在终局中，这些研究升级也可能弊大于利。在终局中，仓库大小和高质量输入材料是严重瓶颈。拥有更多产品槽位意味着你需要更多仓库空闲空间和更多输入材料单位。在某些情况下，提高产品槽位实际上会降低总利润。你需要根据具体使用情况微调。

如果你有 SF9，可以用哈希兑换 RP。这些 RP 会加到所有部门。

RP 获取速率：

- RP 在 4 个状态中增加：PURCHASE、PRODUCTION、EXPORT 和 SALE。
- 每座城市每个状态的 RP 获取量：
  - `RnDProduction = office.employeeProductionByJob["Research & Development"]`

$$
RPGain = 0.004\ast(RnDProduction)^{0.5}\ast UpgradeMultiplier\ast ResearchMultiplier
$$

- 行业的 `ScienceFactor` 不影响 RP 获取速率。
