# What an appliance costs to run

Pick an appliance, or enter its power, then the hours of use and the price of electricity.

```calc
input appliance = 1 in 0..5
input custom = 1000 in 1..10000    // W
input hours = 1.5 in 0..24         // per day
input price = 0.30 in 0..2         // $ per kWh
kettle = 2000
heater = 1500
fridge = 150
laptop = 50
bulb = 8
watts = if(appliance == 1, kettle, appliance == 2, heater, appliance == 3, fridge, appliance == 4, laptop, appliance == 5, bulb, custom)
kwhDay = watts * hours / 1000
perMonth = kwhDay * 30 * price
perYear = kwhDay * 365 * price
fn yearlyCost(w) { w * hours * 365 / 1000 * price }   // $ a year for w watts at these hours
```

:::select[Appliance]{input=appliance}
::option[Kettle ({{kettle}} W)]{value=1}
::option[Space heater ({{heater}} W)]{value=2}
::option[Fridge, while running ({{fridge}} W)]{value=3}
::option[Laptop ({{laptop}} W)]{value=4}
::option[LED bulb ({{bulb}} W)]{value=5}
::option[Something else]{value=0}
:::

:::when[appliance == 0]
Power :edit[Power in watts]{input=custom step=1 format=int} W.
:::

Used :edit[Hours per day]{input=hours step=0.5} hours a day, at \$:edit[Price per kWh]{input=price step=0.01} per kWh.

| | Energy | Cost |
|---|---|---|
| Per day | :value[kwhDay]{format=fixed:2} kWh | \$:value[kwhDay * price]{format=fixed:2} |
| Per month | :value[kwhDay * 30]{format=fixed:1} kWh | \$:value[perMonth]{format=fixed:2} |
| Per year | :value[kwhDay * 365]{format=int} kWh | **\$:value[perYear]{format=fixed:0}** |

:::bars[Cost per year at these hours and this price, \$]{format=fixed:0}
::bar[Kettle]{value="yearlyCost(kettle)"}
::bar[Space heater]{value="yearlyCost(heater)"}
::bar[Fridge]{value="yearlyCost(fridge)"}
::bar[Laptop]{value="yearlyCost(laptop)"}
::bar[LED bulb]{value="yearlyCost(bulb)"}
:::

A fridge's compressor runs only part of the time: about 8 hours a day is typical.
