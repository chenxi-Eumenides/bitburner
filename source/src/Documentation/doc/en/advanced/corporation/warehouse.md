# 仓库

仓库在购买后从等级 1 开始。初始价格为 5e9。

下面公式中的 `BasePrice` 是该升级的基础价格（1e9），而不是上面的初始价格。

仓库升级成本：它的公式与其他升级略有不同（指数是 `CurrentLevel+1` 而不是 `CurrentLevel`）：

$$
UpgradeCost = BasePrice\ast{1.07}^{CurrentLevel + 1}
$$

从等级 1 购买到等级 n 的成本：

$$
UpgradeCost_{From\ 1\ to\ n} = \sum_{k = 2}^{n}{BasePrice\ast {1.07}^k}
$$

≡

$$
UpgradeCost_{From\ 1\ to\ n} = BasePrice\ast\left( \frac{{1.07}^{n + 1} - {1.07}^{2}}{0.07} \right)
$$

从等级 a 购买到等级 b 的成本：

$$
UpgradeCost_{From\ a\ to\ b} = BasePrice\ast\left( \frac{{1.07}^{b + 1} - {1.07}^{a + 1}}{0.07} \right)
$$

给定 `MaxCost` 时的最大等级：

$$
MaxLevel = (log_{1.07}\left(MaxCost\ast\frac{0.07}{BasePrice} + {1.07}^{CurrentLevel+1} \right)) - 1
$$

仓库大小：

- 升级倍率：来自 Smart Storage 的倍率。
- 研究倍率：来自研究的倍率。

$$
WarehouseSize = WarehouseLevel\ast 100\ast UpgradeMultiplier\ast ResearchMultiplier
$$
