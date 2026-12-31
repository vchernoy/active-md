---
name: activemd
description: Author, revise, or validate ActiveMD interactive Markdown documents with Calc formulas, live controls, and computed results. Use when a user asks for ActiveMD, a Markdown calculator, or help fixing an ActiveMD document.
---

# Author an ActiveMD document

To reuse this skill, copy the whole `activemd/` directory into a skill location supported by your agent. No bundled scripts or credentials are required.

Deliver a standalone Markdown file unless the user requests a different host format. Preserve existing document conventions and the reader's language.

1. Identify the question a reader wants to answer. State units, assumptions, and what the model leaves out. Choose a small case with a known answer.
2. Put editable quantities in a fenced `calc` block as `input` declarations with realistic defaults and ranges. Define names once, before use. Keep formulas in Calc. Do not add scripts, JSX, or raw HTML.
3. Bind controls to input names. Inline bracket labels provide accessible names, so include visible units and context in the sentence. A slider shows its own number; add `output=none` only if you show the value elsewhere with `:value`. Explain the result in words.
4. Guard domain errors such as division by zero with `if … then … else …`. Both branches need compatible types. When a result is undefined, explain why and avoid presenting zero as an observed value. Since 0.38.0, return `none` for it, as in `if len(xs) == 0 then none else mean(xs)`: the page shows a dash, a line chart leaves a gap, and `:::when[isNone(x)]` can hold the explanation. Test it with `isNone(x)`, or give a fallback with `x ?? 0`, before a condition, a comparison or an action reads it. On 0.37.0 and older `none` is an error.
5. Check the document and report what you verified. Keep private data local. Share or upload only when requested.

## Choosing checkboxes

For independent settings, use matching renderer and runtime versions that support numeric checkboxes (0.33.0 or later). Declare each flag as a separate numeric input with a default of 0 or 1, e.g. `input member = 0 in 0..1`. Use `:checkbox[Apply member discount]{input=member}` inline.

