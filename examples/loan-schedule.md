# Loan schedule

How does a loan get paid off, year by year? And how much sooner with a little extra each month?

```calc
input amount = 250000 in 1000..5000000
input rate = 5.5 in 0.1..30          // % per year
input years = 25 in 1..40
input extra = 0 in 0..20000          // $ paid on top of the payment each month
r = rate / 100 / 12                  // monthly rate
n = years * 12
payment = amount * r * (1 + r) ^ n / ((1 + r) ^ n - 1)

// One month: interest is added, then the payment comes off. The last payment is only what is
// still owed (a remainder under half a cent is paid off with it).
fn month(s) {
  owed = s.balance * (1 + r)
  pay = if(owed - (payment + extra) < 0.005, owed, payment + extra)
  s with { balance: owed - pay, paid: s.paid + pay, interest: s.interest + owed - s.balance }
}
fn months12(s) fold m = s for i in range(1, 12) do month(m)
// One year of payments, from the balance at the end of the year before.
fn yearAfter(s) months12(s with { year: s.year + 1, paid: 0, interest: 0 })
loan = { year: 0, balance: amount, paid: 0, interest: 0 }
// Every year of the term, computed once for the table and the chart. A year after the loan is paid off owes 0.
schedule = scan y = loan for i in range(1, years) do yearAfter(y)

// Payments until the loan is paid off, in one step: n = -ln(1 - r·A/P) / ln(1 + r).
payments = ceil(-ln(1 - r * amount / (payment + extra)) / ln(1 + r) - 0.000001)
```

| Loan | |
|---|---|
| Amount, \$ | :edit[Loan amount]{input=amount step=1000 format=int} |
| Interest, % a year | :slider[Interest rate, % a year]{input=rate step=0.1} |
| Term, years | :slider[Term in years]{input=years step=1} |
| Extra each month, \$ | :edit[Extra each month]{input=extra step=50 format=int} |
| **Monthly payment** | **\$:value[payment]{format=fixed:2}** + \$:value[extra]{format=int} extra |
| Paid off after | :value[payments]{format=int} payments (:value[payments / 12]{format=fixed:1} years) |

:::table[Year by year, in dollars]{rows=schedule until="row.balance <= 0" limit=40 format=int}
::col[Year]{value=row.year}
::col[Paid]{value=row.paid}
::col[Interest]{value=row.interest}
::col[Off the loan]{value="row.paid - row.interest"}
::col[Still owed]{value=row.balance}
:::

The table stops in the year the loan is paid off. Add an extra payment and watch the rows go:
each extra dollar goes straight to the loan, so less interest is charged on what is left.

:::bars[What each year's payments went to, in dollars]{rows=schedule until="row.balance <= 0" limit=40 format=int}
::bar[Year {{row.year}}]
::segment[Interest]{value=row.interest color=6}
::segment[Off the loan]{value="row.paid - row.interest" color=1}
:::

:::tip[How it works]
`loan` is the loan before the first payment, as a record. `fn yearAfter(s)` takes the record at the
end of one year and returns the next year's: `months12` folds `month` over the twelve months
(`fold m = s for i in range(1, 12) do month(m)`, with the record as the state), and each `month` adds
a month's interest and takes off a payment. `schedule` is a `scan` that applies `yearAfter` once for
each year of the term, so it is an array of year records. The table and the chart both show it
(`rows=schedule`) and stop with the year whose balance reaches 0 (`until="row.balance <= 0"`).
`limit=40` fits the longest term.
:::
