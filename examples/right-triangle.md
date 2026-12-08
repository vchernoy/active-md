# Right triangle

Give the two short sides; the rest follows from Pythagoras and a little trigonometry.

```calc
input a = 3 in 0.1..1000
input b = 4 in 0.1..1000
c = sqrt(a ^ 2 + b ^ 2)
area = a * b / 2
perimeter = a + b + c
alpha = deg(atan2(a, b))   // the angle opposite a, in degrees
beta = 90 - alpha          // the angle opposite b
```

Sides :slider[Side a]{input=a step=0.1 output=none} :edit{input=a step=0.1}

and :slider[Side b]{input=b step=0.1 output=none} :edit{input=b step=0.1}

::triangle[The triangle, to scale]{a=a b=b labels="a, b, c" format=fixed:2}

- Hypotenuse: **:value[c]{format=fixed:3}**
- Area: :value[area]{format=fixed:2}
- Perimeter: :value[perimeter]{format=fixed:2}

$$ c = \sqrt{a^2 + b^2} = \sqrt{ {{a}}^2 + {{b}}^2 } = \sqrt{ {{a^2 + b^2}} } \approx {{c | fixed:3}} $$

:::when[min(alpha, beta) > 0.05]
Angles: :value[alpha]{format=fixed:1}° opposite *a*, :value[beta]{format=fixed:1}° opposite *b*, and 90°.

$$ \alpha = \arctan\frac{a}{b} = \arctan\frac{ {{a}} }{ {{b}} } \approx {{alpha | fixed:1}}^\circ $$
:::

:::when[min(alpha, beta) <= 0.05]
Angles: :value[alpha]{format=fixed:3}° opposite *a*, :value[beta]{format=fixed:3}° opposite *b*, and 90°.

$$ \alpha = \arctan\frac{a}{b} = \arctan\frac{ {{a}} }{ {{b}} } \approx {{alpha | fixed:3}}^\circ $$
:::

:::when[abs(a - b) < 1e-9]
Equal sides: both acute angles are 45°.
:::

:::details[A classic]
3, 4, 5 is the smallest right triangle with whole-number sides. Try 5 and 12, or 8 and 15.
:::
