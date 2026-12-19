# Which deposit term?

A bank offers a few fixed terms, each with its own rate. The term is an input that can take only those terms: a **finite domain**, `in terms`, so no control, saved state or preset can choose a term the bank doesn't offer. Two **assertions** check the rate table when the page renders: one rate per term, and terms in ascending order. Readers never run them.

```calc
terms = [3, 6, 12, 24, 60]          // months
rates = [4.0, 4.2, 4.1, 3.9, 3.6]   // % per year, compounded monthly: example rates
assert len(rates) == len(terms)
assert sum(for i in range(1, len(terms) - 1) do terms[i] <= terms[i - 1]) == 0

input term = 12 in terms
input deposit = 10000 in 0..1000000

rate = sum(for i in range(0, len(terms) - 1) do if terms[i] == term then rates[i] else 0)
balance = deposit * (1 + rate / 100 / 12) ^ term
interest = balance - deposit
perYear = interest / term * 12
```

::edit[Deposit]{input=deposit step=100 format=int prefix="$"}

:::radio[Term]{input=term}
::option[3 months]{value=3}
::option[6 months]{value=6}
::option[1 year]{value=12}
::option[2 years]{value=24}
::option[5 years]{value=60}
:::

At **:value[rate]{format=fixed:1}%** a year, the deposit grows to \$**:value[balance]{format=fixed:2}**: \$:value[interest]{format=fixed:2} of interest, about \$:value[perYear]{format=fixed:2} a year.

::button[Longest term]{apply="{term: 60}"}

The rates are an example, not an offer.
