# Five phone plans, one table

Each plan has a monthly fee, the data it includes, and a price for every extra GB. The plans are
one array of records, so a single line works out every bill, and the table and the chart show one
row per plan.

```calc
input gb = 8 in 0..40   // GB of data a month

plans = [
  { fee: 10, included: 2, extra: 4 },
  { fee: 15, included: 5, extra: 3 },
  { fee: 20, included: 10, extra: 2 },
  { fee: 30, included: 20, extra: 1 },
  { fee: 45, included: 40, extra: 0 },
]
bills = for { fee, included, extra } in plans do fee + max(gb - included, 0) * extra
covered = len(for p in plans if p.included >= gb then p)
// The table's and the chart's rows: each plan with its number and your bill.
rows = for i in range(1, len(plans)) do plans[i - 1] with new { plan: i, bill: bills[i - 1] }
// The first cheapest plan, in one pass: keep a row while no later one costs less.
best = fold b = rows[0] for r in rows do if r.bill < b.bill then r else b
cheapest = best.bill
```

I use :slider[Data per month in GB]{input=gb output=none step=1} **:value[gb] GB** a month.

:::table[The plans at this usage, in dollars a month]{rows=rows limit=10 format=int}
::col[Plan]{value=row.plan}
::col[Fee]{value=row.fee}
::col[GB included]{value=row.included}
::col[Each extra GB]{value=row.extra}
::col[Your bill]{value=row.bill}
:::

:::bars[Your bill on each plan, in dollars]{rows=rows limit=10 format=int}
::bar[Plan {{row.plan}}]{value=row.bill}
:::

:::tip[The cheapest plan]
Plan :value[best.plan] costs **\$:value[cheapest]{format=int}** a month, with
:value[best.included] GB included. :value[covered] of the :value[len(plans)] plans include
all the data you use.
:::

:::details[How it works]
`plans` is an array of records, all with the same fields. `plans[0].fee` reads one plan's
field, `for p in plans do …` works out a value for each plan, and `for p in plans if … then p` keeps
the plans that pass a test, so `len(…)` counts them. `rows` adds two fields to each plan with
`with new`, and the table and the chart show one row (or bar) per record of `rows=`, with `row` as
that record: the one `::bar` line is the template of every bar, so a sixth plan needs no new line. `best`
goes through the rows once with `fold`, keeping the cheaper of the row so far and the next one, so
it is a whole row: `best.plan`, `best.bill` and `best.included` come from the same plan.
`sum(plans)` would be an error: an array of records has no single number, so you choose a column, such as
`sum(for p in plans do p.fee)`.
:::
