# Compare two investment plans

Save the current assumptions as a baseline. Then change the annual return or time horizon to see what moves the result. Both plans start with the same lump sum and compound annually.

```calc
input principal = 10000 in 1..1000000
input rate = 5 in -10..15
input years = 10 in 1..40
input baseline = {rate: 5, years: 10} in {rate: -10..15, years: 1..40}
fn growth(plan) principal * (1 + plan.rate / 100) ^ plan.years
saved = growth(baseline)
current = growth({rate: rate, years: years})
gap = current - saved
```

::edit[Starting amount for both plans]{input=principal prefix="$"}

::slider[Annual return, %]{input=rate step=0.5}

::slider[Years]{input=years step=1}

::button[Save as baseline]{apply="{baseline: {rate: rate, years: years}}"}

::button[Restore baseline]{apply="{rate: baseline.rate, years: baseline.years}"}

| Plan | Rate % | Years | Ending USD |
| --- | ---: | ---: | ---: |
| Baseline | :value[baseline.rate] | :value[baseline.years] | :value[saved]{format=fixed:2} |
| Current | :value[rate] | :value[years] | :value[current]{format=fixed:2} |

**Current minus baseline, USD** — :value[gap]{format=fixed:2}

These hypothetical returns exclude fees, taxes and inflation.
