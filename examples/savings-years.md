# Savings, year by year

Start with a balance, add the same amount at the end of every year, and let it grow. Each year
is one record, `{ year, balance, paid, growth }`, and one function turns a year into the next.
The table and the charts make every year from those two, as many years as you ask for.

```calc
input start = 10000 in 0..1000000   // $ at the start
input add = 1200 in 0..100000       // $ added at the end of each year
input rate = 5 in 0..20             // % growth per year
input years = 10 in 1..40           // how many years to show

fn year(prev) {
  earned = prev.balance * rate / 100
  prev with {
    year: prev.year + 1,
    balance: prev.balance + earned + add,
    paid: prev.paid + add,
    growth: prev.growth + earned
  }
}
y0 = { year: 0, balance: start, paid: start, growth: 0 }

// The same balance in one step, for the sentences below: a geometric sum.
fn after(n) {
  g = 1 + rate / 100
  balance = if(rate == 0, start + add * n, start * g ^ n + add * (g ^ n - 1) / (rate / 100))
  { balance: balance, paid: start + add * n, growth: balance - start - add * n }
}
final = after(years)
```

Start with \$:edit[Starting balance]{input=start step=1000 format=int},
add \$:edit[Added each year]{input=add step=100 format=int} a year,
growing :slider[Growth, % a year]{input=rate step=0.5 output=none} :value[rate]{format=pct:1} a year,
for :slider[Years]{input=years step=1 output=none} :value[years]{format=int} years.

After :value[years]{format=int} years you have **\$:value[final.balance]{format=int}**:
\$:value[final.paid]{format=int} you put in and \$:value[final.growth]{format=int} of growth.

:::table[Year by year, in dollars]{from=y0 next="year(row)" until="row.year >= years" limit=41 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
::col[Paid in]{value=row.paid}
::col[Growth so far]{value=row.growth}
:::

:::bars[Balance every other year, in dollars]{direction=up from=y0 next="year(row)" until="row.year >= years" limit=41 every=2 format=int}
::bar[Year {{row.year}}]
::segment[Paid in]{value=row.paid color=1}
::segment[Growth]{value=row.growth color=3}
:::

:::line[Balance and what you paid in, in dollars]{from=y0 next="year(row)" until="row.year >= years" limit=41 x=row.year xlabel=Year format=int}
::series[Balance]{value=row.balance color=3}
::series[Paid in]{value=row.paid color=1}
:::

::::when[final.balance > 0]
:::pie[What you paid in and what it earned]{labels=both share=percent:0 format=int}
::slice[Paid in]{value=final.paid}
::slice[Growth]{value=final.growth color=3}
:::
::::

One more year would add \$:value[after(years + 1).balance - final.balance]{format=int}.

:::tip[How it works]
`y0 = { balance: start, … }` is a record: a value with named fields, read as `y0.balance`.
`fn year(prev)` takes last year's record and returns the next one: `prev with { … }` copies it
with the listed fields replaced.

The table and the charts generate their rows: `from=y0` is the first row, `next="year(row)"` makes
the row after `row`, and `until="row.year >= years"` stops after the year you asked for, so there
are as many rows as years, plus year 0. `limit=41` is a safety cap: the most rows they may ever
make. The columns show every other year (`every=2`), and always the last one. The line chart draws
one line per `::series`, labeled by `x=row.year`; "Show data" opens its numbers as a table.
:::
