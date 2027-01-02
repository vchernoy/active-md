# active-md

Markdown + LaTeX with **live calculations and form controls**: inputs the reader can change, results that update, and formulas typeset with current values. For courses, it adds questions whose answers are checked.

It's built for authors writing prose. Many interactive-document tools run the document's own JavaScript, so opening a document from someone else means running their code. ActiveMD documents use **calc**, a small calculation language: no JavaScript in documents, no `eval`, no network access. Calc evaluation is bounded and safe for untrusted documents, **but Markdown parsing time is not yet bounded** ([#678](https://github.com/vchernoy/active-md/issues/678), [#702](https://github.com/vchernoy/active-md/issues/702)): on a busy machine, 64 KB of repeated `*a_ ` took about 28 s in `renderActive`. Hosts opening documents from others should limit input size, or render in the Worker from `@vchernoy/active-runtime/render` with a deadline.

**Status:** 0.47.1 release documentation (publication is verified through the release workflow). Try it in the **[playground](https://activemd.app/)**: one editor, one Edit/View switch, share links that keep the document in the URL. See [docs/DESIGN.md](docs/DESIGN.md), especially §0 (Version 0), and [docs/CONTROLS.md](docs/CONTROLS.md) for the syntax of every directive.

For AI-assisted writing, give your assistant the [ActiveMD authoring index](https://activemd.app/llms.txt). For one download, use the [full reference](https://activemd.app/llms-full.txt). Each production build combines the controls guide and the indexed example documents offline, with a 96 KiB limit. The Calc language and directive walkthrough is in [docs/CALC.md](docs/CALC.md). Agents that load skills can copy [skills/activemd](skills/activemd/SKILL.md), a bundled skill for writing and checking ActiveMD documents.

**[Try it live: How long will it take to fetch 1 million records?](https://activemd.app/?example=api-rate-limit)** · **[View source](examples/api-throughput.md)**

Move concurrency from 1 to 4: the estimate falls from 33.3 to 8.3 minutes. At 8, it stays at 8.3 minutes because the API rate limit is binding. The live demo and its formulas come from the linked Markdown source.

**[Queue recovery demo](https://activemd.app/?example=queue-recovery)** · **[View source](examples/queue-recovery.md)** — change worker capacity and watch the recovery equation and explanation update.


## Example

````markdown
```calc
input principal = 100000 in 0..100000000
input rate = 8 in 0..100        // % per year
input years = 10 in 1..50
final = principal * (1 + rate / 100) ^ years
```

Investing :edit{input=principal} at :slider[Annual interest rate]{input=rate step=0.5}% for :edit[Years]{input=years step=1} years
gives **:value[final]{format=fixed:0}**.

$$ P_n = {{principal}} \cdot (1 + {{rate}}/100)^{ {{years}} } = {{final | fixed:2}} $$
````

More: **[examples/](examples/)** contains complete calculators using readable controls, radio groups and dropdowns, plus an explicit compatibility comparison. Every example is rendered in CI.


## How it works

```mermaid
flowchart TD
  doc["Markdown<br/>document"]
  doc --> render["<b>remark-active</b><br/>renders it on a<br/>server or in<br/>the browser"]
  render --> html["Sanitized HTML<br/>with starting<br/>results"]
  html --> run["<b>active-runtime</b><br/>mounts it in<br/>the browser"]
  run --> live["Live page:<br/>change an input,<br/>results update"]
  render -.-|uses| calc["<b>calc</b><br/>checks and<br/>calculates"]
  calc -.-|uses| run
```

`@vchernoy/remark-active` turns the Markdown document into sanitized HTML that already shows the starting results. `@vchernoy/active-runtime` then makes that HTML live in the browser: when a reader changes an input, the results that depend on it update. Both use `@vchernoy/calc`, which checks and calculates the formulas. See [Packages](#packages) for how to install and call them.


## How Calc checks your formulas

Calc is **statically typed**. It infers types from expressions, so you can write **generic functions** without type annotations. Each name has one definition in its scope. When a reader changes an `input`, Calc recomputes dependent results from the same definitions.

```calc
fn first(xs) xs[0]
fn price(plan) plan.fee

days = first([30, 31])
basic = first([{ fee: 10, limit: 5 }, { fee: 25, limit: 40 }])
monthly = price(basic)
```

Calc checks each call to `first` separately. It returns a number for the first array and a record for the second. The `price` function accepts any record with a `fee` field, including one with an extra `limit` field. Calling `price({ limit: 5 })` gives a type error before evaluation. An index outside an array's bounds produces an error when evaluated, and Calc reports an index that is always outside (an error) or can be outside (a warning) before anything runs.


## Documentation

| Guide | What it covers |
|---|---|
| [docs/CALC.md](docs/CALC.md) | Full walkthrough of Calc features, controls, charts, tables, flowcharts, quizzes, conditions, functions, records and arrays |
| [docs/CONTROLS.md](docs/CONTROLS.md) | Syntax reference for every directive and a one-page Calc summary |
| [docs/DESIGN.md](docs/DESIGN.md) | Design rules, safety model and enforced resource limits |
| [examples/](examples/) | Complete runnable calculators (every example is rendered in CI) |
| [packages/runtime/README.md](packages/runtime/README.md) | Browser mounting, `inspectInputs()`, bounded render Worker and optional Python highlighting |
| [packages/cli/README.md](packages/cli/README.md) | `activemd check`, `--scenarios` and `--modules` |

## Packages

| Package | What it is |
|---|---|
| `@vchernoy/calc` | The calc language: parse, evaluate, sessions. Pure TypeScript, no dependencies, no DOM. |
| `@vchernoy/remark-active` | A remark plugin and `renderActive`: calc blocks, controls, values, charts, tables and quizzes to sanitized HTML |
| `@vchernoy/active-runtime` | A browser runtime that makes the rendered page live |
| `@vchernoy/activemd` | The `activemd` command, which [checks a document](#check-a-document-locally) |

`apps/playground` is the GitHub Pages app: `npm run dev -w apps/playground`.

### Install

```sh
npm install --save-exact @vchernoy/remark-active @vchernoy/active-runtime
```

```ts
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '@vchernoy/active-runtime';
import '@vchernoy/active-runtime/style.css'; // control and math layout

const locale = 'en-US';
const { html, quiz } = renderActive(markdown, { locale, quizManifest: true });
container.innerHTML = html;          // sanitized, default values filled in
mount(container, { locale, quiz });  // make it live
```

Pass the same `locale` to both, so updated numbers match the first render. Leave out `quizManifest` and `quiz` if you
don't show [quizzes](docs/CALC.md#quizzes). Formulas render as MathML; load KaTeX's CSS only if you pass `output: 'htmlAndMathml'` to both.
If you render Markdown from untrusted authors, cap its size or use the bounded render Worker (`@vchernoy/active-runtime/render`) with a deadline: Markdown parsing time is not yet bounded ([#678](https://github.com/vchernoy/active-md/issues/678), [#702](https://github.com/vchernoy/active-md/issues/702)).
See the [runtime README](packages/runtime/README.md).

### Read and save state

`mount` returns the Calc `session` and `program`. `session.get(name)` returns `{ kind: 'value', value }` for a number and, since
0.36.0, `{ kind: 'string', value }` for text; an array of strings has `element: 'string'`. [Records](docs/CALC.md#records) and [arrays](docs/CALC.md#arrays) are
described in `docs/CALC.md`. To save a reader's inputs, use `session.allInputValues()`: `inputValues()` returns numeric inputs
only and misses arrays, records and strings. `program.textInputs` lists the string inputs, and `compileDisplay`
compiles an expression whose result may be text. For an all-or-nothing typed update use
`session.setMany(new Map([...]))` (0.41.0); `batch` coalesces evaluations but does not roll back earlier sets.
See [the Calc package](packages/calc/README.md#session-compatibility-for-hosts-and-mocks)
and the [0.36.0 migration notes](CHANGELOG.md#0360).

### Check a document locally

With Node.js 18 or later, from any folder (the package exists since 0.38.0):

```sh
npx @vchernoy/activemd check page.md
```

It prints `OK`, or one line per message. The check uses the renderer of its own version, with the Playground's quiz
checks and a fixed en-US locale. It validates the default render. The optional
`--scenarios loan.scenarios.json` flag also checks typed Calc inputs/results in one document;
see [scenario files](packages/cli/README.md#scenario-files). The `--modules registry.json`
flag checks a single document against an explicit inline snapshot chosen by its author, optionally
with scenarios; see [module snapshots](packages/cli/README.md#module-snapshots). Browser behavior and
untested inputs still need separate checks. All options are in [packages/cli](packages/cli/README.md).

In a checkout of this repository, `npm run check` runs the same command with the renderer you built. Run `npm ci` and
`npm run build` once, and rebuild after changing the renderer:

```sh
npm run check -- examples/compound-interest.md
printf ':::note\n:value[amount]\n:::\n' | npm run --silent check -- --json -
```

The second command deliberately fails. Replace `:value[amount]` with `:value[2 + 3]`
and run it again. Use `-` for stdin, or give one or more files. With `npm run check`
and `--json`, add npm's `--silent` flag as above to keep its banner off stdout; `npx` needs no flag.

Here is the smallest useful document to start from: one input, one formula, one result.

````markdown
```calc
input price = 80 in 0..1000
total = price * 1.2
```

::edit[Price before tax]{input=price}

Total with 20% tax: :value[total]{format=fixed:2}
````

Save it as `price.md` and run `npx @vchernoy/activemd check price.md`. It prints `OK`. Now misspell the result as `:value[totl]`
and check again. The message gives the line, the column and the closest name:

```text
8: 21: error: unknown name "totl"; did you mean "total"?
```

- Exit 0 means no errors. Exit 1 means the document has errors. Both return
  `{"messages":[...]}` in JSON mode. Messages include `severity`, `message` and
  available `line` and `column`. Warnings alone pass, unless you add `--strict`.
- Exit 2 means a usage, read or tool failure, or a document over 1 MiB. JSON mode returns `{"error":"..."}`.
- With several files, each line starts with the file's name, JSON mode returns an array with one object per file, such
  as `{"file":"a.md","messages":[]}`, and the exit code is the highest one.

### Releasing

All packages share one version. Set it in each `packages/*/package.json` (and the internal dependencies) and in the `@vchernoy/*` pins of `apps/playground/package.json`, update `CHANGELOG.md`, run `npm run build && npm run release:check` and merge. Then start the `release` workflow: **Actions → release → Run workflow** on `main` with the version (for example `0.1.2`), or push a tag yourself (`git tag v0.1.2 && git push origin v0.1.2`). The workflow tests, checks and publishes to npm with provenance; a run started from Actions then tags the published commit.

Before publishing any package, the workflow checks all existing versions on npm. It skips a version only when its `gitHead` matches the exact release commit. To resume a partial release, re-run the original failed workflow on its original commit; starting a new run from a later `main` commit is refused even if the package versions are unchanged. Missing source metadata or registry lookup failures also stop the release before publishing or tagging; investigate these manually rather than bypassing the check.

Publishing uses **npm trusted publishing** (OIDC). No npm token or secret is stored. Each package on npmjs.com lists `vchernoy/active-md` and the workflow `publish.yml` as its trusted publisher (Settings → Trusted publishing → GitHub Actions). If the workflow file is renamed, update the trusted publisher on every package, otherwise the next publish is refused. A **new** package (one that doesn't exist on npm yet) needs its first version published by hand before a trusted publisher can be added: see [docs/RELEASING.md](docs/RELEASING.md).

## Integrations

- [TypeBridge](https://github.com/vchernoy/typebridge): uses ActiveMD for rendered Markdown documents and shareable pages with live calculations and controls. See its [current package pins](https://github.com/vchernoy/typebridge/blob/main/package.json).
- [course-platform](https://github.com/vchernoy/course-platform): renders ActiveMD in lessons, site pages and admin previews (`renderActive` on the server, `mount` in the browser). See its [current package pins](https://github.com/vchernoy/course-platform/blob/main/package.json).

## License

MIT
