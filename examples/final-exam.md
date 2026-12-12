# What do I need on the final?

Four quiz scores and a final exam make up a course grade. The quizzes are one array, so their
average, best and worst scores, and how many passed, each take one call.

```calc
input q1 = 82 in 0..100
input q2 = 74 in 0..100
input q3 = 91 in 0..100
input q4 = 63 in 0..100
input weight = 40 in 10..90   // % of the grade that comes from the final
input target = 80 in 0..100   // the course grade you want
input pass = 70 in 0..100     // a passing quiz score

quizzes = [q1, q2, q3, q4]
average = mean(quizzes)
passed = len(for q in quizzes if q >= pass then q)
dropped = (sum(quizzes) - min(quizzes)) / (len(quizzes) - 1)   // the lowest quiz dropped

fn needed(quizAverage) (target - quizAverage * (1 - weight / 100)) / (weight / 100)
need = needed(average)
needDropped = needed(dropped)
```

Quiz scores:

- Quiz 1: :slider[Quiz 1]{input=q1 step=1}
- Quiz 2: :slider[Quiz 2]{input=q2 step=1}
- Quiz 3: :slider[Quiz 3]{input=q3 step=1}
- Quiz 4: :slider[Quiz 4]{input=q4 step=1}

The final is :edit[Final exam weight, %]{input=weight step=5}% of the grade, and you want
:edit[Target grade]{input=target step=1} overall.

- Quiz average: **:value[average]{format=fixed:1}**, from :value[min(quizzes)] to :value[max(quizzes)].
- :value[passed] of :value[len(quizzes)] quizzes reach :edit[Passing score]{input=pass step=1}.

:::bars[Quiz scores]{format=fixed:0 max=100}
::bar[Quiz 1]{value=q1}
::bar[Quiz 2]{value=q2}
::bar[Quiz 3]{value=q3}
::bar[Quiz 4]{value=q4}
::bar[Average]{value=average color=3}
:::

::::when[need > 100]
:::warning[Out of reach]
Even 100 on the final gives :value[average * (1 - weight / 100) + weight]{format=fixed:1}, short of :value[target].
:::
::::

::::when[need <= 0]
You already have :value[target] whatever the final brings.
::::

::::when[need > 0 and need <= 100]
You need **:value[need]{format=fixed:1}** on the final.
::::

If the lowest quiz is dropped, the quiz average is :value[dropped]{format=fixed:1}.

::::when[needDropped > 100]
Even then, 100 on the final isn't enough.
::::

::::when[needDropped <= 100]
Then you would need :value[max(needDropped, 0)]{format=fixed:1} on the final.
::::

:::tip[How it works]
`quizzes = [q1, q2, q3, q4]` is an array. `mean`, `min`, `max`, `sum` and `len` turn it into one
number. `for q in quizzes if q >= pass then q` keeps the passing scores, and `len` counts them. A whole
array can't be shown or used in arithmetic: read a number from it first.
:::
