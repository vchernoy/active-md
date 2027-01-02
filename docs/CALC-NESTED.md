# Calc nested data: arrays of records, arrays of arrays, records holding arrays

Status: **implemented** (#492): milestones 1–4 (0.28.0–0.31.0) and the length analysis (0.32.0,
0.35.0). Still open: the evaluation shortcuts in "Lengths", and the
open questions below. The note was written as the design; the details follow. Milestone 1, arrays of records with numeric fields, is **implemented in
0.28.0 (#507)**. Milestone 2, record state for `fold` and `scan`, is **implemented in 0.29.0
(#482)**: the 530A acceptance test compares one `scan` with the 39 names it replaces. Milestone 3,
tables from computed rows, is **implemented in 0.30.0 (#517)**, and extended to generated bar and
line charts (**0.32.0**). Milestone 4 comes in three steps;
step 4a, `fold` and `scan` over arrays of records, is **implemented in 0.31.0**: the
S&P acceptance test compares one record `fold` with the max-then-find-the-year calculation it
replaces. Step 4b, records holding arrays, is **implemented in 0.31.0** too: the tax
acceptance test compares four filing statuses as records holding `rates` and `starts` with the
per-status arrays chosen by an `if` chain. Step 4c, arrays of arrays, is **implemented in
0.31.0** as well, so milestone 4 is implemented: ragged literals, `m[i][j]`, `for` bodies
that give arrays, `fold`/`scan` with an array state, functions, `==` and `in` on them, and host
results (`element: 'array'`). Milestone 1 shows the "always 0" length warning only for lengths known from the text
(literals, `for` without a filter over one, and names of such arrays). The part of the analysis of
possible lengths in "Lengths" that `rows=` needs is implemented (0.32.0; see "What is built"
there). Index checks and narrowing on `len(xs)` are implemented too (0.35.0; same section);
the evaluation shortcuts are not. It builds on
[CALC-ARRAYS.md](CALC-ARRAYS.md) (arrays of numbers, phase 1), [CALC-RECORDS.md](CALC-RECORDS.md)
(records, phases 1–5) and [CALC-LOOPS.md](CALC-LOOPS.md) (`fold`/`scan` as syntax, no functions as
values). It turns CALC-ARRAYS' "A first slice" into a specification and organizes it into
milestones. `yield` (CALC-LOOPS) is out of scope.

## Why

Real documents carry several numbers per item, or several items per number, and today must
spell each one out by hand:

- **530A → Roth (ActivePress):** a hand-written chain from `y18` through `y57`, each year a
  record `{ age, b, a, c, u, t, total, done }` (#482). The tax brackets per filing status are four
  hand-written arrays chosen by an `if` chain.
- **S&P 500 rolling windows:** three parallel arrays (`drip_rates`, `price_rates`, `cash_rates`)
  indexed by the same start year, and a second pass to find the year of the best window, because a
  fold can carry only one number.
- **Matrices and tables of rates:** a table by age and year, or a bracket table per status, has no
  shape in calc today.

## The rules in one place

1. **Types.** A value is a number, a string (0.36.0), a record or an array. A record's fields and
   an array's elements can be any of these, nested. Every element of one array has the **same type**:
   numbers, records of one exact shape, or arrays whose elements share a type. Length is not part
   of the type, so arrays of arrays may be ragged (`[[1, 2], [3]]`).
   **But the analysis knows every length an array can have** (see "Lengths"): a use that fails
   for every possible length is an error before evaluation and render, and one that fails for
   only some (inputs decide) is a warning to the author, then an error value at evaluation.
2. **No functions as values** (CALC-LOOPS). Iteration is `for`, `fold … for` and `scan … for`.
   There is no `map`, `filter`, `reduce` or lambda.
3. **Access chains.** `xs[i]`, `r.f`, and any chain of them: `rows[i].bal`, `m[i][j]`,
   `b.starts[2]`, `statuses[filing].starts[k]`.
4. **Inputs stay numbers or arrays of numbers.** Nested data is computed, never typed in by a
   reader. (Superseded in 0.36.0: string, record and structured inputs, such as
   `input lots = [] in array[..10] of {fund: 1..5, qty: 1..100}`, are described in
   [DESIGN.md](DESIGN.md) §4.8, "Structured input constraints".)
5. **Numeric sites stay numeric.** `:value`, `when`, attributes and charts still need a number:
   `:value[rows[0].bal]`, not `:value[rows]`.

## Examples

```calc
// An array of records, and reading it
windows = for s in starts do { start: s, drip: rate(drip_x(s)), price: rate(price_x(s)) }
n = len(windows)
first_drip = windows[0].drip
drip_avg = mean(for w in windows do w.drip)

// An array of arrays
m = [[1, 2, 3], [4, 5, 6]]
corner = m[1][2]                        // 6
row_sums = for row in m do sum(row)     // [6, 15]

// Milestone 4b: records holding arrays, and an array of them (1e20 closes the top bracket)
single = { rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 12400, 50400, 105700, 201775, 256225, 640600, 1e20] }
statuses = [single, joint, head, separate]
brackets = statuses[filing - 1]
fn tax(x, b) fold t = 0 for i in range(0, len(b.rates) - 1) do
  t + b.rates[i] / 100 * max(0, min(x, b.starts[i + 1]) - b.starts[i])
owed = tax(income, brackets)
```

Milestone 2: 530A with a numeric source and record-state `scan`:

```calc
// Ages 19–57; the table shows the age-18 initializer first: from=y18 rows=years (milestone 3, #517).
years = scan y = y18 for age in range(19, 57) do nextYear(y)
final = years[len(years) - 1]
done = final.done
```

Milestone 4a: with loop sources that contain records, S&P rolling uses a record-state `fold`:

```calc
// The best window and its year in one pass (argmax, #483)
best = fold b = windows[0] for w in windows do if w.drip > b.drip then w else b
best_year = best.start
```

## Types

- **Written as:** `number`, `{ f: T, … }` (an exact shape, as in CALC-RECORDS), and `[T]`, an
  array of `T`. These spellings are for messages; there are no type annotations in calc.
- **Literals.** `[e1, e2, …]` gets the type of its elements, which must all match:
  `[{ a: 1 }, { a: 2, b: 3 }]` is an error at the second element ("every element of an array has
  the same type: element 1 is { a }, element 2 is { a, b }"). Records match only with the same
  fields; there is no common-fields rule (CALC-ARRAYS alternative B stays rejected).
- **The empty array `[]`** fits any array type, as today. Its element type comes from where it is
  used (`if n > 0 then rows else []`). A name whose value is only ever `[]` keeps its warning.
- **`if` branches** must have the same type, as for records (CALC-RECORDS phase 2): two arrays of
  records of different shapes are an error at the second branch.
- **`for x in xs do e`** binds `x` to an element of `xs`, of `xs`'s element type, and gives `[T]`
  where `T` is `e`'s type. A filter (`if c then e`) is unchanged.
- **Functions** infer array types like everything else (CALC-RECORDS phase 2: Hindley–Milner
  over a closed set of constraints). An array type carries its element type, which can be a type
  variable with the fields read from it, so `fn total(rows) sum(for r in rows do r.bal)` accepts
  an array of any records that have a numeric `bal`. Each call is checked with fresh copies, as
  today.
- **Depth.** Types nest at most `MAX_TYPE_DEPTH` (64) levels, as records do now.

## Lengths

A length is not part of the type, but the analysis knows **every length an array can have**,
whenever that set can be bounded, and checks its uses before anything runs. Only what it cannot
bound is left to evaluation.

### Possible lengths

The analysis carries, beside each array's type, the set of lengths it can have:

- **One length** (known): a literal `[a, b, c]` (3); each literal element that is an array has
  its own (`[[1, 2], [3]]`: 2 outside, 2 and 1 inside); `range(a, b)` with constant ends;
  `for x in xs do e` without a filter, and `scan … for x in xs`, have `xs`'s lengths.
- **A condition that folds** (it reads no input, even through other names: `flag = 1`,
  `flag = price > limit` with constant `price` and `limit`) chooses one branch before anything
  runs, so the `if` has that branch's lengths. The other branch is still type-checked; its length
  plays no part.
- **A condition that depends on an input** gives the union of its branches' lengths:
  `input flag = 0 in 0..1`, `xs = if flag then [1] else [1, 2]` has length 1 or 2. Such an `if`
  is accepted; branches of different lengths are never an error by themselves.
- **From input ranges:** `range(1, n)` with `input n = 5 in 1..200` has a length from 1 to 200.
  A finite domain (`input h = 10 in [10, 15, 20]`, #566) counts as its smallest to largest value
  for now, so `range(1881, 2026 - h)` has 126 to 136 elements; the list itself isn't used yet. The same
  holds for a list inside a constraint (`in {h: [10, 15, 20]}`, #578, 0.38.0).
  An array input has a length from its declared bounds (0 to `MAX_ARRAY_INPUT_LENGTH`).
- **A filter** (`for x in xs if c then e`) gives a length from 0 to `xs`'s largest length.
- **Through names, record fields, array elements and function results,** lengths follow the
  value they resolve to, where the simplifier can follow it, as constant folding does today.
- **Unbounded** only where none of this applies; such a use is checked at evaluation.

Sets are kept as a short list of values or as an interval; past 16 values a list becomes its
interval, so the analysis stays cheap.

### What is built (0.35.0; the `rows=` warnings since 0.32.0)

The analysis is in `packages/calc/src/`: `length-analysis.ts` has the table of rules, one for each
kind of expression, and the `length-*.ts` modules next to it do one job each; `lengths.ts` has what
the rest of Calc asks of it. It evaluates a program abstractly, before anything runs: a number is an
interval (with a special case for direct safe integer offsets, so `range(n, n + 4)` always has 5
elements), an array is the interval of its lengths (as one interval: no lists of values) and the
union of its elements, and a record holds its fields, lazy as in evaluation. Every array-valued
expression in a program gets a length, not only `rows=`.

What it follows:

- literals (their element count, and each element's own length for arrays of arrays);
  `range(a, b)` whose ends are constants, inputs with a declared range (a finite domain, #566,
  as its smallest to largest value), or sums, differences,
  constant multiples, `min`/`max`/`floor`/`ceil`/`round` of those;
- `for` over a bounded source: the source's lengths, or from 0 with a filter or a left-out element;
  `scan` over a bounded source; the `for` name is an element of the source (`for i in range(0, 4)`
  gives `i` from 0 to 4);
- `if`: a condition the analysis decides (constants, comparisons whose intervals don't overlap,
  even through names) picks its branch; otherwise the union of the branches;
- blocks and their locals, document names, record fields (`b.rates`, `rows[i].a`, a field of a
  function result), array elements (`g[1]` of an array of arrays), and **function results**: the
  body is analysed at each call with the arguments' values, lazily as evaluation reads them (calc
  has no recursion; a guard stops it anyway, and the analysis has a step budget);
- array inputs use their declared length bounds. The fallback is 0 to
  `MAX_ARRAY_INPUT_LENGTH` (256). UI choices are invisible to Calc. An exact
  declared length can fold even when the elements are reader-controlled.

An `assert` (#553) whose expression indexes outside an array reports the index check's message
("assertion failed: xs[5] is always outside xs: …"). Assertions never narrow lengths for later code.

`Session.lengthOf(name)` gives the interval of any array name (a document array, a record's
array field such as `b.rates`, an array input), with `element` for the elements of an array of
arrays: `g = [[1, 2], range(1, k)]` with `input k = 4 in 2..4` has `{ min: 2, max: 2, element: { min: 2,
max: 4 } }`. `CompiledRows.rowsLength()` and `possibleLength` use the same analysis; for
`rows=` an array input still gives no bound.

**`len(xs)` folds** to a constant when the length is known (smallest = largest) and making `xs`
can't fail (its elements are numbers the analysis proves finite, inputs, constants, records,
whose fields are lazy, or such arrays). `xs = [a, a + 1, 3]` makes `len(xs)` 3 even with an
input `a`, so `range(0, len(xs))` is bounded and an option `value=` or a `limit=` of `len(xs)` is
a constant. `len([1 / d])` doesn't fold: with `d = 0` it is the division error, as before.
Getting there must not fail either: `len(rows[2].a)` with a one-element `rows` doesn't fold (the
read of `rows[2]` is the error). The analysis uses only what floating-point evaluation guarantees:
intervals computed with the evaluator's own operations, never cancellation of inputs
(`a + 0.1 - a == 0.1` is not decided, since it is 0 for `a = 0.2`); the one exception is a direct
whole offset between range ends (`range(n, n + 4)` has 5 elements), and `len` of it still doesn't
fold, since `n` may not be whole (with `n = 2.5` it is the range error). A property test checks
folded `len` against an unfolded count on random programs and inputs.

**Index checks** (positioned diagnostics, see "Checks"): for `xs[i]` with a known length,

- an index outside every possible length is an **error**: `xs[1] is always outside xs: the index is
  1, and xs has 1 element (indexes 0 to 0)`; an index that is never whole: `xs[0.5] never reads an
  element: an index must be a whole number`; inside a function, at the call that causes it: `in
  at(…): a[i] is always outside a: the index is 5, and a has 2 elements (indexes 0 to 1)`. Under a condition, or in a loop that may have no elements, it may
  never run, so there it is a warning (#663, 0.38.0);
- an index that is outside for some inputs is a **warning** (a render warning in documents): `xs[1]
  can be outside xs: the index is 1, and xs has 1 to 2 elements`. It is given only when both ends
  of the index and of the length are reached for some inputs, the index and the length don't depend
  on the same input (`xs[n - 1]` with `xs = range(1, n)` is never warned about), and no condition
  the index is under reads what the index or the array reads. So a guarded index is never warned
  about, whatever the guard;
- `xs[len(xs) - k]` (a whole constant `k`, the same array name on both sides) follows the length,
  so it is checked against the length alone: with `xs = range(1, n)` and `n in 0..5`, `xs[len(xs) -
  1]` warns "xs[len(xs) - 1] can be outside xs: xs has 0 to 5 elements, so the index is -1 when xs is
  empty"; under `if len(xs) > 0` it says nothing. Other indexes that depend on the same input as
  the length (`xs[n - 1]`) are never warned about, even where they can fail;
- evaluation is unchanged: such an index is still an error value at run time, for the inputs
  where it is outside.

**Empty arrays (#547, 0.38.0):** `mean`, `min` and `max` of one array need an element, so the same
analysis checks them, at the call, and gives a **warning** when the array can be empty: with `xs = range(1, n)` and `n in 0..5`, "xs can be empty; mean needs at least one element (guard it: if len(xs) == 0 then none
else mean(xs))". An array that is always empty is a warning too ("xs is always empty; …"), not an error, since
the rest of the page works. It is given only when the length 0 is reached for some inputs, so a filtered
`for`, an array input or a length read from an element by an index says nothing. Nothing is said under any
condition, nor in the body of a `for`, `fold` or `scan`: those can be guards in ways the analysis doesn't
follow (`if total > 0` with `total = sum(xs)`, or `x / max(xs)` for each `x in xs`). In a function, it is
reported at the call, so a function that is only called under a condition says nothing. `mean(xs) ?? 0` is no
guard: the mean of an empty array is an error, not a missing number.

**Narrowing:** `len(xs)` compared with a constant (`>`, `>=`, `<`, `<=`, `==`, `!=`, either side),
`not`, and `and`/`or` of such tests narrow the length in the branch they guard, in the right side
of `and`/`or`, and in a `for` body after its filter. `if len(xs) > 2 then xs[2] else 0` gives
nothing; a branch the tests rule out is not analysed (`if len(xs) > 5 then xs[5]` with at most 3
elements is no error). Other guards (`if i < len(xs) then xs[i]`) don't narrow; they only silence
the warning, as above.

It is still used for the two `rows=` render warnings at the control:

- **`rows` is always empty** (largest length 0): "rows is always an empty array, so nothing is
  shown" (or "so only the from row is shown").
- **Without `until`, `rows` can be longer than `limit` allows** (largest length, plus 1 for `from`,
  above `limit`): "rows can have up to N elements, more than limit=L shows; the rows past the limit
  are cut without a note (raise limit to N, or add until=)". With `until`, the array may stop
  earlier, so nothing is said before render; at render, rows cut at `limit` with `until` still
  false give the note and the warning, as with `next`.

What is **not** built: inputs without a range; `/`, `^`, `%` and other operators in a range end
or an index (no bound, so no check); lists of possible values (only intervals, so an element of a
ragged literal has the union of the lengths: `[[1, 2], [3]][1][1]` is not found); the option count
of a checkbox group (the remark side knows it, calc doesn't); the "when" of a warning (which input
values make it fail); `fold` and `scan` states (unknown inside the body); index and empty-array checks in host
expressions (`:value`, `{{…}}`, `rows=`), which are compiled apart from the program; the length
warnings for `==`/`in` beyond what they did before; and the evaluation shortcuts (index checks
skipped, arrays made at their final size, cost estimates from the largest length).

### Checks

**This section is the target design.** What exists is in "What is built" above. Not built yet:
warnings that name *when* they fail ("outside xs when flag is 1"; the built warning gives the index
and length ranges instead); the message wording below (the built messages are "xs[1] is always
outside xs: …" and "xs[1] can be outside xs: …"); the evaluation shortcuts; and narrowing beyond
`len(xs)` compared with a constant.

A use that depends on the length is checked against every possible length:

- **Fails for every possible length: an analysis error,** positioned, before evaluation and
  render. `flag = 1; xs = if flag then [1] else [1, 2]; y = xs[1]` is an error at `xs[1]`
  ("xs has 1 element here: flag is 1"). So is `xs[5]` when `xs` has 1 or 2 elements.
- **Fails for some possible lengths: an analysis warning** for the author, before publishing,
  naming when it fails: with `input flag`, `xs[1]` warns "outside xs when flag is 1 (xs has 1
  element)". At evaluation, with those inputs, the same place is an error value, as an index out
  of range is now. The page still renders, and the author has been told.
- **Fails for no possible length: nothing,** and evaluation skips the run-time check.
- **Guards narrow the lengths.** Inside `if len(xs) > 1 then xs[1] else 0`, the analysis knows
  `xs` has more than one element, so the guarded `xs[1]` needs no warning. Narrowing covers
  `len(xs)` compared with a constant (`>`, `>=`, `<`, `<=`, `==`, `!=`), `and` of such tests, and
  the `else` branch of each; nothing more general.

The checks are: `xs[i]` with a constant `i` (or an `i` whose range is known, such as a `for`
variable over `range(0, len(xs) - 1)`), outside `0 … len - 1` or not whole. Comparisons use
lengths only to know their result early (see "Operations").

- **`len(xs)` of a known length folds to a constant,** so it can bound an input or size a chart.
- **Evaluation uses known lengths too:** an index proven in range needs no run-time check, an
  array of known length is made at its final size, and the static cost estimate counts the
  largest possible length instead of `MAX_ARRAY_LENGTH`.

## Operations

| Operation | On | Result |
| --- | --- | --- |
| `xs[i]` | any array | the element (an error value when `i` is out of range or not whole, as now) |
| `r.f` | any record | the field, as now, also when the record came from an array |
| `len(xs)` | any array | a number |
| `sum`, `mean`, `min`, `max` of one array | arrays of numbers only | a number. On other arrays: an error that suggests a column, such as `sum(for r in rows do r.bal)` |
| `for`, `fold … for`, `scan … for` | arrays of numbers or of records (milestones 1, 2 and 4a); arrays of arrays in 4c | see "Types" and "Phases" |
| `x in xs`, `x not in xs` | `x` of the element type | a number (0 or 1), using `==`; an element of another length is simply not equal |
| `a == b`, `a != b` | two values of the same type | structural: records field by field (as now); arrays by length, then element by element |
| `range(a, b)` | numbers | an array of numbers, unchanged |

- **Array equality** is new. It is needed for `in` on arrays of arrays, and for `==` on records
  that hold arrays.
  - **Only types must match.** Two arrays of the same type are comparable whatever their
    lengths; `[1] == [1, 2]` is `0`, not an error. Different types are not comparable and are an
    analysis error, as for records: a number against an array, an array of numbers against an
    array of arrays, arrays of records of different shapes.
  - **Lengths are compared first.** When they differ the result is `0` and **no element is
    read**, so `[{ bal: 1 / d }] == [{ bal: 1 }, { bal: 2 }]` is `0` whatever `d` is.
  - **Equal lengths:** elements are compared in order, and every element is read even after a
    difference, as record equality (#327) reads every field. The first error in that order is the
    result, so `[1, 1 / d] == [2, 3]` with `d = 0` is the division error, not `0`.
  - **A result the analysis knows is used,** like any constant: it folds, so it can bound an
    input or pick an `if` branch before anything runs. Folding never hides an operand's error:
    arrays are strict, so an operand that can fail while it is made (`[1 / d]` with an input `d`)
    is still evaluated, and its error is the result; only when it can't fail does the comparison
    fold to `0`. So `[1 / d] == [1, 2]` is `0` for `d ≠ 0` and the division error for `d = 0`.
    Lazy record fields are different: an unread field is not part of making the array, so
    `[{ bal: 1 / d }] == [{ bal: 1 }, { bal: 2 }]` is `0` either way.
  - **A result known from lengths alone is also a warning,** since it is almost always a
    mistake: `arr2 == arr5` with lengths 2 and 5 warns "always 0: arr2 has 2 elements, arr5 has 5",
    and `[1, 2] in [[1], [2], [3]]` warns "always 0: [1, 2] has 2 elements, every element of the
    array has 1". It is not an error: the same comparison is meaningful in general code (a
    function called with arrays of different lengths, a search in a ragged array), and the
    answer `0` is right. When only some elements of an `in` have another length, there is no
    warning: those elements are simply not equal. A result known from constant values (`[1, 2]
    == [1, 2]`) folds without a warning, as `2 == 2` does today.
  - Every compared node costs a step, nested and empty arrays included, so comparing shared
    structures stops at the step limit.
  - Tests pin: unequal lengths (known and unknown, with a field error inside: `0`, no error),
    equal lengths with an early difference and a later error (the error), equal values, the
    length-only warning for `==` and `in`, no warning for a partly ragged `in`, and a length-only
    comparison whose operand can fail while it is made (`[1 / d] == [1, 2]`: the warning, `0`
    for `d ≠ 0`, the division error for `d = 0`).
- **No element-wise arithmetic.** `[1, 2] * 3` stays an error (CALC-ARRAYS question 1 is about
  mixed arrays and is not needed here). Write `for x in xs do x * 3`.
- **Not in this design:** sorting, `first`/`last`, slicing, `zip`, `concat`, patterns over
  arrays. Each can come later without changing these rules. Destructuring in `for`
  (`for { age, total } in years`) came with #809 (CALC-LOOPS "Record patterns in `for`").

## Evaluation

- **Run-time values** already exist: numbers, lazy records (CALC-RECORDS phase 2) and arrays of
  numbers. An array's items become any value.
- **Arrays stay strict, records stay lazy.** Making an array evaluates every element, as now.
  An element that is a record is made with its fields unevaluated, as any record is. A field is
  evaluated when something reads it, once.
- **An error in an element** is the array's error, as now ("depends on an error in xs"). An error
  in a record field inside an array appears only where that field is read, as for any record.
- **Steps:** one per element made and one per record made, as now for numbers and records; field
  reads cost what their expressions cost. Since values are immutable, `[x, x, x]` shares `x`;
  nothing is copied.
- **Document records holding arrays** keep CALC-RECORDS phase 1 flattening:
  `b = { rates: [...], n: 7 }` gives the number name `b.n` and the array name `b.rates`, the way
  `q.state.balance` is a name today.
  So constant folding and live dependencies stay per field.
- **Document arrays of records or of arrays** are array names, as arrays are now: evaluated where
  they are used, and memoized per pass (#481).

## Host API

- `session.get(name)` for an array of numbers is unchanged: `{ kind: 'array', items: number[] }`.
- For an array of records or arrays it returns the whole value, frozen and evaluated:
  `{ kind: 'array', element: 'record' | 'array', items }`. An item is a number, a frozen array of
  items, or a frozen plain object of the record's fields in written order.
  - Building it evaluates every field it shows, so a field error makes the whole result that
    error, naming the place (`rows[3].bal: division by zero`).
  - Shared parts can make a short program describe a huge value (`a = [b, b, …]`, `b = [c, c, …]`),
    even with no numbers in it (`c = []`). So building a host result counts **every node it
    writes**: each number, each array (empty ones included), each record and each record field.
    Each node costs a step, and the result stops at `MAX_HOST_ITEMS` (100,000) nodes with an error.
    Sharing is not preserved in the result: a part written twice counts twice, so the bound holds
    whatever the shape.
- A document record holding an array: `get('b')` is `{ kind: 'record', fields: ['rates', 'n'] }`
  as now, and `get('b.rates')` is an `ArrayResult`.
- Bindings (`compile(...).evaluate()`), `evaluate()` and `evaluateExpr` give numbers or
  errors (and, since 0.36.0, strings through `evaluate()` and `compileDisplay`). A whole array or record in a binding stays a positioned error.
- `subscribe` change sets include an array name when its value changes, as #413 asks for arrays
  of numbers.

## Limits

- `MAX_ARRAY_LENGTH` (10,000) applies to each array, at every level.
- The step budget bounds everything that is made: `for i in range(1, 10000) do range(1, 10000)`
  stops at the step limit (1,000,000 by default) long before it would hold 10⁸ numbers.
- `MAX_FIELDS` (64) per record and `MAX_LEAVES` (2,000) per record shape apply as now. A record
  field that holds an array counts as one leaf; its elements are counted by steps, not by shape.
- `MAX_TYPE_DEPTH` (64) bounds nesting of types; the parser's depth limit bounds literals.
- `MAX_HOST_ITEMS` (100,000) bounds the nodes of one `session.get` result: numbers, arrays (empty
  ones included), records and fields (see "Host API").

## Diagnostics

The messages that say "in this version" are replaced by these rules. New positioned errors:

- an element of another type than the first: at that element, naming both types;
- `sum`, `mean`, `min` or `max` of an array that does not hold numbers: at the argument, with
  the column hint;
- a number used as an array (`x[0]`) or an array used as a number (`rows + 1`): at the
  expression, as today for records;
- indexing or reading a field of the wrong kind: `rows.bal` ("rows is an array of records; read
  one element, rows[i].bal, or a column, for r in rows do r.bal") and `r[0]` on a record;
- `==` or `in` across different types: at the operator, as for records;
- lengths (see "Lengths"): an index outside every possible length is an error (a warning where it may never run); outside some of
  them, a warning that names when it fails;
- warnings: a comparison whose result is known from lengths alone (`==`, `!=`, `in`, `not in`).

## Phases

The milestones below are individually shippable and include positioned diagnostics and tests.
The first three deliver the 530A → Roth path without waiting for every nested type combination.

1. **Arrays of records with numeric fields.** Support construction, indexing and field access,
   traversal with `for`, inference, equality, membership, reductions with a column hint, and
   host results for this slice. Start with examples such as `rows[i].bal`. Arrays of arrays and
   records holding arrays are not prerequisites.
2. **Numeric-field record state for `scan` and `fold`** (#482, without `yield`). The source is
   a numeric array (such as the range of years); record-array sources follow in milestone 4a. The
   initializer and every step have the same record type. `scan` returns the states after each
   input element, without including the initializer; `fold` returns the final state, or the
   initializer for an empty source. Implement `scan` first for 530A; the same state typing serves
   `fold`.
   **Acceptance:** 530A computes the yearly records using its existing `nextYear` step and a
   single `scan`. Verify that it emits ages 19–57, without age 18, and compare every field of
   these 39 states and the final summary against the existing calculation. Include scenarios
   where the table would end early; the scan still computes its full series. Leave the tax
   brackets unchanged.
3. **A table driven by computed records** (#517, implemented in 0.30.0). Add the table consumer described
   separately in CONTROLS.md. For 530A, support
   `from=y18 rows=years until="row.done > 0 or row.b < 0.005" limit=40`:
   - an optional `from` supplies a prefix row, `rows` supplies precomputed records, and `next`
     cannot be used with `rows`;
   - `until` is applied to each displayed row in order, including the prefix; the first matching
     row is the last one shown, as with `next` today;
   - `limit` counts the prefix row. When `limit` rows are shown and `until` is still false, the
     table ends there with today's note under the control and the render warning, whether or not
     `rows` has more records. So 530A's 40 rows (age 18 and 39 computed years) behave as today
     when nothing matches;
   - when `rows` runs out before `until` holds and before `limit`, the table ends after the last
     record, with no note and no warning: the data is complete, and nothing was cut.

   This cuts display, not Calc evaluation: `scan` stays strict and no concatenation, slicing, or
   recomputation is required. **Acceptance:** compare the visible rows, cells, note and summary
   with today's page: a cutoff on the prefix, a later cutoff, and no cutoff (40 rows, the limit
   note and warning). A separate test covers `rows` shorter than `limit` (no note).

   **Extended to charts (0.32.0).** Generated `:::bars` (plain and stacked, one `::bar`
   template line) and `:::line` take `rows=` with the same rules, limits and messages as tables:
   `row` is bound in the values, labels, `show` and `until`; `limit`, `every` and the budgets are
   as with `next`; `next` and `rows` can't be used together; arrays of arrays are refused; an
   empty array gives an empty chart ("Nothing to show."). The runtime rebuilds the bars and the
   line, their accessible text and `format` (including `labels=none` with `format`) as the array's
   length changes, to the HTML a fresh server render gives. Pies have no generated form, so they
   have no `rows=`. **Acceptance:** each chart from `rows=path` gives the same items, values,
   status and messages as `next="step(row)"` over the same years, with `until` on the prefix,
   later, and at the limit, and with `every`; the loan-schedule example's table and chart read
   one `scan` of the term and show the same rows as its former `next=` chain.
4. **General nested types and loop state,** in three steps, each its own pull request:
   - **4a. `fold` and `scan` over arrays of records** (implemented in 0.31.0). The
     element is a run-time record with lazy fields, as a `for` element is; the state is a number
     or a record, including a record of the source's element type, so
     `best = fold b = windows[0] for w in windows do if w.drip > b.drip then w else b` gives the
     best window and its year in one pass (#483). A record state stays strict: an element that
     becomes the state has every field evaluated, so an error in any of its fields is the loop's
     error ("the state of fold, field e: …"); a field of an element that is only read reports its
     own error where it is read. Steps, limits and the per-pass `shared` value of a document fold
     are as in milestone 2: one step per element, and one per field copied into a new state. In
     functions the element type is inferred from the fields read, so
     `fn best(ws) fold b = ws[0] for w in ws do if w.v > b.v then w else b` takes any records
     with a numeric `v`. **Acceptance:** the S&P best and worst window values and years from one
     record fold equal the page's `max`/`min` followed by a second pass for the year, for every
     window length from 1 to 100, on a fixed 150-year series.
   - **4b. Records holding arrays** (implemented in 0.31.0). A record field is a
     number, a record, or an array of numbers or of records: `{ rates: [10, 12], starts: [0,
     12400, 1e20] }`, read with `b.rates[i]`, `len(b.starts)`, `for r in b.rates`, `sum(b.rates)`.
     It works in literals, `with` and `with new` (a field keeps its type: an array of numbers
     stays one), `if` branches, block locals, destructuring, function arguments and results
     (types inferred, so `fn tax(x, b)` takes any record with arrays `rates` and `starts`),
     arrays of such records (`statuses[filing].starts[k]`) and `fold`/`scan` state.
     - **Document fields:** an array field of a document record is a document array named
       `b.rates`, so `get('b')` lists `rates` among its fields and `get('b.rates')` is an
       `ArrayResult`; it is evaluated where it is used and memoized per pass, like any array name.
     - **`[]` as a field** fits any array type. An `if` whose other branch, or a loop step whose
       state, holds a typed array gives the field that type; otherwise its elements are left open.
     - **Equality:** `==`, `!=` and `in` compare an array field as arrays compare (milestone 1):
       lengths first, then every element. Fields whose arrays hold different element types make
       the records different types, an error at the operator ("records of different types can't
       be compared; "xs" is an array of numbers in one and an array of records { v } in the
       other"). The static cost of such a comparison counts the longest possible array.
     - **Costs and limits:** a loop state's array field is shared, never copied: one step per
       field, as for a number (arrays are immutable). An array field is one leaf of
       `MAX_LEAVES`; its elements are counted by steps. Host results show an array inside a
       record as a frozen array, each element a node of `MAX_HOST_ITEMS`.
     - **Diagnostics:** "a record field can't hold an array yet" is gone. A field whose type
       changes in `with`, `if` or a loop step is a positioned error naming both types ("it is an
       array of numbers, and the new value is a number"). An array of arrays in a field stays an
       error until 4c.
     **Acceptance:** 2026 federal income tax for four filing statuses as records holding `rates`
     and `starts` in an array, chosen by index and folded over the brackets, equals the 530A-style
     calculation (thresholds by an `if` chain, then bracket records) for every status and about
     130 incomes, including every threshold ± 1.
   - **4c. Arrays of arrays** (implemented in 0.31.0). An element is a number, a
     record or an array, at any level up to `MAX_TYPE_DEPTH`: `[[1, 2], [3]]` (ragged allowed),
     read with `m[i][j]`, `len(m[i])`, `for row in m do sum(row)`; a `for` body may give an array
     (`for i in range(1, n) do range(1, i)`); records go inside arrays of arrays and arrays of
     arrays inside records (`b.m[1][0]`, document name `b.m`).
     - **`fold`/`scan`:** the source's element may be an array, and the state may be an array
       of the same type at every step. An array state is shared, never copied, but a record in it
       (or in an array field of a record state) is strict like a record state: its fields are
       evaluated at each step, so a long loop builds no chain of pending fields, and an error in
       any of them is the loop's error. A `[]` in the
       initial value takes the type a step gives it, and the body is checked again with that
       type, so `[]` in a state type still means an empty array; a state that would hold itself
       (`fold y = [] for i in xs do [y]`) has no single type and is an error at the step.
     - **Functions** take and return arrays of arrays; a parameter that becomes an array element
       may be an array (the signature's `elements` constraint is gone).
     - **Equality and `in`** follow "Operations": lengths first, then elements in order; the
       "always 0" warning for `in` is given when the left side's length and every right element's
       length are known from the text and none is equal ("every element of the array has 1",
       or "no element of the array has 2"); `not in` says "always 1". No warning when only some
       lengths differ. A closed comparison of arrays of arrays is folded on a trial budget, as a
       comparison of records in a function is (#327), so it is charged the steps it took.
     - **Host results:** `{ kind: 'array', element: 'array', items }`, every node counted toward
       `MAX_HOST_ITEMS` (empty arrays included) and costing a step.
     - **Diagnostics:** "an array can't hold arrays yet" and "for … do can't give an array of
       arrays yet" are gone. `sum`, `mean`, `min` and `max` of an array of arrays are errors at
       the argument with a hint (`sum(for row in m do sum(row))`); using one as a number suggests
       `len` or a reduction; `rows=` (on a table or a chart) refuses it ("give each row a number or a record").
       Element, branch, `with` and step types that differ are positioned errors naming both
       types. Types deeper than 64 levels are an error at the literal or `for`.
     **Acceptance:** a 2-D rate table read as `rates[row][col]` with inputs, and its row and
     column sums, equal plain JS on the same table; a triangular `for`; the equality and `in`
     cases listed in "Operations"; and `for i in range(1, 10000) do range(1, 10000)` stops at
     the step limit.

   These pieces can proceed independently of the first table once their own dependencies land.
   Full arbitrary-state loops still need the corresponding type support. The static cost bound
   in CALC-LOOPS still applies; a loop step must return a state, not skip one.

## Open questions

1. **Host result shape.** Recommended: keep `ArrayResult` for numbers as it is, and add the
   `element` form above with plain frozen items. The alternative is a lazy host handle
   (`get('rows').at(3).field('bal')`), which avoids `MAX_HOST_ITEMS` but is a larger API.
2. **Ragged arrays of arrays.** Recommended: allowed, since length is not part of the type.
   Elements of different lengths compare as not equal. A matrix check, if ever needed, is a
   function a document can write.
3. **Laziness of record fields inside arrays.** Recommended: lazy, the same as every record. The
   alternative, evaluating every field when the array is made, would report errors earlier but
   makes unused fields cost steps.
4. **Array equality and membership.** Apply the rules to numeric-field record arrays in milestone 1;
   extend them to arrays of arrays and array-valued record fields in milestone 4.
5. **Reductions over records.** Recommended: an error with the column hint. A projecting form such
   as `sum(rows, bal)` would be a new kind of argument (a field name), and `for` already says it.

## Relation to other work

- **#108 (arrays):** this is the "arrays of records or arrays, records holding arrays" part of
  its "Not yet" list.
- **#482 (record state):** milestone 2 for numeric-field records; milestone 4 broadens the state
  types. Neither milestone requires `yield`.
- **#483 (argmax):** a record-state `fold` gives the best element and its key in one pass; see
  the example. A built-in `argmax(xs)` for arrays of numbers stays possible and independent.
- **#481 (array memoization):** document arrays of records reuse the per-pass cache.
- **#413 (subscriptions):** change sets for array names cover nested arrays as well.
- **CALC-ARRAYS' union model** (mixed element types) stays research. Nothing here blocks it.
