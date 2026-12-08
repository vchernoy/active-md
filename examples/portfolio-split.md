# Portfolio split

How much of the stock part goes to US stocks and how much abroad? Move the slider; the
slider shows no number of its own (`output=none`), so the text below formats both shares.

```calc
input us = 60 in 0..100
input stocks = 80 in 0..100
intl = 100 - us
bonds = 100 - stocks
```

US share of stocks: :slider[US share of stocks]{input=us step=5 output=none}

US stocks **:value[us]{format=pct}**, international **:value[intl]{format=pct}**.

The slider's own number can also be formatted. Stocks in the whole portfolio:
:slider[Stocks]{input=stocks step=5 format=pct} (bonds: :value[bonds]{format=pct}).

Of the whole portfolio, US stocks are :value[stocks * us / 10000]{format=percent:1} and
international stocks :value[stocks * intl / 10000]{format=percent:1}.

The whole portfolio as a pie; it follows both sliders. Bonds keep color 3 (green), as in the portfolio pie example.

:::pie[Whole portfolio]{share=percent:1}
::slice[US stocks]{value="stocks * us"}
::slice[International stocks]{value="stocks * intl"}
::slice[Bonds]{value="bonds * 100" color=3}
:::
