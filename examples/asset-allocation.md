# Rebalance three assets

Start with 6,000 USD in stocks, 3,000 USD in bonds and 1,000 USD in cash. Pick a target mix, then try adding cash to reduce how much you need to sell. The three percentages always move together.

```calc
input deposit = 0 in 0..100000
input target = [50, 40, 10] in array[3] of 0..100
before = [6000, 3000, 1000 + deposit]
total = sum(before)
after = for weight in target do total * weight / 100
changes = for i in range(0, 2) do after[i] - before[i]
```

::edit[New cash]{input=deposit prefix="$" step=100}

::button[50 / 40 / 10]{apply="{target: [50, 40, 10]}"}

::button[70 / 25 / 5]{apply="{target: [70, 25, 5]}"}

::button[40 / 40 / 20]{apply="{target: [40, 40, 20]}"}

**Total after deposit, USD** — :value[total]{format=fixed:2}

| Asset | Target % | Target USD | Change USD |
| --- | ---: | ---: | ---: |
| Stocks | :value[target[0]] | :value[after[0]]{format=fixed:2} | :value[changes[0]]{format=fixed:2} |
| Bonds | :value[target[1]] | :value[after[1]]{format=fixed:2} | :value[changes[1]]{format=fixed:2} |
| Cash | :value[target[2]] | :value[after[2]]{format=fixed:2} | :value[changes[2]]{format=fixed:2} |

A negative change releases money to fund a positive change. This example ignores taxes and trading costs.
