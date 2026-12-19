# Transform a point in the plane

Choose a transformation and move the point. Each output coordinate is the dot product of a matrix row with the original point.

```calc
input x = 3 in -10..10
input y = 2 in -10..10
input matrix = [[1, 0], [0, 1]] in array[2] of array[2] of number
point = [x, y]
entries = for vector in matrix do {left: vector[0], right: vector[1]}
fn dot(a, b) sum(for i in range(0, len(a) - 1) do a[i] * b[i])
result = for vector in matrix do dot(vector, point)
det = matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0]
```

::slider[Horizontal coordinate]{input=x step=1}

::slider[Vertical coordinate]{input=y step=1}

::button[Identity]{apply="{matrix: [[1, 0], [0, 1]]}"}

::button[Rotate 90° counterclockwise]{apply="{matrix: [[0, -1], [1, 0]]}"}

::button[Reflect across the x-axis]{apply="{matrix: [[1, 0], [0, -1]]}"}

::button[Project onto the x-axis]{apply="{matrix: [[1, 0], [0, 0]]}"}

:::table[Transformation matrix]{rows=entries limit=2}
::col[Column 1]{value=row.left}
::col[Column 2]{value=row.right}
:::

**Transformed point** — (:value[result[0]], :value[result[1]])

Determinant — :value[det]. Try projection. The entire plane collapses onto a line and the determinant drops to zero.
