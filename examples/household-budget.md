# A month's budget in one table

What comes in, what goes out and what is left, line by line. Money that goes out is a negative
amount, and every line is also shown as hours of work and as a share of the pay.

```calc
input pay = 4200 in 500..20000   // take-home pay a month
input wage = 28 in 5..200        // take-home pay an hour
input rent = 1450 in 0..10000
input food = 620 in 0..5000
input transport = 180 in 0..3000
input other = 400 in 0..10000
left = pay - rent - food - transport - other

fn line(name, amount) { name: name, amount: amount, hours: amount / wage, share: amount / pay * 100 }
lines = [
  line("Pay", pay),
  line("Rent", -rent),
  line("Food", -food),
  line("Transport", -transport),
  line("Everything else", -other),
  line("Left over", left),
]
```

::edit[Pay a month]{input=pay step=50 format=int prefix="$"}

::edit[Pay an hour]{input=wage step=1 format=int prefix="$"}

::edit[Rent]{input=rent step=50 format=int prefix="$"}

::edit[Food]{input=food step=10 format=int prefix="$"}

::edit[Transport]{input=transport step=10 format=int prefix="$"}

::edit[Everything else]{input=other step=10 format=int prefix="$"}

## This month

:::table[This month's budget, line by line]{rows=lines limit=10 caption=hidden}
::col[Line]{value=row.name}
::col[Amount]{value=row.amount format=int prefix="$"}
::col[Hours of work]{value=row.hours format=fixed:1 suffix=" h"}
::col[Share of pay]{value=row.share format=pct:1}
:::

:::when[left >= 0]
**\$:value[left]{format=int}** is left at the end of the month.
:::

:::when[left < 0]
The month ends **\$:value[-left]{format=int}** short. Raise the pay or lower a cost, and the last
line of the table turns positive again.
:::

:::details[How it works]
`lines` is an array of records, one for each line of the budget, and the table shows one row for
each record (`rows=lines`). A column's `prefix` and `suffix` are plain text around its number:
`prefix="$"` on the amount and `suffix=" h"` on the hours. A negative number keeps its minus sign
in front of the prefix, so rent reads -\$1,450, not \$-1,450. The texts go on numeric columns only;
the first column holds text already.

The table's title is not shown (`caption=hidden`), because the heading above it says the same.
The title is still required: it stays the table's name for screen readers.
:::
