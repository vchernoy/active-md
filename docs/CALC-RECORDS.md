# Calc records: immutable named fields

Status: **implemented.** Design decided (R1–R10), implemented in phases. Phase 1, literals and
field access, was released in 0.21.0 (#298). Phases 2 to 5 were released in 0.22.0: records in
user functions (#316), `with` and `with new` (#323), structural `==` and `!=` (#327; hashing is
deferred until sets or dictionaries) and the host result kind (#333). The overview of all Calc design work is #315.
Since CALC-NESTED milestone 4b (0.31.0), a field can also hold an array of numbers or of
records, flattened at document level into an array name such as `b.rates`; see
[CALC-NESTED.md](CALC-NESTED.md).

This note builds on Calc blocks ([CALC-BLOCKS.md](CALC-BLOCKS.md), which reserved the brace
spelling) and functions ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), whose type
plan this extends). The decisions are listed under "Decisions"; "Phases" says what ships when.

Baseline: ActiveMD `7ccd3b1` (0.20.0, after functions).

## Why

A computation sometimes produces several related numbers that travel together. The motivating
case is a year-by-year account calculation: each year passes a balance, a basis and a tax to the
next one. Without records, each of these needs a separate top-level name per year, or a function
per field. With records, a year is one value:

```calc
input rate = 5 in 0..20
start = { balance: 10000, basis: 10000, tax: 0 }
fn year(prev, rate) {
  growth = prev.balance * rate / 100
  { balance: prev.balance + growth, basis: prev.basis, tax: growth * 0.15 }
}
y1 = year(start, rate)
y2 = year(y1, rate)
```

Records are plain data: named fields, no methods, no mutation, no identity. Two records with the
same fields and values are interchangeable: they are equal, and they hash the same (R7).

## The form

```calc
student = { age: 25, income: 100000 }
age = student.age                                 // 25
older = student with { age: student.age + 1 }     // a new record; student.age is still 25
taxed = student with new { tax: 20 }              // a new record with one more field
q = { name: 1, state: { balance: 5, rate: 2 } }
b = q.state.balance                               // nested access
```

