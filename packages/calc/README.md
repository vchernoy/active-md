# @vchernoy/calc

The calc language of [active-md](../../README.md): parse calc blocks, evaluate them, and keep a live session as inputs change. Pure TypeScript, no dependencies, no DOM, no `eval`.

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
const r = s.get('growth');        // { kind: 'value', value: 4.66… } or { kind: 'error', message }
formatNumber(r.kind === 'value' ? r.value : NaN, { kind: 'fixed', digits: 2 });
s.compile('round(growth, 2)').evaluate();   // for :value[…] and {{…}} bindings
```

Language: `input name = number [in min..max]`, `name = expression`; numbers, `+ - * / % ^`, unary minus, parentheses; comparisons, `and`/`or`/`not` and `if(…)`; `round(x[, digits])`, `floor`, `ceil`, `abs`, `sqrt`, `min`, `max`, `ln`, `log`, `exp`, `sin`/`cos`/`tan`, `asin`/`acos`/`atan`/`atan2`, `deg`, `rad`, `even`, `odd`, `rand`, `randInt`; constants `pi` and `e`. Top-level statements may be separated by newlines or semicolons (`input n = 5; x = n * 2`); empty/trailing segments are ignored, and `//` comments continue to the end of the physical line. Semicolons are not allowed within expressions, except inside a block. Each name is defined once, and an expression uses only names defined above it. See [docs/DESIGN.md](../../docs/DESIGN.md) §0.

Blocks (0.19.0): `{ defs; result }` is an expression with immutable local definitions, separated by newlines or `;`, and exactly one result: `tax = { taxable = max(0, income - 14600); taxable * 0.1 }`. Locals are visible from their definition to the end of the block and never outside it; only the locals the result needs are evaluated. See [docs/CALC-BLOCKS.md](../../docs/CALC-BLOCKS.md).

Functions (on main, in the next release after 0.19.2): `fn name(params) { … }` at the top level of a calc block defines a function whose body is a block: `fn grow(amount, years) { amount * (1 + rate / 100) ^ years }`, then `total = grow(1000, 10)`. A body sees its parameters and the document names defined above the `fn`, never the caller's locals; a function can call only functions defined above it, so there is no recursion. Arguments are evaluated only when the body uses them. `fn` is a reserved word. `Program.functions` holds the valid functions, and `names` lists them with kind `'function'`. See [docs/CALC-FUNCTIONS.md](../../docs/CALC-FUNCTIONS.md).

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
