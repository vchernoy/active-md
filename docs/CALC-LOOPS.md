# Calc loops: `fold` and `scan` as syntax

Status: **implemented** (#451): the first slice below, with a number state; a record state since #482 (CALC-NESTED milestone 2); an array state since CALC-NESTED milestone 4c. This note records a decision on how calc gets accumulation (reduce /
fold, and Python's `itertools.accumulate`) **without functions as values**, and specifies the first
slice to implement.

## The problem

Calc has arrays of numbers (0.23.0, [CALC-ARRAYS.md](CALC-ARRAYS.md)): `range`, `for x in xs do e`
(map), `for x in xs if c then e` (filter), and the fixed reductions `sum`, `len`, `mean`, `min`,
`max`. It has no way to carry a value from one element to the next. So these can't be written:

- a running balance, as an array: deposits, interest and withdrawals, year by year;
- a final value that depends on every step in a non-linear way: a balance with withdrawals that
  can't go below 0, so "did the money last 30 years?";
- a running maximum or a drawdown without an O(n²) nested loop.

Generated rows (`from`, `next`, `until` on `:::table`, `:::bars` and `:::line`, #365) already carry
a state from row to row, but only inside a control: calc can't use the result, so a page can show a
balance per year but can't count "in how many historical periods did the balance stay above 0".

## Decision: no functions as values

`map`, `filter`, `reduce`, `scan` and `accumulate` are usually library functions that take a
function argument. Supporting that properly means a function type, lambdas, and rules for storing,
returning and choosing functions, with type checking of every function passed (CALC-ARRAYS,
"Lambdas stay second-class"). Calc doesn't need that today:

- `for` already covers **map** and **filter** as syntax: its body is an ordinary expression that
  sees the element's name and the names around it. Nothing is passed anywhere.
- **Fold** and **scan** can be syntax the same way: a loop with a named state, whose step is an
  ordinary expression that sees the state and the element.

So calc keeps its current function rules: functions are defined at the top level, called by name,
and never passed, stored or returned. There is no function type and no lambda; type inference
sees only numbers, strings, records and arrays. This supersedes the lambda-based
`map`/`filter`/`reduce`/`scan` built-ins proposed in DESIGN §4.8 and CALC-ARRAYS; those notes now
point here.

If higher-order functions are wanted later, they can be defined on top of these forms
(`map(xs, f)` is `for x in xs do f(x)`, `reduce(xs, f, z)` is `fold a = z for x in xs do f(a, x)`),
and the only new decision is how `f` is passed. Nothing built here would need to be undone.

## The first slice

```calc
xs = [1, 2, 3]
total   = fold acc = 0 for x in xs do acc + x         // 6
running = scan acc = 0 for x in xs do acc + x         // [1, 3, 6]

// Did a 4% real withdrawal last 30 years from a given start year?
fn lasted(start) {
  left = fold bal = 1 for y in range(start, start + 29) do max(0, bal * growth(y) - 0.04)
  if left > 0 then 1 else 0
}
ok = sum(for s in starts do lasted(s))
```

### Syntax

```
LoopE -> ("fold" | "scan") name "=" E "for" name "in" E "do" Body
```

- `fold` and `scan` start a loop only when they are followed, on the same line, by a name and then
  `=` (not `==`), or by a record pattern `{ … }` and then `=` (#809). Everywhere else they are ordinary names, like `sum` and `range`, so existing
  documents that use `fold` or `scan` as a name keep working and the words are not reserved.
- The first name is the **state** and the expression after `=` its **initial value**. The second
  name is the **element**, and the expression after `in` the **source** array.
- `do` is required before the step. The step (the **body**) is any expression, including a
  `{ … }` block and `if … then … else …`, and extends to the end of the expression, like a `for`
  body or an else-branch.
- A statement continues across a newline before `for`, `in` and `do`, as it does for `for` (#361),
  so a long loop can be split over lines:

  ```calc
  balance = fold bal = start
            for y in range(1, years)
            do bal * (1 + rate / 100) + deposit
  ```

### Meaning

- The initial value and the source are evaluated once, outside the loop, in the enclosing scope.
- The state starts at the initial value. For each element of the source, in order, the body is
  evaluated with the state and the element bound, and its value becomes the new state.
- **`fold`** is the final state: a number, or a record (#482). With an empty source it is the initial value.
- **`scan`** is the array of the states after each step: element `i` is the state after element
  `i` of the source, so `len(scan …) == len(source)` and the two line up for indexing. The initial
  value is not included (it is known: it is the initial value). With an empty source it is `[]`.
- The state and the element are visible only in the body. The state's name and the element's name
  must differ. Neither may be a reserved word or a built-in function, as for every local.
- Evaluation is strict and in order. An error in any step is the loop's error, as an error in any
  element is a `for`'s error.

### Types (this slice)

- The element is a **number**, or, since CALC-NESTED milestone 4a, a **record** (an element of an
  array of records): a run-time record with lazy fields, as a `for` element. The initial value, the state
  and the body are numbers, or, since
  #482 (CALC-NESTED milestone 2), records with the same fields: the body must give the initial
  value's type. Since CALC-NESTED milestone 4c the state can also be an array of one type at
  every step, shared rather than copied (a `[]` in it takes the type a step gives it). A record state is strict: every field of
  each state is evaluated before the next step and kept as a plain record of values, so a long
  loop never builds a chain of pending fields or of `with` wrappers, and an error in any field is
  the loop's error. The state can be a record of the source's element type, so
  `fold b = rows[0] for r in rows do if r.v > b.v then r else b` is the first row with the largest
  `v`; an element that becomes the state is evaluated in full, like any record state.
- The source is an array of numbers, of records or of arrays, as for `for`.
- `fold` is a number, a record or an array, `scan` an array of numbers, of records or of arrays. Both work wherever a number or an array works
  today: document definitions, block locals, function bodies, `if` branches, `:value`, charts.

### Limits

- Each element costs one evaluation step plus the body's steps, as for `for`. Evaluate and charge
  the initial value and source once, even for an empty source. The static cost estimate is
  `1 + cost(init) + cost(source) + len(source) × (1 + cost(body))`: one loop-node step, the initial
  value and source costs, then the per-element work. Use the same source-length bound as `for`
  (up to the array limit, 10,000), and compute each subexpression's estimate once, rather than
  traversing the body again per element.
- A `scan` result is an array, so it has at most 10,000 elements; it can't be longer than its
  source.
- Nesting counts toward the expression depth limit like any other node.

### Not in this slice

- **A record state** was the next slice and is implemented (#482): the state is a run-time record,
  as a `for` element is (#507). `scan … yield expr`, to pick the number kept per step, stays set
  aside.
- **`while`.** A loop driven only by a condition has no array to bound it, so the static cost
  estimate can't bound it and a mistake could run to the step budget on every input change.
  `for i in range(0, n)` covers bounded iteration, and an early stop can be written by keeping the
  state once it is done (`if bal <= 0 then bal else …`). An expression form such as
  `fold s = init while cond do step` (never a statement that reassigns names, which would break
  "a name has one value") stays possible later, with an explicit bound.
- **A filter** (`for x in xs if c`) and the missing else-branch that skips an element. In a fold
  every element must give a state; write the condition in the body
  (`if c then acc + x else acc`).
- **Including the initial value in `scan`**, as Python's `accumulate(…, initial=…)` does. Not
  needed for alignment with the source; can be an option later.
- **`rows=` on charts** is implemented (0.32.0): tables (#517) and generated bar and line
  charts show a `scan` result with `rows=` (CONTROLS.md).

## Record patterns in `for` (#809)

A `for` can take each element apart with a record pattern, as a destructuring statement does
(CALC-RECORDS "Destructuring"):

```calc
pts = [{ x: 1, y: 10 }, { x: -2, y: 20 }, { x: 3, y: 30 }]
ys = for { x, y } in pts if x > 0 then y          // [10, 30]
ws = for { x, y: v } in pts { t = x + v; if t > 15 then t }
```

- **Lowering:** the element is a hidden name, and the filter and the body each start with the
  pattern's names as locals: `for { x, y } in pts do x * y` is
  `for <hidden> in pts do { x = <hidden>.x; y = <hidden>.y; x * y }`. A body that ends in `if`
  without `else` still leaves the element out, since that `if` is the block's result. Index checks
  see the names as they see `r.i`, so `for { i } in rows do xs[i]` warns exactly when
  `for r in rows do xs[r.i]` does.
- **Patterns nest and rename** as in statements: `for { p: { x }, k } in qs do x * k`.
- **Names** are visible only in the filter and the body. An unused one gets
  `the name "y" in the pattern is not used by the loop` (also when the element is a record, #843); a missing field is reported at the field
  (`the record has no field "z"`), and a function argument that lacks it, at the argument. The
  hidden name never appears in a message.
- **Pairs and positions without new syntax.** `zip` and `enumerate` can be written in Calc, and a
  pattern reads their records:

  ```calc
  fn zip(a, b) for i in range(0, min(len(a), len(b)) - 1) do { left: a[i], right: b[i] }
  fn enumerate(xs) for i in range(0, len(xs) - 1) do { i: i, x: xs[i] }
  a = [1, 2, 3]
  b = [10, 20, 30, 40]
  prods = for { left, right } in zip(a, b) do left * right    // [10, 40, 90]
  tagged = for { i, x } in enumerate(a) do i * 100 + x        // [1, 102, 203]
  ```

  **This `zip` stops at the shorter array, silently (#841).** Above, `b` has four elements and the
  result has three: the extra `40` is dropped without a warning. Misaligned series are an easy
  mistake, so where the lengths are constants, say what you mean with an assertion before the loop:

  ```calc
  assert len(a) == len(b), "a and b must have the same length"
  ```

  An unequal pair is then a positioned error. `assert` needs lengths that Calc can work out without
  any input. `zipExact` works for all others too: it loops to the **longer** array, so the shorter one
  is read outside its range.

  ```calc
  fn zipExact(a, b) for i in range(0, max(len(a), len(b)) - 1) do { left: a[i], right: b[i] }
  ```

  Use it wherever the series must line up. For equal lengths the result is the same as with `zip`.
  Otherwise, using an element that the shorter array doesn't have is an error, `index 3 is outside the
  array: it has 3 elements, indexes 0 to 2`. Where Calc can see that the lengths may differ, there is
  a warning at the call too. A loop that never uses the missing element doesn't notice a mismatch: one
  that reads only one side, `for { left, right: _ } in …`, or skips that pair with a filter or an `if`.
  There is no built-in strict `zip` (#841).

  Whether `for i, x in xs` (#699) or built-in versions are still needed is open in #809.
- **In `fold` and `scan`** the element and the state can each be a pattern:

  ```calc
  total = fold s = 0 for { x, y } in pts do s + x * y                                   // 60
  sums = fold { bal, n } = { bal: 0, n: 0 } for { y } in pts do { bal: bal + y, n: n + 1 }
  path = scan { bal } = { bal: 0 } for { y } in pts do { bal: bal + y }               // 10, 30, 60
  ```

  The state pattern reads the state of each step, so the step still returns a whole record of the
  same fields. No name may be in both the state and the element:
  `the state and the element need different names; "x" is in both: …`. A state pattern on a
  number state is an error at the pattern. A state pattern that binds no readable name, as
  `fold { t: _ } = …`, is rejected like `fold _ = …` (#843): `the state is read by each step, so it
  needs a name`. Bind at least one field to a name; the others may be `_`.

## Placeholders (#818)

An element the body doesn't read is `_`: `for _ in range(1, n) do 100` makes n copies, and
`fold s = 1000 for _ in range(1, years) do s * 1.05` compounds `years` times. `_` binds nothing,
so it can't be read in the body. The state of `fold` and `scan` is read by every step, so it can't
be `_`. In a pattern, `for { left, right: _ } in zip(a, b)` requires `right` without binding it.

## Implementation notes

One new expression kind, handled everywhere `for` is:

```ts
| { kind: 'loop'; mode: 'fold' | 'scan'; state: string; stateSpan: Span; init: Expr;
    name: string; nameSpan: Span; source: Expr; body: Expr; span: Span }
```

- **The parser** (`loop-syntax.ts`): the atom `fold`/`scan` followed by `name =`, with a clear error
  when both names are equal; `checkSkips` (the body is read with `for`-body skipping turned off, so
  an `if` without `else` in it is the ordinary error).
- **Names** (`references.ts`, `calls.ts`, `rewrite-names.ts`): the reference check (both names in one
  scope around the body only; the unknown-name hint names the loop); linking calls; constant
  substitution with both names bound.
- **resolve-loops.ts / infer-arrays.ts:** initial value and body numbers or records of one shape (#482), source an
  array of numbers, the state bound as a run-time record; the result a number, a record or an array.
- **expr-nesting.ts, static-cost.ts, length-arrays.ts, expr-children.ts, free-names.ts:** nesting, cost, array length
  (`scan` = its source's), children, free references (both names bound in the body).
- **simplify-arrays.ts:** the simplifier visits the body with both names local.
- **evaluate-loop.ts, loop-state.ts:** as above, charging one step per element.

No other package switches on expression kinds, so remark and runtime need no change.

## Tests

- Values: sums, products, running balances, an empty source (`fold` → initial, `scan` → `[]`),
  a loop over `range` whose length comes from an input, nested loops, a loop in a function body
  and in a block, `scan` indexed and passed to `sum`/`len`.
- Scope: the state and element aren't visible outside the body, the initial value and source can't
  see them, equal names are an error, a local of the same name outside is shadowed in the body.
- Types: a non-array source is an error. (The first-slice plan also made a record or array initial
  value or body an error; record state (#482) and array state (CALC-NESTED 4c) later lifted that.)
- Names: `fold` and `scan` still work as ordinary names and as user function names.
- Limits: the cost estimate and the step budget stop a loop over 10,000 elements with a costly body;
  a `scan` result counts toward the array limit.
- Newlines: a loop split before `for`, `in` and `do`.
- An error in one step is the loop's error, and `session.get` reports it at the step's position.
