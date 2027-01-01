# Calc functions: named blocks with parameters

Status: **implemented** (#275), released in 0.20.0. Decisions F1–F6 were taken as recommended below; F6 is implemented with records phase 2 (#316, released in 0.22.0). F7 is optional.
Since records phase 2 (#316), function signatures are inferred from their bodies (F6, `infer.ts`). This note was
written as the design before the implementation; passages that describe the plan say so, and
"Implemented" notes record what the code does. It builds on Calc blocks
([CALC-BLOCKS.md](CALC-BLOCKS.md), #217), which planned for this reuse: "a call would add immutable
parameter bindings in a new scope and then evaluate the block". It replaces the sketches in DESIGN
§4.2 (`cost(n) = n * 1500`) and §4.6 (clauses). Recursion (§4.7) stays out.

Baseline: written against ActiveMD 0.19.2, before functions; they shipped in 0.20.0.

## The form

```calc
fn f1() { 5 }
fn f2(x) { x + 5 }
fn f3(x, y) { z = x + y + 1; x^2 - z }
fn f4(x) x + 5
fn pt(x) { a: x, b: 2 }
```

- `fn name(params) body`. The body is any Calc expression, as on the right side of `=` (#356):
  `fn f2(x) x + 5`, a block, or a record (`fn pt(x) { a: x, b: 2 }`). A block body has the same
  grammar and rules as any block: locals, newlines or `;` as separators, exactly one result, lazy
  locals and nested blocks. `{ 5 }` is a block with only a result. `{}` is rejected, as it is for
  blocks. An expression body is a block with only a result, so every rule below applies to it.
- The body may start on the next line: `fn f(x)` can't end a statement, so the newline is a space
  (#361). The body is one expression like any other, so `fn f(x) { x } + 1` is `x + 1`. There is
  no `=`: `fn f(x) = x` is an error that says so. A header with no body, such as `fn f(x)` at the
  end of a block or followed by `;`, is an error.
- A call is an ordinary call expression, `f3(2, rate)`. It is valid wherever an expression is
  valid, subject to that site's type and constancy rules (see "Where calls can appear").
- A function definition is a top-level statement of a calc block, like `input`. It can't appear
  inside a block, `when` or an expression (F4).
- `fn` is a reserved word (`RESERVED` in `packages/calc/src/builtins.ts`). No bundled example or
  test document used `fn` as a name when it was added. A document that does gets the existing
  "`fn` is a reserved word" error at that name.

Why a keyword instead of `f2(x) = x + 5`: the statement is recognised by its first token, so a
call on the left of `=` never has to be told apart from a definition. Readers can also scan a
calc block for `fn` (F1).

## Scope: lexical, fixed where the function is defined

1. **A body sees its parameters, its own locals, and document names defined above the `fn`.**
   That includes inputs, values and earlier functions, in the same or an earlier calc block. This
   is the existing define-before-use rule. A name defined below the function is an error inside
   it, even if every call comes later:

   ```calc
   fn h(x) { x + later }   // error: "later" is used before it is defined (line 2)
   later = 1
   ```

2. **The caller's locals are never visible.** Scope comes from where the function is defined,
   not from where it is called:

   ```calc
   input rate = 5 in 0..20
   fn g(x) { x + rate }
   a = { rate = 100; g(1) }   // 6 with the default: g reads the input rate, not the local
   ```

   Implemented: a block's evaluation frame points to its parent frame, but a call frame has no
   parent. It holds only the parameters, and its lookups go from parameters and locals straight
   to document names (`Frame` in `evaluate.ts`).

3. **Parameters behave like locals.** A parameter may shadow a document name, input included
   (CALC-BLOCKS D3). Duplicate parameters are an error. A body local can't reuse a parameter
   name: that is the existing "no duplicates in one block" rule, since parameters are the
   outermost names of the body. CALC-BLOCKS rules 5 and 6 apply as written.
4. **Calls follow definition order.** A function can call only functions defined above it, so
   the call graph has no cycles and there is no recursion. Every analysis below relies on this:
   function summaries are computed in one pass in document order, and inlining always ends.
5. **Names:** a function can't be named after a built-in, a reserved word or another document
   name. Functions and values share one namespace: `x = f2` is "`f2` is a function; call it as
   `f2(…)`", also in an array (`xs = [1, f2]`, #858), and `rate(2)` is "`rate` is not a function". There is
   no overloading by arity.

## Types

Implemented (#316, 0.22.0; `infer.ts`): Calc has numbers, strings, records and arrays, and
function signatures are inferred from their bodies, with no annotations. Besides the inferred
types, calls check arity (`f2()` is "f2 takes 1 argument, got 0") and function versus value
(rule 5). Arithmetic in a body fixes a parameter to a number: with `fn h(x) { x * 3 }`, the call
`h({age: 1})` is "argument 1 of h is a record { age }, but a number is needed". A parameter that
is only passed through stays generic, so `fn pick(c, a, b) if c then a else b` works with numbers,
strings and records alike.

The design, written when every value was a number (records: [CALC-RECORDS.md](CALC-RECORDS.md),
#216), and implemented as described:

- Constraints come from the body: arithmetic and comparisons need numbers, `and`/`or`/`not` need
  booleans once there is a separate bool type, `r.field` needs a record with that field, and both
  `if` branches must have the same type. A built-in's signature constrains its arguments.
- A parameter that is only passed through (`fn pick(c, a, b) { if(c, a, b) }`) gets a type
  variable. **Recommended (F6):** let-polymorphism in the Hindley–Milner style. Generalise each
  top-level function once it is checked, and instantiate it fresh at each call. This needs no
  annotations and always terminates here, since there are no recursive or first-class functions.
  The alternative, checking the body once per call site with the argument types, gives the same
  answers but worse error positions.
- Result type: the body block's result type, as for blocks. No annotations in the first version.
  `fn f(x: number): number { … }` can come later as an optional check.

## What the analysis derives

As designed, one pass in document order computes a **summary** for each function. Implemented:
`UserFunction` keeps `free` (after preparation, only the live names) and `depth`, unused
parameters get a warning, and the other items are worked out where they are needed, while
preparing each call:

| Item | Meaning |
| --- | --- |
| `params` | the authored parameters, one per argument: a name, `_` for a placeholder, `{ … }` for a record pattern (#842); the hidden names these lower to stay internal (`binders`). Types, and whether each one is used (an unused parameter gets a warning, like an unused local) |
| `result` | type |
| `free` | document names the body reads, directly or through functions it calls, split into proven constants and live names (inputs, or values that depend on inputs) |
| `localDeps` | for each local and for the result: the parameters and live document names it depends on, directly or through other locals |
| `constant` | the result's value, if it depends on no parameter and no live name |

For the three examples, and for one that reads document names:

```calc
input rate = 5 in 0..20
k = 2
fn g(x) { x * k + rate }
```

| Function | Result depends on | Locals | Folds when |
| --- | --- | --- | --- |
| `f1()` | nothing | — | always: every call is `5` |
| `f2(x)` | `x` | — | `x` is constant |
| `f3(x, y)` | `x`, `y` | `z`: `x`, `y` | both arguments are constant |
| `g(x)` | `x`, input `rate`; `k` is a proven constant | — | never: it reads an input |

At a call site, this is a binding-time analysis: the call is **static** when every parameter its
result needs is bound to a constant argument and every live name in `free` is absent. Otherwise
it is **dynamic**, and its live dependencies are the dynamic arguments' dependencies plus the
function's live `free` names. Parameters the result doesn't need don't count, because they are
never evaluated (F2).

### Folding and specialisation at call sites

Expression preparation (DESIGN "Expression preparation", #45) gets one new case, a call to a
user function. The fold rules don't change: closed successful expressions fold, there is no
reassociation and no identities like `x * 0`, and domain errors are not folded.

- **Static call:** evaluate it once and replace it with the value, keeping its step cost, as for
  any folded node. `f2(3)` → `8`, `f3(1, 2)` → `-3`, `f1()` → `5`.
- **Dynamic call:** specialise it. Substitute the constant arguments, fold what that allows, and
  keep the rest live:

  | Call | Prepared form | Live deps |
  | --- | --- | --- |
  | `f2(rate)` | `rate + 5` | `rate` |
  | `f3(2, rate)` | `{ z = 2 + rate + 1; 4 - z }` (`x^2` folded; `2 + rate + 1` is not reassociated) | `rate` |
  | `g(3)` | `6 + rate` (`3 * k` folded) | `rate` |

- **Hygiene.** A specialised body must keep its own scope. If `g(3)` is inlined into a block that
  has a local `rate`, the inlined `rate` must still mean the input. The design allowed an
  *isolated* block (a block node marked so that its frame does not chain to the enclosing one)
  or a call to a specialised copy, never a plain block pasted into the caller. Implemented: a
  call to a specialised copy of the function, with the constant parameters substituted.
- **Size.** Inlining can grow exponentially: `f` calls `g` twice, `g` calls `h` twice, and so
  on. Specialisation draws on preparation's shared work budget, plus a cap per expression
  (implemented: at most 64 specialised copies, `MAX_SPECIALISATIONS` in `simplify-functions.ts`). Past
  either limit the call stays an ordinary call, which is always correct.
- **Errors keep their position.** An error inside a function body is reported where it happened
  and names the call: "division by zero (in f3, called on line 9)", the document line of a call in
  a calc block (given to `parse` as each block's `line`), or just "(in f3)" for a call in a binding,
  whose error shows where the call is (#286). Specialised and folded forms
  keep the original expression as a fallback, as prepared expressions already do (`source`,
  `guards`).

### Dependencies and recomputation

The session recomputes definitions whose `deps` changed. A function is not a value and has no
result in the results map. Its `free` live names are added to every call site's dependencies, so
the existing recomputation works unchanged: changing `rate` recomputes everything that calls `g`.
The program's name table gets a `function` kind so that diagnostics and hosts can tell functions
apart from values.

## Evaluation

- **Call by need (F2, recommended).** An argument is evaluated only when the body first needs the
  parameter, and at most once per call. This matches CALC-BLOCKS D2 (an unused local is never
  evaluated): with `fn first(x, y) { x }`, `first(1, 1/0)` is 1, not an error. The evaluator already
  has the parts: a call frame maps each parameter to the argument expression plus the caller's
  frame, and evaluates it on first use like a local. Call by value is simpler, but it would make
  an unused parameter behave differently from an unused local.
- **Limits.** A call charges steps like any node, plus its body. Each call nests the evaluation
  depth (`Budget.enter`, at most 5 × `maxDepth`, 1000 by default), and with no recursion that
  depth is bounded by the chain of functions. Each function's nesting, with the functions it
  calls, is measured at its definition: a function, or an expression calling one, that would nest
  more than 1000 levels (`MAX_NESTING` in `expr-nesting.ts`) is an error there, "f nests too deeply
  with the functions it calls (… levels, limit 1000)". A host's tighter `maxDepth` is enforced
  where evaluation actually goes. Functions count toward `maxDefinitions`. No call cache in the
  first version.
- **Determinism** is unchanged: no clock and no randomness, and `rand(seed)` stays a pure function
  of its arguments, so a call with the same arguments always gives the same value.

## Where calls can appear

Everywhere a Calc expression can, with each site's rule applied to the whole expression:

| Site | Rule | Example |
| --- | --- | --- |
| Definitions, operands, `if` branches, blocks, other function bodies | any number | `total = f3(2, rate) * 12` |
| `:value[…]`, charts, math `{{…}}`, `when` | live | `:::when[f2(x) > 7]` |
| Input default and range ends; `min`/`max`/`step`; option `value`; chart scales | the call must be static | `input n = 1 in 0..f1()` |
| Control, group and option labels `{{…}}` | static, and no input reachable through `free` (#128) | `{{ f2(1) }}` is fine, `{{ g(1) }}` is not |

## Diagnostics

All positioned:

- `fn` statement: missing name, missing `(`, a missing body or one on the next line, a body
  written after `=`, something after an expression body or after a braced body, `{}`, `fn` inside
  a block or expression.
- Names: duplicate parameter; a parameter or function named after a reserved word or built-in;
  a function name already defined.
- Order: a body using a name defined later; calling a function defined later, which covers
  recursion: "`f` can't call itself; a function can call only functions defined above it".
- Arity; a function used as a value; a value used as a function.
- Nesting: a function, or a call, that would nest more than 1000 levels through the functions it
  calls (see "Limits").
- Warnings: unused parameter; unused local. A warning for a function that is never called was
  optional and is not implemented.
- Runtime errors inside a body keep the body position and name the call: `(in f, called on line 4)`
  for a call in a calc block (its document line when the host gives block lines), `(in f)` in a binding (#286)
  and `(in f, called in module rates)` for a call inside a host's module (#783).
  A module's function has the name its author gave it, private ones too: `(in inverse, called on line 4)`; a helper of a
  calculator has the name the call uses, `(in cheap.fee, called on line 9)` (#869).
  An error travels to what reads it, and the document can have a healthy name that is equal to a private one. So a value
  that an error or a constant depends on has its module or instance in front: `depends on an error in rates.base` for a
  private `base` of the module `rates`, and `cheap.qty` for the input `qty` of the instance `cheap`.
  One exception is left (#875): an exported value that only repeats a private one of the same name, `export { base }`, says
  `depends on an error in base`.

## Decisions

F1–F5 were taken as recommended. F6 is implemented with records phase 2 (#316). F7 is optional.


- **F1, syntax:** `fn name(params) { … }` (recommended) or `name(params) = expr`. The keyword
  makes the statement unambiguous. Since #356 the body is any expression, as on the right side of
  `=`, so `fn f(x) x + 1` and a record body need no braces; `)` already marks where the body
  starts.
- **F2, arguments:** call by need (recommended, consistent with D2) or call by value.
- **F3, reading live document names:** allowed (recommended). The function's live `free` names
  become every call site's dependencies. The alternative is to allow only parameters and
  constants: functions would always fold when their arguments do, but a function couldn't use
  `rate` without passing it in.
- **F4, local functions:** only at the top level in the first version. A `fn` inside a block
  would capture that block's locals, a closure, and is a small step later.
- **F5, first-class functions:** not in the first version. Making functions values brings in
  function types, closures as data and higher-order inference. It belonged with lists and lambdas
  (DESIGN §4.8, #108), where `map(xs, (x) => …)` would need it. Superseded by
  [CALC-LOOPS.md](CALC-LOOPS.md) (#451): there are no lambdas, and map, filter and fold are
  syntax (`for`, `fold … for`, `scan … for`). Functions stay second-order: they are called by
  name, and the call graph is known statically.
- **F6, polymorphism (once there is more than one type):** decided: HM-style let-polymorphism
  over the closed set of Calc constraints, with open field requirements on record parameters.
  Each call is checked with fresh copies of the function's inferred type variables. See
  CALC-RECORDS phase 2 and [the #216 follow-up](https://github.com/vchernoy/active-md/issues/216#issuecomment-7609225131); implemented in #316 (`packages/calc/src/infer.ts`).
- **F7, showing the analysis (optional):** the author view could show each function's summary, for example
  "f3(x, y) → number; depends on x, y; folds when both are constant" or "g reads input rate".
  It is cheap once the summary exists. Not needed for the first version.

## Test plan (historical)

The plan written with the design. The tests that implement it are in
`packages/calc/test/functions.test.ts`.

- **Parse:**
  - the three example forms;
  - multiline bodies;
  - `{}`;
  - `fn` as a name;
  - `fn` inside a block or `when`;
  - every diagnostic above, with its text and span.
- **Scope:**
  - names defined later;
  - caller locals not visible (the `{ rate = 100; g(1) }` case);
  - parameter shadowing an input;
  - a call into an earlier function;
  - a later function, including recursion.
- **Evaluation:**
  - an unused parameter whose argument fails;
  - a used one that fails;
  - nested calls and blocks;
  - step and depth limits;
  - error positions for body and call.
- **Analysis:**
  - summaries for the example table;
  - folding of static calls;
  - the specialised forms in the table;
  - hygiene with a shadowing caller;
  - the inlining cap;
  - fallback to source under a tight budget.
- **Sessions:**
  - changing an input that a function reads recomputes exactly its callers;
  - a constant call never recomputes.
- **Host:**
  - calls in `:value`, `when`, math, charts, constant attributes and labels;
  - label rejection of a function that reaches an input.
