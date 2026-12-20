# A shorter mortgage or a smaller payment?

Compare three fixed-rate loans for the same amount at the same rate. How much more would you pay each month to finish 15 years sooner?

```calc
module annuity {
  fn monthly(amount, r, n) if r == 0 then amount / n else amount * r / (1 - (1 + r) ^ (-n))
  export {monthly}
}

module mortgage {
  import annuity
  input principal = 300000
  input rate = 6
  input years = 30
  months = years * 12
  payment = annuity.monthly(principal, rate / 1200, months)
  interest = if rate == 0 then 0 else payment * months - principal
  export {payment, interest}
}

input amount = 300000 in 1000..5000000
input annualRate = 6 in 0..15
module loan = mortgage with {principal: amount, rate: annualRate}
module short = loan with {years: 15}
medium = loan({years: 20})
long = loan()
extra = short.payment - long.payment
saved = long.interest - short.interest
```

Loan amount in USD: :edit[Loan amount in USD]{input=amount format=int step=1000}

Annual interest rate (%): :slider[Annual interest rate in percent]{input=annualRate step=0.25}

| Years | Monthly payment (USD) | Total interest (USD) |
|---:|---:|---:|
| 15 | :value[short.payment]{format=fixed:2} | :value[short.interest]{format=fixed:2} |
| 20 | :value[medium.payment]{format=fixed:2} | :value[medium.interest]{format=fixed:2} |
| 30 | :value[long.payment]{format=fixed:2} | :value[long.interest]{format=fixed:2} |

Choosing 15 years over 30 costs **:value[extra]{format=fixed:2} USD more per month** and saves **:value[saved]{format=fixed:2} USD** in interest.

Try a rate of 0%. The 15-year payment doubles the 30-year payment, and the interest savings disappear.

Payments are monthly. Totals use unrounded payments and exclude taxes, insurance and fees.
