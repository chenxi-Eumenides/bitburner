# Wilson Analytics 与广告

## 知名度与人气

Wilson 和 Advert 会提高 2 项重要属性：awareness（知名度）和 popularity（人气）。这 2 项属性会影响产品的初始需求和可销售的单位数量上限。我会在后面小节给出它们的公式。

Awareness 和 popularity 的上限是 `Number.MAX_VALUE`（约 1.7976931348623157E+308）。

这些属性的原始值很关键，但它们的比例也很重要。我们希望 popularity/awareness 的比值较高，公式请查看这一[节](./optimal-selling-price-market-ta2.md)。

## Wilson Analytics

Wilson 是我们在购买 Advert 时作用于 Advert 收益的倍率，因此它不会追溯生效。所以，我们需要尽快购买它。不过，有些情况下 Wilson 太贵且收益不大。第 1 轮和第 2 轮就是这种情况。

Wilson 的 `priceMult` 为 2，因此每购买一次价格就翻倍。Advert 成本函数的指数底数是 1.06，所以它的价格上涨慢得多。

## Advert

Advert 是一种特殊升级。它只影响购买它的部门。

成本：使用这一[节](./unlocks-upgrade-research.md)中的公式，`BasePrice` = 1e9，`PriceMult` = 1.06。

收益：

$$
AdvertMultiplier = WilsonUpgradeBenefit\ast ResearchAdvertisingMultiplier
$$

$$
Awareness = (Awareness + 3\ast AdvertMultiplier)\ast(1.005*AdvertMultiplier)
$$

$$
Popularity = (Popularity + AdvertMultiplier)\ast(1 + {Random(1,3)}\ast{0.005})\ast AdvertMultiplier
$$

## 建议

在第 1 轮和第 2 轮这种预算极低的情况下，只买 Advert 而不买 Wilson 是有效策略。

在大预算情况下，Wilson 变得极其重要。后期阶段 Wilson 通常是不错的投资。

在第 3 轮及以后，我们通常用相对较少的预算（几个周期的利润）持续改进部门。这种情况下，一旦买得起 Wilson 就应该立刻购买。
