# Build a watchlist

Name the list, pick a benchmark and choose funds. The two views of each selection stay in sync.

```calc
input title = "My watchlist" in string[1..40]
funds = ["VOO", "SPY", "SPYM"]
input benchmark = "VOO" in funds
input watched = ["SPY"] in funds
```

::edit[List name]{input=title help="Enter 1 to 40 characters."}

:::select[Benchmark]{input=benchmark}
::option[Vanguard]{value=VOO}
::option[SPDR]{value=SPY}
::option[SPDR Portfolio]{value=SPYM}
:::

:::radio[Benchmark ticker]{input=benchmark}
::option[VOO]{value=VOO}
::option[SPY]{value=SPY}
::option[SPYM]{value=SPYM}
:::

:::checkbox[Watch these funds]{input=watched}
::option[VOO]{value=VOO}
::option[SPY]{value=SPY}
::option[SPYM]{value=SPYM}
:::

:::select[Watchlist tickers]{input=watched multiple size=3}
::option[VOO]{value=VOO}
::option[SPY]{value=SPY}
::option[SPYM]{value=SPYM}
:::

**:value[title]** · :value[len(watched)] selected · Benchmark **:value[benchmark]**
