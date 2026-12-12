# Compound interest

How much does a deposit grow? Change the numbers; everything below updates.

```calc
starting_deposit = 10000
max_deposit = starting_deposit*1000
input principal = starting_deposit in 0..max_deposit
input rate = 8 in 0..30          // % per year
input years = 10 in 1..50
growth = (1 + rate / 100) ^ years
final = principal * growth
earned = final - principal
```

Deposit :edit[Deposit]{input=principal step=1000 format=int}, 
at :slider[Rate (%/year)]{input=rate step=0.5 output=none} :value[rate]{format=pct:2} per year
for :edit[Term (years)]{input=years step=1} years.

After :value[years] years you have **\$:value[final]{format=fixed:2}**,
of which \$:value[earned]{format=fixed:2} is interest (:value[growth - 1]{format=percent:1} growth).

::::when[final > 0]
:::pie[Deposit and interest after :value[years] years]{labels=both share=percent:1 format=fixed:2}
::slice[Original deposit]{value=principal}
::slice[Earned interest]{value=earned color=3}
:::
::::

$$
\begin{aligned}
P_n 
  &= P_0 \cdot \left(1 + \frac{r}{100}\right)^{n} \\
  &= \${{principal | int}} \cdot \left(1 + \frac{ {{rate}} }{100}\right)^{ {{years}} } \\
  &= \${{principal | int}} \cdot {{1 + rate/100}}^{ {{years}} } \\
  &\approx \${{final | fixed:2}}
\end{aligned}
$$

:::tip[How it works]
The `calc` block defines inputs and formulas; readers don't see it.
`:edit[Name]{input=name}` shows a control named for screen readers, `:value[expr]` shows a result, and
`{{expr}}` puts a value into a formula. A definition without `input`, such as
`starting_deposit`, is a constant: here it is the deposit's default,
:value[starting_deposit]{format=fixed:2}, and $P_0 = {{starting_deposit | fixed:2}}$ in math.
:::
