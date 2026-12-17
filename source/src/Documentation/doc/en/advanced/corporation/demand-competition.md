# 需求与竞争

## 用法

它们用于计算材料和产品的 `MaxSalesVolume`。

`Market Research - Demand` 解锁 `Demand` 数据。

`Market Data - Competition` 解锁 `Competition` 数据。

## 材料

每种材料都有自己的 `demandBase`、`demandRange`、`competitionBase`、`competitionRange` 和 `maxVolatility`。`demand` 和 `competition` 都从各自的基准值开始，并始终处于各自范围内。

这一点有违直觉：`demand` 和 `competition` 并*不*用于计算 `marketPrice`。

在 START 状态下，游戏会计算 6 个变量：

```typescript
const priceVolatility: number = (Math.random() * this.maxVolatility) / 300;
const priceChange: number = 1 + priceVolatility;
const compVolatility: number = (Math.random() * this.maxVolatility) / 100;
const compChange: number = 1 + compVolatility;
const dmdVolatility: number = (Math.random() * this.maxVolatility) / 100;
const dmdChange: number = 1 + dmdVolatility;
```

`priceChange`、`compChange` 和 `dmdChange` 是后续步骤中 `marketPrice`、`competition` 和 `demand` 的变化量。

之后会进行两次随机判定：

- 第一次：`Math.random()` < 0.5。若是，则提高 `competition` 和 `marketPrice`；否则降低它们。
- 第二次：`Math.random()` < 0.5。若是，则提高 `demand` 和 `marketPrice`；否则降低它们。

## 产品

初始值在产品完成时设定。公式请查看下一[节](./product.md)。

在 START 状态下，游戏会降低产品的 `demand` 并提高 `competition`。

- 变化量：

$$
AmountOfChange = Random(0,3)*0.0004
$$

- 如果行业是 Pharmaceutical、Software 或 Robotics，该变化量会乘以 3。

`Demand` 的最小值为 0.001。`Competition` 的最大值为 99.99。
