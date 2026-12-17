# 办公室

## 基本信息

员工属性以平均值的形式记录。共有 6 个平均值：`AvgEnergy`、`AvgMorale`、`AvgIntelligence`、`AvgCharisma`、`AvgCreativity`、`AvgEfficiency`。每次雇佣新员工时，这些平均值都会重新计算。它们会受到 50 到 100 之间的随机数修正：

```typescript
this.avgMorale =
  (this.avgMorale * this.numEmployees + getRandomInt(averageStat, averageStat)) / (this.numEmployees + 1);
```

职位分配：

- 每个办公室有 2 条记录：`employeeJobs` 和 `employeeNextJobs`。`employeeJobs` 中的数据（每个职位的员工数量）用于计算其他相关数据，例如 `EmployeeProductionByJob`、`AvgEnergy`、`AvgMorale`、`TotalExperience`。当你调用 `setJobAssignment` 时，它的参数会被计算并赋值给 `employeeNextJobs`。在下一个周期的 START 状态，`employeeNextJobs` 中的数据会复制到 `employeeJobs`。
- `setJobAssignment` 的行为初看可能令人困惑。假设你这样调用：`ns.corporation.setJobAssignment("Agriculture","Sector-12","Operations", 5)`
  - 如果你有 5 名 \"Operations\" 员工，它什么也不做。
  - 如果你有 7 名 \"Operations\" 员工，它会把 \"Operations\" 员工减少到 5，并把 \"Unassigned\" 员工设为 2。
  - 如果你有 2 名 \"Operations\" 员工，它会检查是否有至少 3 名 \"Unassigned\" 员工。如果有，它会把 \"Operations\" 员工增加到 5，并把 \"Unassigned\" 员工减少 3。如果没有，则抛出错误。本质上，它尝试把员工从 \"Unassigned\" 移到 \"Operations\"。
- 这意味着使用 `setJobAssignment` 的正确方式是：
  - 用它把所有职位设为 0。
  - 用它把所有职位设为你的要求。

总经验在以下情况中增加：

- 雇佣新员工。每名新员工增加 `getRandomInt(50, 100)` 的总经验。
- 在 START 状态。每周期获得：

$$
TotalExperienceGain = 0.0015\ast(TotalEmployees - UnassignedEmployees + InternEmployees\ast 9)
$$

- 如果办公室有 100 名员工，且所有员工都分配到非 Intern 职位，则每周期获得 0.15 经验。没有奖励时间时相当于每小时 54 经验。

每周期薪水：

$$
Salary = 3\ast TotalEmployees\ast\left(AvgIntelligence+AvgCharisma+AvgCreativity+AvgEfficiency+\frac{TotalExperience}{TotalEmployees}\right)
$$

## 升级

升级成本：

$$
UpgradeCost = BasePrice\ast\left( \frac{\sqrt[3]{1.09} - 1}{0.09} \right)\ast{1.09}^{\frac{CurrentSize}{3}}
$$

从大小 3 升级到大小 n 的成本：

$$
UpgradeCost_{From\ 3\ to\ n} = \sum_{k = 3}^{n - 1}{BasePrice\ast\left( \frac{\sqrt[3]{1.09} - 1}{0.09} \right)\ast{1.09}^{\frac{k}{3}}}
$$

≡

$$
UpgradeCost_{From\ 3\ to\ n} = \sum_{k = 3}^{n - 1}{BasePrice\ast\left( \frac{\sqrt[3]{1.09} - 1}{0.09} \right)\ast\left( \sqrt[3]{1.09} \right)^{k}}
$$

≡

$$
UpgradeCost_{From\ 3\ to\ n} = BasePrice\ast\left( \frac{\sqrt[3]{1.09} - 1}{0.09} \right)\ast\left( \frac{\left( \sqrt[3]{1.09} \right)^{n} - 1.09}{\sqrt[3]{1.09} - 1} \right)
$$

≡

$$
UpgradeCost_{From\ 3\ to\ n} = BasePrice\ast\left( \frac{{1.09}^{\frac{n}{3}} - 1.09}{0.09} \right)
$$

