# @vchernoy/calc

The calc language of [active-md](../../README.md): parse calc blocks, evaluate them, and keep a live session as inputs change. Pure TypeScript, no dependencies, no DOM, no `eval`.

Calc is **statically typed**. It infers function signatures from their bodies and checks each call with fresh type variables. For example, `fn first(xs) xs[0]` is generic over the array element type. A function that reads `r.fee` accepts records with additional fields. See the [worked example](../../README.md#how-calc-checks-your-formulas).

```ts
import { parse, createSession, formatNumber } from '@vchernoy/calc';

const program = parse([{ id: 'calc-1', text: `
input rate = 8 in 0..100   // % per year
input years = 10 in 1..50
growth = (1 + rate / 100) ^ years
` }]);

program.diagnostics;              // errors and warnings, with spans
const s = createSession(program);
s.subscribe(changed => { /* re-render bindings that use these names */ });
s.set('years', 20);               // undefined, or an error message if rejected
const r = s.get('growth');        // { kind: 'value', value: 4.66… }, { kind: 'error', message } or, for a record, { kind: 'record', fields }
formatNumber(r.kind === 'value' ? r.value : NaN, { kind: 'fixed', digits: 2 });
s.compile('round(growth, 2)').evaluate();   // for :value[…] and {{…}} bindings
```

Language: `input name = number [in min..max | in [v1, v2, …]]`, `assert expression[, "message"]`, `name = expression`; numbers, `+ - * / % ^`, unary minus, parentheses; comparisons, `and`/`or`/`not`, `if(…)` and `if c then a else b` (0.23.0); `round(x[, digits])`, `floor`, `ceil`, `abs`, `sqrt`, `min`, `max`, `ln`, `log`, `exp`, `sin`/`cos`/`tan`, `asin`/`acos`/`atan`/`atan2`, `deg`, `rad`, `even`, `odd`, `rand`, `randInt`; constants `pi` and `e`. Top-level statements may be separated by newlines or semicolons (`input n = 5; x = n * 2`); empty/trailing segments are ignored, and `//` comments continue to the end of the physical line. Semicolons are not allowed within expressions, except inside a block. Each name is defined once, and an expression uses only names defined above it. See [docs/DESIGN.md](../../docs/DESIGN.md) §0.

Blocks (0.19.0): `{ defs; result }` is an expression with immutable local definitions, separated by newlines or `;`, and exactly one result: `tax = { taxable = max(0, income - 14600); taxable * 0.1 }`. Locals are visible from their definition to the end of the block and never outside it; only the locals the result needs are evaluated. See [docs/CALC-BLOCKS.md](../../docs/CALC-BLOCKS.md).

Statements (0.23.0): a statement continues across a newline as long as the next token can continue it (a line ending with an operator, a next line starting with one, `then`, `else`, `with`). A mistaken continuation is an error that suggests `;`. Reserved words: `input in if then else and or not fn with new cond true false nil none missing end def for do const`; `none` is a value (below).

Functions (0.20.0): `fn name(params) { … }` at the top level of a calc block defines a function whose body is a block (since 0.23.0, any expression: `fn double(x) x * 2`): `fn grow(amount, years) { amount * (1 + rate / 100) ^ years }`, then `total = grow(1000, 10)`. A body sees its parameters and the document names defined above the `fn`, never the caller's locals; a function can call only functions defined above it, so there is no recursion. Arguments are evaluated only when the body uses them. `fn` is a reserved word. `Program.functions` holds the valid functions, and `names` lists them with kind `'function'`. See [docs/CALC-FUNCTIONS.md](../../docs/CALC-FUNCTIONS.md).

Records (0.22.0): `student = { age: 25, income: 100000 }` defines a record and `student.age` reads a field; records nest, and can be block locals, `if` results, function arguments and function results, with types inferred from each function's body: `fn year(a) { a with { balance: a.balance * 1.05 } }`. `base with { f: … }` replaces fields, `base with new { g: … }` adds them, and `==`/`!=` compare records field by field. Each numeric field is its own name (`s.get('student.age')`), and `s.get('student')` returns `{ kind: 'record', fields: ['age', 'income'] }`, a `RecordResult`. `with` and `new` are reserved words. Destructuring (0.23.0): `{ age, income: inc } = student` defines one name per field, at the top level, in blocks and in function bodies. See [docs/CALC-RECORDS.md](../../docs/CALC-RECORDS.md).

Arrays (0.23.0): `prices = [12, 30, 7.5]` and `months = range(1, 12)` are arrays of numbers; `[]` (0.24.0) is the empty array, for example as an `if` branch. `for m in months do E` maps and `for p in prices if p > 10 then p * 2` also filters: a body that ends in an `if` without `else` leaves the element out, and `do` can be left out before a body starting with `{`, `if` or `for` (both 0.25.0; the 0.23.0 `if … do` filter still works, with a warning); `sum`, `len`, `mean`, and `min`/`max` with one array argument turn an array into a number, and so do `all` and `any` (0.39.0: 1 or 0 for "every element is not 0" and "some element is not 0"; `all([])` is 1, `any([])` is 0; the whole array is computed, so errors and missing numbers stay errors). `xs[i]` reads an element, from 0, and functions take, build and return arrays (both 0.26.0). An array has at most 10,000 elements, and each element costs evaluation steps. Arrays can be document names, block locals, `if` results and function parameters and results. Since 0.31.0, records can hold arrays, and arrays can contain other arrays with different lengths, such as `[[1, 2], [3]]`. See [nested data](../../docs/CALC-NESTED.md). Arrays of records (0.28.0, #507): `rows = [{ age: 18, bal: 100 }, { age: 19, bal: 110 }]` or `for s in starts do { start: s, drip: … }` hold records of one shape; `rows[i].bal` reads a field, `for r in rows do r.bal` a column, `len(rows)` the length, and `==`, `!=` and `in` compare arrays by length, then element by element. `session.get` returns `{ kind: 'array', element: 'record', items }` for one, with every record a frozen plain object (at most 100,000 nodes, `MAX_HOST_ITEMS`). Where a number is needed, an array is a positioned error. `names` lists an array name with kind `'array'`, `Program.arrays` holds its expression, and `session.get` returns `ArrayResult`, `{ kind: 'array', items }` (0.26.0; it used to return `undefined`), so `NameResult` is `Result | RecordResult | ArrayResult`. See [docs/CALC-ARRAYS.md](../../docs/CALC-ARRAYS.md).

## Text from numbers (0.38.0)

`text(last, "plain")` (#551) is a number as a string, with a format of `parseFormat` written as a literal, and
`join("2022-", text(last, "plain"))` puts 2 to 8 strings together. `text` prints with the locale given to `parse`:

```ts
const program = parse(blocks, undefined, undefined, 'de-DE');   // also program.locale
```

Give the locale you format values with, on the server and in the browser. Sessions and compiled expressions take it from the
program. Without one, `text` uses en-US, never the environment's, so a program gives the same values everywhere. An invalid
locale throws a `RangeError` when a `text` call runs (`parse` runs constant ones), as `formatNumber` does.

## Missing numbers (0.38.0)

```calc
fn avg(xs) if len(xs) == 0 then none else mean(xs)
input n = 0 in 0..5
m = avg(range(1, n))
doubled = m * 2
shown = doubled ?? 0
known = not isNone(m)
```

`none` (#547) is a number that is missing. Arithmetic and numeric built-ins pass it along, `a ?? b` gives a fallback and
`isNone(x)` is 1 or 0. `??` next to another operator needs parentheses. Errors such as `mean([])` or a division
by zero stay errors.

`parse` reports each decision that could read a missing number: a condition, a comparison, `in`, an index, a `range` end, a
reduction such as `sum(xs)`, an input's default, range or domain, and an assertion. A test narrows: in
`if isNone(x) then 0 else x > 3`, `x` is present after `else`. `program.optional` lists the names that can be, or can hold, a
missing number.

For hosts:

- `session.get(name)` and `evaluate(program)` can give `{ kind: 'none' }` (`NoneResult`). Handle it before reading `value`.
- An array or record result holds `null` for a missing number (`ResultArray`, `ResultRecord`). `InputValue`,
  `allInputValues()` and defaults never do, and `session.set` rejects it.
- `compile`, `compileDisplay` and `compileRows` report an expression that can be missing as an error, so a view that expects a
  number never gets `none`. To show one, opt in and handle it:

```ts
const c = s.compile('m', 'value', undefined, { missing: true });
c.missing;               // true when it can be missing, whatever its value is now
const r = c.evaluate();  // { kind: 'none' }, a value or an error
s.compileRows({ rows: 'rows', cells: ['row.v'], displayColumns: 1, missing: true });  // missing: n allows it only in the first n cells
```

- An action (`checkApply`, `apply`) never writes a missing number to an input. There is no option for it.

See [missing numbers](../../docs/DESIGN.md#missing-numbers-547-0380) in the design.

## Local modules (0.37.0)

```calc
module quote {
  input price = 10
  input quantity = 1
  cost = price * quantity
  export {cost}
}
input units = 2
module order = quote with {quantity: units}
total = order().cost
discounted = order({price: 8}).cost
```

The initial totals are 20 and 16. Both follow changes to `units`. Use [prepareModules](https://github.com/vchernoy/active-md/blob/main/docs/CALC-REGISTRY.md) to supply local libraries or datasets from a host.

## Structured inputs (0.36.0)

```calc
input holdings = [] in array[0..30] of {fund: 1..100, qty: 0..}
input plan = {cash: 100, weights: [60, 40]} in {cash: 0.., weights: array[2] of 0..100}
total = sum(for item in holdings do item.qty)
```

The constraint keeps the element shape when the array is empty. Arrays preserve
order and repetitions. Nested arrays and record fields are validated recursively.
A leaf can also be a list of the values it takes (#578, 0.38.0), written out or
named: `in array[..30] of {ticker: ["VTI", "BND"], shares: 0..}`. A value outside it
gives `"holdings[2].ticker" is outside its string domain`. The leaf's `values` hold the
list. One list has up to 256 values, and those of one input 1,024 together
(`MAX_CONSTRAINT_VALUES`).
See [input constraints](../../docs/DESIGN.md#structured-input-constraints-578-0360).

## Finite domains and assertions

`input h = 10 in [10, 15, 20]` (#566) lists the only values an input can take: up to 256 unique constants, written as a literal or read from a constant array name. The default must be one of them. `Definition.domain` holds the list and `range` its smallest and largest value, which the analyses use. `checkInputValue`, `session.set`, `apply` and restored values accept only listed values (`choose one of [10, 15, 20]`), and `checkApply` rejects a constant field outside the domain. On an array input (`input extras = [] in [5, 10, 20]`) the domain constrains every member. `formatDomain(list)` writes a domain for messages.

`assert expr` (#553) is a top-level statement checked by `parse`: the expression must fold to a constant within its own step budget. 0 or an error value is a positioned error ("assertion failed …"), a live expression is "assert needs a constant expression", and a budget that runs out is a warning. `assert expr, "message"` (#595, 0.38.0) puts a string literal of 1 to 300 characters (`MAX_ASSERT_MESSAGE`) in the failure: "assertion failed: message (detail)". An assertion defines no name and is never evaluated by a session. `Program.assertions` lists the statements' spans, so a host can leave them out of the source it ships to readers. `assert` stays an ordinary name everywhere else.

## Record inputs

`input point = {x: 1, y: 2}` declares a record with fixed keys. Nested records
can contain numbers, arrays and other records. Replace the full input with
`session.set('point', {x: 3, y: 4})` or `session.apply('{point: point with {x: 3}}')`.
Read an individual value with `session.get('point.x')`. Individual field writes,
extra or missing fields, mismatched shapes and nonfinite numbers are rejected.
`program.recordInputs` describes each shape and its deeply frozen default.
`structuredInputsRead(program, names)` identifies records and arrays that numeric
snapshots cannot represent.

## Atomic host input edits (unreleased)

Use `session.setMany(new Map<string, InputValue>([...]))` when several typed, whole
inputs form one change. For example, to exchange the membership of two array inputs,
pass a map with the new values of both. Unlike several `set` calls in a `batch`,
one invalid key, type, shape, domain, host validation or final aggregate array-member
limit rejects the entire map. The previous current values (not defaults) are authoritative.
There is no intermediate cap failure when a valid final map grows one input and shrinks
another. Strings and records are checked as in `set`; only declared input names, not dotted
record fields, are writable. Zero is a valid value, and names like `constructor` and
`__proto__` are ordinary Map keys.

The map is copied and structured values are checked and frozen before commit. An optional
second argument `(name, value) => string | undefined` lets a trusted host reject a staged
canonical value before commit, just as the action API provides host validation. It sees
the complete staged values independently of caller mutation, in session input order (numbers, strings, arrays, records; declaration order within each); a
returned error or thrown exception commits nothing. No write or action may reenter while
validation or the immediate change notification is underway. Use a separate change after
the call returns.

An empty map or unchanged values preserve cached results and notify nobody. Accepted edits
recompute the dirty-name union once with the normal budget and notification; inside a
`batch`, they join the pending edits without forcing a pass. A rejection does not flush
that batch. A downstream formula/budget error after an accepted edit is a Calc result,
not a rollback. A listener exception propagates after the inputs are committed; later
writes remain possible. A batch's later notification retains its existing batch semantics.

This is a typed host API, not Calc source generation, a change to `batch` rollback
semantics or a scenario-file CLI. The mounted Session also checks widget choice domains
and rejects protected quiz seeds before committing. It does not trigger a control's
attached `apply` expression.

## Session compatibility for hosts and mocks

Numeric array inputs preserve their order and repetitions (#579). In standalone Calc, `input xs = [3, 1, 3]` starts with 3 and has length 3. Reordering triggers recomputation. Hosts that relied on automatic sorting and uniqueness must opt into a selection binding or validate and order selections before writing them. ActiveMD checkbox groups and multiple selects do this automatically.

Array inputs add a **required** member to the exported `Session` type:
`allInputValues(): ReadonlyMap<string, InputValue>`, where `InputValue` is
`number | HostArray | InputRecord` (#412, #580). `createSession()` already implements it, as does the
session returned by the runtime's `mount()`; ordinary callers need no adapter.

Hosts that implement `Session` themselves, or construct structural test doubles, must add
this method. Prefer delegating to a real `createSession()` in tests. For a mock that only
supports numeric inputs, the member can return a fresh map of its current numeric inputs:

```ts
allInputValues: () => new Map<string, InputValue>(numericInputs)
```

Here `numericInputs` is the mock's current `ReadonlyMap<string, number>`. This is valid only
for numeric-only fixtures. An implementation supporting array inputs must include their
current frozen arrays too; returning `inputValues()` alone would omit them.
`inputValues()` remains numeric-only. Use `allInputValues()` to inspect all input state;
`get(name)` returns `{ kind: 'array', items }` for an array input. Typed persistence and
sharing require a host format that supports arrays; adding this member alone does not
upgrade a numeric-only save format. See [DESIGN §4.8](../../docs/DESIGN.md#48-lists-v2).

`batch<T>(run: () => T): T` is **required** too (#661, 0.38.0): it makes the `set` calls in `run` one change. A mock
that recomputes at once can use `batch: run => run()`.

`setMany(changes, validate?)` is a new required member in the unreleased API (#703).
Actual Calc and mounted sessions implement it; structural mocks must implement the same
atomic validation/commit contract or use a real session. A loop of `set` calls inside
`batch` is not a correct implementation.

## Choice self-check API (0.6.0)

`checkChoiceAnswer(choices, givenIds, 'single' | 'multiple')` checks stable string
identities independently of display order. Each choice has `{ id, correct }` with a
boolean flag. Single mode accepts any one correct choice; multiple mode requires
the exact correct set, including empty. Malformed, duplicate or unknown IDs return
`{ kind: 'invalid', field, message }`; valid submissions return
`{ kind: 'checked', correct }`. Arrays are bounded to 2000 entries and 65536 cumulative
ID code units per array. It is a pure host API, not a calc-language function or quiz
UI/attempt/scoring integration.

`shuffleChoiceIds(ids, seed, draw = 0)` returns `{ kind: 'shuffled', ids }` using
deterministic v1 Fisher–Yates, or `{ kind: 'invalid', field, message }`. It accepts
unique nonempty string IDs (same entry/length budgets), uint32 seed/draw, and rejects
draw-counter overflow. Empty/single-ID lists are valid; callers' lists are untouched.
Identical inputs reproduce the order. Different seeds may produce the same order;
this helper does not initialize seeds, generate entropy or implement Retry. Available in 0.6.0.

`scoreQuizGroup(results)` sums already-checked `{ correct, points? }` rows, defaulting
to one point per question. Finite nonnegative weights (including zero) produce
`{ kind: 'scored', earned, max, results }` with independent normalized rows; malformed
rows/weights, empty or oversized groups, and overflow produce an invalid field/index.
Groups are bounded to 2000 results. No raw-answer checking, percentage/pass policy,
points authoring syntax, attempt lifecycle or persistence is implied. Available in 0.6.0.
