# active-md

Markdown + LaTeX with **live calculations and form controls**: inputs the reader can change, results that update, and formulas typeset with current values. For courses, it adds questions whose answers are checked.

It's built for authors writing prose. Many interactive-document tools run the document's own JavaScript, so opening a document from someone else means running their code. ActiveMD documents use **calc**, a small calculation language: no JavaScript in documents, no `eval`, no network access. A document can only compute values and show them, so it's safe to open documents that anyone may have written.

**Status:** 0.41.0 release documentation (publication is verified through the release workflow). Try it in the **[playground](https://activemd.app/)**: one editor, one Edit/View switch, share links that keep the document in the URL. See [docs/DESIGN.md](docs/DESIGN.md), especially §0 (Version 0), and [docs/CONTROLS.md](docs/CONTROLS.md) for the syntax of every directive.

For AI-assisted writing, give your assistant the [ActiveMD authoring index](https://activemd.app/llms.txt). For one download, use the [full reference](https://activemd.app/llms-full.txt). Each production build combines the controls guide and the indexed example documents offline, with a 96 KiB limit. The Calc language itself is described in this README. Agents that load skills can copy [skills/activemd](skills/activemd/SKILL.md), a bundled skill for writing and checking ActiveMD documents.

**[Try it live: How long will it take to fetch 1 million records?](https://activemd.app/?example=api-rate-limit)** · **[View source](examples/api-throughput.md)**

Move concurrency from 1 to 4: the estimate falls from 33.3 to 8.3 minutes. At 8, it stays at 8.3 minutes because the API rate limit is binding. The live demo and its formulas come from the linked Markdown source.

**[Queue recovery demo](https://activemd.app/?example=queue-recovery)** · **[View source](examples/queue-recovery.md)** — change worker capacity and watch the recovery equation and explanation update.

## How it works

```mermaid
flowchart TD
  doc["Markdown<br/>document"]
  doc --> render["<b>remark-active</b><br/>renders it on a<br/>server or in<br/>the browser"]
  render --> html["Sanitized HTML<br/>with starting<br/>results"]
  html --> run["<b>active-runtime</b><br/>mounts it in<br/>the browser"]
  run --> live["Live page:<br/>change an input,<br/>results update"]
  render -.-|uses| calc["<b>calc</b><br/>checks and<br/>calculates"]
  calc -.-|uses| run
```

`@vchernoy/remark-active` turns the Markdown document into sanitized HTML that already shows the starting results. `@vchernoy/active-runtime` then makes that HTML live in the browser: when a reader changes an input, the results that depend on it update. Both use `@vchernoy/calc`, which checks and calculates the formulas. See [Packages](#packages) for how to install and call them.

## Optional static code coloring (0.40.0, #698)

Ordinary `python` and `py` fences remain literal source text (no execution or Calc interpolation).
A local author can tick **Highlight Python** in the Playground to color eligible fences in View.
The optional browser worker and styles load only when needed; larger, unsupported or failed
blocks stay plain. Since 0.41.0, trusted long documents can use bounded viewport-demand coloring,
including late fences. Imported shared links stay plain. Host integration and the resource limits
are described in [the runtime guide](packages/runtime/README.md#optional-static-python-coloring-0400-698).

## Reusable calculators (0.37.0)

Define a local Calc module, export selected values and functions, and compare scenarios with different inputs. A binding such as `module loan = mortgage with {principal: amount}` follows the reader's changes. A call such as `loan({years: 15})` overrides one value for that calculation.

Open the [interactive gallery](https://activemd.app/gallery.html) or try the [savings example](examples/real-growth.md) to see one local module import an inflation series from another.

Try the [mortgage comparison](examples/mortgage-modules.md). See [module syntax](docs/DESIGN.md#local-calc-modules-611-0370) and [sharing libraries and data across documents](docs/CALC-REGISTRY.md). Every module supplied to the renderer is visible to readers, including unused data and helper source.

## Structured inputs and generated choices (0.36.0)

[Build an ETF portfolio](examples/etf-portfolio.md) from one catalogue. Use `options=funds` and `::option{value=row.ticker label=row.name}` to share data between formulas and controls. For repeated purchases, [track lots](examples/etf-lots.md) and reuse the four array functions.

[Pick a ticker and a label color](examples/ticker-choice.md) uses string and record inputs with finite domains. Buttons update the choices through `apply`.

[Which plan costs less?](examples/plan-labels.md) demonstrates [Calc strings](docs/CALC-STRINGS.md). Change the number of visits and switch between English and Russian plan names. String values can appear in `:value`, generated table columns and chart labels, so one list of names can feed a table and the chart beside it: `::slice[US ({{name}})]{value=x}` or `::bar[{{row.name}}]{value=row.v}`.

Try the [portfolio builder](examples/portfolio-builder.md), [asset allocation](examples/asset-allocation.md), [investment scenarios](examples/investment-scenarios.md), [matrix calculator](examples/matrix-calculator.md) and [array functions written in Calc](examples/calc-standard-library.md). See the [controls guide](docs/CONTROLS.md#structured-data-and-actions-0360) for guarded actions and sorted tables. Check the [migration notes](CHANGELOG.md#0360) before using the examples in an embedded reader.

The new input forms in one document:

````markdown
```calc
input lots = [] in array[..10] of {id: number, qty: 1..}
input fund = "VOO" in ["VOO", "SPY"]
input note = "core" in string[1..20]
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
```

:::radio[Fund]{input=fund}
::option[VOO]{value=VOO}
::option[SPY]{value=SPY}
:::

::edit[Note]{input=note help="Up to 20 characters"}

::button[Add a lot]{apply="{lots: append(lots, {id: len(lots) + 1, qty: 1})}" require="len(lots) < 10" message="The list already has ten lots."}

:::table[Lots]{rows=lots limit=10 sortBy=row.id order=desc}
::col[Lot]{value=row.id}
::col[Shares]{value=row.qty}
:::

Fund: :value[fund]. Note: :value[note].
````

`array[..10] of {…}` gives the empty array its shape and allows 0 to 10 lots; `1..` is a range with only a lower
bound. `string[1..20]` is text of 1 to 20 characters, edited with `::edit`. A string input with a list of values binds to
a radio, select, checkbox group or list box. Since 0.38.0 a list also works inside a shape:
`in array[..10] of {ticker: ["VOO", "SPY"], qty: 1..}` accepts no other ticker. `require` with a literal `message` rejects the whole action while the
condition is 0. `sortBy` with `order=asc` (default) or `desc` sorts a generated table; ties keep their order.

## Example

````markdown
```calc
input principal = 100000 in 0..100000000
input rate = 8 in 0..100        // % per year
input years = 10 in 1..50
final = principal * (1 + rate / 100) ^ years
```

Investing :edit{input=principal} at :slider[Annual interest rate]{input=rate step=0.5}% for :edit[Years]{input=years step=1} years
gives **:value[final]{format=fixed:0}**.

$$ P_n = {{principal}} \cdot (1 + {{rate}}/100)^{ {{years}} } = {{final | fixed:2}} $$
````

More: **[examples/](examples/)** contains complete calculators using readable controls, radio groups and dropdowns, plus an explicit compatibility comparison. Every example is rendered in CI.

### Number formats

In math, `{{expr}}` retains its original numeric TeX output; `{{expr | fixed:2}}` uses locale-aware formatting, like `:value[expr]{format=fixed:2}`. Supported specs are `auto`, `int`, `fixed` (short for `fixed:0`), `fixed:N`, `percent:N` for a fraction (0.08 → 8%), `pct:N` for a number already in percent (8 → 8%), `plain` and `plain:N` (like `auto` and `fixed:N`, without digit grouping: a year reads 2026) and `compact` or `compact:N` for short large numbers in the locale's words (1.2K, 3.4M, with N significant digits, 2 by default; scientific notation such as 1.2E-7 below 0.000001 and from 10¹⁵); `percent` and `pct` alone mean N = 0 (N: 0–15; 1–15 for `compact`). The same specs work in `:value`, `{{…}}`, slider readouts and pie labels. Commas and percent signs are TeX-escaped, locale spacing becomes a thin space. Invalid specs show a red `?` with a positioned renderer diagnostic. Only placeholders are live; literal numbers stay as authored. In a directive label inside a Markdown table cell, write the pipe as `\|`, because a bare `|` ends the cell: `:edit[Price in {{last \| plain}}]{input=p}` (0.37.0).

## How Calc checks your formulas

Calc is **statically typed**. It infers types from expressions, so you can write **generic functions** without type annotations. Each name has one definition in its scope. When a reader changes an `input`, Calc recomputes dependent results from the same definitions.

```calc
fn first(xs) xs[0]
fn price(plan) plan.fee

days = first([30, 31])
basic = first([{ fee: 10, limit: 5 }, { fee: 25, limit: 40 }])
monthly = price(basic)
```

Calc checks each call to `first` separately. It returns a number for the first array and a record for the second. The `price` function accepts any record with a `fee` field, including one with an extra `limit` field. Calling `price({ limit: 5 })` gives a type error before evaluation. An index outside an array's bounds produces an error when evaluated, and Calc reports an index that is always outside (an error) or can be outside (a warning) before anything runs.

## Readable controls (0.6.0)

For new documents, use `:edit{input=principal}` and
`:slider[Annual interest rate]{input=rate step=0.5}`. Both inline (`:`) and
standalone (`::`) forms work. Optional bracket text supplies an accessible name,
without inserting a visible label into prose. Standalone `::edit` and
`::slider` display their explicit bracket labels. Omission uses the input name.
Defaults remain in calc. Use package version 0.6.0 or later for these forms.

A slider shows its own number. Add `output=none` to hide it and show the value
your own way (`:value[rate]{format=fixed:1}%`), or `format=` to format it with
the `:value` specs: `:slider{input=share format=percent:0}` (0.14.0, #142).

Existing `:input[principal]` and `:input[rate]{widget=slider}` remain supported
with identical behavior, including the legacy visible `label` attribute. No
migration or source rewriting is required. See [the readable controls example](examples/readable-controls.md).

Since 0.34.0 a numeric edit takes `prefix`, `suffix` and `help`, plain text around and under the box, and an edit
or slider takes `disabled=expr`, which disables it while the expression is nonzero:

````markdown
```calc
input fee = 1 in 0..1
input cost = 1200 in 0..100000
```

:checkbox[Pay a yearly fee]{input=fee}

:edit[Annual fee]{input=cost prefix="$" suffix=" per year" help="Include recurring fees." disabled="not fee"}
````

A disabled control keeps its value, so gate it in the formula too. See
[units and help](docs/CONTROLS.md#units-and-help-on-edit-boxes) and
[disabling a control](docs/CONTROLS.md#disabling-a-numeric-control).

## Numeric select lists (0.6.0)

Use `:::select[Delivery]{input=delivery}` with direct
`::option[Standard]{value=10}` children and a closing `:::`. Declare the default in
calc, matching one of the finite numeric option values. Labels are visible text;
exactly one option is selected. See [the delivery example](examples/select-control.md).
Controls sharing the binding stay synchronized; unlisted values are rejected by the
mounted session and incompatible restored values keep the authored default. Pure calc
sessions retain their model ranges. Use version 0.6.0 or later.

````markdown
```calc
input delivery = 10 in 0..25
```

:::select[Delivery]{input=delivery}
::option[Standard]{value=10}
::option[Express]{value=25}
::option[Pickup]{value=0}
:::

Delivery costs :value[delivery].
````

From 0.34.0, use `size=3` for a three-row list box. To edit an array of selected values,
use `:::select[Extras]{input=extras multiple size=3}`. See [list boxes](docs/CONTROLS.md#list-boxes-566).

Inline edit/slider brackets are optional accessible names, without extra visible prose.
Select brackets and option brackets are visible labels. Defaults always belong in
calc. Keep `:value[expression]` for outputs. Existing `:input[name]` and its visible
`label` attribute remain supported; no document migration is required.

Use `:::radio[Delivery]{input=delivery}` with the same options for native radio
buttons under a visible legend. Both choice controls use calc defaults for reset
and for saved values no longer offered. Version 0.9.0 accepts proven constant expressions in input defaults, range endpoints, option values and numeric control attributes. Version 0.10.0 also accepts constant `{{expression}}` in bracket labels. Control labels also accept the same optional format suffix as math, for example `{{base | fixed:2}}`. Inside an option label, `{{value}}` refers to that option’s declared number. See the [radio example](examples/radio-control.md) and [trip-splitting example](examples/splitting-trip.md).

## Finite domains and assertions (0.35.0)

List the only values an input can take, and check a constant table when the page renders.

````markdown
```calc
terms = [3, 6, 12, 24, 60]
rates = [4.0, 4.2, 4.1, 3.9, 3.6]
assert len(rates) == len(terms)

input term = 12 in terms
rate = sum(for i in range(0, len(terms) - 1) do if terms[i] == term then rates[i] else 0)
```

:::radio[Term (months)]{input=term}
::option[3]{value=3}
::option[12]{value=12}
::option[60]{value=60}
:::
````

A control, button, saved state or host write can't set `term` to a value outside `terms`, and a
radio option outside it is an error at render. Terms the radio doesn't offer (6 and 24 here) get a
warning. An assertion that fails is a positioned error; readers never run assertions. `assert expr, "message"` (0.38.0) adds your own text to that error. Calc also
bounds the length of every array, folds `len(xs)` when it is known, and reports an index that is
always outside its array. Since 0.36.0 a domain can also list strings (`input fund = "VOO" in ["VOO", "SPY"]`)
or records (`input color = Black in [Black, Red]`), and a record domain constrains the whole value. A domain lists 1 to
256 values. See [DESIGN §4.2](docs/DESIGN.md#42-definitions-and-inputs),
[CALC-NESTED "Lengths"](docs/CALC-NESTED.md) and [Which deposit term?](examples/deposit-terms.md).

## Presets and linked controls (0.34.0)

Move either slider to keep the two allocations at 100% in total. Press **Swap** to exchange them.

````markdown
```calc
input stocks = 60 in 0..100
input bonds = 40 in 0..100
```

::button[Swap]{apply="{stocks: bonds, bonds: stocks}"}

:::controls[Portfolio allocation]
::slider[Stocks (%)]{input=stocks step=1 apply="{bonds: 100 - event.value}"}
::slider[Bonds (%)]{input=bonds step=1 apply="{stocks: 100 - event.value}"}

Total (%): :value[stocks + bonds]
:::
````

Moving Stocks to 75 sets Bonds to 25 in the same update. In an action, `event.value` is
the proposed value of the control. Input names read the previous values, so Swap can
exchange both in one step. An invalid field cancels the entire change.

In 0.38.0, a calculator group can also contain short Markdown paragraphs, links and charts. Use a longer outer fence when nesting a chart (see the [compact savings example](examples/compact-calculator.md)).

Use matching Calc, renderer, runtime and runtime CSS versions. See the
[controls guide](docs/CONTROLS.md#presets-and-linked-controls-563),
[portfolio with optional fees](examples/linked-allocation.md) and
[side-by-side fee comparison](examples/compare-fees.md).

## Independent checkboxes (0.33.0, #558)

Use one numeric input for each on/off setting. A checked box contributes 1 and an unchecked box
contributes 0. In this example the total starts at $35. Check “Gift wrap” to add $3.

````markdown
```calc
input wrap = 0
input shipping = 1 in 0..1
input insurance = 0
total = 30 + 3 * wrap + 5 * shipping + 2 * insurance
```

:checkbox[Gift wrap]{input=wrap}

:::checkboxes[Delivery]
::checkbox[Ship to my address]{input=shipping}
::checkbox[Insure the order]{input=insurance}
:::

Total in dollars: :value[total]
````

Use a default of 0 or 1 and a range that allows both if you declare one. The plural
`:::checkboxes` groups independent inputs under a visible heading. Keep using the singular
`:::checkbox` with `::option` for a single array of selected values.
See [checkbox controls](docs/CONTROLS.md#independent-numeric-checkboxes-558).

## Pie charts (0.14.0, #143)

````markdown
:::pie[Portfolio]
::slice[S&P 500]{value=sp}
::slice[Bonds]{value=bonds}
::slice[Cash]{value="100 - sp - bonds"}
:::
````

Each `value` is a calc expression (quote it when it has spaces). Values are weights: `150, 300, 250`
becomes 21% / 43% / 36%, and the chart redraws when an input changes. `labels=percent` (default),
`value`, `both` or `none`; `share=percent:N` for percentages (`digits=N` is a synonym); `format=` for values (the `:value` specs). The
legend is plain text (and the screen-reader alternative). Colors follow the slice's position, or
`color=1`…`8` on a slice keeps one meaning in one color across charts (#148); the SVG is drawn from numbers only. Up to
24 slices; a negative slice is an error, all zeros show "nothing to show". See
[the portfolio example](examples/portfolio-pie.md).

## Bar charts (#160)

````markdown
:::bars[Monthly budget]{format=fixed:0}
::bar[Rent]{value=rent}
::bar[Food]{value=food}
::bar[Left over]{value="income - rent - food" color=3}
:::
````

Horizontal bars on one scale, one row per bar: label, bar, value. Values may be negative (they go left
of a zero line). `max=100` fixes the scale for "out of" charts. `labels=value` (default) or `none`;
`format=` for values. Every bar uses the first chart color unless it has `color=1`…`8`. The rows are
plain text, so screen readers read the numbers; the SVG is drawn from numbers only. Up to 24 bars. See
[the budget example](examples/budget-bars.md).

`direction=up` draws vertical columns instead. A stacked bar is a `::bar` line followed by its `::segment` lines
(0.23.0, #364):

````markdown
:::bars[Where the money comes from]{direction=up format=int}
::bar[10 years]
::segment[Contributed]{value=y10.paid color=1}
::segment[Growth]{value=y10.growth color=3}
::segment[Lost to fees]{value=y10.lost color=6 show="fee > 0"}
::bar[20 years]
::segment[Contributed]{value=y20.paid}
::segment[Growth]{value=y20.growth}
::segment[Lost to fees]{value=y20.lost show="fee > 0"}
:::
````

Every bar has the same segments in the same order (up to 8, one legend); `stack=percent` makes each bar 100%.
A stacked bar shows its total (`labels=total`, the default); `labels=value` shows each segment and `none` hides the text.
`show=expr` on a bar, segment or pie slice hides it while it is 0. See
[the stacked example](examples/stacked-bars.md) and the [syntax reference](docs/CONTROLS.md#charts).

## Generated rows (#365)

A table, bar chart or line chart can make its rows from a first row and a step, as many as the inputs ask for:

```markdown
:::table[Year by year]{from=y0 next="year(row)" until="row.year >= years" limit=41 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
:::

:::bars[Balance every other year]{direction=up from=y0 next="year(row)" until="row.year >= years" limit=41 every=2 format=int}
::bar[Year {{row.year}}]
::segment[Paid in]{value=row.paid color=1}
::segment[Growth]{value=row.growth color=3}
:::
```

`from` is the first row (here the record `y0`), `next` makes the row after `row`, and the row for which `until`
holds is the last one. `limit` caps the rows (at most 200) and `every` shows every Nth row and always the last.
Rows come and go as inputs change.

A table can also show rows that are already computed, such as a `scan` (0.30.0, #517): `rows=` is the
array, and an optional `from` is a row before it. `until`, `limit` and `every` work as with `next`; when the
array runs out first, the table ends there, with no note. Generated bar charts (plain or stacked) and line
charts take `rows=` too (0.32.0), so a table and a chart can show the same computed records; an empty
array is an empty chart. A render warning says when `rows` is always empty, or when (without `until`) it can
have more rows than `limit` shows.

```markdown
:::table[Year by year]{from=y0 rows=path until="row.balance <= 0" limit=41 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
:::

:::bars[Balance]{from=y0 rows=path until="row.balance <= 0" limit=41 format=int}
::bar[Year {{row.year}}]{value=row.balance}
:::
```

A table column can put a unit around its numbers (0.37.0, #607): `prefix` and `suffix` on `::col` are plain text
of up to 16 characters each, on numeric columns only. A negative number keeps its sign in front of the prefix
(`-$1,234`, not `$-1,234`), and a failing cell shows only its error. `caption=hidden` on the table keeps the required
title as the table's name for screen readers without showing it, for a table under a heading that already says what
it is. Renderer and runtime must be the same version, or the units are lost on the first update.

```markdown
### Surcharge by tier

:::table[Surcharge by tier]{rows=tiers limit=6 caption=hidden}
::col[Tier]{value=row.n format=int}
::col[Income up to]{value=row.cap format=int prefix="$"}
::col[Share of the base premium]{value=row.share format=fixed:0 suffix=" %"}
:::
```

See [a month's budget in one table](examples/household-budget.md).

Color the cells of a column with `good` and `bad`, conditions over `row` with the meaning they have on `:value`:
`::col[Net]{value=row.net good="row.net >= 0" bad="row.net < 0"}`.

A line chart draws one line per `::series` over the same kind of rows (0.24.0):

```markdown
:::line[Balance with and without fees]{from=y0 next="year(row)" until="row.year >= years" limit=51 x=row.year xlabel=Year format=int}
::series[Without fees]{value=row.gross color=3 show="fee > 0"}
::series[With fees]{value=row.net color=1}
:::
```

Its value axis includes 0 (or starts at `min` and ends at `max`) and gets round, labeled gridlines; `x` labels the rows, formatted with `xformat` (`xformat=plain` for years). Screen readers get a
data table with the same numbers, which "Show data" also shows on screen. See [the savings example](examples/savings-years.md),
[what fees cost over time](examples/fees-over-time.md), the [loan schedule](examples/loan-schedule.md) and the
[syntax reference](docs/CONTROLS.md#generated-rows).

## Flowcharts (#162)

````markdown
:::flow[Loan decision]{direction=down}
::node[Apply]{id=apply shape=round}
::node[Credit score {{score}} > 700?]{id=check shape=diamond}
::node[Approved]{id=yes shape=round active=approved}
::node[Rejected]{id=no shape=round active="not approved"}
::edge{from=apply to=check}
::edge[yes]{from=check to=yes active=approved}
::edge[no]{from=check to=no active="not approved"}
:::
````

A small built-in flowchart or decision tree, with no third-party script. Nodes (`shape=box|round|diamond`)
are laid out in layers along the flow (`direction=down` or `right`) by a fixed, deterministic algorithm;
an edge back to an earlier node is drawn dashed around the side. Labels are plain text with live
`{{expr | format}}` values, and `active=expr` highlights the nodes and edges of the current path. Screen
readers get a list of the steps and where each leads. Up to 40 nodes, 80 edges, 12 layers and 8 nodes per
layer; a wide flow scrolls inside itself on narrow screens. See [the loan example](examples/loan-flow.md).

## Number lines, meters, grids, shapes and tone (#167–#171)

````markdown
:::numberline[Where is 3/8?]{min=0 max=1 ticks=0.25}
::point[Your guess]{value=guess}
::point[3/8]{value=0.375}
::range[Off by]{from="min(guess, 0.375)" to="max(guess, 0.375)"}
:::

::meter[Score]{value=score low=0.5 high=0.8 optimum=1 format=percent}
::grid[Chance of rain]{total=100 filled=rain}
::triangle[Ladder]{a=wall b=ground}
Error: :value[guess - 0.375]{good="abs(guess - 0.375) < 0.05" bad="abs(guess - 0.375) > 0.2"}
````

`::rect[Title]{width=… height=…}` and `::circle[Title]{r=…}` draw other shapes to scale. The axis, ranges and cell counts are constants; the values are live. Every visual has a text version: the list of
marks, the value next to the meter, "30 of 100", or "a = 3, b = 4, c = 5, angle 90°". See
[the visuals example](examples/visuals.md) and [docs/CONTROLS.md](docs/CONTROLS.md#visuals).

## Quizzes

A quiz is a group of questions closed by `::quiz-submit`. A `number` question has one `:answer` with an optional
`tolerance`; `single` and `multiple` questions have `::choice` lines with the right ones marked `correct`.

````markdown
```calc
input variant = 1 in 1..100000
p = randInt(variant, 4, 40) * 5
```

:::question{type=number}
What is 25% of :value[p]?

:answer[p * 0.25]{tolerance=0.01}
:::

:::question{type=single}
Which is larger?

::choice[1/4]
::choice[0.3]{correct}
:::

::quiz-submit[Check]{seed=variant}
````

One button per group moves through Start, Check and Retake (0.21.0). At Start the group takes its own snapshot of
the inputs it reads, so later changes don't affect a started quiz. `seed` names an input without a control; Start and
Retake draw a new value for it into the snapshot, so `randInt` gives new numbers. Quiz groups read numeric inputs
only, not array, record or string inputs.

Quizzes render as controls only when the host passes `quizManifest: true` to `renderActive` and the manifest to
`mount(…, { quiz })`. Hosts can save and restore quiz state with `quizState()`, `onQuizState` and
`mount(…, { quizState })` (#301), and `onQuizAttempt` reports each completed check. See
[the percentages quiz](examples/percent-quiz.md) and the [quiz syntax](docs/CONTROLS.md#quizzes).

## Callouts and details

`:::note`, `:::tip`, `:::warning`, `:::danger`, `:::important` and `:::exercise` are callouts with an optional title
in brackets. `:::details[Summary]` is a collapsible section. `:mark[text]{color=green}` highlights words in red,
green, blue, orange, purple or gray.

````markdown
:::tip[Rule of 72]
Divide 72 by the yearly rate in percent to estimate the years it takes to double.
:::

:::details[Why it works]
$\ln 2 \approx 0.69$, and small rates compound almost linearly.
:::
````

Inside a `when`, give the outer container more colons (see [Conditions](#conditions-02)). See
[text and containers](docs/CONTROLS.md#text-and-containers).

## Conditions (0.2)

`if(x != 0, 1/x, 0)` evaluates only the selected branch. Multi-branch `if(c1, a, c2, b, otherwise)`, comparisons, `and`/`or`/`not` and `even`/`odd` all use numeric truth (zero false). Equality is exact; use `abs(a-b) < 1e-9` for tolerance. `%` is JavaScript remainder, so `-3 % 2` is -1; parity tests round first and handle negatives.

```markdown
:::when[x != 0]
The reciprocal is :value[1/x].
:::
```

Declare calc outside these containers. Calc prepares immutable constants and range-proven comparisons before rendering. Proven-false conditional subtrees are omitted from HTML, including their runtime bindings. Conditions that can change remain in HTML with `hidden` when false, and their content is not evaluated until visible. Source and the global calc program remain available; this is not an authorization boundary. Nested blocks require every enclosing condition (maximum depth 8). Hidden controls keep their values: gate their contribution with `if(useExtra, extra, 0)`. Keep a control outside any condition that depends on that input; self-hiding controls are errors and cross-block control cycles are warnings. See [powers and roots](examples/powers-and-roots.md) and [the design](docs/DESIGN.md) for the full rules. There is no `:::else` or `choose` container; use a second `:::when` with the opposite condition. In Calc, `if c then a else b` chooses between values (below).


Prefer one condition, such as `:::when[rate > 0 and years > 5]`, over two nested `when` blocks when both conditions gate the same content. A callout or `details` directly inside a `when` needs only one extra colon on the outer `when` (`::::when` around `:::note`); only a `when` inside another `when` adds another conditional level. Increase outer fences for each container level, including callouts/details.

Outer fences may be longer than required. Start with five or six colons (`::::::when[…]` … `::::::`) to leave room for adding inner containers later. See [the generous-fence example](examples/generous-fences.md). A paragraph consisting only of three or more colons produces a positioned warning naming the nearby container that may have closed early and suggesting a longer outer fence or combining conditions with `and`. Code spans and fenced code remain literal; warnings do not repair fences or remove source content.

The keyword form `if c then a else b` (0.23.0) means the same as `if(c, a, b)`. Its branches can be blocks, and `then` and `else` can start their own lines:

```calc
grade = if score > 90 then 5
  else if score > 75 then 4
  else 3
fee = if total > 10000 then 0 else { base = 300; base * 1.2 }
```

`else` is required, and the else-branch extends to the end of the expression: `1 + if c then 2 else 3 * 4` adds `3 * 4`. Write `(if … else …).field` to read a field of the result.

## Statements and newlines (0.23.0)

A statement continues across a newline as long as the next token can continue it. So a line can end with an operator or `=`, or the next line can start with one, `then`, `else` or `with`:

```calc
total = price * quantity
  + shipping
fn tax(x)
  x * 0.2
```

A newline ends a statement only where nothing can follow. Inside parentheses and records no statement can end, so newlines there are spaces. If a line is read as the continuation of the one before by mistake, for example a block result `(a + 1) * 2` after `a = b` (which reads as a call of `b`), the error says so and suggests ending the line with `;`.

Reserved words can't name anything (a value, input, function, parameter, local or field): `input in if then else and or not fn with new`, `for do none`, plus `cond true false nil missing end def const`, kept for future features.

## Math functions (0.3)

`ln(x)` is natural log; `log(x)` is base 10 and `log(x, base)` selects a base. Use `exp`, `sin`/`cos`/`tan`, `asin`/`acos`/`atan`/`atan2(y, x)`, and `deg`/`rad` for unit conversion. Trig functions use radians. `pi` and `e` are constants; a document definition shadows either with a positioned warning and ordinary define-before-use rules. Invalid domains and nonfinite results are positioned error values. Engines can differ in the last bit: compare approximate results with `abs(a - b) < 1e-9` rather than exact equality.

## Calc blocks (0.19.0)

`{ defs; result }` is an expression with immutable local definitions, so the steps of one formula stay inside it instead of becoming document-wide names:

````markdown
```calc
input income = 85000 in 0..1000000
tax = {
  taxable = max(0, income - 14600)
  low = min(taxable, 11600)
  high = max(taxable - 11600, 0)
  low * 0.10 + high * 0.12
}
```

Tax: :value[tax]{format=fixed:0}, or :value[{ net = income - tax; net / 12 }]{format=fixed:0} a month after tax.
````

Locals are separated by newlines or `;`, visible from their definition to the end of the block, and may shadow outer names; only the locals the result needs are evaluated, and an unused one gets a warning. Blocks work in calc blocks, `:value[…]`, `when` conditions and quoted attributes (`max="{ u = 10; u * 100 }"`); a constant block can be an input default or range end. In `{{…}}` a block needs a space after the opening braces: `{{ { y = x * 2; y } }}`. See [docs/CALC-BLOCKS.md](docs/CALC-BLOCKS.md).

## Functions (0.20.0)

`fn name(params) { … }` defines a function whose body is a Calc block. Since 0.23.0 the body can be any expression, as on the right side of `=`: `fn double(x) x * 2`, or a record, `fn point(x) { a: x, b: 2 }`.

````markdown
```calc
input rate = 5 in 0..20     // % per year
fn grow(amount, years) { factor = (1 + rate / 100) ^ years; amount * factor }
five = grow(1000, 5)
```

1000 grows to :value[five]{format=fixed:2} in 5 years and :value[grow(1000, 10)]{format=fixed:2} in 10.
````

Functions are defined at the top level of a calc block and called in the definitions below them and in bindings (`:value[…]`, `when`, attributes). A body sees its parameters and the document names defined above the function (here the input `rate`), never the caller's locals. A function can call only functions defined above it, so there is no recursion. An argument the body doesn't use is never evaluated. Since 0.22.0 a function can take and return [records](#records-0220). Changing an input a function reads recomputes exactly its callers; a call whose arguments are constant and whose function reads no input folds to a number. See [docs/CALC-FUNCTIONS.md](docs/CALC-FUNCTIONS.md).

## Records (0.22.0)

A record is a value with named fields: `student = { age: 25, income: 100000 }`, read with `student.age`. Records travel through functions, so one function can compute several related numbers, and `with` copies a record with some fields replaced:

````markdown
```calc
input rate = 5 in 0..20       // % growth per year
input add = 1200 in 0..10000  // added at the end of each year
start = { balance: 10000, paid: 10000 }
fn year(prev) {
  balance = prev.balance * (1 + rate / 100) + add
  prev with { balance: balance, paid: prev.paid + add }
}
y1 = year(start)
y2 = year(y1)
y3 = year(y2)
```

After 3 years: \$:value[y3.balance]{format=fixed:0}, of which \$:value[y3.balance - y3.paid]{format=fixed:0} is growth.
````

- **Literals and access:** fields are separated by `,` and may nest (`q.state.balance`). Wherever a number is needed (arithmetic, `:value`, `{{…}}`, `when`, attributes) use a field; a whole record there is a positioned error that names one. Constants fold per field, so `limits = { max: 100 }` makes `limits.max` usable as a range end.
- **Functions:** records can be arguments and results, with types inferred from each body and no annotations. A parameter needs the fields the body reads (an argument may have more); a result has exactly the fields written. Fields are lazy, so `year(y1).paid` computes only what `paid` needs.
- **Derive:** `base with { f: … }` only replaces fields and `base with new { g: … }` only adds them, so a typo is an error instead of a new field. They chain and nest: `q with { state: q.state with { balance: 0 } }`.
- **Compare:** `a == b` is 1 when two records have the same fields and every field is equal; `!=` is its opposite. Records with different fields can't be compared, and records can't be ordered with `<`.
- **Hosts:** each numeric field is its own name (`session.get('y3.balance')`), and `session.get('y3')` returns `{ kind: 'record', fields: ['balance', 'paid'] }`.
- **Destructuring** (0.23.0): `{ balance, paid } = y3` defines `balance = y3.balance` and `paid = y3.paid`. `{ balance: b } = y3` renames, and it works in blocks and function bodies too: `fn growth(s) { { balance, paid } = s; balance - paid }`. The fields of one call are computed once, however many of them are read.

`with` and `new` are reserved words. Lists of values are [arrays](#arrays-0230), and arrays can hold records too ([0.28.0](#arrays-of-records-0280)). See [docs/CALC-RECORDS.md](docs/CALC-RECORDS.md).

## Arrays (0.23.0)

An array is a list of values of one type (numbers, strings, records or arrays). A list of numbers is the simplest: write one with `[…]` or `range(a, b)`, make one from another with `for … in … do`, and get a number back with `sum`, `len`, `mean`, `min`, `max`, `all` or `any`.

````markdown
```calc
expenses = [1200, 450, 80, 230]   // rent, food, phone, transport
input raise = 3 in 0..10          // % per year
monthly = sum(expenses)
yearly = for y in range(1, 5) do 12 * monthly * (1 + raise / 100) ^ (y - 1)
```

:value[monthly] a month, :value[sum(yearly)]{format=fixed:0} over 5 years; :value[len(for e in expenses if e > 200 then e)] items cost more than 200, the largest :value[max(expenses)].
````

- **Make:** `[a, b, c]`, with newlines inside `[ ]` read as spaces. `[]` (0.24.0) is the empty array, useful as a branch: `if n > 0 then range(1, n) else []`. `range(a, b)` is the whole numbers from `a` to `b`, inclusive, and empty when `b < a`. Its ends can depend on inputs, so a length can too. An array has at most 10,000 elements.
- **Transform:** `for x in xs do E` computes `E` for each element. `do` can be left out before a body that starts with `{`, `if` or `for` (0.25.0), since none of them can continue the expression before it: `for x in xs { y = x * 2; y + 1 }`. A body that ends in an `if` without `else` leaves the element out (0.25.0): `for x in xs if x > 10 then x` keeps the elements above 10, and `for x in xs { t = x * 1.2; if t > 15 then t }` filters on a value the body computes. That is the only place an `if` may lack `else`: at the body's result, a block's result or the end of an `else if` chain. `x` is visible only in the body, which extends to the end of the expression, like `else`; `if`, `then`, `do` and `{` may start the next line. The 0.23.0 filter `for x in xs if C do E` still works, with a warning that suggests `then`.
- **Accumulate** (0.27.0, #451): `fold s = init for x in xs do E` starts the state `s` at `init`, sets it to `E` for each element in turn, and gives the final state; `scan` gives the array of the states after each element, as long as `xs`. `balance = fold b = 1000 for r in returns do b * (1 + r / 100)` compounds a list of yearly returns; `path = scan b = 1000 for r in returns do b * (1 + r / 100)` is the balance after each year, and `total = scan t = 0 for x in xs do t + x` a running total. Over an empty array, `fold` gives `init` and `scan` gives `[]`. The state is a number, or a record with the same fields at every step (0.29.0, #482): `years = scan y = start for age in range(19, 57) do nextYear(y)` is one record per year. An `if` in `E` needs its `else`. `s` and `x` are visible only in `E`, which extends to the end of the expression; `init` and `xs` see the names outside. `for`, `in` and `do` may start the next line. `fold` and `scan` start a loop only before `name =`, so they stay usable as names. Details in [docs/CALC-LOOPS.md](docs/CALC-LOOPS.md).
- **Read:** `sum` and `len` of an empty array are 0; `mean`, `min` and `max` of one are errors, with a warning when the array can be empty (#547, 0.38.0), so say what an average of nothing is: a [missing number](#missing-numbers-0380). `min` and `max` still take several numbers, too. `xs[i]` (0.26.0) is an element, counted from 0: `prices[0]` is the first and `prices[len(prices) - 1]` the last. The index is any expression, so it can follow an input; one that is not a whole number from 0 to `len(xs) - 1` is a positioned error value. Like `.field`, `[` reads an element only on the same line.
- **Test** (0.39.0): `all(xs)` is 1 when every element is true, `any(xs)` when at least one is; otherwise they are 0. As in a condition, a number other than 0 is true: `ascending = all(for i in range(1, len(terms) - 1) do terms[i] > terms[i - 1])`. `all([])` is 1 and `any([])` is 0. The whole array is computed first, so an error in any element is still an error, and a missing element is one too.
- **Functions** (0.26.0): parameters, results and bodies can be arrays, with types inferred as for records. `fn big(xs, limit) for x in xs if x > limit then x`, then `total = sum(big(prices, 10))` or `top = big(prices, 10)` (a document array). An array where a number is needed, or a number where an array is needed, is an error at the call.
- **Where:** arrays can be document names, block locals, `if` results (every branch an array), function parameters and results, and arguments of the functions above. Wherever a number is needed (arithmetic, `:value`, `{{…}}`, `when`, attributes), a whole array is a positioned error that suggests `sum(…)` or `len(…)`.
- **Names:** `sum`, `len`, `mean`, `all`, `any` and `range` are still usable as names for values, and a function you define with one of these names replaces the built-in. `for` and `do` are reserved words.

**Hosts** (0.26.0): `session.get('xs')` returns `{ kind: 'array', items: [...] }`, evaluated when asked for, or an error result.

Not yet: showing a whole array. See [docs/CALC-ARRAYS.md](docs/CALC-ARRAYS.md).

### Missing numbers (0.38.0)

`none` is a number that isn't there, such as the average of no data (#547):

````markdown
```calc
input least = 8 in 0..15
runs = [5, 9, 6, 10, 12]
long = for km in runs if km >= least then km
average = if len(long) == 0 then none else mean(long)
```

A long run is at least :slider[Shortest long run in km]{input=least} km. They average :value[average]{format=fixed:1 suffix=" km"}.
````

The page shows `—` for a missing number, without its format, units or color. A line chart leaves a gap, and a bar or a slice isn't drawn. Arithmetic with a missing number is missing too. `average ?? 0` gives a fallback, and `isNone(average)` is 1 or 0, as in `:::when[isNone(average)]`. A condition, a comparison, `sum`, `all`, `any` or an action that could read a missing number is an error when the page renders, so test it first. Errors such as a division by zero stay errors. See [How fast are my long runs?](examples/long-runs.md) and [the rules](docs/DESIGN.md#missing-numbers-547-0380).

### Text from numbers (0.38.0)

A row's name can hold a number that updates (#551):

```calc
input last = 2025 in 2022..2030
rows = [{name: join("2022-", text(last, "plain")), v: 1}]
```

`text(x, format)` takes the formats of `:value` and prints in the page's locale. `join` takes 2 to 8 strings. The result is a
string: show it, compare it or use it as a label, but not in arithmetic. See [the rules](docs/DESIGN.md#text-from-numbers-551-0380).

### Arrays of records (0.28.0)

An array can hold records, all with the same fields (#507):

````markdown
```calc
input gb = 8 in 0..40
plans = [{ fee: 10, included: 2, extra: 4 }, { fee: 20, included: 10, extra: 2 }]
bills = for p in plans do p.fee + max(gb - p.included, 0) * p.extra
cheapest = min(bills)
```

The second plan includes :value[plans[1].included] GB; the cheapest bill is :value[cheapest].
````

- **Make:** a literal of records, or a `for` whose body gives a record: `for s in starts do { start: s, drip: rate(s) }`. Every element has the same fields; another shape, or a number among records, is an error at that element. `[]` fits an array of any element type.
- **Read:** `rows[i]` is a record and `rows[i].bal` its field; `for r in rows do r.bal` is a column, and `for r in rows if r.bal > 0 then r` keeps some records. `len(rows)` counts them. `sum`, `mean`, `min` and `max` need numbers, so on an array of records they are an error that suggests a column, such as `sum(for r in rows do r.bal)`. Fields stay lazy: one that is never read is never computed.
- **Functions:** an array's element type is inferred, so `fn total(rows) sum(for r in rows do r.bal)` takes any records with a numeric `bal`, and `fn first(xs) xs[0]` returns a number or a record, whatever the array holds.
- **Compare:** `==`, `!=` and `in` work on arrays of one element type (numbers too): lengths first, and arrays of different lengths are not equal without reading an element; then every element in order. Two arrays whose lengths are known from the text and differ give a warning ("always 0"). `{ fee: 20, included: 10, extra: 2 } in plans` finds a record.
- **Hosts:** `session.get('plans')` returns `{ kind: 'array', element: 'record', items }`, with each record a frozen plain object of its fields, every field computed. A result has at most 100,000 numbers, records and fields (`MAX_HOST_ITEMS`); a field's error is the result and names its place (`plans[1].fee: …`).
- **Record state** (0.29.0, #482): `fold` and `scan` can carry a record, as in `scan y = { b: 100, n: 0 } for i in range(1, 3) do { b: y.b * 1.05, n: y.n + 1 }`; `scan` then gives an array of records. Every field of every state is evaluated, so an error in any field is the loop's error.
- **Loops over records** (0.31.0, #483): `fold` and `scan` take an array of records too, and the state can be one of its elements, so `best = fold b = plans[0] for p in plans do if p.fee < b.fee then p else b` is the cheapest plan as a whole record, with every field of that plan.
- **Records holding arrays** (0.31.0): a field can be an array of numbers or of records, as in `single = { rates: [10, 12, 22], starts: [0, 12400, 50400, 1e20] }`, read with `single.rates[i]` or `len(single.starts)`, passed to functions (`fn tax(x, b) fold t = 0 for i in range(0, len(b.rates) - 1) do t + max(0, min(x, b.starts[i + 1]) - b.starts[i]) * b.rates[i] / 100`) and put in arrays (`statuses = [single, joint]`, `statuses[filing].starts[1]`). `session.get('single.rates')` is an array result. `==` compares array fields by length, then element by element.
- **Arrays of arrays** (0.31.0): `m = [[1, 2], [3]]` (rows may differ in length), read with `m[i][j]`, `len(m[i])` and `for row in m do sum(row)`; a `for` body can give an array (`for i in range(1, n) do range(1, i)`), and `fold`/`scan` can carry one as the state. They go in records and records go in them, pass to functions, and compare with `==` and `in` (lengths first). `sum(m)` is an error that suggests `sum(for row in m do sum(row))`. `session.get('m')` is `{ kind: 'array', element: 'array', items }`, every node counted toward the 100,000 limit. See [docs/CALC-NESTED.md](docs/CALC-NESTED.md).

## Packages

| Package | What it is |
|---|---|
| `@vchernoy/calc` | The calc language: parse, evaluate, sessions. Pure TypeScript, no dependencies, no DOM. |
| `@vchernoy/remark-active` | A remark plugin and `renderActive`: calc blocks, controls, values, charts, tables and quizzes to sanitized HTML |
| `@vchernoy/active-runtime` | A browser runtime that makes the rendered page live |
| `@vchernoy/activemd` | The `activemd` command, which [checks a document](#check-a-document-locally) |

`apps/playground` is the GitHub Pages app: `npm run dev -w apps/playground`.

### Install

```sh
npm install --save-exact @vchernoy/remark-active @vchernoy/active-runtime
```

```ts
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '@vchernoy/active-runtime';
import '@vchernoy/active-runtime/style.css'; // control and math layout

const locale = 'en-US';
const { html, quiz } = renderActive(markdown, { locale, quizManifest: true });
container.innerHTML = html;          // sanitized, default values filled in
mount(container, { locale, quiz });  // make it live
```

Pass the same `locale` to both, so updated numbers match the first render. Leave out `quizManifest` and `quiz` if you
don't show [quizzes](#quizzes). Formulas render as MathML; load KaTeX's CSS only if you pass `output: 'htmlAndMathml'` to both.
See the [runtime README](packages/runtime/README.md).

### Read and save state

`mount` returns the Calc `session` and `program`. `session.get(name)` returns `{ kind: 'value', value }` for a number and, since
0.36.0, `{ kind: 'string', value }` for text; an array of strings has `element: 'string'`. Records and arrays are
described above. To save a reader's inputs, use `session.allInputValues()`: `inputValues()` returns numeric inputs
only and misses arrays, records and strings. `program.textInputs` lists the string inputs, and `compileDisplay`
compiles an expression whose result may be text. For an all-or-nothing typed update use
`session.setMany(new Map([...]))` (0.41.0); `batch` coalesces evaluations but does not roll back earlier sets.
See [the Calc package](packages/calc/README.md#session-compatibility-for-hosts-and-mocks)
and the [0.36.0 migration notes](CHANGELOG.md#0360).

### Check a document locally

With Node.js 18 or later, from any folder (the package exists since 0.38.0):

```sh
npx @vchernoy/activemd check page.md
```

It prints `OK`, or one line per message. The check uses the renderer of its own version, with the Playground's quiz
checks and a fixed en-US locale. It validates the default render. The unreleased optional
`--scenarios loan.scenarios.json` flag also checks typed Calc inputs/results in one document;
see [scenario files](packages/cli/README.md#scenario-files-unreleased). The unreleased `--modules registry.json`
flag checks a single document against an explicit inline snapshot chosen by its author, optionally
with scenarios; see [module snapshots](packages/cli/README.md#module-snapshots-unreleased). Browser behavior and
untested inputs still need separate checks. All options are in [packages/cli](packages/cli/README.md).

In a checkout of this repository, `npm run check` runs the same command with the renderer you built. Run `npm ci` and
`npm run build` once, and rebuild after changing the renderer:

```sh
npm run check -- examples/compound-interest.md
printf ':::note\n:value[amount]\n:::\n' | npm run --silent check -- --json -
```

The second command deliberately fails. Replace `:value[amount]` with `:value[2 + 3]`
and run it again. Use `-` for stdin, or give one or more files. With `npm run check`
and `--json`, add npm's `--silent` flag as above to keep its banner off stdout; `npx` needs no flag.

Here is the smallest useful document to start from: one input, one formula, one result.

````markdown
```calc
input price = 80 in 0..1000
total = price * 1.2
```

::edit[Price before tax]{input=price}

Total with 20% tax: :value[total]{format=fixed:2}
````

Save it as `price.md` and run `npx @vchernoy/activemd check price.md`. It prints `OK`. Now misspell the result as `:value[totl]`
and check again. The message gives the line, the column and the closest name:

```text
8: 21: error: unknown name "totl"; did you mean "total"?
```

- Exit 0 means no errors. Exit 1 means the document has errors. Both return
  `{"messages":[...]}` in JSON mode. Messages include `severity`, `message` and
  available `line` and `column`. Warnings alone pass, unless you add `--strict`.
- Exit 2 means a usage, read or tool failure, or a document over 1 MiB. JSON mode returns `{"error":"..."}`.
- With several files, each line starts with the file's name, JSON mode returns an array with one object per file, such
  as `{"file":"a.md","messages":[]}`, and the exit code is the highest one.

### Releasing

All packages share one version. Set it in each `packages/*/package.json` (and the internal dependencies) and in the `@vchernoy/*` pins of `apps/playground/package.json`, update `CHANGELOG.md`, run `npm run build && npm run release:check` and merge. Then start the `release` workflow: **Actions → release → Run workflow** on `main` with the version (for example `0.1.2`), or push a tag yourself (`git tag v0.1.2 && git push origin v0.1.2`). The workflow tests, checks and publishes to npm with provenance; a run started from Actions then tags the published commit.

Before publishing any package, the workflow checks all existing versions on npm. It skips a version only when its `gitHead` matches the exact release commit. To resume a partial release, re-run the original failed workflow on its original commit; starting a new run from a later `main` commit is refused even if the package versions are unchanged. Missing source metadata or registry lookup failures also stop the release before publishing or tagging; investigate these manually rather than bypassing the check.

Publishing uses **npm trusted publishing** (OIDC). No npm token or secret is stored. Each package on npmjs.com lists `vchernoy/active-md` and the workflow `publish.yml` as its trusted publisher (Settings → Trusted publishing → GitHub Actions). If the workflow file is renamed, update the trusted publisher on every package, otherwise the next publish is refused. A **new** package (one that doesn't exist on npm yet) needs its first version published by hand before a trusted publisher can be added: see [docs/RELEASING.md](docs/RELEASING.md).

## Integrations

- [TypeBridge](https://github.com/vchernoy/typebridge): uses ActiveMD for rendered Markdown documents and shareable pages with live calculations and controls. See its [current package pins](https://github.com/vchernoy/typebridge/blob/main/package.json).
- [course-platform](https://github.com/vchernoy/course-platform): renders ActiveMD in lessons, site pages and admin previews (`renderActive` on the server, `mount` in the browser). See its [current package pins](https://github.com/vchernoy/course-platform/blob/main/package.json).

## License

MIT