从大小 a 升级到大小 b 的成本：

$$
UpgradeCost_{From\ a\ to\ b} = BasePrice\ast\left( \frac{{1.09}^{\frac{b}{3}} - {1.09}^{\frac{a}{3}}}{0.09} \right)
$$

给定 `MaxCost` 时的最大大小：

$$
MaxSize = 3\ast\log_{1.09}\left( MaxCost\ast\frac{0.09}{BasePrice} + {1.09}^{\frac{CurrentSize}{3}} \right)
$$

## 精力与士气

它们在 START 状态计算。

当办公室员工数量大于或等于 9 时，它们开始下降。最小值为 10。

PerfMult 是增加/减少精力/士气的倍率。

$$
InternMultiplier = 0.002\ast Min\left(\frac{1}{9},\frac{InternEmployees}{TotalEmployees}-\frac{1}{9}\right)\ast 9
$$

$$
PenaltyMultiplier = \begin{cases}0, & (CorpFunds > 0) \vee (DivisionLastCycleRevenue > DivisionLastCycleExpenses) \newline 0.001, & (CorpFunds < 0) \land (DivisionLastCycleRevenue < DivisionLastCycleExpenses)\end{cases}
$$

$$
PerfMult = \begin{cases}1.002, & TotalEmployees < 9 \newline 1 + InternMultiplier - PenaltyMultiplier, & TotalEmployees \geq 9\end{cases}
$$

买茶会固定增加 +2 精力。每名员工花费 500e3。

举办派对时，会计算 `PartyMult`。它用于下一周期士气的计算。

$$
PartyMult = 1 + \frac{PartyCostPerEmployee}{10^{7}}
$$

`PartyMult` 不受员工数量影响。因此，你可以在只有 1 名员工时举办“大派对”（较高的 `PartyCostPerEmployee`），此时总成本很低（因为只有 1 名员工），之后再雇佣其余员工。

每周期有一个固定的随机精力/士气减少量，上限为每周期 0.002。这个量很小，所以不是问题。

如果 `PartyMult` 大于 1，则有一个固定的士气增加量。`PartyMult` 基于 `PartyCostPerEmployee`，因此这个增加量也基于 `PartyCostPerEmployee`。

$$
IncreaseOfMorale = (PartyMult - 1)\ast 10
$$

≡

$$
IncreaseOfMorale = \frac{PartyCostPerEmployee}{10^{6}}
$$

```typescript
const reduction = 0.002 * marketCycles;
const increase = this.partyMult > 1 ? (this.partyMult - 1) * 10 : 0;
this.avgEnergy = (this.avgEnergy - reduction * Math.random()) * perfMult + (this.teaPending ? 2 : 0);
this.avgMorale = ((this.avgMorale - reduction * Math.random()) * perfMult + increase) * this.partyMult;
```

有 3 种方式抵消精力/士气的下降：

- 买茶并举办派对。你应该始终使用这个选项。写脚本自动化它们非常简单。
- 分配 Intern。很多人常把 1/9 这个比例当作抵消精力/士气下降的方法。只有在企业/部门运转正常时才能使用该比例。如果运转不正常，会有惩罚倍率（0.001）。这种情况下需要使用 1/6。
- 购买 2 个研究升级：AutoBrew 和 AutoPartyManager。它们能把精力/士气保持在最大值。但是，你永远不应该购买它们。把 RP 花在其他有用的研究升级上，或者干脆囤积 RP，总是更好的选择。

`AvgEnergy` 和 `AvgMorale` 在我们雇佣新员工时会按随机量增加。

```typescript
this.avgMorale = (this.avgMorale * this.numEmployees + getRandomInt(50, 100)) / (this.numEmployees + 1);
this.avgEnergy = (this.avgEnergy * this.numEmployees + getRandomInt(50, 100)) / (this.numEmployees + 1);
```

最优 `PartyCostPerEmployee`：

