# @vchernoy/activemd

The `activemd` command checks [ActiveMD](https://github.com/vchernoy/active-md#readme) documents: Markdown pages with live calculations. It renders
each document with its default values, without a browser, and prints the errors and warnings with their line and column.

It needs Node.js 18 or later and no installation (before Node 22.12, npm warns about a dependency; the command works):

```sh
npx @vchernoy/activemd check loan.md
```

To have `activemd` at hand, install it with `npm install --global @vchernoy/activemd`, or add it to a project with
`npm install --save-dev @vchernoy/activemd` and pin the version.

## Usage

```text
activemd check [--json] [--strict] [--timeout <ms>] <file.md|-> ...
activemd check [--json] [--strict] [--timeout <ms>] --scenarios <file.json> <file.md|->
activemd check [--json] [--strict] [--timeout <ms>] --modules <file.json> [--scenarios <file.json>] <file.md|->
```

```sh
activemd check loan.md                 # one document
activemd check docs/*.md --strict      # several, and warnings fail too
some-generator | activemd check -      # standard input
```

A document without problems prints `OK`. Otherwise there is one line per message:

```text
8: 21: error: unknown name "totl"; did you mean "total"?
```

With several documents, every line starts with the file it is about: `loan.md: 8: 21: error: …`, `rent.md: OK`.

| Option | Meaning |
|---|---|
| `--json` | Print the result as JSON |
| `--strict` | Exit with 1 on warnings too, for CI |
| `--timeout <ms>` | Stop each document check after 1–600000 ms in a worker thread (unreleased) |
| `--scenarios <file.json>` | Run named Calc tests for one document (since 0.42.0) |
| `--modules <file.json>` | Check one document with an explicit inline module snapshot (since 0.42.0) |
| `--help`, `--version` | Print the help or the version |

| Exit code | Meaning |
|---|---|
| 0 | No errors. Warnings alone pass, unless you use `--strict`. |
| 1 | A document, timeout or scenario fails |
| 2 | Wrong usage, invalid scenario/module schema, unpreparable module snapshot, or an unreadable/oversized file |

A document close to 1 MiB can need more than 2 GB of memory. If Node runs out, it stops with an exit code of its own and
no result for any of the files.

With several documents, all of them are checked and the exit code is the highest one.

## JSON

- One document: `{"messages":[…]}`. A message has `severity` (`error` or `warning`), `message` and, when known, `line` and `column`.
- Several documents: an array with one object per file, in the order you gave them:
  `[{"file":"loan.md","messages":[…]},{"file":"gone.md","error":"Cannot read Markdown input."}]`.
- Exit code 2 gives `{"error":"…"}`: for the whole call when the usage is wrong, or for the one document.

## What it checks

The check covers the default render, with the `en-US` locale and quiz checks on, as in the
[Playground](https://activemd.app/). Without the optional scenario flag, it doesn't try other reader inputs, and it can't tell whether your model is right.

It works offline, has no configuration file and sends nothing anywhere. It never prints the document, only the short
pieces that a message quotes. Control characters in those and in file names are printed as `\u001b`.

A new version of the renderer can report more than an old one. Use the version of `@vchernoy/activemd` that matches the
ActiveMD version of the site that shows your page; all ActiveMD packages share one version.

## Scenario files

Use an explicit JSON file next to one Markdown document (or pipe the Markdown on stdin).
The scenario file itself must be a named file, not stdin. No implicit discovery, configuration,
network or arbitrary Calc expression in JSON. For example, with `loan.md` containing:

````markdown
```calc
input principal = 12000
input rate = 5 in 0..30
r = rate / 1200
payment = if r == 0 then principal / 12 else principal * r / (1 - (1 + r)^(-12))
```

Monthly payment: :value[payment]
````

Save `loan.scenarios.json`:

```json
{
  "version": 1,
  "scenarios": [
    {"name": "zero rate", "set": {"rate": 0}, "expect": {"payment": 1000}},
    {"name": "rate limit", "set": {"rate": 31}, "rejects": ["rate"]},
    {"name": "reference", "set": {"rate": 12}, "expect": {"payment": 1066.18546}, "tolerance": 0.0001}
  ]
}
```

```sh
activemd check --scenarios loan.scenarios.json loan.md --strict
activemd check --scenarios loan.scenarios.json - --json < loan.md
```

Each unique scenario starts from the original Calc defaults. A successful `set` is an
atomic typed whole-input transaction; an empty map checks defaults. Unknown names,
dotted writes, invalid types/shapes and input resource errors fail the scenario. The
order of keys does not affect the final aggregate capacity check.

- `expect`: one or more declared readable Calc names (including dotted record fields).
  Numbers use a nonnegative finite absolute `tolerance` (default zero), strings exact,
  arrays exact type/order/length, records exact field membership independent of order.
  JSON `null` represents Calc numeric `none` only, also inside arrays/records; it is
  not valid input. A formula error, unknown name or function is never a matching result.
- `rejects`: one or more distinct input names from `set`. Correctly typed/shaped
  values are validated independently against their declared domains, starting from
  defaults. Exactly these fields must refuse the value; mistyped values, resource
  violations, or unknown inputs never satisfy a rejection. A combined array-member
  cap violation is a scenario failure, not attributed to any one field. No edits
  are committed or result expectations read for rejection scenarios. No tolerance here.

Schema v1 requires precisely `version` and `scenarios` at the root, 1–32 scenarios, each
with unique nonempty `name`, `set` and exactly one of `expect` or `rejects`.
Only numbers, strings, arrays, records and expectation-only null are supported; no
booleans, duplicate JSON keys (even escaped aliases), unknown schema fields,
malformed UTF-8 or nonfinite numbers. Names are at most 256 characters. Each set/expect/reject list
is limited to 64 entries. Files are each bounded at 1 MiB streamed bytes, JSON
to nesting depth 32 and 100,000 value/key nodes; strings at most 256 KiB UTF-8.
Calc retains its usual input, evaluation and result caps, including 2,000 total
input array members. One shared command budget of 10 million Calc steps covers
rendering and all scenarios, with the existing per-expression cap; a further
100,000-node comparison work budget is shared across results (including materialized
arrays). Exhaustion fails, never skips a test as passed. These are deterministic
work limits, not a wall-clock Markdown parser timeout or OS memory limit.

With `--json`, the result is
`{"messages":[],"scenarios":[{"name":"zero rate","status":"passed","problems":[]}]}`.
Statuses are `passed`, `failed`, or `skipped`. A failed case includes a bounded array
of problems, each with a generic `message` and optional `field` name; expected/actual
values and raw validation messages from scenario inputs are not printed. The
ordinary document diagnostics are retained. On document errors (or warnings with
`--strict`), all scenarios are skipped, exit 1. A schema/IO/usage failure still
returns `{"error":"…"}`, exit 2. Otherwise any failed scenario gives exit 1; all
passing gives exit 0. Text mode reports the ordinary document diagnostics followed
by one status line per scenario and any field problems. Unflagged checks keep their
existing output.

Scenarios check Calc's model results, not browser-only widget behavior, quiz actions,
UI validation, display expressions or correctness for untested inputs. They complement,
not replace, browser tests and authored Calc assertions. Use the same pinned version
of all ActiveMD packages; the CLI declares matching direct renderer and Calc dependencies.

## Module snapshots

A document can use qualified Calc modules supplied by its host. For a
local author check, supply the same **explicit inline snapshot**, with
one named registry file and one Markdown document (or stdin). The CLI
does not discover a host's manifest or any module paths.

For example, save `registry.json`:

```json
{
  "version": 1,
  "modules": [
    {"name": "data", "kind": "value", "value": {"factor": 3}},
    {"name": "finance", "kind": "calc", "source": "import data\nfn scale(x) x * data.factor\nexport {scale}"}
  ]
}
```

And save `example.md`:

````markdown
```calc
input amount = 4 in 0..10
x = finance.scale(amount)
```

Result: :value[x]
````

```sh
activemd check --modules registry.json example.md --strict
activemd check --modules registry.json --scenarios example.scenarios.json example.md --json
```

For the second command, save `example.scenarios.json`:

```json
{
  "version": 1,
  "scenarios": [
    {"name": "edited", "set": {"amount": 5}, "expect": {"x": 15}}
  ]
}
```

The scenario schema/results are the same as described above.
A module-only check has the ordinary one-document output,
`{"messages":[…]}`; no additional report is emitted.

Registry v1 requires exactly `version` and `modules`, 1–64 ordered
entries, each exactly `name`, `kind` and `source` (for a Calc body
including its export list) or `value` (for a value record). Names are
unique nonempty strings of at most 256 characters and must be legal
Calc identifiers when prepared. Dependencies precede consumers.
Kinds and nested data follow [the existing module adapter](../../docs/CALC-REGISTRY.md).
The same strict JSON parsing as scenarios rejects duplicate decoded
keys, malformed UTF-8, unsupported booleans/nonfinite numbers,
depth over 32, over 100,000 value/key nodes and oversized strings.
Each explicit input file is independently streamed and bounded to
1 MiB. The existing Calc source/definition/depth/step limits still
apply to all generated modules and the document combined. Module
preparation, render and scenarios use one shared page work budget.

Invalid or unreadable registry files and a snapshot that fails
`prepareModules` return exit 2 with a bounded error (no source
payload, module file path or raw module preparation diagnostic).
In module mode **all renderer diagnostic text is withheld**, because even a
document-position diagnostic can include a module-derived value. The result
retains severity and available source line/column with a generic message;
strict warning handling, exit codes and scenario results keep their normal
format. This deliberately trades detailed author diagnostics for keeping module
values out of shared CLI logs. Ordinary and scenario-only checks without
`--modules` retain their existing diagnostic text. A valid
snapshot with a failing document/scenario returns exit 1. No partial
registry is accepted.

The caller is responsible for selecting authorized modules, versions,
data provenance and rights. The registry contains **inline data and
Calc bodies, not file references or URLs**. There is no path resolver,
manifest discovery, environment lookup, network access, telemetry,
or upload. A string inside a value record is literal data and is
never opened as a file or executed. This does not change any host
authorization or publishing policy. It does not provide a new
wall-clock sandbox or execution engine.
