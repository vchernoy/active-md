# Controls and directives: syntax reference

Every directive ActiveMD accepts, with each attribute's kind. [DESIGN.md](DESIGN.md) has the reasoning and the details; this page is the quick reference.

## Structured data and actions (0.36.0)

Use matching packages.

```calc
input weights = [60, 40] in array[2] of 0..100
input lots = [] in array[..10] of {fund: 1..5, qty: 1..100}
input fund = 1 in [1, 2, 3, 4, 5]
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]
assert len(weights) == 2
assert len(lots) <= 10
```

::button[Add one share]{apply="{lots: append(lots, {fund: fund, qty: 1})}" require="len(lots) < 10" message="The portfolio already has ten lots."}

:::table[Lots by fund]{rows=lots limit=10 sortBy=row.fund order=asc}
::col[Fund]{value=row.fund}
::col[Shares]{value=row.qty}
:::

- Use a complete shape for nested inputs. `array[2]` fixes the length, `array[..10]` allows zero through ten. Unconstrained numeric fields use `number`. Replace a whole structured input through `apply`. Checkbox groups and multiple selects accept flat number or string arrays.
- Any owner of `apply` can also take `require` (numeric Calc expression) together with `message` (literal feedback). Zero rejects the entire action before its body runs. On edits, use `event.value` for the proposal and input names for the prior state. Buttons have no proposed value.
- On generated tables, use `sortBy` (numeric expression using `row`) with optional `order=asc` (default) or `order=desc`. Selection and sampling happen first. Ties retain source order. Budget one extra cell per displayed row. Sorting a limited table gives a sorted sample, not a global top N.

## Text results (0.36.0)

Define `label = if annual then "Annual" else "Monthly"` in Calc with a numeric input named `annual`. Show `:value[label]` or use a string field in a generated table column, e.g. `::col[Plan]{value=row.label}`, or in a chart label, e.g. `::bar[{{row.label}}]{value=row.price}`. Use double quotes and JSON escapes in Calc. Output is plain text. Omit numeric formats on string results. Sort keys stay numeric. String inputs can be changed with buttons. For example, declare `SPY = "SPY"` and `input fund = "VOO" in ["VOO", SPY]` on separate lines, then use `::button[SPY]{apply="{fund: SPY}"}`. In 0.36.0, use `::edit[Name]{input=name}` with `input name = "Ada" in string[1..40]`. Up to 64 single-line text edits. On a text edit, `min`, `max`, `step` and `format` are errors ("min, max, step and format require a number; use string length constraints in Calc for text"), and a string input with a finite domain can't take an edit ("fund takes only listed strings; bind it with :::radio or :::select"). String `::option[Fund]{value=VOO}` means literal text, including on list boxes and array checkbox groups. Quote spaces or empty values. CR, LF and NUL are excluded. See `examples/string-controls.md`. See [Calc strings](CALC-STRINGS.md).

For a bounded text field, give the reader a hint before typing. For example,
`::edit[Fund ticker]{input=code help="Enter 1 to 5 characters"}` matches
`input code = "VOO" in string[1..5]`. ActiveMD counts Unicode scalar values.
HTML `maxlength` counts UTF-16 code units, so the editor omits it. A rejected
draft keeps the previous results and reports the limit using the field label.
The 4096-byte UTF-8 limit also applies.

## Notation

| Kind | Meaning |
|---|---|
| `expr` | A **live** calc expression: recomputed when an input it depends on changes. |
| `action` | A Calc expression returning a record of input changes, evaluated only on reader interaction. |
| `constexpr` | A calc expression computed **once**, at render; calc must prove it constant. An input, or a definition that still depends on one after simplification, is rejected (labels reject any input reference). A plain number is a `constexpr` too. A blank one is an error, except for `min`, `max` and `step` of `:edit`, `:slider` and `:input`, where it is the same as none. |
| `literal` | A finite number (`0.5`, `1e-3`), not an expression. |
| `inputname` | The name of an `input` declared in a calc block. |
| `id` | A flowchart node id: a lowercase letter, then up to 31 lowercase letters, digits, `_` or `-`. |
| `fmt` | A number format: `auto`, `int`, `fixed` (= `fixed:0`), `fixed:N`, `percent:N` (a fraction: 0.08 → 8%), `pct:N` (already in percent: 8 → 8%), `plain` and `plain:N` (like `auto` and `fixed:N` but without digit grouping, for years: 2026), `compact` and `compact:N` (short large numbers in the locale's words: 1.2K, 3.4M, "1,2 млн"; N significant digits, 2 by default; below 0.000001 or from 10¹⁵ in size, the locale's scientific notation with the same digits, 1.2E-7, so the text stays short; on the value axis of a line chart and on a number line, one such number puts every tick but 0 in scientific notation), with N from 0 to 15 (1 to 15 for `compact`). `percent` and `pct` alone mean N = 0. |
| `[Label {{constexpr \| fmt}}]` | A bracket label. `{{…}}` inside it is a constant number, optionally formatted, or a constant string without a format. |
| `?` | Optional. |
| `a\|b` | One of the listed words. |

**Quotes.** Quote any expression that contains a space or one of `< > = " ' \``, and since 0.19.0 any that contains `{` or `}` (a Calc block): `value="a + b"`, `value='x >= y'`, `max="{ u = 10; u * 100 }"`. `value=min(a,b)` needs none. An unquoted value ends at the first space, and one of those characters makes the whole attribute block invalid. An unquoted value with spaces gets a positioned error that shows the quoted spelling.

**Constant or live.** Whatever defines the page's shape is a `constexpr`: control ranges and steps, option values, labels, chart scales. Whatever shows a result is an `expr`: values, conditions, chart data. Controls and axes never move while the reader works, and saved reader values keep fitting. The one exception is the number of rows of a [generated table or chart](#generated-rows): it is live, under a constant `limit`.

For constant labels, use `{{constexpr}}`. In a table cell, escape the pipe: `{{x \| fmt}}`. Control, option and group labels are always constant: a nested `:value[…]` or control directive in them produces a warning, so place a live value beside the control.