- 固定的随机减少量很小，可以忽略。
- 我们希望把 `AvgMorale` 从 `CurrentMorale` 提升到 `MaxMorale`：

$$
\left( CurrentMorale\ast PerfMult + \frac{PartyCostPerEmployee}{10^{6}} \right)\ast\left( 1 + \frac{PartyCostPerEmployee}{10^{7}} \right) = MaxMorale
$$

- 定义：

$$
a = CurrentMorale
$$

$$
b = MaxMorale
$$

$$
k = PerfMult
$$

$$
x = PartyCostPerEmployee
$$

- 我们得到方程：

$$
\left( a\ast k + \frac{x}{10^{6}} \right)\ast\left( 1 + \frac{x}{10^{7}} \right) = b
$$

≡

$$
x_{1} = - 500000\ast\left( \sqrt{(a\ast k - 10)^{2} + 40\ast b} + a\ast k + 10 \right)
$$

$$
x_{2} = 500000\ast\left( \sqrt{(a\ast k - 10)^{2} + 40\ast b} - a\ast k - 10 \right)
$$

- $x_{1}$ 始终为负，因此 $x_{2}$ 是唯一解。

一次大派对不如多次小派对划算。例如：为把士气从 70→100 举办 1 次大派对，比举办 3 次小派对（70→80、80→90、90→100）花费更多。

在茶/派对方面不要吝啬。精力和士气对高效办公室至关重要。公式请看下一部分。

- 举办派对时，每名员工花 500e3 即可。如果你愿意也可以花更多。
- 尽量始终保持精力/士气为最大值。就我个人而言，当精力/士气下降到 99.5 时，我总会买茶 / 举办派对（如果我买了相关研究升级，则是 109.5）。
- 在第 1 轮和第 2 轮，办公室规模较小，通常小于 9，因此精力/士气不是问题。第 3 轮及以后，你应该每个周期都买茶 / 举办派对。

## 各职位的员工产出

在每个周期的 START 状态，所有属性都会用于计算“产出”值。这些值保存在 `office.employeeProductionByJob` 中，之后用于计算：

- RP。
- 材料质量。
- 产品属性。
- 部门基础产量。
- 材料/产品的 MaxSalesVolume。

公式：

- 计算 Intelligence、Charisma、Creativity 和 Efficiency 的倍率。它们是平均值、升级收益和研究收益的乘积。
- 产出基数：

$$
ProductionBase = AvgMorale\ast AvgEnergy\ast 10^{-4}
$$

- 经验：

$$
Exp = \frac{TotalExperience}{TotalEmployees}
$$

- 生产倍率：
  - Operations：$$ProductionMultiplier = 0.6\ast IntelligenceMult + 0.1\ast CharismaMult + Exp + 0.5\ast CreativityMult + EfficiencyMult$$
  - Engineer：$$ProductionMultiplier = IntelligenceMult + 0.1\ast CharismaMult + 1.5\ast Exp + EfficiencyMult$$
  - Business：$$ProductionMultiplier = 0.4\ast IntelligenceMult + CharismaMult + 0.5\ast Exp$$
  - Management：$$ProductionMultiplier = 2\ast CharismaMult + Exp + 0.2\ast CreativityMult + 0.7\ast EfficiencyMult$$
  - Research and Development：$$ProductionMultiplier = 1.5\ast IntelligenceMult + 0.8\ast Exp + CreativityMult + 0.5\ast EfficiencyMult$$
- $EmployeesJobCount = office.employeeJobs[JobName]$
- 各职位的员工产出：

$$
EmployeeProductionByJob = EmployeesJobCount\ast ProductionMultiplier\ast ProductionBase
$$

## 计算员工属性

4 项属性 `AvgIntelligence`、`AvgCharisma`、`AvgCreativity`、`AvgEfficiency` 无法通过 NS API 访问。

我们可以使用上一部分的公式和 [Ceres Solver](./miscellany.md) 来计算它们。在 5 个职位（即 Operations、Engineer、Business、Management 和 Research & Development）中，我们需要至少 4 个职位各有至少 1 名员工才能使用该解法。
