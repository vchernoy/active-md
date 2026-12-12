# Extras for an order

Pick the extras for a parcel. The checkbox group is bound to one calc input whose value is the list of the chosen prices, kept sorted with no repeats, so the formulas below work with whatever is picked.

```calc
insurance = 6
tracking = 3
gift = 4
express = 12
input extras = [insurance, tracking] in 0..50
input parcels = 1 in 1..20
base = 15
perParcel = base + sum(extras)
total = parcels * perParcel
count = len(extras)
insured = sum(for x in extras do x == insurance)
priciest = if count > 0 then max(extras) else 0
```

:::checkbox[Extras for each parcel]{input=extras}
::option[Insurance (+{{value}})]{value=insurance}
::option[Tracking (+{{value}})]{value=tracking}
::option[Gift wrap (+{{value}})]{value=gift}
::option[Express delivery (+{{value}})]{value=express}
:::

::edit[Parcels]{input=parcels}

Each parcel costs **:value[perParcel]** with :value[count] extras, so the order costs **:value[total]**.

:::when[insured]
Every parcel is insured.
:::

:::when[not insured]
The parcels are not insured.
:::

:::when[count > 0]
The most expensive extra adds :value[priciest] to each parcel.
:::

$$
\text{total} = {{parcels}} \times ({{base}} + {{sum(extras)}}) = {{total}}
$$