- **Literal:** `{ field: expr, field: expr }`. Fields are separated by `,` (R2). A trailing `,` is
  allowed. Newlines inside are spaces, as inside parentheses: no statement can end there (#361).
- **Braces (R10):** after `{`, `name :` starts a record literal; anything else starts a block.
  There is no third brace form: `with` is an operator outside the braces. Future sets and
  dictionaries don't use braces (see R10).
- **Field names** follow Calc name rules. They live in the record, not in the document's
  namespace, so `{ rate: rate }` is fine and a field may share a name with a built-in or input.
  A field name can't be a reserved word.
- **Access:** `expr.field`, left to right, binding tighter than any operator (like a call):
  `-p.x^2` is `-((p.x)^2)`. It works on any expression of record type: a name, a call result
  (`year(start, 5).tax`), a block result, or a literal (`{ a: 1 }.a`).
- **Derive (R3, R4):** `base with record` is an infix operator. It returns a new record: `base`'s
  fields, with the right side's values replacing them.
  - `with` **replaces only.** Every field on the right must already exist in `base`, with the same
    type. `student with { incme: 5 }` is an error: "student has no field `incme`; did you mean
    `income`? Use `with new` to add a field".
  - `with new` **adds only.** Every field on the right must be new. `student with new { age: 3 }`
    is an error: "student already has `age`; use `with` to replace it".
  - The right side is any record expression: a literal, a name, a call or a block. Its fields
    must be known where it is used, so a function can't take the right side as a parameter.
  - In a function, `with` keeps the base's type: `fn older(s) { s with { age: s.age + 1 } }`
    takes any record with `age: number` and returns the same type, so extra fields pass through.
  - `with new` on a parameter whose fields are still open is an error in phase 3 ("with new
    needs all the fields of "s" to be known here"). Typing "the parameter's record plus `tax`,
    which it must not have" needs row extension with "lacks" constraints; it can follow if
    documents need it. On a literal, a document record or a call result it works anywhere.
  - It chains left to right: `y with z with new w` is `(y with z) with new w`.
  - Nested changes compose: `q with { state: q.state with { balance: 0 } }`.
  - Precedence: below arithmetic, above comparisons. `y with z == w` is `(y with z) == w`. Access
    binds tighter, so `(y with { a: 1 }).a` needs the parentheses.
- **Empty record:** `{}` stays rejected, as CALC-BLOCKS decided.
- **No shorthand:** `{ x }` is a block that returns `x` (decided in #217), never `{ x: x }`.
- **Reserved words:** `with` and `new`. No calc block in `examples/` uses either as a name.

### Lexing

`.` is a token only when a name or `}` or `)` comes right before it and a letter or `_` right
after: `p.x`, `f(1).x`, `{ a: 1 }.a`. Everything else keeps today's meaning: `.5` and `1.5` are
numbers, and `..` is a range. `p.5` stays an error ("expected a field name after `.`").

## Types

Records bring the first type besides number, so the plan in CALC-FUNCTIONS ("Types") becomes
real. Types are inferred; nothing is annotated.

- **A record's type is its shape:** the set of field names, each with its type, for example
  `{ age: number, income: number }`. Shapes are structural: two records with the same fields
  and field types have the same type, wherever they were written. Field order doesn't matter for
  the type. Display and error messages use the order written in the literal.
- **Exact shapes (R4).** A record value has exactly its fields. `{ a: 1 }` and `{ a: 1, b: 2 }`
  are different types, and both branches of an `if` must give the same shape. Only `with new`
  makes a wider record, and only on purpose.
- **Functions infer constraints from their bodies (R5).** A parameter's type is whatever its uses
  require, collected as constraints on a type variable. The call adds the concrete argument types
  and checks them against those constraints:

  ```calc
  fn h(x) { x * 3 }           // x: number (arithmetic needs numbers)
  fn older(s) { s with { age: s.age + 1 } }   // s: any record with age: number
  fn same(x, y, z) { x == y or x == z }       // x, y, z: one T with ==
  ```

  The constraints are a closed, built-in set: arithmetic operators (with their result types),
  `==` and hashing, ordering `<`, and "has field `f: T`". There are no user-defined traits or
  interfaces. Arithmetic and ordering need numbers, so `x * 3` fixes `x` to a number; `==` and
  `in` also accept strings, records and arrays, and the field constraint applies to records.
- **Generics are implicit.** `fn h(x) { x * 3 }` works for every argument type that satisfies its
  constraints, with no annotation. Functions are not recursive and not first-class, so checking
  each call against its function's constraints always terminates. Errors point at the call and
  name the requirement: `h(student)` is "argument 1 of h is a record { age, income }, but a number
  is needed". A body whose
  constraints no type can meet (for example `x * 3` and `x.age` on the same `x`) is an error at
  the function.
- **Where a number is needed, a record is an error,** and the message names a field:

  ```
  student is a record { age, income }; use a field, such as student.age
  ```

  This covers `:value[…]`, math `{{…}}`, `when` conditions, chart values, control attributes,
  arithmetic, ordering and `if` conditions.
- **Record inputs (#580).** `input person = {age: 25, income: 100000}` has a fixed
  shape and accepts whole-record updates. Nested records and array-valued fields
  are supported. See [DESIGN §4.2](DESIGN.md#42-definitions-and-inputs).

## Where records can appear

| Site | Record allowed? | Example |
| --- | --- | --- |
| Definitions, block locals and results, `if` branches | yes | `best = if(a.tax < b.tax, a, b)` |
| Function arguments and results | yes | `year(start, rate).balance` |
| Fields of other records | yes | `{ now: y1, before: start }` |
| `==` and `!=` | yes, with the same shape on both sides | `a == b` |
| `:value`, math `{{…}}`, `when`, charts, control attributes | only a numeric field | `:value[student.age]` |
| Input defaults and ranges, control `min`/`max`/`step`, labels | a static numeric field | `input n = 1 in 0..limits.max` |

The interpolation and attribute cases in #216 are covered by the shared placeholder scanner
(#234): `{{ { a: { b: 10 } }.a.b }}` is a placeholder holding a record literal, with the space
after `{{` that D1 requires. A quoted attribute keeps its braces intact (CALC-BLOCKS, "Markdown
and LaTeX boundaries"), so `max="{ lim: 10 }.lim"` reaches the parser whole.

## Evaluation

- **One call per document record (#351).** The fields of `r = f(x)`, or of `{ a, b } = f(x)`,
  are still analysed one by one: a field that folds stays a constant, and each field keeps its own
  dependencies. A live field then reads its field from one shared call, which evaluation runs once
  per pass, so work the fields share inside `f` (a local several fields use) is done once, not
  once per field. Analysis reduces a function to a field once per function, not once per call, so
  a recurrence such as `y19 = next(y18)` … `y57 = next(y56)` is analysed in close to linear time.
- **Lazy fields (R6).** A field's expression is evaluated only when something reads it, at most
  once per record value. This matches lazy block locals (CALC-BLOCKS D2) and call-by-need
  arguments (CALC-FUNCTIONS F2): with `p = { a: 1, b: 1/0 }`, `p.a` is 1. Names in an unread
  field are still checked statically.
- **Derive shares unchanged fields.** `p with { b: 2 }` reuses `p`'s field `a` as it is, so
  nothing is evaluated twice. Each side of `with` is evaluated only when a field it supplies is
  read (#323): `(if(1/0, p, q) with { a: 3 }).a` is 3, in the document and in a function alike.
  Both sides are still checked.
- **Constants fold per field.** `{ a: 10, b: x }.a` is 10, and stays a constant even though `b`
  depends on an input. Through a definition, `limits = { max: 100, step: rate }` makes
  `limits.max` a constant.
- **Dependencies** are per field where the analysis can see the field, and per name otherwise.
- **Limits:** at most 64 fields per record literal. Building a record value counts one step;
  each field is charged when it is first read, and a field access counts one step. Nesting is bounded by the existing depth budget. A record
  that becomes names (a definition or a block local) has at most 2000 numeric fields, nested
  ones included. An inferred type nests at most 64 records deep and a function's signature has
  at most 2000 parts (#316): types can double at every call, so both bounds are needed.
  - Where the 2000-field limit applies: a record literal as written, and any record that becomes
    names (a definition or a block local), including a derived one (`y = d(1) with { v: 2 }`) and
    one returned by a function. The message for the names case ends "read only the fields you
    need".
  - Where it doesn't: reading one field. `d(1).v`, `(d(1) with { v: 2 }).v` and the same `with`
    inside a function are accepted however large the record is, because the other fields are
    kept for checking as one record expression, never one per numeric field (#332).
- **Determinism** is unchanged.

## Equality and hashing (R7)

- `==` and `!=` compare records structurally: equal when they have the same fields and every
  field is equal. Comparing records with different shapes is a type error, not `false`; it
  catches mistakes such as comparing `a with new { tax: 1 }` to `a`.
- Every data value is hashable, so that a future immutable dictionary can use any value as a
  key, records included. The hash agrees with `==`: `0` and `-0` are the same key.
- `==` and hashing read every field, so they force lazy fields: `{ a: 1, b: 1/0 } == x` is an
  error, while `.a` alone is not.
- Ordering (`<`) is not defined on records.
- If functions ever become values (for example lambdas for `scan`), they will be the one kind of
  value that is not hashable.

## Destructuring (#357)

`{ x, y } = p` defines one name per field it lists, each reading that field of `p`:

```calc
p = { x: 3, y: 4 }
{ x, y } = p                            // x = p.x, y = p.y
d = sqrt(x^2 + y^2)                     // 5
d = { { x, y } = p; sqrt(x^2 + y^2) }   // in a block the names are local
{ x: px, y: py } = p                    // renaming: field x into name px
{ x } = p                               // a partial pattern: other fields are not needed
fn norm(q) { { x, y } = q; sqrt(x^2 + y^2) }
s = { pos: { x: 1, y: 2 }, m: 3 }
{ pos: { x: sx, y: sy }, m } = s         // nested (#809): sx = s.pos.x, sy = s.pos.y, m = s.m
fn dist({ x, y }) sqrt(x^2 + y^2)       // a parameter pattern (#809): dist(p) is 5
```

- **It is ordinary definitions.** The names follow single assignment and define-before-use, and
  get the usual errors for a duplicate, a reserved word, a built-in, or a name already defined. In
  a block they are locals, with the usual unused-local warning at the name in the pattern, and the
  block still needs a result.
- **The right side** is any record expression: a name, a field chain, a call, `with`, `if`. At the
  top level each name reads its field through that expression. Records are lazy, so a name
  evaluates only what its field needs, and its dependencies are its own field's. In a block a
  right side that is not a name is one hidden local, evaluated once. Messages never show the
  hidden local; they say "the record".
- **Errors keep the field messages.** A pattern error is positioned where its cause is written:
  - a missing field, at the field in the pattern: `"p" has no field "z"; did you mean "x"? It has x, y`
    (several missing fields are reported in source order, placeholders included);
  - a number on the right, at the right side, the value that is not a record (#844):
    `"p" is a number, not a record, so it has no field "x"`; a loop pattern has no right side in the
    source, so there it is the pattern (`for { x } in [1, 2] do x`);
  - an argument that is a number or lacks a destructured field, at the argument, as for `q.x`.

  An error in the shared right side is reported once.
- **Nested patterns (#809):** `field: { … }` takes that field apart in turn. A name reads its field
  chain (`s.pos.x`), so it still evaluates only the fields on its path and depends on that field
  alone. Patterns nest at most 8 levels, and the whole pattern names at most 64 fields. A name is
  defined once across the whole pattern. A missing or non-record nested field is reported at the
  field (`"s.m" is a number, not a record, so it has no field "x"`); a function argument that
  lacks one, at the argument (`argument 1 of f has a field "pos" that has no field "z"`).
- **Parameter patterns (#809):** a pattern can stand for a function parameter, next to plain ones:
  `fn scale({ pos: { x }, k }, s) x * k + s`. It is a hidden parameter whose names are the body's
  first locals, so an argument may have more fields, unread fields stay lazy, and the inferred
  signature is the same as for `fn scale(q, s) { { pos: { x }, k } = q; x * k + s }`.
  - A wrong argument is reported at the argument: `argument 1 of dist has no field "y"`.
  - Every parameter name, plain or in a pattern, is defined once, and a body local can't reuse
    one: `"x" is already a parameter of f`, at the later name.
  - An unused pattern name gets the parameter warning: `the parameter "y" is not used by f`.
  - Messages never show the hidden parameter.
- **A malformed pattern** is a positioned error: `{ } = p`, a missing `,`, a field that isn't a
  name, `{ x: 2 }`. Its names still exist, as errors, so their uses add no "unknown name".
- **Recognised by `=` after the matching `}`.** A braced line with no `=` is still not a statement,
  and a block result `{ … }` keeps its meaning.
- **Patterns in `for`, `fold` and `scan`** (#809): `for { x, y } in pts do x * y`,
  `fold { bal, n } = start for { y } in pts do …`; see CALC-LOOPS "Record patterns in `for`".
- **Placeholders (#818):** `{ x, y: _ } = p` requires the field `y` without binding or evaluating
  it, in every place a pattern goes; `{ x }` alone accepts any record with `x`. A placeholder needs
  the field's name (`{ x, _ }` is an error), and a statement pattern must bind at least one real
  name.
- **Not in this version:**
  - array patterns (#108; decided not now, #844). `[x, y] = a`, `for [i, j] in …`, `fold [s, t] = …`
    and `fn f([p, q])` give the error `array patterns are not supported; bind the array to a name and read x = a[0]`, at the
    `[ … ]`. The names in a statement's pattern still count as defined, so their uses add no further errors.

## Host API

- `session.get(name)` returns a `NameResult`: a `Result` (a number or an error) or, for a
  record-valued name, `{ kind: 'record', fields }` (R8, implemented in #333).
  - `fields` lists the record's own fields in written order (`RecordResult.fields`), with no
    values, so no lazy field is evaluated.
  - A host reads each field by its dotted name, `session.get('student.age')`. A nested record
    is a record too: `session.get('q.state')`.
  - A record whose definition has an error gives that error, as before.
  - The entry never changes, so it never appears in a `subscribe` change set.
- `Result` itself is unchanged. Bindings (`compile(...).evaluate()`), `evaluate()` and
  `evaluateExpr` produce only numbers or errors (since 0.36.0 also strings, through `evaluate()`
  and `compileDisplay`), because a whole record in a binding is a
  positioned error. `evaluateExpr`'s `Lookup` accepts a `NameResult`, so `session.get` can be
  passed to it. A record name read whole there is an error result, never a crash.
- The runtime only binds numeric sites, so the DOM side does not change.

## Diagnostics

An error is reported once, where it is. A value that depends on a name with an error has an
unknown type, so reading its fields, deriving from it or using it as an `if` branch adds no
diagnostic of its own. Evaluation reports "depends on an error in …" instead (#331, #334).
In a function, the same holds for a part of such a value (`b.d`, `b[0]`), for a call that gives one,
and for a parameter whose type is made one with theirs, as in `if c then b.d else p`: their fields
would be known without that error, so `with` and `with new`, which need all the fields there, add no
diagnostic either (#949). Without such a tie, `p with new { … }` keeps its diagnostic.

A field that is built from an empty list has no known type either, and no error: `pos` in
`for r in rows do { pos: r.pos }`, when `rows` is `[]`. So an unknown type is no proof of an error,
and a value of one can exist, as in `(if len(rows) == 0 then p else rows[0].pos) with { a: 2 }` or
`p with { a: 2 }` after `p == b`. There evaluation does the `with` and checks what the types could
not (#964): every field of the right side must be in the base for `with`, and none for `with new`.
This reads the base, and the right side if its fields aren't known, so an error there is the result.
Each field of the right side takes a step there (DESIGN §4.10). Other `with`s take none for their fields.

All positioned:

- literal: duplicate field; missing `:` or value; a reserved word as a field name; more than 64
  fields;
- access: unknown field, with the shape and a close match ("student has no field `agee`; did you
  mean `age`? It has age, income"); access on a number ("rate is a number, not a record");
- derive: `with` naming a field the base lacks; `with new` naming a field the base has; a
  replaced field changing its type; either side not a record;
- `if`: branches with different shapes, naming the first differing field;
- `==` on records with different shapes;
- a record where a number is needed (see "Types");
- function calls (#316), at the argument: "argument 1 of bal has no field "balance"", "argument 1
  of k has a field "meta" that is a number, but a record with "k" is needed";
- function bodies, at the use: ""x" is used as a record with "a", but a number is needed", "the
  branches of if must have the same type: this branch has a field "other" that a record
  { balance } doesn't have";
- destructuring (#357): a missing field at the field in the pattern; a number on the right; a
  malformed pattern;
- types or results past the limits above.

## Before and after

Before (0.20.0): one name per field per year.

```calc
input rate = 5 in 0..20
bal1 = 10000 * (1 + rate / 100)
basis1 = 10000
tax1 = (bal1 - 10000) * 0.15
bal2 = bal1 * (1 + rate / 100)
basis2 = basis1
tax2 = (bal2 - bal1) * 0.15
```

After: one record per year and one function for the step.

```calc
input rate = 5 in 0..20
start = { balance: 10000, basis: 10000, tax: 0 }
fn year(prev) {
  balance = prev.balance * (1 + rate / 100)
  prev with { balance: balance, tax: (balance - prev.balance) * 0.15 }
}
y1 = year(start)
y2 = year(y1)
```

A schedule of many years still needed one name per year when this was written. Removing that
needed iteration or `scan` (docs/CALC-RECURSION.md, #295), which in turn needed records for state
with several values, so records came first. Since then `scan … for` with a record state does it
in one name ([CALC-LOOPS.md](CALC-LOOPS.md)).

## Phases

Each phase is its own issue and pull request. Each one is complete for what it covers, with
positioned diagnostics and tests.

1. **Literals and access (#298).** `{ f: e }`, `e.f`, records in definitions, block locals, block
   results and `if` branches, constants folding per field, and the "record where a number is
   needed" error. Records stay inside the calc analysis: the parser resolves every field access
   to the field's own expression, so the evaluator, the simplifier and the host see only numbers.
   A record-valued name is not a definition the host can read. Not in phase 1: records as
   function arguments or results (phase 2), `with`, `==`.
   - Because of that resolution, a block that returns a record is evaluated once per field read,
     not once per record. Calc is pure, so only the step count changes.
   - Implemented: reading one field of a literal keeps the other fields as unused locals, so they
     are checked (names, calls, scope) but never evaluated. A record's fields share the record's
     source dependencies, so a control label (#128) can't read a constant field of a record that
     also holds an input, while `max="limits.max"` still accepts that constant. In `{{…}}`, a
     record literal anywhere inside counts as Calc: `{{ 2 * ({ a: 10 }.a) }}`.
2. **Records in user functions (#316), implemented (released in 0.22.0).** Records as arguments and
   results, nested ones included. Designed in [the #216 follow-up](https://github.com/vchernoy/active-md/issues/216#issuecomment-7609225131):
   - **Inference:** each parameter gets a fresh type variable. Constraints come from literals,
     operators, field access, conditionals and calls to earlier functions. Types that must match
     are unified, and a concrete type is fixed where the body forces it (`x + 1` makes `x` a
     number). What remains stays in the function's inferred signature, and each call is checked
     with fresh copies of it. A body whose constraints contradict each other is an error at the
     function, even if it is never called. This is Hindley–Milner-style inference over the
     closed set of Calc constraints (R5, F6).
   - **Open requirements, exact values:** `fn bump(r) { { balance: r.balance + 1, meta: r.meta } }`
     requires `r.balance: number` and `r.meta: T`. An argument with extra fields is accepted, and
     `bump` returns exactly the two fields it writes, with `meta`'s type kept per call.
     `fn wrap(x) { { value: x } }` is generic. This works like row polymorphism (Elm's record
     access); there is no subtyping on values and no implicit projection.
   - **Complete types before folding:** every branch of an `if` must have the same type, even
     when only a shared field is read and even when the condition folds. Both branches are
     type-checked; only the selected one is evaluated. A type doesn't prove a value constant, so
     folding per field, live dependencies and the #128 label rule stay as they are.
   - **Unchanged:** define-before-use, no recursion, numeric inputs, lazy arguments and fields,
     no functions as data.
   - **The evaluation representation: decided, internal record values** ([#316](https://github.com/vchernoy/active-md/issues/316#issuecomment-7616786273)).
     Resolution to numbers through calls would depend on specialisation, which stops at
     `MAX_SPECIALISATIONS`, and type checking must never stop with it. Internal values are
     separate from the public host API (R8), which stays as it is.
   - **Implemented:**
     - `infer.ts` infers each function's signature once, at its definition, with a union-find
       over number, exact record and type variable; a variable carries the fields read from it.
       Each call, in a body, a definition or a binding, is checked against fresh copies of the
       callee's signature. Neither step depends on the simplifier.
     - Inside a function body records stay records. A document record named in a body, or
       passed as an argument, becomes a record expression built from its numeric fields
       (`{ balance: acct.balance, … }`).
     - Document records keep phase 1's flattening. A definition or block local whose value is a
       call's record result becomes one name per field, each reading its field of the call at
       run time, so a field is computed only where it is read.
     - The evaluator has internal record values whose fields are evaluated on first read, where
       the record was written, then reused. A statement or binding still gives a number.
     - The simplifier projects a field of a record literal and a field of a call: the call goes
       to a copy of the function that computes only that field (`pair(5, r).c` reads only what
       `c` reads), and a function that passes a parameter through (`fn pass(r) { r }`) reads the
       field of the argument. A constant field next to a live one stays constant, as in phase 1.
     - An error in a field that is read after its function returned still names the function and
       the call, as an error inside the call does (#286).
     - The acceptance tests of #316 are in `packages/calc/test/records-functions.test.ts`, with
       host checks in the remark and runtime record tests.
3. **Derive (#323), implemented (released in 0.22.0).** `with` and `with new`, with the rules under
   "Derive" above.
   - In the document, a derived record is resolved like a literal: each field comes from the
     right side if it has it, otherwise from the base, so constants still fold per field. A
     replaced field of a literal base is kept once as an unused local, so its names are checked.
   - In a function, a derived record is a run-time record value that shares the base's field
     cells, so an unchanged field is evaluated at most once.
   - The simplifier reads a field of a derived record from the right side's literal or the base,
     and a record literal argument passes only the fields its parameter's body reads. So
     `older({ age: 25, income: rate }).age` is the constant 26.
   - Tests: `packages/calc/test/records-with.test.ts` and the remark records test.
4. **Equality (#327), implemented (released in 0.22.0); hashing deferred.** Structural `==` and `!=` as
   in R7.
   - In the document, two records of the same shape compare at run time. Different shapes, or
     a record against a number, are positioned errors at the operator.
   - In a function, `==` makes both sides the same type, whatever it is:
     `fn same(x, y) { x == y }` is `(T, T) -> number`. A mismatch is an error at the argument,
     or at the right side in a body.
   - The evaluator reads every field of both sides, in the left side's written order, even after
     a difference, so an error in any field is reported. Each field compared costs a step, so a
     comparison of exponentially shared records stops at the step limit.
   - A comparison of constant records folds to a constant, in the document and through a
     function (`same({ v: 1 }, { v: 1 })`), so it can bound an input. In a function its cost is
     only known once it runs, so the folded constant keeps the steps that evaluation took (#336).
     Such folds are tried within one extra step budget for the whole document, failed tries
     included; once it is spent, they are left to evaluation.
   - Hashing, the other half of R7, is only needed by sets and dictionaries; it waits for them.
     Equal records must hash equally then.
   - Tests: `packages/calc/test/records-equality.test.ts` and the remark records test.
5. **Host result kind (R8, #333), implemented (released in 0.22.0).** `session.get` returns
   `{ kind: 'record', fields }` for a record-valued name; see "Host API". Internal record values
   at run time arrived with phase 2. Tests: `packages/calc/test/records-host.test.ts`.

## Decisions

- **R1, the literal and access syntax:** decided: `{ field: expr }` and `expr.field`.
- **R2, field separator:** decided: `,`. It keeps `{ a: 1; 2 }` an error instead of a confusing mix
  of record and block.
- **R3, the derive form:** decided: the infix operator `base with record`, left-associative and
  chainable. It replaced the earlier `{ base with field: expr }` draft, which needed a third brace
  form. A spread (`{ ...base, f: e }`) was rejected. Nested derive needs no syntax of its own:
  `q with { state: q.state with { balance: 0 } }`.
- **R4, shapes:** decided: values have exact shapes. `with` replaces only and `with new` adds only,
  so adding a field is always explicit, and each mistake is a positioned error instead of a
  near-miss warning. No width subtyping on values; functions get flexibility from field
  constraints (R5).
- **R5, function types:** decided: constraints inferred from the body (built-in operators, `==`,
  ordering, field access), checked at each call. Generics are implicit. No user-defined traits.
  Phase 2 makes this concrete: Hindley–Milner-style inference with open field requirements on
  parameters and exact shapes on values (#316).
- **R6, lazy or strict fields:** decided: lazy, for consistency with D2 and F2.
- **R7, equality:** decided: structural `==` and `!=`, with a hash that agrees; different shapes
  are a type error. Every data value is hashable.
- **R8, the host result kind:** decided: `{ kind: 'record', fields }` without values;
  implemented in #333, from `session.get` only.
- **R9, display:** decided: none in the first version: a whole record can't be shown. Tables of
  records later shipped as `:::table rows=` ([CONTROLS.md](CONTROLS.md#generated-rows)).
- **R10, braces:** decided: braces are for blocks and records only. Future dictionaries and sets
  get their own spelling, for example `dict(k: v, …)` and `set(1, 2, 3)`, or `[k: v]` for a
  dictionary, so that `{ x: 1 }` never has to be told apart from a dictionary keyed by `x`, and
  `{x}` stays a block rather than a one-element set.

## Out of scope

Optional or missing fields, `None`/`Option`, mutable fields, methods, arrays and lists (now in
[CALC-NESTED.md](CALC-NESTED.md)), loops (now in [CALC-LOOPS.md](CALC-LOOPS.md)),
recursion, dynamic field names, and ordering on records.

## Test plan

- **Calc:** literals, nested literals, access chains, access on call and block results and on a
  literal; `with` and `with new` with one and several fields, chained; lazy fields
  (`{ a: 1, b: 1/0 }.a`); constant folding per field; every diagnostic above with its span; `if`
  with matching and mismatched shapes; functions taking, returning and deriving records, and
  calls that fail a constraint; `==` on equal, unequal and differently shaped records; the
  64-field limit.
- **Lexer:** `p.x`, `f(1).x`, `{ a: 1 }.a`, `1.5`, `.5`, `1..10`, `a..b`, `p.5`.
- **Host:** the #216 integration cases: `{{ { a: { b: 10 } }.a.b }}`, adjacent closing braces,
  consecutive placeholders, a malformed literal in a placeholder; a constant projection in
  `max="…"`; an input-dependent projection rejected at a constant-only site; a live projection in
  `when`; a whole record in a numeric site.
