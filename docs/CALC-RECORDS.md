# Calc records: immutable named fields

Status: **draft design for #216, no decisions yet.** Nothing here is implemented. It builds on
Calc blocks ([CALC-BLOCKS.md](CALC-BLOCKS.md), which reserved the brace spelling) and functions
([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), whose type plan names records). The open choices are
listed as R1–R9 under "Decisions", each with a recommendation.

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
same fields and values are interchangeable.

## The form

```calc
student = { age: 25, income: 100000 }
age = student.age                              // 25
older = { student with age: student.age + 1 }  // a new record; student.age is still 25
q = { name: 1, state: { balance: 5, rate: 2 } }
b = q.state.balance                            // nested access
```

- **Literal:** `{ field: expr, field: expr }`. After `{`, `name :` starts a record (CALC-BLOCKS
  already decided this); anything else starts a block. Fields are separated by `,` (R2). A trailing
  `,` is allowed. Newlines inside are ignored, as inside parentheses.
- **Field names** follow Calc name rules. They live in the record, not in the document's
  namespace, so `{ rate: rate }` is fine and a field may share a name with a built-in or input.
  A field name can't be a reserved word.
- **Access:** `expr.field`, left to right, binding tighter than any operator (like a call):
  `-p.x^2` is `-((p.x)^2)`. It works on any expression of record type: a name, a call result
  (`year(start, 5).tax`), a block result, or a literal (`{ a: 1 }.a`).
- **Derive (R3):** `{ base with field: expr, … }` is a new record with the same fields as `base`,
  some of them replaced. Every replaced field must already exist in `base`, and keep its type. New
  fields can't be added this way (R4).
