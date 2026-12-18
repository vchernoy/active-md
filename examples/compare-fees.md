# Compare two fund fees

How much more would a higher annual fee cost on the same balance? This is a one-year estimate at a constant balance, without growth or taxes.

```calc
input balance = 50000 in 0..10000000
input rate = 0.1 in 0..5
input rateA = 0.1 in 0..5
input rateB = 0.8 in 0..5
fn cost(r) balance * r / 100
fn lowCost() { {rate: 0.1, balance: 50000} }
difference = cost(rateB) - cost(rateA)
```

::edit[Balance]{input=balance prefix="$" format=int step=1000}
::edit[Annual fee]{input=rate suffix="%" step=0.05 format=fixed:2 help="Enter 0.5 for half a percent."}

Current yearly cost in USD: **:value[cost(rate)]{format=fixed:2}**.

::button[Try 0.10% on USD 50,000]{apply="lowCost()"}
::button[Try 0.80% on USD 50,000]{apply="lowCost() with {rate: 0.8}"}

## Keep two rates for comparison

Set a fee, then copy it into A or B. Changing the balance recalculates both costs. Reset restores the example rates.

::button[Use current fee for A]{apply="{rateA: rate}"}
::button[Use current fee for B]{apply="{rateB: rate}"}
::button[Swap A and B]{apply="{rateA: rateB, rateB: rateA}"}

| Scenario | Annual fee (%) | Cost (USD) |
| --- | ---: | ---: |
| A | :value[rateA]{format=fixed:2} | :value[cost(rateA)]{format=fixed:2} |
| B | :value[rateB]{format=fixed:2} | :value[cost(rateB)]{format=fixed:2} |

**B minus A in USD: :value[difference]{format=fixed:2}**. A negative number means B costs less.
