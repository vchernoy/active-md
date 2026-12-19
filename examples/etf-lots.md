# Track ETF purchases by lot

Add two identical purchases. Each gets its own row. To correct a purchase, select its row number with the slider, choose the replacement fund and share count, then replace that row. Row numbers follow purchase order and change after a removal.

```calc
funds = [{ticker: "VOO", name: "VOO — US stocks"}, {ticker: "BND", name: "BND — US bonds"}]
tickers = for f in funds do f.ticker
input ticker = "VOO" in tickers
input qty = 5 in 1..10000
input position = 1 in 1..20
input lots = [] in array[..20] of {ticker: string[1..5], qty: 1..10000}

fn concat(a, b) {
    n = len(a)
    for i in range(0, n + len(b) - 1) do if i < n then a[i] else b[i - n]
}
fn append(xs, x) concat(xs, [x])
fn removeAt(xs, k) for i in range(0, len(xs) - 1) if i != k then xs[i]
fn replaceAt(xs, k, x) for i in range(0, len(xs) - 1) do if i == k then x else xs[i]

draft = {ticker: ticker, qty: qty}
k = position - 1
valid = position <= len(lots) and position == floor(position)
history = for i in range(0, len(lots) - 1) do {number: i + 1, ticker: lots[i].ticker, qty: lots[i].qty}
```

:::radio[Fund]{input=ticker options=funds}
::option{value=row.ticker label=row.name}
:::

::edit[Shares]{input=qty step=1}

Actions use the last accepted quantity — :value[qty] shares.

::button[Add purchase]{apply="{lots: append(lots, draft)}" require="len(lots) < 20" message="The list already has 20 purchases."}

::::when[len(lots) > 0]
:::table[Purchase history]{rows=history limit=20}
::col[Row]{value=row.number format=int}
::col[Ticker]{value=row.ticker}
::col[Shares]{value=row.qty}
:::

::slider[Row to change]{input=position step=1}

Selected row — :value[position]{format=int}. Replacement — :value[qty] shares of :value[ticker].

::button[Replace row]{apply="{lots: replaceAt(lots, k, draft)}" require=valid message="Choose a row shown above."}

::button[Remove row]{apply="{lots: removeAt(lots, k), position: 1}" require=valid message="Choose a row shown above."}
::::

**Purchases** — :value[len(lots)]

## Reuse the array functions

Copy the four functions from the source. They use zero-based indices. The form converts from one-based row numbers and checks the index before it calls them. The functions return a new array and preserve the order of untouched elements.
