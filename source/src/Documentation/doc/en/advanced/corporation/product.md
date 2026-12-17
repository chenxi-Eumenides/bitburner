# 产品

## 概述

在后期阶段，产品行业比材料行业好得多，因为我们可以用高得离谱的价格出售产品。

Market-TA2 会自动为产品设置最优价格。查看这一[节](./optimal-selling-price-market-ta2.md)了解如何实现自定义 Market-TA2 脚本。实现自定义 Market-TA2 脚本是第 3 轮及以后最好的优化。

产品需要先开发再生产。我们可以把多个产品放入开发队列，但一次只能开发一个产品。

每个部门拥有的产品数量有上限。默认上限为 3。有 2 个研究升级可以提高该上限。不过这些研究升级几乎没用，因为在大多数情况下，增加产品数量上限没有意义。详情请查看这一[节](./unlocks-upgrade-research.md)。达到上限后，我们需要停产一个产品才能开发新产品。

我们需要持续开发新产品。新产品几乎总是比旧产品更好，并能产生多得多的利润。

产品的加价系数和有效评级极其重要，因为它们是 [MaxSalesVolume](./optimal-selling-price-market-ta2.md) 计算的一部分。

产品的有效评级基于产品评级和输入材料质量。查看这一[节](./quality.md)了解输入材料质量如何影响产品评级和有效评级。这就是我们需要一个为产品部门生产高质量材料的支援部门的原因。

产品的加价系数和评级基于：

- `CreationJobFactors[JobName]`。下一部分会详细说明。
- RP。这就是我们应该囤积 RP 的原因。
- `ResearchFactor`。它是行业的 `scienceFactor`。
- Design investment 和 advertising investment。游戏界面将它们显示为“Design investment”和“Marketing investment”。这两项投资不太重要，因为它们在公式中的指数很低。只用当前资金的 1% 投入即可。

办公室升级和员工属性升级对产品非常重要，因为它们能提高员工产出。高员工产出意味着高 `CreationJobFactors` 和高 RP。这些升级与产品形成强大的循环：更多升级 → 更好的产品 → 更高利润 → 更多升级。

办公室配置对于高效开发新产品很重要。设置办公室的建议请查看这一[节](./general-advice.md)。

## 公式

`CreationJobFactors[JobName]` 是产品开发期间累积的值。`DevelopmentProgress` 从 0 开始。每个周期：

- 员工总产出：

$$
TotalEmployeeProd = OperationsProd + EngineerProd + ManagementProd
$$

- 管理因子：

$$
ManagementFactor = 1 + \frac{ManagementProd}{1.2\ast TotalEmployeeProd}
$$

- 产品开发倍率：

$$
ProductDevelopmentMultiplier = \left( (EngineerProd)^{0.34} + (OperationsProd)^{0.2} \right)\ast ManagementFactor
$$

- 进度：

$$
Progress = 0.01\ast ProductDevelopmentMultiplier
$$

- 开发进度：

$$
DevelopmentProgress = DevelopmentProgress + Progress
$$

- `CreationJobFactors[JobName]`：

$$
CreationJobFactors\lbrack JobName\rbrack = CreationJobFactors\lbrack JobName\rbrack + {\lbrace EmployeeJob\rbrace Prod\ast Progress}\ast{0.01}
$$

&nbsp;  
当 `DevelopmentProgress` 达到 100 时，产品完成。

- 定义：

$$
A = \ CreationJobFactors\lbrack Engineer\rbrack
$$

$$
B = \ CreationJobFactors\lbrack Management\rbrack
$$

$$
C = \ CreationJobFactors\lbrack RnD\rbrack
$$

$$
D = \ CreationJobFactors\lbrack Operations\rbrack
$$

$$
E = \ CreationJobFactors\lbrack Business\rbrack
$$

$$
TotalCreationJobFactors = A + B + C + D + E
$$

- {JobName}Ratio：

$$
EngineerRatio = \frac{A}{TotalCreationJobFactors}
$$

$$
ManagementRatio = \frac{B}{TotalCreationJobFactors}
$$

$$
RnDRatio = \frac{C}{TotalCreationJobFactors}
$$

$$
OperationsRatio = \frac{D}{TotalCreationJobFactors}
$$

