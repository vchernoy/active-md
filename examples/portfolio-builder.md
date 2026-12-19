# Track individual purchases

Fund 1 costs 100 USD per share and Fund 2 costs 50 USD. Add the same purchase twice, then undo one. Each lot keeps its place in the list, even when two purchases match exactly.

```calc
input fund = 1 in [1, 2]
input qty = 10 in 0.01..10000
input lots = [] in array[0..30] of {fund: 1..2, qty: 0.01..10000}
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
fn price(id) if id == 1 then 100 else 50
fn cost(lot) lot.qty * price(lot.fund)
fn pop(xs) for i in range(0, len(xs) - 2) do xs[i]
total = sum(for lot in lots do cost(lot))
```

:::select[Fund]{input=fund}
::option[Fund 1]{value=1}
::option[Fund 2]{value=2}
:::

::edit[Shares]{input=qty step=0.01}

:::when[len(lots) < 30]
::button[Add purchase]{apply="{lots: append(lots, {fund: fund, qty: qty})}"}
:::

:::when[len(lots) == 30]
You have reached the 30-lot limit. Undo a purchase to add another.
:::

::::::when[len(lots) > 0]
::button[Undo last purchase]{apply="{lots: pop(lots)}"}

:::table[Purchase history]{rows=lots limit=30}
::col[Fund]{value=row.fund format=int}
::col[Shares]{value=row.qty}
::col[Cost, USD]{value="cost(row)" format=fixed:2}
:::
::::::

Lots held — :value[len(lots)].

**Total cost, USD** — :value[total]{format=fixed:2}.