- **Empty record:** `{}` stays rejected, as CALC-BLOCKS decided.
- **No shorthand:** `{ x }` is a block that returns `x` (decided in #217), never `{ x: x }`.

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
- **Exact shapes (R4).** A record has exactly its fields. `{ a: 1 }` and `{ a: 1, b: 2 }` are
  different types. This is the rule #216 suggests for `if`: both branches must give the same
  field set, with compatible field types, recursively.
- **Functions.** A parameter that is only accessed (`fn f(s) { s.age * 2 }`) must work for any
  record with an `age` field of type number. This needs a small extension to the
  let-polymorphism that CALC-FUNCTIONS F6 recommends: a field constraint "s has `age: number`"
  (row polymorphism in its simplest form). Each call checks its argument against the
  function's field constraints. Functions are not recursive and not first-class, so this always
  terminates (R5).
- **Where a number is needed, a record is an error,** and the message names a field:

  ```
  student is a record { age, income }; use a field, such as student.age
  ```

  This covers `:value[…]`, math `{{…}}`, `when` conditions, chart values, control attributes,
  arithmetic, comparisons and `if` conditions.
- **No record inputs.** `input` stays numeric. A record can hold inputs:
  `person = { age: age, income: income }`.

## Where records can appear

| Site | Record allowed? | Example |
| --- | --- | --- |
| Definitions, block locals and results, `if` branches | yes | `best = if(a.tax < b.tax, a, b)` |
| Function arguments and results | yes | `year(start, rate).balance` |
| Fields of other records | yes | `{ now: y1, before: start }` |
| `:value`, math `{{…}}`, `when`, charts, control attributes | only a numeric field | `:value[student.age]` |
| Input defaults and ranges, control `min`/`max`/`step`, labels | a static numeric field | `input n = 1 in 0..limits.max` |

The interpolation and attribute cases in #216 are covered by the shared placeholder scanner
(#234): `{{ { a: { b: 10 } }.a.b }}` is a placeholder holding a record literal, with the space
after `{{` that D1 requires. A quoted attribute keeps its braces intact (CALC-BLOCKS, "Markdown
and LaTeX boundaries"), so `max="{ lim: 10 }.lim"` reaches the parser whole.

## Evaluation

- **Lazy fields (R6).** A field's expression is evaluated only when something reads it, at most
  once per record value. This matches lazy block locals (CALC-BLOCKS D2) and call-by-need
  arguments (CALC-FUNCTIONS F2): with `p = { a: 1, b: 1/0 }`, `p.a` is 1. Names in an unread
  field are still checked statically.
- **Derive shares unchanged fields.** `{ p with b: 2 }` reuses `p`'s thunk for `a`, so nothing is
  evaluated twice.
- **Constants fold per field.** The simplifier rewrites the projection of a known literal to the
  field's expression: `{ a: 10, b: x }.a` is 10, and stays a constant even though `b` depends on
  an input. Through a definition, `limits = { max: 100, step: rate }` makes `limits.max` a
  constant. Without this, a record holding a single live field would make all its fields live.
- **Dependencies** stay per name: `age = student.age` depends on `student`, and so on everything
  `student`'s fields use. Per-field dependency tracking is a possible refinement, not needed for
  correctness.
- **Limits:** a literal counts one step plus its fields' steps; field access counts one step.
  Proposed new limit: at most 64 fields per record. Nesting is bounded by the existing depth
  budget (`Budget.enter`).
- **Determinism** is unchanged.

## Equality and other operations

- `==` and `!=` on records (R7): rejected in the first version, "records can't be compared; compare
  their fields". Structural equality is easy to add later; it is hard to remove.
- Arithmetic, comparisons and formats on whole records are type errors.
- No field enumeration, no dynamic field names (`p[name]`), no methods.

## Host API

- `session.get(name)` returns a `Result`, which today holds a number. A record-valued name needs
  a new result kind (R8), for example `{ kind: 'record', fields: string[] }`, without the values,
  so that hosts can show "this is a record" without forcing lazy fields.
- The runtime only binds numeric sites, so the DOM side does not change.

## Diagnostics

All positioned:

- literal: duplicate field; missing `:` or value; a reserved word as a field name; more than 64
  fields;
- access: unknown field, with the shape and a close match ("student has no field `agee`; did you
  mean `age`? It has age, income"); access on a number ("rate is a number, not a record");
- derive: a field not in the base ("`{ p with z: … }`: p has no field z; derive can only replace
  fields"); a replaced field changing its type;
- `if`: branches with different shapes, naming the first differing field;
- a record where a number is needed (see "Types");
- function calls: an argument missing a field the function reads.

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
  { prev with balance: balance, tax: (balance - prev.balance) * 0.15 }
}
y1 = year(start)
y2 = year(y1)
```

A schedule of many years still needs one name per year. Removing that needs iteration or `scan`
(docs/CALC-RECURSION.md, #295), which in turn need records for state with several values.
Records come first.

## Decisions

- **R1, the literal and access syntax:** `{ field: expr }` and `expr.field`, as above.
  Recommended, since CALC-BLOCKS already reserved the brace form.
- **R2, field separator:** `,` (recommended, as in JSON and JavaScript) or `;`/newline (as in
  blocks). A comma keeps `{ a: 1; 2 }` an error instead of a confusing mix of record and block.
- **R3, the derive form:**
  - A. `{ base with field: expr }` (recommended): one construct, F#/OCaml style, reads as
    "base, with this changed";
  - B. a spread, `{ ...base, field: expr }`: familiar from JavaScript, but it suggests adding
    fields, which R4 forbids;
  - C. no derive; write every field. Simplest, but derive is one of #216's goals.
  - Nested derive (`{ q with state.balance: 0 }`) is deferred; `{ q with state: { q.state with
    balance: 0 } }` works without it.
- **R4, exact shapes:** a record has exactly its fields, and derive can't add one (recommended).
  The alternative, width subtyping (a record with extra fields fits where fewer are needed),
  makes `if` branch types and error messages harder.
- **R5, functions taking records:** field constraints on parameters (recommended), or checking
  the body again at each call site with the argument types. Both terminate; constraints give
  error messages at the function, which is better.
- **R6, lazy or strict fields:** lazy (recommended), for consistency with D2 and F2.
- **R7, equality:** rejected in the first version (recommended).
- **R8, the host result kind:** `{ kind: 'record', fields }` without values (recommended).
- **R9, display:** none in the first version: a whole record can't be shown. A future
  `:::table` or `:value[record]` that lists fields can be designed with lists (DESIGN §4.8).

## Out of scope

Optional or missing fields, `None`/`Option`, mutable fields, methods, arrays and lists, loops,
recursion, record inputs, dynamic field names, record equality, and nested derive.

## Test plan (once the decisions are made)

- **Calc:** literals, nested literals, access chains, access on call and block results and on a
  literal; derive with one and several fields; lazy fields (`{ a: 1, b: 1/0 }.a`); constant
  folding per field; every diagnostic above with its span; `if` with matching and mismatched
  shapes; functions taking, returning and deriving records; the 64-field limit.
- **Lexer:** `p.x`, `f(1).x`, `{ a: 1 }.a`, `1.5`, `.5`, `1..10`, `a..b`, `p.5`.
- **Host:** the #216 integration cases: `{{ { a: { b: 10 } }.a.b }}`, adjacent closing braces,
  consecutive placeholders, a malformed literal in a placeholder; a constant projection in
  `max="…"`; an input-dependent projection rejected at a constant-only site; a live projection in
  `when`; a whole record in a numeric site.
