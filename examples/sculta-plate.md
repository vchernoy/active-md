# Design a mounting plate

Adjust the dimensions and see how much material is left between each hole and the end of the plate.

```calc
input length = 80 in 40..160
input width = 40 in 24..100
input thickness = 6 in 2..20
input holeDiameter = 8 in 4..16
input showModel = 0 in 0..1
holeOffset = length / 4
leftHole = -holeOffset
holeRadius = holeDiameter / 2
cutDepth = thickness * 2
edge = length / 2 - holeOffset - holeDiameter / 2
```

:slider[Length (mm)]{input=length step=1}

:slider[Width (mm)]{input=width step=1}

:slider[Thickness (mm)]{input=thickness step=1}

:slider[Hole diameter (mm)]{input=holeDiameter step=1}

Material from each hole to the end: **:value[edge]{format=fixed:1} mm**.

:::radio[Show the 3D model?]{input=showModel}
::option[Hide]{value=0}
::option[Show]{value=1}
:::

:::when[showModel]
Drag to rotate the plate or scroll to zoom.

```sculta
plate = box({{length}}, {{width}}, {{thickness}})
  | cut(cyl({{holeRadius}}, {{cutDepth}}), at=[({{leftHole}},0,0),({{holeOffset}},0,0)])
  | color(0.2, 0.47, 0.6)
```
:::