To group flags, put one `::checkbox[Label]{input=name}` per line inside `:::checkboxes[Legend]` and close with `:::`. See [bike rental](https://github.com/vchernoy/active-md/blob/main/examples/numeric-checkboxes.md).

For a subset of distinct values in one array, use [the singular group](https://github.com/vchernoy/active-md/blob/main/examples/order-extras.md) with `::option` children.

## Presets and comparisons (0.34.0+)

Use a button to change several declared inputs on a click. For example, `::button[Swap]{apply="{a: b, b: a}"}` exchanges two inputs atomically. On a linked control, use `event.value` for the proposed value and the input name for its old value. Pass the proposed value explicitly to named functions. Programmatic changes do not trigger further actions. Keep shared logic in a pure Calc function. Check every target name and its domain, and test a rejected edit as well as a successful action. Use `:value` for a calculated result, with `prefix` or `suffix` for a unit (`:value[net]{format=int prefix="$"}` reads `-$833`), and `prefix`, `suffix` and `help` on numeric edits for units and short instructions. See [Compare two fund fees](https://github.com/vchernoy/active-md/blob/main/examples/compare-fees.md).

Use a labelled `:::controls[Title]` group for related standalone controls and results. Give each result its own paragraph, e.g. `Total (USD): :value[total]`. In 0.38.0, put short Markdown prose, links and charts inside the same group; use a longer outer fence (`::::controls`) around a nested chart. For a visible list use `:::select[Title]{input=choice size=4}`. With `multiple`, bind an array of distinct numeric choices. Prefer checkbox groups for short multi-select lists on touch screens. The [portfolio example](https://github.com/vchernoy/active-md/blob/main/examples/linked-allocation.md) demonstrates linked sliders and conditional editing.

For [two saved offers](https://github.com/vchernoy/active-md/blob/main/examples/compare-offers.md), use record inputs `a` and `b` with the same constraints as the draft controls. Give `draft` exactly the field names of those controls. Save with `apply="{a: draft}"` and restore with `apply="a"`. Test that swapping both slots keeps the draft intact. Keep each payment calculation in one function. For monthly payments using an annual percentage, pass `rate / 1200` and `years * 12`. Check a zero rate and round only the displayed result.

## Structured data (0.36.0+)

Check the target package versions first. Give empty typed arrays a shape, e.g. `input lots = [] in array[..10] of {fund: number, qty: 1..}`. Since 0.38.0 list the allowed values of a field in place of its type: `{ticker: tickers, qty: 1..}`, or `{ticker: ["VOO", "BND"], qty: 1..}`. Use whole-input patches. Keep order and repeated purchases. Use `assert` for declared bounds, never to validate live reader choices. Since 0.38.0, `assert len(rates) == len(terms), "one rate per term"` adds a message, a string literal of at most 300 characters. Since 0.39.0, `all(for x in xs do x > 0)` and `any(…)` test every element or at least one; on 0.38.0 use `sum(for x in xs do x <= 0) == 0`. Since 0.46.0: record patterns in statements, parameters and loops (`for { x, y } in pts`, `fn cost({ qty, price }) qty * price`), and `_` for an unread parameter or loop element (`for _ in range(1, n)`) or a required but unused field (`{ x, y: _ }`). For live feedback pair `require` and a literal `message` on the owner of `apply`. An edit sees the proposal as `event.value`. For stable display ordering add `sortBy=row.qty order=desc` to a generated table. Test ties, rejection, reset and restored state. See examples/etf-lots.md and examples/lot-editor.md for guarded actions, and examples/etf-portfolio.md and examples/plan-labels.md for sorted tables. For bilingual labels use a string result such as `label = if ru then "Да" else "Yes"` and `:value[label]` or a table cell without numeric formatting. Bind string choices to a radio, select, checkbox group or list box. Use buttons for record choices as in examples/ticker-choice.md. Bind numeric controls to numbers only. See examples/plan-labels.md.

For free text use `::edit[Name]{input=name}` with a string input. For a catalogue, declare a constant array of records named funds with string ticker and name fields. Declare `tickers = for f in funds do f.ticker` and `input fund = "VOO" in tickers` if VOO is a member. Use `:::select[Fund]{input=fund options=funds}` with one `::option{value=row.ticker label=row.name}` and close with `:::`. The same template supports radio, array checkbox groups and list boxes. Avoid live catalogue dependencies. Use examples/etf-portfolio.md for unique positions and examples/etf-lots.md for repeated purchases. Test empty state, row deletion and restored inputs.

For [editing a sorted table](https://github.com/vchernoy/active-md/blob/main/examples/lot-editor.md), use a draft form outside the generated rows. Give each purchase a stable ID. Guard load, save and delete with a unique match. Allocate the next ID in the same action that appends the lot. Verify that editing changes its sort position, deleting a matching ticker leaves its other lots intact and adding after removal gives a fresh ID.

## Local Calc modules (0.37.0+)

Use a local module to compare several scenarios with the same calculation. Keep each module inside one Calc fence. Import earlier modules by name at the start and finish with an explicit `export {payment, interest}` list. Imports perform no network or file reads. All source and data in a shared document must be safe to disclose.

For a self-contained example with data, put an illustrative array in a local module and import that module by name into a second module. Export just the functions and values the document uses. State the data units, time interval and source. Keep the example runnable without a file server. Only use external modules if the host explicitly supplies them. See [real growth](https://github.com/vchernoy/active-md/blob/main/examples/real-growth.md).

For financial calculators, specify payment timing and the period of each rate. A 5% input uses 5 with `pct` and 0.05 with `percent`. To test inflation adjustment, set interest equal to inflation and check that purchasing power stays constant. Check an empty position list and an edited quantity in the [editable ETF example](https://github.com/vchernoy/active-md/blob/main/examples/etf-portfolio.md).

Bind controls to document inputs. Use `module loan = mortgage with {principal: amount, rate: annualRate}` to follow edits. Call `loan()` for the default term and `loan({years: 20})` to override it for just one calculation. Only fully bound instances expose results directly as fields. Check both cases after an edit. See [Mortgage terms](https://github.com/vchernoy/active-md/blob/main/examples/mortgage-modules.md).

## Names in charts (0.38.0+)

Since 0.38.0 a chart label can show a Calc string, so keep names in the data once: `::bar[{{row.name}}]{value=row.amount}` beside `::col[Name]{value=row.name}`, or `::slice[{{fund.name}}]{value=fund.amount}`. Build a name from a live number in Calc with `join("2022-", text(last, "plain"))`, always with a format; compare the numbers, never their text. Never put a number format on a string. Other bracket labels take constant strings only. On 0.37.0 and older a string there is an error; type the name in the label.

## Units in generated tables (0.37.0+)

These need a renderer and runtime of 0.37.0 or later; on older versions the attributes are errors, so keep the unit in the column header there. Put a unit around the numbers of a generated table column with `prefix` and `suffix` on `::col`, e.g. `::col[Amount]{value=row.amount format=int prefix="$"}` or `suffix=" %"`. Both are literal text of up to 16 characters, for numeric columns only. A negative number reads `-$1,234`. When a heading right above a generated table already names it, add `caption=hidden` to `:::table`: the bracket title is still required and stays the table's name for screen readers. See examples/household-budget.md.

Since 0.38.0, `good` and `bad` on `::col` color a cell by its row, as on `:value`: `::col[Net]{value=row.net bad="row.net < 0"}`. On 0.37.0 and older they are errors.

## Worked example

Copy the contents of the outer fence into `example.md`, including the inner Calc fence.

````markdown
# How long will the download take?

Assume a constant speed, decimal megabytes and no protocol overhead.

```calc
input size = 300 in 1..10000
input speed = 8 in 1..100
seconds = size * 8 / speed
```

File size: :edit[File size in MB]{input=size} MB.

Speed: :slider[Speed in Mbps]{input=speed step=1} Mbps.

The download takes **:value[seconds]{format=fixed:1} seconds**.
Each megabyte contains eight megabits. Doubling the speed halves the time.
````

## Check the result

Run `npx @vchernoy/activemd check example.md` (Node.js 18 or later): it prints `OK`, or each message with its line and column. It checks with the renderer of its own version, so if the host uses 0.38.0 or later, name the host's version, for example `npx @vchernoy/activemd@0.38.0 check example.md`. In a built active-md checkout, use `npm run check -- example.md`.

Where the messages must not be logged, or for a host older than 0.38.0, run this from a project with the host's `@vchernoy/remark-active` installed. It prints only the locations, without document text or reader values.

```sh
node --input-type=module - example.md <<'JS'
import { readFileSync } from 'node:fs';
import { renderActive } from '@vchernoy/remark-active';
const { messages } = renderActive(readFileSync(process.argv[2], 'utf8'));
for (const { severity, line, column } of messages) {
  console.error(severity, line ?? '?', column ?? '?');
  if (severity === 'error') process.exitCode = 1;
}
JS
```

Inspect the flagged locations locally, correct errors, review warnings and rerun. In the host preview, change a control and check a boundary against an independent calculation. For this example, 300 MB at 8 Mbps takes 300 seconds, at 16 Mbps takes 150 seconds, and at the lower limit of 1 Mbps takes 2,400 seconds. Verify that the visible speed and result both change.

If the renderer or preview is unavailable, check names, ranges, bindings and sample arithmetic manually. Say which checks remain unverified.

For more syntax, see the [controls reference](https://github.com/vchernoy/active-md/blob/main/docs/CONTROLS.md) and [working documents](https://github.com/vchernoy/active-md/tree/main/examples). Check support in the target version before using newer features.
