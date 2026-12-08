# Loan payment

What will a loan cost each month, and in total?

```calc
input amount = 250000 in 1000..5000000
input rate = 5.5 in 0.1..30        // % per year
input years = 25 in 1..40
r = rate / 100 / 12                  // monthly rate
n = years * 12                       // number of payments
factor = (1 + r) ^ n
f = r * factor / (factor - 1)
payment = amount * r * factor / (factor - 1)   // same operation order as the saved baseline

total = payment * n
interest = total - amount
firstInterest = amount * r           // interest in the first payment
firstPrincipal = payment - firstInterest

// total interest over other terms, at the same rate
i10 = {
  n = 10 * 12
  factor = (1 + r) ^ n
  amount * r * n * factor / (factor - 1) - amount
}
i15 = {
  n = 15 * 12
  factor = (1 + r) ^ n
  amount * r * n * factor / (factor - 1) - amount
}
i20 = {
  n = 20 * 12
  factor = (1 + r) ^ n
  amount * r * n * factor / (factor - 1) - amount
}
i30 = {
  n = 30 * 12
  factor = (1 + r) ^ n
  amount * r * n * factor / (factor - 1) - amount
}
```

| Loan | |
|---|---|
| Amount, \$ | :edit[Loan amount]{input=amount step=1000 format=int} |
| Interest, % a year | :slider[Interest rate, % a year]{input=rate step=0.1} |
| Term, years | :slider[Term in years]{input=years step=1} |
| **Monthly payment** | **\$:value[payment]{format=fixed:2}** |
| Paid in total | \$:value[total]{format=fixed:0} |
| Of which interest | \$:value[interest]{format=fixed:0} (:value[interest / amount]{format=percent:0} of the loan) |

$$
\begin{aligned}
r &= \frac{ {{rate}} }{12\cdot 100} = {{r}} \\
n &= {{years}}\cdot 12 = {{n}} \\
M 
  &= A\cdot\frac{r\cdot(1+r)^n}{(1+r)^n - 1} \\
  &= \${{amount|int}} \cdot {{f}} \\
  &= \${{amount * f | fixed:2}} \\
\end{aligned}
$$

:::pie[Where the money goes]{labels=both share=percent:0 format=fixed:0}
::slice[Paying back the loan]{value=amount}
::slice[Interest]{value=interest color=3}
:::

The first payment of \$:value[payment]{format=fixed:2} is \$:value[firstInterest]{format=fixed:2} of interest
and \$:value[firstPrincipal]{format=fixed:2} off the loan
(:value[firstInterest / payment]{format=percent:0 bad="firstInterest > firstPrincipal"} interest).
Each payment after it owes a little less interest, so more of it goes to the loan.

## Shorter or longer

:::bars[Total interest at the same rate, in dollars]{format=fixed:0}
::bar[10 years]{value=i10}
::bar[15 years]{value=i15}
::bar[20 years]{value=i20}
::bar[30 years]{value=i30}
::bar[Your term]{value=interest color=3}
:::

::::details[Why a shorter term saves so much]
Interest is charged on what you still owe. Paying it back faster means less is owed for less time:
at this rate a 15-year loan costs \$:value[i15]{format=fixed:0} in interest, a 30-year one
\$:value[i30]{format=fixed:0}, :value[i30 / i15]{format=fixed:1} times as much.
::::
