# Where the money comes from

Save the same amount every month for years. How much of the balance did you pay in, how much is
growth, and how much did fees take? Each column stacks the three, and one function returns them
as a record for any number of years.

```calc
input monthly = 300 in 0..5000   // $ saved each month
input rate = 6 in 2..15          // % growth a year, before fees
input fee = 1 in 0..2            // % of the balance taken in fees each year

fn at(years) {
  months = years * 12
  r = (1 + rate / 100) ^ (1 / 12) - 1
  rn = (1 + (rate - fee) / 100) ^ (1 / 12) - 1
  paid = monthly * months
  before = monthly * ((1 + r) ^ months - 1) / r
  after = if(rn == 0, paid, monthly * ((1 + rn) ^ months - 1) / rn)
  { paid: paid, growth: after - paid, lost: before - after }
}
y10 = at(10)
y20 = at(20)
y30 = at(30)
```

Save \$:edit[Saved each month]{input=monthly step=50 format=int} a month, growing
:slider[Growth, % a year]{input=rate step=0.5 output=none} :value[rate]{format=pct:1} a year,
with :slider[Fees, % a year]{input=fee step=0.25 output=none} :value[fee]{format=pct:2} in fees.

After 30 years you have **\$:value[y30.paid + y30.growth]{format=int}**; fees took
\$:value[y30.lost]{format=int}.

:::bars[Balance after 10, 20 and 30 years]{direction=up format=int}
::bar[10 years]
::segment[Contributed]{value=y10.paid color=1}
::segment[Growth]{value=y10.growth color=3}
::segment[Lost to fees]{value=y10.lost color=6 show="fee > 0"}
::bar[20 years]
::segment[Contributed]{value=y20.paid}
::segment[Growth]{value=y20.growth}
::segment[Lost to fees]{value=y20.lost show="fee > 0"}
::bar[30 years]
::segment[Contributed]{value=y30.paid}
::segment[Growth]{value=y30.growth}
::segment[Lost to fees]{value=y30.lost show="fee > 0"}
:::

Each column is what the money would have grown to without fees; its top part is what fees took.
Set fees to 0 and that part disappears: from the columns, the legend and the text a screen reader
reads for each column.

The same 30 years as shares of 100%, with each part's value beside its bar:

:::bars[What 30 years of saving is made of]{stack=percent labels=value format=int}
::bar[Without fees]{show="fee > 0"}
::segment[Contributed]{value=y30.paid color=1}
::segment[Growth]{value="y30.growth + y30.lost" color=3}
::segment[Lost to fees]{value=0 color=6 show=0}
::bar[With fees]
::segment[Contributed]{value=y30.paid}
::segment[Growth]{value=y30.growth}
::segment[Lost to fees]{value=y30.lost show="fee > 0"}
:::
