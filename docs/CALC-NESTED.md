# Calc nested data: arrays of records, arrays of arrays, records holding arrays

Status: **design, for review** (#492). Nothing here is implemented yet. It builds on
[CALC-ARRAYS.md](CALC-ARRAYS.md) (arrays of numbers, phase 1), [CALC-RECORDS.md](CALC-RECORDS.md)
(records, phases 1–5) and [CALC-LOOPS.md](CALC-LOOPS.md) (`fold`/`scan` as syntax, no functions as
values). It turns CALC-ARRAYS' "A first slice" into a specification and splits it into phases.
`yield` (CALC-LOOPS) is out of scope.

## Why

Real documents carry several numbers per item, or several items per number, and today must
spell each one out by hand:

- **530A → Roth (ActivePress):** 40 lines `y19 = nextYear(y18)` … `y57 = nextYear(y56)`, each a
  record `{ age, b, a, c, u, t, total, done }` (#482). The tax brackets per filing status are four
  hand-written arrays chosen by an `if` chain.
- **S&P 500 rolling windows:** three parallel arrays (`drip_rates`, `price_rates`, `cash_rates`)
  indexed by the same start year, and a second pass to find the year of the best window, because a
  fold can carry only one number.
- **Matrices and tables of rates:** a table by age and year, or a bracket table per status, has no
  shape in calc today.

## The rules in one place

1. **Types.** A value is a number, a record or an array. A record's fields and an array's
   elements can be any of the three, nested. Every element of one array has the **same type**:
   numbers, records of one exact shape, or arrays whose elements share a type. Length is not part
   of the type, so arrays of arrays may be ragged (`[[1, 2], [3]]`).
   **But a length known before inputs is known to the analysis** (see "Lengths"): checks that
   depend on it are errors before evaluation and render. Only lengths that depend on inputs or
   filters move those checks to evaluation, when the inputs are known.
2. **No functions as values** (CALC-LOOPS). Iteration is `for`, `fold … for` and `scan … for`.
   There is no `map`, `filter`, `reduce` or lambda.
3. **Access chains.** `xs[i]`, `r.f`, and any chain of them: `rows[i].bal`, `m[i][j]`,
   `b.starts[2]`, `statuses[filing].starts[k]`.
4. **Inputs stay numbers or arrays of numbers.** Nested data is computed, never typed in by a
   reader.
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

// Records holding arrays, and an array of them (1e20 closes the top bracket)
single = { rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 12400, 50400, 105700, 201775, 256225, 640600, 1e20] }
statuses = [single, joint, head, separate]
brackets = statuses[filing - 1]
fn tax(x, b) fold t = 0 for i in range(0, len(b.rates) - 1) do
  t + b.rates[i] / 100 * max(0, min(x, b.starts[i + 1]) - b.starts[i])
owed = tax(income, brackets)
```

With record state in `fold`/`scan` (phase 3), the two motivating cases become:

```calc
// 530A: one line instead of 40; the array of yearly records is the table's data
years = scan y = y18 for age in range(19, 57) do nextYear(y)
final = years[len(years) - 1]
done = final.done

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

A length is not part of the type, but the analysis knows it whenever it does not depend on
inputs, and uses it before anything runs.

- **Known lengths.** The analysis carries a length beside the type wherever it is a constant:
  - a literal `[a, b, c]` has length 3, and each literal element that is an array has its own
    known length (`[[1, 2], [3]]`: 2 outside, 2 and 1 inside);
  - `range(a, b)` with constant ends;
  - `for x in xs do e` without a filter, and `scan … for x in xs`, have `xs`'s length;
  - `if c then A else B`, when `c` folds, has the chosen branch's length; otherwise both lengths
    must be known and equal;
  - a record field, an array element and a function result keep the length of the value they
    resolve to, where the simplifier can follow it (as for constant folding today).
- **Unknown lengths:** anything that depends on an input (`range(1, n)`, an array input), a
  `for` with a filter, and an `if` whose branches differ in length and whose condition depends
  on an input.
- **Checks on known lengths are analysis errors,** positioned, before evaluation and render:
  - `xs[i]` with a constant `i` outside `0 … len - 1`, or not whole;
  - `==`, `!=`, `in` and `not in` on arrays of different lengths, at any depth
    (`[[1, 2], [3]] == [[1, 2], [3, 4]]` is an error at the inner pair);
  - two `if` branches whose arrays must have equal lengths and don't.
- **`len(xs)` of a known length folds to a constant,** so it can bound an input or size a chart.
- **Checks on unknown lengths run at evaluation,** with the current inputs: the same conditions
  give the same messages as error values at the same place, as an index out of range does now.
- **Evaluation uses known lengths too:** an index proven in range needs no run-time check, an
  array of known length is made at its final size, and the static cost estimate counts a known
  length instead of `MAX_ARRAY_LENGTH`.

## Operations

| Operation | On | Result |
| --- | --- | --- |
| `xs[i]` | any array | the element (an error value when `i` is out of range or not whole, as now) |
| `r.f` | any record | the field, as now, also when the record came from an array |
| `len(xs)` | any array | a number |
| `sum`, `mean`, `min`, `max` of one array | arrays of numbers only | a number. On other arrays: an error that suggests a column, such as `sum(for r in rows do r.bal)` |
| `for`, `fold … for`, `scan … for` | any array | see "Types" and phase 3 |
| `x in xs`, `x not in xs` | `x` of the element type | a number (0 or 1), using `==`, so array elements of another length are an error, as for `==` |
| `a == b`, `a != b` | two values of the same type | structural: records field by field (as now); arrays only of the same length, then element by element |
| `range(a, b)` | numbers | an array of numbers, unchanged |

- **Array equality** is new. It is needed for `in` on arrays of arrays, and for `==` on records
  that hold arrays.
  - **Arrays of different lengths are not comparable:** that is an error, never `0`, as records
    of different shapes are. Lengths are compared first. With known lengths the error comes from
    the analysis; otherwise it is an error value at evaluation. **No element is read** in that
    case, so `[{ bal: 1 / d }] == [{ bal: 1 }, { bal: 2 }]` reports the length error (1 and 2),
    not a division by zero, whatever `d` is.
  - **Equal lengths:** elements are compared in order, and every element is read even after a
    difference, as record equality (#327) reads every field. The first error in that order is the
    result, so `[1, 1 / d] == [2, 3]` with `d = 0` is the division error, not `0`.
  - Every compared node costs a step, nested and empty arrays included, so comparing shared
    structures stops at the step limit.
  - Tests pin all three: unequal lengths (known and unknown, with a field error inside), equal
    lengths with an early difference and a later error, and equal values.
- **No element-wise arithmetic.** `[1, 2] * 3` stays an error (CALC-ARRAYS question 1 is about
  mixed arrays and is not needed here). Write `for x in xs do x * 3`.
- **Not in this design:** sorting, `first`/`last`, slicing, `zip`, `concat`, patterns over
  arrays, and destructuring in `for` (`for { age, total } in years`). Each can come later without
  changing these rules.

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
- **Document records holding arrays** keep phase 1 flattening: `b = { rates: [...], n: 7 }` gives
  the number name `b.n` and the array name `b.rates`, the way `q.state.balance` is a name today.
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
- Bindings (`compile(...).evaluate()`), `evaluate()` and `evaluateExpr` still give numbers or
  errors. A whole array or record in a binding stays a positioned error.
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
- known lengths (see "Lengths"): an index outside a known length, arrays of different known
  lengths in `==` or `in`, and `if` branches of different known lengths where they must match;
  each at its place, before evaluation.

## Phases

Each phase is its own issue and pull request, complete for what it covers, with positioned
diagnostics and tests.

1. **Values in arrays.** Arrays of records and of arrays: literals, `for` with any element and
   body type, access chains, `len`, the reductions' new error, array `==` and `in`, function
   inference with element types, and the host result. Document arrays only (no record holding an
   array yet).
2. **Records holding arrays.** In literals, `with`, function arguments and results. Document
   records flatten an array field to an array name. Record `==` compares array fields.
3. **`fold` and `scan` with any state type** (#482, without `yield`). The state's type is the
   initial value's, and the step must give that type. `fold` gives one value of it, and `scan`
   gives an array of it, so a record state makes an array of records. The static cost bound of
   CALC-LOOPS applies unchanged. Needs phases 1 and 2, since a state can be a record holding an
   array. **Acceptance:** ActivePress's 530A page computes `years` with one `scan`, and a parity
   check compares every field of every year with today's 40 hand-written records; the S&P rolling
   page finds the best window and its year with one record-state `fold`, with the same results as
   today.
4. **Controls from arrays of records,** designed separately in CONTROLS.md: a table or chart whose
   rows are an array of records (`rows=years`, cells `row.total`), next to today's
   `from`/`next`/`until`. Needs phase 3. **Acceptance:** 530A's yearly table reads `rows=years`
   and shows the same cells as today's `from`/`next` table.

Order: 1, then 2, then 3, then 4. Each phase ships and is verified on its own.

## Open questions

1. **Host result shape.** Recommended: keep `ArrayResult` for numbers as it is, and add the
   `element` form above with plain frozen items. The alternative is a lazy host handle
   (`get('rows').at(3).field('bal')`), which avoids `MAX_HOST_ITEMS` but is a larger API.
2. **Ragged arrays of arrays.** Recommended: allowed, since length is not part of the type.
   Comparing them is where lengths matter: elements of different lengths are not comparable
   (see "Lengths"). A matrix check, if ever needed, is a function a document can write.
3. **Laziness of record fields inside arrays.** Recommended: lazy, the same as every record. The
   alternative, evaluating every field when the array is made, would report errors earlier but
   makes unused fields cost steps.
4. **Array `==` in phase 1.** Recommended: yes, with the length rule above; without it `in` on
   arrays of arrays and `==` on records holding arrays (phase 2) have no meaning.
5. **Reductions over records.** Recommended: an error with the column hint. A projecting form such
   as `sum(rows, bal)` would be a new kind of argument (a field name), and `for` already says it.

## Relation to other work

- **#108 (arrays):** this is the "arrays of records or arrays, records holding arrays" part of
  its "Not yet" list.
- **#482 (record state):** phase 3 here, with array state too, and without `yield`.
- **#483 (argmax):** a record-state `fold` gives the best element and its key in one pass; see
  the example. A built-in `argmax(xs)` for arrays of numbers stays possible and independent.
- **#481 (array memoization):** document arrays of records reuse the per-pass cache.
- **#413 (subscriptions):** change sets for array names cover nested arrays as well.
- **CALC-ARRAYS' union model** (mixed element types) stays research. Nothing here blocks it.
