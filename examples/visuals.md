# Visuals

Number lines, meters, grids, shapes and tone. Change the inputs and every visual follows.

```calc
input guess = 0.4 in 0..1
input rain = 30 in 0..100
input wall = 3 in 0.5..20
input ground = 4 in 0.5..20
target = 3/8
off = abs(guess - target)
score = 1 - off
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

::rect[Floor]{width=ground height=wall labels="w, h"}

::circle[Turning circle]{r=ground}
