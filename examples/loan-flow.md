# Loan decision flow

A decision tree: change the applicant's numbers and the path they take lights up.

```calc
input score = 640 in 300..850
input income = 4000 in 0..20000
good_score = score > 700
enough_income = income >= 3000
approved = good_score and enough_income
```

Credit score :edit[Credit score]{input=score step=10}, monthly income :edit[Monthly income]{input=income step=100 format=int}.

The rule: approve a score above 700 with an income of at least \$3,000 (now :value[score] and \$:value[income]{format=int}).

:::flow[Loan decision]{direction=down}
::node[Apply]{id=apply shape=round}
::node[Credit score {{score}} > 700?]{id=check shape=diamond}
::node[Income {{income | fixed:0}} ≥ 3,000?]{id=income shape=diamond active=good_score}
::node[Approved]{id=yes shape=round active=approved}
::node[Rejected]{id=no shape=round active="not approved"}
::edge{from=apply to=check}
::edge[yes]{from=check to=income active=good_score}
::edge[no]{from=check to=no active="not good_score"}
::edge[yes]{from=income to=yes active=approved}
::edge[no]{from=income to=no active="good_score and not enough_income"}
:::

A flow can also run left to right, and loop back. Here a failed check sends the applicant back to fix the form:

:::flow[Application form]{direction=right}
::node[Fill in the form]{id=fill shape=round}
::node[Complete?]{id=check shape=diamond}
::node[Submit]{id=submit}
::node[Done]{id=done shape=round}
::edge{from=fill to=check}
::edge[yes]{from=check to=submit}
::edge[no]{from=check to=fill}
::edge{from=submit to=done}
:::
