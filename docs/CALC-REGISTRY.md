# Preparing shared Calc modules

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

## ActivePress integration boundary

[course-platform #254](https://github.com/vchernoy/course-platform/issues/254)
still needs site-owned allowlists, data validation, cache keys including every
transitive revision, content checks, and matching browser and server snapshots.
Private members are a Calc scope rule. Their source is visible to anyone who
receives the blocks. Only include public data in public pages.

These blocks are for the Calc API. Avoid concatenating them into Markdown,
HTML or a script. This adapter does not add top-level `import` syntax or change
ActiveMD rendering, browser mounting or persisted reader state.
