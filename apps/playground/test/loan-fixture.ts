/** The example of issue #639, and what the button copies after the reader moves Years from 30 to 20. */
export const loan = String.raw`# Loan comparison

~~~calc
input amount = 300000 in 1000..1000000
input years = 30 in 5..40
input rate = 6.5 in 0.1..15
fn pay(y) amount * (rate / 1200) / (1 - (1 + rate / 1200) ^ (-12 * y))
monthly = pay(years)
interest = monthly * 12 * years - amount
terms = for y in [15, 20, 30] do {years: y, monthly: pay(y)}
~~~

:edit[Amount, \$]{input=amount} :slider[Years]{input=years step=5} :edit[Rate, %]{input=rate}

You pay :value[monthly]{format=int prefix="$"} a month, :value[monthly * 12]{format=int prefix="$"} a year.

:::when[rate > 6]
The rate is high. Consider refinancing later.
:::

:::when[years > 25]
Most early payments are interest.
:::

:::table[Other terms]{rows=terms limit=10}
::col[Years]{value=row.years}
::col[Monthly]{value=row.monthly format=int prefix="$"}
:::

:::bars[Where the money goes]{labels=value format=int}
::bar[Loan]{value=amount}
::bar[Interest]{value=interest}
:::
`;

export const loanText = `Loan comparison

Inputs
amount = 300000   (Amount, $)
years = 20   (Years; default 30)
rate = 6.5   (Rate, %)

Values
monthly = $2,237
monthly * 12 = $26,841

Conditions
rate > 6: yes
years > 25: no

Table: Other terms
| Years | Monthly |
|---|---|
| 15 | $2,613 |
| 20 | $2,237 |
| 30 | $1,896 |

Chart: Where the money goes
Loan: 300,000
Interest: 236,813
`;
