# Delivery choice as a select list

```calc
Standard = 10
Express = 25
Pickup = 0

input delivery = 10 in 0..25
total = 100 + delivery
```

:::select[Delivery]{input=delivery}
::option[Standard - \${{value}}]{value=Standard}
::option[Express - \${{value}}]{value=Express}
::option[Pickup - \${{value}}]{value=Pickup}
:::

Total: \$**:value[total]**.

The same binding can also be edited numerically: :edit[Delivery cost]{input=delivery}.

Only the listed values are accepted while this document is mounted.
