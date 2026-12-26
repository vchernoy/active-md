# Preparing shared Calc modules

The [loan comparison](../examples/compare-offers.md) uses a document-local
`finance` module. Its `pmt(amount, rate, periods)` returns a positive end-of-period
payment given a positive principal, a nonnegative decimal rate per period and
a positive whole number of periods. At zero interest it divides the principal
equally. The document converts annual percentages and years to monthly units.

To share this calculation, supply the **body** of that module (including
`export {pmt}`) as a Calc entry named `finance`. Remove the local definition
from each consuming document and keep the qualified calls. Supply the same
snapshot to the renderer and runtime. Give the module a new name if its
conventions change, for example if a new function accepts annual percentages.

`prepareModules(entries, limits?)` is an opt-in host adapter for [#611](https://github.com/vchernoy/active-md/issues/611).
It compiles a host-selected snapshot into ordinary local module blocks. The host
chooses exactly which libraries each document can see and supplies them in dependency order.

```ts
import { createSession, parse, prepareModules } from '@vchernoy/calc';

const modules = prepareModules([
  {
    name: 'sp500',
    kind: 'value',
    value: { firstYear: 2020, prices: [100, 120, 115] },
  },
  {
    name: 'finance',
    kind: 'calc',
    source: `import sp500
fn change(i) sp500.prices[i] / sp500.prices[0] - 1
export {change}`,
  },
]);

if (!modules.ok) throw new Error('Invalid module snapshot');
const program = parse([
  ...modules.blocks,
  { id: 'lesson', text: 'input i = 2\nyear = sp500.firstYear + i\ngrowth = finance.change(i)' },
]);
if (program.diagnostics.some(d => d.severity === 'error')) throw new Error('Invalid lesson');
const session = createSession(program);
session.get('year'); // 2022
session.get('growth'); // about 0.15
```

Prices above are illustrative. A host can reuse the same prepared blocks across
articles or languages. Every document gets its own program and session.

## What a snapshot contains

- `kind: 'calc'` takes a Calc module body with an explicit export list. Imports
  inside it refer to earlier modules in the list. The wrapper prevents a body
  from introducing declarations outside its own module.
- `kind: 'value'` takes a plain, nonempty record of named exports. Top-level keys
  must be legal Calc definition names. Wrap a scalar or an array in a named
  field such as `{ prices: [100, 120] }`. Values may contain finite numbers,
  bounded strings, records, and nonempty homogeneous arrays, including nested
  arrays and arrays of records. Order and duplicates survive. String values
  are encoded as literals and never interpreted as Calc. Nulls, booleans,
  sparse or empty arrays, and getters are rejected.
- The host supplies ordinary data, for example the output of `JSON.parse`.
  Never pass live objects with proxy traps. Limit raw file size before decoding.
  Decoding, filesystem or network access, format selection, version pinning,
  and permissions all belong to the host.
- An invalid entry fails the whole batch. Inspect `diagnostics` on both result
  branches. Each module has a block ID of `module:<name>`. Entry-level failures
  point to the beginning of the block and invalid names use a one-based
  `module:#N` fallback. Parser line 2 is the first Calc body line. Generated
  dataset coordinates refer to the generated block. Document spans retain
  their original block IDs and lines. Reserve the `module:` ID prefix for the adapter.
- Generated source, wrapper text included, shares the ordinary Calc source
  limit. The adapter also caps dataset expansion at 100,000 values, depth at
  the smaller of 200 and `limits.maxDepth`, arrays at 10,000 elements, and
  records at 64 fields. Pass the same limits to preparation, parsing and session
  creation. Parsing the combined blocks checks the total program limits.
  Preparation checks syntax and types. Runtime calculation errors still belong
  to evaluation.

## Rendering a public snapshot in ActiveMD (0.37.0)

Use the successful `modules` value from the example above. Both `renderActive`
and the `remarkActive` plugin accept this option.

```ts
import { renderActive } from '@vchernoy/remark-active';

const markdown = [
  '```calc',
  'input i = 2 in 0..2',
  'year = sp500.firstYear + i',
  '```',
  '',
  '::edit[Year index]{input=i}',
  '',
  'Year :value[year]{format=plain} · Return :value[finance.change(i)]{format=percent}',
].join('\n');

const page = renderActive(markdown, { modules });
if (page.messages.some(m => m.severity === 'error')) throw new Error('Invalid article');
```

The example starts at 2022 and 15%. After inserting the sanitized `page.html`,
call `mount(root)` from `@vchernoy/active-runtime` as usual. The existing
`data-active-calc` attribute contains the snapshot followed by the authored
blocks, so the browser sees the same values without a second data source.
Pass the same custom `limits` to preparation, rendering and mounting.

**The entire snapshot is public to every reader of this document.** This includes
unused entries, private helper definitions, comments and data. Only supply
authorized entries needed by this specific document. The Markdown author can
access every exported name in them. Never forward client-provided options or
concatenate data into Markdown, HTML or a script. Build the snapshot with
`prepareModules` in trusted host code. Pass the original frozen blocks from preparation. Run preparation again after transferring input data across a JSON boundary. Preparation has no locale: it checks a module's `text` constants as en-US, and the page prints them in its own.

The renderer checks the combined program limits. When a nonempty snapshot
is present and Calc analysis fails, the renderer returns errors without a
mountable program. Page errors retain their Markdown positions. Module analysis
messages include the module ID and generated line and column. The editor option
`showCalc` shows authored fences only. Omit `modules` for standalone documents.

## ActivePress integration boundary

[course-platform #254](https://github.com/vchernoy/course-platform/issues/254)
still needs site-owned allowlists, data validation, cache keys including every
transitive revision, content checks and deployment support for the source files.
The renderer does not grant any filesystem or network access. This adapter does
not introduce top-level `import` syntax or change persisted reader state.

## Offline author CLI (unreleased)

For one document the optional [CLI module snapshot](../packages/cli/README.md#module-snapshots-unreleased)
flag can read an explicitly supplied inline JSON registry, also with scenario tests.
The same `prepareModules` adapter validates the entries; this is not a manifest
resolver or an authorization system. Keep host grants, source revisions and data
provenance outside the CLI. Never upload a registry merely to validate it.
