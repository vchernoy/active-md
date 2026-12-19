# Which plan costs less?

Switch the language of the plan names. Change the number of visits to see when the monthly pass becomes worthwhile. Prices are illustrative.

```calc
input ru = 0 in 0..1
input visits = 3 in 1..10
plans = [
  {en: "Pay per visit", ru: "Разовые посещения", cost: 8 * visits},
  {en: "Monthly pass", ru: "Абонемент", cost: 32}
]
fn label(p) if ru then p.ru else p.en
fn cheaper(a, b) if a.cost <= b.cost then a else b
best = cheaper(plans[0], plans[1])
winner = label(best)
```

:checkbox[Названия на русском]{input=ru}

::slider[Visits per month]{input=visits min=1 max=10 step=1}

Recommended plan — :value[winner]. At the same price, pay per visit wins the tie.

:::table[Monthly costs]{rows=plans limit=2 sortBy=row.cost}
::col[Plan]{value="label(row)"}
::col[USD]{value=row.cost format=fixed:2}
:::
