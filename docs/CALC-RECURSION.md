# Calc recursion: research note

Status: **research, no decision yet.** Recursion itself is not implemented: user functions (0.20.0,
[CALC-FUNCTIONS.md](CALC-FUNCTIONS.md)) still exclude it. Options C and D below were later delivered
without lambdas, as the syntax `fold … for` and `scan … for` with number, record and array state
([CALC-LOOPS.md](CALC-LOOPS.md), 0.27.0–0.31.0); records (0.21.0) and arrays (0.23.0) exist. The
recommendations below are kept as written. This note looks at whether to add it,
and in what form, against the code and real documents.

Baseline: ActiveMD `7ccd3b1` (after 0.20.0).

## Summary

General recursion would work in the evaluator, but it conflicts with the static analysis that
functions rely on. It also gives errors that depend on input values, and the JS stack leaves
little room. The real need found so far is a year-by-year schedule with several coupled values and
a table of every year. Recursion that returns one number doesn't cover that. An iteration built-in
covers the final values; `scan` with lists and generated tables covers the schedule. Recommended
order:

1. Use functions to shorten the repeated formulas (available now).
2. If a scalar loop is needed before lists, add an iteration built-in (option C below).
3. Add `scan` with lists and `:::table` (DESIGN §4.8) for schedules.
4. Don't add general recursion (option A).