**Strings in labels (#605).** A `{{…}}` may give a [Calc string](CALC-STRINGS.md): `::slice[US ({{name}})]{value=x}`, `:::radio[Shares of {{name}}]{input=n}`. It prints as plain text by the rules of `:value`: never Markdown or HTML, and `{{name | int}}` is an error ("format requires a number"). In the chart labels below and in the `::bar` label of generated rows (`::bar[{{row.name}}]{…}`) the string can be live; in every other label it must be constant. Flowchart node and edge labels take numbers only.

**Live chart labels (#240).** The title of a `:::pie`, `:::bars` or `:::line`, and the label of a written `::slice`, `::bar`, `::segment` or a `::series`, may also show live values: `:value[expr]{format=fmt?}` or `{{expr | fmt?}}` with an expression that isn't constant, such as `:::bars[Costs over :value[years] years]` or `::slice[Stocks {{share | pct}}]`. The value is shown at render and updates with its inputs, in the chart's text for screen readers too (the chart's name, the bar and legend text, the line chart's data table caption and headers). A constant `{{…}}` is filled in once, as before. A label with live values is text as written, like any label with `{{…}}`: Markdown in it is printed literally. A `:value` in a label takes only `format`. A value that fails shows `⚠ message` in its place, with a positioned error; an invalid `{{…}}` leaves the label's source visible, with a positioned error. Each live value counts toward the document's 256 label expressions. A control directive (`:slider`, `:edit` …) still doesn't run inside a label and gives a warning. Stacked segments are matched by their label as written, so every bar repeats a live segment label exactly. Number lines, flowchart titles, generated-bar segments, table headers and the other visuals keep constant labels.
## Calc blocks

````markdown
```calc
input inputname = constexpr in constexpr..constexpr
input inputname = constexpr in [constexpr, constexpr, …]
name = expr
assert constexpr[, "message"]
name = { local = expr; expr }
fn name(param, …) { local = expr; expr }
```
````

- `in a..b` is optional for number fields and required for sliders (or give the slider `min` and `max`).
- `in [10, 15, 20]` (or `in name` for a constant array) is a finite domain (#566): the input takes only those values, for a radio or a select. Up to 256 unique constants; the default must be one of them. A list also works inside a constraint (#578, 0.38.0): `in array[..30] of {ticker: tickers, shares: 0..}`. See DESIGN §4.2.
- `assert expr` (#553) checks a fact about constants when the page renders, such as `assert len(cpi) == 114`: 0 or an error is a positioned error, a live expression is an error ("assert needs a constant expression"), and an assertion too costly to check is a warning. Readers never run it. An optional message (#595, 0.38.0) is shown when it fails: `assert len(cpi) == 114, "one CPI value per year"` says `assertion failed: one CPI value per year (the left side is 113, the right side is 114)`. It is one nonempty string literal of at most 300 characters, plain text, on the same line or the next.
- Definitions are single assignment and define-before-use. Statements are separated by newlines or `;`.
- Blocks (0.19.0): `{ defs; result }` is an expression with immutable local definitions and exactly one result, usable wherever an expression is (definitions, `:value[…]`, `when`, quoted attributes, `{{ … }}`). Locals are visible from their definition to the end of the block. In `{{…}}` put a space before a block: `{{ { y = 2; y } }}`. See [CALC-BLOCKS.md](CALC-BLOCKS.md).
- Functions (0.20.0): `fn name(params) { … }` is a top-level statement; its body is a block. A call, `name(args)`, is an expression valid in later definitions and in bindings; it must be constant where the site needs a `constexpr`. A body sees its parameters and names defined above the `fn`, and calls only functions defined above it. See [CALC-FUNCTIONS.md](CALC-FUNCTIONS.md).
- Strings (0.36.0): `"text"` with double quotes and JSON escapes; strings take only `==`, `!=` and `in`. `input name = "Ada" in string[1..40]` is a text input, `input fund = "VOO" in ["VOO", "SPY"]` a choice. `join` and `text` build one from numbers (#551, 0.38.0, below). See [CALC-STRINGS.md](CALC-STRINGS.md).
- Records: `{ age: 25, income: 100000 }`, `r.age`, `r with { age: 26 }` (replace), `r with new { city: 1 }` (add), `==`. See [CALC-RECORDS.md](CALC-RECORDS.md).
- Arrays: `[1, 2, 3]`, `xs[i]` from 0, `range(a, b)` (a to b), `sum`, `len`, `mean`, `min`, `max`, `all` and `any` (0.39.0: 1 or 0; `all([])` is 1, `any([])` is 0), `for x in xs do e` (map), `for x in xs if c then e` (filter), `x in xs`, and `fold s = init for x in xs do e` / `scan …` to carry a state. Elements can be records or arrays. See [CALC-ARRAYS.md](CALC-ARRAYS.md), [CALC-LOOPS.md](CALC-LOOPS.md), [CALC-NESTED.md](CALC-NESTED.md).
- Missing numbers (#547, 0.38.0): `none` is a number that is missing, as in `if len(xs) == 0 then none else mean(xs)`. Arithmetic passes it along; `x ?? 0` gives a fallback and `isNone(x)` tests it. A condition, a comparison, `sum`, `all`, `any`, a control, a meter or a number line needs a number that is there, so handle it first. See DESIGN §4.3.
- Structured inputs (0.36.0): `in array[N] of a..b`, `in array[..N] of {fund: 1..5, qty: number}`, a record shape, or a finite list. An array input keeps its order and repeats; only a checkbox group or multiple select stores a sorted, distinct selection. See "Structured data and actions" above.
- Modules (0.37.0): `module`, `import`, `export`; see "Local Calc modules" below.

### Calc in one page

- **Operators,** from the weakest to the strongest: `or`; `and`; `not`; `==` `!=` `<` `<=` `>` `>=` `in` `not in`; `with`; `+` `-`; `*` `/` `%` (remainder); a leading `-`; `^` (power, from the right: `2^3^2` is 512, and `-2^2` is -4). Comparisons and logic give 1 or 0, and any number but 0 counts as true. Write `1 < x and x < 5`: `1 < x < 5` is an error.
- **Choice:** `if c then a else b`, or `if(c1, a, c2, b, otherwise)` for several cases. Only the chosen part is evaluated, so `if n == 0 then 0 else total / n` is safe.
- **Missing numbers** (0.38.0): `none` is no number, as in `if len(xs) == 0 then none else mean(xs)`. It shows as `—`. `x ?? 0` gives a fallback (in parentheses next to another operator) and `isNone(x)` is 1 or 0.
- **Functions:** `round(x)`, `round(x, digits)`, `floor`, `ceil`, `abs`, `sqrt`, `min`, `max`, `exp`, `ln` (natural), `log(x)` (base 10), `log(x, base)`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2(y, x)` (radians), `deg`, `rad`, `even`, `odd`. On arrays: `sum`, `len`, `mean`, `min`, `max`, `all`, `any` (0.39.0), and `range(a, b)`, the whole numbers from `a` to `b`, both included. Repeatable chance: `rand(seed, draw)` is at least 0 and below 1, `randInt(seed, min, max, draw)` includes both ends; `draw` can be left out. Constants: `pi`, `e`.
- **Text from numbers** (0.38.0): `join("2022-", text(last, "plain"))` is a string that follows `last`, for a row's name, a label or `:value`. `text(x, format)` takes the formats of `:value`, always written out (`"plain"` for a year, `"fixed:2"`), and prints in the page's locale. `join` takes 2 to 8 strings; `+` adds numbers only. The result can't go back into arithmetic. Compare numbers, not their text, which differs between locales.
- **Comments** start with `//`. There are no `/* … */` comments, `true` or `false`.
- **Whole numbers.** An input holds any number in its range, and a reader can type 2.5 even with `step=1`. For a count, round it first: `n = round(years)`, then `range(1, n)` has `n` items and `range(0, n)` one more.
- **Comparing decimals.** Allow a small difference: `abs(total - 100) < 0.001`, also in an `assert`, which takes constants only.

Outside calc blocks, two `$` in one paragraph can turn the text between them into math: write `\$5` for money. Attributes take a plain one: `prefix="$"`. On `:value`, write the space you want (`suffix=" %"` shows `5 %`, `suffix="%"` shows `5%`); an edit box keeps its own distance from its units.

### Local Calc modules (0.37.0)

````markdown
```calc
module finance {
  fn pmt(amount, rate, periods) if rate == 0 then amount / periods else amount * rate / (1 - (1 + rate) ^ -periods)
  export {pmt}
}

module savings {
  input monthly = 100
  input years = 10
  input extras = [] in array of {label: string, amount: number}
  total = monthly * 12 * years + sum(for e in extras do e.amount)
  export {total}
}

input loan = 200000 in 10000..1000000
input deposit = 200 in 0..1000
payment = finance.pmt(loan, 0.06 / 12, 360)
short = savings({years: 5}).total
module mine = savings with {monthly: deposit}
```

::edit[Loan]{input=loan format=int}
::slider[Monthly deposit]{input=deposit step=10}

Payment :value[payment]{format=fixed:2}; 100 a month for 5 years :value[short]; your deposit for 10 years :value[mine().total].
````

- `module name { … }` sits at document scope inside one fence. List `import other` lines first (earlier modules only), then definitions in dependency order, then one nonempty `export {a, b}`. Unexported members are private to Calc, but every module is in the page source.
- A module sees only its own definitions, its imports and built-ins, never document inputs or functions: pass reader values as arguments. Later document code, `:value` and attributes use qualified names: `finance.pmt(…)` for a function, `m.name` for an exported value.
- A module with `input` lines is a calculator. `savings()` returns a record of its exports with the defaults; `savings({years: 5})` overrides some inputs for one call (a record with known fields). `module mine = savings with {monthly: deposit}` binds inputs to live document expressions: read `mine().total`, or `mine.total` once every input is bound.
- Module inputs are parameters: up to 64, literal defaults, an empty array declared with its shape (`in array of {…}`), no ranges or domains. They never get controls and are never saved; put controls on document inputs.
- Hosts can supply shared modules and data with `prepareModules`: see [CALC-REGISTRY.md](CALC-REGISTRY.md). No nested modules, file imports or `assert` inside modules.

## Showing values

```markdown
:value[expr]{format=fmt?  prefix=text?  suffix=text?  good=expr?  bad=expr?}
$$ … {{expr | fmt?}} … $$
```

`{{…}}` is live inside math (`$…$`, `$$…$$`), including math in callout titles. In prose, use `:value`.

- Math can't define macros: a formula that uses `\def`, `\gdef`, `\edef`, `\xdef`, `\let`, `\futurelet`, `\global`, `\newcommand`, `\renewcommand` or `\providecommand` is shown as source with an error (#250). Commands with `@` in their name (KaTeX internals, such as `\df@tag` inside `\tag{…}`) are refused the same way, because they can build the same hidden expansion. Other commands, such as `\left` or `\leftarrow`, are unaffected. A formula nested more than 100 levels deep is also shown as source with an error.

- `prefix` and `suffix` put a unit around a number, e.g. `:value[net]{format=int prefix="$"}` or `:value[rate]{format=fixed:1 suffix=" %"}` (#635). The rules are those of a table column (`::col`): literal text, up to 16 characters each, numbers only ("prefix requires a number" on a string result). A whitespace-only text is ignored. A negative number keeps its sign in front of the prefix (`-$833`, not `$-833`). An error shows `⚠ message` without the units. Other attributes are ignored, with a warning. These problems are reported inside a hidden `:::when` too. A `:value` inside a chart label still takes only `format`.

- `good`/`bad` are conditions (nonzero is true) that color the value and add a marker (▲ / ▼, read as "good" / "bad"). When both hold, `bad` wins. Both are always checked: an error in either is reported and gives no tone.

- A missing number (#547, 0.38.0) shows as `—`, without format, units or tone, in `:value`, math, live labels and generated tables. No error is reported. Some screen readers skip a lone dash, so say in words what is missing, with a `:::when[isNone(x)]` or in the text around it.

## Numeric controls

```markdown
:edit[Label {{constexpr | fmt}}?]{input=inputname  min=constexpr?  max=constexpr?  step=constexpr?  format=int|fixed:N? prefix=text? suffix=text? help=text? disabled=expr? apply=action? require=expr? message=text?}
:slider[Label {{constexpr | fmt}}?]{input=inputname  min=constexpr?  max=constexpr?  step=constexpr?  output=none?  format=fmt? disabled=expr? apply=action? require=expr? message=text?}
```

- Inline `:edit`/`:slider`: the bracket text is the accessible name only. Standalone `::edit`/`::slider` (its own block): it is a visible label.
- `min`/`max` may only narrow the range declared in calc. `step` must be positive. On a slider or a plain number box, stepping from `min` must reach the input's starting value, because the browser snaps the value to the step. A formatted `:edit` box steps from its current value, so any start works.
- Edit: `format=int` or `format=fixed:N` shows the number with the locale's digit grouping (`1 500 000`) in a text box with `role=spinbutton`. Readers may type with or without group separators, in the locale's decimal and minus signs; arrow keys and the box's own step buttons step (hold to repeat). The box shows the value formatted again on commit, unless that would hide typed digits. The step and the starting value must fit the format's decimals. Other formats are an error.
- Slider: `output=none` hides its own number; `format` formats it. `format` with `output=none` is an error.
- Several controls may edit one input; they stay in sync and must agree on the range.
- An input with a finite calc domain (`input h = 10 in [10, 15, 20]`, #566) can't have an `:edit`, `:slider` or `:input` yet (`h takes only the values [10, 15, 20]; bind it with :::radio or :::select, not :slider`): use a radio or a select.
- Legacy, still supported: `:input[inputname]{widget=number|slider? min=constexpr? max=constexpr? step=constexpr? label=text? format=fmt?}`. `format` formats a slider's readout, as on `:slider` (#144); on a number box it is an error (use `:edit{format=…}`).

> Use matching renderer and runtime versions 0.34.0 or later for `disabled`, `prefix`,
> `suffix`, `help`, calculator groups and actions.

### Disabling a numeric control

Use `disabled` on an inline or standalone edit or slider. The Calc expression
disables that control when it returns a nonzero number. Zero enables it again.

````md
```calc
input hasMortgage = 0 in 0..1
input balance = 100000 in 0..500000
debt = if hasMortgage then balance else 0
```

:checkbox[Include mortgage]{input=hasMortgage}

::edit[Outstanding balance]{input=balance format=int disabled="not hasMortgage"}
::slider[Adjust balance]{input=balance step=1000 disabled="not hasMortgage"}

Debt included: :value[debt]
````

Unchecking the box keeps the balance for next time. The formula above explicitly
excludes it from the total. Another control for the same input can still edit it
unless you give that control a condition too. Host updates, saved values and reset
continue to work while a control is disabled.

Keep the switch accessible. A condition that reads its own input, even through a
definition, is an authoring error. Active Markdown warns about some cycles between
controls, but cannot guarantee a way to enable them all. If evaluation fails, the
control stays disabled and shows the error until the expression can be evaluated.
A document can have up to 256 controls with `disabled`.

### Units and help on edit boxes

```markdown
:edit[Annual expenses]{input=cost prefix="$" suffix=" per year" help="Include recurring fees."}

::edit[Rate]{input=rate suffix="%" format=fixed:2 help="Enter 5 for five percent."}
```

`prefix` and `suffix` appear outside the editable number. A percent sign leaves
the value unchanged, so if the reader enters 5, Calc receives 5. Use `rate / 100`
in your formula when you need a fraction. `help` is always visible. All three
attributes are plain text. Give the box a bracket label even when it has units.

## Labelled calculator groups (#571)

Use `:::controls[Title]` to put related fields and results in one native fieldset.
In 0.38.0, a group can also contain ordinary Markdown paragraphs, links and charts.
For example, change the rental period or add a lock and the total updates.

````markdown
```calc
input price = 20
input days = 2 in 1..7
input lock = 0
total = (price + lock * 2) * days
```

::::controls[Bike rental]
::checkbox[Add a lock for 2 USD per day]{input=lock}
::edit[Daily rate (USD)]{input=price}
::slider[Days]{input=days step=1}

Total (USD): :value[total]{format=fixed:2}

:::pie[Costs]
::slice[Rental]{value="price * days"}
::slice[Lock]{value="lock * 2 * days"}
:::

The lock is optional. [Try the playground](https://activemd.app/).
::::
````

- Supply a nonempty legend and 1–256 direct blocks. No container attributes or nested calculator groups. Consecutive standalone rows share the existing aligned layout.
- Use standalone `::edit`, `::slider` or numeric `::checkbox` rows with visible labels.
- Put each result in its own paragraph, separated by blank lines. Write a plain text label
  (including any units) followed by one `:value[expression]`. Its native output has a
  label and displays the default calculation even before mounting. It cannot be edited.
- Ordinary Markdown paragraphs (including emphasis, links and inline values) stay paragraphs. A bare standalone `:value` still needs a plain label.
- Supported visual children are `:::pie`, `:::bars`, `:::line`, `:::flow`, `:::numberline`, `::meter`, `::grid` and shapes (`::triangle`, `::rect`, `::circle`). Each uses its existing syntax, validation and limits. Use a longer outer fence, such as `::::controls`, around nested chart directives. Other nested containers and blocks are rejected.
- Load the matching runtime `style.css` for the border and responsive alignment. Keep explanations short in compact calculators.

## Choice controls

In 0.36.0, add `options=funds` on select, radio or a checkbox group. Use one `::option{value=row.ticker label=row.name}` for a constant record array named funds. Use direct fields and a string label. See examples/etf-portfolio.md.

- `options=` names a constant array of records that reads no input. The group holds exactly one `::option{value=row.field label=row.field}` template with no bracket label; `value` reads a number or string field (matching the input), `label` a nonempty string field without NUL. 1–256 records per control; per document at most 64 controls with `options=`, 2,048 generated options and 256 KiB of option text.


```markdown
:::radio[Visible label {{constexpr}}]{input=inputname  options=name?  apply=action?  require=expr?  message=text?}
::option[Label {{value}} {{constexpr}}]{value=constexpr}
:::
```

- `:::select` has the same syntax plus `size=1..256?` and `multiple?`, and renders a dropdown.
- 1–256 options. Values are unique, lie in the input's range, and include its calc default.
- With a finite calc domain (`input h = 10 in [10, 15, 20]`, #566), every option must be in it ("radio option 12 is not in the calc domain of h, [10, 15, 20]"), and a domain value that no option offers is a warning ("radio offers no option for [15] in the calc domain of h; readers can't choose it here"). The domain holds without any control: `session.set`, actions and restored values outside it are skipped too.
- Inside an option label, `{{value}}` is that option's own value.
- Radios and selects that share an input must offer the same values.

### List boxes (#566)

Add `size=3` to a select to request three visible rows. A single select still
edits one number or string. For an array input, add the bare `multiple` flag.

````markdown
```calc
input delivery = 10
input extras = [5, 20]
```

:::select[Delivery]{input=delivery size=2}
::option[Standard]{value=10}
::option[Express]{value=25}
:::

:::select[Extras]{input=extras multiple size=3}
::option[Tracking]{value=20}
::option[Insurance]{value=10}
::option[Gift wrap]{value=5}
:::

Total: :value[delivery + sum(extras)]
````

- `size` is optional and accepts a decimal integer from 1 to 256. With one row or no size, a single select is a dropdown. Without a size, a multiple select uses the browser's default height.
- Multiple selects follow the checkbox group rules below. The selected values form a sorted array, possibly empty. A checkbox group and multiple select can edit the same array if they offer identical values.
- Native selection gestures vary by device. On desktop, try Shift for a range or Ctrl (Command on macOS) to select separate options. Prefer checkbox groups for short lists, particularly on touchscreens.
- Use matching renderer and runtime versions 0.34.0 or later for `size` and `multiple`.

## Independent numeric checkboxes (#558)

Use one checkbox per on/off setting. Group related settings under a visible legend if useful.

````markdown
```calc
input inflation = 1
input dividends = 1 in 0..1
input fees = 0
```

:checkbox[Adjust for inflation]{input=inflation}

:::checkboxes[Settings]
::checkbox[Include dividends]{input=dividends}
::checkbox[Include fees]{input=fees}
:::

Fees enabled (0 or 1): :value[fees]
````

- Each control accepts `input=` and optional `apply=`, `require=` and `message=`. Checked means 1, unchecked means 0. The declared default must be 0 or 1, and any declared range must allow both. For example, `input fees = 0.5` produces “checkbox default must be 0 or 1”.
- Use nonempty, visible bracket labels. Labels and legends support fixed `{{constant}}` expressions just like radio controls. Tab moves between boxes and Space toggles the focused box. Clicking the label works too.
- `:::checkboxes` accepts a legend and 1–256 direct `::checkbox` children, with no attributes on the container. A misplaced leaf stays literal with a warning. For one array input use the singular container below.
- Bind the same input more than once to keep the boxes synchronized. A radio or select peer must offer exactly 0 and 1. An edit box or slider must have range 0..1 and step 1, e.g. `:slider[Include fees]{input=fees min=0 max=1 step=1}`. Other settings remain independent.
- Use matching renderer and runtime versions 0.33.0 or later. Through 0.32.0 inline checkboxes were literal with a warning. Upgrade both packages before sharing new documents. Existing `:::checkbox` array groups keep their meaning.

## Checkbox groups

```markdown
:::checkbox[Visible label {{constexpr}}]{input=arrayinput  options=name?  apply=action?  require=expr?  message=text?}
::option[Label {{value}} {{constexpr}}]{value=constexpr}
:::
```

- An ordinary Calc array input keeps its order and repetitions. Binding a checkbox group or a multiple
  select makes it a selection. For example, `input picks = [20, 10]` gives `picks[0] == 20` on its own
  and `picks[0] == 10` with either control. Repeated selection values are errors.
- `input=` names an **array input**, declared with a list of constants as its default: `input extras = [10] in 0..100`, or `input extras = []` for nothing checked. The input's value is the chosen option values, sorted, with no repeats; formulas read it with `len(extras)`, `sum(extras)`, `for x in extras …`, and test membership with `10 in extras` (or `10 not in extras`), as in `:::when[10 in extras]`. The older `sum(for x in extras do x == 10)` still works and gives the same 1 or 0.
- Renders a native `fieldset` with the bracket label as its `legend` and one checkbox per option, inside its label. Tab moves between boxes, Space toggles one, and clicking the label text toggles its box.
- 1–256 options. Values are unique constants within the input's range, and include every member of its calc default; those start checked. Defaults belong in calc, not on the group or an option.
- A finite domain on the array input (`input extras = [] in [5, 10, 20]`, #566) constrains each member: an option outside it is an error and a domain value with no option is a warning, as for radios.
- Option values are identities, not just prices: if two options can cost the same, give them distinct values (such as 1, 2, 3) and look the prices up in calc, for example `sum(for x in extras do if x == 1 then 6 else if x == 2 then 3 else 0)`.
- Several groups may share an input, in any order; they must offer the same values and stay in sync. While the document is mounted, only offered values are accepted, including from `session.set` and restored state.
- Numeric controls (`:edit`, `:slider`, `:input`, radio, single select) can't edit an array input, and a checkbox group can't edit a number input.

## Presets and linked controls (#563)

Use matching 0.34.0+ packages. Put one `apply` on a button, an edit, a slider, a numeric checkbox or the parent of a radio, select or array checkbox group. An individual `::option` cannot have its own action.

```markdown
::button[Label]{apply=action  require=expr?  message=text?}
```

A button applies one Calc expression that returns a record. Its field names must be declared inputs in this document. The fields may hold any value the target input accepts: numbers, strings, arrays or records. On any control, `require` and `message` must be given together, and only with `apply`. Ordinary definitions and misspelled names are errors. Any invalid field rejects the whole change.

````markdown
```calc
input stocks = 60 in 0..100
input bonds = 40 in 0..100
fn allocation(s) { {stocks: s, bonds: 100 - s} }
```

::button[Conservative]{apply="allocation(30)"}
::button[Swap holdings]{apply="{stocks: bonds, bonds: stocks}"}

::slider[Stocks]{input=stocks step=1 apply="{bonds: 100 - event.value}"}
::slider[Bonds]{input=bonds step=1 apply="{stocks: 100 - event.value}"}
````

The two sliders are independent inputs. Moving Stocks to 75 sets Bonds to 25. That update does not fire the Bonds action. Swap reads both original values before writing either.

- Use one `apply` per control. To share logic, define a Calc function and call it from each control. Use `with` to replace existing fields and `with new` for disjoint additions. Neither operator changes its arguments.
- A button reads the current state. On an edit, slider, radio, select or checkbox, all input names and formulas still refer to the last accepted state. Read the proposed value (number, string or array) as `event.value`. Pass it explicitly to a function, e.g. `apply="allocation(event.value)"`. The triggering input receives the proposed value unless the record explicitly supplies a replacement for it. Buttons have no proposed value. A rejected action leaves the prior model values in place. A number being typed may remain visible with an error until corrected. Avoid a document name `event` if using the local event binding.
- For a checkbox array, put the action on the whole group. A button can select or clear several options at once, for example `::button[Clear extras]{apply="{extras: []}"}`. Supply distinct allowed option values.
- A constant that its input can't take is rejected when the page renders. `apply="{h: 12}"` with `input h = 10 in [10, 15, 20]` gives `apply: "h" takes one of [10, 15, 20], not 12` (#566), and `apply="{years: 70}"` or `apply="preset(70)"` with `input years = 30 in 1..60` gives `apply: years: enter a number from 1 to 60` (#563). A field that reads an input is checked when the reader acts.
- Loading a document, restoring a snapshot, resetting, changing an input through the host and receiving a change from another action do not fire actions. Disablement controls editing of a widget. Its underlying input can still be set by a preset.
- Use an ordinary definition instead of an action for results that should always follow another value. A preset leaves its targets editable.

In this example, selecting an item updates a second input with the difference in the number of selected items. The function sees the previous selection. The proposed array is passed explicitly.

````markdown
```calc
input regions = [1]
input change = 0
fn countChange(next) { {change: len(next) - len(regions)} }
```

:::select[Regions]{input=regions multiple size=3 apply="countChange(event.value)"}
::option[Americas]{value=1}
::option[Europe]{value=2}
::option[Asia]{value=3}
:::

Change in selection count: :value[change]
````

## Conditions

```markdown
:::when[expr]
…
:::
```

- Shown when `expr` is nonzero. Up to 8 nested levels. Content inside a hidden `when` is not evaluated until shown.
- An outer container needs a longer fence than the ones inside it (`::::when` around `:::note`).
- There is no `:::else`: write a second `:::when` with the negated condition, such as `:::when[not (a > 3)]`. `:::else` gives a warning, and its text stays on the page.

## Charts

```markdown
:::pie[Title {{constexpr}}]{labels=percent|value|both|none?  share=percent:N?  format=fmt?}
::slice[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::
```

- 1–24 slices. Values are weights, normalized to shares; negative values are errors.
- `share` formats the percentages and needs `labels=percent|both`. It must be a `percent` spec. `digits=N` is an older synonym; giving both is an error.
- `format` formats values and needs `labels=value|both`.

```markdown
:::bars[Title {{constexpr}}]{labels=value|none?  format=fmt?  max=constexpr?  direction=right|up?}
::bar[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::
```

- 1–24 bars on one scale from min(0, smallest) to the largest value, or to `max` (> 0). Values above `max` fill the row.
- Negative values go left of a zero line. With `labels=none` the values stay in the rows for screen readers and use `format` when specified.
- `format` needs `labels=value`.
- `direction=up` draws vertical columns on the same scale, with negatives below a zero line and labels under the columns. Many columns scroll sideways inside the chart, not the page; while they overflow, the column list is a tab stop, so arrow keys scroll it. `right` (horizontal rows) is the default.

```markdown
:::bars[Title {{constexpr}}]{stack=sum|percent?  labels=total|value|none?  format=fmt?  max=constexpr?  direction=right|up?}
::bar[Label {{constexpr}}]{show=expr?}
::segment[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
::segment[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
::bar[Label {{constexpr}}]{show=expr?}
::segment[…]
:::
```

- A **stacked bar** is a `::bar` line with no `value`, followed by its `::segment` lines; they belong to it up to the next `::bar`. Give a bar `value` or segments, not both.
- All bars of a chart are plain or all are stacked. Stacked bars have the same segments (labels) in the same order, so the chart has one legend; 1–8 segments. A segment's `color` (default: its position) is set once and kept in every bar; later bars may leave it out.
- `stack=sum` (default): positive segments stack up from 0 and negative ones down from 0, on one scale; `max` cuts a stack. `stack=percent`: each bar fills the scale, split by its segments' shares; values must be 0 or more (otherwise an error at the segment), and `max` is not allowed.
- `labels=total` (default) shows each bar's total; `labels=value` shows each segment's value (and its share with `percent`) under the bar; `labels=none` shows neither. Each bar's text for screen readers lists its shown segments either way: "10 years: Contributed 70,000, Growth 45,000, Lost to fees 12,000; total 127,000", formatted with `format` when specified. A total too large for a number (two segments of `1e308`) is left out, with its "; total"; the segments still show.
- All bar charts of a document together have at most 2,000 bars and segments: a plain bar counts 1, a stacked bar its number of segments. They count in source order, including charts inside `when` branches; a chart past the limit shows an error instead, and a chart refused for another reason uses none of it.

`show=expr` on a bar, segment or slice: a value of 0 removes the item from the drawing, the legend, the scale and the text for screen readers, live. A stacked bar whose segments are all hidden is hidden too. When every item of a chart is hidden, the chart says "Nothing to show." (a pie whose shown slices are all 0 still says "Nothing to show: every slice is 0."). An evaluation error leaves it shown, with a positioned error and a ⚠ note in its chart. A missing number (#547) isn't an error: the slice, bar or segment is left out of the drawing and its text is `—`. So is the total of a stacked bar with a missing segment.

`color=N` picks one of the eight chart colors, so a meaning can keep one color across charts.

## Generated rows

A `:::table`, a `:::bars` with `from` and `next` (or `rows`), or a `:::line` makes its rows from a first row and a step, or from an array computed in calc (`rows=`), instead of listing them. Pies have no generated form.

```markdown
:::table[Title {{constexpr}}]{from=expr  next=expr  until=expr?  limit=constexpr  every=constexpr?  format=fmt?  caption=hidden?  sortBy=expr?  order=asc|desc?}
::col[Header {{constexpr}}]{value=expr  format=fmt?  prefix=text?  suffix=text?  good=expr?  bad=expr?}
:::

:::table[Title {{constexpr}}]{from=expr?  rows=expr  until=expr?  limit=constexpr  every=constexpr?  format=fmt?  caption=hidden?  sortBy=expr?  order=asc|desc?}
::col[Header {{constexpr}}]{value=expr  format=fmt?  prefix=text?  suffix=text?  good=expr?  bad=expr?}
:::

:::bars[Title {{constexpr}}]{from=expr  next=expr  until=expr?  limit=constexpr  every=constexpr?  …bars attributes}
::bar[Label {{expr | fmt}}]{value=expr  color=1..8?  show=expr?}
:::

:::bars[Title {{constexpr}}]{from=expr  next=expr  until=expr?  limit=constexpr  every=constexpr?  stack=sum|percent?  …}
::bar[Label {{expr | fmt}}]{show=expr?}
::segment[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::

:::bars[Title {{constexpr}}]{from=expr?  rows=expr  until=expr?  limit=constexpr  every=constexpr?  …bars attributes}
::bar[Label {{expr | fmt}}]{value=expr  color=1..8?  show=expr?}
:::

:::bars[Title {{constexpr}}]{from=expr?  rows=expr  until=expr?  limit=constexpr  every=constexpr?  stack=sum|percent?  …}
::bar[Label {{expr | fmt}}]{show=expr?}
::segment[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::

:::line[Title {{constexpr}}]{from=expr  next=expr  until=expr?  limit=constexpr  every=constexpr?  format=fmt?  min=constexpr?  max=constexpr?  x=expr?  xformat=fmt?  xlabel=text?}
::series[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::

:::line[Title {{constexpr}}]{from=expr?  rows=expr  until=expr?  limit=constexpr  every=constexpr?  …line attributes}
::series[Label {{constexpr}}]{value=expr  color=1..8?  show=expr?}
:::
```

- **`row`.** Inside `next`, `until`, every `value`, `show` and the `{{…}}` of the bar label, `row` is the current row. It is not a document name: it exists only there, a block local named `row` hides it, and if the document defines its own `row`, the generator's `row` hides that one (with a warning). `from` gives the first row, so it never sees the current `row`: it reads the document's own `row` if there is one, and otherwise `row` is an error there.
- **`from`** is the first row: a record (usually) or a number. **`next`** gives the row after `row`, of the same type, for example `step(row)` with `fn step(r) r with { year: r.year + 1, … }`.
- **`rows`** (#517; tables, generated bars plain or stacked, and line charts) is an array of rows that is already computed, such as `scan y = y0 for i in range(1, years) do step(y)` or `for p in plans do …`: records, or numbers, not arrays ("rows needs an array of numbers or of records; this is an array of arrays: …"). The control shows `from` (when given) and then each element, in order; `from` and the elements are the same type ("every element of rows must be a record { year, balance }, like from; its elements are numbers"). `next` can't be used with `rows`, and `rows`, like `from`, can't read `row`. The array is computed in full; `until`, `limit` and `every` only choose the rows shown, as with `next`, and `limit` counts `from`. When the array runs out before `until` holds and before `limit`, the control ends after its last element, with no note and no warning: nothing was cut. An empty array (and no `from`) gives an empty table, or a chart that says "Nothing to show.". Everything else (labels, `format`, including `labels=none` with `format`, the text for screen readers, `every`, budgets) is as with `next`.
- **Length warnings for `rows`** (render warnings, at the control): when the analysis proves that `rows` is always an empty array ("rows is always an empty array, so nothing is shown", or "so only the from row is shown"); and, when there is no `until`, when `rows` can have more elements than `limit` shows for some inputs in their declared ranges ("rows can have up to 40 elements, more than limit=10 shows; the rows past the limit are cut without a note (raise limit to 40, or add until=)"). The analysis (CALC-NESTED "What is built") follows literals, `range(a, b)` with ends from constants and input ranges, `for` (a filter makes the smallest length 0), `scan`, `if` (a condition it decides picks its branch), blocks, names, record fields, array elements and function results; where it can't follow the value (an array input, whose options calc doesn't see, or an input without a range) it says nothing. With `until`, a cut is reported at render as with `next`.
- **Index warnings from calc** (render warnings and errors, at the calc line): the same analysis checks `xs[i]` in calc blocks. An index outside every possible length is an error ("xs[3] is always outside xs: the index is 3, and xs has 3 elements (indexes 0 to 2)"), or a warning under a condition (#663, 0.38.0); one outside for some inputs in their declared ranges is a warning ("xs[i] can be outside xs: the index is 0 to 10, and xs has 3 elements (indexes 0 to 2)"). An index under a condition that reads what it reads (`if i < len(xs) then xs[i] else 0`) is never warned about. `mean(xs)`, `min(xs)` and `max(xs)` warn the same way when `xs` can be empty (#547, 0.38.0); guard them with `if len(xs) == 0 then none else mean(xs)`. A control that offers fewer values than the input's calc range doesn't narrow it: declare the range the control allows (`input filing = 1 in 1..2`), or the values it offers as a finite domain (`input h = 10 in [10, 15, 20]`, #566), whose smallest and largest value bound the analysis.
- **`until`** is a live stop condition over `row`. Rows are made while it is false; **the row for which it is true is the last one shown**. So `from=y0` (year 0) with `until="row.year >= years"` shows years 0 to `years`. Without `until`, there are exactly `limit` rows.
- **`limit`** (required) is the most rows the generator may make: a whole number from 1 to 200. If `until` is still false at the limit, the rows stop there, a line under the control says so, and rendering gives a warning. Size it for the largest input: years 0..40 need `limit=41`. (It is not called `max` because `:::bars` already uses `max` for its scale.)
- **`every`** shows every Nth row (rows 0, N, 2N, …), and **always the last row**, so the final year appears. 1 to `limit`; default 1.
- The number of rows is live: rows are added and removed as inputs change. Columns, segments, colors and `limit` are constant.
- **Table:** 1–12 `::col` lines; the header is the bracket label. The first column is each row's header cell. `format` on the table is the default for columns without their own. `prefix` and `suffix` on a `::col` (#607) are literal text around each number of the column, up to 16 characters each, on numeric columns only: `::col[Amount]{value=row.amount format=int prefix="$"}` shows `$1,234`, and a negative number keeps its sign in front of the prefix (`-$1,234`). `good` and `bad` on a `::col` (#605) are conditions over `row` that color each cell and add ▲ / ▼, as on `:value`: `::col[Net]{value=row.net good="row.net >= 0" bad="row.net < 0"}`. `bad` wins, and an error in either is reported and gives that cell no tone. They work on string columns too. `caption=hidden` on the table keeps the title for screen readers and does not show it, for a table under a heading that already names it. All of these need matching renderer and runtime versions.
- **Bars:** the one `::bar` line is the template of every bar: with `value` a plain bar, or followed by `::segment` lines a stacked one. Its label is text with up to 4 live `{{expr | fmt}}` placeholders that read `row`, such as `::bar[Year {{row.year}}]`, or a string field: `::bar[{{row.name}}]`. Everything else (`direction`, `stack`, `labels`, `format`, `max`, `show`, colors, the text for screen readers) is as in a written chart. A second `::bar` line is an error.
- **Line:** 1–8 `::series` lines, one line each, with different labels; `color` defaults to the series' position. All series share one value axis: from min(0, smallest shown value) to max(0, largest), rounded out to a round step (2–6 labeled gridlines, never closer than `format` can show), or from a constant `min` and/or `max` (both: up to four equal steps, fewer when `format` couldn't tell four apart, as with `min=0 max=2 format=int`; with both ends closer than `format` can show, such as `min=9950 max=10050 format=compact`, the two end labels get the least extra precision that tells them apart, up to 15 digits: 9.95K and 10.1K, or 0.0 and 0.4 for `min=0 max=0.4 format=int`; values beyond an end are drawn at it). `max` alone must be greater than 0. `format` formats the value labels and the data table. Rows are spaced evenly by row number (so with `every` the last row may be closer to the one before); `x=expr` labels them, formatted with `xformat` (default `auto`; use `xformat=plain` for years, so 2026 doesn't read 2,026), otherwise they are numbered from 0. x labels are not required to increase. `xlabel` names the x column of the data table and appears under the axis (default `x` with `x=`, `Row` without). `show=expr` on a series is a document expression (it can't read `row`): while it is 0 the series leaves the drawing, the scale, the legend and the data table. A value that fails breaks its line at that row; a point with gaps on both sides is a dot. A missing number (#547) leaves the same gap without an error, and `—` in the data table. The picture is hidden from screen readers; they read a data table of the same rows, which "Show data" shows on screen.
- **Errors:** an invalid expression is an error at its line. When evaluation fails in `from`, `next`, `rows` or `until`, the rows stop there and the line under the control shows the error; a failing cell shows `⚠ message` in its cell (reported once per column); a failing bar value stops the drawing, as in a written chart.
- **Limits:** every step of every row counts toward the calc step limit (1,000,000 per update). A table counts its most shown rows (`limit`, or about `limit / every` + 1) times its columns, `good` and `bad` conditions and sort key toward 4,000 generated table cells per document; a generated chart counts its most shown bars times its segments toward the 2,000 bars and segments of all bar charts. A line chart counts its most shown rows times (series + 1) toward the same 4,000 generated table cells as tables.

## Visuals

```markdown
:::numberline[Title {{constexpr}}]{min=constexpr  max=constexpr  ticks=constexpr?  format=fmt?}
::point[Label {{constexpr}}]{value=expr  color=1..8?}
::range[Label {{constexpr}}]{from=expr  to=expr  color=1..8?}
:::
```

- 1–24 points and ranges. `ticks` is the step between tick numbers (at most 50 ticks); without it, or when no multiple of it lies in `min..max`, only `min` and `max` are numbered.
- A point outside `min..max` sits at the nearer end, drawn hollow; a range is cut at the ends and drawn hollow. Their text shows the real values. `from` may be greater than `to`.
- Points take colors 1 to 7 in turn by default; ranges take color 8.
- All number lines of a document together have at most 2,000 ticks and marks (a number line counts its ticks plus its points and ranges, so at most 74). They count in source order, including number lines inside `when` branches; a number line past the limit shows an error instead, and one refused for another reason uses none of it.

```markdown
::meter[Label]{value=expr  min=constexpr?  max=constexpr?  low=constexpr?  high=constexpr?  optimum=constexpr?  format=fmt?}
```

- A native `<meter>` (default range 0..1) with the formatted value beside it. Inline `:meter[Label]{…}` works in a sentence.
- `low`, `high` and `optimum` lie in `min..max`, with `low` ≤ `high`; the browser colors the bar by them.

```markdown
::grid[Label {{constexpr}}]{total=constexpr  filled=expr  columns=constexpr?  color=1..8?}
```

- `total` is a whole number from 1 to 400; `columns` from 1 to 20 (default: 10, or `total` if smaller). All grids of a document together have at most 2,000 cells; a grid past that shows an error instead.
- Grids count in source order, including those inside `when` branches. A constant-false branch still consumes the budget before it is removed, so a later visible grid can exceed the limit.
- `filled` is rounded and clamped to `0..total`. The text "N of M" under the grid is the accessible version.

```markdown
::triangle[Title]{a=expr  b=expr  angle=expr?  labels="a, b, c"?  format=fmt?}
::rect[Title]{width=expr  height=expr  labels="width, height"?  format=fmt?}
::circle[Title]{r=expr  labels="r"?  format=fmt?}
```

- Drawn to scale in a fixed box. The triangle has sides `a` and `b` with `angle` (degrees, default 90) between them; the third side is computed and shown.
- Sizes must be greater than 0, and the angle between 0 and 180; otherwise the text shows the problem and nothing is drawn.
- `labels` names the sides: 1–8 letters, digits or spaces each. A text line under the shape gives every size.

## Flowcharts

```markdown
:::flow[Title {{constexpr}}]{direction=down|right?}
::node[Label {{expr | fmt?}}]{id=id  shape=box|round|diamond?  active=expr?}
::edge[Label {{expr | fmt?}}?]{from=id  to=id  active=expr?}
:::
```

- Node ids are unique. Edges may name nodes declared later.
- Node and edge labels are plain text, up to 80 characters, with up to 4 **live** `{{expr | fmt?}}` values; `\{{` is a literal `{{`. They count toward the document's 256 label expressions.
- `active` highlights the node or edge (nonzero is on). An evaluation error (such as division by zero) leaves it off and is reported there; an invalid expression is an error for the whole flow.
- Up to 40 nodes, 80 edges, 12 layers and 8 nodes per layer. An edge back to an earlier node is drawn dashed.
- Screen readers get a list of the steps and where each leads; highlighted items read "(current)".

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

::quiz-submit[Label?]{seed=inputname?  start="text"?  retake="text"?}
```

- `type=number` needs exactly one `:answer` and no choices. `single`/`multiple` need at least one `::choice` and no `:answer`; `single` also needs at least one `correct` choice.
- One button per group moves through Start → Check → Retake (#301). Before Start the questions are hidden behind a "Quiz · N questions" line. The Check label is the submit's label ("Check" without one); `start` and `retake` set the other two labels (defaults "Start" and "Retake").
- At Start the group takes a snapshot of the inputs its questions, answers and conditions read; its questions and `:answer`'s expected value are computed from that snapshot, so later input changes don't affect a started quiz (a note says the inputs changed; Retake takes the new ones).
- `relative` and `correct` are flags: bare or `true` turns them on, `false` off.
- `points` defaults to 1; the older `:answer[…]{points=literal}` is an alias for the question's points.
- `seed` names an input without a reader control; each submit group has its own. It is drawn into the group's snapshot at Start and Retake and never changes the document's inputs.
