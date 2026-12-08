# Budget bars

A monthly budget: bars compare the costs on one scale, and what is left can go below zero.

```calc
input income = 3000 in 0..20000
input rent = 1200 in 0..20000
input food = 600 in 0..20000
input fun = 300 in 0..20000
left = income - rent - food - fun
```

Income :edit[Income]{input=income step=100 format=int}, rent :edit[Rent]{input=rent step=50 format=int},
food :edit[Food]{input=food step=50 format=int}, fun :edit[Fun]{input=fun step=50 format=int}.
Left over: **:value[left]{format=int}**.

:::bars[Monthly budget]{format=fixed:0}
::bar[Rent]{value=rent}
::bar[Food]{value=food}
::bar[Fun]{value=fun}
::bar[Left over]{value=left color=3}
:::

Raise rent above 2,100 and "Left over" goes negative: its bar moves left of a zero line.

`max=` fixes the scale, for "out of" charts. Here each cost is a share of income, out of 100%:

::::when[income > 0]
:::bars[Share of income]{format=pct:0 max=100}
::bar[Rent]{value="rent / income * 100"}
::bar[Food]{value="food / income * 100"}
::bar[Fun]{value="fun / income * 100"}
:::
::::

:::when[income == 0]
With no income there is nothing to take a share of.
:::
