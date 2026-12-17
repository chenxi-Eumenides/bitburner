# 杂项

## 企业状态

企业在 5 个状态之间持续循环：START → PURCHASE → PRODUCTION → EXPORT → SALE → START。一轮这些状态转换需要 10 秒。如果你有足够的奖励时间，则只需要 1 秒。

START：

- 部门：
  - 办公室：
    - 计算：精力、士气、总经验、薪水、各职位员工产出。
    - 设置员工职位：把 `employeeNextJobs` 的数据复制到 `employeeJobs`。
  - 材料市场：更新 `demand`、`competition`、`marketPrice`。
  - 产品市场：降低 `demand` 并提高 `competition`。
- 计算企业财务报表：收入、支出、利润、股息、总资产、估值、股价。

PURCHASE：

- 购买输入材料。
- 如果已解锁“Smart Supply”，会用它计算输入材料单位的最优数量。

PRODUCTION：

- 生产输出材料和产品。
- 如果新产品的 `developmentProgress` 大于或等于 100，则产品完成。新完成产品的属性在此状态下计算。

EXPORT：导出输出材料。

SALE：

- 出售输出材料和产品。
- 如果已解锁“Market-TA1” / “Market-TA2”，会用它们计算售价。

特殊情况：RP 和薪水支出在 4 个状态中增加：PURCHASE、PRODUCTION、EXPORT、SALE。

## 进口与出口

材料导入/导出在 EXPORT 状态进行。

EXPORT 状态在 SALE 状态之前。这意味着你出售的是导出后剩余的材料单位。

导出字符串可以使用“MAX”、“EINV”、“IINV”、“EPROD”和“IPROD”。这些值的含义请阅读导出弹窗中的说明。

最优导出字符串是 `(IPROD+IINV/10)*(-1)`。例如：把“Chemicals”从化工部门导出到农业部门：

- 农业部门每秒需要 100 Chemicals，并且仓库中有 700 Chemicals。
  - IPROD = -100（“消耗是负的生产”）
  - IINV = 700
- “Export”以每秒单位数表示，因此我们想要导出：

$$
\left(100-\frac{700}{10}\right)=\left(-100+\frac{700}{10}\right)\ast(-1)=\left(IPROD+\frac{IINV}{10}\right)\ast(-1)
$$

导出路线是 FIFO 的。你可以使用 `cancelExportMaterial` NS API 移除一条导出路线。

导出数据位于 `material.exports`。

## 使用数学库

我使用了这些库的 JavaScript 移植版。它们本身不支持 JavaScript。

我使用默认设置，未做任何调参。如果适当调整参数，它们的精度和性能会更好。

### Ceres Solver

引用自 <http://ceres-solver.org/>：

> Ceres Solver 是一个开源 C++ 库，用于建模和求解大型复杂优化问题。它可用于求解带边界约束的非线性最小二乘问题以及一般的无约束优化问题。

JavaScript 移植版：<https://github.com/Pterodactylus/Ceres.js>

我们可以用它求解以下情况中的非线性方程组：

- 情况 1：求增产材料的最优数量。
- 情况 2：计算产品加价系数时求 `CreationJobFactors[JobName]`。

精度和性能都可以接受，因此我们在情况 2 中使用它。情况 1 不使用它，因为那里有另一个最优解，在精度和性能上都更好。

对情况 2 的快速测试显示精度相当好：

- `creationJobFactors`：
  - Business：420.103620358641
  - Engineer：29666.47672073447
  - Management：40466.091598191015
  - Operations：25760.399443536793
- 求解器结果：
  - Business：420.08121628008024
  - Engineer：29664.894610028987
  - Management：40463.933544920386
  - Operations：25759.025643594476

## Noodles 技巧

新东京有一个叫“Noodle Bar”的地方。去那里之后，有一个按钮写着“Eat noodles”。吃面能带来多种增益。每项增益都微乎其微，但你可以用程序反复按那个按钮。对企业来说，增益是：

```typescript
Player.corporation.gainFunds(Player.corporation.revenue * 0.000001, "glitch in reality");
```

在之前的版本中，收入乘以 0.01。如果你按得足够快，能可观的提高投资报价。如今这个技巧已经没用了。

## 占位部门

占位部门是指你仅为了增加[估值](./financial-statement.md)和[投资报价](./financial-statement.md)而创建的部门。

使用 Restaurant 行业作为占位部门。它的初始成本只有 10e9。

对于占位部门，你只需要扩展到 6 座城市并购买 6 个仓库。不要投入其他东西（仓库/办公室/Advert 升级）。

如果你在第 3 轮开始时预算充足，可以立即创建占位部门来简化脚本逻辑。这不是最优做法，但可以接受。不过，如果预算紧张，就不应该在第 3 轮开始时创建它们。完成第一个产品后，利润会高到足以轻松获得创建它们所需的资金。
