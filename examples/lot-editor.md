# What did each lot cost?

You bought the same ETF at two prices. Lot 1 actually cost 125 USD per share. Load it, correct the price and save. The larger purchase moves to the top. Which lot would you sell first?

Prices are illustrative. The table shows purchase cost before fees, splits or tax adjustments.

```calc
input lots = [
  {id: 1, ticker: "BND", qty: 2, price: 75},
  {id: 2, ticker: "BND", qty: 3, price: 70}
] in array[..8] of {id: 1..1000000, ticker: string[1..5], qty: 1..10000, price: 0.01..100000}
input nextId = 3 in 1..1000001
input lookup = 1 in 1..1000000
input editing = 0 in 0..1000000
input ticker = "BND" in ["BND", "VOO", "VXUS"]
input qty = 1 in 1..10000
input price = 75 in 0.01..100000

fn cost({ qty, price }) qty * price
fn unique(xs, k) len(for p in xs if p.id == k then p.id) == 1
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
fn replace(xs, x) for p in xs do if p.id == x.id then x else p
fn remove(xs, k) for p in xs if p.id != k then p
fn lot(k) {id: k, ticker: ticker, qty: qty, price: round(price, 2)}
chosen = fold found = lot(0) for p in lots do if p.id == lookup then p else found
canAdd = len(lots) < 8 and nextId <= 1000000 and len(for p in lots if p.id >= nextId then p.id) == 0
canEdit = editing == lookup and unique(lots, editing)
total = sum(for p in lots do cost(p))
```

::::when[len(lots) > 0]
:::table[Purchases by cost]{rows=lots sortBy="cost(row)" order=desc limit=8}
::col[Lot]{value=row.id format=plain}
::col[ETF]{value=row.ticker}
::col[Shares]{value=row.qty}
::col[Unit price]{value=row.price format=fixed:2}
::col[Cost]{value="cost(row)" format=fixed:2}
:::
::::

**Total cost** — :value[total]{format=fixed:2} USD · :value[len(lots)] of 8 lots

### Load a purchase

Enter the lot number from the first column. Loading replaces the draft.

::edit[Lot number]{input=lookup step=1}

::button[Load lot]{apply="{editing: lookup, ticker: chosen.ticker, qty: chosen.qty, price: chosen.price}" require="unique(lots, lookup)" message="Choose a lot number shown exactly once in the table."}

### Draft

:::select[ETF]{input=ticker}
::option[BND]{value=BND}
::option[VOO]{value=VOO}
::option[VXUS]{value=VXUS}
:::

::edit[Shares]{input=qty step=1}

::edit[Price per share]{input=price prefix="$" step=0.01 help="Purchase prices are saved to the nearest cent."}

Last accepted draft — :value[qty] shares of :value[ticker] at :value[price]{format=fixed:2} USD.

::button[Add as new lot]{apply="{lots: append(lots, lot(nextId)), lookup: nextId, editing: nextId, nextId: nextId + 1}" require=canAdd message="Check the eight-lot limit and the next available number."}

:::when[canEdit]
Loaded lot **:value[editing]{format=plain}**. Saving replaces that purchase. Removing deletes it immediately.

::button[Save loaded lot]{apply="{lots: replace(lots, lot(editing))}" require=canEdit message="Load a purchase first."}

::button[Remove loaded lot]{apply="{lots: remove(lots, editing), editing: 0}" require=canEdit message="Load a purchase first."}
:::

:::when[len(lots) == 0]
No purchases left. Add a new lot from the draft.
:::
