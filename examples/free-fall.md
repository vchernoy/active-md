# Dropping a stone

How long does a stone take to fall, and how fast does it land? (No air resistance.)

```calc
input h = 20 in 1..1000      // m
customPlace = 0
earthPlace = 1
moonPlace = 2
marsPlace = 3
jupiterPlace = 4
input planet = earthPlace in customPlace..jupiterPlace
input custom = 9.81 in 1..30 // m/s²
earth = 9.81
moon = 1.62
mars = 3.71
jupiter = 24.79
g = if(planet == earthPlace, earth, planet == moonPlace, moon, planet == marsPlace, mars, planet == jupiterPlace, jupiter, custom)
fn fallTime(gravity) { sqrt(2 * h / gravity) }   // s, from height h
t = fallTime(g)
v = g * t                    // m/s
kmh = v * 3.6
```

Height :slider[Height in meters]{input=h output=none} :value[h] m

:::radio[Where]{input=planet}
::option[Earth ({{earth}} m/s²)]{value=earthPlace}
::option[Moon ({{moon}} m/s²)]{value=moonPlace}
::option[Mars ({{mars}} m/s²)]{value=marsPlace}
::option[Jupiter ({{jupiter}} m/s²)]{value=jupiterPlace}
::option[Somewhere else]{value=customPlace}
:::

:::when[planet == customPlace]
Gravity :edit[Gravity in m/s²]{input=custom step=0.01} m/s².
:::

The stone falls for **:value[t]{format=fixed:2} s** and hits the ground at :value[v]{format=fixed:1} m/s (:value[kmh]{format=int} km/h).

$$ h = \frac{g \cdot t^2}{2} \;\Rightarrow\; t = \sqrt{\frac{2h}{g}} = \sqrt{\frac{2 \cdot {{h}} \,\text{m}}{ {{g}} \,\text{m/s²}}} \approx {{t | fixed:2}}\,\text{s} $$

$$ v = g \cdot t \approx {{v | fixed:1}}\,\text{m/s} $$

:::bars[Fall time from this height, in seconds]{format=fixed:2}
::bar[Earth]{value="fallTime(earth)"}
::bar[Moon]{value="fallTime(moon)" color=4}
::bar[Mars]{value="fallTime(mars)" color=2}
::bar[Jupiter]{value="fallTime(jupiter)" color=6}
:::

:::tip[Why the Moon is so slow]
Time grows with $1/\sqrt{g}$: the Moon's gravity is about a sixth of Earth's, so a fall takes about
$\sqrt{6} \approx 2.5$ times longer.
:::
