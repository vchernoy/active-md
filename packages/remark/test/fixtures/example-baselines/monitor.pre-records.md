# Which monitor, which cable?

Pick a monitor. See how sharp it is, how big it is, and how much data it needs. Then check which
DisplayPort link can carry it.

```calc
FHD_1920_1080 = 1
QHD_2560_1440 = 2
UHD_4K_3840_2160 = 3 
Resolution_5K_5120_2880 = 4
Resolution_6K_6016_3384 = 5
Resolution_8K_7680_4320 = 6
Ultrawide_3440_1440 = 7
Ultrawide_5K2K_5120_2160 = 8
SuperUltrawide_5120_1440 = 9

input preset = 3 in 1..9
input diagonal = 27 in 10..65
input refresh = 60 in 24..500
input depth = 8 in 8..10
input crisp = 200 in 100..400
width = if(
    preset == FHD_1920_1080, 1920, 
    preset == QHD_2560_1440, 2560, 
    preset == UHD_4K_3840_2160, 3840, 
    preset == Resolution_5K_5120_2880, 5120, 
    preset == Resolution_6K_6016_3384, 6016, 
    preset == Resolution_8K_7680_4320, 7680, 
    preset == Ultrawide_3440_1440, 3440, 
    preset == Ultrawide_5K2K_5120_2160, 5120, 5120
)
height = if(
    preset == FHD_1920_1080, 1080, 
    preset == QHD_2560_1440, 1440, 
    preset == UHD_4K_3840_2160, 2160, 
    preset == Resolution_5K_5120_2880, 2880, 
    preset == Resolution_6K_6016_3384, 3384, 
    preset == Resolution_8K_7680_4320, 4320, 
    preset == Ultrawide_3440_1440, 1440, 
    preset == Ultrawide_5K2K_5120_2160, 2160, 1440
)
pixelsDiagonal = sqrt(width^2 + height^2)
ppi = pixelsDiagonal / diagonal
pitch = 25.4 / ppi
panelWidth = diagonal * width / pixelsDiagonal * 2.54
panelHeight = diagonal * height / pixelsDiagonal * 2.54
megapixels = width * height / 1000000
gbps = width * height * refresh * depth * 3 / 1000000000
needed = gbps * 1.2   // about 20% extra for blanking and link overhead
hbr2 = 17.28
hbr3 = 25.92
uhbr10 = 38.69
uhbr20 = 77.37
```

## The monitor

:::select[Resolution]{input=preset}
::option[Full HD — 1920 × 1080 (16:9)]{value=FHD_1920_1080}
::option[QHD — 2560 × 1440 (16:9)]{value=QHD_2560_1440}
::option[4K UHD — 3840 × 2160 (16:9)]{value=UHD_4K_3840_2160}
::option[5K — 5120 × 2880 (16:9)]{value=Resolution_5K_5120_2880}
::option[6K — 6016 × 3384 (16:9)]{value=Resolution_6K_6016_3384}
::option[8K — 7680 × 4320 (16:9)]{value=Resolution_8K_7680_4320}
::option[Ultrawide — 3440 × 1440 (43:18)]{value=Ultrawide_3440_1440}
::option[Ultrawide 5K2K — 5120 × 2160 (21:9)]{value=Ultrawide_5K2K_5120_2160}
::option[Super ultrawide — 5120 × 1440 (32:9)]{value=SuperUltrawide_5120_1440}
:::

Diagonal in inches :slider{input=diagonal output=none step=0.5}  :edit{input=diagonal}

:::select[Refresh rate]{input=refresh}
::option[{{value}} Hz]{value=60}
::option[{{value}} Hz]{value=120}
::option[{{value}} Hz]{value=144}
::option[{{value}} Hz]{value=165}
::option[{{value}} Hz]{value=240}
::option[{{value}} Hz]{value=360}
:::

:::radio[Color depth]{input=depth}
::option[8 bits per color]{value=8}
::option[10 bits per color (HDR)]{value=10}
:::

## How sharp, how big

| Measure | Value |
|---|---|
| Pixels | :value[width]{format=int} × :value[height]{format=int} (:value[megapixels]{format=fixed:1} megapixels) |
| Pixel density | **:value[ppi]{format=fixed:0} PPI** |
| Pixel size | :value[pitch]{format=fixed:3} mm |
| Screen area | :value[panelWidth]{format=fixed:1} × :value[panelHeight]{format=fixed:1} cm |

::rect[Screen shape]{width=panelWidth height=panelHeight labels="width, height" format=fixed:1}

Call a desk screen crisp from :edit[Crisp from PPI]{input=crisp step=10} PPI (a 27-inch 5K screen has about 218).

:::when[ppi >= crisp]
**Crisp:** at desk distance you will not see single pixels.
:::

:::when[ppi < crisp and ppi >= 140]
**Sharp:** good for text, though not as crisp as a 5K screen of the same size.
:::

:::when[ppi < crisp and ppi < 140]
**Coarse:** at desk distance you may see pixels and fuzzy text. Try a smaller size or more pixels.
:::

## How much data

Every second the computer sends :value[width * height * refresh / 1000000]{format=fixed:0} million pixels,
:value[depth * 3] bits each: **:value[gbps]{format=fixed:1} Gbit/s**. With about 20% extra for
the link, that is about **:value[needed]{format=fixed:1} Gbit/s**.

:::bars[Gbit/s: what this monitor needs, and what each DisplayPort link carries]{format=fixed:1}
::bar[This monitor]{value=needed color=3}
::bar[DP 1.2 (HBR2)]{value=hbr2}
::bar[DP 1.4 (HBR3)]{value=hbr3}
::bar[DP 2.1 (UHBR10)]{value=uhbr10}
::bar[DP 2.1 (UHBR20)]{value=uhbr20}
:::

:::when[needed <= hbr2]
**DisplayPort 1.2 is enough.** Almost any modern cable and port will do.
:::

:::when[needed > hbr2 and needed <= hbr3]
**You need DisplayPort 1.4** (HBR3), or HDMI 2.1.
:::

:::when[needed > hbr3 and needed <= uhbr10]
**You need DisplayPort 2.1** at UHBR10 or faster, or DSC compression on DisplayPort 1.4.
:::

:::when[needed > uhbr10 and needed <= uhbr20]
**You need DisplayPort 2.1 at UHBR20**, or DSC compression on a slower link. Both the monitor and
the graphics card must support it.
:::

:::when[needed > uhbr20]
**Beyond even the fastest DisplayPort link.** It works only with DSC compression; or lower the
refresh rate or color depth.
:::

These are estimates with four DisplayPort lanes and full RGB color. Real timings, USB-C docks that
use only two lanes, and compression change the result; check the exact mode in your monitor's and
graphics card's specifications.
