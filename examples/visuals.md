# Visuals

Number lines, meters, grids, shapes and tone (good and bad values). Change the inputs and every visual follows.

```calc
input guess = 0.4 in 0..1
input rain = 30 in 0..100
input wall = 3 in 0.5..20
input ground = 4 in 0.5..20
target = 3/8
off = abs(guess - target)
score = 1 - off
ladderAngle = deg(atan2(wall, ground))   // where the ladder meets the ground
```

## Where is 3/8?

Your guess: :slider[Guess]{input=guess step=0.005 format=fixed:3}

:::numberline[Fractions between 0 and 1]{min=0 max=1 ticks=0.125 format=fixed:3}
::point[Your guess]{value=guess}
::point[3/8]{value=target color=3}
::range[Off by]{from="min(guess, target)" to="max(guess, target)"}
:::

You are off by :value[off]{format=fixed:3 good="off < 0.03" bad="off > 0.15"}.

::meter[Closeness]{value=score low=0.85 high=0.97 optimum=1 format=percent}

## Chance of rain

Chance: :edit[Chance of rain]{input=rain step=5} %

::grid[Days like this with rain]{total=100 filled=rain color=5}

## A ladder

Wall :edit[Wall height]{input=wall step=0.5}, ground :edit[Ground distance]{input=ground step=0.5}.

::triangle[Ladder against a wall]{a=ground b=wall labels="ground, wall, ladder" format=fixed:2}

The ladder meets the ground at **:value[ladderAngle]{format=fixed:1 good="ladderAngle >= 70 and ladderAngle <= 80" bad="ladderAngle < 65 or ladderAngle > 85"}°**.

::meter[Ladder angle in degrees]{value=ladderAngle min=0 max=90 low=70 high=80 optimum=75 format=fixed:0}

::::when[ladderAngle < 70]
:::warning[Too shallow]
The foot can slide out. A common rule is one step out for every four up: the foot about
:value[wall / 4]{format=fixed:2} from the wall, which is about 76°.
:::
::::

::::when[ladderAngle > 80]
:::warning[Too steep]
The ladder can tip backwards. Move the foot out to about :value[wall / 4]{format=fixed:2}, a quarter of the height.
:::
::::

::::when[ladderAngle >= 70 and ladderAngle <= 80]
:::tip[A safe angle]
This is close to the one-in-four rule, about 76°.
:::
::::

::rect[Floor]{width=ground height=wall labels="w, h"}

::circle[Turning circle]{r=ground}
