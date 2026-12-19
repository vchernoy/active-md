# Build an ETF portfolio

Try adding 12 shares of BND. Then change the quantity to 32 and save it. Which fund now has the largest weight?

Prices are illustrative and stay fixed. Each fund has one position. Selecting a fund loads its saved shares or starts a new position at one share. Switching funds discards unsaved edits.

```calc
funds = [
  {ticker: "VOO", name: "VOO — S&P 500", price: 500},
  {ticker: "VXUS", name: "VXUS — International stocks", price: 60},
  {ticker: "BND", name: "BND — U.S. bonds", price: 75},
  {ticker: "SGOV", name: "SGOV — Treasury bills", price: 100}
]
tickers = for f in funds do f.ticker
input holdings = [{ticker: "VOO", qty: 4}, {ticker: "VXUS", qty: 10}] in array[..4] of {ticker: string[1..5], qty: 1..10000}
input fund = "VOO" in tickers
input shares = 4 in 1..10000

fn price(t) sum(for f in funds if f.ticker == t then f.price)
fn amount(p) p.qty * price(p.ticker)
fn held(xs, t) sum(for p in xs if p.ticker == t then p.qty)
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
fn replace(xs, x) for p in xs do if p.ticker == x.ticker then x else p
fn remove(xs, t) for p in xs if p.ticker != t then p
draft = {ticker: fund, qty: shares}
current = held(holdings, fund)
total = sum(for p in holdings do amount(p))
fn weight(p, s) if s > 0 then 100 * amount(p) / s else 0
```

:::select[Fund]{input=fund options=funds apply="{shares: max(1, held(holdings, event.value))}"}
::option{value=row.ticker label=row.name}
:::

::edit[Shares]{input=shares step=1}

Actions use the last accepted quantity — :value[shares] shares.

At :value[price(fund)] USD per share, this position would be worth **:value[amount(draft)]{format=fixed:2} USD**.

:::when[current == 0]
::button[Add position]{apply="{holdings: append(holdings, draft)}" require="current == 0 and len(holdings) < len(funds)" message="Choose a fund you do not already hold."}
:::

:::when[current > 0]
::button[Save shares]{apply="{holdings: replace(holdings, draft)}"}

::button[Remove position]{apply="{holdings: remove(holdings, fund), shares: 1}"}
:::

## Saved positions

::::when[len(holdings) > 0]
:::table[Largest positions first]{rows=holdings sortBy="amount(row)" order=desc limit=4}
::col[ETF]{value=row.ticker}
::col[Shares]{value=row.qty}
::col[Price, USD]{value="price(row.ticker)"}
::col[Value, USD]{value="amount(row)" format=fixed:2}
::col[Weight]{value="weight(row, total)" format=pct}
:::
::::

:::when[len(holdings) == 0]
Your portfolio is empty. Select a fund and add your first position.
:::

**Total — :value[total]{format=fixed:2} USD** · Positions — :value[len(holdings)].
