
## Splitting a trip

```calc
input people = 4 in 1..20
input nights = 3 in 1..30
input price = 5200 in 0..100000   // per room per night
input travel = 0 in 0..2000     // per person
rooms = ceil(people / 2)
total = price * nights * rooms + travel * people
share = round(total / people)
```

| Trip | |
|---|---|
| People | :slider[People]{input=people step=1} |
| Nights | :edit[Nights]{input=nights step=1} |
| Room price | :edit[Room price]{input=price step=100 format=int} |
| Rooms (2 per room) | :value[rooms] |
| **Each pays** | **:value[share]{format=fixed:2}** |

:::radio[Travel per person]{input=travel}
::option[Already there — ${{value}}]{value=0}
::option[Train — ${{value}}]{value=800}
::option[Flight — ${{value}}]{value=2000}
:::

:::select[Room rate per night]{input=price}
::option[Hostel — ${{value}}]{value=3500}
::option[Guesthouse — ${{value}}]{value=5200}
::option[Hotel — ${{value}}]{value=8000}
:::

The room-rate menu and number field stay synchronized; only listed prices are
accepted. Calc defines the default choices, not the first option in each list.

:::details[The formula]
$$\text{share} = \dfrac{ \${{price|int}} \times {{nights}} \times {{rooms}} }{ {{people}} } + \${{travel}} = \${{share|fixed:2}}$$
:::
