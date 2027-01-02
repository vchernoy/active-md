# active-md: design

Status: **design intent, partly implemented** (0.47.1 release documentation). §0 describes the original subset. Implemented since then (release in brackets; details in [CHANGELOG.md](../CHANGELOG.md)): `when` conditions and numeric comparisons/`if` (0.2), log/trig built-ins (0.3), expression preparation (0.4), seeded draws and `:mark` prose colors (0.5), readable `edit`/`slider` controls, numeric `select`/`radio` (0.6), rendered quizzes with Check / Retry (0.7; Start / Check / Retake with snapshots, 0.21.0, #301), seeded variants (0.8), the completed-attempt callback (0.9), pie charts (0.14), bar charts (0.17), flowcharts and visuals (number lines, meters, grids, shapes, tone; 0.18), formatted `:edit{format=…}` boxes (0.18.2), Calc blocks `{ defs; result }` and the shared `{{…}}` scanner (0.19.0), the TeX depth limit (0.19.1), user functions `fn name(params) { … }` (0.20.0, [CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), #275), records with field access, phase 1 (0.21.0, [CALC-RECORDS.md](CALC-RECORDS.md), #298), records as function arguments and results, phase 2 (0.22.0, #316), deriving records with `with`, phase 3 (0.22.0, #323), comparing records with `==`, phase 4 (0.22.0, #327), the record result kind for hosts, phase 5 (0.22.0, #333), and vertical columns, stacked bars and `show=` on chart items (0.23.0, #364), the `if … then … else` form, expression function bodies, destructuring and the newline rule (0.23.0, #222, #356, #357, #361), arrays of numbers, phase 1 (0.23.0, [CALC-ARRAYS.md](CALC-ARRAYS.md), #376), line charts over generated rows, live values in chart titles and labels, the `plain` and `compact` number formats and the empty array `[]` (0.24.0, #365, #240, #144, #388), and `for` bodies that start with `{`, `if` or `for` and can leave an element out (0.25.0, #396), `fold`/`scan` and `in` (0.27.0, #451, #423), and arrays of records with numeric fields and array equality (0.28.0, [CALC-NESTED.md](CALC-NESTED.md) milestone 1, #507), record state for `fold`/`scan` (0.29.0, milestone 2, #482), tables from computed rows, `rows=` (0.30.0, milestone 3, #517), and nested data: `fold`/`scan` over arrays of records, records holding arrays and arrays of arrays (0.31.0, milestone 4, #483).

Later additions include checkbox groups on array inputs (0.26.0), generated charts from arrays (0.32.0) and independent numeric checkboxes (0.33.0). Version 0.34.0 adds [calculator groups](CONTROLS.md#labelled-calculator-groups-571), [native list boxes](CONTROLS.md#list-boxes-566), numeric control help and disablement, and [atomic actions](#atomic-input-actions-563). Version 0.35.0 adds [finite input domains](#finite-input-domains-566), [constant assertions](#constant-assertions-553) and the length analysis with index checks ([CALC-NESTED.md](CALC-NESTED.md) "Lengths"). Version 0.36.0 adds [string results](#string-results-593-0360), [string, record and structured inputs](#string-and-record-inputs-596-0360) ([structured input constraints](#structured-input-constraints-578-0360)), [string controls](#string-controls-598-0360), `require` and `message` guards on actions, `sortBy` on generated tables and [generated options](#generated-options-600-0360) (`options=`). Version 0.37.0 adds [local Calc modules](#local-calc-modules-611-0370) with calculator calls, `prepareModules` for host-supplied modules ([CALC-REGISTRY.md](CALC-REGISTRY.md)), and `prefix`/`suffix` on `::col` with `caption=hidden` on `:::table` ([column units](#column-units-and-a-hidden-caption-607)). Version 0.38.0 adds [missing numbers](#missing-numbers-547-0380) (`none`, `??` and `isNone`, shown as a dash), [text from numbers](#text-from-numbers-551-0380) (`text` and `join`), lists of allowed values inside [structured input constraints](#structured-input-constraints-578-0360), one step limit for the whole page ([limits](#410-limits)) and the `activemd check` command ([packages/cli](../packages/cli/README.md)). Version 0.39.0 adds `all` and `any` over arrays (#699). Version 0.40.0 adds opt-in static Python syntax coloring (#698). Version 0.41.0 adds viewport-demand Python highlighting (#717) and atomic `Session.setMany` (#703). Version 0.42.0 adds CLI `--scenarios` (#703) and `--modules` (#723). Version 0.42.1 adds Playground editor line numbers/decoration (#687), the Playground render Worker (#702) and the Setext-heading quadratic fix (#678). Version 0.43.0 adds the opt-in bounded browser render Worker (`@vchernoy/active-runtime/render`, #702). Version 0.44.0 adds the Calc session array store (#481), `inspectInputs()` (#746), `{ diagnosticsOnly: true }` (#750), render cache key/payload isolation (#743) and tighter Cyrillic identifier ranges (#742, #748). Version 0.45.0 adds the array-store string byte cap (#481), CLI `--timeout <ms>` (#702), CSS side-effect declarations for TypeScript 7 (#774), Calc document line numbers (#772) and host-module error naming (#783), numeric `:value` errors and directive/prose warnings (#771), Playground Calc/list auto-indent (#688), and the tested `CALC.md` tutorial (#773). Version 0.46.0 adds record patterns beyond statements: nested patterns, parameter patterns and patterns in `for`, `fold` and `scan` (#809, [CALC-RECORDS.md](CALC-RECORDS.md) "Destructuring"), and `_` as a placeholder (#818). Version 0.47.0 tightens the KaTeX `%`/`\verb` command safety check (#951), fixes quoted pipes/braces in placeholders (#873), and improves Calc/remark diagnostics (#867, #869, #875, #912, #931, #950). Version 0.47.1 takes back two other changes of 0.47.0, of #925 and #949 (see #964 and #965).

Still **proposals**, marked "Status: proposal" where they appear: typed input declarations (`bool`, `int`), inputs without a default (§4.2), function clauses (§4.6; user functions themselves are implemented in 0.20.0, see [CALC-FUNCTIONS.md](CALC-FUNCTIONS.md)), recursion (§4.7), `:::table{for=…}` with a Markdown template row (§6; generated tables with `from`/`next`/`rows` and `::col` are implemented), the built-ins in §4.9 that are not in its table of implemented ones, host extensions ([EXTENSIONS.md](EXTENSIONS.md), §10) and the React wrapper. Automatic typesetting of a definition in math was dropped (D5 in [CALC-BLOCKS.md](CALC-BLOCKS.md)): `{{…}}` always inserts a value.

Consumers: **TypeBridge** (vchernoy/typebridge) and **course-platform** (vchernoy/course-platform).

**Contents beyond the numbered sections.** Several unnumbered sections hold reference material for earlier sections:

- Calc (§4): [Local Calc modules](#local-calc-modules-611-0370) (after §4.1), [String results](#string-results-593-0360), [Text from numbers](#text-from-numbers-551-0380), [String and record inputs](#string-and-record-inputs-596-0360).
- Controls (§6): [Numeric select controls](#numeric-select-controls-87-060), [Numeric radio controls](#numeric-radio-controls-85-060), [Compile-time numeric control attributes](#compile-time-numeric-control-attributes-123), [Constant control labels](#constant-control-labels-128), [Live values in chart titles and labels](#live-values-in-chart-titles-and-labels-240), [Named prose colors](#named-prose-colors-9-050), [String controls](#string-controls-598-0360), [Generated options](#generated-options-600-0360).
- Quizzes (§7, §8): [Runtime quiz expression compilation](#runtime-quiz-expression-compilation-48-prerequisite-060), [Runtime group self-checking](#runtime-group-self-checking-48-prerequisite-060).
- Playground: [Playground reader state](#playground-reader-state-8), [Content Security Policy](#playground-content-security-policy-321), [Demo entry](#playground-demo-entry-181), [Featured examples](#featured-examples-540).
- Later work: [Live catalogues and editable rows](#live-catalogues-and-editable-rows-design-only-567), [Further design work](#further-design-work).

## 0. Version 0 (first release)

Small, safe and usable as soon as possible in both course-platform and TypeBridge. Everything later in this document stays the direction; v0 is the subset that ships first.

- **Markdown with directives, not MDX.** MDX compiles to JavaScript and runs it. That's fine for trusted course authors, but not for TypeBridge share links, which anyone can write. The v0 plugin is a remark plugin, so it works in a plain remark pipeline (TypeBridge, sanitized) and inside course-platform's existing MDX pipeline.
- **Markdown:** GFM (tables, task lists, strikethrough, autolinks), plus callouts `:::note|tip|warning|danger|important|exercise` and `:::details[Title]`, as course-platform already has. Generated footnote links resolve to the sanitized, clobber-prefixed targets.
  Standard Markdown blockquotes (`>`) have a visible inline-start rule when the shared runtime stylesheet is loaded.
- **LaTeX:** `$…$` and `$$…$$`, rendered by KaTeX.
- **Calc, minimal:**
  - `input x = 5`, a number with a default, and optional `in a..b` (or, since 0.35.0, a finite domain `in [1, 3, 5]`, #566);
  - `y = expr`;
  - numbers only;
  - `+ - * / ^`, unary `-`, parentheses;
  - `round(x, digits)`, `min`, `max`, `abs`, `floor`, `ceil`, `sqrt`;
  - single assignment and define-before-use;
  - errors shown inline, with source positions.
- **Bindings:**
  - `:edit{input=x}`, a number box (current 0.6.0 spelling);
  - `:slider{input=x min=… max=… step=…}` (current 0.6.0 spelling; original `:input` forms remain compatible);
  - `:value[expr]{format=…}`, read-only;
  - `{{expr}}` inside math (unchanged numeric TeX), or `{{expr | spec}}` for the same locale-aware formats as `:value` (`auto`, `int`, `fixed`, `fixed:N`, `percent:N` for a fraction, `pct:N` for a number already in percent, `plain`/`plain:N` without digit grouping, `compact`/`compact:N` for 1.2K, or the locale's scientific notation such as 1.2E-7 below 0.000001 and from 10¹⁵ in magnitude, #391). In a formatted value, ASCII digits, `.` and signs stay math and each run of other characters (a compact word such as "млн" or "लाख", with its combining marks) is one `\text{…}`, so non-Latin words shape as words (#391). A single `|` outside braces separates the expression and format; pipes are not calc operators, and a `|` inside the braces of a block or record belongs to the expression (#866). Formatted separators and TeX special characters are escaped before KaTeX sees them; invalid formats produce a red `?` and a positioned diagnostic. Server defaults and live updates share this substitution path.
- **Not in v0:**
  - functions;
  - lists and tables generated from them;
  - `missing`;
  - `if`/`cond`;
  - quizzes;
  - text, bool and select inputs;
  - automatic typesetting of a formula's definition (`$$ {{name}} $$`), so `{{…}}` in math always inserts a value.

### 0.2 Conditions (Refs #31)

Calc remains numeric: comparisons `== != < <= > >=` and logic return 1/0, with zero false and every nonzero finite number true. Arithmetic binds first, then comparisons, `not`, `and`, `or`. Comparisons cannot be chained without explicit grouping. Equality is exact; write `abs(a-b) < 1e-9` for tolerance. `and`/`or` short-circuit. Reserved `if(c1, a, c2, b, …, otherwise)` takes an odd argument count of at least three, tests conditions in order and evaluates only the selected value. The keyword form `if c then a else b` (#222) means the same as `if(c, a, b)`. The condition and branches are any expression: a block, a record or another `if`. The else-branch extends to the end of the expression, so `1 + if c then 2 else 3 * 4` has the else-branch `3 * 4`; write `(if … else …).field` to read a field of the result. An `else if` chain is one multi-branch `if`. `then` and `else` are reserved words. `if` followed by parentheses with a comma at their top level is the call form; without one, the parentheses are the start of the condition. With #361, `then` and `else` can start the following lines. Every branch is still parsed and name-checked. `even(x)` and `odd(x)` test the nearest integer, with halves rounded toward positive infinity (JavaScript `Math.round`). For example, `odd(2.5)` is 1 because 2.5 rounds to 3, and `even(-2.5)` is 1 because −2.5 rounds to −2. `%` retains JavaScript semantics (`-3 % 2` is -1). New expression nodes use the existing depth and step budgets; skipped branches consume no evaluation steps.

`:::when[expr]` conditionally shows sanitized content; only proven-false blocks are omitted. See §6 for nesting, control analysis and diagnostics. A condition that can be a [missing number](#missing-numbers-547-0380) is an error: write `isNone(x)` or `x ?? 0` (#547).

## 1. Purpose

Write documents in **Markdown + LaTeX** that also contain **live calculations and form controls**:

- inputs the reader can change;
- results that update;
- formulas typeset with current values;
- tables filled from calculated lists;
- for courses, questions whose answers are checked.

It's built for authors writing prose, not for programmers writing code.

**Concrete targets:**

- **course-platform:** websites, blogs, pages, lessons and tests. The first real example is replacing the hand-written `CompoundInterestCalculator` React component with authored Markdown.
- **TypeBridge:** a `markdown` / `markdown+calc` document format with a rendered view, and share links whose content anyone may have written.

## 2. Goals and non-goals

**Goals:**

- **Safe for untrusted documents:**
  - no JavaScript in documents;
  - no `eval`;
  - no network;
  - bounded computation.
- **Readable calculations:** top-down, single assignment, no hidden state.
- **Separate layers:**
  - a pure **calc language** with no Markdown, DOM or LaTeX;
  - a **Markdown plugin** in the unified/remark ecosystem;
  - a small **browser runtime**.
- **Works on the server and in the browser:** values computed from the defaults are in the HTML from the first render, and the runtime then makes the page live.
- **Clear diagnostics:** every error points at a source position and is shown inline, never as a broken page.
- **Extensible by trusted hosts:** extra functions and components can be registered.

**Non-goals:**

- general-purpose programming;
- side effects;
- mutable state;
- I/O;
- full LaTeX documents;
- symbolic algebra (simplify or solve) in v1–v3;
- computing from LaTeX source;
- storing reader input inside documents.

## 3. Concepts

| Concept | Defined in | Notes |
|---|---|---|
| **Model** | `calc` blocks, read in document order | The program: inputs, definitions, functions |
| **Input** | `input x = 100 in 0..1000` | The reader can change its value. The default is required and fixes the type: a number, a string, a record or an array (§4.2). A range `in a..b`, a finite domain `in [...]` or a structural constraint is optional. An input always has a value. Typed declarations (`input x: int`) and inputs without a default are proposals (§4.2). |
| **Definition** | `y = 10 * x` | An immutable value, recomputed when what it depends on changes |
| **Function** | `fn f(a, b) a * b + rate` or `fn f(a, b) { t = a * b; t + rate }` | Pure; the body is any Calc expression, a block or a record (#356). Can use names defined above it and call only functions defined above it. Since 0.20.0 ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md)). |
| **Record** | `student = { age: 25, income: 100000 }`, `student.age` | Immutable named fields; read through a field wherever a number is needed. Phase 1 (0.21.0, #298): literals, access, records in definitions, block locals and `if` branches. Phase 2 (0.22.0, #316): records as function arguments and results, with types inferred from function bodies. Phase 3 (0.22.0, #323): `base with { f: … }` replaces fields and `base with new { g: … }` adds them. Phase 4 (0.22.0, #327): structural `==` and `!=`; hashing waits for sets and dictionaries. Phase 5 (0.22.0, #333): `session.get` returns `{ kind: 'record', fields }` for a record-valued name ([CALC-RECORDS.md](CALC-RECORDS.md)). Destructuring (#357): `{ x, y: name } = p` defines one name per field, at the top level and in blocks; patterns nest, `{ pos: { x, y } } = s`, can stand for function parameters, `fn dist({ x, y }) …`, and take loop elements and states apart, `for { x, y } in pts …`, `fold { bal } = start for …` (#809). |
| **Binding** | Markdown directive | Connects a name or expression to a place in the text |
| **Control** | `:edit{input=x}`, `:slider{input=x}` | An editable binding; several controls may edit the same input |
| **View** | `:value[y]`, `{{y}}` in math, table cells | Read-only. Any number of them. |

**Rules:**

1. **Single assignment.** Each name is defined exactly once. Function clauses (§4.6) on consecutive lines count as one definition.
2. **Define before use.** Inside the model, an expression may use only names defined **above** it, in the same or an earlier calc block. Cycles are therefore impossible. The exception is a function referring to itself (v3, §4.7).
3. **Bindings may refer to anything.** The text is rendered after the whole model is evaluated, so "**Total:** :value[total]" may come before `total` is defined.
4. **An input may have several controls,** for example a number box and a slider. They all edit the same value and stay in sync, so they must use the same range (their steps may differ). Read-only views of an input are allowed anywhere.
5. **An input without a control** keeps its default.
6. **Conditional content does not scope definitions.** Calc blocks inside `when` are errors: the global program always exists. Hidden controls keep their last value; explicitly gate their contribution with `if(useExtra, extra, 0)`.
7. **Control reachability is checked statically.** Through all transitive definitions and enclosing conditions, an input that can hide every one of its controls is an error. A control outside the gating block makes it valid. Cross-block cycles are warnings; the check does not prove conditions satisfiable.
8. **Prefer values to zero-parameter functions.** `fn y() { … }` is allowed, but `y = …` means the same thing: values are already live.

Block-local usage diagnostics refer to the authored block: when a record becomes separate numeric field definitions, uses across those copies are combined. A genuinely unused local is warned about once at its source declaration (#325).

A record derive whose operand has an earlier author error propagates that dependency error when evaluated; the other operand remains statically checked, without forcing valid discarded fields (#331). An operand of unknown type can have a value after all, such as a parameter that shares its type with the broken value; then the derive is done, and evaluation checks its fields, as the types could not (#964).

## 4. The calc language

### 4.1 Lexical rules

- **Statements:** the top-level statement forms are input declarations (`input x = 5`, §4.2), definitions (`y = expr`), destructuring (`{ a, b: name } = record`, #357), functions (`fn f(a) expr`, §3), `fold`/`scan` definitions (`total = fold s = 0 for x in xs do s + x`, [CALC-LOOPS.md](CALC-LOOPS.md)), assertions (`assert expr`, #553, §4.2), modules (`module m { … }`) and module instances (`module plan = calc with {…}`, see "Local Calc modules" below). They are separated by newlines or `;`, and both may be mixed. Empty segments (including leading, repeated and trailing semicolons) are ignored like blank lines. For example, `input n = 5; x = n * 2; y = x + 1` is three ordered statements. **One newline rule (#361):** a statement continues across a newline for as long as the next token can continue it, so a newline ends a statement only where nothing can follow. A line that ends with an operator, `=`, `with` or `fn f(…)` continues onto the next. So does a next line that starts with a binary operator (`-` and `+` included), `with`, `in`, `..`, `=`, or the `(` of a call after a name. Inside parentheses, array brackets `[ ]` and records no statement can end, so newlines there are spaces. The rule is the same at the top level, in blocks and in function bodies. An error where a newline was read as a space adds "(line N was read as a continuation of line M; end line M with ";" to start a new statement)". `;` always ends a statement where one can end; semicolons inside parentheses are errors, not argument separators. Bindings still accept exactly one expression, without semicolons.
- **Comments:** `// to end of the physical line`; semicolons in comments do not start another statement.
- **Names:**
  - letters (Latin and Cyrillic), digits and `_`, not starting with a digit;
  - case-sensitive;
  - keywords are reserved: `input`, `in`, `if`, `then`, `else`, `and`, `or`, `not`, `fn`, `with`, `new`, `for` and `do` (the loop `for x in A do E`, 0.23.0), `none` (a missing number, §4.3), and, for future features, `cond`, `true`, `false`, `nil`, `missing`, `end`, `def` and `const` (`RESERVED` in `packages/calc/src/builtins.ts`; `fn` since 0.20.0, `then` and `else` since #222, the future words since #367). A reserved word can't name a value, an input, a function, a parameter, a local, a destructured name or a record field; a name that only contains one, such as `done` or `format`, is fine;
  - `_` is a placeholder (#818), not a name: it stands for a parameter (`fn f(_, k)`), a loop element (`for _ in range(1, n)`, `fold s = 1 for _ in …`) or the value of a record pattern's field (`{ x, y: _ } = p`, which requires `y` without binding it), and may repeat. Reading `_`, defining it, the shorthand `{ x, _ }`, a statement pattern of only placeholders and `fold _ = …` are positioned errors. Field names are unaffected (`{ _: 1 }`, `r._`);
  - some words are keywords only in one position and ordinary names elsewhere: `fold` and `scan` before `name =`, `assert` at the start of a top-level statement, and `module`, `import` and `export` in module syntax.
- **Numbers in source:**
  - a `.` decimal point: `1500.5`;
  - optional `_` separators: `1_500_000`;
  - exponents: `1e-3`.

  Locale formats like `1 500,5` apply only to **display and reader input**, never to source.
- **Strings** (0.36.0, #593):
  - double quotes: `"Москва"`;
  - a literal is a JSON string: every JSON escape works (`\"`, `\\`, `\n`, `\t`, `\uXXXX` …), and any other escape or a raw control character is the error "invalid JSON escape or control character in string literal";
  - a literal stays on one line, holds at most 4,096 UTF-8 bytes (`MAX_STRING_BYTES`) and can't contain an unpaired surrogate;
  - strings take only `==`, `!=` and `in`. `"a" < "b"` is an error ("a number is needed here; this is a string"), and so is `len("abc")`. `"x" + "y"` is one too, and its message names `join` and `text` ([text from numbers](#text-from-numbers-551-0380)). See [CALC-STRINGS.md](CALC-STRINGS.md).
- **Arrays:** `[1, 2, 3]` (0.23.0, §4.8).

### Local Calc modules (#611, 0.37.0)

A document can declare several libraries, either in one Calc fence or in separate fences.
One module must fit inside a single fence. This example uses illustrative prices.

```calc
module market {
  prices = [100, 120, 150]
  export {prices}
}

module portfolio {
  import market
  last = len(market.prices) - 1
  fn cost(n) n * market.prices[last]
  export {cost}
}

input shares = 2
total = portfolio.cost(shares)
```

In ActiveMD, `::edit[Shares]{input=shares}` updates both `:value[total]` and
`:value[portfolio.cost(shares)]`. The initial result is 300. Moving either library
to an earlier fence preserves the result.

- Declare modules at document scope. Names follow single assignment. The words
  `module`, `import` and `export` remain usable as ordinary identifiers.
- Within a module, list any imports first. Each must name an earlier local module.
  Define values and functions in dependency order. End with one nonempty
  `export {name, otherName}` list of distinct local members. Other members stay
  private to Calc source. The host can still inspect the compiled program.
- Document expressions can use earlier modules directly. A module sees its own
  earlier definitions, explicit imports and built-ins. It cannot capture a document
  input or function. Pass reader values as arguments. If a document function already
  hides an array built-in such as `len`, a module call to that built-in is rejected.
- Public data form a record with the usual field limits and lazy reads. A qualified
  function call such as `portfolio.cost(2)` resolves statically. Functions are never
  record fields. A local variable named `portfolio` hides that qualifier.
- Module members count toward the same document definition limit, along with
  the public data record and its resolved fields. Calls use the usual evaluation budget.
  The parser resolves imports entirely within the document. It performs no I/O.

#### Calculator calls (#611, 0.37.0)

```calc
module investment {
  input principal = 10000
  input rate = 7
  input years = 30
  total = principal * (1 + rate / 100) ^ years
  gain = total - principal
  export {total, gain}
}
input amount = 50000
baseline = investment()
scenario = investment({principal: amount, years: 20})
difference = scenario.gain - baseline.gain
```

A module with inputs becomes a pure calculator. Each call returns an immutable record
of exported values. Omitted fields use their defaults. Override expressions use the
caller's scope. The reader can edit `amount` without changing `baseline`. Module inputs
are parameters and never appear in the host's editable or persisted input state.
In prose, `:value[investment({years: 10}).gain]` uses the same call syntax.

Declare up to 64 inputs. Each default is a literal number (including a negative
number), string, record or homogeneous array. Records and arrays can nest. The
default fixes the exact input type, including every field and array element type.
If any default array is empty, declare the complete shape of that input with
`in`. Use `number`, `string`, `array of` and record fields at any supported depth.

```calc
module book {
  input lots = [] in array of {ticker: string, units: number}
  total = sum(for lot in lots do lot.units)
  export {total}
}
emptyBook = book().total
filledBook = book({lots: [{ticker: "VOO", units: 4}]}).total
```

The two totals are 0 and 4. The shape is checked for the literal default,
`with` bindings and call overrides. An override can always supply an empty
array for an array parameter because the element type is already known.
Only structural types are supported on module parameters. Explicit sizes,
ranges and domains still belong on editable document inputs. Module arrays
use the ordinary computed array limit of 10,000 elements. Nonnumeric defaults
are stored once as private document definitions and share the usual limits.

Call with no arguments or one record expression with statically known fields.

```calc
defaults = {principal: amount, years: 15, rate: 6}
revised = investment(defaults with {rate: 7})
```

A named record, a closed record returned by a function, or a loop row with
known fields also works. Calc rejects duplicate or unknown fields, mismatched
types and open arguments such as `fn quote(r) investment(r)`. Inputs can be
exported explicitly. Use `investment().total` to select a default result.
A module with inputs can import earlier libraries and calculators.

```calc
module portfolio {
  input ticker = "VOO"
  input lots = [{ticker: "VOO", units: 3}, {ticker: "SPY", units: 5}]
  fn count(symbol) sum(for lot in lots if lot.ticker == symbol then lot.units)
  units = count(ticker)
  export {count, units}
}
input holdings = [{ticker: "VOO", units: 4}]
module owned = portfolio with {lots: holdings}
selected = owned.count("VOO")
alternate = portfolio({ticker: "SPY"}).units
```

Hosts can provide local modules from a preselected set of Calc sources and JSON
records through [prepareModules](CALC-REGISTRY.md). Pass the successful snapshot
to `renderActive(markdown, { modules })` or the remark plugin. The renderer embeds
all supplied blocks in the HTML so that `mount` uses the same snapshot. Every
entry must be safe to disclose to every reader. The host controls the registry
and permissions. Top-level source imports, nested modules and assertions inside
modules remain future work.

#### Reactive calculator bindings (#611, 0.37.0)

Continuing the investment example above,

```calc
module plan = investment with {principal: amount, rate: 6}
module longTerm = plan with {years: 30}
baselineGain = plan().gain
shortGain = plan({years: 10}).gain
longGain = longTerm.gain
```

A binding evaluates in the declaring document scope and follows later edits.
A call's explicit fields take precedence over bindings, followed by literal defaults.
Each override lasts one call. Bindings add no editable state. Only fully bound
instances expose output fields directly in this version. An instance belongs to its
document and cannot be imported into a library. Instance bindings may build on
earlier instances. Bind each input to an expression of its declared type, with no duplicate fields.

#### Functions that read module inputs (#611, 0.37.0)

```calc
module savings {
  input principal = 1000
  input rate = 5
  factor = 1 + rate / 100
  fn project(amount) amount * factor
  total = project(principal)
  export {total, project}
}
input currentRate = 6
module plan = savings with {rate: currentRate}
quote = plan.project(2000)
alternate = plan({rate: 4}).total
```

Here `quote` starts at 2120. The function reads only `rate` through `factor`, so
binding `principal` is optional for this function. Every input referenced directly
or through earlier values and functions must be bound for a qualified function call.
Dependencies are determined statically across all branches. The override in
`alternate` is local to that call. Its result starts at 1040.

The compiler passes captured inputs as extra arguments to private functions.
Calls share the normal computation budget and may recompute intermediate values.
An input module must export at least one data value. A calculator call returns only
data. Functions remain available through the static namespace, never on the record
returned by the call.

### 4.2 Definitions and inputs

#### Finite input domains (#566)

`in` followed by a constant array, instead of a range, lists the only values an input can take:

```calc
input h = 10 in [10, 15, 20]
input child_cap = 24 in [0, 10, 12, 22, 24, 32]
filings = [0, 1, 2, 3]
input filing = 1 in filings
input toppings = [] in [5, 10, 20]   // an array input: every member is one of them
```

- **Syntax.** After `input name = default`, `in a..b` is a range and `in expr` without `..` is a domain:
  an array literal, a document array name, or any array expression over earlier constants (`range(1, 5)`,
  `for i in range(1, 4) do i * 5`). Before #566 this form was a parse error ("expected .."), so no existing
  document changes meaning.
- **Range bounds** are numbers: arithmetic, names and `if` are fine (`0..2 * n`), but a comparison, `in`,
  `not in`, `and`, `or` or `not` at the top of a bound is an error ("the range's maximum can't use "==": it would
  be 0 or 1", #425). Before, a continuation line such as `  == 10` under `input x = 0 in 0..10` silently turned
  the range into 0..1.
- **Rules.** A domain value is a number, a string or a record (#596, "String and record inputs" below), not an enum. The list must be constant (proven like an input default:
  "the domain depends on input "x"; input metadata must be a constant"), nonempty, unique ("the domain lists 10
  more than once"; `0` and `-0` are the same value) and hold at most 256 values (`MAX_DOMAIN_VALUES`). The values
  keep their written order. A default outside the domain is a positioned error at the default ("the default 12 is
  not in the domain [10, 15, 20]"); for an array input, at the member. A record domain constrains the whole
  value (`input p = {a: 1} in [{a: 1}, {a: 2}]`, #596). To list the values of one field, put the list inside the
  constraint (`in {a: [1, 2]}`, #578; §4.8, "Lists of allowed values").
- **Program.** `Definition.domain` (and `ArrayInput.domain`) holds the frozen list, and `range` is its hull
  (smallest and largest value), so the interval analysis, the length analysis (CALC-NESTED "Lengths") and
  hosts that read `range` see the domain's min and max: with `input h = 10 in [10, 15, 20]`,
  `range(1881, 2026 - h)` has 126 to 136 elements. The analyses don't use the list itself yet.
- **Values.** `checkInputValue`, `session.set`, `apply`, `evaluate` overrides and `canonicalArrayInputs`
  accept only listed values ("choose one of [10, 15, 20]"; for an array input, "choose values from …"). A
  non-member is skipped like any other invalid value: the current value stays, and a restored snapshot
  (`initialInputs`, the Playground's saved state) keeps the default. `checkApply` rejects a constant field outside
  the domain at render (`{h: 12}`: `"h" takes one of [10, 15, 20], not 12`), as it does one outside a range, a
  length or a string domain (#563); a live field is checked when the action runs. A numeric domain keeps the values numbers, so the numeric snapshot format doesn't change.
- **Controls** (ActiveMD). A `:::radio` or `:::select` option outside the domain is an error at that option (#872); a
  domain value that no option offers is a warning ("radio offers no option for [15] in the calc domain of h;
  readers can't choose it here"). The same holds for a numeric `:checkbox` (which offers 0 and 1) and, member by
  member, for checkbox groups and multiple selects on an array input. `:edit`, `:slider` and `:input` on a domain
  input are errors for now, since they offer values between the listed ones. A quiz seed input can't have a domain
  yet.

#### Constant assertions (#553)

`assert expr`, or `assert expr, "message"`, states a fact about constants, checked during analysis:

```calc
cpi = range(1913, 2026)
brackets = [{ lo: 0, hi: 10 }, { lo: 10, hi: 40 }, { lo: 40, hi: 100 }]
assert len(cpi) == 2026 - 1913 + 1
assert sum(for i in range(1, len(brackets) - 1) do brackets[i].lo != brackets[i - 1].hi) == 0
```

- **Syntax.** `assert` is a keyword only at the start of a top-level statement and not before `=`, as `fold` and
  `scan` are only before `name =`; elsewhere it is an ordinary name (`assert = 5`, `fn f(assert) …`). It reads only
  names defined above it.
- **Message (#595).** `assert expr, "message"` gives a failure its own text. The message is one string literal after
  the comma, on the same line or the next: nonempty, at most 300 characters (`MAX_ASSERT_MESSAGE`), never a name or an
  expression; anything else is a positioned error. A comma inside a call, an array or a record belongs to the
  expression. A failure says "assertion failed: one CPI value per year (the left side is 113, the right side is 114)":
  the message, then the usual detail (both sides, or the error value) in parentheses, at the usual position. The other
  diagnostics of an assertion don't change. The message is plain text: control characters and bidirectional controls
  are written as escapes, and a host that shows diagnostics escapes them like any other text.
- **Semantics.** The expression must fold to a constant. Nonzero passes and says nothing. Zero is a positioned error
  at the expression ("assertion failed", with "(the left side is 113, the right side is 114)" for a comparison of
  two constants); an error value is "assertion failed: division by zero", and an index outside its array uses the
  length analysis's wording ("assertion failed: xs[5] is always outside xs: the index is 5, and xs has 3 elements
  (indexes 0 to 2)"). An expression that reads a live value is "assert needs a constant expression; this one
  depends on input "x"". A property of an input that the interval analysis proves for every value in its range
  (`input x = 1 in 0..10` and `assert x >= 0`) folds to 1 and passes; `assert x > 0` is not constant.
- **Budget.** Each assertion has its own step budget (`maxSteps`), apart from the document's. When it runs out the
  assertion is a warning, "the assertion could not be checked within calc limits", and the document still renders.
- **Never evaluated for readers.** An assertion defines no name and isn't a definition, so sessions never evaluate it.
  `Program.assertions` lists the statements' spans, messages included; ActiveMD blanks them in the source it ships to the runtime
  (`data-active-calc`), keeping lines and columns. Assertions are not assumptions: they never narrow a range,
  a length or a type for later code.
- **Later.** Assertions over inputs (an error only when one fails for every input) and fixtures with private
  example cases belong to the CLI (#537).

#### Record inputs (#580, #578)

A record literal declares a single immutable input. Fields can hold finite
numbers, strings (0.36.0), nested records and arrays. The default fixes the shape, including
the set of field names. An explicit constraint can supply missing element
information for empty arrays. Record fields count toward the definition
budget. Use a record constraint to bound individual fields.

````markdown
```calc
input point = {x: 1, y: 2}
distance = sqrt(point.x^2 + point.y^2)
```

::button[Swap coordinates]{apply="{point: {x: point.y, y: point.x}}"}
````

Use `{point: point with {x: 10}}` to preserve the other fields. A record write
replaces the whole value. The key set must match at every level, in any order.
The session validates the complete value and publishes changed leaves and the
input name together. Hosts can read `point.x` but only write `point`.
Use `session.allInputValues()` for deeply frozen snapshots and
`mount(root, {initialInputs})` to restore them. Numeric-only quiz snapshots
cannot carry record inputs, so quiz expressions that read one are rejected.

#### Original proposals for typed inputs

Status: proposal. None of the syntax below parses today: a type after the name is the error `expected "="`, and
every input needs a default. Choices from a list are finite domains (`input city = "Казань" in ["Казань",
"Москва"]`, #566, #596), and functions are `fn cost(n) n * 1500` (§4.6).

```calc
input people: int = 2 in 1..10      // type, default, range
input rate: number = 5.5 in 0..100  // percent
input weight: number                // no default: none until the reader enters it
input city: text = "Казань" in ["Казань", "Москва", "Сочи"]   // a choice
input agree: bool = false

rooms = ceil(people / 2)
stay = 5200 * 3 * rooms
cost(n) = n * 1500                  // a function
```

- **Input types:**
  - `number`;
  - `int`;
  - `bool`;
  - `text`;
  - `text in [...]`, a choice from a list.

  Ranges are `a..b`, with both ends included.
- **The default must satisfy the type and range,** or the model has an error.

### 4.3 Values and their three states

The implemented types are numbers, strings (0.36.0, [CALC-STRINGS.md](CALC-STRINGS.md)), records (0.21.0–0.22.0, [CALC-RECORDS.md](CALC-RECORDS.md)) and arrays (0.23.0, §4.8). Records can hold numbers, strings, arrays and other records, and arrays can hold any one of these element types ([CALC-NESTED.md](CALC-NESTED.md)). Conditions are numbers (0 is false). `:value` and `{{…}}` show a number or a string; a record shows through its fields, and an array through a generated table or chart. A separate `bool` type is a proposal.

Every name evaluates to exactly one state:

| State | When | Spreads | Display |
|---|---|---|---|
| **value** | It computed normally | — | Formatted value |
| **missing** (0.38.0, #547) | `none`, or a number computed from one | Yes, unless handled with `x ?? d` or `isNone(x)` | A dash, `—` |
| **error** | Division by zero, a bad argument, a type mismatch, a limit exceeded, a value out of range | Yes, as "depends on an error in `name`" | An inline message, with the source position in the author's view |

Missing is not an error: a mean of no data is a normal state. An input without a value, for a form that hasn't been filled in yet, is a proposal (§4.2).

#### Missing numbers (#547, 0.38.0)

```calc
fn avg(xs) if len(xs) == 0 then none else mean(xs)
input n = 0 in 0..5
m = avg(range(1, n))              // none while n is 0
diff = m - 10                     // none too
shown = diff ?? 0                 // the author's own fallback
known = not isNone(diff)          // 1 or 0
```

An empty sample and a mean of zero are different facts. `none` keeps them apart without an invented 0.

**Values.** `none` is a number that is missing. Only a number can be missing: `none` as a branch beside a string, a record or
an array is an error at that branch ("none stands for a missing number, so it can't take the place of a string").
Records can hold a missing number in a field, arrays in an element, and a `for` body or a `fold`/`scan` state can be one.

- `a ?? b` is `a`, or `b` when `a` is missing. `b` is evaluated only then. `a ?? b ?? c` reads from the left.
- `??` next to another operator needs parentheses: `a ?? 0 + 10` and `x > y ?? 0` are errors at the second operator
  (""??" next to "+" needs parentheses: write (a ?? b) + c or a ?? (b + c)"). Other languages read the first as
  `a ?? (0 + 10)` and most authors as `(a ?? 0) + 10`. A minus sign on one operand is fine: `-a ?? -1`.
- `isNone(x)` is 1 when `x` is missing, otherwise 0. Like `sum` and `len`, it is a function name only in a call, and
  a document's own value or function named `isNone` keeps working.
- Arithmetic, a minus sign and the numeric built-ins (`round`, `sqrt`, `min(a, b)`, `rand` …) give a missing number when an
  operand or argument is missing. That includes `x * 0` and `round(x, 99)`.

**Errors stay errors.** `mean([])`, a division by zero and an index outside its array never become `none`. Every operand
is evaluated, so `none + 1 / 0` is the division's error, and `(1 / 0) ?? 3` and `isNone(1 / 0)` are errors too. A
division by zero is an error even when what it divides is missing.

**Decisions refuse a missing number.** Each of these is an error at the expression, found when the page renders,
if the number there *can* be missing:

- a condition of `if` or of a `for` filter, and the operands of `and`, `or` and `not`;
- both sides of every comparison and of `in`, including records and arrays that can hold a missing number. A
  comparison with `none` itself points to `isNone`;
- an index, and the ends of `range`;
- the number of `text`: text is never missing, so write `if isNone(x) then "no data" else text(x, "int")`;
- the elements of `sum`, `mean`, `all`, `any`, `min` or `max` of an array. The message suggests the filter
  `for x in xs if not isNone(x) then x`. `len` counts missing elements;
- an `assert`, an input's default, range and domain, and the default, binding or argument of a module's input;
- a field that an action writes. At run time a missing value also refuses the whole action.

The message says what can be missing, why, and what to write: `"total" can be missing because "x" can be missing,
and ">" can't compare a missing number; use total ?? 0, or test isNone(total) first`.

**What "can be missing" means.** A pass over the source, before simplification (`packages/calc/src/missing-analysis.ts`), follows
every value: a number is present or can be missing, a record says it for each field and an array for its elements.
It never decides a condition, even a constant one, so `x = if 1 then 5 else none` can be missing. This makes the
answer the same whatever the simplifier folds.

- *Tests narrow.* In `if isNone(x) then A else B`, `x` is present in `B`; with `not isNone(x)`, in `A`. The same goes
  for the right side of `and` and `or`, later branches of the same `if`, and `for` filters. `x` can be a
  name, a parameter, a loop element, or a field read from one (`r.a.b`). An element read by index, and the result of a test
  kept in another name, don't narrow: name the value first, then test that name.
- *Functions* are analysed once with every argument present, which reports the problems of the body itself, and again for
  each other combination of arguments they are called with. A problem that an argument causes is reported at the
  call: `in big(…): "v" can be missing, and ">" can't compare a missing number; …`.
- *Loops* are followed until the state can't become missing in one more place.
- *Limits:* 500,000 steps for the document and 100,000 for one expression on the page. Past the limit there is one error,
  and every number the pass has not reached counts as one that can be missing. A document that never
  mentions `none` skips the pass.

**Hosts.** `session.get` and `evaluate` give `{ kind: 'none' }`. In an array or record result a missing number is `null`
(`ResultArray`, `ResultRecord`). `InputValue`, snapshots and defaults never hold `null`, and `session.set` refuses it.
`compile`, `compileDisplay` and `compileRows` report an expression that can be missing as an error, unless the host
passes `{ missing: true }` and then handles `{ kind: 'none' }`. For `compileRows` the option can also be a count: only
that many of the first cells may be missing. `Program.optional` lists the names that can
be, or can hold, a missing number.

**On the page.** Every place that shows a number shows a missing one as an em dash, `—` (`MISSING_TEXT`). The dash is the
text for assistive technology too; some screen readers skip a lone dash, so authors should also say in words what is missing.
It ignores `format`, `prefix` and `suffix`, has no `good` or `bad` tone, and gives no
diagnostic. The render and the runtime use the same code for it, so a value goes from a dash to a number and back as inputs
change.

- `:value[x]`, a cell of a generated table, and `{{x}}` in the live labels of charts, generated bars and flowcharts: `—`.
- `{{x}}` in math: `\text{—}` as one group, so `-{{x}}`, `x^{{n}}` and a fraction stay valid TeX.
- A line chart leaves a gap at the row, with `—` in the data table and no ⚠. A missing `x` is labeled `—`; its row keeps
  its place.
- A pie leaves the slice out. The other slices make up the whole, and the legend entry reads `—`, with `labels=none` too.
- A bar has no drawing and reads `—`. With `labels=none` the dash stays visible, since an empty row would look like 0.
- A segment of a stacked bar is not drawn and reads `Growth —`. The bar's total is `—` too: in Calc, a sum with a missing
  part is missing. With `stack=percent`, the shares are of the segments that are there.
- When everything is missing, bars keep their rows of dashes, as they do when every bar is 0. A pie says "Nothing to show: no slice has
  a value." ("every slice is 0 or missing" for a mix), and a line chart "Nothing to show: no series has a value."
- An error beside a missing number is handled as before: it stops a pie or a bar chart and is shown in its place in a line chart.

What decides on a number, or needs a position for it, still refuses one at render: `:::when`, `show=`, `good=`,
`bad=`, `disabled=`, `active=`, `until=`, `sortBy=`, constant attributes such as `limit=`, `min=` and `max=`, actions, quiz answers and
conditions, constant labels, meters, grids, number lines and shapes.
A quiz question can show a missing number like any other text.

**Left out for now:** missing strings and records, optional record fields, and an input without a value.

### 4.4 Operators, from lowest to highest precedence

| Precedence | Operators |
|---|---|
| 1 | `or` |
| 2 | `and` |
| 3 | `not` |
| 4 | `==` `!=` `<` `<=` `>` `>=` `in` `not in` |
| 5 | `with`, `with new` (record derive; the right side is parsed at level 6) |
| 6 | `+` `-` |
| 7 | `*` `/` `%` |
| 8 | unary `-` and `+` |
| 9 | `^` (right-associative) |
| 10 | call `f(x)`, index `a[i]`, field access `r.f` (a `.` directly after a name, `)`, `]` or `}`) |
| no level | `a ?? b` (§4.3, 0.38.0): next to an operator of levels 1 to 9 it needs parentheses, except for a sign on an operand |

- `×` and `÷` are accepted as `*` and `/`.
- `b with { a: 2 } == c` compares the derived record: `with` binds tighter than comparisons and looser than `+`.
- `if … then … else` and `for … do` are prefix forms; their last part extends to the end of the expression (§0.2).
- Comparisons can't be chained. `in` and `not in` are comparisons too, so they are non-associative:
  `a in xs in ys` and `a == b in xs` are errors; write parentheses or `and`.
- **Membership (0.27.0, #423):** `e in xs` is 1 when some element `x` of the array `xs` has `x == e`, otherwise 0;
  `e not in xs` is `not (e in xs)`. `e in []` is 0. It is defined entirely by `==`:
  - *Run time:* the same comparison as `==`, element by element (`-0 in [0]` is 1; records compare structurally, and arrays
    by length, then element by element, since 0.28.0). The left side is evaluated first, then the array; each element compared
    costs a step (plus the field comparisons for records), and the first match ends the comparisons. The
    whole array is built before any comparison, so an error in the left side or anywhere in the array
    is the result even when an earlier element matches (`1 in [1, [1, 2][5]]` is the index error).
  - *Typing:* the right side must be an array ("in needs an array on the right", at the right side). If its own
    expression already has a diagnostic, that original positioned error is kept without a cascading membership
    type error (#425). The
    left side is typed as one side of `==` against an element. Where the two types can never be equal
    (a record or an array against an array of numbers; a record of another shape than an array's records,
    0.28.0) it is a positioned error at the `in`: `"in" compares a record { a } with an array of numbers;
    the types can never be equal`. Inside functions the message also lists known concrete record fields,
    or the fields an open parameter is already required to have (#425). It is never a silent 0 at run time.
  - *Typing, like a generic function:* `==` and `!=` type as `fn <T> equal(a: T, b: T)` and `in` as
    `fn <T> contains(e: T, xs: [T])`, with `T` inferred, never written. A pair whose types differ is a
    positioned error before anything runs: `1 == { x: 1 }`, `{ x: 1 } == { y: 1 }`, `{ a: 1 } in [1]`.
    A user function built on them is generic the same way and is checked at each call:
    `fn same(a, b) a == b` accepts `same(1, 2)` and `same({ x: 1 }, { x: 2 })` but rejects
    `same(1, { x: 1 })` at the call; in `fn has(x, ys) x in ys`, `x` takes the element type of `ys`
    (a number today), so `has({ a: 1 }, [1])` is an error at the call.
  - *Parsing:* after `input x = …`, a top-level `in` still starts the range (`input x = 5 in 0..10`,
    `input extras = [10] in 0..100`) or, without `..`, a finite domain (`input x = 5 in [1, 5]`, #566); inside brackets it is membership again (`input b = (2 in [1, 2]) in 0..1`).
    Between `if` and `then`, it also means membership: `input b = if 2 in [1, 2] then 1 else 0 in 0..1` (#425).
    After `for`, `in` still follows the loop's name. `not in` keeps its two words on one line; a line starting with
    `in` or `not in` continues the expression above, like any other binary operator. Outside parentheses
    (where newlines are whitespace), splitting the two words reports one positioned `write "not in" on one line`
    error and parsing resumes after the malformed statement (#425).

### 4.5 Numeric conditionals (0.2; later typed conditions remain proposed)

Only the chosen branch is evaluated:

```calc
fee = if(total > 10000, 0, 300)
sign = if(x < 0, -1, x > 0, 1, 0)
```

### 4.6 Functions with clauses (v2)

Status: proposal for clauses. User functions are implemented (0.20.0) as `fn name(params) { … }` with a Calc block as the body (any expression since #356): see [CALC-FUNCTIONS.md](CALC-FUNCTIONS.md) (#275). They replace the `cost(n) = …` sketch in §4.2; clause-style matching could come back later as `match` inside a body.

```calc
f(0, 0) = 1
f(1, n) = n
f(m, n) = m + n      // tried top to bottom; the first clause that matches wins
```

- **Patterns:**
  - number or text literals;
  - a parameter name;
  - `_`, which matches anything.
- **Guards** are not in v2: use `cond` in the body.
- **No clause matches:** that's an error.
- **Clauses must be consecutive.** The same name appearing again later is "defined twice".

### 4.7 Recursion (v3, optional)

Status: proposal (it needs §4.6 functions first).

User functions ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), 0.20.0) keep recursion out: a function calls only functions defined above it, so the call graph has no cycles. Options for adding it, measured against the code and real documents, are in [CALC-RECURSION.md](CALC-RECURSION.md).

A function may call itself only within its own clauses. Calls would be limited by a depth budget and `maxSteps` (§4.10). Today `maxDepth` (default 200) bounds expression nesting in the parser, evaluation nesting is capped at 5 × `maxDepth` (`Budget` in `budget.ts`), and a function, or an expression calling one, that would nest more than 1000 levels through the functions it calls is an error at its definition (`MAX_NESTING` in `expr-nesting.ts`). Most documents should not need recursion: arrays with `for`, `fold … for` and `scan … for` cover loops ([CALC-LOOPS.md](CALC-LOOPS.md)).

### 4.8 Lists (v2)

**Implemented in 0.23.0 (#376): arrays of numbers.** `[a, b, c]` (and `[]`, the empty array, since #388), `range(a, b)` (whole numbers, inclusive, empty when `b < a`), `for x in A do E` and `for x in A if C then E` (a body that ends in an `if` without `else` leaves the element out, and `do` may be omitted before `{`, `if` or `for`; #396, 0.25.0), and `sum`, `len`, `mean`, and `min`/`max` of one array (`all` and `any` since 0.39.0, #699). Arrays can be document names, block locals and `if` results; a whole array where a number is needed is a positioned error. At most 10,000 elements (§4.10). Evaluation is strict and charges steps per element. Since #406 (0.26.0): `xs[i]` from 0, arrays as function parameters, results and bodies, and `session.get` returning `{ kind: 'array', items }`. Since #507 (0.28.0): arrays of records of one shape, `rows[i].f`, `for r in rows`, inferred element types in functions, and `==`/`!=`/`in` on arrays (lengths first, then each element). Records holding arrays and arrays of arrays since 0.31.0 (CALC-NESTED milestones 4b, 4c). Since 0.35.0, the length analysis (CALC-NESTED "What is built") bounds the length of every array, folds `len(xs)` of a known length, and checks `xs[i]` before anything runs: an index outside every possible length is an error ("xs[3] is always outside xs: the index is 3, and xs has 3 elements (indexes 0 to 2)"), or a warning under a condition (#663, 0.38.0), one outside for some inputs a warning ("xs[i] can be outside xs: the index is 0 to 10, and xs has 3 elements (indexes 0 to 2)"); evaluation is unchanged. Likewise `mean`, `min` and `max` of an array that can be empty warn ("xs can be empty; mean needs at least one element (guard it: …)"), except under a condition or in a loop body (#547, 0.38.0). Not yet: displaying an array. Details in [CALC-ARRAYS.md](CALC-ARRAYS.md), "Phase 1" and "Phase 2a", and [CALC-NESTED.md](CALC-NESTED.md).

```calc
prices = [12, 30, 7.5]
total = sum(prices)                         // 49.5
big = for p in prices if p > 10 then p * 2  // [24, 60]
months = range(1, 12)
m = [[1, 2], [3, 4]]                        // a matrix is an array of arrays (0.31.0)
```

The heading's "v2" is the original plan's label; arrays shipped in 0.23.0–0.31.0. Arrays of strings came in 0.36.0.

Status: proposal (original sketch, superseded below).

```calc
balance = scan(months, 0, (b, m) => b * (1 + rate / 100) + monthly)   // a running value
total = last(balance)
```

In this sketch, lambdas `(a, b) => expr` existed only as arguments to built-in functions and could not be stored in a name. No lambdas exist today.

**Superseded for accumulation (#451):** fold and scan are syntax instead of built-ins that take a lambda:
`balance = scan b = 0 for m in months do b * (1 + rate / 100) + monthly`. See [CALC-LOOPS.md](CALC-LOOPS.md).

Before lists, a schedule (every year of a recurrence, in a table or a chart) is a **generated control** (#365, see
"Generated rows" in §6): `from`, `next` and `until` on `:::table` and `:::bars` make the rows from a record and a step
function, with no list value in calc. Now that arrays exist, a table also takes `rows=` (#517), an array computed in calc
such as a `scan`, after an optional `from`, and so do generated bar and line charts (0.32.0).

How arrays of mixed types, and lambdas applied to each element, can be type-checked without annotations is researched in [CALC-ARRAYS.md](CALC-ARRAYS.md) (#108).

Arrays of records, arrays of arrays and records holding arrays, with one element type per array, are designed in [CALC-NESTED.md](CALC-NESTED.md) (#492); milestone 1, arrays of records, is implemented in 0.28.0 (#507), milestone 2, record state for `fold`/`scan`, in 0.29.0 (#482), and milestone 3, tables from computed rows (`rows=`), in 0.30.0 (#517), extended to generated charts (0.32.0); steps 4a, `fold`/`scan` over arrays of records, 4b, records holding arrays, and 4c, arrays of arrays, are implemented in 0.31.0, so milestone 4 is complete.

#### Structured input constraints (#578, 0.36.0)

Declare an ordered array of values with the same structural type. Each
`array` can specify its own length. Each element can be a number, a record,
or another array. Examples below use synthetic data.

```calc
input prices = [10, 15] in array[2] of 0..
input weights = [[60,40], [80,20]] in array[..10] of array[2] of 0..100
input portfolio = [] in array[0..30] of {
    fund: 1..100,
    shares: 0..,
    price: 0..,
    fee: 0..100
}
input plan = {cash: 100, amounts: []} in {cash: 0.., amounts: array[..12] of number}
value = sum(for lot in portfolio do lot.price * lot.shares)
```

| Declaration | Allowed lengths |
| --- | --- |
| `array of number` | Zero through the per-array limit |
| `array[2] of number` | Exactly two |
| `array[0..10] of number` or `array[..10] of number` | Zero through ten |
| `array[1..] of number` | At least one, subject to the cap |
| `array[0] of number` | Only the empty array |

Sizes are inclusive nonnegative integers. Numeric value bounds may be
fractional. Within a structured constraint, `number` leaves the numeric
value unrestricted, `0..` sets a lower bound and `..100` sets an upper
bound. Bare numeric inputs keep the existing range grammar. A shape
constraint must name all fields. Reordering fields does not change the shape.

**Lists of allowed values (#578, 0.38.0).** Where a constraint has a number or a
string, it can have a list instead: in a record field, at any depth, or as the element of an array.

```calc
tickers = ["VTI", "BND"]
input rows = [] in array[..30] of {ticker: tickers, shares: 0.., years: [5, 10, 15]}
input tags = ["core"] in array[..2] of ["core", "tax", "cash"]
```

- **Rules.** The list is a finite domain (§4.2) of numbers or of strings: an array literal, the name of a
  constant array or another constant array expression, with 1 to 256 unique values, compared exactly. The same
  problems are reported at the list, look-alike strings (NFC) included. Records can't be listed there. A name
  must be defined above; `number`, `string` and `array` keep their meaning in a constraint whatever the
  document defines.
- **A leaf, not an array.** `{tags: ["core", "tax"]}` lets `tags` be one of two strings. For an array of them write
  `{tags: array of ["core", "tax"]}`.
- **Not a type.** The list belongs to the input. A field with a list is a plain string or number in functions,
  comparisons and actions.
- **Checks.** The default is checked at analysis, at the leaf, and every later value as a whole on every write path:
  `"rows[2].ticker" is outside its string domain`, `"rows[0].years" takes one of [5, 10, 15]`. `checkApply` rejects a
  constant field outside a list at render.
- **Program.** The leaf of `constraint` has `values`, a `ReadonlySet` in written order. The `range` of a numeric leaf
  is its smallest and largest value, which is what the analyses read.
- **Limits.** The lists of one input hold at most 1,024 values together (`MAX_CONSTRAINT_VALUES`); a named list counts at each use.
  Reading named lists also takes steps from the budget shared by the document's input metadata (§4.10); a written
  list of plain strings or numbers takes none. A value is looked up in a set, so checking an input doesn't slow down with the length of a list.
- **Module inputs** have shapes only, without sizes, ranges or lists.

An unannotated empty input `input xs = []` retains the numeric default.
An empty portfolio above has a record element type even after the last
position is removed. The length analysis reads the declared size rather
than treating the default count as permanent. This supplies bounds for index
checks and `lengthOf`. The constant folder can prove
`assert len(prices) == 2` and `assert len(portfolio) <= 30`. A test that
depends on the actual count still needs a live expression. Type-compatible inputs
with different sizes can be passed to the same function.

Host writes and actions validate the entire replacement. An invalid field
or length rejects the whole action, including writes to other inputs.
`MAX_ARRAY_INPUT_LENGTH` applies to each array. All slots, including
slots in arrays inside records, count toward `MAX_ARRAY_INPUT_TOTAL`.
On restore, validate the final combined state before applying shrinking
and then growing entries. Only flat number or string arrays can bind to checkbox
groups or multiple selects. Use computed rows and buttons for other shapes.

#### Actions and generated views (#591, 0.36.0)

A guard belongs to the control that owns the action. Validate the pair
`require` (numeric expression) and `message` (literal text) at render.
Evaluate the guard on the same snapshot and budget as the action, with
the same access to `event.value` on edits. Zero stops before evaluating
the patch. Report the author's message separately from Calc failures.
A passing guard leaves every existing shape, range and total-size check
in place. No control writes before the entire transaction succeeds.

A generated table first chooses its rows using its normal limits, stop
condition and sampling. Evaluate one numeric key for each displayed row
when `sortBy` is present, charging one additional cell per row against
the 4,000-cell budget. Stable sorting preserves ties in either direction.
A key evaluation failure leaves the original display order and reports
the failure. Source rows, recurrence and input order are unchanged.
See [worked syntax](CONTROLS.md#structured-data-and-actions-0360).

#### Array inputs (#86, phase 1)

An input whose default is an array literal is an **array input**. Phase 1 covered arrays of numbers. Since 0.36.0
the members can also be strings, records or arrays, and an array input takes a finite domain `in [...]` or a
structural constraint `in array[N] of …` (#578, #596; see "Structured input constraints" above). Its value is an ordered
sequence. For example, `input funds = [2, 1, 2]` and `input shares = [7, 10, 4]` keep each fund
paired with its quantity by index. Before #579 all array inputs used checkbox semantics.
Only checkbox groups and multiple selects now request those semantics (#86).

```calc
input extras = [10] in 0..100   // default: insurance selected; every member within 0..100
input picked = []               // the empty set is a real empty array, not "missing"
count = len(extras)
cost = sum(extras)
insured = 10 in extras                      // membership: 1 or 0 (§4.4, #423)
```

- **Syntax.** `input name = [c1, c2, …]`, optionally followed by `in a..b`, a domain `in [...]` or a structural
  constraint. The rest of this item describes the phase 1 numeric form. It is the smallest change to
  `input x = 5 in 0..10`: the array literal says the type, and the same `in a..b` bounds every member, so a
  pure session (no controls) still validates values against the model. Each member is a constant, proven like a
  scalar default (literals, or expressions over earlier constants). A default written another way, such as
  `range(1, 3)`, is an error that asks for a list of constants.
- **Values.** Preserve duplicates and order, represent `-0` as `0`, and freeze the private copy.
  Range checks and size limits include every occurrence. The host may pass per-input bindings
  to `parse` for a control that needs a canonical order. ActiveMD binds a selection rule before
  evaluating defaults if a checkbox group or multiple select names the input. It sorts ascending,
  rejects repeated members (including `[0, -0]`), and reports invalid defaults at the repeated member.
  The same rule applies to direct writes, restores, action sources and destinations. The renderer
  records selection names in `data-active-selections` so a pruned control cannot change the ordering
  between server render and mount.
- **Domain.** Phase 1 kept the same split as radio and select (§6, #85/#87): the model's range bounds members; the
  options of the controls bound to the input are the domain of a mounted session. Since #566 a finite domain
  (`input extras = [] in [10, 20, 30]`) constrains every member in Calc itself (§4.2).
- **Limits.** At most 256 members per array input (`MAX_ARRAY_INPUT_LENGTH`), and at most 2,000 members in all the
  array inputs of a document together (`MAX_ARRAY_INPUT_TOTAL`), both for declared defaults and for values set
  later, so the number of inputs can't multiply the per-input cap. A snapshot of several inputs (`evaluate`
  overrides, `initialInputs`) is checked as a whole by `canonicalStructuredInputs`: the cap applies to its final
  state, so one selection may grow while another shrinks. If the final state is over the cap, growing entries
  are left out from the last declared until it fits. The runtime then applies shrinking selections first.
- **Formulas.** An array input is read like any document array: `len`, `sum`, `mean`, `min`, `max`, a `for` source
  or an `if` branch, and a whole array where a number is needed is a positioned error. Membership is `v in extras`
  (§4.4, #423). The older idiom `sum(for x in extras do x == v)` counts all occurrences, possibly
  more than one on an unbound input. Equality compares the entire sequence in order.
- **Program.** `Program.arrayInputs` lists them (name, canonical default, optional range, span). Each is in `names`
  with kind `'array'` and index -1, and in `arrays`, as a read of the input. It is never in `inputs` or
  `definitions`, so code that walks numeric inputs is unchanged. Readers depend on the input's name: a change
  recomputes only them, and the change set includes the input's name.
- **Sessions.** `set(name, value)` takes a number or, for an array input, an array; a value of the other type is
  rejected. Reordering a sequence notifies readers. Reordering a selection alone has no effect. `reset()` restores
  every input, array inputs included, as one change. `get(name)` returns its frozen `{ kind: 'array', items }` result, as for
  other arrays (phase 2a, #406). Only `Array.isArray`, `length` and indexing are used on a host value, and the length is checked
  before any member is read.
- **Broken declarations.** An input default known to be an array retains kind `array` in
  `Program.names` even when rejected, with index `-1`. It stays absent from `Program.arrayInputs`;
  readers retain the dependency error.
- **Host contract.** `inputValues()` exposes numeric inputs only, preserving existing scalar snapshots.
  `allInputValues(): ReadonlyMap<string, InputValue>` returns numeric inputs first, string inputs next, then
  frozen arrays, and deeply frozen records last. Each group retains declaration order.
  `InputValue` is `string | number | InputArray | InputRecord` (`InputArray` is `HostArray`).
  `mount(…, { initialInputs })` accepts either map. Unknown names and invalid entries retain the
  corresponding defaults. A malformed record is skipped as a whole. Other valid entries are restored.
  Hosts persisting only numeric snapshots need a versioned format to share arrays and records (#559).

  `inputValues()` therefore **drops array inputs without saying so**. That deviates from
  [CHECKBOX-COLLECTIONS.md](CHECKBOX-COLLECTIONS.md), which recommends that typed programs fail clearly on a
  legacy path. It is accepted for now because no host loses data it could keep before: a document only has array
  inputs once its author writes one, hosts pin an ActiveMD version and opt in when they upgrade, and typed
  persistence and sharing require host support. The Playground uses the typed snapshot below. A host checklist:

  1. Before persisting or sharing reader values through `inputValues()`, check `program.arrayInputs?.length`
     (or compare with `allInputValues()`). When a document has array inputs, don't claim its state is saved or
     shared: say those choices are not kept, or don't offer the action for it.
  2. Decide whether values differ from their defaults (to show a Reset button, an "edited" mark or a
     dirty flag) from `allInputValues()`, not `inputValues()`. Otherwise a change made only with checkboxes
     looks like no change, and the Reset button stays hidden.
  3. Restore with `initialInputs` from either map. A numeric map from before an input became an array is safe:
     that entry is skipped.
- **Session implementers.** `allInputValues()` is required on the exported `Session` type (#412).
  `createSession()` and the session returned by runtime `mount()` already provide it. Custom implementations
  and structural test doubles must add it; numeric-only mocks may return a fresh map of their current numeric
  inputs, but an array-capable implementation must include its array inputs too. See the
  [package compatibility note](../packages/calc/README.md#session-compatibility-for-hosts-and-mocks).
- **Quizzes.** A quiz snapshot holds numeric inputs only. A quiz answer or condition that reads an array, record or string input is a
  positioned render error. A question’s `:::when` conditions, `:value` expressions (including `good=`/`bad=` tone conditions) and math
  placeholders, plus explicit pie-slice/bar/segment `value=` and `show=` expressions, that read an array input
  are also positioned render errors, including through derived names and inside hidden branches. Number-line
  point `value=` and range `from=`/`to=` expressions, meter `value=`, grid `filled=`, and live
  triangle/rectangle/circle arguments, flow-node/edge `active=` expressions and line-series `show=`
  expressions use the same check. Flow-label `{{…}}` placeholders also use
  it, with escaped placeholders and literal nested syntax treated as in the flow renderer. `{{…}}` labels
  in explicit pie/bar charts, all pie/bar/line titles and line-series labels are checked too, including text around inline `:value` spans. Only
  valid inline values participate; other child markup remains literal, matching the renderer. Generated bar-template
  placeholders are checked with local `row` scope; nested math/directive syntax stays literal. Generated
  table headers, segment labels and constant table/number-line/flow titles retain their constant-label diagnostics;
  inactive child bindings are not quiz display reads. Constant point/range, meter/grid and shape labels follow
  the same rule after their live attributes are checked. Numeric edit/slider labels and radio/select titles/options
  also keep constant-label semantics, including inactive nested bindings. Generated table/bar/line `from`, `next` and `until`
  expressions, table-column values, bar/segment `value=`/`show=` and line-series values/`x=` use the same dependency check with their local `row` scope.
  A chain dependency is reported once at the container; otherwise array-dependent cells are reported at their column/bar/segment/series (`x=` at its line container). The runtime leaves any group whose questions read
  array inputs inert.
- **Controls.** Numeric controls (`:edit`, `:slider`, `:input`, radio, single select) bound to an array input are
  positioned errors; use a multiple select (#566) or a checkbox group (§6, "Checkbox groups").

### 4.9 Built-in functions

**Implemented** (`BUILTINS` and `ARRAY_FUNCTIONS` in `packages/calc/src/builtins.ts`). Arguments are numbers unless the
table says otherwise.

| Function | Arguments | Notes |
|---|---|---|
| `round(x)`, `round(x, digits)` | 1–2 | `digits` is a whole number from 0 to 15 |
| `floor`, `ceil`, `abs`, `sqrt` | 1 | `sqrt` of a negative number is an error |
| `min(...)`, `max(...)` | 1 or more numbers, or one array | |
| `ln`, `exp` | 1 | 0.3 |
| `log(x)`, `log(x, base)` | 1–2 | base 10 by default; 0.3 |
| `sin`, `cos`, `tan`, `asin`, `acos`, `atan` | 1 | radians; 0.3 |
| `atan2(y, x)` | 2 | 0.3 |
| `deg(radians)`, `rad(degrees)` | 1 | 0.3 |
| `even`, `odd` | 1 | test the nearest integer (§0.2) |
| `if(c1, a, c2, b, …, otherwise)` | odd, at least 3 | lazy; also `if c then a else b` (§0.2) |
| `rand(seed[, draw])`, `randInt(seed, min, max[, draw])` | 1–2, 3–4 | seeded and deterministic (§4.11) |
| `isNone(x)` | 1 | 1 when `x` is a missing number, otherwise 0 (§4.3, 0.38.0) |
| `text(x, format)` | 2 | the number as text; the format is a string literal ([text from numbers](#text-from-numbers-551-0380), 0.38.0) |
| `join(a, b, …)` | 2–8 strings | one string (0.38.0) |
| `sum(xs)`, `len(xs)`, `mean(xs)` | 1 array | 0.23.0; `len` takes only an array, not a string |
| `all(xs)`, `any(xs)` | 1 array of numbers | 1 or 0: every, or at least one, element is not 0; `all([])` is 1, `any([])` is 0 (#699, 0.39.0) |
| `range(a, b)` | 2 | whole numbers from `a` to `b`, inclusive (0.23.0) |

`pi` and `e` are constants (below). `sum`, `len`, `mean`, `all`, `any`, `range`, `isNone`, `text` and `join` are function names only in a call, so a
document may still define `sum = …`. A module instance or calculator may also be named `all` or `any`.

`all` and `any` are functions of an array, not loops with a predicate of their own: the array is built and every
element checked (strings, records, arrays and missing numbers are errors, as for `sum`) before the answer, and each
element costs one evaluation step, so they never hide an error that a later element would give. Loops are syntax, not functions: `for`, `for … if`, `fold … for` and `scan … for`
([CALC-LOOPS.md](CALC-LOOPS.md)). Several built-ins from the proposals below shipped under other names: `avg` is
`mean`, `random`/`randomInt` are `rand`/`randInt`, and `at(list, i)` is `xs[i]`.

Implemented in 0.3 (Refs #41): `ln(x)` is natural log; `log(x)` is base-10 log and `log(x, base)` selects a base. Arguments must be positive; a log base must be positive and not 1. `exp(x)` computes e^x. `sin`, `cos`, `tan`, `asin`, `acos`, `atan` and `atan2(y, x)` use radians; `asin`/`acos` require inputs in [-1, 1]. `deg(radians)` and `rad(degrees)` convert units. Nonfinite results (including overflow) are positioned error values, never NaN or Infinity. Each call consumes the existing one call-node step plus its evaluated argument nodes; no budget changes.

`pi` and `e` are built-in constant names. A document's own value or input definition shadows the corresponding constant with a positioned warning at the definition name. Shadowed names keep ordinary define-before-use/self-reference rules and dependency updates; constants without a document definition are available in model expressions and reader bindings.

Status: proposal. The original v1–v3 lists, without the entries that the table above implements:

- **v1:**
  - `pow` (write `^`);
  - `cond`;
  - `clamp(x, lo, hi)`.
- **v2:**
  - `range(a, b, step)` with a step, `product`;
  - `first`, `last`, `zip`;
  - `join(list, separator)`, `text(x, format)`.
- **v3:**
  - matrix built-ins: `transpose`, `matmul`, `det`, `inverse`;
  - finance: `pmt`, `fv`, `pv`, `npv`, `irr`;
  - date arithmetic.

### 4.10 Limits

**Configurable:** calc `Limits` (`DEFAULT_LIMITS` in `packages/calc/src/types.ts`). A host passes them to `parse`, `createSession`, `renderActive(markdown, { limits })` and `mount(root, { limits })`; use the same values when rendering and mounting.

| Limit | Default |
|---|---|
| Calc source size (`maxSourceLength`) | 64 KB (65,536 characters) |
| Definitions (`maxDefinitions`) | 2,000 |
| Steps per full evaluation (`maxSteps`): one pass over the definitions, or one expression on the page | 1,000,000 |
| Steps of the whole page (`maxPageSteps`, optional), in one render or one update (#661) | 10 × `maxSteps`, and at least 10,000,000 |
| Expression nesting depth (`maxDepth`) | 200 |
| Evaluation nesting (block locals, calls), derived from `maxDepth` | 5 × `maxDepth` (1000 by default; `Budget` in `budget.ts`) |

**The whole page (#661).** `maxPageSteps` adds up every expression, generated row and array read in one render, in
`mount`'s first pass, or in one update after an input changes. Past it, each further expression shows `the page took
too many steps (limit 10000000)` in its place, in document order when rendering; what came before keeps its value.
The definitions count too, but keep their own `maxSteps`, so a name never fails because of the page. An update
evaluates what the change reaches first, then what an earlier pass had no steps for, so on a page past the limit it
may show values that a render replaces with the error, and an error goes away once the page is cheap enough. Only
something that must be a constant (`limit=`, an option's `value=`) waits for a new render. In diagnostics the page's
limit is a warning, so a quiz on the page still works. A folded constant counts as one step for the page. The
definitions evaluated by a `session.set` or `session.setMany` keep only their own limit. Quizzes are set up in a pass of their own; each
group evaluates the definitions again, and a group past that limit says `This quiz cannot be checked here.` The
largest example here takes about 28,000 steps. A host that evaluates many expressions through a session wraps them in
`withinPage(limits, run)`, with a synchronous `run`; without it only `maxSteps` applies to each.

**Input metadata (#673).** Defaults, ranges and lists of allowed values must be constants. All of them in a document
share one budget of `maxSteps`, apart from the pass over the definitions. A plain number, a plain string or a list of
them takes no steps. For anything else the definitions above the input are prepared, each once for the document, not
once per input. An array that fails is evaluated once too, unless a later input could give another result (it reads
the array at a lower nesting, or a part of a chain too long to evaluate at once has a value by then). When the budget
is used up, the input that used it up and every later one that needs it report `the calculation took too many
steps (limit 1000000)` at that default, bound or list, and nothing more is prepared.

This budget is charged the steps really taken (#676). Elsewhere a folded constant is charged the most its source could
take, 10,000 elements for each list of unknown length, so that folding never gets past a limit its source would reach;
here that bound would refuse documents that do almost nothing. Comparisons of records with no static cost are tried within an
allowance of their own, as large as the budget had left at the first one. So all the metadata of a document takes at
most twice `maxSteps` steps.

**Fixed in ActiveMD:** constants in `@vchernoy/remark-active`; hosts cannot change them.

| Limit | Value | Where |
|---|---|---|
| `when` nesting | 8 | `document-index.ts` (`MAX_WHEN_DEPTH`) |
| Options in one `select` / `radio` | 1–256 | `choice-options.ts` |
| Label expressions (`{{…}}` in control, option and flow labels; `{{…}}` and `:value` in chart titles and labels, #240) per document | 256 | `control-labels.ts`, `chart-labels.ts`, `flow-labels.ts`, `generated-bar-label.ts` (one counter, from `document-renderer.ts`) |
| Pie slices / bars / segments in a stacked bar | 24 / 24 / 8 | `chart.ts` (`MAX_SLICES`, `MAX_BARS`, `MAX_SEGMENTS`) |
| Bars and segments per document, all bar charts together (a plain bar counts 1, a stacked bar its segments; a generated chart its most shown bars times its segments) | 2,000 | `chart.ts` (`MAX_BAR_ITEMS`) |
| Rows one generator may make (`limit`) / columns of a generated table | 200 / 12 | `generated-rows.ts` (`MAX_ROWS`), `generated-table.ts` (`MAX_COLUMNS`) |
| Generated table cells per document (most shown rows × columns of every generated table, plus most shown rows × (series + 1) of every line chart) | 4,000 | `generated-table.ts` (`MAX_TABLE_CELLS`) |
| Series in one line chart | 1–8 | `line-cells.ts` (`MAX_SERIES`) |
| Flowchart nodes / edges / layers / nodes per layer | 40 / 80 / 12 / 8 | `flow.ts` |
| Flow label length / `{{…}}` per flow label | 80 characters / 4 | `flow.ts` |
| Number-line marks / ticks | 24 / 50 | `visuals.ts` (`MAX_MARKS`, `MAX_TICKS`) |
| Number-line ticks and marks per document, all number lines together | 2,000 | `visuals.ts` (`MAX_NUMBERLINE_ITEMS`) |
| Grid cells (`total`) / columns | 400 / 20 | `visuals.ts` (`MAX_GRID`), `visual-directives.ts` |
| Grid cells per document, all grids together | 2,000 | `visuals.ts` (`MAX_GRID_CELLS`) |
| Shapes in one drawing | 600 | `visuals.ts` |
| Nesting of the Markdown: quotes, list items, footnotes, `:::` containers, emphasis, links and directive labels, counted together | 50 | `nesting-limit.ts` (`MAX_MARKDOWN_DEPTH`; deeper markers are shown as text with an error, #670) |
| Nesting of groups in a formula | 100 | `tex-depth.ts` (`MAX_TEX_DEPTH`; deeper formulas are shown as source with an error) |
| Console-writing TeX commands (`\message`, `\errmessage`, `\show`) | none | `tex-commands.ts` (refused before KaTeX on the server and live, #405) |
| Macro definitions in a formula (`\def`, `\newcommand` …) | none | `tex-commands.ts` (`TEX_MACRO_COMMANDS`; such formulas are shown as source with an error, #250) |
| Source characters of one interpolated label | 4,096, or the host's smaller `maxSourceLength` | `control-labels.ts`, `chart-labels.ts` |
| Rows of `:::controls` / `:::checkboxes` | 1–256 | `control-group-directives.ts` |
| Options in one checkbox group; list-box `size` | 1–256; 1–256 | `choice-options.ts`; `choice-attributes.ts` (`MAX_SIZE`) |
| Action bindings (`apply=` on buttons and controls) per document | 256 | `action-directives.ts` |
| Reactive `disabled=` conditions per document | 256 | `input-disabled.ts` (`MAX_DISABLED_CONDITIONS`) |
| Text editors (`:edit` on a string input) per document | 64 | `input-text.ts` (`MAX_TEXT_BOXES`) |
| Controls with `options=` / generated options / generated option text, per document | 64 / 2,048 / 256 KiB | `option-rows.ts` |
| `prefix` / `suffix` of one `::col` | 16 characters each | `cell-text.ts` (`MAX_UNIT_LENGTH`) |
| Calc text kept in the rendered document (string results in views, cells and labels, each repeat counted) | 256 KiB | `string-output.ts` (`StringOutput`) |

Grid cells count toward the document budget in source order, including grids inside
`when` branches. Even a constant-false branch consumes cells before it is removed,
so it can cause a later visible grid to exceed the budget. A grid rejected before
its cells are created consumes none of the budget. Number lines count their ticks plus
their points and ranges toward their own budget (#355) the same way: in source order,
including `when` branches, and a number line refused for another reason uses none of it.

**Nesting (#670).** Quotes, list items, footnotes and `:::` containers past the limit are refused while the parser reads
them, so a deep line inside a code block is never counted, and nesting inside a line (emphasis, links, labels) becomes
its source text before anything else walks the tree. The page gets one nesting error, at the first marker that was too deep (a directive cut in two can add its own); the
rest renders, and every position stays the same. Fifty levels need about a tenth of the stack Node has.

**The size of the Markdown is the host's to limit.** Nothing here bounds it: `renderActive` renders what it is given. A
sensible limit for a server is 256 KB of text. An ordinary page of that size (this document is one) takes about half a
second and 160 MB; one long list or table of that size takes 10 to 50 seconds and about 1 GB. Time in the Markdown parser
can grow with the square of the size, so text written to be slow needs far less: 16 KB of nested emphasis, strikethrough
or images takes seconds, and 64 KB of them takes minutes. Headings underlined with `=` or `-` did too until
`setext-headings.ts` (#678); 64 KB of them now parses in about a second. A server that renders other people's
documents also stops a render that takes too long, for example by running it in a worker. The `check` command stops at
1 MiB.

**In the browser (0.43.0, #702).** `@vchernoy/active-runtime/render` is an opt-in client for a Worker that the host's
own entry point starts with `serveRender(self)` (`/render/worker`); the Playground uses it. The client never renders on
the page's thread and terminates the Worker at a deadline, on a newer request and on failure. It bounds the source
(256 KiB by default) and the serialized reply (8 MiB, 2,000 messages); only sanitized HTML, messages and the quiz manifest
cross back. The Worker subpath is published as one self-contained file, so hosts need no bundler settings, with the
bundled licenses in `render/worker-notices.txt`. `renderActive` is unchanged, `mount` still runs on the page's thread, and server rendering is not covered.
An optional third render argument `{ diagnosticsOnly: true }` (0.44.0, #750) keeps `html: ''` in the reply
and retains messages/quiz metadata. It omits HTML only from reply bounds/JSON/cloning: the renderer still builds
and sanitizes the HTML internally, under the same deadline. Other bounds remain. Cache/pending identity includes
the mode, so a diagnostics reply cannot satisfy a full render.
Usage is in the [runtime README](../packages/runtime/README.md#rendering-untrusted-markdown-in-a-worker-0430-702).

**Fixed in calc:** a function, or an expression calling one, that would nest more than 1000 levels deep through the functions it calls is an error at its definition (`MAX_NESTING` in `packages/calc/src/expr-nesting.ts`, the default evaluation nesting). It does not change with a host's limits; a host's tighter `maxDepth` is enforced where evaluation actually goes. If the JS stack runs out before the nesting limit (a small stack, or a host that raises `maxDepth`), evaluation returns the same error value, `the calculation is nested too deeply (limit N)`, instead of throwing a `RangeError` ([CALC-RECURSION](CALC-RECURSION.md#the-stack)). User functions are in 0.20.0.

Quiz metadata has its own budgets (§7, normalized quiz metadata).

**Fixed in calc (0.23.0, #376):** an array has at most 10,000 elements (§4.8); a longer `range` or `for` result is an error value, and each element costs evaluation steps.

**Fixed in calc** (constants in `packages/calc/src`; hosts cannot change them):

| Limit | Value | Where |
|---|---|---|
| Fields in one record literal / leaf fields in one record, nested ones included | 64 / 2,000 | `record-limits.ts` (`MAX_FIELDS`, `MAX_LEAVES`) |
| Members of one array input / of all array inputs together (slots in records included) | 256 / 2,000 | `types.ts` (`MAX_ARRAY_INPUT_LENGTH`, `MAX_ARRAY_INPUT_TOTAL`) |
| Values in a finite domain, or in one list inside a constraint | 256 | `types.ts` (`MAX_DOMAIN_VALUES`) |
| Values in all the lists inside one input's constraint, a named list counted at each use (#578) | 1,024 | `types.ts` (`MAX_CONSTRAINT_VALUES`) |
| Message of one `assert` | 1–300 characters | `types.ts` (`MAX_ASSERT_MESSAGE`) |
| One string literal, string input leaf or `join` result | 4,096 UTF-8 bytes | `types.ts` (`MAX_STRING_BYTES`) |
| Text in one string result or one structured replacement | 256 KiB | `types.ts` (`MAX_STRING_RESULT_BYTES`) |
| Nodes in one host result (`session.get`) | 100,000 | `types.ts` (`MAX_HOST_ITEMS`) |
| Nesting of records in an inferred type | 64 levels | `infer-types.ts` (`MAX_TYPE_DEPTH`) |
| Steps to find where a number can be missing, for the document / one page expression | 500,000 / 100,000 | `missing-steps.ts` |
| Inputs / exported values of one module | 64 / 64 | `module-syntax.ts` / `module-lowering.ts` (the `MAX_FIELDS` record limit) |

**Proposed** with features that don't exist yet: a recursion depth (§4.7). Generated rows (#365) have their own limits, listed above.

Going over a Calc limit is an **error** in the affected name or directive; Calc evaluation never freezes the page. Markdown parsing time is not yet bounded (see #678 and #702), so hosts opening untrusted documents should cap input size or render through a Worker with a deadline.

### Expression preparation (#45)

After full source validation and dependency analysis, calc prepares definitions in document
order and prepares compiled document expressions (conditions, value bindings and math
placeholders) using the same pass. Immutable successful constants propagate transitively;
input defaults never become constants. Closed successful arithmetic, comparisons, logic
and deterministic built-ins fold using the existing evaluator. Constant subexpressions
also fold inside live expressions; no reassociation or identities such as `x * 0` are used,
so no fold can lose or invent a missing number (§4.3). `a ?? b` folds to `a` only when `a` is a proven number.

A declared input range is enforced by both session setters and whole-program overrides.
Preparation can prove direct comparisons of that range (or an immutable alias) with a
constant, including inclusive endpoints. A narrower UI control range is not a model proof.
Unbounded inputs and inconclusive comparisons stay live; interval arithmetic for derived
arithmetic expressions is deliberately not attempted.

Only leading proven lazy decisions discard operands: false `and`, true `or`, and leading
constant `if` conditions. Boolean results remain numeric 0/1. Live dependencies describe
the remaining expression; original expressions and their source spans remain available
for diagnostics. Validation still rejects invalid names/calls in unreachable source.
Domain errors are not folded into values, and evaluation order is unchanged.

Preparation has a bounded shared work budget and falls back to source if exhausted.
Folded nodes retain their original evaluation step charges. Evaluation falls back to the
original expression when a restrictive remaining budget or failed referenced name could
make the optimized path observably different; sessions use the original dependency graph
when a host budget could affect definition results. This keeps step-limit and dependency
errors intact, including their source positions.

`CompiledExpression.constant`, when present, identifies a successful value proven for
all supported input values, rather than the authored default. Rendered conditions expose
this as `data-active-when-constant`; browser sessions independently prepare the same source
with their own limits and do not trust serialized ASTs or proof attributes. A condition
proven false is omitted with its entire subtree before HTML serialization
(#46), including subtree-only controls, value/math bindings, nested conditions and error
placeholders. This is a semantic simplification, not an authorization boundary: source
and the global calc program remain available. True blocks retain their content and live
nested expressions. Initially false conditions that can change with supported inputs
stay in the HTML with `hidden` and become visible on input changes. Errors, unknowns and
step-budget failures are not false proofs. Original structural/source validation runs
before omission; skipped subtree evaluation errors stay lazy and unreported.

### 4.11 Determinism

- No clock and no `Math.random`: the same program and inputs give the same values within a JavaScript engine.
- Transcendental functions use JavaScript Math approximations. Node/V8, Firefox and Safari may differ in the last bit. Displayed formatted values normally agree, but values near rounding boundaries can differ; exact `==` is not a portable tolerance comparison. Prefer `abs(a - b) < 1e-9` when comparing approximate results. This does not weaken the language's exact equality semantics.
- Implemented seeded calc draws (0.5.0, #48 prerequisite): `rand(seed[, draw])` returns a value in `[0, 1)`; `randInt(seed, min, max[, draw])` returns an integer in inclusive bounds. `seed` and optional `draw` are integers in `0..4294967295`; `draw` defaults to zero. Bounds are safe integers, min <= max, spanning at most 2^32 integers. Invalid arguments report positioned errors. Distinct draw counters give reproducible draws without mutable state (not a guarantee of different outputs).
- Seeded algorithm v1 applies MurmurHash3 fmix32 to `(seed + imul(draw, 0x9e3779b9)) mod 2^32` and divides the unsigned word by 2^32. Integer draws map with `min + floor(rand * (max-min+1))`. This is a discrete, deterministic educational generator, not cryptography or authoritative grading. Future snapshot compatibility must include algorithm identity if the algorithm changes.
- Inputs used as seeds remain live dependencies through ordinary session setters and simplification; literal seeds may fold. Calc draws no entropy; the quiz runtime draws attempt seeds (§8, seeded variants).

## 5. The `@vchernoy/calc` API

Status: implemented (0.1 onward). This replaces the original sketch (`parse` returning `{ program, diagnostics }`, `session.set({…})`, `evaluateExpression`, `toLatex`, `format`); see `packages/calc/src/index.ts` and the [package README](../packages/calc/README.md).

```ts
parse(blocks: readonly { id: string; text: string; line?: number; module?: string }[], limits?: Limits,
      bindings?: ReadonlyMap<string, ArrayNormalizer>, locale?: string): Program   // line: the block's first document line, for lines in messages (#286, #772);
                                                // module: the host's module it holds, named instead of a line (#783);
                                                // locale: what text() prints with, here and in later expressions (#551);
                                                // bindings: per-input selection rules for array inputs (#86)
// Program: definitions (document order), inputs, names: Map<name, { kind: 'input' | 'value' | 'function', span, index }>,
//          functions?: Map<name, UserFunction> (valid user functions; index is -1 for them),
//          broken (names whose definition failed), diagnostics,
//          records?: Map<name, Shape> (record-valued names, #298), untyped?: Set<name> (values whose
//          type depends on an error, so their readers report that error, not a type error; #331),
//          textInputs?, arrayInputs?, recordInputs? (string, array and record inputs; #596, #86, #580),
//          assertions?: Span[] (#553), optional?: Set<name> (names that can be or hold a missing number, #547)
// Expr includes { kind: 'block', defs: LocalDefinition[], result } (0.19.0);
// LocalDefinition = { name, nameSpan, expr, span } is exported. 'function' and functions since 0.20.0.
evaluate(program, values?: ReadonlyMap<string, InputValue>, limits?): Map<string, ScalarResult>   // pure
// Result: { kind: 'value', value: number } | { kind: 'error', message, span? }
// DisplayResult: Result | { kind: 'string', value: string } (0.36.0)
// ScalarResult: DisplayResult | { kind: 'none' }, a missing number (#547, 0.38.0)
evaluateDisplay(expr, lookup, budget?): ScalarResult   // like evaluateExpr below, but may give a string

withinPage(limits: Limits | undefined, run: () => T): T   // the expressions `run` evaluates share maxPageSteps (#661, §4.10)
pageStepsUsed(): number                                   // the part its work under way has used; 1 or more when used up

createSession(program: Program, limits?: Limits): Session
session.get(name): NameResult | undefined   // Result, StringResult, NoneResult (#547), RecordResult (#333), or ArrayResult { kind: 'array', items } (#406)
session.inputValues(): ReadonlyMap<string, number>      // numeric inputs only; never array inputs (#86)
session.allInputValues(): ReadonlyMap<string, InputValue>   // InputValue = string | number | InputArray | InputRecord (#86, #580, #596)
session.set(name, value: InputValue): string | undefined   // an error message (nothing changes) or undefined
session.setMany(changes: ReadonlyMap<string, InputValue>, validate?): string | undefined // atomic typed host edit (#703)
session.reset()                                         // every input back to its default
session.batch(run): T                                   // the `set` calls in `run` as one change: one evaluation, one notification (#661)
session.checkApply(expression, sourceName?, protectedNames?, guard?): string | undefined   // check an action's shape (#563)
session.apply(expression, edit?, validate?, guard?): string | undefined   // run an action atomically (#563)
session.lengthOf(name): LengthRange | undefined         // the length analysis's bounds for an array name
session.subscribe(listener: (changed: ReadonlySet<string>) => void): () => void   // returns unsubscribe
session.compile(text, id?, constants?): CompiledExpression   // { deps, sourceDeps, constant?, diagnostics, evaluate(): Result }
session.compile(text, id, constants, { missing: true }): CompiledMissingExpression   // evaluate() may give { kind: 'none' } (#547); also for compileDisplay
session.compileDisplay(text, id?, constants?): CompiledDisplayExpression   // like compile, but may give a string (0.36.0)
session.compileRows(spec): CompiledRows                 // generated rows for tables and charts (#365, #517); missing: true in the spec allows missing cells (#547), missing: n only in the first n
structuredInputsRead(program, names): string[]          // array and record inputs read through definitions
arrayInputsRead(program, names): string[]               // array inputs that names read, through definitions (#86)
canonicalArrayInputs(program, values, accept?): Map<string, readonly number[]>   // a snapshot's array values, checked as a whole (#86)
canonicalStructuredInput(input, value)                  // one array or record input value, checked and frozen, or an error string
canonicalStructuredInputs(program, values, …)           // a snapshot's structured values, checked as a whole
```

Also exported from `packages/calc/src/index.ts`: `formatDomain` (writes a domain for messages), `pickRows`,
`lengthOf` and `possibleLength` (the length analysis), `checkConstraint`, `inputMembers` and `validText`
(structured input checks), `prepareModules` (host-supplied modules, [CALC-REGISTRY.md](CALC-REGISTRY.md)),
`utf8Bytes`, and the constants `MAX_DOMAIN_VALUES`, `MAX_CONSTRAINT_VALUES`, `MAX_ARRAY_INPUT_LENGTH`, `MAX_ARRAY_INPUT_TOTAL`,
`MAX_HOST_ITEMS`, `MAX_ASSERT_MESSAGE`, `MAX_STRING_BYTES` and `MAX_STRING_RESULT_BYTES` (§4.10). The source of `index.ts` and its
doc comments are the authoritative list of signatures.

`set` and `reset` recompute only what the change reaches (#371), and `batch` does it once for several `set` calls: with at least the steps they would have had one by one, up to ten times `maxSteps` (#661). The session lists, once, the later definitions that read each definition, and visits them in document order from the changed input. A definition is recomputed when its input or a definition it reads changed in this pass. So a `set` costs the definitions it reaches, not the length of the program, and listeners get exactly the names whose results changed. Computed arrays have no definition, so the session also lists, once, the computed arrays that read each name (`Program.arrayDeps`, #413), and after the pass visits only the arrays that the change reached, in document order. Record fields count one by one, and an array that uses a whole record reads all of its fields, so an array that reads only `r.k` is not affected when only `r.j` changed. An array a host has read with `get` is evaluated again when one of those names changed, and listed only if its result differs: items compared deeply, an error by its message and position, so a change to or from an error counts. `get` then returns that kept, frozen result (an unchanged one stays the same object) without evaluating it again. These evaluations share one step budget per `set`, `setMany`, `apply`, `reset` or `batch` (§4.10); once it runs out, the remaining affected arrays are dropped from the kept results and listed without being evaluated, and the next `get` evaluates them with its own budget. An array nobody has read is listed whenever a name it reads changed, without being evaluated. Array inputs are listed whenever they are set to a different value.

`setMany(changes, validate?)` (#703, 0.41.0) is a typed host transaction, distinct
from tolerant snapshot restoration and from `batch`. All map keys must be distinct
declared whole input names; no dotted writes, type coercion or generated Calc source.
Stage canonical frozen values against the session's **current** inputs, in session input
order (numeric, string, array then record; declaration order within each), and check the final combined member total once; staged members alone exceeding
the cap can reject early because unedited inputs cannot subtract from them. An optional
trusted validator sees the canonical staged values only after the typed patch and final
capacity pass. One returned error (or a validator exception) leaves all the session's
inputs, caches, batch dirty names and listeners untouched by the transaction.

An empty/no-op patch keeps existing input/cache objects, emits no notification and does
not consume a recomputation. On success commit all changed inputs, recompute the dirty
union once with the existing step budget and notify as usual, or join an enclosing
`batch` without settling it. Unlike `apply`, `setMany` need not evaluate a source expression,
so validation does not flush the batch even on rejection; its current stored input values
are authoritative. Neither a downstream formula error nor a listener throwing after
commit rolls back accepted inputs. Like immediate action notifications, reentrant mutation
through `set`, `setMany`, `apply` or `reset` is refused during validation/immediate notification;
the enclosing batch's later notifications retain existing batch behavior. The mounted
session validates canonical values against existing widget choice domains and disallows
protected quiz seeds, with no cascade into widget actions. Structural host mocks need the
new required method; they cannot implement it by repeatedly calling `set` in `batch`.

The CLI scenario flag (#703, since 0.42.0) uses one prepared Markdown program and
a fresh session per case. It accepts only the versioned JSON v1 schema described
in the [CLI README](../packages/cli/README.md#scenario-files), never
source expressions from JSON. Shape/resource validation is the same Calc input
validator with domain rules removed for classification; actual domain validation
is separate and a successful patch uses `setMany`. Independent rejection cases
must be correctly typed and match exactly the rejected input names, not guess an
offending key from the combined capacity cap. A shared ten-million-step page
budget includes the default render and all scenarios, with independent JSON,
entry, and comparison limits. No browser controls or arbitrary code execution.

The explicit CLI module snapshot option (#723, since 0.42.0) adds one named versioned
JSON registry for one document, with or without scenarios. Entries are ordered inline
Calc bodies or value records; no path resolver, network access, implicit discovery or
document-controlled I/O. The caller selects and authorizes the snapshot. Strict JSON
file byte/type/depth/node/duplicate-key limits precede `prepareModules`; preparation,
combined rendering and scenarios use the same page budget and ordinary Calc source/
definition limits. Invalid registry schema or preparation fails the entire command
with exit 2 and a generic diagnostic, never a partial registry. Module-enabled
checks withhold all renderer diagnostic message text (even document-position
diagnostics may quote a module-derived value), preserving severity and available
source coordinates. No-module document diagnostics and typed scenario result
contracts remain unchanged. See [CLI module snapshots](../packages/cli/README.md#module-snapshots).

```ts

parseExpression(program, text, id?, limits?, constants?, display?, missing?)  // { expr?, deps, sourceDeps, diagnostics, missing? }
evaluateExpr(expr, lookup, budget?): Result | NoneResult   // lookup: (name) => NameResult | undefined; session.get fits
checkInputValue(program, name, value): string | undefined
parseFormat(spec?: string): Format | string             // 'auto' | 'int' | 'fixed:N' | 'percent:N' | 'pct:N' | 'plain[:N]' | 'compact[:N]'; a string is an error
formatNumber(value: number, format?: Format, locale?: string): string
parseUserNumber(text: string, locale?: string): number | undefined   // reader input "1 500,5" → 1500.5
BUILTINS, DEFAULT_LIMITS

// Quiz helpers (0.5–0.6, §7)
checkAnswer(expected, given, { tolerance?, relative? })
checkChoiceAnswer(choices, givenIds, 'single' | 'multiple')
shuffleChoiceIds(ids, seed, draw?)
scoreQuizGroup(results)
```

**Requirements:**

- no dependencies;
- no DOM;
- runs in Node and the browser;
- exhaustive unit and property tests.

## 6. Markdown syntax

The plugin is built on **unified/remark**: `remark-directive`, `remark-math`, `remark-gfm`. This is the stack course-platform already uses.

````markdown
---
active: 1          # language version
---

# Поездка в Казань

```calc
input people: int = 2 in 1..10
input nights: int = 3 in 1..30
rooms = ceil(people / 2)
stay = 5200 * nights * rooms
share = round(stay / people)
```

**На человека:** :value[share]{format=currency} — **жильё:** :value[stay] ₽

Нас: :slider[Сколько человек]{input=people step=1} · ночей: :edit[Ночей]{input=nights step=1}

$$ \frac{ {{stay}} }{ {{people}} } = {{share}}\,₽ $$   <!-- hand-written LaTeX with live values -->

:::table{for="m in range(1, nights)"}
| Night | Total so far |
|-------|--------------|
| {{m}} | {{5200 * m * rooms}} |
:::
````

Status: this example mixes implemented and proposed syntax, and it does not pass `npm run check`. Proposals: the `active: 1` frontmatter (§10), typed inputs (`people: int`), `format=currency` and `:::table{for=…}` with a Markdown template row. Generated tables exist in another form: `:::table[Title]{rows=… limit=…}` or `{from=… next=… limit=…}` with one `::col` per column ("Generated rows" below). Working examples are in [examples/](../examples/).

### Heading anchors (#106, 0.6.2)

Headings receive document-scoped GitHub-style IDs from their initial rendered text:
`## Later` becomes `user-content-later` after sanitizing. Repeated slugs use `-1`,
`-2`, etc.; existing generated IDs (including footnote headings) are reserved.
Empty/punctuation-only slugs fall back to `section`. Inline formatting is flattened;
Unicode is retained. IDs remain fixed when live calc values change.

Write `[Jump](#later)` or an encoded Unicode fragment. Only fragments matching a
heading are rewritten to the matching sanitized ID. Unknown fragments, malformed
percent escapes and external URLs are preserved. Sanitizer clobber protection is
unchanged; raw HTML cannot supply authored IDs. Footnote links keep their separate
forward/back target handling. Released in 0.6.2.

### Directives

| Directive | Kind | Attributes |
|---|---|---|
| `:edit[Accessible name]{input=name}` / `:slider[Accessible name]{input=name}` | Numeric control, inline or standalone (`::`); an inline bracket name is accessible-only, a standalone one is visible. `:edit` on a string input is a single-line text editor (#598) | `input`; `step`; `min`/`max` (only to narrow the model's range); `disabled` (#562); `apply`, `require`, `message` (#563, #591); slider: `output=none`, `format` (#142); edit: `format=int\|fixed:N` (#190), `prefix`, `suffix`, `help` (#561) |
| `:::radio[Visible label]{input=name}` / `:::select[Visible label]{input=name}` | Native choice control with visible option labels, on a number or string input | `input`; `options` (generated options, #600); `apply`, `require`, `message`; select: `size` (1–256), `multiple` (an array input, #566); child `::option[Label]{value=…}` directives, or one `::option{value=row.f label=row.g}` template with `options=` |
| `:::checkbox[Group label]{input=name}` with `::option[Label]{value=…}` | A checkbox group that edits a flat number or string array input as a set (#86, 0.26.0) | `input`; `options`; `apply`, `require`, `message` |
| `:checkbox[Label]{input=name}`, or `::checkbox` inside `:::checkboxes[Legend]` | An independent checkbox on a numeric 0/1 input (#558, 0.33.0) | `input`; `apply`, `require`, `message` |
| `:::controls[Title]` | A fieldset of 1–256 direct blocks: standalone controls, labelled results, prose, links and supported visuals (#571, #681) | none |
| `::button[Label]{apply="expr"}` | A button that applies one action (#563) | `apply`, `require`, `message` |
| `:input[name]{…}` | Legacy number box or slider (0.1–0.5 spelling) | `widget=slider`, `min`, `max`, `step`, `label`; `format` with `widget=slider` (#144) |
| `:mark[text]{color=name}` | Colored prose (0.5.0) | `color` (red, green, blue, orange, purple, gray) |
| `:::when[expr]` | Conditional content (§0.2, "Conditional containers") | none |
| `:::note` … `:::exercise`, `:::details[Summary]` | Callouts and fold-outs (§0) | none |
| `:::question{type=…}` with `:answer[expr]` or `::choice[Label]`, closed by `::quiz-submit[Label]` | A quiz group (§8) | question: `type` (`number`, `single`, `multiple`), `points`; choice: `correct`; submit: `seed`, `start`, `retake` |
| `:::pie[Title]` with `::slice[Label]{value=expr}` | A pie chart; values are normalized to shares (#143) | `labels` (`percent` \| `value` \| `both` \| `none`); `share` (`percent:N`; `digits` is a synonym); `format`; per slice `color`, `show` (#364) |
| `:::bars[Title]` with `::bar[Label]{value=expr}`, or `::bar[Label]` followed by `::segment[Label]{value=expr}` lines | Bars or vertical columns on one scale, plain or stacked; negatives go left of (below) zero (#160, #364); with `from`/`next` or `rows=`, one `::bar` line is the template of generated rows (#365, #517) | `labels` (`value` \| `none`; stacked: `total` \| `value` \| `none`); `format`; `max` (a constant > 0); `direction` (`right` \| `up`); `stack` (`sum` \| `percent`); per item `color`, `show`; generated: `from`, `next` or `rows`, `until`, `limit`, `every` |
| `:::flow[Title]` with `::node[Label]{id=…}` and `::edge[Label]{from=… to=…}` | A flowchart or decision tree with a highlighted path (#162) | `direction` (`down` \| `right`); node: `id`, `shape` (`box` \| `round` \| `diamond`), `active`; edge: `from`, `to`, `active` |
| `:::numberline[Title]` with `::point[Label]{value=expr}` / `::range[Label]{from=expr to=expr}` | Points and ranges on a constant axis (#167) | `min`, `max` (constants); `ticks` (a constant step); `format`; per mark `color` |
| `::meter[Label]{value=expr}` / `:meter[…]` | A native `<meter>` with the value as text (#168) | `min`, `max`, `low`, `high`, `optimum` (constants); `format` |
| `::grid[Label]{total=n filled=expr}` | N of M as a grid of cells (#169) | `total` (1–400), `columns` (1–20), `color` |
| `::triangle` / `::rect` / `::circle` `[Title]{…}` | A shape drawn to scale from live sizes (#171) | triangle `a`, `b`, `angle`; rect `width`, `height`; circle `r`; `labels`; `format` |
| `:value[expr]` | A read-only view | `format` (`auto` \| `int` \| `fixed:N` \| `percent:N` \| `pct:N` \| `plain[:N]` \| `compact[:N]`); `prefix`/`suffix` units on a number, as on `::col` (#635); `good`/`bad` conditions for tone (#170). Other attributes give a warning |
| `:::table[Title]{from=… next=… until=… limit=…}` with `::col[Header]{value=expr}` | A table whose rows are generated from a first row and a step (#365), or are the elements of a computed array (`rows=`, #517) | `from`, `next` or `rows`, `until`, `limit`, `every`, `format`, `sortBy`, `order` (`asc` \| `desc`), `caption=hidden` (#607); per column `format`, `prefix`, `suffix` (#607), `good`, `bad` (#605) |
| `:::line[Title]{from=… next=… until=… limit=…}` with `::series[Label]{value=expr}` | A line chart over generated rows (#365), or over the elements of a computed array (`rows=`): one line per series on one value axis, with a data table for screen readers that "Show data" shows on screen | `from`, `next` or `rows`, `until`, `limit`, `every`, `format`, `min`, `max` (constants), `x`, `xformat`, `xlabel`; per series `color`, `show` |
| `:answer[expr]` | A quiz answer box (§8) | `tolerance`, `relative`; `points` (an alias of the question's) |

This table is a summary. [CONTROLS.md](CONTROLS.md) is the authoritative reference for control syntax and attributes;
the renderer's own messages ("edit accepts only …") give the exact allowed sets.

Callout labels and `details` summaries preserve Markdown phrasing: emphasis, code and
inline `$…$` math use the same sanitized rendering path as paragraph content. Calc
`{{…}}` placeholders inside title math update through the ordinary runtime bindings;
titles inside hidden `when` blocks retain the same lazy evaluation rules. Unlabelled
containers keep their existing default titles.

### Checkbox collection research (#86)

[Checkbox collections](CHECKBOX-COLLECTIONS.md) compares numeric lists/sets with
independent scalar controls, inventories current numeric API/host constraints and
proposes bounded typed-selection semantics and a staged plan. Its model part is now
implemented as array inputs (§4.8, "Array inputs"), and the checkbox control as checkbox groups (0.26.0, below).

### Labelled calculator groups (#571)

[`:::controls[Title]`](CONTROLS.md#labelled-calculator-groups-571) groups 1–256 standalone
edit, slider, numeric checkbox and labelled read-only `:value` rows in a native fieldset.
Its legend uses the same constant text rules as `:::checkboxes`. The group adds no bindings.
Each output row uses a wrapping label and participates in the standalone control layout.
In 0.38.0 (#681), ordinary Markdown paragraphs (including links, emphasis and inline values) remain paragraphs. Direct pie, bar, line, flow and number-line charts, meters, grids and shapes are processed by their ordinary renderers and share their existing validation, limits and sanitization. A longer outer fence makes nested chart containers unambiguous. Consecutive control and labelled output rows still align together. Nested calculator groups, unsupported block types and group attributes are errors.

### Independent numeric checkboxes (#558)

See [authoring examples and peer rules](CONTROLS.md#independent-numeric-checkboxes-558).
An inline `:checkbox[Label]{input=x}` or a `::checkbox` directly inside `:::checkboxes[Legend]`
renders a native labeled checkbox with `data-active-input` on the input itself. The plural fieldset
supplies a legend only. Each child participates independently in the usual quiz seed and
`:::when` checks, so a setting cannot hide its only control. No `disabled=` attribute is
accepted. Visibility follows the enclosing condition, and hosts can disable a native fieldset.

A mounted checkbox constrains the shared numeric input to 0 or 1, including writes via
`session.set`. Invalid writes leave the model unchanged. Invalid saved values are skipped
before ordinary browser restoration. Reset restores Calc defaults across peers. The pure
Calc session retains its declared range. Neither the language nor the numeric snapshot format
changes. Incompatible controls are diagnosed at the later control in document order.

### Native list boxes (#566)

`:::select[Label]{input=name size=3}` requests three visible rows for the existing
select (number or string). Optional `size` accepts 1–256 in decimal digits without a leading zero.
The default single select and size 1 retain dropdown behavior.

`:::select[Label]{input=extras multiple size=3}` requires an array input. The bare
`multiple` flag selects the checkbox group semantics below, including shared option
domains across both controls, quiz restrictions, restoration and mounted validation.
Without `size` the browser chooses the row count. The renderer emits the same labeled
`select[data-active-input]` with native `multiple` and each default member selected.
A change reads all selected options. Empty selection is valid. No Calc syntax changes.

### Checkbox groups (#86)

**Implemented (0.26.0).** `:::checkbox[Group label]{input=extras}` with `::option[Label]{value=N}` children
edits an array input (§4.8, "Array inputs"). Syntax follows radio and select: visible group and option labels
in brackets (#85/#87, not the accessible-only bracket names of `:edit`/`:slider` from #89), the binding in
`input=`, option values as constants, and `{{value}}` in an option label. Array-bound `:checkbox` and
`::checkbox` outside the plural container stay literal text and receive a positioned warning pointing to the container form (#412).
Their literal labels do not run nested value directives or math bindings, including inside quiz questions.

- **Markup.** `fieldset.active-input-checkbox[data-active-input]` with a `legend` and, per option, a `label` that
  wraps `input type=checkbox value=N` and the label text. The default's members are rendered `checked`. No
  `name` attribute is needed, so independent mounts of one document never interact. Allowed by the existing
  sanitizer schema (checkbox type and `checked`).
- **Validation (positioned errors).** `input=` must name an array input; only `input`, `options`, `apply`, `require` and `message` are accepted; a nonempty
  bracket label; 1–256 options, each `::option` with a nonempty label and a constant `value` only (a finite number, or a string
  for a string array, #598); values unique (`-0` equals `0`) and within the input's range; every member of the calc default offered; groups sharing
  an input offer the same value set (display order and labels may differ). A `:::when` that depends on the input
  and encloses every group of it is reported, as for numeric controls.
- **Runtime.** A toggle sets the whole selection from the group's checked boxes; the selection binding sorts it. Peer groups
  and dependent views update; the group being toggled is never rewritten. Public `session.set`, `initialInputs`
  and `resetInputs()` update every group, without synthetic events. While mounted, the offered values are the
  input's domain: a value with a member that is not an option is rejected (`choose only available options`), as
  radio and select do for numbers. A rejected toggle (only the document-wide member cap can cause one) puts the
  boxes back and is announced in a polite live message tied to the fieldset by `aria-describedby`. A selection
  restored by the browser's form-state restoration (as when a page comes back from history) is adopted unless the
  host restored one. `destroy()` removes the
  listeners and messages.
- **Quiz questions.** Quiz snapshots remain numeric-only. A checkbox bound to an array input inside a
  question receives a positioned quiz-question error before hidden-content pruning or source restoration
  (#412). Its constant labels are not independent live display reads. Checkbox groups outside questions
  can still coexist with numeric quizzes.
- **Later.** String option values shipped in 0.36.0 (#598), and one independent flag is a numeric `:checkbox`
  (0.33.0, #558). Typed host persistence uses `allInputValues()` (§4.8). Binding-local reset is not implemented.

### Atomic input actions (#563)

`::button[Label]{apply="expr"}` and the optional `apply` attribute on a modern numeric or
choice control bind one expression to a user event. See [the controls guide](CONTROLS.md).
There are no document-defined DOM handlers. The renderer emits a disabled native button
until mount and checks the record shape and constant field values with `session.checkApply`. At most 256 action
bindings are allowed per document. Functions and records provide reusable logic without
control IDs, imperative assignment or a change to the Calc grammar.

`session.apply(expression, edit?, validate?)` returns an error string on rejection or
undefined on success. An edit supplies a tentative input name and value. Only the action expression has a scoped `event.value` for the proposed number, array or record.
Input names and calculated definitions read the last accepted state throughout the action,
including in any called functions. A button has no source edit. Evaluate the complete returned record under one step budget.
Its fields must name inputs. The source edit is included implicitly unless the result
explicitly supplies that input. Runtime checks include
numeric bounds, allowed choices, array limits and protected quiz seeds. Reject the entire
edit if any destination fails. Publish accepted changes together through ordinary
incremental recomputation. An error in an unrelated downstream formula remains a formula
result. A host write, reset, restore or action targeting another control does not fire
that control's action. Comparison examples store selected values in ordinary inputs,
subject to the host's existing persistence rules.

### Readable numeric control names (#89, 0.6.0)

Inline `:edit{input=name}` and `:slider{input=name}` and standalone leaf forms
`::edit` / `::slider` reuse the existing number/range control representation.
Inline bracket text supplies the accessible name only. Explicit standalone leaf
labels (`::edit[Investment]{input=x}`, `::slider[Rate]{input=rate}`) are visible
and use a native wrapping label, so clicking the label focuses its own control.
Each standalone control is its own paragraph (`<p class="active-control">`), so it
gets a line and block spacing of its own in any host stylesheet (#184).
Two or more consecutive standalone controls are wrapped in `<div class="active-control-group">`;
`style.css` aligns the run in columns (label, control, slider readout) with CSS subgrid from 36em up; narrower, each label sits above its box so long labels and readouts never widen the page (#189).
Markdown phrasing is flattened to text in both forms; no label HTML is injected.
Omission or an empty label generates no visible wording and falls back to the
binding name for accessibility. A slider output is excluded from its accessible
name. Directive kind, not viewport wrapping, determines visibility. For example:

```markdown
Investment: :edit{input=investment prefix="$" help="Enter the starting balance."}

::edit[Investment]{input=investment}

::slider[Rate]{input=rate}
```

`input=` must name a declared calc input. Label expression interpolation is separate (#128).

On inline and standalone edits, optional `prefix`, `suffix` and `help` (#561)
are visible literal text, with no expression interpolation or unit conversion.
They describe the box separately from its accessible name. Static HTML uses
`aria-description`. On mount, `aria-describedby` references the visible text
alongside the validation message using IDs scoped to each rendered instance.
A run with prefixes shares a prefix column to keep the numeric boxes aligned.

Both forms accept `input`, `min`, `max`, `step` and `format`; a slider also accepts `output=none` (see below). They share the existing
range narrowing, matching-control range, default/step alignment and slider-range
requirements. A widget cannot declare a default via `value=` or override its type
via `widget=`. Defaults and reset remain owned by calc; restored accepted values
are preserved without synthetic input/change events at mount. Hidden-control
reachability and quiz seed-control exclusion include all new forms.

### Formatted number boxes (#190)

`:edit{format=int}` and `:edit{format=fixed:N}` render
`<input type="text" role="spinbutton">` instead of `type="number"`, so the value
can show the locale's digit grouping (`1 500 000`). The renderer writes the
value formatted in its locale with `data-active-format`, `inputmode`
(`numeric`/`decimal`, or `text` when the range allows negatives), and
`aria-valuenow/min/max/valuetext`. Other formats on `:edit` are a positioned
error, as are a step or a starting value with more decimals than the format
shows. The runtime (`formatted-input.ts`) re-formats untouched boxes in the
mount locale, reads typed text in that locale (group separators and spaces
optional, the locale's decimal, minus and digits, bidi marks ignored),
re-formats on `change` when that keeps every digit, steps with ArrowUp/ArrowDown
within min/max, adds two step buttons inside the box's right edge (browsers draw
arrows only on `type="number"`; a press steps once, holding repeats, the button
at a bound is disabled; they are skipped by Tab and `aria-hidden` because the
spin button already steps from the keyboard, and destroy removes them, #197;
with a fine pointer they show only on hover or focus, and while the box has
focus a wheel or trackpad event over it steps once, as Chromium does for a
number box), keeps `aria-valuenow/valuetext` on the last accepted value and
shows values from peers or the session unrounded when the format would round
them. Because a formatted box steps from its current value, not from min, its
`step` need not reach the starting value; a slider or a plain `type="number"`
box must, since the browser snaps those to the step grid (#261). The box's
inline-end padding, which keeps the text clear of the step buttons, is
`!important` in `style.css`, so a document style or host padding can't push
the text under the buttons; the document styles give formatted and plain boxes
the same look (#263). Plain `:edit` is unchanged.

### Reactive disabled controls (#562)

A numeric [disabled condition](CONTROLS.md#disabling-a-numeric-control) on an edit
or slider controls only its native disabled state and formatted step buttons.
The renderer emits the initial state and the runtime re-evaluates after restoration
and on dependency changes. Hidden controls initially render disabled.
The runtime skips disabled conditions inside hidden `:::when` branches and refreshes
on reveal even if only visibility changed.
The same bounded dependency analysis handles visibility and disabled conditions.
Disabled state is derived and never stored in input snapshots.

### Slider readout (#142)

A slider shows its own live number after the range input. `output=none` removes
it, for authors who show the value their own way (`:value[x]{format=…}`, or an
`:edit` on the same input, which stays in sync). `format=` formats the built-in
number with the same specs as `:value` and `{{…}}` (`auto`, `int`, `fixed`,
`fixed:N`, `percent:N`, `pct:N`, `plain[:N]`, `compact[:N]`). `output` is accepted only on `:slider`/`::slider`
(`:edit` takes `format` with its own meaning, below), `output` accepts only `none`, an unknown format is a positioned
error, and `format` together with `output=none` is an error (it would have no
effect). Without either attribute the output is unchanged. Legacy
`:input[x]{widget=slider}` takes `format=` for its readout too (#144); without it the readout is unchanged, and
`format` on a legacy number box is a positioned error that points to `:edit{format=…}`.

Inline, the readout sits on the text baseline, so `:slider{input=x}%` reads like
`:slider{input=x output=none} :value[x]%`; the slider stays centred on the line
(#271). In a control group the readout keeps its grid column instead.

```markdown
:slider[US share]{input=vti step=5 output=none} US :value[vti]{format=pct}
:slider[Share]{input=share format=percent:0}
```

Legacy `:input[name]` syntax and visible `label` attributes remain unchanged;
`:value[expr]` remains an output. No automatic migration or runtime API change.

### Pie charts (#143)

An invalid option, label, value or show condition on a written pie slice or plain bar reports that item’s source position, while its inline error remains in place of the chart (#867); so does a child that is no slice or bar. Chart-wide option errors still point at the chart. A line that a plugin adds without a position isn't in the document, so a problem that rendering finds in it is reported at the directive that holds it, here and in every other directive that reads its own lines (#877). Controls in a `:::controls` or `:::checkboxes` group are directives themselves, so the group's position doesn't stand in for theirs.

```markdown
:::pie[Title]{labels=both share=percent:0 format=auto}
::slice[Label]{value=expression}
:::
```

- **Structure:** a nonempty bracket title and 1–24 direct `::slice[Label]{value=…}` children, like
  `select`/`option`. Slice labels accept constant `{{…}}` like option labels. Anything else is a
  positioned error and the chart is not rendered.
- **Values are weights.** Each slice is `value / total` of the circle, drawn clockwise from 12 o'clock.
  A negative or non-finite value, or an evaluation error, is reported at that slice (the legend shows
  `⚠ message` and no circle is drawn). A total of 0 shows "Nothing to show: every slice is 0."; when `show=` hides
  every slice, the status is "Nothing to show." (#372). A missing slice (#547) is left out and its legend entry reads `—` (§4.3).
- **Labels:** `percent` (default; `share=percent:N`, N 0–15), `value` (`format`, the `:value` specs),
  `both` ("6,000 (60%)") or `none`. `digits=N`, the 0.14 spelling, is a synonym of `share=percent:N`;
  giving both is an error. `share` must be a `percent` spec, since shares are fractions of the total.
  `share` or `digits` without percentages, and `format` without values, are errors (#151).
- **Output:** `<figure>` with a `<figcaption>`, a graphic with `role="img"` named "Pie chart: <title>"
  (its SVG is `aria-hidden`) and, outside it, a `<ul>` legend (swatch, label, share) that carries the data
  as text. The SVG holds only computed numbers and fixed class names:
  the server adds it after sanitizing (like KaTeX output) and the runtime redraws it with DOM calls.
  Pies inside a hidden `when` are not evaluated until shown.
- **Colors:** `--active-chart-1` … `--active-chart-8` (color-blind-friendly defaults with dark-mode
  variants, chalk colors in `chalkboard`) and `--active-chart-gap` between slices. A slice takes the
  color of its position (cycled), or its own `color=N` (a whole number 1–8; anything else is a
  positioned error), so "Bonds" can keep one color across several charts (#148). Slice attributes
  are `value`, `color` and `show` (#364) only.
- **Later:** line charts came with generated rows (#365, below).

### Bar charts (#160)

```markdown
:::bars[Title]{labels=value format=auto max=100}
::bar[Label]{value=expression color=N}
:::
```

- **Structure:** as for pies: a nonempty bracket title and 1–24 direct `::bar[Label]{value=…}` children (labels
  accept constant `{{…}}`). Bar attributes are `value`, `color` and `show` (#364) only; anything else is a positioned error and
  the chart is not rendered.
- **Scale:** one scale for every bar, from min(0, smallest value) to the largest value (at least 0). Negative values
  are allowed: they go left of a zero line, drawn only when some value is below 0. `max=` (a finite constant
  greater than 0, a number or a constant calc expression) fixes the right end, for "out of" charts; a value
  above it fills its row while its text shows the real number. All zeros draw empty rows, which is not an error.
- **Errors:** an evaluation error or a non-finite value is reported at that bar (its value shows `⚠ message`) and
  no bars are drawn until it is fixed, as with pies.
- **Labels:** `value` (default; `format` takes the `:value` specs) or `none`. With `none` the values stay in the rows,
  visually hidden, so screen readers still get the data in the requested `format`; an error and the `—` of a missing number (#547) stay visible.
  A nonzero value is drawn at least 0.5% of the row wide, so it never looks like 0.
- **Output:** `<figure>` with a `<figcaption>` and a `<ul>` named "Bar chart: <title>", one `<li>` per bar with the
  label, a track and the value, so the data is text. Each track holds an `aria-hidden` SVG built only from computed
  numbers and fixed class names: the server adds it after sanitizing from the figure's `data-active-bar-values`
  (and `data-active-bar-max`), and the runtime redraws it with DOM calls. The list is a CSS grid with subgrid rows,
  so every track starts at the same x and has the same width; the label column takes at most 40% of the width.
  Without subgrid (before Chrome 117 / Safari 16) each row is its own grid with fixed fractions, which keeps the
  tracks aligned. The list has `role="list"`, since WebKit drops list semantics from unbulleted lists. Errors in a
  bar's line are reported at that line, like in pies (#867); errors in the chart's own attributes at the chart.
  Bars inside a hidden `when` are not evaluated until shown.
- **Colors:** every bar is `--active-chart-1` unless it has its own `color=1`…`8`, to highlight one bar.
- **Later:** grouped bars (`stack=none`) and axis ticks. Bars generated from rows are in #365 (below).

### Vertical, stacked and hideable bars (#364)

```markdown
:::bars[Where the money comes from]{direction=up stack=sum format=int}
::bar[10 years]
::segment[Contributed]{value="at(10).paid" color=1}
::segment[Growth]{value="at(10).growth" color=2}
::segment[Lost to fees]{value="at(10).lost" color=6 show="fee > 0"}
::bar[30 years]
::segment[Contributed]{value="at(30).paid"}
…
:::
```

- **Syntax:** a stacked bar is a `::bar` leaf line followed by `::segment` leaf lines, grouped until the next `::bar`.
  This keeps every child a direct leaf of `:::bars`, so no longer fences are needed (a `:::bar` container inside
  `:::bars` would need `::::bars`), and a later generated chart (#365) can take `::segment` lines alone as its row
  template. A `::segment` before any `::bar`, or a `:::bar` container, is a positioned error that says how to write it.
- **Rules:** a bar has `value` or segments, not both; a chart's bars are all plain or all stacked; stacked bars have the
  same segment labels in the same order (one legend), at most 8, with different labels; a segment's color is set once
  (by its first `color=`, else its position) and a different `color=` in a later bar is an error. A stacked bar takes
  only `show`. Every invalid mix is reported at the line that causes it (chart attributes at the chart).
- **Scale:** `stack=sum` stacks positive segments up from 0 and negative ones down from 0; the scale runs from the
  lowest negative stack (or 0) to the highest positive stack, or to `max`, which cuts a stack. `stack=percent`
  normalizes each bar to 100% and needs values of 0 or more (an error at the segment otherwise); `max` is rejected with
  it, and an all-zero bar is empty. Segments are not widened to a minimum size, so a tiny one may not show.
- **Direction:** `direction=up` uses the same layout turned upward: columns share one height, a negative part hangs
  below a zero line across each column, the value is above and the label under each column. The list becomes a grid
  of columns (subgrid rows, so values, columns and labels line up; a flex fallback without subgrid, where each value is
  centered over its column) that scrolls sideways inside the chart when it is wider than the page. While it overflows,
  the runtime gives the list `tabindex="0"` (it keeps its "Bar chart: …" name), so the keyboard can scroll it in Safari,
  which unlike Chrome and Firefox doesn't focus scrollers itself; a chart that fits adds no tab stop. The server HTML
  has no `tabindex`, so the sanitize schema is unchanged (#372).
- **Show:** `show=expr` on `::bar`, `::segment` and `::slice` hides the item when it is 0, live: it gets the `hidden`
  attribute, has no drawing, no text and no place on the scale (pie shares are taken among the shown slices). A legend
  entry of a segment is hidden when that segment is hidden in every bar. A stacked bar whose segments are all hidden is
  hidden as a whole. An evaluation error keeps the item shown, is
  reported at its line, and the item's text (for a segment, its bar's total) shows `⚠ show: message`.
- **Nothing shown (#372):** a bar chart with any `show=` has a status paragraph after its list (and legend), hidden
  while some bar is shown. When every bar is hidden, the list is hidden and the status says "Nothing to show.", on the
  server and live. A chart without `show=` can't be emptied and has no status, so its HTML is unchanged.
- **Huge totals (#372):** a stacked bar's total is summed after scaling, so the layout works near the numeric limit,
  but a total beyond the largest number can't be written: its text is empty and the "; total " before it is hidden.
  The segments keep their values.
- **Output:** a stacked chart's figure has `data-active-bar-stack` and its values as `a,b,c;d,e,f`. Each row is the
  label (with a visually hidden ": "), the track, the parts (one `<span data-active-segment>` per segment, carrying its
  text: "Contributed 70,000", ", Growth 45,000"; visible with `labels=value`), a visually hidden "; total " and the
  total. So each row reads as one sentence, and hidden segments are absent. The legend after the list is a row of
  swatches, `aria-hidden` because each row already names its segments. The SVG of every track is built from numbers and
  fixed class names, after sanitizing on the server and with DOM calls in the runtime. Existing plain charts render the
  same HTML as before.
- **Budget:** bars and segments of all bar charts count toward 2,000 per document (a plain bar 1, a stacked bar its
  segment count), in source order, including hidden `when` branches, like grid cells.

### Generated rows (#365)

```markdown
:::table[Year by year]{from=y0 next="step(row)" until="row.year >= years" limit=41 format=int}
::col[Year]{value=row.year}
::col[Balance]{value=row.balance}
:::

:::bars[By year]{direction=up from=y0 next="step(row)" until="row.year >= years" limit=41 every=5 format=int}
::bar[Year {{row.year}}]
::segment[Contributed]{value=row.paid color=1}
::segment[Growth]{value="row.balance - row.paid" color=3}
:::
```

The problem: a schedule (a balance every year) was written as one definition per year (`y1 = step(y0)` … `y40`)
and one hand-written table row per year, padded with zeros once the plan ended. A generator makes the rows from a
first row and a step function instead, with no list value in calc (§4.8) and no recursion (§4.7).

- **Attributes:** `from` (the first row: a record, or a number), `next` (the row after `row`, of the same type),
  `until` (optional, live), `limit` (required constant, 1–200) and `every` (constant, 1–`limit`, default 1). The cap is
  `limit`, not `max`, because `:::bars` already uses `max` for its scale end, and one name should mean one thing on
  every generated control (`:::table`, `:::bars` and `:::line`).
- **Semantics:** row 0 is `from`. While fewer than `limit` rows exist and `until` is false for the newest row, `next`
  makes another. **The row for which `until` holds is the last row**, like a do-until loop: with year 0 as the first
  row, `until="row.year >= years"` gives years 0..`years`, and a loan stops with the year whose balance reaches 0.
  Without `until`, there are `limit` rows. `every=N` shows rows 0, N, 2N, … and always the last row, so the end of the
  schedule is never skipped. If `until` is still false at `limit`, the rows stop and a status line says "Stopped at
  limit=N rows; until was not reached."; the render gives a warning (examples must have none at their defaults).
- **`row`:** a name bound to the current row inside `next`, `until`, the cells, `show` and label placeholders, and
  nowhere else: `from` gives the first row, so it never sees the current `row` (it reads the document's own `row` if
  there is one, and otherwise says that `row` isn't available there). It is not a document name and not reserved: a document may define its
  own `row`, which the generator's `row` hides inside these expressions (a positioned warning says so); a block local
  `row` hides the generator's. Calc type-checks it as `from`'s type: a field it lacks is an error at compile time, and
  `next` must give the same type (`next must give a record with the same fields as from: …`). It is a run-time value,
  passed to functions like any record argument (`step(row)`); functions themselves stay second-order (CALC-FUNCTIONS
  F5): `next` is an expression, not a function value.
- **Evaluation:** calc compiles the generator once (`session.compileRows`) and evaluates the whole chain within one
  step budget per update, so every step of every row and cell counts toward `maxSteps`. Each new row is finished
  before the next one is made (every field read once; a failing field keeps its error), so a chain of 200 rows never
  nests 200 rows deep, and an error in a field nobody reads is never shown. The runtime recomputes the chain when any
  name it reads changes and rebuilds the rows from the same shared code as the server (`generator.ts`), so the page is
  the same HTML as a fresh render for the same inputs.
- **Page shape:** the number of rows is live, which relaxes "the shape of the page is constant" for these controls
  only. What stays constant: the columns (or segments and colors), the title and labels' text around placeholders, and
  `limit`, which bounds the HTML. A reader's saved inputs therefore always fit, but a table can grow or shrink under the
  reader as an input changes.
- **Errors:** invalid expressions are positioned at their line (generator attributes at the control) and the control
  is replaced by the error. An evaluation error in `from`, `next` or `until` stops the rows there (the row whose
  `until` failed is shown) and shows `⚠ until, row 4: …` in the status line; a failing cell shows `⚠ message` in its
  cell and is reported once per column; a failing bar value is reported at its line and nothing is drawn, as in a
  written chart. Nothing throws.
- **Table output:** `<div class="active-table" data-active-chart="table" data-active-row-*>` around a focusable
  scrolling `<div role="region" tabindex="0" aria-label="Title">` (it scrolls sideways inside itself, never the page),
  a `<table>` with a `<caption>`, `<th scope="col" data-active-cell="expr">` headers, and one `<tr>` per shown row whose
  first cell is `<th scope="row">`; then a status `<p>`. Numbers are right-aligned in tabular figures, on the
  document's own colors, so every style and theme applies.
- **Bars output:** the rows of a written plain or stacked chart (#160, #364), so the server's SVG and the CSS are
  shared. The template is on the figure (`data-active-bar`, `data-active-row-label` as checked JSON,
  `data-active-row-show`) and, for stacked charts, on the legend items (`data-active-segment`). The bar label is a
  template with live `{{expr | fmt}}` placeholders rather than a `label=` attribute, which would be easy to confuse
  with `labels=`, and the stacked syntax is unchanged: one `::bar` line followed by its `::segment` lines.
- **Strings in the `::bar` label** (#605): a placeholder may give a string, such as `::bar[{{row.name}}]`. It is a
  `<span dir="auto">` of plain text and counts toward the 256 KiB of Calc text once per row; a format on it is an error
  at the `::bar` line. Values and `show=` stay numeric. Only the first cells of a row can be strings (`displayColumns`),
  so the label's placeholders are evaluated before the row's values.
- **Budgets:** a table counts `min(limit, ceil(limit / every) + 1)` rows times its columns (and its `good`/`bad`
  conditions and sort key, each a hidden cell per row) toward 4,000 generated table cells per document; a generated chart counts the same rows times its segments (1 for plain) toward the 2,000
  bars and segments of all bar charts. Both are constants, counted in source order including hidden `when` branches.
- **Sanitizing:** `<caption>` and the `data-active-row-*`/`data-active-cell` attributes are allowed; rows contain only
  fixed tags, fixed classes, numbers and text.
- **`rows=`** (#517): a table's rows can be the elements of an array computed in calc, after an optional `from`, under the same
  `until`, `limit` and `every`; when the array runs out first, the table ends with no note. Generated bar charts (plain
  and stacked) and line charts take `rows=` the same way (0.32.0); an empty array is an empty chart ("Nothing to
  show."). Pies have no generated form. The length analysis (CALC-NESTED "Lengths") warns at
  render when `rows` is always empty, and, without `until`, when it can have more rows than `limit` shows.
- **Later:** a `repeat(n, init, f)` built-in for a final value in prose.

#### Tone on a column (#605)

`good=` and `bad=` on `::col` are conditions over `row`, evaluated for every shown row, with the meaning they have on
`:value` (#170): the cell gets `active-tone-good` or `active-tone-bad`, `bad` wins, both are always checked, and an error
in either gives that cell no tone. A cell that shows `⚠ message` or `—` (#547) has no tone. They work on numeric and string columns
and on the row header column.

- **Errors.** A condition that fails is reported once per column and condition, at the `::col` line, with the first row:
  `table "T", column "Net" good (row 3): division by zero`. One that doesn't compile is reported once, and the table
  still shows, without a tone in that column, as a `:value` does. An empty `good=` is an error in place of the table,
  like an empty `value=`.
- **Evaluation.** The conditions are hidden cells after the columns and before the sort key, so they share the rows'
  dependencies, step budget and cell budget.
- **Live updates.** They travel as `data-active-cell-good` and `data-active-cell-bad` on the column's
  `<th scope="col">` (allowed by the sanitize schema), and `generatedTable` builds the class for the server and the
  runtime alike. The renderer and runtime must be the same version, as for units.

#### Column units and a hidden caption (#607)

```markdown
### Surcharge by tier

:::table[Surcharge by tier]{rows=tiers limit=6 caption=hidden}
::col[Tier]{value=row.n format=int}
::col[Income up to]{value=row.cap format=int prefix="$"}
::col[Share of the base premium]{value=row.share format=fixed:0 suffix=" %"}
:::
```

Two additions, so that a hand-written table of amounts under a heading can become a generated one without changing
what the reader sees.

- **`prefix` and `suffix` on `::col`** are literal text around the column's number, as on `::edit`: no Markdown, math
  or placeholders, and written into the cell as text. An empty or whitespace-only text is absent; spaces inside a text
  are kept (`suffix=" %"`). Each has at most 16 characters (Unicode scalar values, so an emoji is one): `column "Net":
  prefix can have at most 16 characters`. There is no table-wide default (`format` stays the only one: the first column
  is usually a year or a name), and `::series`, `::bar` and `:value` do not take them.
- **Numeric columns only.** On a column whose value is a string the render fails with `prefix requires a number` or
  `suffix requires a number`, decided from the column's type like `format requires a number`. A string column can
  already hold any text.
- **Cell text** is prefix + formatted number + suffix, with one exception: **a negative number keeps its sign in front
  of the prefix**, `-$1,234`, not `$-1,234`. The sign is whatever the format writes before the same number formatted
  without a sign, so it is found the same way for every `format` and locale: `-`, `−` (U+2212, as in fi-FI), and with
  it the direction mark an RTL locale puts around the sign (fa-IR writes LRM `−`, ar-EG ALM `-`, ps LRM `-` LRM). That
  whole lead moves in front of the prefix, in logical order, and the browser lays the cell out: the mark still
  precedes the sign and the digits, so sign, prefix and number stay together in the number's direction (checked in
  Chromium on LTR and RTL pages), where `$` glued in front of the mark would land on the far side of the number on an
  RTL page. Where a locale writes the sign inside the number's text there is no lead to move,
  and the text is left as the locale wrote it, between the prefix and the suffix: in the ICU data of Node 22 (2,082
  locale tags, every format) that is only Swahili `compact` (`elfu -1.2`) and Anii `percent`/`pct` (`% -12`). A sign
  is therefore never doubled or lost, and a value that shows no sign (`-0.004` as `0.00`, or `-0`) gets none: a cell
  with units differs from the bare cell only by the two texts and the sign's place. A suffix alone never moves anything.
- **A failing cell** shows `⚠ message` only, without the units, and a missing number only `—` (#547).
- **Unchanged:** `sortBy` reads values, not text; `every`, `until`, `limit` and the cell budget are as before. The
  texts do not count toward the 256 KiB of Calc text: they are constant and bounded (32 characters × 4,000 cells).
- **Accessibility:** the units are part of the cell's text (`<td>` or the row's `<th scope="row">`), so a screen reader
  reads "$1,234" in the cell, as in a hand-written table. No `aria-description`.
- **Live updates:** the texts travel as `data-active-cell-prefix` and `data-active-cell-suffix` on the column's
  `<th scope="col">` (both allowed by the sanitize schema). The runtime reads them once at mount, drops a text the
  renderer would refuse, and builds each cell with the same `cellText` in `cell-text.ts` as the server, so a rebuilt
  row is the row a fresh render gives. **Renderer and runtime must be the same version:** a runtime older than this
  feature ignores the two attributes and drops the units on the first update.
- **`caption=hidden` on `:::table`** keeps the title for assistive technology only. The bracket title stays required
  and stays the table's accessible name: the scroll region keeps its `aria-label`, and the `<caption>` stays in the DOM
  with the `active-visually-hidden` class next to its own (a clipped 1px box out of the flow, so the header row starts
  where the table does). The only value is `hidden` (`unknown caption "none" (use caption=hidden …)`); without the
  attribute the title is shown. The title is constant (`{{constexpr}}` is filled in at render) and the runtime rebuilds
  only the table body, so the caption stays hidden across updates. Use it when a heading or sentence right above the
  table already says what it is; the renderer cannot check that. `:::table` has no hand-written form, so there is no
  other table to cover, and chart titles (`:::bars`, `:::line`, `:::pie`) stay visible.

### Generated line charts (#365)

```markdown
:::line[Balance with and without fees]{from=y0 next="year(row)" until="row.year >= years" limit=51 x=row.year xlabel=Year format=int}
::series[Without fees]{value=row.gross color=3 show="fee > 0"}
::series[With fees]{value=row.net color=1}
::series[Paid in]{value=row.paid color=8}
:::
```

The second half of #365: a schedule is often clearer as lines than as a table. The chart reuses the generator
unchanged (`compileRows`, `generator.ts`): the cells are `x` (when given) and then each series' value.

- **Attributes:** the generator's (`from`, `next`, `until`, `limit`, `every`), `format` (value labels and table),
  `min`/`max` (constants), `x` (a live expression over `row`), `xformat` and `xlabel` (text). Children are 1–8
  `::series[Label]{value color show}` lines with different labels. Everything else is a positioned error.
- **x:** rows are placed at the middle of equal slots, one per generated row, so the spacing follows the row number
  even with `every` (rows 0, 5, 10, 12 are not drawn evenly). `x=` is only a label per row, not a coordinate: it need
  not increase or be evenly spaced, which keeps the chart a picture of the generated sequence (a year, a month
  number, an age). Without `x=` the label is the row number from 0, matching `from` as row 0. About six labels are
  drawn: the first shown row, then rows at least `ceil((count − 1) / 5)` apart, and always the last (it replaces the
  label before it when they would be closer than ¾ of that gap), so labels like "2,030" don't overlap at 375 px.
- **Value axis:** automatic from min(0, smallest) to max(0, largest), both rounded out to a step of 1, 2, 2.5 (from 25
  up) or 5 × 10ⁿ, at least a quarter of the span, giving 2–6 equal intervals. Including 0 matches bars and doesn't
  exaggerate growth. The step is never smaller than the format can tell apart (1 for `int`, 0.01 for `fixed:2`,
  0.000001 for `auto` and `plain`, which show at most six decimals, and for `compact:N` a step that N significant
  digits of the largest number on the axis can show: 1,000 for 12,345 with `compact`; when rounding the ends out
  reaches a larger number, such as 10,050 from `min=9950`, the floor is taken again from those ends), so two labels
  never read the same (#144, #383). When both ends are fixed closer together than the format can show, the author
  chose both numbers, so they are kept and their labels get the least extra precision that tells them apart, up to 15
  digits (#391): more significant digits for `compact` (`min=9950 max=10050` reads 9.95K and 10.1K, not 10K twice),
  more decimals for the others (`int` reads as `fixed:1` and up, `auto` as `fixed:7` and up). Labels that already
  differ keep the format, so `min=0 max=0.5 format=int` still reads 0 and 1. A `compact` axis uses one notation (#408):
  if a tick needs scientific notation, every tick but 0 has it (0, 5E14, 1E15, 1.5E15); so does a number line's axis. The data table keeps the format. A flat series at a fixed `min` steps up by at least 1, and a scale whose rounded
  ends overflow near ±1.7e308 falls back to equal steps instead of failing. `min` and `max` fix an end: both give up to four equal steps, never narrower than
  the format shows; `max` alone (> 0) counts
  round steps down from it (or those equal steps from 0 when nothing is negative); `min` alone counts round steps up.
  Values beyond a fixed end are clamped to it, as bars clamp to `max`. Ticks are always evenly spaced, so the value
  labels are plain HTML spread over the graph's height with `justify-content: space-between`, each centred on its
  gridline, and need no positions in the markup. Halved differences and ticks built in halves keep values near
  ±1.7e308 finite, and a tick is rounded to 12 digits only when that doesn't move it, so a large `min` close to the
  values keeps its span; a scale whose ticks would not be finite and increasing falls back to equal steps.
  Equal steps use fewer intervals when intermediate ticks would round to the same floating-point number,
  preserving both fixed ends and strictly increasing ticks (#383).
- **Drawing:** the server generates values, labels and table rows without building the SVG. Rehype builds it
  once from the strictly parsed values after sanitizing; live runtime updates use the shared drawing builder.
- **Errors and gaps:** a failing or non-finite value leaves a gap in its line at that row; a point with gaps on both
  sides is a zero-length segment with round caps, a dot. A missing number (#547) leaves the same gap with `—` in the data
  table, and nothing is reported. For a failure, the data table shows `⚠ message` in the cell, the status
  line the first problem (`⚠ With fees, row 4: division by zero`, after the generator's own status), and the render
  reports the first per series at its line (x problems at the chart). Unlike bars, one bad value does not stop the
  drawing: a line can go on around a gap.
- **show=:** a document expression evaluated once per update, not per row (a series is either in the chart or not);
  it can't read `row`. While it is 0 the series leaves the drawing, the scale, the legend and the data table (its
  column header and cells get `hidden`). An error keeps it shown, reported at its line and in the status line.
- **Text alternative:** the legend and plot are `aria-hidden`. A real `<table>` (caption = title, x as `<th
  scope=row>`, one column per series) is always in the accessibility tree, visually hidden by CSS. A `<details>`
  "Show data" toggle shows it on screen through `:has(> details[open])`, so sighted keyboard and mouse users get the
  numbers too without any script; browsers without `:has()` keep it for assistive technology only. The table isn't
  inside the `<details>`, because a closed `<details>` hides its content from assistive technology. A screen reader
  user meets the toggle too; it changes nothing for them, which is harmless.
  An open overflowing table is a named keyboard scroll group; its name follows live caption changes
  even when no resize occurs. Closed or fitting tables remain outside the tab order (#392).
- **Output:** `<figure class="active-line" data-active-chart="line" data-active-row-* data-active-format
  data-active-min data-active-max data-active-line-values>`. `data-active-line-values` is `count|rows|series;…` (empty
  entries are gaps; a hidden series is all gaps). The x and series expressions are the data table's
  `<th data-active-cell>` (with `data-active-format` for `xformat`), and each series' color and `show` are on its legend
  entry, so only one attribute is new. `rehypeActivePies` parses the values strictly and inserts the SVG after
  sanitizing; the runtime builds the same SVG from the same `SvgPiece` tree with DOM calls, and rebuilds labels, rows
  and hidden flags from the shared code, so after live changes the figure is the same HTML as a fresh render.
- **Drawing:** one SVG, `viewBox="0 0 1 1"` stretched to the graph (`preserveAspectRatio="none"`) with
  `vector-effect: non-scaling-stroke`, so it fills any width without distorting strokes; gridlines in `currentColor`
  at low opacity, a zero line when 0 is inside the scale, 2.5 px series lines in `--active-chart-N`. The graph is
  12rem tall; x labels sit in one grid slot per generated row (empty slots for unlabeled rows), centred on the point.
  In forced colors the SVG keeps the series colours (like legend swatches) and draws the grid in `CanvasText`.
- **Budget:** the data table is most of the HTML, so a chart counts `min(limit, ceil(limit / every) + 1)` rows times
  (series + 1) toward the 4,000 generated table cells per document, shared with `:::table`.
- **Not included:** point markers (beyond dots between gaps) and a second axis. Years read 2026 with `xformat=plain`
  (#144).

### Flowcharts (#162)

```markdown
:::flow[Title]{direction=down}
::node[Label {{expr | format}}]{id=check shape=diamond active=expr}
::edge[Label]{from=check to=other active=expr}
:::
```

Markdown has no diagrams, and Mermaid needs a third-party script, so active-md has a small built-in flowchart
that keeps the chart invariants: bounded work, sanitized HTML, and an SVG built only from numbers.

- **Structure:** a nonempty bracket title (constant `{{…}}` allowed, as for charts) and direct `::node` and
  `::edge` children only. `direction` is `down` (default) or `right`. Node attributes are `id` (required,
  unique, `[a-z][a-z0-9_-]{0,31}`), `shape` (`box` default, `round`, `diamond`) and `active`; edge attributes
  are `from`, `to` (declared node ids, in any order of declaration) and `active`. An edge label is optional
  (`::edge{…}` or `::edge[ ]{…}`). Anything else is an error positioned at the offending child (the flow title
  and attributes at the flow), and the flow is not rendered.
- **Labels:** plain text, never Markdown or HTML (the bracket's source text is used as is), at most 80
  characters, with at most 4 live `{{expr | format}}` placeholders (the `:value` format specs; `\{{` is a literal
  `{{`, other backslash escapes read as in Markdown, so `\$` is `$` (#605), and placeholders count toward the
  document's 256 label expressions). Each placeholder
  compiles with the session (a compile error is positioned at its child) and renders as the markup `:value` uses,
  `<span class="active-value" data-active-value="expr" data-active-format="…">`, so the runtime's value views
  update it; an evaluation error shows `⚠ message` there, as with `:value`. A node shows at most 3 lines and
  clips the rest; an edge label is one line, clipped with an ellipsis. Full text is in the text alternative.
- **`active=expr`:** nonzero adds `active-flow-on` to the node, edge, edge label and text-alternative item;
  the runtime toggles it. An evaluation error leaves it off and is reported at the child.
- **Limits:** 40 nodes, 80 edges, 12 layers and 8 nodes per layer; going over is an error at the first child
  over the limit (the 41st node, the node on layer 13, the 9th node of a layer).
- **Layout** (pure, in `@vchernoy/remark-active/flow`; O(4 sweeps × (nodes + edges) × log nodes)):
  1. Back edges are found by an iterative depth-first search in source order; a self-loop is one.
  2. Layer = longest-path distance from a source over the other edges.
  3. Order within a layer: source order, then 4 barycenter sweeps (down, up, down, up) over the forward
     neighbors in any earlier (later) layer; ties keep source order.
  4. Slot: as near the mean of a node's predecessors' slots as the order allows (a node without predecessors
     is centered), so a chain stays in one column.
- **Grid:** nodes are HTML `<div class="active-flow-node active-flow-r{layer} active-flow-c{slot} active-flow-{shape}">`
  placed by fixed CSS classes, no inline styles. Node tracks alternate with gap tracks (`grid-auto-rows` and
  `grid-auto-columns` take two sizes), so layer r is track 2r−1 and the gap after it 2r. Cells are 10em × 4em
  with 3em gaps; with `direction=right` the figure gets `active-flow-right` and CSS swaps rows and columns
  (layer gaps are 5em there, slot gaps 2em). A margin after the last slot holds back edges. The figure scrolls
  sideways inside itself (`overflow-x: auto`), never the page. While it overflows, the runtime makes the scroller a
  tab stop named "Scrollable flowchart: <title>" (`role="group"`), as for vertical columns (#372).
- **Edges:** one `aria-hidden` SVG over the grid, whose viewBox is the grid in em with `width`/`height` in em,
  so the scale is uniform and arrowheads keep their shape. Lines start at the source's center (under the opaque
  node) and end at the target's border, computed for each shape. Outgoing edges leave at ports spread along the
  node's side in eighths, ordered by where they head; incoming edges likewise by where they come from.
  An edge to the next layer is straight or bends in the gap; an edge that skips layers runs in the gap beside
  its source's slot; a back edge leaves the node's end side, runs dashed around the margin and enters the
  target's end side. The figure keeps only numbers for it: `data-active-flow-size="layers width"` and
  `data-active-flow-edges` (per edge: source layer and slot, target layer and slot, target shape code, on).
  `rehypeActivePies` parses them strictly and adds the SVG after sanitizing; the runtime draws the same SVG with
  DOM calls if a host's pipeline left it out. The structure never changes after render: the runtime only
  toggles `active-flow-on` (SVG edges by their index, `data-active-flow-edge`).
- **Edge labels** (a simplification of #162, which put them at the path's midpoint): HTML spans in the gap after
  the source's layer, beside the edge where it leaves its source (`active-flow-g{layer} active-flow-c{slot}
  active-flow-p{port}`); a back edge's label sits beside the source in the slot gap (`active-flow-s{slot}`).
  Long labels are clipped; they can overlap when many edges leave one node.
- **Text alternative:** the grid is `role="img"` named "Flowchart: <title>"; after it a visually hidden list
  named "Flowchart steps: <title>" has one item per node with its outgoing edges ("Credit score 640 > 700? →
  yes: Income ≥ 3,000?; no: Rejected"). Highlighted nodes and edges read "(current)".
- **Hidden `when`:** a flow inside a hidden `when` is laid out and drawn, but its values and highlights are not
  evaluated until it is shown.
- **Colors:** `--active-flow-line` (lines and outlines, from `currentColor`), `--active-flow-on` (the highlight,
  `--active-chart-1` by default, yellow chalk in `chalkboard`) and `--active-flow-bg` (node fill,
  `--active-chart-gap`), with dark-mode and forced-colors (`CanvasText`, `Highlight`) variants.
- **Simplified from #162:** edge labels as above; skip and back edges are not routed around other nodes (a back
  edge's horizontal run passes behind nodes in the same layer), and overlapping runs in one gap are possible in
  dense graphs. Diamonds are drawn with CSS clip-path, so their outline is about 2px wide.
- **Later:** subgraphs, other diagram types, a Mermaid subset importer.

### Visuals: number lines, meters, grids, shapes and tone (#167–#171)

These follow the chart rules: the **shape** (axis, range, cell count, labels) is constant, the **values** are live,
and every visual has a text alternative that carries the same data.

- **Number line** (`:::numberline[Title]{min max ticks format}` with `::point` / `::range` children, 1–24):
  `min < max` are constants; `ticks` is a constant step giving at most 50 tick numbers (without it, or with no multiple in range, only the ends).
  Points outside the axis are drawn at the nearer end with a hollow, dashed dot, and ranges are cut at the ends and
  drawn the same way; their text shows the real value. Points cycle colors 1–7, so none matches a range's 8.
  Output: a `<figure>` with the SVG (`aria-hidden`) and a `<ul>` named "Number line: <title>" listing each mark's
  label and value ("0.375 to 0.4" for a range). A mistake in a `::point` or `::range` is reported at its line and shown
  in place of the number line (#872); one in the number line's own options or in the number of marks at its first line.
  An evaluation error is reported at its mark, blanks the other values and removes the drawing until fixed. All number
  lines of a document together have at most 2,000 ticks and marks (#355); one past that shows a positioned error
  instead.
- **Meter** (`::meter[Label]{value …}`, inline `:meter`): a native `<meter>` with `min`/`max` (default 0..1) and
  optional `low`/`high`/`optimum`, all constants inside the range, plus the formatted value as text. The browser
  draws it; `aria-label` is the label. An error removes the meter's `value` and shows `⚠ message`.
- **Grid** (`::grid[Label]{total filled columns color}`): plain HTML cells, `aria-hidden`, with the text "N of M"
  under them. `total` is a whole constant 1–400 and `columns` 1–20 (fixed CSS classes, so no inline styles);
  `filled` is rounded and clamped to 0..total.
- **Tone** (`:value[expr]{good=cond bad=cond}`): adds `active-tone-good` / `active-tone-bad`; `bad` wins. CSS colors
  the value and appends ▲ / ▼ with the alternative text "(good)" / "(bad)", so the meaning isn't color-only. Both
  conditions are always checked; an error in either is reported and gives no tone. Hosts
  can override `--active-tone-good` / `--active-tone-bad`. A generated table's `::col` takes the same two conditions
  over `row` (#605).
- **Shapes** (`::triangle{a b angle}`, `::rect{width height}`, `::circle{r}`): drawn to scale (uniformly into a
  100 × 70 box, after dividing the sizes by the largest, so 1e-300 and 1e300 draw like 1). The triangle's `angle` (degrees, default 90, a live expression) lies between sides `a` and `b`;
  the third side follows from the law of cosines, and a right angle gets its mark. `labels` names the sides
  (1–8 letters, digits or spaces each, checked at render). A text line ("a = 3, b = 4, c = 5, angle 90°") is the
  text alternative; a size ≤ 0 or an angle outside (0, 180) shows the problem there and draws nothing.
- **Drawing:** number lines and shapes share one layout format (`visuals.ts`): primitives (`line`, `rect`,
  `circle`, `polygon`, `text`) with numeric geometry, fixed `active-…` classes and text that is a formatted number
  or a validated name. The server stores it as JSON in `data-active-svg`; after sanitizing, `rehypeActivePies`
  parses it, checks it strictly (`isDrawing`: known tags and attributes, finite numbers, class and text patterns,
  at most 600 shapes), turns it into SVG with escaped text and removes the attribute. A drawing that fails the check
  is dropped. The runtime recomputes the same layout and draws it with DOM calls.
- Visuals inside a hidden `when` are not evaluated until shown.

### Conditional containers (0.2)

Prefer one condition, such as `:::when[rate > 0 and years > 5]`, over two nested `when` blocks when both conditions gate the same content. A callout or `details` directly inside a `when` needs only one extra colon on the outer `when` (`::::when` around `:::note`); only a `when` inside another `when` adds another conditional level. Increase outer fences for each container level, including callouts/details.

Outer fences may be longer than required. Start with five or six colons (`::::::when[…]` … `::::::`) to leave room for adding inner containers later. See [the generous-fence example](../examples/generous-fences.md). A paragraph consisting only of three or more colons produces a positioned warning naming the nearby container that may have closed early and suggesting a longer outer fence or combining conditions with `and`. Code spans and fenced code remain literal; warnings do not repair fences or remove source content.


```markdown
::::when[x != 0]
The reciprocal is :value[1/x].
:::when[x < 0]
…and x is negative.
:::
::::
```

- Any calc expression is allowed, including built-in calls and comparisons. Nonzero shows the block. A condition proven always zero is omitted before serialization; an initially zero live condition retains its wrapper and content with `hidden`. This is visibility, **not secrecy**: source and the global calc program remain available, and live hidden content remains in HTML.
- A nested block is visible only if all enclosing conditions are true. Conditions, value bindings and math in a hidden subtree are never evaluated, and their errors are not reported to the reader or announced. On becoming visible, bindings refresh to current inputs. A failing visible condition hides its block and reports a positioned error outside that block. Visibility changes do not programmatically move focus or use a live region.
- Use longer fences around nested containers. More than eight levels is a positioned structural error even in hidden content.
- A calc block anywhere inside `when` is excluded and reports: "calc blocks can't be inside :::when; definitions are global, use if()". Declare inputs and definitions outside all conditional containers.
- Controls are views of global inputs. Hiding a control never resets its value. A hidden extra amount still affects an ungated global formula; use `total = base + if(useExtra, extra, 0)` to opt out.
- A self-hiding input (directly, through definitions, or through enclosing conditions) produces a positioned error if all its valid controls lie inside the gating block. Add an outside control. Cross-block control cycles produce warnings, not errors; no satisfiability solver is involved.
- Static control analysis caches definition/expression closures and uses the host `maxSteps` budget. Exhaustion is a positioned error. With no controls or gated controls, dependency expansion is skipped.
- There is no `:::else`: use an independent `:::when[not (condition)]`. Independent blocks can overlap. `choose`/`otherwise` and quiz feedback slots are deferred. A condition that can be a missing number is an error (§4.3).

### Inside math

- **`{{expr}}`** evaluates the expression and inserts the formatted value, for example `\frac{ {{stay}} }{ {{people}} }`. In a run of opening braces the placeholder opens at the last two, so `x^{{{n}}+1}` is `x^{` around `{{n}}`; a Calc block right inside a placeholder needs a space, `{{ { y = 2; y } }}` (D1 in [CALC-BLOCKS.md](CALC-BLOCKS.md)). Inner braces count only when the text looks like a block or a record (it starts with `{`, has a `;`, or has a record literal `{ name: …`, #298), so TeX such as `\sqrt{{a^{2}}}` keeps rendering and `{{ 2 * ({ a: 10 }.a) }}` is Calc. Labels follow the same rule. Inside a placeholder, braces, semicolons and pipes in double-quoted Calc strings are text, with JSON backslash escapes; they do not count toward nesting, block shape or format separators. In math, balanced TeX groups that the block-shape rules recognize as grouping keep their literal quotes when the quote-aware candidate would be unclosed or cannot be a numeric Calc expression; for example `\sqrt{{\text{"}}} + \text{"} + {{n}}`, or primes as in `{{f"(x)} \over {g"(x)}}`, since no string can follow a value. Labels do not have this TeX fallback. This holds for a lone `{{name}}` too, including a name defined by a block: Calc never typesets a definition. Authors write the formula in LaTeX and put values in it (D5 in [CALC-BLOCKS.md](CALC-BLOCKS.md)).

Some literal TeX groups with a quote immediately after an operator or opening parenthesis may look like a Calc string in a placeholder (#953). The two meanings cannot always be distinguished: `{{("A} + {B") == "A} + {B"}}` is a valid numeric Calc expression. A candidate read as Calc retains its evaluation or positioned error; the scanner does not retry an invalid Calc expression as TeX. To write literal TeX instead, separate the opening braces with a space: `{ {("A} \over {B") = 1}}`. TeX ignores that space in math; actual live values still use adjacent braces, and labels remain strict.

Localized scientific notation written as multiplication and a power (for example fa-IR `۱٫۲×۱۰^−۷`)
uses a TeX multiplication sign and superscript in formatted math, preserving localized digits and signs (#408).
Inside text-mode commands and boxed labels it retains its escaped textual form.

Negative or compound numeric math substitutions (scientific notation or formatted grouping)
get visible `\left(…\right)` parentheses when immediately followed by `^`. Negative numbers
and scientific notation also get them immediately after a binary `\cdot`, `\times`, `\div`,
`+`, `-`, `*` or `/`; a positive number whose only non-digits are grouping or decimal
separators does not, because `1000 + 2,000` is unambiguous (#139). Plain positive numbers
are unchanged; an equality, unary sign or TeX argument alone does not request parentheses.
Authored parentheses remain untouched. Every substituted value still forms one TeX group
for commands/exponents. Text-mode commands such as `\text`/`\emph`/`\operatorname`, boxed labels (`\fbox`,
`\colorbox`, `\fcolorbox`, including preceding color arguments), and verbatim
labels keep numeric text without injected math delimiters. This is conservative display
context handling, not symbolic algebra or a general TeX parser (#30, 0.5.0).
For other macros that enter text mode only during expansion, generated grouping uses
KaTeX’s built-in `\TextOrMath` to select unchanged numeric text versus mathematical
parentheses at parse time. JavaScript does not expand document macros; KaTeX’s existing
expansion limit still applies to its built-in macros.

**No console-writing commands (#405).** Math refuses `\message`, `\errmessage` and `\show` before
calling KaTeX on the server and during live updates. The formula is shown as escaped source with a red error,
and the author gets a positioned message naming the command. This enforces the rule that document text and
reader values are never logged. Matching uses whole TeX command names, skipping comments and `\verb` text;
commands that merely share a prefix are unaffected. Only what KaTeX takes as literal too is skipped: a `\verb` has to
close on its line, and a `%` with an accent is a character. In some arguments, such as that of `\url`, KaTeX reads `%` as
a character. Which ones depends on the commands around them, so after such a command (`PERCENT_IS_TEXT` in
`tex-source.ts`) the check reads on after every `%`. The nesting limit and live values use the same reader, and are right
whether such a `%` starts a comment or not.

**No macro definitions (#250).** A formula that uses `\def`, `\gdef`, `\edef`, `\xdef`, `\let`,
`\futurelet`, `\global`, `\newcommand`, `\renewcommand` or `\providecommand` is not passed to KaTeX: it shows
its source in KaTeX's error style ("macro definitions aren't supported in ActiveMD math"), and the author gets a
positioned error naming the command when the formula is visible. A macro can build nesting or work that the source
doesn't show, so the depth limit could not bound it. Whole command names are matched as KaTeX reads them (letters
and `@`), skipping `%` comments and `\verb` text, so `\definecolor` or `\letter` are not affected (`texMacro` in
`tex-commands.ts`). The server render and live updates share the check through `renderKatex`.

### Calc blocks

` ```calc ` blocks are not shown to readers. The author's view can show them, with diagnostics.

**Inline shorthand** (`{{x = 100}}` in prose) is not in v1. It may come later as sugar for a definition placed at that point.

## 7. Rendering

1. **Plugin (`@vchernoy/remark-active`):**
   - collects the calc blocks and calls `parse`;
   - replaces directives with nodes carrying the binding;
   - marks `{{…}}` in math nodes;
   - reports diagnostics through vfile messages, with positions that count from the first character after a byte order
     mark, if the document starts with one (#674);
   - outputs: the tree and `file.data.active` (`ActiveData`): the calc `blocks`, the `program`, the `quiz` manifest when requested, and `selections` (the array inputs bound by checkbox groups or multiple selects). There is no separate binding manifest: bindings are `data-active-*` attributes in the HTML.
   - `renderActive(markdown, options?)` runs the whole pipeline and returns `{ html, program, messages, quiz? }`. Its options are `locale` (number formatting), `output` (KaTeX output, MathML by default), `showCalc` (keep calc blocks as code, for an author's view; default false), `limits` (§4.10), `modules` (a `prepareModules` snapshot, §4.1 "Local Calc modules"), `quizManifest` (§7, §8) and `images` (`link`, the default, turns every Markdown image into a link so nothing loads until the reader clicks; `load` keeps `<img>` for trusted hosts).
2. **Server or static render:**
   - calls `evaluate(program, defaults)`;
   - renders controls with their default values, views with computed values, and math with substituted values through KaTeX;
   - the page is complete without JavaScript.
3. **Runtime (`@vchernoy/active-runtime`):**
   - `mount(root, options?): Mounted` reads the calc sources from the rendered `.active-doc` (`data-active-calc`), creates a session and attaches to the controls;
   - options: `locale`, `output` and `limits` (match the render), `initialInputs`, `loadKatex`, and for quizzes `quiz` (the manifest from `renderActive(…, { quizManifest: true })`), `quizSeedSource`, `onQuizAttempt`, `quizState` and `onQuizState` (§8, #301);
   - `Mounted`: `session`, `program`, `settled()`, `resetInputs()`, `quizState()`, `destroy()`;
   - on each change, `session.set(...)` updates only the views that changed, and re-renders only the KaTeX formulas whose values changed;
   - plain DOM, no framework.
4. **Hosts:** course-platform calls `renderActive` on the server and `mount` in the browser; the playground calls both in the browser. The planned React wrapper (`@vchernoy/active-react`) does not exist and is not needed for that.

Runtime initial input restoration (#54, 0.5.0): `mount` accepts a host-supplied
`initialInputs` numeric map. It validates declared model inputs plus all authored control
bounds before the first refresh; accepted entries override browser-restored controls.
Unknown/nonfinite/incompatible entries are skipped. Model-only inputs participate, and
there are no host subscription callbacks during this initial batch. The host stages the
container and awaits `settled()` before revealing asynchronous math or starting persistent
subscriptions. `resetInputs()` uses the original authored defaults in one model reset and
clears stale control validation. No startup initializer/event API or input storage is
implemented; any future initializer contract must preserve accepted restored inputs.
The initial input map accepts numbers, arrays and whole records (#86, #580).
Invalid entries keep their authored defaults. See the host contract in §4.8.

Runtime input inspection (0.44.0, #746): `inspectInputs(root, { locale, limits,
initialInputs }?)` reads the same `.active-doc` program and discovers the same control domains
as `mount`, without changing the DOM, assigning radio names, attaching listeners, restoring
browser control values, evaluating views or loading KaTeX. Calc parsing, session creation and
candidate validation still run under the supplied limits. `locale` and `limits` should match
the renderer. No quiz attempt is initialized; this inspects document inputs, not quiz state.

The result contains `defaults` (all authored numeric, text, array and record inputs), `values`
(the inputs after accepting compatible candidate entries) and `accepted`. Omitted
`initialInputs` means `accepted: true` and default values. With a map, `accepted` is true only
for a complete snapshot with exactly the declared keys, where every entry is accepted and
equals its final value. Missing/extra keys, incompatible values, and selection normalization
that changes an entry make it false. Rejected entries keep authored defaults; valid entries
can still apply, so `accepted: false` does not mean that `values` equals `defaults`. Structured
values are compared through guarded own data descriptors, without invoking host getters or
proxy get traps; inaccessible descriptors fail the exact-value comparison. A root without
`.active-doc` throws the same missing-document error as `mount`.

**Rendering details:**

- **KaTeX:**
  - loaded only when a document has math;
  - MathML output by default (no CSS or fonts needed);
  - HTML output optional where the host ships KaTeX CSS, as course-platform already does;
  - always `trust: false`;
  - never throws (#244, #243). KaTeX parses groups recursively with no depth limit, so a deep enough formula overflows the stack, and that `RangeError` is not covered by `throwOnError: false`. A formula whose `{…}`, `\left…\right` or `\begin…\end` groups nest more than 100 levels deep (`MAX_TEX_DEPTH`) is not passed to KaTeX: it shows its source in KaTeX's error style, and the author gets a positioned error (a warning when only some values would pass the limit). The depth is counted from the source, skipping `%` comments and `\verb` text, so nesting built by macros would not be seen; formulas that define macros, or use a KaTeX internal command (a name with `@`, which is how `\tag{\df@tag}` builds a self-referring macro), are refused the same way instead (#250, §6 "Inside math"), and anything else KaTeX throws still shows the same way through the catch. The server render and live updates share `renderKatex`.
- **Accessibility:**
  - controls have labels;
  - result views use `aria-live="polite"`;
  - errors are announced as text, not only by color.
- **Locale:** for display and reader input, set by the host per document or per reader (open question §13).

### Numeric answer checking (implemented helper, 0.5.0 #48 prerequisite)

`checkAnswer(expected, given, { tolerance = 0, relative = false })` is a pure exported
calc API, not a calc-language function or quiz UI. Hosts separately evaluate expected
expressions and parse responses. It returns `{ kind: 'checked', correct: boolean }`,
or `{ kind: 'invalid', field, message }` for a nonfinite expected/response, invalid
tolerance or nonboolean relative option. Invalid data never silently grades incorrect.
Unanswered responses and answer parsing remain the host/future quiz layer's concern.

Zero tolerance uses exact numeric equality (including +0/-0). Positive absolute tolerance
accepts `abs(given - expected) <= tolerance`. Relative tolerance accepts an error ratio
against `abs(expected)` within tolerance, with inclusive boundaries; expected zero
accepts only zero. It uses floating-point arithmetic with overflow-safe normalization,
without an implicit epsilon or absolute fallback. Tolerance must be finite/nonnegative.
This helper does not draw randomness, assign points, persist answers, initialize seeds,
freeze attempts or provide authoritative grading. The quiz syntax below is implemented (rendered quizzes, §8).

### Pure choice checking (#48 prerequisite, 0.6.0)

`checkChoiceAnswer(choices, givenIds, mode)` is a pure host API alongside `checkAnswer`,
not a calc-language function. Choices have unique nonempty string IDs and explicit
boolean correct flags; submitted IDs must be known and unique. Single mode accepts
at most one selection and awards correctness for any accepted choice. An empty single
response is incorrect; a single question without accepted choices is invalid. Multiple
mode requires the exact accepted set, including a valid empty set. Reordering choices
or selections cannot alter correctness; identity comparisons are case-sensitive.

Each array is bounded by `DEFAULT_LIMITS.maxDefinitions` (2000), and its cumulative ID
length by `maxSourceLength` (65536 UTF-16 code units), checked before hashing. Invalid
configuration/response/mode returns an invalid result identifying the affected field, distinct
from an incorrect valid answer. The helper does not mutate inputs, assign points,
draw randomness, manage attempts, render controls or persist anything.

### Pure seeded choice ordering (#48 prerequisite, 0.6.0)

`shuffleChoiceIds(ids, seed, draw = 0)` returns a fresh permutation of stable IDs.
Version 1 uses descending Fisher–Yates, with the existing v1 seeded integer draws at
counters `draw` through `draw + ids.length - 2` for two or more IDs (none otherwise). Identical ordered IDs/seed/draw are
reproducible across engines. Seed and every used draw must be uint32; reject counter
overflow rather than wrap. Empty/single-ID arrays remain valid fresh permutations.
IDs must be unique nonempty strings; the existing 2000-entry/65536 cumulative-code-unit
budgets apply, with lengths checked before hashing. Invalid inputs return a field and
message. Choice identities and correctness metadata remain the caller's responsibility.

This helper does not draw entropy, change calc inputs, manage attempts or promise a
different order for every different seed. Permutation collisions are valid; a future
Retry policy requiring a visibly changed order must handle repeated permutations.
No quiz UI, storage or points integration is introduced.

### Pure group score aggregation (#48 prerequisite, 0.6.0)

`scoreQuizGroup(results)` accepts already-checked boolean correctness plus optional
numeric points, defaulting to one per question. Explicit weights must be finite and
nonnegative; zero-point questions are valid. Sum in caller-supplied source order and
return earned/max totals plus independent normalized per-question rows. Do not compute
a percentage or invent special pass/fail behavior for a zero maximum. Groups must be
nonempty and contain at most `DEFAULT_LIMITS.maxDefinitions` (2000) results. Invalid
correctness/weights or overflowing totals return an invalid field and optional index,
never a partial score. The helper does not evaluate raw answers, mutate caller data,
assign question identities, choose authoring syntax, freeze attempts, or persist scores.

### Opt-in normalized quiz metadata (#48 prerequisite, 0.6.0)

`renderActive(source, { quizManifest: true })` may return `quiz: { version: 1, groups }`.
Default callers receive no quiz property. Capture source order before directive
transforms/hidden pruning; publish only after an error-free render. Invalid authoring,
conditions, overflowing group point totals or metadata budgets produce no partial
manifest. The option does not change sanitized HTML, initialize seeds or enable quiz UI.

Groups have generated `quiz-N` IDs, submit source locations, outer-to-inner conditional
expressions with their source locations, optional seed-input names, and questions.
Condition expressions come only from `:::when[...]` directive labels; a labelless
container cannot infer a condition from its ordinary body paragraphs.
Questions have document-order `question-N` IDs, type, normalized points and source
locations. Numeric questions carry exact expected-expression source, tolerance and
relative mode. Choice questions carry per-question `choice-N` IDs, raw `labelSource`
Markdown, correct flags and source locations. Label source is untrusted Markdown,
not sanitized HTML. IDs reproduce for the same source order; choice identity is scoped
to its question. Consumers must apply group conditions before including any score.

At most 2000 questions and 2000 choices are captured per document. Captured text and
serialized JSON each have a 65536 UTF-16-code-unit budget; condition depth remains eight.
Returned metadata is independent on every render and is never embedded in HTML.
When this section was written, runtime quiz controls were not implemented; they shipped in
0.7.0–0.9.0 (§8). The manifest itself still does not enable quiz controls on its own.

### Runtime quiz metadata inspection (#48 prerequisite, 0.6.0)

`inspectQuizManifest(value)` is a runtime schema boundary for unknown object data.
It returns `{ kind: 'valid', manifest }` with independent copies of known fields, or
`{ kind: 'invalid', reason }` (`malformed`, `version`, or `too-large`). Root version
must be one; groups/questions/choices and normalized positions, weights, conditions,
answer options and correct flags are validated without coercion. Require unique group
and document question IDs, per-question choice IDs and independent group seed names.
Single selection requires an accepted choice; multiple selection permits an empty
correct set. Validate finite group totals and the compiler's count/depth/text/serialized
budgets before exposing any data. Length checks precede trimming and identity hashing;
unknown extras are not traversed or copied. Getter failures return invalid results.

This inspection does not parse JSON strings, compile/evaluate expressions, prove
current source/session/DOM compatibility, render untrusted labels, initialize seeds,
mount quiz metadata or grade attempts. A structurally valid expression may still be
incompatible with the current calc program; later integration must check that boundary.
No default mount behavior or persistence policy changes.

### Quiz authoring validation (#48 prerequisites)

Before evaluating or pruning `when`, the plugin validates question/submit source order.
Each `::quiz-submit` closes all preceding `:::question` containers since the previous
submit. Empty groups and trailing unsubmitted questions have positioned diagnostics.
Questions and submits must have exactly the same enclosing `when` nodes; each answer
or choice must share its question's conditional context. Complete hidden groups stay
independent, and conditional explanatory content is allowed. Questions cannot nest;
submits belong outside questions; `:answer` and `::choice` belong inside questions.
This pass is iterative and linear in tree size and does not evaluate quiz expressions.

The additional type/control-count validation is available from 0.6.0.
Question containers require explicit `type=number`, `type=single` or `type=multiple`.
Numeric questions require exactly one correctly formed `:answer` and no `::choice`;
single/multiple questions require at least one `::choice` and no `:answer`. These
checks also run before visibility pruning, report at the question source position,
and do not count controls inside nested invalid questions toward their parent.

Expected `:answer` expressions are compiled through the bounded calc session before
visibility pruning, using their exact source labels (including multiplication syntax).
Compile diagnostics retain the answer directive's position, including blockquotes.
This does not evaluate or grade input-dependent expected answers. Answer `tolerance`,
when supplied, must be a nonempty finite nonnegative numeric literal. `relative` is a
boolean flag: bare/true enables relative mode; false disables it. Invalid attributes
are diagnosed at the answer before pruning, matching the pure `checkAnswer` contract.
Omitted options retain its defaults (zero absolute tolerance); grading remains deferred.

Optional `quiz-submit` seed bindings must name a declared calc input. Independent
groups must use distinct seed inputs, and a bound seed cannot have a reader-editable
`:input` control, including controls in hidden branches. Errors retain submit/control
source positions. This validation does not initialize or change seeds.

Single-choice questions must mark at least one choice accepted. `::choice[...]{correct}`
or `{correct=true}` marks an accepted choice; `{correct=false}` does not. Other
correct-flag values are diagnosed at the choice position before visibility pruning.
Single selection may have several accepted choices (any one earns credit in the
runtime, §8); multiple selection requires the exact accepted set, which may be empty. This pass
validates authoring only; the runtime grades responses (§8).

Question `points` is an optional finite nonnegative number (default one), including
zero or fractional weights. It applies to the whole question for every answer mode.
The earlier numeric `:answer[...]{points=...}` form remains an alias for that question;
declare the weight in only one place, even if duplicate values agree. Individual
`::choice` weights are rejected. Validate these attributes before hidden pruning and
report at their original source positions.

Valid quiz directives render as literal source unless the host opts in with
`quizManifest: true` and the document has no errors; then they render as controls
(below). Completed-attempt notification is available in 0.9.0, and restoring quiz state through
`mount(…, { quizState })` since 0.21.0 (#301, §8).

## 8. Quizzes and tests (course-platform)

### Rendered quizzes: Start / Check / Retake (0.7.0, #48; snapshots #301)

With `renderActive(source, { quizManifest: true })` and an error-free manifest:
- `:::question` renders as `<fieldset class="active-question" data-active-question="question-N"
  aria-label="Question N">`;
- `:answer[...]` renders as an empty text input (`inputmode=decimal`, accessible name "Your answer");
- `::choice[...]` renders as a radio (single) or checkbox (multiple) inside a `<label>` that keeps
  its rich label;
- `::quiz-submit[label]{start="…" retake="…"}` renders as a disabled button showing the Check label
  (`data-active-quiz-label`, plus optional `data-active-quiz-start` / `data-active-quiz-retake`) and a polite
  status region, keyed `data-active-quiz-group="quiz-N"`. Without JavaScript the page is as before.

Capture records each directive node's manifest id, so HTML and manifest identities cannot drift.
**Only identities enter the HTML:** expected answers, tolerances and correct flags stay in the
separately returned manifest. The host passes it to `mount(root, { quiz })`, which compiles it
against the mounted session (`compileQuizManifest`), names each single-choice question's radios per
mount and enables the group's button. A missing or incompatible manifest (including one whose ids match
but whose controls differ) leaves the controls inert with a notice, driven by the document as before.

**One button, three states (#301).** *Not started*: the group's questions are hidden (`hidden`); where the
group begins, a plain-text line (`Quiz · 4 questions`, singular for one) and the submit block with the
**Start** button stand in for them (the submit block moves there, and a comment marks its authored place).
*Started*: the questions show with open fields, the submit block is back in its authored place, the button
says the Check label and focus moves to the first field. *Checked*: Check grades the group with
`checkQuizGroup`, shows text feedback per question (`Correct (1 of 1)` / `Not correct (0 of 2)`, with colour
only as reinforcement) and the score (`Score: 3 of 4`), locks the fields and the button says **Retake**.
Retake starts a new attempt (new snapshot, new seed, empty fields) for that group only and focuses its first
field. Text that is not a number is reported, not graded. Labels: the submit's label is the Check label;
`start` / `retake` override "Start" / "Retake".

**Snapshots (#301).** Mounted groups own their questions: the document session never binds views, math or
`when` blocks inside them. Each group has its own calc session from the same program. Its dependencies are
the inputs read, directly or through definitions, by every binding inside its questions, its answer
expressions, its enclosing `when` conditions and its seed. At Start and Retake the group copies the document's
current values of those inputs (and draws its seed) into its session; its questions, expected answers,
conditions and choice order all come from that snapshot, so they stay consistent while the reader, another
tab or the host changes document inputs. When a document value the group reads differs from its snapshot
(the seed aside), the group shows "This quiz uses the values from when you started. Retake to use the new
ones." A group that reads no inputs has an empty snapshot. `resetInputs()` returns document inputs to their
defaults and every group to Not started (answers, feedback and snapshot dropped; focus moves to the Start
button only if it was inside the group).

**Quiz state (#301).** `mounted.quizState()` returns `{ version: 1, groups }`; `onQuizState(state)` fires
after Start, an answer typed or chosen, Check, Retake and Reset (not on mount, restore or a refused Check);
`mount(root, { quizState })` restores. Each group entry has `group`, a `fingerprint`, `status`
(`idle` / `started` / `checked`), `inputs` (the snapshot as `[name, value][]`, seed included) and
`responses` (raw text for numeric fields, so unfinished entries survive; choice ids for choice questions).
The fingerprint hashes everything a saved attempt depends on: the whole manifest group (questions, types,
points, expected expressions, tolerance, choices with labels and correct flags, conditions, seed), each
question's content as authored (its text, with live elements replaced by their expressions and formats, so
values, locale and choice order don't matter), the inputs it reads and the document's calc source. Source positions are left out, so moving the quiz or editing prose
elsewhere keeps the state; editing an answer, a choice, a definition or an input range drops it. The hash
covers the answer key but reveals nothing new: restoring needs the manifest, or in a shared document its
source, which already contains the key. Restoring is per group: an entry with another fingerprint, a
snapshot that does not name exactly the group's inputs (finite values the inputs accept, seed an integer in
range) or responses that do not fit is ignored and the group starts Not started; a `checked` entry recomputes
feedback without calling `onQuizAttempt`, and one that no longer grades is ignored.

**Seeded variants (0.8.0; snapshot #301).** A group closed by `::quiz-submit[...]{seed=name}` owns that declared
calc input. At Start the runtime draws a uniform integer within the input's
declared range, clamped to calc's seed domain `0..4294967295` (the whole domain without a range), into the
group's snapshot, so the group's `rand`/`randInt` expressions, their indirect dependents, bindings and
math update. The seed is never written to the document session (before #301 it was) and `initialInputs`
does not set it. Check never draws. Retake draws again, uniformly among the *other* values when
the range has more than one, so the variant always changes. Entropy comes from `crypto.getRandomValues` with rejection sampling
(at most 64 words, never a biased fallback);
hosts may pass `mount(root, { quizSeedSource })` (a uniform integer in `[0, size)`) for reproducible
attempts. A failed draw (exhausted, throwing or out-of-range source) never starts
an attempt: a failed Start leaves the group Not started and asks again, and a failed Retake keeps the checked result and asks again. A seed range with no integer leaves the group inert.

**Choice order (0.8.0).** In a seeded group, each choice question shows its options in the order
`shuffleChoiceIds(ids, seed, 2^30 + 4096 × questionIndex)` gives for the snapshot's seed. The runtime recomputes
the order after each successful draw (Start and Retake) and on restore. The shuffle uses high counters
so it leaves ordinary low-numbered draws available to author formulas. These counters are not
reserved: `rand` and `randInt` can use them too and draw from the same sequence for the same seed.
The options move between the question's original choice positions, preserving any prose between them;
grading is keyed by choice identity, so it is unaffected. On destroy, each label returns to its exact
authored position and the position markers are removed, so same-DOM remounts retain the original content
fingerprint. A repeated permutation on Retake is allowed. Unseeded groups keep the authored order.

**Completed-attempt notification (0.9.0).** Hosts may supply
`mount(root, { quiz, onQuizAttempt })`. After successful Check has shown feedback, frozen the
controls and entered Retake state, the synchronous callback receives one detached, deeply frozen
`CompletedQuizAttempt`: schema `version: 1`, `manifestVersion: 1`, group identity, actual bound
seed (`{ input, value }` or null), the snapshot `inputs` (`[name, value][]`, #301), accepted responses by question identity/type, earned/max score,
and per-question correct/points/earned rows. Numeric unanswered is null; choice unanswered is an
empty identity array. It contains no raw text, answer key, source or DOM. Initialization, Start,
invalid/hidden checks, Retake (including failed draws), restore and destroy emit nothing. Later inputs,
responses or Retake cannot mutate an earlier completion. Callback exceptions cannot break the
checked UI; asynchronous host work handles its own errors.

The callback reports self-check output, not authoritative grading. Version and positional IDs
are not proof of compatibility with changed source. The snapshot `inputs` hold everything the
group read; restoring what the reader sees uses the quiz state above. Runtime notification performs
no storage or network work; host integration (TypeBridge, course-platform, the playground) is a follow-up.

A complete quiz looks like this (it renders as described above):

````markdown
```calc
input quizSeed = 1
a = randInt(quizSeed, 2, 9)
b = randInt(quizSeed, 2, 9, 1)
```

:::question{type=number}
Сколько будет {{a}} × {{b}}?

:answer[a * b]{tolerance=0}
:::

::quiz-submit[Check]{seed=quizSeed}
````

- Each submit groups preceding questions. The answer modes are numeric checks
  (optional tolerance), single choice (any accepted choice) and multiple choice
  (exact accepted set), with points defaulting to one.
- Draft answers reveal no correctness. Start takes a snapshot; Check freezes answers, the variant and score;
  Retake starts a fresh attempt only for that group. Optional seed bindings draw a runtime-owned
  declared calc input into the group's snapshot at Start and Retake, never on Check.
- The runtime reports completed attempts to hosts through `onQuizAttempt` (0.9.0, above) and exposes
  the quiz state through `quizState()`, `onQuizState` and `mount(…, { quizState })` (#301). Hosts own
  persistence, progress and authoritative grading.
- Numeric `checkAnswer` and seeded calc draws are implemented prerequisites; grouping
  validation checks question types/control counts, and compiles answer expressions, and validates seed bindings, and validates accepted-choice flags and question points.

## 9. Trust levels and security

| | Untrusted (TypeBridge shared links, any author) | Trusted (course-platform authors) |
|---|---|---|
| Functions | Built-ins, document functions and local modules | The same, plus host-supplied Calc modules (`prepareModules`, 0.37.0). Proposed: functions registered by the host (pure, declared arity; §10) |
| Components | Built-in controls and views | The same. Proposed: components registered by the host (React through MDX; §10) |
| HTML in Markdown | Off; output always goes through `rehype-sanitize` | The host decides (MDX is already trusted) |
| Network | Never; remote images load only after a click | The host decides |

**Always, at both levels:**

- no `eval` or `Function`;
- the calc language has no access to the DOM, storage or network;
- the limits in §4.10 apply;
- diagnostics never echo raw HTML.

## 10. Extensibility

Status: proposal. None of these registries or the frontmatter version exist yet. The one host extension point that exists is `prepareModules` (0.37.0), which supplies Calc modules written in Calc ([CALC-REGISTRY.md](CALC-REGISTRY.md)).

The concrete API proposal is in [EXTENSIONS.md](EXTENSIONS.md) (#9).

- **`functions`:** a registry of pure functions `{ name, arity, types, impl }`. A name collision with a built-in is an error.
- **`components`:** a registry for new directive names, in the trusted level only.
- **`formats`:** named formatters, such as `currency:RUB` or `date:short`.
- **Language version:** `active: 1` in the frontmatter. New syntax arrives behind a version. Old documents keep working, and a newer feature in an older version is a clear error.

## 11. Repository and packages

One repository, **`vchernoy/active-md`**, with npm workspaces and one CI:

```
packages/calc      @vchernoy/calc            the language (no dependencies)
packages/remark    @vchernoy/remark-active   the remark plugin (unified, remark-directive, remark-math, remark-gfm)
packages/runtime   @vchernoy/active-runtime  the browser runtime (KaTeX loaded on demand)
packages/cli       @vchernoy/activemd        the activemd command (depends on the renderer only)
apps/playground    the browser playground
docs/              DESIGN.md (this file), CONTROLS.md (syntax reference), CALC-*.md (Calc design notes:
                   arrays, blocks, functions, loops, nested data, records, recursion, the module registry,
                   strings and the lot editor), EXTENSIONS.md (proposal), CHECKBOX-COLLECTIONS.md (research) and
                   RELEASING.md (the first version of a new package)
examples/          example documents, rendered in tests
```

There is no React package: hosts, course-platform included, use `renderActive` and `mount` directly.

- **The `activemd` command** (#537): `activemd check [--json] [--strict] <file.md|-> ...` renders each document with its
  default values, as the Playground does, and prints the messages. Exit codes: 0 without errors, 1 with errors (with
  `--strict`, warnings too), 2 for wrong usage or a document that can't be read. With several files the highest code
  wins. No network, configuration file or telemetry; no document text beyond what a message quotes, and control
  characters are escaped. A document is at most 1 MiB, because the limits in §4.10 bound calculations but not the
  amount of Markdown. It is a package of its own so that sites that render pages don't install it. `npm run check`
  runs it in this repository. Planned: scenario files that check a document with other inputs.
- **Publishing:** to npm on version tags, with provenance. Both apps depend on exact versions, and local development uses `npm link`.
- **Splitting out `calc`** into its own repository later (`git subtree split`) only if it gains other users.

**TypeBridge** adds:

- `@vchernoy/calc`, `@vchernoy/remark-active` and `@vchernoy/active-runtime`;
- the unified stack, loaded only for Markdown documents;
- KaTeX, loaded only when a document has math.

This needs a maintainer decision under TypeBridge's AGENTS.md, recorded in the TypeBridge issue that integrates it.

## 12. Version plan

Status: the original plan, kept as history where later decisions replaced it (lambdas inside built-ins became loop syntax, #451). Releases took another order (0.1–0.38, see [CHANGELOG.md](../CHANGELOG.md) and the status at the top). Shipped: numbers, strings (0.36.0), records (0.21.0–0.22.0) and arrays (0.23.0–0.31.0) with loop syntax; select, radio, checkbox and text controls; generated tables and charts; scored quizzes with single and multiple choice; Calc blocks (0.19.0), user functions without clauses (0.20.0) and local modules (0.37.0). Still planned: booleans as a type, typed declarations, missing values, function clauses, recursion, the React wrapper, matrix and finance built-ins, and units.

| Version | Contents |
|---|---|
| **v1** | Numbers, booleans and text; operators; `if`/`cond`; v1 built-ins; inputs with types, defaults, ranges and missing; single assignment; define-before-use; the three value states; `:input` (number, slider, select, checkbox); `:value`; `{{}}` in math, and formulas typeset automatically; server render and browser runtime; diagnostics; limits; deterministic random |
| **v2** | Lists, map/filter/fold/scan as loop syntax (`for`, `for … if`, `fold … for`, `scan … for`; no lambdas, CALC-LOOPS #451), generated tables, functions with clauses and patterns, `:answer` with scoring hooks, the React wrapper |
| **v3** | Charts from lists (our own SVG), matrix and finance built-ins, units, records, multiple-choice and multi-answer quizzes, opt-in recursion |
| **Not planned** | JavaScript, `eval`, network, mutation, symbolic algebra, computing from LaTeX |

## 13. Open questions

1. **Locale:** do number display and input follow the document (`lang` in the frontmatter) or the reader's browser? Proposal: the document sets it, and the host can override.
2. **Units in v3:** a typed units system (`5 km / 2 h = 2.5 km/h`), or only display suffixes?
3. **Should the author's view show calc blocks inline,** or in a side panel?
4. **Table syntax:** resolved. Generated tables use one `::col[Header]{value=…}` per column over rows from `from`/`next` or `rows=` (#365, #517). A Markdown template row with `for=` remains a proposal.
5. **TypeBridge transliteration:** prose is converted, but calc blocks, directive names, `{{…}}` and math are skipped. The exact token rules live in TypeBridge, not here.
6. **License** for `active-md`: resolved, MIT ([LICENSE](../LICENSE)).
7. **Nested blocks with local scope** (#217): implemented; design and decisions D1–D5 in [CALC-BLOCKS.md](CALC-BLOCKS.md). Blocks work in calc blocks, bindings, quoted attributes and `{{…}}` placeholders.

## 14. Example: the compound-interest lesson (replacing the hand-written component)

This is valid ActiveMD today (it passes `npm run check`). The fuller version, with a pie chart and an aligned
formula, is [examples/compound-interest.md](../examples/compound-interest.md). The original sketch used typed
inputs (`input years: int = …`) and `format=currency`, which are proposals (§4.2, §10).

````markdown
```calc
input principal = 100000 in 0..100000000
input rate = 8 in 0..100        // % per year
input years = 10 in 1..50
growth = (1 + rate / 100) ^ years
final = principal * growth
interest = final - principal
```

Вложив :edit[Начальный вклад]{input=principal step=1000 format=int} ₽ под :slider[Годовая ставка]{input=rate step=0.5 output=none} :value[rate]{format=pct:1} на :edit[Срок в годах]{input=years step=1} лет,
вы получите **:value[final]{format=fixed:2} ₽**, из них проценты — :value[interest]{format=fixed:2} ₽.

$$ P_n = {{principal | int}} \cdot \left(1 + \frac{ {{rate}} }{100}\right)^{ {{years}} } \approx {{final | fixed:2}} $$
````

Optional runtime styles size ranged number controls at mount from min/max, starting value and step precision (3–12 characters, including spare space). A control without both bounds takes at least 8 characters, more when its starting value needs it (up to 12). A formatted box uses the same rules on its formatted text, with a 14-character cap for separators, so a plain and a formatted box of the same unbounded value are equally wide (#267). Width hints are runtime DOM styles, not sanitized renderer output.

The optional `@vchernoy/active-runtime/style.css` also sets `.active-doc math` to prefer locally installed "STIX Two Math", "Cambria Math", then "Latin Modern Math", with generic `math` fallback. It includes no font files and makes no font requests. MathML remains renderable with native browser defaults when consumers omit this optional stylesheet.

`style.css` also keeps math from painting far above or below the document. KaTeX's MathML gives a rule (`\rule`) and a raised, smashed or colored part (`\raisebox`, `\smash`, `\colorbox`) less height than it paints. A formula with one paints only within its own box, or the line it is in, plus 0.5em; a display formula also gets 1em of padding. In running text a rule taller than the line, or a part moved by much more than half an em, is therefore cut. Other formulas have their real height, and the rule leaves them alone. Nothing is cut sideways: where a wide formula goes is up to the host, for example `overflow-x: auto` on `.active-math-display`.

Optional runtime styles provide scoped callout borders, 8% tinted backgrounds and bold coloured titles. Consumers can override `--active-callout-note`, `--active-callout-tip`, `--active-callout-warning`, `--active-callout-danger`, `--active-callout-important` and `--active-callout-exercise` on `.active-doc`. Defaults follow the system colour scheme; root `data-theme="light"` or `"dark"` takes precedence. The playground consumes these defaults without a separate callout palette. Details remain fold-outs with consumer-defined neutral styling.

The playground uses the document style for its toolbar, picker and editor palette. Code stays monospaced. Action and quiz buttons share geometry, as do control groups and question frames in the named themes.

In plain documents, `style.css` progressively enhances the corners of question boxes and control groups with CSS `superellipse(1.5)`. Browsers without support retain circular corners.

Optional document styles (`@vchernoy/active-runtime/styles.css`) restyle rendered controls and boxes without changing the renderer's HTML. A host sets `data-active-style` on any ancestor of `.active-doc`; the supported ids are `sketch` (hand-drawn outlines), `brutal` (neo-brutalism), `notebook` (lined paper), `chalkboard`, `paper`, `technical` and `contrast` (High Contrast). `plain`, a missing attribute and every unknown value render the plain look: the shared rules match only the known ids, so no value leaves style tokens undefined, and document text can never name a style or a CSS value. `ACTIVE_STYLES` (id and label) and `activeStyle(value)` (normalizes a stored value to a known id or `plain`) let hosts build a picker. The 0.12 class `active-sketch` remains an alias of `sketch`, and `sketch.css` imports `styles.css`.

The styles are CSS only: radios, checkboxes, sliders, fields and buttons stay native elements, so keyboard, focus, form semantics and assistive technology are unchanged. Sketch and brutal draw with the document's text colour; buttons paint their own text with `-webkit-text-fill-color` so that `currentColor` (outline and shadow) remains the document ink. Notebook and chalkboard set their own paper or board, text colour, callout and mark palettes, inline code and code block colours, and make host-coloured labels inherit their text colour. Under `forced-colors: active`, radios, checkboxes and sliders return to native drawing; button tilts stop under `prefers-reduced-motion`. The runtime needs no font requests. The playground bundles Caveat 600 (SIL OFL) for Latin and Cyrillic sketch accents. Sketch uses stable, mirrored secondary strokes. Table headers, chart titles and disclosure summaries share the profile font while data cells retain tabular numerals. Standalone toggle labels use the same half-em gap as groups.

Appearance (System, Light, Dark) and density (Comfortable, Compact) are separate browser preferences. Notebook and Chalkboard keep fixed surfaces. Paper, Technical and High Contrast follow the active color scheme. A host may set `data-density="compact"` on a document ancestor to reduce vertical spacing without shrinking touch targets.

Runtime control validation shows a polite live message associated through
`aria-describedby`. Invalid text leaves the accepted model unchanged; the message
explicitly says results use the last accepted value. Correction, accepted peer updates
and reset clear the message. Destroy removes runtime-owned messages and descriptions.

### Playground cancellable rendering (#702)

The Playground's live Edit diagnostics, View and values-sharing validation render arbitrary
source using one dedicated same-origin module Worker. The fixed bundled home-page demonstration
is still a controlled synchronous caller. The worker invokes the unchanged `renderActive`
pipeline, with the existing locale, KaTeX HTML/MathML and quiz manifest options, and returns
only sanitized HTML, positioned diagnostics and the bounded quiz manifest (not the internal
Calc program). The Worker condition on the dependency resolver selects the parser's DOM-free
character-reference decoder, compatible with a Worker in dev and in the static build.

The host refuses Markdown over 1,000,000 UTF-8 bytes (the same limit as shared source), before
sending it; the source is still editable and saved as before. A worker's combined JSON result
must fit 8 MiB with at most 2,000 diagnostics, checked before posting it. No partial/truncated
render is mounted. These are Playground host resource limits, not changes to the syntax or
renderer package. The independently scheduled startup deadline is 10 seconds (includes module
transfer and development server optimization). Once the Worker is ready, the host allows 3.5
seconds for the entire render request and response. This work deadline follows the bounded
parser evidence in [#678](evidence/678-markdown-parser.md): ordinary 8 KiB input took
about 128 ms, while a 16 KiB nested-image fixture exceeded 3.5 seconds. It is a responsiveness
policy, not a guarantee that every large valid document fits or that a suspended/background tab
runs timers precisely. A timed-out, failed or superseded Worker is terminated; the next valid
render starts a new one. There is at most one outstanding job and one identical completed
result cached. Editing immediately cancels obsolete work before the debounced next check; the
source revision and mode also gate every UI update.

Pending and refused View requests leave the last completed preview visible but inert, with
explicit status; Reset values and Share with your AI are disabled until the current source
mounts. Source, selection, undo and local autosave are not changed on failure. Diagnostics from
a prior revision are not navigable. A source-only share link remains available; a link including
values must successfully validate the current source, or it is refused rather than sending stale
values. The async share path checks source and consent before and after encoding; Share with
your AI uses the current mounted manifest and keeps its synchronous clipboard preparation.
There is no synchronous Markdown fallback when Worker loading is blocked.

**Scope:** these limits do not make browser process memory or main-thread DOM mounting
hard-bounded. Mounted Calc sessions still use the existing Calc budgets and execute on the
UI thread. The synchronous renderer API, other hosts (TypeBridge, Course Platform, CLI,
static export) and their resource policies are unchanged; each needs its own reviewed
isolation design. The worker does not execute document code, relax rendering sanitization or
send document text to a server, and the production CSP is unchanged.

### Playground reader state (#8)

Accepted inputs, including ordered arrays, whole records and model-only inputs, stay in memory across Edit/View
remounts while source is unchanged. Reset values restores authored defaults and clears
validation. Editing source or loading an example in place discards reader state. Reader values
never rewrite source. Share links carry authored defaults unless the sender ticks **Include my
values** (#293), which is off on every visit so personal numbers never travel by accident. Like
**Include my quiz answers**, it is also cleared by a source edit or an in-place example (#352): the
choice belongs to the document the reader opted into sharing, and an Edit/View switch on unchanged
source keeps it. The link includes the accepted values from `allInputValues()`, even unchanged
defaults and empty selections. Quiz seeds are excluded. Sharing directly from Edit before the first
View validates any saved inputs against a temporary mounted copy.

**Snapshot transport (#559).** The Markdown stays in `#doc=`. Numeric inputs keep the legacy
`&in=` base64url JSON object so old readers restore them. Structured inputs use a separate
`&s=` part. The writer takes the shorter of UTF-8 JSON (`j.`) and deflate-raw JSON (`d.`),
with the prefix followed by unpadded base64url. The envelope
`{"v":2,"values":[["lots",[2,1,2]],["point",{"t":"rec","fields":{"x":1,"y":2}}]]}`
follows session order. Arrays preserve order and duplicates, while bound selections already
have canonical values. Records carry an explicit tag at every level. The runtime remains
responsible for supported input shapes, numeric bounds and option domains.

Both parts together allow up to 1,000 entries and 64,000 encoded value characters.
The structured payload allows 500,000 uncompressed bytes, depth 200 and 100,000 value nodes.
Encoding fails visibly when the inputs cannot fit. Readers reject damaged envelopes, duplicate
input names across parts and unsupported versions. They skip incompatible entries and unknown
value tags individually. The status line reports damaged snapshots or names affected by
validation. Opening a shared document preserves the recipient's saved draft and values.
Reset restores the authored defaults. Anyone with the link can read the included data.

Quiz progress (#318) is kept like reader values: across Edit/View remounts while source is
unchanged (`mounted.quizState()` passed back as `mount(…, { quizState })`), discarded by a source
edit, and returned to Not started by Reset values. **Include my quiz answers**, shown only for
documents with a quiz and also off on every visit and after source edits or replacement, adds that state to a share link as `&quiz=`:
the runtime's `QuizState` JSON, deflate-raw compressed, then base64url (at most 64,000 characters,
500,000 bytes inflated; Share link refuses state that would not fit). It holds each started
group's snapshot, so the recipient sees the same questions (seeded variants included), the
reader's answers and, for a checked group, the result, which the runtime recomputes without
calling `onQuizAttempt`. The snapshot can include calculator values the quiz reads, so it travels
only with this box ticked, whatever Include my values says. Unticked, recipients start every quiz
fresh. The recipient's runtime validates the state against each group's fingerprint: state from
an edited document, or damaged state, is dropped and the status line says the quizzes start
fresh. Parts a link does not know are ignored.

Since #203 accepted values also survive a reload in the same browser. They are kept in
localStorage under one key per context (`active-md.playground.inputs.v1:draft` and one
per named example), so examples are isolated from one another and from the draft. Numeric
values keep the original `inputs` field. Structured values add the same v2 envelope in `state`.
The local entry allows 2,000 inputs and 500,000 JavaScript code units. Each
entry records a fingerprint of the exact source it was chosen for: a different source
ignores it, and the runtime's `initialInputs` validation drops values that no longer fit
the schema or a control's range. Editing source, Reset values and loading an example in
place (the default example into the draft, or the example already shown) remove the entry, so
authored defaults also return after the next reload. Opening a different named example
leaves every entry alone: that example comes back with its own saved values when its
source still matches.

The **Examples** picker lists every file in `examples/`, bundled at build time
(`import.meta.glob` in `apps/playground/src/examples.ts`); nothing is fetched at run time,
and an unknown `?example=` name resolves to nothing. Labels, order and groups come from
`examples/README.md`, which CI already requires to list every example: each link's text is
its label, and the `##` heading it is listed under is its group, shown as a labelled
`<optgroup>` separator (Tech, Finance, Math and science, Toy examples, then Controls and
syntax). The default, `examples/compound-interest.md` (in Finance), is not listed first,
but it is what the Playground shows without a draft; there is no separate built-in sample. The earlier names `?example=sample` and
`?example=api-rate-limit` still resolve. On the regular Playground the default example
replaces the draft in place after confirmation, as the old Example button did. Any other
example opens at its own `?example=` address, so the regular draft
is kept; leaving an edited named example asks first, because its edits are tab-local.
Choosing the example already shown resets it to the authored text (after confirmation).

**Copy AI instructions** copies a fixed writing prompt with the public
`https://vchernoy.xyz/active-md/llms.txt` reference. It never reads the current document,
reader values, answers or URL. When clipboard access fails, a dialog selects the same prompt
for manual copying. No request is sent to a model or to the reference site.

**Share with your AI** (#639, View only) copies what the reader sees as plain text for an AI chat: the title; every
input with its exact value, its label and, if it changed, its default; every visible `:value`, live `{{…}}` in a
formula, meter and grid; one line per different `:::when` condition; and the rows of generated tables, charts and
flowcharts, at most 20 each, then a count. It reads the mounted page, so numbers are formatted as shown. Outputs inside
a hidden `:::when` are left out, and a condition found only inside one reads as not checked. A pie with `labels=none`
gives the numbers it is drawn from. A constant-false `:::when` isn't on the page, so it has no line. Formulas and names
that never appear on the page stay out, except inputs without a control and the condition text. Quiz questions and
answers are left out, and so is any input that has no control outside the quiz, since it could give an answer away; a
line says so. The text is copied locally; without clipboard access a dialog selects it.

The playground shows a horizontal-scroll hint when display math exceeds its viewport.
Overflowing formulas get keyboard focus and an associated description; narrow formulas
do not add tab stops. Resize, live rendering and font loading refresh the cue, and
mode changes disconnect its observers. This is a host affordance, not serialized output.

The default example gives its compound-interest controls explicit labels with units.
Labeled controls in prose remain inline on desktop and use compact aligned rows at
560px and narrower; number widths remain bounded and slider readouts stay in the row.
This host CSS does not change the renderer or saved reader state.

### Named prose colors (#9, 0.5.0)

`:mark[important text]{color=red}` wraps inline Markdown in a sanitized span.
The required color is exactly red, green, blue, orange, purple or gray; other
attributes and CSS color values are rejected with positioned diagnostics.
Emphasis, code, safe links and inline math retain their normal rendering.
The optional runtime stylesheet maps these names to light/dark theme tokens
`--active-mark-<name>` on `.active-doc`, following system preference unless root
`data-theme` explicitly selects light/dark. Hosts may override tokens in their CSS;
documents cannot provide CSS. Without the stylesheet, the text remains readable
with the host's ordinary text color. Extension registries remain deferred.

### Runtime quiz expression compilation (#48 prerequisite, 0.6.0)

`compileQuizManifest(value, session)` first inspects unknown metadata, then compiles
its conditions and numeric expected answers against a trusted calc `Session`. Reject
programs with error diagnostics, seeds that are not declared inputs, and expressions
with error diagnostics. Failures are all-or-nothing, with a reason and, where available,
group/question identity and the original manifest source position. Numeric expression
failures use the question location; condition failures use the condition location.
Successful preparation returns an independent normalized manifest, group-ID condition
maps (outer-to-inner), and numeric-question-ID answer maps. Repeated expression text
is compiled once per call using the supplied session's existing compiler limits.

Compilation calls no expression evaluation, input mutation, reset, or subscription.
Prepared expressions remain bound to that session and observe later input changes;
current evaluation errors remain a later consumer's responsibility. Schema/name
compatibility does not prove matching document source, DOM, reader-control exclusion,
or author provenance. Choice labels stay untrusted Markdown. This adds no mounting,
seed initialization, entropy, quiz UI, submission, scoring, attempts or persistence.

### Runtime group self-checking (#48 prerequisite, 0.6.0)

`checkQuizGroup(prepared, groupId, responses)` checks one trusted, unchanged
`compileQuizManifest` result against a host-owned map of parsed finite numeric values
or choice-ID arrays. It is not an unknown-object deserializer or response text parser.
Evaluate group conditions outer-to-inner: zero returns `hidden` without inspecting
responses or evaluating answers; errors/nonfinite conditions return `invalid`.
Visible groups reject foreign response IDs, wrong response types and invalid selections.
Missing numeric responses are incorrect; missing choice responses use an empty selection
under the existing choice-checking contract (including an empty accepted multiple set).

Evaluate numeric expected expressions against their current session, apply the existing
numeric tolerance/choice-identity checkers, then aggregate source-order question weights.
Configuration, expected-evaluation or response errors never become incorrect answers
or partial scores. A `checked` result contains group/question IDs, correctness, earned
and maximum points in fresh detached rows; later input/response changes do not rewrite it.
This is a point-in-time self-check, not a managed/frozen attempt or authoritative grade.
It writes no seeds/inputs, subscribes to nothing, changes no DOM and adds no Retry,
response parsing, quiz UI, persistence or host snapshot protocol.

### Numeric select controls (#87, 0.6.0)

`:::select[Delivery]{input=delivery}` contains 1–256 direct
`::option[Standard]{value=10}` leaf directives. The group bracket is a required
visible accessible label, unlike edit/slider's optional accessible-only labels.
Option labels are safe flattened text; values are finite numeric literals, with
zero/negative/decimal values allowed and numeric duplicates (including ±0) rejected.
The select accepts `input`, `options`, `size` (#566), `multiple`, `apply`, `require` and `message` (radio: the same
without `size` and `multiple`); see [CONTROLS.md](CONTROLS.md). Options accept only `value`. Empty groups,
non-option children, out-of-model-range values and a missing calc default are
positioned errors. A mistake in one option is reported at its line, a repeated value at the second option; what
concerns all the options (their number, a missing calc default, other controls of the input) at the control (#872).
So it is in radio and checkbox groups. Defaults/reset belong in calc; no first-option inference or
mount-time default writes. Native single-select HTML works before runtime mount.

Selects sharing a binding must have identical value sets, though labels/order may
differ. The mounted runtime rejects values absent from any select's options,
including public session setters, numeric peer edits and restored snapshots; invalid
restored bindings retain the calc default. Accepted initial values are applied before
views/conditions refresh without synthetic input/change events. Browser-restored
select values use the existing restoration precedence. Numeric peers stay synchronized;
reset restores calc defaults and destroy removes handlers. Pure calc APIs and interval
proofs remain based on model ranges, not widget option domains. Select uses native
change/keyboard behavior and adds no persistence or
network. Host integration and checkbox controls remain separate work; this is
available from 0.6.0.

### Numeric radio controls (#85, 0.6.0)

`:::radio[Delivery]{input=delivery}` uses the same `::option[Label]{value=number}`
syntax and numeric choice rules as a dropdown. Radio groups and dropdowns bound
to the same input must offer the same numeric values. Option order and labels
may differ. Native radio buttons are labeled and grouped under a visible legend.
The calc default determines the initially checked option and the reset value.
A saved value that is no longer offered falls back to the calc default. On mount,
each group gets a distinct native name for keyboard navigation and independent
mounts. Accepted changes synchronize other controls through the session.

Unsupported `:radio` and `::radio` forms stay literal text and receive a positioned warning
pointing to `:::radio` with `::option` children (#412). Their literal labels do not run nested
value directives or math bindings, including inside quiz questions.

Unknown container directives inside quiz questions restore literal titles and bodies; their nested
value directives or math do not count as live display dependencies. Supported callout/details content
remains active (#412).

Unhandled leaf directive forms also restore literal source, so their label children do not run or
count as quiz display dependencies. Supported quiz-choice labels keep their active children (#412).

Unknown inline directives restore their entire source literally; nested value directives or math do not
run or count as quiz display dependencies. Supported inline marks still render active children (#412).

Unsupported `:select` and `::select` forms also stay literal source; nested value directives and
math in their labels do not run, including inside quiz questions (#412).

### Compile-time numeric control attributes (#123)

Radio and select option `value`, and the `min`, `max` and `step` attributes
of numeric controls, accept finite literals or expressions that Calc proves
constant under its limits. Quote expressions containing spaces: an unquoted value ends at the
first space, and `{value=min(a, b)}` gets a positioned error naming the attribute and its quoted
spelling (#163), wherever a directive takes attributes. Unquoted values containing `<`, `>`,
`=`, quotes or backticks also get a positioned quoting hint (#172). A live input,
or a definition that still depends on one, cannot determine these attributes.
The resolved numbers follow the same range, default, positive-step and
unique-option rules as literals. Input declaration defaults and both range endpoints
also accept proven finite numeric constant expressions. Declaration expressions see
only preceding definitions, including across blocks; defaults of other inputs never
prove constancy. The `in` keyword and `..` token delimit the expressions. Existing
precedence and parenthesized multiline expressions apply, so `-2^2` means `-(2^2)`.
All references/calls are validated before lazy simplification; missing, forward and
self references remain errors even in discarded branches. Resolution shares a bounded
proof budget across declarations and reports positioned errors for dynamic results,
evaluation failures or exhausted limits. Quiz metadata retains its existing grammar.

For example, define model metadata once and reuse it in controls:

````markdown
```calc
limit = 100
initial = limit / 2
input amount = initial in -limit..limit
```

:slider[Amount]{input=amount min="-limit" max=limit step="limit / 100"}

:value[amount]
````

````markdown
```calc
limit = 10
increment = limit / 5
input amount = 2 in 0..10
input plan = 2
```

:slider[Amount]{input=amount min=0 max=limit step=increment}

:::radio[Plan]{input=plan}
::option[Standard]{value=increment}
::option[Plus]{value="increment * 2"}
:::
````

### Constant control labels (#128)

Explicit edit and slider bracket labels, radio and select group labels, and
their option labels accept `{{expression}}` and `{{expression | format}}`. The
format choices are shared with math and `:value`. Use `fixed` as shorthand for
`fixed:0`. Calc must prove a finite numeric
constant. Any direct or transitive reference to an input is rejected even if
simplification could remove it. Labels use the ordinary localized numeric
format and are computed before mounting.

A computed array counts as a whole: if any element reads an input, a label can't
use the others either; name the text on its own instead.

A string that reads no input is a constant too (#605): `{{name}}` prints its
text, normalized as in `:value`, and never as Markdown or HTML. A format on it
is an error (`format requires a number`). This covers every constant label:
controls, groups, options, column headers and the titles of tables,
flowcharts, number lines and the other visuals. The text counts toward the
256 KiB of Calc text at render, and a generated chart's segment name counts
once for the legend and once per row that can show it. The runtime never
rewrites these labels, so it doesn't count them.

In an option label, `value` is that option's declared, validated number. It
shadows an authored name only inside expressions in that option's label.
Group and numeric control labels use ordinary Calc names.

```markdown
~~~calc
base = 100
input plan = base in base..(base * 2)
~~~

Base price in prose: :value[base]{format=fixed:2}.

Base price in math: $b = {{base | fixed:2}}$.

:::radio[Plans starting at {{base | fixed:2}}]{input=plan}
::option[Basic — {{value * 12 | fixed:2}} annually]{value=base}
::option[Plus — {{value * 12}} annually]{value="base * 2"}
:::
```

A label using interpolation is plain text. Markdown punctuation in it is
printed literally. Write `\{{` to display literal opening braces. Backslash
escapes read as in a label without interpolation (#605): `\$` is `$`, `\*` is
`*` and `\\` is one backslash, so `\\{{x}}` is a backslash and a placeholder.
A placeholder's own source is never unescaped, with one exception. In a GFM
table cell a bare `|` ends the cell, so the format separator of a directive
label there is written `\|`, as GFM reads it in the rest of the cell:
`:edit[Price in {{last \| plain}}]{input=p}`. Outside a table `\|` is not a
separator. An invalid
or unclosed expression leaves the original label text visible and reports
an error at the label's source position. Each interpolated label is limited
to 4,096 source characters or the host's smaller Calc limit. A document has at
most 256 label expressions (§4.10); the next one is an error ("document exceeds
256 label expressions"). Each uses the normal Calc evaluation limits.

Inline numeric bracket labels still supply only the accessible name.
Standalone edit and slider bracket labels are visible as well. Selection and
reset do not change any interpolated label.

### Live values in chart titles and labels (#240)

Chart titles (`:::pie`, `:::bars`, `:::line`) and the labels of written slices, bars and segments and of line series
may show live values: `:value[expr]{format=…}` and `{{expr | format}}` with a non-constant expression. Before, a
`:value` there showed the expression's source (with a warning since #254) and a non-constant `{{…}}` was an error.

- **Which labels.** Only these. Control, option and group labels stay constant (#128): an `<option>` holds only text,
  and a control's label is also its `aria-label`. Number lines, flowchart titles, table headers, generated-bar
  segments and shapes are unchanged; their nested `:value` still warns. A control directive nested in any label warns.
- **Markup.** Each live value is `<span class="active-value" data-active-value="expr" data-active-format="fmt">`, the
  markup flow labels already use for their placeholders, so the runtime's ordinary value views update it. The rest of
  the label is text nodes; label source never becomes HTML, and the spans pass the existing sanitizer schema. A label
  without live values goes through `controlLabel` as before, so its HTML is byte-identical; constant `{{…}}` is still
  filled in at render. A label with live values is taken as written (as labels with `{{…}}` already are), with
  backslash escapes read as in any label (#605).
- **Strings** (#605). `{{expr}}` and `:value[expr]` in these labels may give a string, with the rules of `:value`:
  plain text in a `dir="auto"` element (isolated, so an RTL name doesn't reorder its label), CR and CRLF as LF, NUL as
  U+FFFD, and `format requires a number` for any format, reported like a value that doesn't compile. A string is always
  a live span, even when it is constant, so its text has the same markup and the same place in the runtime's budget
  as in `:value`. It counts toward the 256 KiB of Calc text once for each place the page repeats it: a stacked
  segment's name in the legend and once per bar, a line chart's title and series labels in the figure and again in the
  data table (an `aria-label` copy isn't counted). Past the limit the span shows the limit's message. When other text
  is released the runtime retries it, and then rebuilds the texts that name it.
- **Text alternatives.** A bar's or slice's list text and a line chart's caption, legend and column headers contain
  the same spans, so they update with the label. Three places hold label text that isn't markup, and the runtime
  rebuilds them after the value views run (views update in document-scan order, value views first): the
  `aria-label` of a pie's graphic and a bar list ("Pie chart: …", "Bar chart: …", a view on the caption, since a
  figure's own view tracks the figure's visibility), a stacked bar's per-segment text ("Saved 25 1, Growth 2"), which
  reads the legend's segment labels on each update, and a line chart's status, which names a series by its current
  label. Those views also depend on the label expressions, so a change that reaches only a label still updates them.
  The runtime's HTML stays the same as a fresh server render after any change (tested per chart kind).
- **Identity.** Stacked segments must match across bars and line series must differ; a live label is compared by its
  source as written (trimmed), not its current text, so the check doesn't depend on input values (#392). This is by
  design: `::series[S {{n}}]` beside `::series[S 3]` is accepted and reads `S 3` twice while n is 3, and
  `S {{n}}` and `S {{ n }}` are different labels. A server warning for labels that happen to read the same would hold
  only for the initial values (and never in a hidden branch), so there is none. Only bar 0's segment labels are
  rendered (the legend); a later bar's segment label with the same source is not evaluated, charged or reported again.
  A refused live label retains that same identity, including after a source or expression-limit error (#411).
- **Messages.** A diagnostic that names a chart, bar, segment, slice or series quotes a live label's source
  (`slice "A :value[x / y]": …`), not its current text, which may be `⚠ …` or empty in a hidden branch (#392).
- **Errors.** A value that fails at evaluation shows `⚠ message` in its span (class `active-error`), live, and is
  reported at the `:value` (or at the label for `{{…}}`) when the chart is shown. A `:value` that doesn't compile or has
  an attribute other than `format` is a fixed `⚠ message` with no binding. An invalid `{{…}}` leaves the label's source
  visible and is reported at the label, as in control labels. Both compile problems are reported whether or not the
  chart is shown, since they don't depend on values (#392). Inside a hidden `when` branch, values that compile render
  empty, with no evaluation diagnostics, and fill in when the branch is revealed.
- **Budget.** Each live value and each `{{…}}` of such a label counts toward the 256 label expressions per document,
  once per rendered label: a stacked chart's repeated segment labels count once (#392).

### Optional static Python code coloring (#698, 0.40.0)

Ordinary fenced code remains literal: no Calc substitutions or execution. A host that
approves the resource model for authored documents can opt in to `highlightCode: true`;
the existing remark pass attaches a fixed sanitized marker to original nonempty `python`
or `py` code nodes with no fence metadata. Default synchronous renderer HTML and the
Calc/runtime semantics are unchanged; the marker itself is plain server output, not
colored HTML. The separate runtime highlighter is a lazy browser enhancement of the
mounted DOM, never automatic during `mount`. The Playground offers a local-author
checkbox (off on each visit and disabled on imported share links). Do not opt in for
untrusted general rendering at this stage.

Only request the shared local module worker if a bounded marked fence is present.
This first slice uses one registered Python grammar with pinned Lowlight/highlight.js;
unknown languages are never guessed/fetched. Per-block limit 2,048 UTF-8 bytes including
rendered newline, 192 UTF-16 units per line, 80 split lines; reserve at most eight
blocks and 8,192 bytes per document. The host and worker independently validate input
and replies. Worker tree walk caps 512 nodes / depth 24; only bounded text/role pairs
from a fixed palette leave the worker. The client checks exact original text and
constructs text nodes and fixed-class spans only. Timeout, malformed output, unavailable
Worker, changed text or selection leave plain code. Worker stage external deadline:
350 ms per request including asynchronous startup, 1,200 ms total; one outstanding
request / worker per revision, terminate on error/abort/expiry/completion. A new same-root
enhancement supersedes its old worker; the host must also abort on replacing/hiding
or unmounting. No source or new executable payload is logged or sent to an external site.

Long-document coverage (#717, 0.41.0) is a separate opt-in
`highlightCode: 'viewport'` renderer + runtime `mode: 'viewport'`. Discovery is capped at
256 eligible original code nodes / 128 KiB; it is not tokenization. With the host's AbortSignal
and IntersectionObserver, documents beyond the original eager budget schedule only blocks
near the viewport (150 px margin) after 120 ms quiet time. Use one live worker/request at a time,
with the unchanged input/token/depth and 350 ms request / 1,200 ms burst deadlines and 8-block /
8 KiB burst cap. Long-view worker loading is a source-free readiness exchange (ID 0) capped at
600 ms inside the same 1,200 ms burst and cumulative active time. Each source request still
has its own 350 ms deadline after readiness; source-free startup never spends a source attempt.
The revision consumes at most 128 attempts, 64 KiB attempted source, 32 worker
bursts, 6 seconds of active worker-stage elapsed time, and 8,192 inserted DOM nodes.
Canceled, rejected, selected and failed attempts are not retried; no eviction or replacement
of active selection. Leaving the viewport cancels a running request, tab hiding stops active
work, and host revision cancellation disconnects observers and timers. Timeout/failure or
exhaustion ends work; remaining blocks stay plaintext. Without an observer or lifetime signal,
or for documents within the eager budget, use the original finite pass. This mode is only for
trusted approved documents, and it gives no guarantee that every fence will be colored.

Lowlight's regular expressions can allocate or compute internally before the output
budget; a browser timer and Worker are **not** a hard memory, realtime CPU or OS-provided
sandbox. Do not use this as arbitrary untrusted document execution/highlighting permission.
SSR remains plain and enhancement follows hydration. Existing exporters don't load a
worker; optionally serialize already-computed *static* spans with CSS. The actual
Course Platform/TypeBridge and interactive export integrations require their own tests.
See [runtime API](../packages/runtime/README.md#optional-static-python-coloring-0400-698)
and [bounded-worker research](evidence/698-lowlight-worker/README.md).

### Playground Content Security Policy (#321)

The playground page carries a Content Security Policy in a `<meta>` tag:
`default-src 'self'; script-src 'self'; connect-src 'self'`, with inline styles allowed (KaTeX
and the runtime set style attributes), `data:` images and fonts (the favicon), and no plugins,
`<base>` changes or form submissions. Only the playground's own bundled scripts run and the page
can contact only its own origin, so the document and the reader's values stay in the browser even
when the host adds a script. vchernoy.xyz is served through Cloudflare, whose Web Analytics injects
a beacon from static.cloudflareinsights.com into every page; the browser refuses it on the
playground before any request is made, while the rest of the site keeps its analytics. A meta
policy cannot set `frame-ancestors` or reporting, and GitHub Pages cannot send headers, so those
stay unset.

### Playground demo entry (#181)

`?example=api-rate-limit` selects a known bundled example in the existing Playground; `/demo/` remains an alias serving the same shell. Unknown example IDs fall back to the ordinary Playground (including its saved draft). The recognized entry opens `examples/api-throughput.md` in View. It ignores the regular saved draft and keeps demo source edits in memory only, including shared-link edits on this route. Returning to the regular Playground restores its saved draft. Share link can retain a demo edit explicitly. Visiting or reloading the demo always starts from the canonical example (unless a share fragment supplies a document).

`?example=queue-recovery` opens `examples/queue-recovery.md` with the same draft-safe behavior. Its backlog and spare-capacity equations always show; the recovery-time equation and output appear only for positive spare capacity. At zero or negative spare capacity, prose explains that the backlog stays flat or grows.

### Playground diagnostic navigation (#687)

Clicking a positioned diagnostic focuses the source textarea and uses the renderer’s 1-based logical line and UTF-16 column, defaulting to the beginning of a line and clamping a long column to its end. Invalid or missing line locations do not become buttons. Editing clears the previous diagnostic list during the 250 ms debounce; an event captured from an earlier source cannot navigate into changed text. A temporary hidden text mirror measures the actual wrapped caret with the textarea font, width and tab size, then scrolls the textarea/page only as needed. No source text or undo state changes. The source editor shows a compact caret position and total logical line count even without diagnostics. It follows the active end of a selection, counts UTF-16 columns (including tabs as one code unit), treats CRLF as one line ending, and never counts soft wraps as lines. The line index is rebuilt only when the source changes; caret moves search it without re-rendering the document. This status is editor-only and is not an aria-live announcement on each keystroke. The native textarea remains the only editable and keyboard-focusable source. A decorative, aria-hidden overlay marks each positioned affected logical line (error precedence over warnings on one line, count retained; the accessible list provides every actual message), with subtle line color and a distinct severity symbol. The optional Line numbers setting defaults off and remembers only that preference locally; numbering and marks remain in Edit only. The editor uses a shared integral 22 CSS-pixel line height (avoids native/mirror fractional layout rounding accumulating over thousands of lines). A separate hidden text-node mirror uses the textarea's actual client width, font, padding, tab and wrap metrics to locate logical line starts (measuring the first code point rather than a collapsed newline boundary). The overlay clips to the editor viewport; a binary search begins at the current scroll position and creates at most 500 visible logical rows. It rebuilds geometry on source, preference, resize or font changes, not on every caret move. It clears old marks synchronously on source edits and only accepts diagnostics for identical current text. For over 200,000 UTF-16 source units or 20,000 logical lines it refuses optional decoration with an explanation; underlying editor/caret and diagnostic links remain available. No renderer or CLI diagnostic schema change, no markers in reader view or exports. TypeBridge integration remains independent.

### Playground source indentation (#688)

On an unmodified Enter in the source textarea, keep the current logical line's leading spaces
and tabs before the selection. This also works outside Calc fences; the editor does not infer
a new nesting level from a brace or insert Markdown list markers. Shift+Enter leaves insertion
to the browser, as do IME confirmation and Enter without any indentation. A browser without the
native undo-preserving text insertion command keeps its normal Enter behavior.

### Playground start page (#540)

A visit that brings nothing with it opens a start page in place of the Playground: one live calculation, **Write your
own**, **Copy AI instructions**, and every bundled example under its index heading. Featured examples are cards with a
small picture; the others of a group open with **All N**. A visit brings something when it has a saved draft, reader
values saved for the draft, a share fragment, `?example=` or `/demo/`; those open the Playground as before.

- `?playground` is the direct entry point: it never shows the start page, and without a draft it opens the default
  example in View. `?playground=edit`, behind **Write your own**, opens the source and says, until the first edit, that
  it is an example to change or delete. Share links leave the parameter out.
- `?home` shows the start page even over a saved draft, which it keeps and offers to continue. The name in the
  Playground's header leads there, asking first when edits to a named example would be lost.

The start page is part of `index.html` (a `<template>` that `home.ts` fills), so it has the same bundle, CSP and themes.
Its calculation is an ordinary ActiveMD document. It reads no storage beyond the check above and saves nothing. Example
names, groups and counts come from the bundled catalogue; `home.ts` lists only which ones are cards, their one-line
descriptions and pictures.

Up to 560 px wide, the Playground's header splits: the name and Edit/View stay at the top of the screen, and the other
controls are one row that scrolls sideways and leaves with the page.

### Featured examples (#540)

The Playground footer opens `gallery.html` in a new tab so unsaved example edits
stay in the original tab. This static page has eight questions,
worked previews and source links. Its relative links open the existing named
examples in View under the same Pages base path. The gallery has no scripts or
storage. Its example names, destinations and sources are checked against the
bundled catalogue in the Playground tests.

## String results (#593, 0.36.0)

Double-quoted strings are immutable computed values. The type checker keeps
strings distinct from numbers through branches, record fields, homogeneous
arrays and polymorphic calls. Compare by exact decoded equality. Numeric
positions including action guards, chart coordinates and table sort keys
reject text. Use `compileDisplay` at text sinks
and `compile` in numeric ones. Generated table columns can opt into text
through `displayColumns`. See [S1](CALC-STRINGS.md) for limits and examples.

### Text from numbers (#551, 0.38.0)

```calc
input last = 2025 in 2022..2030
rows = [{name: join("2022-", text(last, "plain")), v: 1}]
```

- `text(value, format)` gives a number as text. The format is a string literal, one of those `:value` takes. A missing or
  unknown one is an error when the page renders: without it a year would read `2,025`. The number must be there: one
  that can be missing (§4.3) is an error.
- `join(a, b, …)` gives one string from 2 to 8 strings. A number is an error that suggests `text(x, "plain")`. `+` stays
  for numbers only, since `fn f(a, b) a + b` would otherwise have no type until it is called.
- The result is a string like any other. It can't go back into arithmetic, an axis or a format.
- **Locale.** `text` prints as `:value` does, with the locale the host gives `renderActive` and `mount`. They pass it to
  `parse`, which keeps it on the program (`program.locale`), so constants, domains, assertions and every expression compiled later
  use the same one. Without a locale `text` uses en-US everywhere, while `:value` uses the environment's: a string can
  be compared, so the same program must not depend on where it runs. For the same reason
  `text(x, "fixed:1") == "0.5"` is false for a page in German. Compare the numbers instead.
- **Limits.** `text` costs 50 steps and one per character, because formatting takes as long as 40 to 150 other steps. `join` costs
  one per character of its result (UTF-16 units). A result over 4,096 UTF-8 bytes is an error, found before it is built.
- **Names.** Both are function names only in a call, like `sum`: a document's own function, module or value called `text` or
  `join` keeps working. A call below a document function of such a name never runs the built-in, also when that function has
  an error: the call says `depends on an error in text` (#675). Above the function's definition the name is still the built-in's. Code is in `packages/calc/src/text.ts`.

## String and record inputs (#596, 0.36.0)

A domain is a finite array of constants checked at analysis time. It constrains
a scalar or a whole record. On flat arrays of strings or numbers it constrains
each member, preserving repetitions and order. Named constants and inline
literals have the same decoded equality rules. Require a matching shape and
unique choices, up to 256, including the default for scalar and record inputs.
The compiler infers the underlying value type. Assignments in an action
still target declared inputs only. Validate every replacement before committing.

`string[N]` and `string[min..max]` count Unicode scalar values. Each leaf is
limited to 4096 UTF-8 bytes and each structured replacement to 256 KiB of text.
`program.textInputs` lists scalar text inputs. Numeric-only hosts should check
`structuredInputsRead`. The Playground encodes string leaves in the existing
v2 envelope as `{t:"str",value:…}`. They are included when a reader chooses
to share values. Avoid including private text. See [S2](CALC-STRINGS.md).

## String controls (#598, 0.36.0)

Control values follow the declared input type. String option attributes are
literal decoded text, including empty strings, whitespace and leading zeros.
No constant lookup or numeric conversion occurs. The single-line editor and
string choices exclude CR, LF and NUL. Use a finite domain with radio or select.
The mounted option set also limits host updates, actions and restored state.

A checkbox group or multiple select binds a flat string array as a set.
The optional `ArrayNormalizer.strings` host callback rejects duplicates and
sorts a private copy by UTF-16 code units, independent of locale and label
order, before the first formula and on all writes. Plain arrays retain order
and repetitions. Existing numeric callbacks only receive numeric arrays.

Text edits submit live values, deferring composition until commit. A rejected
draft stays editable with accessible feedback. Synchronized controls and
formulas keep the accepted value. Reset restores the default. Limit text
editors to 64 per document to bound repeated copies of a 4096-byte input.

Reader feedback for a rejected text length uses the field’s accessible label and
the allowed character count. A custom rejection message takes precedence.
The numeric limit counts Unicode scalars. Omit HTML `maxlength` because it
counts UTF-16 code units and would truncate valid drafts. The host API keeps
Calc diagnostics with input identifiers.

Authoring diagnostics (#603):

- A numeric option's `value=Single` evaluates the constant; a string option's
  `value=VOO` is the text `VOO`. When that unquoted text names a string
  constant with a different value, the option gets a warning. Write
  `value="VOO"` if the text is meant. Give every option group a finite domain:
  it turns a wrong value into an error, and a domain that lists the text and
  not the constant's value silences the warning.
- Option values of one control, and the values of a string domain, that are
  equal after Unicode normalization (NFC) but stored differently get a
  warning, at the second of two options (#872). They stay distinct values.
- A checkbox on a string input says `t is a string input; use :::radio or
  :::select for a choice` and shows a note in place, as a slider does.
- A control whose `input=` names a declaration that has an error, and a choice
  control whose `options=` names one, adds no message: the declaration's error
  is reported once and the control's place shows `⚠ "name" has an error`. A
  quiz seed stays quiet too. An `apply` target reports `depends on an error in
  name`, as a read of the name does.

## Generated options (#600, 0.36.0)

The author supplies a named, input-independent array of records and one
`::option{value=row.ticker label=row.name}` template. The renderer projects
two direct fields with the bounded row evaluator. It emits plain text and
reuses ordinary validation of exact values, defaults and peer controls.
The value matches the input or member type. Labels are nonempty strings.
As in generated charts, a problem with what the template says or reads from a
record, such as a repeated value or one outside the domain, is reported at the
template; one with the array itself, its size or the limits at the control (#872).
Limit each control to 1–256 options and the document to 64 generated controls,
2,048 generated options and 256 KiB of generated label and value text.
Source order sets visual order. No extra runtime or network lookup is needed.

### Live catalogues and editable rows (design only, #567)

A future live source needs an explicit rule for a disappearing selection.
Start with an atomic rejection when a proposed update would orphan a selection.
Allow one action to replace both source and selection. Check all peers against
the final snapshot, reject cyclic dependencies and restore snapshots together.
Do not silently select the first remaining option.

For direct table editing start with a fixed schema and editable scalar cells.
Keep computed columns read-only. In a sorted view resolve edits against the
original source position and snapshot revision. Reject a stale edit after
a reorder or deletion. Tickers only identify positions in a unique portfolio.
Repeated lots need a stable lot ID or an index tied to the snapshot.
[Edit lots](../examples/lot-editor.md) and the [implementation notes](CALC-LOT-EDITOR.md) demonstrate stable IDs using a draft
form and sorted read-only rows with existing controls.
Commit a complete validated replacement once, subject to row and text limits.
Exercise empty lists, duplicate lots, keyboard focus, invalid drafts and reset
before considering editable grids with dynamic rows.

## Further design work

See [Strings and structured data](CALC-STRINGS.md) for proposals and related open decisions.

### String diagnostics (#595)

A raw closing bracket inside a quoted condition can end a Markdown directive label.
The renderer flags the common malformed paragraph opener `:::when[r == "a]b"]`.
Define `ok = r == "a]b"` in Calc and write `:::when[ok]`. This authoring hint
cannot enforce visibility or access control. Repeated direct output overflows
produce one positioned diagnostic while each excess output remains bounded.
A failed constant string comparison can show two quoted, truncated operands.
