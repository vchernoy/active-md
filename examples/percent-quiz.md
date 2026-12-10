# Percentages: practice

Try the calculator, then check yourself. **Start** draws numbers for the quiz; **Retake** gives you another set.

```calc
input price = 80 in 1..1000
input off = 25 in 0..100      // % discount
pay = price * (1 - off / 100)

input variant = 1 in 1..100000
p = randInt(variant, 4, 40) * 5      // a price from 20 to 200, in steps of 5
d = randInt(variant, 1, 9, 1) * 5    // a discount from 5% to 45%
r = randInt(variant, 2, 6, 2) * 5    // a change from 10% to 30%
```

## The calculator

A \$:edit[Price]{input=price step=1} item at :slider[Discount, %]{input=off step=5 format=pct} off costs **\$:value[pay]{format=fixed:2}**.

$$ \text{pay} = {{price}} \times \left(1 - \frac{ {{off}} }{100}\right) = {{pay | fixed:2}} $$

## Check yourself

:::question{type=number}
A jacket costs \$:value[p] and is :value[d]{format=pct} off. How much do you pay, in dollars?

:answer[p * (1 - d / 100)]{tolerance=0.01}
:::

:::question{type=number}
A \$:value[p] price rises by :value[r]{format=pct}, then falls by :value[r]{format=pct}. What is the price now, in dollars?

:answer[p * (1 + r / 100) * (1 - r / 100)]{tolerance=0.01}
:::

:::question{type=single}
Which is larger: :value[d]{format=pct} of :value[p], or :value[p]{format=pct} of :value[d]?

::choice[The first]
::choice[The second]
::choice[They are equal]{correct}
:::

:::question{type=multiple points=2}
Which of these are the same as 25%? Choose every one.

::choice[$\frac{1}{4}$]{correct}
::choice[$0.25$]{correct}
::choice[$\frac{25}{100}$]{correct}
::choice[$2.5$]
:::

::quiz-submit[Check]{seed=variant}

:::details[Hints]
- *x*% off leaves (100 − *x*)% of the price: multiply by $1 - \frac{x}{100}$.
- A rise and an equal fall do not cancel: $\left(1 + \frac{r}{100}\right)\left(1 - \frac{r}{100}\right) = 1 - \frac{r^2}{10000}$, a little less than before.
- Write $a\%$ of $b$ as one fraction over 100, then do the same for $b\%$ of $a$.
:::
