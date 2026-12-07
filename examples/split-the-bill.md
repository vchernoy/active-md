# Split the bill

Splitting a restaurant bill, with a tip.

```calc
other = 99                        // "Another amount" in the tip choice
input bill = 120 in 0..10000
input tipChoice = 15 in 0..other  // %
input customTip = 12 in 0..50     // %
input people = 3 in 1..30
tip = if(tipChoice == other, customTip, tipChoice)
tipAmount = bill * tip / 100
total = bill + tipAmount
each = total / people
eachRounded = ceil(each)
roundingExtra = eachRounded * people - total
```

The bill is \$:edit[Bill]{input=bill}, shared by :edit[People]{input=people step=1} people.

:::radio[Tip]{input=tipChoice}
::option[No tip]{value=0}
::option[10%]{value=10}
::option[15%]{value=15}
::option[20%]{value=20}
::option[Another amount]{value=other}
:::

::::when[tipChoice == other]
Tip: :slider[Tip percent]{input=customTip step=1} %
::::

- Tip of :value[tip / 100]{format=percent:0}: \$:value[tipAmount]{format=fixed:2}
- Total: \$:value[total]{format=fixed:2}
- **Each pays \$:value[each]{format=fixed:2}**, or \$:value[eachRounded] rounded up.

::::when[roundingExtra > 0.005]
:::tip[Rounding up]
If everyone pays \$:value[eachRounded], the table leaves \$:value[roundingExtra]{format=fixed:2} more,
a tip of :value[(total + roundingExtra - bill) / max(bill, 0.01)]{format=percent:1} in all.
:::
::::
