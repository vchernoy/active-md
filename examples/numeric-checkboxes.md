# Bike rental with independent checkboxes

A bike costs 20 USD per day. Members save 5 USD per day on the bike. A basket and a lock each cost 2 USD per day, even for members.

```calc
input days = 2 in 1..7
input member = 0 in 0..1
input basket = 1 in 0..1
input lock = 0 in 0..1
daily = 20 - 5 * member + 2 * basket + 2 * lock
total = days * daily
```

Days: :slider[Rental days]{input=days step=1}

:checkbox[Apply member discount]{input=member}

:::checkboxes[Rental extras]
::checkbox[Add a basket]{input=basket}
::checkbox[Add a lock]{input=lock}
:::

**Total: :value[total] USD** at :value[daily] USD per day.

Try adding the lock while keeping the basket. Both extras count, even though they cost the same.
