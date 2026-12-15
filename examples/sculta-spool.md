# How much cable fits on a spool?

Set the spool size and cable thickness. The orange region shows the space occupied by full rows and layers of cable.

```calc
input rim = 90 in 60..120
input core = 36 in 24..48
input bed = 40 in 24..60
input cableDiameter = 4 in 2..6
input showModel = 0 in 0..1
layers = floor((rim - core) / (2 * cableDiameter))
turns = floor(bed / cableDiameter)
woundRadius = core / 2 + layers * cableDiameter
woundWidth = turns * cableDiameter
coreRadius = core / 2
rimRadius = rim / 2
topZ = bed / 2 + 2
bottomZ = -topZ
woundCut = woundWidth + 2
lengthMetres = pi * turns * layers * (core + layers * cableDiameter) / 1000
```

:slider[Rim diameter (mm)]{input=rim step=1}

:slider[Core diameter (mm)]{input=core step=1}

:slider[Width between rims (mm)]{input=bed step=1}

:slider[Cable diameter (mm)]{input=cableDiameter step=1}

**About :value[lengthMetres]{format=fixed:1} m** with :value[layers] full layers and :value[turns] turns per layer. This assumes even winding with no gaps. Each outer layer takes more cable per turn.

:::radio[Show the 3D model?]{input=showModel}
::option[Hide]{value=0}
::option[Show]{value=1}
:::

:::when[showModel]
Drag to rotate the model or scroll to zoom.

```sculta
drum = cyl({{coreRadius}}, {{bed}}, segs=48) | color(0.2, 0.42, 0.60)
top = cyl({{rimRadius}}, 4, segs=48) | move(0,0,{{topZ}}) | color(0.2, 0.42, 0.60)
bottom = cyl({{rimRadius}}, 4, segs=48) | move(0,0,{{bottomZ}}) | color(0.2, 0.42, 0.60)
cable = cyl({{woundRadius}}, {{woundWidth}}, segs=48)
  | cut(cyl({{coreRadius}}, {{woundCut}}, segs=48))
  | color(0.85, 0.55, 0.20)
```
:::
