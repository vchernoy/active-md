# Build a small Calc library

What happens if a bad year comes first? Start with $10,000 and withdraw the same amount after each year's return. Compare the same three returns in opposite orders, then set the withdrawal to zero.

```calc
fn reverse(xs) for i in range(1, len(xs)) do xs[len(xs) - i]
fn last(xs) xs[len(xs) - 1]
fn futureValue(principal, rate, years) principal * (1 + rate / 100) ^ years
fn path(initial, rates, withdrawal)
    scan balance = initial for rate in rates do futureValue(balance, rate, 1) - withdrawal

input withdrawal = 1000 in 0..2000
initial = 10000
rates = [-20, 0, 25]
backward = reverse(rates)
forwardPath = path(initial, rates, withdrawal)
reversePath = path(initial, backward, withdrawal)
schedule = for i in range(0, len(rates) - 1) do {
    year: i + 1,
    forward: forwardPath[i],
    reversed: reversePath[i]
}
difference = last(reversePath) - last(forwardPath)
```

::edit[Annual withdrawal]{input=withdrawal prefix="$" step=100}

:::table[Balances after withdrawal, USD]{rows=schedule limit=3}
::col[Year]{value=row.year format=int}
::col[−20%, 0%, +25%]{value=row.forward format=fixed:2}
::col[+25%, 0%, −20%]{value=row.reversed format=fixed:2}
:::

**Advantage of the early gain, USD** — :value[difference]{format=fixed:2}

## Reuse the helpers

Open the source to copy any of the four functions. Each is written in Calc. `reverse` works on arrays of numbers or records. `last` needs at least one element. `path` uses `futureValue` to compound the balance before subtracting each withdrawal. Rates are percentages, so 25 means a 25% gain.
