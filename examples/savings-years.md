# Savings, year by year

Start with a balance, add the same amount at the end of every year, and let it grow. Each year
is one record, `{ balance, paid, growth }`, and one function turns a year into the next.

```calc
input start = 10000 in 0..1000000   // $ at the start
input add = 1200 in 0..100000       // $ added at the end of each year
input rate = 5 in 0..20             // % growth per year

fn year(prev) {
  earned = prev.balance * rate / 100
  prev with {
    balance: prev.balance + earned + add,
    paid: prev.paid + add,
    growth: prev.growth + earned
  }
}
y0 = { balance: start, paid: start, growth: 0 }
y1 = year(y0)
y2 = year(y1)
y3 = year(y2)
y4 = year(y3)
y5 = year(y4)
```

Start with \$:edit[Starting balance]{input=start step=1000 format=int},
add \$:edit[Added each year]{input=add step=100 format=int} a year,
growing :slider[Growth, % a year]{input=rate step=0.5 output=none} :value[rate]{format=pct:1} a year.

After 5 years you have **\$:value[y5.balance]{format=fixed:0}**: \$:value[y5.paid]{format=fixed:0}
you put in and \$:value[y5.growth]{format=fixed:0} of growth.

| Year | Balance | Paid in | Growth so far |
|---|---|---|---|
| 1 | \$:value[y1.balance]{format=fixed:0} | \$:value[y1.paid]{format=fixed:0} | \$:value[y1.growth]{format=fixed:0} |
| 2 | \$:value[y2.balance]{format=fixed:0} | \$:value[y2.paid]{format=fixed:0} | \$:value[y2.growth]{format=fixed:0} |
| 3 | \$:value[y3.balance]{format=fixed:0} | \$:value[y3.paid]{format=fixed:0} | \$:value[y3.growth]{format=fixed:0} |
| 4 | \$:value[y4.balance]{format=fixed:0} | \$:value[y4.paid]{format=fixed:0} | \$:value[y4.growth]{format=fixed:0} |
| 5 | **\$:value[y5.balance]{format=fixed:0}** | \$:value[y5.paid]{format=fixed:0} | \$:value[y5.growth]{format=fixed:0} |

:::bars[Balance at the end of each year, in dollars]{format=fixed:0}
::bar[Year 1]{value=y1.balance}
::bar[Year 2]{value=y2.balance}
::bar[Year 3]{value=y3.balance}
::bar[Year 4]{value=y4.balance}
::bar[Year 5]{value=y5.balance color=3}
:::

::::when[y5.balance > 0]
:::pie[Year 5: what you paid in and what it earned]{labels=both share=percent:0 format=fixed:0}
::slice[Paid in]{value=y5.paid}
::slice[Growth]{value=y5.growth color=3}
:::
::::

A sixth year would add \$:value[year(y5).balance - y5.balance]{format=fixed:0}.

:::tip[How it works]
`y0 = { balance: start, … }` is a record: a value with named fields, read as `y0.balance`.
`fn year(prev)` takes last year's record and returns the next one: `prev with { … }` copies it
with the listed fields replaced. Each year is one name, `y1` to `y5`, instead of three.
:::
