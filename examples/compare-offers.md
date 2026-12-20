# Which mortgage offer fits your budget?

Offer A spreads the payments over 30 years. Offer B has a lower rate but only 15 years to repay the same loan. Which costs less each month, and which saves interest over the whole term?

```calc
module finance {
  fn pmt(amount, rate, periods) {
    factor = fold v = 0 for i in range(1, periods) do (v + 1) / (1 + rate)
    amount / factor
  }
  export {pmt}
}

first = {amount: 400000, rate: 6.5, years: 30}
second = {amount: 400000, rate: 5.5, years: 15}
input a = {amount: 400000, rate: 6.5, years: 30} in {amount: 1000..5000000, rate: 0..25, years: 1..40}
input b = {amount: 400000, rate: 5.5, years: 15} in {amount: 1000..5000000, rate: 0..25, years: 1..40}
input amount = 400000 in 1000..5000000
input rate = 6.5 in 0..25
input years = 30 in 1..40
draft = {amount: amount, rate: rate, years: years}
fn monthly(offer) finance.pmt(offer.amount, offer.rate / 1200, offer.years * 12)
fn interest(offer) if offer.rate == 0 then 0 else monthly(offer) * offer.years * 12 - offer.amount
```

## Try another offer

Change the draft, then save it in either slot. Restoring a slot copies it to the draft. Swapping the slots leaves the draft alone.

:::controls[Draft offer]
::edit[Borrowed amount]{input=amount prefix="$" format=int}
::slider[Annual rate, %]{input=rate step=0.1 format=pct:1}
::slider[Years]{input=years step=1 format=int}

Monthly payment (USD) :value[monthly(draft)]{format=fixed:2}
:::

::button[Save as A]{apply="{a: draft}"}
::button[Save as B]{apply="{b: draft}"}
::button[Restore A]{apply="a"}
::button[Restore B]{apply="b"}
::button[Swap A and B]{apply="{a: b, b: a}"}
::button[Reset offers]{apply="{a: first, b: second, amount: first.amount, rate: first.rate, years: first.years}"}

## Saved offers

| | A | B |
|---|---:|---:|
| Loan (USD) | :value[a.amount]{format=int} | :value[b.amount]{format=int} |
| Annual rate | :value[a.rate]{format=pct:1} | :value[b.rate]{format=pct:1} |
| Years | :value[a.years]{format=int} | :value[b.years]{format=int} |
| Monthly (USD) | :value[monthly(a)]{format=fixed:2} | :value[monthly(b)]{format=fixed:2} |
| Interest (USD) | :value[interest(a)]{format=fixed:2} | :value[interest(b)]{format=fixed:2} |

Try 0% for 20 years. For the original loan amount, you pay only principal, about 1,667 USD a month.

The model uses fixed rates and payments at the end of each month. Totals use unrounded payments and exclude insurance, taxes and fees.
