# Build a two-fund portfolio

Choose a starting allocation, then move either slider. The other fund gets the remainder. The presets are illustrations, not investment recommendations.

```calc
input stocks = 60 in 0..100
input bonds = 40 in 0..100
input balance = 10000 in 0..10000000
input includeFees = 1
input fee = 0.1 in 0..5
fn split(s) { {stocks: s, bonds: 100 - s} }
stockValue = balance * stocks / 100
bondValue = balance - stockValue
cost = if includeFees then balance * fee / 100 else 0
```

::button[30% stocks]{apply="split(30)"}
::button[60% stocks]{apply="split(60)"}
::button[90% stocks]{apply="split(90)"}

:::controls[Your portfolio]
::edit[Balance]{input=balance format=int prefix="$" step=1000}
::slider[Stocks (%)]{input=stocks step=1 apply="{bonds: 100 - event.value}"}
::slider[Bonds (%)]{input=bonds step=1 apply="{stocks: 100 - event.value}"}

Stocks (USD): :value[stockValue]{format=fixed:2}

Bonds (USD): :value[bondValue]{format=fixed:2}
:::

:::controls[Annual expenses]
::checkbox[Include fees]{input=includeFees}
::edit[Annual fee]{input=fee step=0.05 suffix="%" disabled="not includeFees" help="Enter 0.1 for one tenth of a percent."}

Cost (USD): :value[cost]{format=fixed:2}
:::

Turn fees off, then back on. The estimate uses the same fee rate as before.
