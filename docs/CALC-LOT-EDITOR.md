# Editing purchases with existing Calc controls

[Open the lot editor](https://activemd.app/?example=lot-editor) or
[read the example](../examples/lot-editor.md). The document uses the public
0.37.0 API.

Status: the example is shipped. Local Calc modules (`module`, `import`,
`export`) and the `prepareModules` host adapter shipped in 0.37.0 and cover the
core of "Reusable libraries" below: see [CALC-REGISTRY.md](CALC-REGISTRY.md).
The grid, the catalogue modules and recording library versions with a
document are still proposals.

## Row identity (#567)

A view sorted by cost can move a purchase on every edit. The draft loads a
purchase by its stable number. Saving replaces that same ID in source order.
Adding assigns the next ID and advances the counter in one action. Removing a
purchase leaves that counter alone. Two purchases of BND can even have the
same quantity and price. The unique-match guard rejects a missing or ambiguous
ID. Changing the lookup hides save and delete until it matches the loaded lot.

The example supports eight rows. An author can model a fixed number of rows by
using an exact array length and omitting the add and remove buttons. A future
grid should preserve this model, keep the ID and computed cost read-only, move
keyboard focus with the edited row after sorting and focus the draft after the
last removal. A positions table can require unique tickers at commit time.
A purchase ledger needs repeated tickers. The host must validate restored data
against the same invariants if it accepts externally supplied rows.

## Reusable libraries (#611)

Shipped in 0.37.0: a host passes an explicit, ordered snapshot of Calc module
bodies and data to `prepareModules` and gives the result to parsing,
rendering (`renderActive(md, { modules })`) and the runtime. A duplicate entry
name is rejected (`"a" is already defined`), and an import can name only an
earlier entry, so there are no cycles. All modules share the document's
evaluation limits; nothing is fetched. Version pinning, fingerprints and
catalogues stay host-side. The original proposal follows.

Start with a versioned catalogue of Calc source files. Resolve an explicit
allowlist in each host before rendering. Pin a single version of each library,
reject duplicate names and dependency cycles and record the ordered versions
with the document. Changing a version should invalidate the host's result
fingerprint. Reuse the same prepared modules for analysis, rendering and live
updates. All modules share the document's existing evaluation limits. No
network lookup, ambient names or new built-ins are needed.

| Module | First candidates | Contract to test |
| --- | --- | --- |
| arrays | concat, append, replaceAt, removeAt | Zero-based valid indices, empty arrays, order and repeated values |
| finance | fv, pmt, balanceAfter | Decimal rate per period, end-of-period payments, zero interest |
| statistics | mean, variance, stddev, maxDrawdown | Valid sample size, sample versus population, initial peak, sign of decline |

Keep convenience wrappers for domain-specific units at the call site.
The first consumer can embed reviewed module source in a document. In
TypeBridge the 0.37.0 renderer accepts this example, the local mortgage
module and the purchasing-power module in quiz-manifest mode. Its
`src/view/active-renderer.ts` passes locale and quiz options only. An
external catalogue would need explicit host resolution and a portable
fallback for shared documents. Unknown libraries must fail before evaluation.

## Array experiment (#581)

Run `npm run build -w packages/calc` and
`node --expose-gc scripts/bench-array-edits.mjs` with Node 22. The script
reuses the [existing functions](../examples/etf-lots.md). It creates a computed
range of N numbers and checks each returned array against JavaScript. The
1,000-element case is a computed array. Interactive array inputs still have
a 256-member limit. Concat joins the range to itself. Replace and remove use
the middle index. Append and replace use the number 17.

| Operation | Steps, N=10 | N=100 | N=1,000 | Retained bytes/result, N=1,000, Calc / JS |
| --- | ---: | ---: | ---: | ---: |
| append | 146 | 1,136 | 11,036 | 8,059 / 12,183 |
| concat | 248 | 2,318 | 23,018 | 16,045 / 16,047 |
| replaceAt | 123 | 1,113 | 11,013 | 8,044 / 8,047 |
| removeAt | 122 | 1,112 | 11,012 | 8,036 / 8,039 |

Steps are the smallest successful evaluation budget found by binary search.
One shared Linux run on Node 22.24.0 took 1.45, 9.95, 2.57 and 1.28 ms per
Calc operation respectively at N=1,000. The corresponding JS reference
times were 0.16, 2.26, 0.06 and 0.05 ms. Each median covers seven timed
batches after a warm-up, including building the range and consuming its
result. Parsing and session creation are excluded. Retained heap estimates
use the median delta across three batches of 64 results after forced GC.
They exclude temporary allocations and cannot establish peak memory.
Wall time varied greatly on the shared machine. The JS reference omits Calc
validation and interpreter overhead. It cannot predict native Calc timings.

Keep these helpers in Calc for small interactive tables. Repeated append
inside a growing loop copies earlier elements on every iteration. Prefer one
comprehension in that case. Revisit a bounded concat primitive only if a real
document exceeds a budget and a single-pass rewrite cannot meet it. Check
incompatible element types and cumulative output limits before allocating.
Avoid reserving names already used by user functions.

## Diagnostics still under consideration

- #563. With `input years = 30 in 1..60`, both a literal patch `{years:70}`
  and a named function returning it pass the current shape check. Applying
  the patch rejects the value. A future diagnostic should point at a provably
  invalid constant field. An input-dependent patch must still be validated
  atomically against the current snapshot when invoked.
- #605. Generated bar labels such as `{{row.ticker}}` still require a number.
  Use a string column in a table for now. Before introducing chart strings,
  specify text-only escaping, byte limits, truncation and a complete accessible
  label. Keep the axis scale numeric.
