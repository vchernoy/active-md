# Dropping a stone

How long does a stone take to fall, and how fast does it land? (No air resistance.)

```calc
customPlace = 0
earthPlace = 1
moonPlace = 2
marsPlace = 3
jupiterPlace = 4
sunPlace = 5

earth = 9.81
moon = 1.62
mars = 3.71
jupiter = 24.79

solarGM = 132712440000       // km³/s², IAU nominal solar mass parameter
sunRadius = 695700           // km, nominal photospheric radius
sun = 1000 * solarGM / sunRadius^2  // m/s²

input h = 20 in 1..10000      // m
input planet = earthPlace in customPlace..sunPlace
input custom = 9.81 in 1..1000 // m/s²

g = if (planet == earthPlace, earth, planet == moonPlace, moon, planet == marsPlace, mars, planet == jupiterPlace, jupiter, planet == sunPlace, sun, custom)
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
::option[Sun ({{sun | fixed:1}} m/s²)]{value=sunPlace}
::option[Somewhere else]{value=customPlace}
:::

:::when[planet == customPlace]
Gravity :edit[Gravity in m/s²]{input=custom step=0.01} m/s².
:::

The stone falls for **:value[t]{format=fixed:2} s** and reaches the finish at :value[v]{format=fixed:1} m/s (:value[kmh]{format=int} km/h).

$$ h = \frac{g \cdot t^2}{2} \;\Rightarrow\; t = \sqrt{\frac{2h}{g}} = \sqrt{\frac{2 \cdot {{h}} \,\text{m}}{ {{g}} \,\text{m/s²}}} \approx {{t | fixed:2}}\,\text{s} $$

$$ v = g \cdot t \approx {{v | fixed:1}}\,\text{m/s} $$

:::bars[Fall time from this height, in seconds]{format=fixed:2}
::bar[Earth]{value="fallTime(earth)"}
::bar[Moon]{value="fallTime(moon)" color=4}
::bar[Mars]{value="fallTime(mars)" color=2}
::bar[Jupiter]{value="fallTime(jupiter)" color=6}
::bar[Sun]{value="fallTime(sun)" color=3}
:::

:::when[planet == sunPlace]
Solar gravity is about :value[sun]{format=fixed:1} m/s² at the photosphere (the Sun's visible surface).
Over a 10 km drop it changes by less than 0.003%, so constant gravity works well here.
This is a vacuum calculation: the Sun has no solid ground, and we ignore gas and heat.
:::

:::tip[Why the Moon is so slow]
Time grows with $1/\sqrt{g}$: the Moon's gravity is about a sixth of Earth's, so a fall takes about
$\sqrt{6} \approx 2.5$ times longer.
:::

## Falling toward a star or a black hole

The short-drop model above treats gravity as constant. For a long fall it changes with distance.
Here the stone starts **from rest** and falls straight inward. It reaches the surface of the Sun
or of an illustrative brown dwarf, white dwarf, or neutron star. For a nonrotating black hole,
it passes a chosen point **outside** the horizon.
We ignore air, stellar gas, spin, and tidal disruption.

```calc
sunBody = 0
neutronBody = 1
holeBody = 2
whiteBody = 3
brownBody = 4

input body = neutronBody in sunBody..brownBody
input startRatio = 10 in 1..1000000
input holeMass = 10 in 1..100*1000^3      // solar masses; zero has no horizon (#445)
input horizonRatio = 1.05 in 1.001..10    // final radius / Schwarzschild radius

c = 299792.458                            // km/s
neutronMass = 1.4                         // solar masses
neutronRadius = 12                        // km, illustrative
whiteMass = 0.6
whiteRadius = 8500
brownMass = 0.05                          // about 52 Jupiter masses
brownRadius = 70000                       // approximately Jupiter-sized

bodyMass = if body == sunBody then 1
  else if body == neutronBody then neutronMass
  else if body == whiteBody then whiteMass
  else if body == brownBody then brownMass
  else holeMass

schwarzschildRadius = 2 * solarGM * bodyMass / c^2

