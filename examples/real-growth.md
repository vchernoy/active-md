# What will your savings buy?

If a bank pays 5% and prices rise 5%, the balance grows but buys exactly as much as before. What if prices rise faster?

```calc
module prices {
  rates = [5, 8, 2]
  export {rates}
}

module finance {
  import prices
  fn factor(percent) 1 + percent / 100
  fn realRate(nominal, inflation) factor(nominal) / factor(inflation) - 1
  fn path(start, rate) scan s = {year: 0, cash: start, real: start} for p in prices.rates do {
    year: s.year + 1,
    cash: s.cash * factor(rate),
    real: s.real * (1 + realRate(rate, p))
  }
  export {path, realRate}
}

input deposit = 10000 in 0..1000000
input interest = 5 in 0..12
balances = finance.path(deposit, interest)
first = finance.realRate(interest, prices.rates[0])
last = balances[len(balances) - 1]
```

::edit[Initial deposit]{input=deposit prefix="$" step=100}

::slider[Annual interest, %]{input=interest step=0.5}

First-year change in purchasing power — **:value[first]{format=percent:2}**

:::table[Savings in USD]{rows=balances limit=4}
::col[Year]{value=row.year format=int}
::col[Balance]{value=row.cash format=fixed:2}
::col[In starting dollars]{value=row.real format=fixed:2}
:::

Your final balance is **:value[last.cash]{format=fixed:2} USD**. In starting dollars it buys **:value[last.real]{format=fixed:2} USD** worth of goods.

The three illustrative annual inflation rates are 5%, 8% and 2%. Interest compounds once per year. There are no taxes, fees or further deposits.

In Edit, change the rates in the prices module to three zeros. Both dollar columns should now agree. Keep each inflation rate above −100%.