$$
BusinessRatio = \frac{E}{TotalCreationJobFactors}
$$

- 设计投资倍率：

$$
DesignInvestMult = 1 + {(DesignInvestment)^{0.1}}\ast{0.01}
$$

- 科学倍率：

$$
ScienceMult = 1 + {(RP)^{ResearchFactor}}\ast{0.00125}
$$

- 平衡倍率：

$$
BalanceMult = 1.2\ast EngineerRatio + 0.9\ast ManagementRatio + 1.3\ast RnDRatio + 1.5\ast OperationsRatio + BusinessRatio
$$

- 总倍率：

$$
TotalMult = BalanceMult\ast DesignInvestMult\ast ScienceMult
$$

- 产品质量：

$$
TotalMult\ast (0.1\ast A + 0.05\ast B + 0.05\ast C + 0.02\ast D + 0.02\ast E)
$$

- 产品性能：

$$
TotalMult\ast (0.15\ast A + 0.02\ast B + 0.02\ast C + 0.02\ast D + 0.02\ast E)
$$

- 产品耐用度：

$$
TotalMult\ast (0.05\ast A + 0.02\ast B + 0.08\ast C + 0.05\ast D + 0.05\ast E)
$$

- 产品可靠性：

$$
TotalMult\ast (0.02\ast A + 0.08\ast B + 0.02\ast C + 0.05\ast D + 0.08\ast E)
$$

- 产品美观度：

$$
TotalMult\ast (0.08\ast B + 0.05\ast C + 0.02\ast D + 0.1\ast E)
$$

- 产品功能：

$$
TotalMult\ast (0.08\ast A + 0.05\ast B + 0.02\ast C + 0.05\ast D + 0.05\ast E)
$$

- 产品评级：
  - 如果行业生产产品，它有自己的产品 `RatingWeights`。`RatingWeights` 包含 6 项属性的系数：quality、performance、durability、reliability、aesthetics、features。例如：烟草的 `RatingWeights`：
    - Quality 系数：0.7。
    - Durability 系数：0.1。
    - Aesthetics 系数：0.2。
  - `RatingWeights` 即 `industryData.product.ratingWeights`。
  - 公式：

$$
ProductRating = \sum_{i = 1}^{6}{{ProductStat}_i\ast{StatCoefficient}_i}
$$

- 广告投资倍率：

$$
AdvertInvestMult = 1 + {(AdvertisingInvestment)^{0.1}}\ast{0.01}
$$

- Business-Management 比例：

$$
BusinessManagementRatio = Max\left( BusinessRatio + ManagementRatio,\ \left( \frac{1}{TotalCreationJobFactors} \right) \right)
$$

- 产品加价系数：

$$
ProductMarkup = \frac{100}{AdvertInvestMult\ast(ProductQuality + 0.001)^{0.65}\ast BusinessManagementRatio}
$$

- 产品需求：

$$
Demand = \begin{cases}Min(100,AdvertInvestMult\ast(100\ast(Popularity/Awareness))), & Awareness \neq 0 \newline 20, & Awareness = 0 \end{cases}
$$

- 产品竞争：

$$
Competition = Random(0,70)
$$

- 产品体积：
  - 即 `product.size`。
  - 公式：

$$
ProductSize = \sum_{i = 1}^{NumberOfInputMaterials}{{InputMaterialSize}_i\ast{InputMaterialCoefficient}_i}
$$

## 产品加价系数的近似值

为了计算产品加价系数，我们需要：

- `CreationJobFactors[JobName]`
- `RP`
- `ResearchFactor`
- `DesignInvestment`
- `AdvertisingInvestment`

产品加价系数在产品完成时计算。那时我们无法获得一样东西：`CreationJobFactors[JobName]`，因为没有任何 NS API 可以查询它。针对这个问题有两种方法：

- 手动记录它们。这意味着我们模拟 `product.creationJobFactors`。这种方法简单，但有个大问题：如果漏掉任何一个周期，数据就失效了。
- 直接计算它们。产品的属性是公开数据，因此结合上述公式，我们得到一个包含 6 个函数、只有 5 个变量的方程组。我们可以使用 [Ceres Solver](./miscellany.md) 求其解。
