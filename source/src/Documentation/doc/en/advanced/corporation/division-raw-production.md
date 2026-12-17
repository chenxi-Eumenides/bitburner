# 部门基础产量

## 定义

每个行业需要不同的输入材料。每种所需材料都有自己的系数。这个值不同于增产材料的系数，两者是不同的东西。例如：

- 农业：{ Water: 0.5, Chemicals: 0.2 }
- 化工：{ Plants: 1, Water: 0.5 }
- 烟草：{ Plants: 1 }

每个部门都有一个我称为“部门基础产量”的数值。这个基础值是部门的生产能力，我们称它为 `RawProduction`。它用于：

- 计算我们需要多少输入材料：它乘以输入材料的系数，得到该输入材料所需的数量。
- 计算该部门可以产出多少材料/产品：它乘以 `ProducibleFrac`。`ProducibleFrac` 从 1 开始，如果输入材料不足则会降低。

例如，对于农业，假设 `RawProduction` 为 1000，我们会消耗 500 单位水和 200 单位化学品，并生产 1000 单位植物和 1000 单位食物。

## 仓储空间不足时的产量缩减

如果仓库中空闲空间不足，`RawProduction` 会被缩减。游戏会计算仓储空间的净变化，然后根据净变化和空闲空间缩减 `RawProduction`。

例如，对于农业，每 1 单位 `RawProduction` 会消耗 0.5 单位水和 0.2 单位化学品，生产 1 单位植物和 1 单位食物。这些材料的体积为：

- 水：0.05
- 化学品：0.05
- 植物：0.05
- 食物：0.03

仓储空间的净变化为：`0.05 + 0.03 - (0.5 * 0.05 + 0.2 * 0.05) = 0.045`。

这意味着每 1 单位 `RawProduction` 需要 0.045 单位空闲空间。假设 `RawProduction` 为 1000，空闲空间为 22.5。1000 单位 `RawProduction` 需要 45 单位空闲空间，但实际只有 22.5 单位空闲空间，因此有效的 `RawProduction` 会被缩减到 500。

## 公式

`RawProduction` 是 4 个倍率的乘积：

- 办公室倍率：
  - 3 个职位（Operations、Engineer、Management）的员工产出及其总和：
    - `OperationsProd = office.employeeProductionByJob.Operations`
    - `EngineerProd = office.employeeProductionByJob.Engineer`
    - `ManagementProd = office.employeeProductionByJob.Management`
    - $TotalEmployeesProd = OperationsProd + EngineerProd + ManagementProd$
  - 管理因子：
    $$ManagementFactor = 1 + \frac{ManagementProd}{1.2\ast TotalEmployeesProd}$$
  - 员工生产倍率：
    $$EmployeeProductionMultiplier = \left( (OperationsProd)^{0.4} + (EngineerProd)^{0.3} \right)\ast ManagementFactor$$
  - 平衡倍率：
    $$BalancingMultiplier = 0.05$$
  - 如果产出是材料：
    $$OfficeMultiplier = BalancingMultiplier\ast EmployeeProductionMultiplier$$
  - 如果产出是产品：
    $$OfficeMultiplier = 0.5\ast BalancingMultiplier\ast EmployeeProductionMultiplier$$
- 部门生产倍率：见上一[节](./boost-material.md)。
- 升级倍率：来自 [Smart Factories](./unlocks-upgrade-research.md) 的倍率。
- 研究倍率：来自[研究](./unlocks-upgrade-research.md)的倍率。
