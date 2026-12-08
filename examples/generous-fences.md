# A condition with room to grow

```calc
input rate = 8 in 0..20     // % per year
input years = 10 in 1..500
rule72 = if(rate > 0, 72 / rate, 0)
exact = if(rate > 0, ln(2) / ln(1 + rate / 100), 0)
```

Rate :edit[Interest rate, % a year]{input=rate step=0.5} % a year, for :edit[Years]{input=years step=1} years.

The outer six-colon fence leaves room for adding inner levels. Combine the
conditions with `and` instead of nesting two `when` blocks.

::::::when[rate > 0 and years >= exact]
:::note[Your money doubles]
Doubling takes :value[exact]{format=fixed:3} years, within your :value[years] years.

The Rule of 72 estimates :value[rule72]{format=fixed:1}.
:::
::::::

::::::when[rate > 0 and years < exact]
:::note[Not doubled yet]
In :value[years] years the money grows by :value[(1 + rate / 100) ^ years - 1]{format=percent:2};
doubling takes :value[exact]{format=fixed:3} years. 

The Rule of 72 estimates :value[rule72]{format=fixed:1}.
:::
::::::

:::when[rate == 0]
At 0% nothing grows, so the money never doubles.
:::

The Rule of 72 is close for everyday rates. At 1% it says 72 years where the exact
answer, $\ln 2 / \ln 1.01$, is about 69.7; at 20% it says 3.6 instead of 3.8.