endRadius = if body == sunBody then sunRadius
  else if body == neutronBody then neutronRadius
  else if body == whiteBody then whiteRadius
  else if body == brownBody then brownRadius
  else horizonRatio * schwarzschildRadius

startRadius = startRatio * endRadius
compactness = schwarzschildRadius / endRadius

// Inverse-square Newtonian gravity and local Schwarzschild speed, as fractions of c.
newtonBeta = sqrt(compactness * (1 - 1 / startRatio))
relBeta = newtonBeta / sqrt(1 - compactness / startRatio)
// Deliberately invalid for long drops: use the stronger final Newtonian g all the way down.
constantBeta = sqrt(compactness * (startRatio - 1))
```

:::radio[Object]{input=body}
::option[Sun]{value=sunBody}
::option[Brown dwarf]{value=brownBody}
::option[White dwarf]{value=whiteBody}
::option[Neutron star]{value=neutronBody}
::option[Black hole]{value=holeBody}
:::

:::when[body == holeBody]
Black hole mass: :edit[Black hole mass in solar masses]{input=holeMass step=1 format=int} solar masses.

Measure the speed at :edit[Final radius in Schwarzschild radii]{input=horizonRatio step=0.001 format=fixed:3} × the Schwarzschild radius.

The event horizon is at **:value[schwarzschildRadius]{format=fixed:2} km** from the center.
:::

Start at :edit[Start radius divided by final radius]{input=startRatio step=0.01 format=fixed:3} × the final radius.

- Mass: :value[bodyMass] solar masses
- Start: :value[startRadius]{format=fixed:2} km 
- Finish: :value[endRadius]{format=fixed:2} km

Both distances are radii from the center. A ratio of 1 means no drop; use a value above 1 to start farther out.

**Final speed (general relativity): :value[c * relBeta]{format=fixed:1} km/s, or :value[relBeta]{format=percent:3} of light speed.**
This is what an observer hovering at the finish would measure as the stone passes.

| Comparison | Final speed | Fraction of light speed |
| --- | ---: | ---: |
| Newtonian gravity, weakening with distance | :value[c * newtonBeta]{format=fixed:1} km/s | :value[newtonBeta]{format=percent:3} |
| Constant-gravity shortcut (not valid for long falls) | :value[c * constantBeta]{format=fixed:1} km/s | :value[constantBeta]{format=percent:3} |

:::when[constantBeta > 1]
**The shortcut predicts faster than light.** It uses the strong gravity at the finish as if it
applied to the whole fall. That result is not a physical speed.
:::

### Which formula applies?

Let $r_0$ be the starting radius, $r$ the final radius, and $r_s=2GM/c^2$ the Schwarzschild radius.
Conservation of energy in Newtonian gravity gives $v_{\text{N}}^2/c^2 = r_s(1/r-1/r_0)$.
General relativity gives the local speed in the Schwarzschild spacetime:

$$\frac{v_{\text{local}}}{c} = \sqrt{\frac{r_s(1/r-1/r_0)}{1-r_s/r_0}}.$$

For $r > r_s$, this speed is below $c$. It approaches $c$ as you move the measurement point
closer to the horizon, but no observer can hover **at** the horizon. There is no local
measurement of a massive stone moving at light speed. This is not a speed inferred by a distant observer.

Sources: [Schwarzschild radial motion](https://sites.science.oregonstate.edu/physics/coursewikis/GGR/book/dfggr/oradial.html)
and [local observers](https://sites.science.oregonstate.edu/physics/coursewikis/GGR/book/ggr/schwobs.html),
[IAU solar constants](https://www.iau.org/static/resolutions/IAU2015_English.pdf#page=7),
and NASA's overviews of [white dwarfs](https://imagine.gsfc.nasa.gov/educators/lifecycles/LC_main3.html),
[brown dwarfs](https://www.nasa.gov/universe/trio-of-fast-spinning-brown-dwarfs-may-reveal-a-rotational-speed-limit/),
and [neutron stars](https://science.nasa.gov/universe/stories/quick-reads/whats-inside-a-dead-star/).
