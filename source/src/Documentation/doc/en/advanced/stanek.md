# Stanek

Allison 有点疯狂。
但她的特殊 [强化](../basic/augmentations.md) 尽管有些 ~~bug~~ 特性，却非常有用。
礼物由一块方格网格组成，可以在其中放置被称为碎片（fragment）的类俄罗斯方块形状。
每块碎片会提升一种不同的玩家倍率。
不过，碎片本身并不十分强大。

要提高碎片的力量，需要调用 `ns.stanek.charge()` 函数。
线程越多，力量越强。

还有一类特殊碎片称为增幅碎片（booster fragment），它们会增强与其接触的碎片。
