# Pick a ticker and a label color

Each button replaces one input. The last button changes both together. Try selecting a ticker, then resetting the values.

```calc
VOO = "VOO"
SPY = "SPY"
SPYM = "SPYM"
tickers = [VOO, SPY, SPYM]
input fund = VOO in tickers

Black = {col: 0, name: "Black"}
Red = {col: 1, name: "Red"}
input color = Black in [Black, Red]
input ru = 0 in 0..1
label = if ru then (if color.col == 0 then "Чёрный" else "Красный") else color.name
```

**Ticker** — :value[fund]

::button[VOO]{apply="{fund: VOO}"}

::button[SPY]{apply="{fund: SPY}"}

::button[SPYM]{apply="{fund: SPYM}"}

:checkbox[Названия цветов на русском]{input=ru}

**Label color** — :value[label]

::button[Black]{apply="{color: Black}"}

::button[Red]{apply="{color: Red}"}

::button[Choose SPY and Red]{apply="{fund: SPY, color: Red}"}
