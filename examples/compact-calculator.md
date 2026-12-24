# Compact savings calculator

```calc
input principal = 10000 in 0..1000000
input rate = 7 in 0..20
total = principal * (1 + rate / 100) ^ 10
gain = total - principal
```

::::controls[Investment after 10 years]
::edit[Starting amount]{input=principal format=int prefix="$" step=100}
::slider[Annual return (%)]{input=rate step=0.1}

Final balance: :value[total]{format=int prefix="$"}

:::pie[Where the balance comes from]{labels=both}
::slice[Starting amount]{value=principal}
::slice[Growth]{value=gain}
:::

Assumes a constant annual return, no further deposits, no taxes or fees.

[See the full compound-interest example](https://github.com/vchernoy/active-md/blob/main/examples/compound-interest.md).
::::
