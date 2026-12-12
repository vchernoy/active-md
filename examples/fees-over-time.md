# What fees cost over time

A fee of 1% a year sounds small. Over decades it compounds, just like growth does. The line chart
follows the same savings twice, year by year: once growing at the full rate, once with the fee taken
off every year. The gap between the two lines is what the fees cost you.

```calc
input start = 10000 in 0..1000000   // $ at the start
input monthly = 300 in 0..10000     // $ saved each month
input rate = 6 in 0..15             // % growth a year, before fees
input fee = 1 in 0..3               // % of the balance taken in fees each year
input years = 30 in 1..50           // how many years to follow

c = monthly * 12                    // $ paid in each year

// One year: both balances grow (one at the rate minus the fee), and the year's savings come in.
fn year(prev) prev with {
  year: prev.year + 1,
  paid: prev.paid + c,
  gross: prev.gross * (1 + rate / 100) + c,
  net: prev.net * (1 + (rate - fee) / 100) + c
}
y0 = { year: 0, paid: start, gross: start, net: start }

// The balance after n years at pct % a year, in one step, for the sentences below.
fn grown(pct, n) {
  g = 1 + pct / 100
  if(pct == 0, start + c * n, start * g ^ n + c * (g ^ n - 1) / (pct / 100))
}
gross = grown(rate, years)
net = grown(rate - fee, years)
```

Start with \$:edit[Starting balance]{input=start step=1000 format=int} and save
\$:edit[Saved each month]{input=monthly step=50 format=int} a month, growing
:slider[Growth, % a year]{input=rate step=0.5 output=none} :value[rate]{format=pct:1} a year
with :slider[Fees, % a year]{input=fee step=0.1 output=none} :value[fee]{format=pct:1} in fees,
for :slider[Years]{input=years step=1 output=none} :value[years]{format=int} years.

After :value[years]{format=int} years you have **\$:value[net]{format=int}**. Without fees it would be
\$:value[gross]{format=int}: the fees cost you **\$:value[gross - net]{format=int}**, which is
:value[(gross - net) / gross]{format=percent:0} of what you would have had.

:::line[Balance with and without fees, in dollars]{from=y0 next="year(row)" until="row.year >= years" limit=51 x=row.year xlabel=Year format=int}
::series[Without fees]{value=row.gross color=3 show="fee > 0"}
::series[With fees]{value=row.net color=1}
::series[Paid in]{value=row.paid color=8}
:::

:::tip[How it works]
Each year is one record, `{ year, paid, gross, net }`, and `fn year(prev)` makes the next one. The
line chart generates its rows like a table does: `from=y0` is the first row, `next="year(row)"` the
row after `row`, and `until="row.year >= years"` stops after the last year you asked for. `x=row.year`
labels the axis with the year, and `limit=51` is a safety cap.

Each `::series` line draws one line. `show="fee > 0"` hides the line without fees when there are no
fees, since it would be the same line. "Show data" opens the same numbers as a table.
:::
