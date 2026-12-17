# Income tax by bracket

US federal income tax for 2026 under each filing status. A status is one record that holds two
arrays, the bracket rates and where each bracket starts, and the four statuses are one array, so
`statuses[filing - 1].starts[i]` reads one number out of the nesting.

```calc
input filing = 1 in 1..4   // 1 single, 2 joint, 3 head of household, 4 separate
input income = 90000 in 0..2000000   // income before the standard deduction

// 2026 brackets (IRS Rev. Proc. 2025-32). 1e20 closes the top bracket.
single = { deduction: 16100, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 12400, 50400, 105700, 201775, 256225, 640600, 1e20] }
joint = { deduction: 32200, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 24800, 100800, 211400, 403550, 512450, 768700, 1e20] }
head = { deduction: 24150, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 17700, 67450, 105700, 201750, 256200, 640600, 1e20] }
separate = { deduction: 16100, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 12400, 50400, 105700, 201775, 256225, 384350, 1e20] }
statuses = [single, joint, head, separate]
b = statuses[filing - 1]

taxable = max(0, income - b.deduction)
// One record per bracket: its rate, where it starts, the part of the income taxed in it, and that tax.
fn part(i) max(0, min(taxable, b.starts[i + 1]) - b.starts[i])
rows = for i in range(0, len(b.rates) - 1) do { rate: b.rates[i], from: b.starts[i], amount: part(i), tax: part(i) * b.rates[i] / 100 }
owed = sum(for r in rows do r.tax)
// Find the marginal bracket: the last one starting at or below the taxable income.
top = fold t = rows[0] for r in rows do if r.from <= taxable then r else t
effective = if(income > 0, owed / income, 0)
```

:::select[Filing status]{input=filing}
::option[Single]{value=1}
::option[Married filing jointly]{value=2}
::option[Head of household]{value=3}
::option[Married filing separately]{value=4}
:::

Income: \$:edit[Income]{input=income step=1000}. After the standard deduction of
\$:value[b.deduction]{format=int}, the taxable income is \$:value[taxable]{format=int}.

:::table[Tax in each bracket, in dollars]{rows=rows limit=7 format=int}
::col[Rate, %]{value=row.rate}
::col[Bracket starts at]{value=row.from}
::col[Income in it]{value=row.amount}
::col[Tax]{value=row.tax}
:::

- **Tax: \$:value[owed]{format=int}**, :value[effective]{format=percent:1} of the income.

::::when[taxable > 0]
The marginal rate is :value[top.rate]{format=int}% for additional income within this bracket.
If additional income crosses a bracket boundary, each portion is taxed at its own rate.
::::

`b.starts[i + 1]` is the end of bracket `i`, so `part(i)` is the slice of the income between two
neighbours of one array, and `rows` turns the two arrays of the chosen record into one row per
bracket. `top` is a `fold` whose state is a whole row: it keeps the last row that starts at or
below the taxable income, so at a bracket boundary it is already the next bracket.
