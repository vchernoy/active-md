# Portfolio pie

Split a portfolio between US stocks, international stocks and bonds. The pie normalizes the
amounts: they don't have to add up to anything, each slice is its share of the total.

```calc
input us = 6000 in 0..100000
input intl = 3000 in 0..100000
input bonds = 1000 in 0..100000
total = us + intl + bonds
```

Amounts in dollars: 
- US stocks :edit[US stocks]{input=us step=100 format=int}, 
- international :edit[International stocks]{input=intl step=100 format=int}, 
- bonds :edit[Bonds]{input=bonds step=100 format=int}.
- Total: **:value[total]{format=int}**.

:::pie[Portfolio by share]
::slice[US stocks]{value=us}
::slice[International stocks]{value=intl}
::slice[Bonds]{value=bonds}
:::

The same pie with dollar amounts and shares, one decimal:

:::pie[Portfolio in dollars]{labels=both share=percent:1 format=fixed:0}
::slice[US stocks]{value=us}
::slice[International stocks]{value=intl}
::slice[Bonds]{value=bonds}
:::

Expressions with spaces go in quotes, like any attribute: `::slice[Stocks]{value="us + intl"}`.

`color=` keeps a meaning in one color: here Bonds stays green (color 3), as in the pies above.

:::pie[Stocks and bonds]
::slice[Stocks]{value="us + intl"}
::slice[Bonds]{value=bonds color=3}
:::
