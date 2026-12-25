# Research: language boilerplate in actual Calc authorship (#689)

**For design review. No language changes, new dependencies or consumer migrations proposed for merge here.** This is different from the work of extracting reusable financial functions and modules.

## Corpus and method

The strongest signal comes from a production-content repository, not toy examples: inspected every tracked MDX in its two article site trees (full and compact calculators), course lessons, and every public Calc module source at one fixed revision. All 146 source files were fetched and verified against their Git blob SHA, 112 contained Calc; 187 Calc fences and 16 module files (203 physical code units). The two language editions were grouped by slug and matching scenario ID (or fence ordinal where unnamed), yielding 120 scenario/fence/module groups. Compact/full representations are not independent discoveries: the same financial model may appear in several groups. The detailed source-path/line inventory and exact snippets stay in the private content repository; public examples here are from this repository or synthetic.

Secondary evidence:

- ActiveMD public revision `080ce3f4ee47d906848a1c4714eca58211f380b4`: 147 fenced/module code units in 73 tracked Markdown/Calc files, including examples, docs, author skill and saved fixtures. Lexical screen of 229 test files with Calc-shaped fixtures; inspected matching tests and current grammar/evaluator for the candidates. Test fixture matches are **not** independent user demand.
- Course Platform public revision `652262942bdc81555c9fd3f76928b2823db7a72c`: 12 code units in four tracked MD/MDX files; 17 test files with Calc-shaped strings screened. In this corpus most are simple author/host examples.
- TypeBridge public revision `3004a0181a9b5d6357710d6a914b0f2bab22e8df`: 56 Markdown/example/fixture text files checked, 11 Calc code units including welcome, templates, example and baseline fixtures; simple scalar models, none of those 11 uses fold/scan/none. No access to readers' private saved documents and no claim of their coverage.

The private content pins Calc and remark-active 0.38.0; published 0.38.0 was used for the executable language probes below. This is an audit of source at recorded revisions, not a claim that every source was deployed live at the same instant. The screen extracts complete calc fences and .calc files; strips line-comment suffixes for approximate token/line matching, groups bilingual equivalents, then examines candidates with source context. Counts are conservative lexical signals (not AST-based semantic counts; comments/string quoting, multi-line expressions and compact/full representation can affect counts). Match the semantics before changing code. The zero-comparison and nested-else-if rows were secondary heuristic tallies, not flags in the private inventory; an independent lexical recount found 30 and 7 instead of the initial 27 and 6. Report these as approximate ranges, not precisely reproducible group flags. This does not affect the inspected source examples.

| Pattern | Content groups (of 120) | Reading |
|---|---:|---|
| for including fold/scan | 54 | Current loop expressions are well used. |
| fold | 26 | Often actual simulation/finance model, not removable boilerplate. |
| scan | 25 | Existing stateful sequence model is important. |
| record with / module with | 12 | Existing update form actively useful. |
| if with a comparison to zero | approx. 27–30 | Mixed: mathematical guards, UI choices, or absence. |
| if returning zero fallback | 29 | Most zero values are intentional; inspect before replacing. |
| sum(for ...) | 25 | Numeric aggregation and predicates both common. |
| sum(for ...) == 0 | 7 | Validation/absence tests; candidate for a quantifier. |
| range(0,len(...)-1)-style indexed iteration | 9 | Some deliberate slicing; useful aligned series patterns. |
| nested else if | approx. 6–7 | Often mathematical/bracket logic, not inherently language gap. |
| none, isNone or ?? | 0 | New feature has not appeared in this real corpus yet; opportunity to measure adoption, not evidence of uselessness. |

## 1. First: use the language we shipped (high confidence; no new syntax)

There are four independent real domains using first-match/minimum numeric sentinel loops, not merely four translations: first threshold crossing/median, first recovery year, buy-vs-rent break-even, and earliest qualifying goal date. Additional genuine missing numeric outputs include unavailable historical observations, averages of empty bins, absent upper/lower boundaries, and not-applicable factors. Some current zero values are hidden in the UI or excluded by filtering, so the existing display might be correct; a migration must test every consumer and preserve the difference between "not applicable", "zero" and "error".

Synthetic before/after, both implemented except the misleading zero seed in the first version:

```calc
input threshold = 4 in 0..10
xs = [0, 3, 5, 8]
// Before: at threshold=0 the valid first match 0 is overwritten by 3.
old = fold found = 0 for x in xs do if found == 0 and x >= threshold then x else found
// After (0.38): a missing number is not a valid 0.
first = fold found = none for x in xs do if isNone(found) and x >= threshold then x else found
label = if isNone(first) then "not found" else text(first, "int")
// Alternative already supported, with a strict filtered array:
matches = for x in xs if x >= threshold then x
again = if len(matches) == 0 then none else matches[0]
```

