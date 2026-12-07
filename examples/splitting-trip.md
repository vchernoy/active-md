# Splitting a trip

Plan a short trip with friends. Travel is charged per person; the room rate is
per room per night, with two people to a room. Change the travel choice or the
room rate and see what each person pays.

```calc
input people = 4 in 1..20
input nights = 3 in 1..30
input price = 5200 in 0..100000   // per room per night
input travel = 0 in 0..2000     // per person
rooms = ceil(people / 2)
lodging = price * nights * rooms
total = lodging + travel * people
share = total / people
```

| Trip | |
|---|---|
| People | :slider[People]{input=people step=1} |
| Nights | :edit[Nights]{input=nights step=1} |
| Room price | \$:edit[Room price]{input=price step=100 format=int} |
| Rooms (2 per room) | :value[rooms] |
| Lodging | \$:value[lodging]{format=int} |
| Trip total | \$:value[total]{format=int} |
| **Each pays** | **\$:value[share]{format=fixed:2}** |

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
accepted. Calc defines the default choices (Already there and Guesthouse), not
the first option in each list.

Try Flight and Hotel: for four people and three nights the trip costs $56,000,
or $14,000 each. A host's Reset inputs action restores the defaults; changing
controls never rewrites the Markdown source.

:::details[The formula]
$$\text{share} = \dfrac{ \${{price|int}} \times {{nights}} \times {{rooms}} }{ {{people}} } + \${{travel}} = \${{share|fixed:2}}$$
:::
