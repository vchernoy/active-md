# Controls and directives: syntax reference

Every directive ActiveMD accepts, with each attribute's kind. [DESIGN.md](DESIGN.md) has the reasoning and the details; this page is the quick reference.

## Notation

| Kind | Meaning |
|---|---|
| `expr` | A **live** calc expression: recomputed when an input it depends on changes. |
| `constexpr` | A calc expression computed **once**, at render. It can't depend on an input, even through a definition. A plain number is a `constexpr` too. |
| `literal` | A plain number only (`0.5`, `1e-3`), not an expression. |
| `inputname` | The name of an `input` declared in a calc block. |
| `fmt` | A number format: `auto`, `int`, `fixed` (= `fixed:0`), `fixed:N`, `percent:N` (a fraction: 0.08 → 8%), `pct:N` (already in percent: 8 → 8%), with N from 0 to 15. `percent` and `pct` alone mean N = 0. |
| `[Label {{constexpr \| fmt}}]` | A bracket label. `{{…}}` inside it is a constant, optionally formatted. |
| `?` | Optional. |
| `a\|b` | One of the listed words. |

**Quotes.** An unquoted attribute value ends at the first space, so put an expression with spaces in quotes: `value="a + b"` or `value='a + b'`. `value=min(a,b)` needs none. An unquoted value with spaces gets a positioned error that shows the quoted spelling.

**Constant or live.** Whatever defines the page's shape is a `constexpr`: control ranges and steps, option values, labels, chart scales. Whatever shows a result is an `expr`: values, conditions, chart data. Controls and axes never move while the reader works, and saved reader values keep fitting.

## Calc blocks

````markdown
```calc
input inputname = constexpr in constexpr..constexpr
name = expr
```
````

- `in a..b` is optional for number fields and required for sliders (or give the slider `min` and `max`).
- Definitions are single assignment and define-before-use.

## Showing values

```markdown
:value[expr]{format=fmt?}
$$ … {{expr | fmt?}} … $$
```

`{{…}}` is live inside math (`$…$`, `$$…$$`), including math in callout titles. In prose, use `:value`.

## Numeric controls

```markdown
:edit[Accessible name?]{input=inputname  min=constexpr?  max=constexpr?  step=constexpr?}
:slider[Accessible name?]{input=inputname  min=constexpr?  max=constexpr?  step=constexpr?  output=none?  format=fmt?}
```

- Inline as `:edit`/`:slider`; standalone (its own block) as `::edit`/`::slider`. The bracket name is for screen readers only.
- `min`/`max` may only narrow the range declared in calc. `step` must be positive.
- Slider: `output=none` hides its own number; `format` formats it. `format` with `output=none` is an error.
- Several controls may edit one input; they stay in sync and must agree on the range.
- Legacy, still supported: `:input[inputname]{widget=number|slider? min=constexpr? max=constexpr? step=constexpr? label=text?}`.

## Choice controls

```markdown
:::radio[Visible label {{constexpr}}]{input=inputname}
::option[Label {{value}} {{constexpr}}]{value=constexpr}
:::
```

- `:::select` has the same syntax and renders a dropdown.
- 1–256 options. Values are unique, lie in the input's range, and include its calc default.
- Inside an option label, `{{value}}` is that option's own number.
- Radios and selects that share an input must offer the same values.

## Conditions

```markdown
:::when[expr]
…
:::
```

- Shown when `expr` is nonzero. Up to 8 nested levels. Content inside a hidden `when` is not evaluated until shown.
- An outer container needs a longer fence than the ones inside it (`::::when` around `:::note`).

## Charts

```markdown
:::pie[Title {{constexpr}}]{labels=percent|value|both|none?  share=percent:N?  format=fmt?}
::slice[Label {{constexpr}}]{value=expr  color=1..8?}
:::
```

- 1–24 slices. Values are weights, normalized to shares; negative values are errors.
- `share` formats the percentages (`digits=N` is an older synonym); `format` formats values (needs `labels=value|both`).

```markdown
:::bars[Title {{constexpr}}]{labels=value|none?  format=fmt?  max=constexpr?}
::bar[Label {{constexpr}}]{value=expr  color=1..8?}
:::
```

- 1–24 bars on one scale from min(0, smallest) to the largest value, or to `max` (> 0). Values above `max` fill the row.
- Negative values go left of a zero line. With `labels=none` the values stay in the rows for screen readers.

`color=N` picks one of the eight chart colors, so a meaning can keep one color across charts.

## Text and containers

```markdown
:mark[text]{color=red|green|blue|orange|purple|gray}

:::note[Title?]
…
:::
```

- Callouts: `note`, `tip`, `warning`, `danger`, `important`, `exercise`. Collapsible: `:::details[Summary?]`.
- Titles keep Markdown phrasing; math in them may use live `{{expr}}`.

## Quizzes

Rendered as controls only when the host passes `quizManifest: true` and the document has no errors; otherwise they stay source text.

```markdown
:::question{type=number|single|multiple  points=literal?}
…
:answer[expr]{tolerance=literal?  relative?}
::choice[Label]{correct?}
:::

::quiz-submit[Label]{seed=inputname?}
```

- `type=number` needs exactly one `:answer` and no choices; `single`/`multiple` need at least one `::choice`.
- `:answer`'s expected value is computed from the current inputs when the reader checks.
- `relative` and `correct` are flags: bare or `true` turns them on, `false` off.
- `points` defaults to 1; the older `:answer[…]{points=literal}` is an alias for the question's points.
- `seed` names an input without a reader control; each submit group has its own.
