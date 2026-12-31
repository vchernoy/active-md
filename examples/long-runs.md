# How fast are my long runs?

Choose what counts as a long run. The page averages the pace of those runs only.

```calc
input least = 8 in 0..15
runs = [
  { week: 1, km: 5, min: 31 }, { week: 1, km: 9, min: 58 },
  { week: 2, km: 5, min: 30 }, { week: 2, km: 6, min: 37 },
  { week: 3, km: 5, min: 29 }, { week: 3, km: 10, min: 62 },
  { week: 4, km: 8, min: 49 }, { week: 4, km: 12, min: 75 },
]
fn average(xs) if len(xs) == 0 then none else mean(xs)   // no runs, no average
// min is a built-in, so the pattern renames that field to m.
long = for { week, km, min: m } in runs if km >= least then { week: week, pace: m / km }
pace = average(for r in long do r.pace)
weeks = for w in range(1, 4) do { week: w, pace: average(for r in long if r.week == w then r.pace) }
```

A long run is at least :slider[Shortest long run in km]{input=least step=1} km.

Average pace: **:value[pace]{format=fixed:2 suffix=" min/km"}** (runs counted: :value[len(long)]).

:::when[isNone(pace)]
No run is that long, so there is no average. The dash means no data, not 0.
:::

:::table[Week by week]{rows=weeks limit=4}
::col[Week]{value=row.week}
::col[Pace]{value=row.pace format=fixed:2 suffix=" min/km"}
:::

:::line[Pace of long runs, min/km]{rows=weeks limit=4 x=row.week xlabel=Week format=fixed:1}
::series[Pace]{value=row.pace}
:::

A week without a long run shows a dash in the table and a gap in the chart.
