# Running pace

Turn a race result into a pace, then see what the same pace means over other distances.

```calc
input km = 10 in 0.1..100
input hours = 0 in 0..10
input minutes = 52 in 0..59
input seconds = 30 in 0..59
time = max(hours * 3600 + minutes * 60 + seconds, 1)   // s, at least 1 so nothing divides by zero
pace = time / km                               // s per km
paceMin = floor(pace / 60)
paceSec = floor(pace % 60)
speed = km / (time / 3600)                     // km/h
half = 21.0975 * pace                          // s
marathon = 42.195 * pace                       // s
```

Distance :edit[Distance in km]{input=km} km in :edit[Hours]{input=hours step=1} h :edit[Minutes]{input=minutes step=1} min :edit[Seconds]{input=seconds step=1} s.

**Pace: :value[paceMin] min :value[paceSec]{format=int} s per km**, or :value[speed]{format=fixed:1} km/h.

$$ \text{pace} = \frac{t}{d} = \frac{ {{time}}\,\text{s} }{ {{km}}\,\text{km} } \approx {{pace | fixed:0}}\,\text{s/km} $$

## At the same pace

| Distance | Time |
|---|---|
| 5 km | :value[floor(5 * pace / 60)] min :value[floor(5 * pace % 60)] s |
| 10 km | :value[floor(10 * pace / 60)] min :value[floor(10 * pace % 60)] s |
| Half marathon | :value[floor(half / 3600)] h :value[floor(half % 3600 / 60)] min |
| Marathon | **:value[floor(marathon / 3600)] h :value[floor(marathon % 3600 / 60)] min** |

:::bars[Minutes at this pace]{format=fixed:1}
::bar[5 km]{value="5 * pace / 60"}
::bar[10 km]{value="10 * pace / 60"}
::bar[Half marathon]{value="half / 60"}
::bar[Marathon]{value="marathon / 60" color=3}
:::

::::when[km < 42.195]
:::note[Real races are slower]
Holding one pace for longer gets harder. A common rule of thumb (Riegel's) predicts a time
$t_2 = t_1 \cdot (d_2 / d_1)^{1.06}$: for a marathon that is about
**:value[floor(time * (42.195 / km) ^ 1.06 / 3600)] h :value[floor(time * (42.195 / km) ^ 1.06 % 3600 / 60)] min**.
:::
::::