Ran all three forms on 0.38.0: threshold 0 → old 3 (wrong), both after-forms 0; threshold 4 → all 5; threshold 10 → old 0 (ambiguous sentinel), both after-forms none; no diagnostics. The fold can skip the predicate after the first match through existing lazy boolean branches; filtering evaluates the predicate for all elements, so do not equate them where a later evaluation can error. For missing numeric averages, the following already passes, versus returning an artificial zero:

```calc
input n = 0 in 0..1
xs = for i in range(1, n) do 0
avg = if len(xs) == 0 then none else mean(xs)
// n=0: none; n=1: measured zero.
```

The public [long-runs example](../../examples/long-runs.md) already presents the distinction, with table dash and chart gap. Tested a record-state fold holding a missing numeric field and the above numeric index strategy (below): both work. A branch between none and an entire record is rejected, as designed. A divide-by-zero inside `(1 / d) ?? 0` is still a real error at d=0; at d=1 the value is 1. This makes the feature useful without turning runtime errors into absent observations.

Do **not** replace actual zero contributions, taxes, balances after payoff, counts, and legitimate empty sums. A maximum sentinel used as *unbounded* financial threshold is not necessarily "missing"; converting it requires an explicit unbounded branch, not coalescing to 0. Distinguish data semantics. Prioritize a consumer migration with independent numerical cases (old and new where semantically equal), visible missing cases, hidden conditions, input edits, current 0.38 renderer output, and old saved scenarios.

## 2. Best/first/index queries: prefer the shipped fold

Four separate real model families already use record-state folds for a best/worst row. A few other calculations still compute an extreme value and independently search for its row, which #483 identified. The public [phone plans](../../examples/phone-plans.md) already demonstrates the correct first-tie, single-fold idiom:

```calc
rows = [{id: 1, cost: 10}, {id: 2, cost: 8}, {id: 3, cost: 8}]
best = fold b = rows[0] for r in rows do if r.cost < b.cost then r else b
```

This is good for guaranteed nonempty sources, including a custom multiple-key comparator. For nullable **index**, existing numeric none avoids a fake seed row:

```calc
input n = 3 in 0..3
xs = for x in range(1, n) do if x == 1 then 5 else 3
index = fold k = none for i in range(0, len(xs)-1) do if isNone(k) then i else if xs[i] < xs[k] then i else k
value = if isNone(index) then none else xs[index]
```