Update (#365): generated rows (`from`, `next`, `until` on `:::table` and `:::bars`, DESIGN §6 "Generated rows") cover
the schedule now, before lists: a record state, a step function and a table or chart of every row, evaluated as a
bounded loop with a constant stack. Option D's list `scan` remains for values in calc itself.

Update (#451): `fold acc = 0 for x in xs do acc + x` and `scan … for` now cover options C and D in calc
itself, with a record or array state and with `:::table rows=` for every row
([CALC-LOOPS.md](CALC-LOOPS.md)). Whether to add recursion remains undecided.

## Why recursion is out today

- **Calls point only upward.** A function calls only functions defined above it
  (CALC-FUNCTIONS rule 4), so the call graph has no cycles. A self-call is an error:
  `"f" can't call itself; a function can call only functions defined above it` (`calls.ts`).
- **The static passes assume no cycles** (`simplify-functions.ts`, `static-cost.ts`, `expr-nesting.ts`). With a self-call:
  - preparing a function would prepare itself again;
  - specialising a constant call such as `bal(40)` would unroll on the JS stack, bounded only by
    `MAX_SPECIALISATIONS` (64) per expression;
  - `cost` adds the body once per call, so it would never end;
  - nesting depth is measured once per definition and has no fixpoint for a cycle.
- **Dependencies would be unaffected.** A call depends on its function's free names; a
  self-reference adds none, and recomputation stays one forward pass (`definition-graph.ts`).
- **Functions are pure.** `rand`/`randInt` are seeded hashes with no state, and there is no clock.
  Within one evaluation pass a function's numerical result depends only on its arguments and live
  names. This permits result reuse, but does not by itself make memoisation safe under Calc's
  observable evaluation rules. Building a cache key must not force unused arguments: for example,
  `fn first(a, b) { a }; y = first(2, 1/0)` must still give `y` the value 2. Cache hits also need the intended step
  and depth accounting; bypassing work can turn a `maxSteps` error into success. Lazy cache keys
  and budget accounting remain design questions, not consequences of purity (CALC-FUNCTIONS F2
  and the simplifier's source/guard fallback for tight budgets).

## The stack

`Evaluation.evaluate` recurses on the JS stack: one small frame per expression level, and one more, of the
kind's own function, for a reference, an `if`, an index, a loop, a call or a record. Evaluation
nesting is capped at 5 × `maxDepth` = 1000 levels (`Budget` in `budget.ts`). Measured in Node 22
with the default stack, in a fresh process (frames are largest before the code is optimized):

- nested `neg` nodes and `+` chains overflow at about 5,000 levels;
- a chain of `scan` arrays, each read by the next, at about 2,700 levels (1,350 arrays), `fold`s and
  chains of function calls at about 2,500;
- with `--stack-size=500`, about half the default, all of these halve.

So the cap leaves 2.5–5× headroom in V8. Keep the frames small: when every kind was evaluated in
one function, its frame held the locals of all of them and the same chains overflowed at 930–1,190
levels, around the cap itself. If the stack runs out first anyway (a smaller stack, or a host that
raises `maxDepth`), the entry points (`evaluateDisplay`, `evaluateArray`, `evaluateChanges`,
`evaluateRows`) return the same "nested too deeply" error value and the pass goes on: evaluation
never throws a `RangeError`. The simplifier and the length analysis bound their own nesting
separately (`MAX_VISIT_LEVELS` in `simplify-visits.ts`, `MAX_LIVE` in `length-nesting.ts`).

One step of a recurrence such as
`fn bal(y) { if(y == 0, start, bal(y - 1) * g + c) }` costs about 5 levels. That allows 40 years
(about 200 levels) but not 480 months (about 2,400).

Call by need adds a trap. The accumulator form `go(y - 1, acc * g + c)` never forces `acc` until the
end, so it builds a chain of n deferred arguments and then forces it n levels deep. Deep recursion
would need strict arguments or an explicit stack.

## Use cases

| Document | Pattern | Needs every step's value? | Best fit |
|---|---|---|---|
| A course calculator (account balances over 40 years) | Five coupled yearly values; about 600 per-year definitions; a 40-row table with 8 columns; close to the 64 KB source limit before it used functions | Yes, for the table | `scan` over the years with a record or tuple state. Functions (0.20.0) already shortened the repeated formulas, but the per-year rows remain |
| Fee, compounding and growth calculators | Closed-form geometric sums, `(1 + r)^n` | No | Closed form (used today) |
| `examples/loan-payment.md` | Annuity formula; `interestOver(years)` called four times | No (an amortisation table would) | Closed form or a function; a schedule needs `scan` |

Recursion that returns one number fits none of these well: the schedule needs every year, and its
state is five values.

## Options

### A. General self-recursion with depth and step budgets

- Register the function before checking its body. Treat recursive functions as opaque in
  `simplify`: no specialisation, unknown cost and depth, runtime budgets only.
- Termination comes only from the budgets. Within today's caps, about 200 recursive calls.
  Tree recursion (`fib`) is exponential until `maxSteps` stops it.
- Errors depend on inputs. "Nested too deeply" or "too many steps" can pass at the default inputs
  and appear at a slider's extreme, after rendering and `when` checks passed.
- This is the most expressive option and the least predictable.

### B. Restricted recursion on a whole number

- One integer parameter n ≥ 0. Every self-call is `f(n - k)` with a constant k, under a base case.
- Evaluate bottom-up: compute `f(0..n)` in a loop into an array. That is O(n × body) work with a
  constant stack, and termination is provable from the syntax.
- At runtime, n must be a whole number from 0 to a cap, such as the proposed list cap of 10,000.
  The recursive parameter is strict; the others stay lazy.
- The parser gives clear errors, for example "f can call itself only as f(n - constant)".
- Coupled values need mutual recursion over the same n, or a selector parameter. Every step's value
  is only cheap if the array is shared across bindings in a pass, which it isn't today.
- In effect, this is iteration written as recursion.

### C. No recursion; an iteration built-in

- `iterate(n, init, (acc, i) => …)` returns the final value. Lambdas are allowed only as arguments
  to built-ins (DESIGN §4.8), so functions stay second-order and the analysis keeps its no-cycles
  guarantee.
- Cost is n × body, checked against `maxSteps`, with a constant stack. Constant n and init fold
  like a call.
- It gives only the final value, and one state unless records (#216) or tuples come first.

### D. `scan` with lists and generated tables (DESIGN §4.8)

- `scan(range, init, (acc, i) => …)` returns every step, so tables and charts can show each year.
- It needs lists, `:::table` and, for coupled values, records. It is the largest piece of work,
  and the only option that fits schedules.

## Prior art

These are from general knowledge, not checked against current versions.

- **Excel:** named LAMBDA functions can recurse, with an undocumented depth limit. SCAN, REDUCE, MAP
  and MAKEARRAY were added because recursion is awkward for these tasks. Circular references are
  opt-in and capped at 100 iterations.
- **Google Sheets:** named functions can recurse, with a depth limit.
- **Desmos:** recursive functions with piecewise base cases and a depth limit. List comprehensions
  are the common idiom.
- **Typst:** a fixed maximum call depth.

## Open questions

- If C comes first, should its state be one number, or wait for records?
- Which cap on n (or list length) for C and D: 10,000 as proposed for lists, or lower for live
  updates on phones?
- Should `scan` results be addressable from bindings (for example `:value[balance[18]]`), or only
  through `:::table`?
