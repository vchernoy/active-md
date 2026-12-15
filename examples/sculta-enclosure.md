# Will the battery fit?

Choose the battery and case dimensions. The blue case has an open top. Lower the battery into it, or lift it to inspect the cavity.

```calc
input caseLength = 72 in 50..100
input caseWidth = 38 in 26..55
input wall = 3 in 2..6
input batteryLength = 56 in 38..76
input batteryWidth = 26 in 18..42
input lift = 12 in 0..27
input showModel = 0 in 0..1
insideLength = caseLength - 2 * wall
insideWidth = caseWidth - 2 * wall
lengthGap = insideLength - batteryLength
widthGap = insideWidth - batteryWidth
fits = lengthGap >= 0 and widthGap >= 0
batteryZ = if(fits, wall + lift, max(18, wall + lift))
batteryRed = if(fits, 0.21, 0.79)
batteryGreen = if(fits, 0.57, 0.40)
```

:slider[Case length (mm)]{input=caseLength step=1}

:slider[Case width (mm)]{input=caseWidth step=1}

:slider[Wall thickness (mm)]{input=wall step=1}

:slider[Battery length (mm)]{input=batteryLength step=1}

:slider[Battery width (mm)]{input=batteryWidth step=1}

Inside the case: **:value[insideLength] × :value[insideWidth] mm**. Total room left along the length and width: **:value[lengthGap] mm and :value[widthGap] mm**.

:::when[fits]
The battery fits across the opening. A zero gap leaves no clearance for manufacturing variation.
:::

:::when[not fits]
The battery is too large for the opening. The model holds it above the rim.
:::

:::radio[Show the 3D model?]{input=showModel}
::option[Hide]{value=0}
::option[Show]{value=1}
:::

:::when[showModel]
:slider[Lift above the base (mm)]{input=lift step=1}

Drag to rotate the model or scroll to zoom.

```sculta
shell = box({{caseLength}}, {{caseWidth}}, 16, z0=0)
  | cut(box({{insideLength}}, {{insideWidth}}, 18, z0={{wall}}))
  | color(0.2, 0.42, 0.60)
battery = box({{batteryLength}}, {{batteryWidth}}, 9, z0={{batteryZ}})
  | color({{batteryRed}}, {{batteryGreen}}, 0.35)
```
:::