Tested actual 0.38.0: n=3/2 → first minimum index 1, value 3 (ties retain first); n=1 → index 0, value 5; n=0 → none for both, no diagnostics. The maintainer explicitly closed [#483](https://github.com/vchernoy/active-md/issues/483) with the decision to use the tested single-pass fold with explicit empty and tie behavior and **no additional built-in planned**. The existing record fold was already available through #525; #483 closed without a new builtin or claim that downstream models were migrated. The measured real examples in this audit demonstrate reuse/adoption opportunities, not a new case the fold cannot express efficiently. The repetitive parts are the special seed, first/tie rule and safe empty indexing; numeric none improves these without language changes.

**No new argmin/argmax proposal on this evidence.** Use the shipped single-pass fold and the optional numeric index in actual consumers first. A hypothetical numeric-index helper would remove a seed and conditional, but would create a key array for records and would not express lexicographic tie-breaking. Reopen #483 only if a new independently measured production case proves existing idioms inefficient or materially error-prone despite migration, with explicit comparison of allocation/work, empty/tie behavior and source readability. A corresponding hypothetical firstIndex would also require an explicit predicate and strict-vs-short-circuit contract; current filter/fold already works. Do not define search over arbitrary unbounded iterators.

If reopening is later justified, acceptance would cover empty/singleton/duplicates, valid index 0 distinct from none, ties (first), missing keys rejected or explicitly filtered while keeping original index semantics, no NaN/error swallowing, dynamic lengths and reactive inputs, names shadowable like current builtins, budgets/positioned diagnostics, equivalent custom folds. Measure readability and actual work at existing limits before implementation.

Whole-record optional: one **public editor example** ([lot-editor](../../examples/lot-editor.md)) uses a fabricated record with a sentinel ID for a failed lookup, with an explicit uniqueness guard on its action. Generic optional records could remove that record, but an action's require check and field-read static typing would need coherent narrowing. No comparable widespread confirmed production demand for optional whole records/arrays/strings. A numeric optional index can already represent many missing row selections. Defer general Option<T> and pattern matching until a real consumer requires them.

## 3. Array validation and indexed iteration: small design candidates

Seven groups use the sum-of-violations test. Public [deposit-terms](../../examples/deposit-terms.md) compares adjacent ascending options. Synthetic example:

```calc
terms = [1, 3, 5]
assert sum(for i in range(1, len(terms)-1) do terms[i] <= terms[i - 1]) == 0
```

**Hypothetical:** `assert all(for i in range(1, len(terms)-1) do terms[i] > terms[i-1])`. A native all/any over a strict numeric/boolean expression array improves intent ("everything satisfies", "something matches") but does not by itself remove array allocation; the existing sum is not incorrect. If considered, all([])=1, any([])=0; use current numeric truth convention, reject none unless handled, do not skip errors in a strict input array, and keep sum unchanged. Count of true predicates remains sum or len(filtered) and does not warrant its own builtin on this evidence. A short-circuit quantifier with its own predicate grammar is a separate semantics choice.

Nine indexed-iteration groups include actual aligned-series computations, covariance, and some deliberate slices. Public [matrix-calculator](../../examples/matrix-calculator.md) has a dot product of equal-length vectors. **Existing**:

```calc
fn dot(a, b) sum(for i in range(0, len(a) - 1) do a[i] * b[i])
```

**Hypothetical:** `sum(for pair in zip(a,b) do pair.left * pair.right)`. A strict equal-length zip, with known record field types and charged construction, can make alignment failures explicit; do not silently truncate to the smaller series (an invalid financial comparison). A more economical alternative is an indexed binder (`for i, x in a do ...`, hypothetical), preserving the current single-pass element loop without allocating a zip array, with explicit length assertions for other sources. Index range loops are useful when selecting non-full ranges, so retain them. Evaluate on at least three independent aligned-data tasks before choosing one spelling. Test empty and mismatched lengths, nested records/arrays, bounds, filter behavior, lexical shadowing and per-page budgets. Related #108; record destructuring in for and array pattern syntax are already separate design questions, not reasons to adopt general lambdas.

## 4. Lower priority: sequence/collection convenience, observable but not urgent

- An exclusive scan starts after the seed, which is exactly correct for most monthly/yearly payments. In a few simulations a seed-or-opening observation needs a separate output row or a first-iteration branch. [#581](https://github.com/vchernoy/active-md/issues/581) already considers immutable concat. Hypothetical `concat([opening], scanResult)` is a clearer optional operation than changing the length/indices of every current scan. Public [portfolio-builder](../../examples/portfolio-builder.md), [etf-portfolio](../../examples/etf-portfolio.md) and [lot-editor](../../examples/lot-editor.md) also contain custom append helpers. Keep #581 as the design locus; test zero-length, inferred element shape, compatible nested structures, no allocation beyond max elements, and repeated copy costs in a fold. Most production authors use scan/fold correctly and do not need a rewrite.
- One large model computes numeric ranks/percentiles through nested comparisons. Sorting/order statistics could improve asymptotic work, but a single confirmed algorithm is not evidence for a generalized comparator language. Renderer sortBy is display-only, not a computation. Measure realistic size and preserve rank/tie/percentile definition before proposing a collection primitive. Avoid moving this into a UI sort.
- Repeated if branches implement domain bands, formulas and filing choices. Record tables, module inputs/exports, destructuring, and pure helpers often handle them already. No evidence for broad match/lambda/default-argument syntax from these sequences. Module instances with named fields are currently used in one underlying model and its compact counterpart; shorthand may help later but not now. Larger function positional signatures, model composition and agent-friendly module discoverability belong to the separate module audit rather than a new syntax invented here.

## Implementation/risk review

Current source declares each expression and lexical scope in `packages/calc/src/parser.ts` / `types.ts`; `infer.ts` unifies source elements/state and exact record shape; `lengths.ts` bounds/index analysis; `missing.ts` propagates/narrows numeric absence; `evaluate.ts` applies common work/depth budget, strict array evaluation and materialized loop state; `session.ts` tracks dependencies and recomputation. Existing builtins are registered in `builtins.ts`, names may be shadowed. Any change to loop grammar or generic array result must be reflected in all of these contracts, constant folding/simplify, error spans, module calls, CLI diagnostics and both renderer/runtime. Preserve deterministic bounded execution, define-before-use, immutable results and no eval. A function that returns none may not be consumed by an index/condition without narrowing. Neither search nor a "lazy" operation should accidentally mask real errors beyond its documented contract.

## Priority/decision

1. **Use existing 0.38 numeric none for reviewed missing-value migrations; keep explicit zero and errors.** Real opportunities in multiple independent domains. No language change, current code probes pass.
2. **Migrate best/first index cases to the existing fold idiom where useful.** Keep the #483 maintainer decision closed; no new argmin/argmax priority on present evidence. Revisit only with new measured evidence that the existing fold cannot express a case efficiently or safely.
3. **Consider all/any and either index binding or strict zip:** do little unless their readability and safety improve actual examples. #108 covers collection design.
4. **Advance #581 concat/immutable edits if the concrete editor/scan cases justify it**, without changing existing scan length or semantics.
5. **Defer universal Option, general lambdas, sorting/comparator language, broad pattern matching and new conditional forms** on current evidence. Keep a targeted public editor sentinel example as a future optional-record test case.

A valid outcome of this audit is using currently supported constructs and opening fewer proposals. Approve or refine this shortlist before creating implementation issues. The private source appendix records file/line-level evidence and full inventory; the separate module-design audit should use it but isn't completed by this language report.
