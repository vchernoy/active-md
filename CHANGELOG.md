# Changelog

All packages share one version.

## Unreleased

- Calc (#964, #959): where the types don't know the fields of a record, `with` and `with new` give the right value or an error, never a wrong number. With `rows = []` and `v = for r in rows do { pos: r.pos }`, the new `a` was dropped in `(if len(v) == 0 then p else v[0].pos) with { a: 2 }`, and also in `p with { a: 2 }` after a comparison of `p` with a value that has an error. Such a document could also fail to parse, with `Cannot read properties of undefined (reading 'expr')`. Now evaluation checks these fields, as the types can't: `with` on a field that the record doesn't have and `with new` on one that it has are errors.

- Calc (#949): in a function, `with` or `with new` on a part of a value that has an error gives no second error. With `b = w`, only `unknown name "w"` is reported for `b.d with new { c: p }`, `b[1] with new { c: p }` and `{ a: p } with b.d`, for the same with a call of a function that reads `b`, and for a parameter beside such a part, as in `(if p > 1 then b.d else p) with new { c: 1 }`. The second error also hid the other mistakes of the function, such as a wrong name. This was in 0.47.0 in another form and taken back in 0.47.1.

## 0.47.1 (2027-01-02)

- Calc (#964, #965): takes back two changes of 0.47.0, as both did harm in documents without a mistake. In these two places Calc works as in 0.46.0 again.
  - **`with` in a function (#949).** Where the unknown fields of a value came from an empty list, and not from an error, no message was left: the document gave a wrong number, or `parse` failed with a `TypeError`. A part of a value that has an error can now give the second message again, `with new needs all the fields…`.
  - **Arrays kept in a session (#925).** In documents with a loop inside a loop over an input, with a `fold` that keeps arrays, or with generated rows, each cell computed an array again after every change, which took up to 70 times as long. A correct page could also say `the page took too many steps`. Near a limit on steps or nesting, a result can again depend on what the session evaluated before.

## 0.47.0 (2027-01-02)

- Calc (#925, taken back in 0.47.1): near a step or nesting limit, session results no longer depend on what the session evaluated before. Arrays reading a shared record fold are not stored without the fold's state (`pass.loops`), and `DocumentArrayStore` matches the exact array expression (`expr.cell.expr`) so simplified and unsimplified source evaluations never reuse each other's cached entries.

- Calc (#949, taken back in 0.47.1): in a function, `with` or `with new` on a part of a value that has an error gives no second error. With `b = w`, only `unknown name "w"` is reported for `b.d with new { c: p }`, `b[1] with new { c: p }` and `{ a: p } with b.d`, and for the same with a call of a function that reads `b`. The second error also hid the other mistakes of the function, such as a wrong name. Where the fields depend on a parameter, the message `with new needs all the fields of "p" to be known here` stays.

- Docs (#953): when literal TeX groups with quotes can look like Calc placeholders, separate the two opening braces with a space, for example `{ {("A} \over {B") = 1}}`. This preserves the math without changing valid Calc string expressions or their diagnostics.

- Math: the check for commands that a formula can't use, such as `\def` and `\message`, reads `%` and `\verb` as KaTeX does: a `\verb` that doesn't close on its line is no literal text, and neither is a `%` with an accent. KaTeX reads `%` as a character in some arguments of `\url`, `\href`, `\includegraphics`, `\htmlClass`, `\htmlId`, `\htmlStyle` and `\htmlData`, so after one of these the check reads on after every `%`, and such a command can't be named in a comment there any more. The nesting limit counts what follows such a `%` too, and a live value there gets the parentheses it needs, as in `\href{a%20b}{y} {{x}}^2`.

- Calc (#950): a number that can be missing is found again in a loop or in generated rows with an unknown field. When one field of the first value read a value with an error, the steps were followed only four times, so a missing number that needs more steps to reach a field was not reported there. Now they are followed until nothing changes. Only a part of the value whose type is unknown is followed to a fixed depth, as each step could nest it deeper.

- Remark (#912): better messages. Two different controls that share an input and don't agree are both named, and a control that isn't shown gets no note about values it doesn't offer. A failed `:::when` in a list item or a footnote is no longer called misplaced too, nor is an escaped `\::::when[x]` or an indented opener at the start of its line, and `:::when{x}` in the middle of a line gets a hint. Columns are right after an escape. A problem in the constant label of a chart starts with `chart label:`.

- Remark (#867): invalid options, labels, values and show conditions of plain bar and pie items report the item’s source line, rather than the chart opening; the chart still displays the same inline error. A child that is no `::bar` or `::slice` is reported at its own line too, and a line without a position, as a plugin makes it, at the chart.

- Calc (#844): several missing fields of a pattern are reported in source order, placeholders included, in a statement, block, loop or `fn`; a redefinition error no longer brings an unused-local warning for the other names of the same statement; an array pattern (`[x, y] = a`, `for [i, j] in …`, `fold [s, t] = …`, `fn f([p, q])`) gets the hint `array patterns are not supported; bind the array to a name and read x = a[0]` and a statement's names still count as defined, instead of `a line must start with a name` or `expected a name or a pattern`. Docs: a number on the right of a statement pattern is reported at the right side, as before.

- Docs (#841): the documented `zip` stops at the shorter array without a warning, and docs/CALC-LOOPS.md says so. For arrays that must have the same length there are two guards, with tests: `assert len(a) == len(b)` for constant lengths, and `zipExact`, written in Calc, where using an element that the shorter array doesn't have is an error, also when a length depends on an input. The Calc standard library example now has `zipExact` in place of `zip`.

- Calc (#843): a `fold`/`scan` state pattern that binds no readable name (`fold { t: _ } = …`) is rejected like `fold _ = …`, at the pattern. An unused name in a loop pattern over record elements now warns `the name "x" in the pattern is not used by the loop`, like every other loop pattern (it said `the local "x" is not used by the block's result`).

- Calc internal (#854): split `records.ts`. The types of values, how they match, their sizes, names and limits, records kept apart until a field is read, the names in scope, the reports, and the rules for each kind of expression (calls, comparisons, `if`, arrays, loops, records, `with`, blocks) are modules with small interfaces and direct tests. Results, messages and limits stay the same.

- Remark internal (#935): split `checkWhenControls`. Which conditions can hide or lock an input, which inputs an expression depends on, the cycles between conditions, and the steps that all of them share are modules with direct tests. Messages, their order and the limit stay the same.

- Calc (#842): `UserFunction.params` in the host API lists only the authored arity (a name, `_` for a placeholder, `{ … }` for a record pattern); the hidden `#param`/`#skip:…` names move to a new `binders` list used internally for lowering and evaluation.

- Remark internal (#937): split the helpers of generated tables, bars and lines. Reading the attributes, wording the problems of the rows, and making the rows that a page shows are modules with direct tests, and the figures of tables and generated bars need only their data. Pages and messages stay the same.

- Calc (#858): the name of a function in an array (`xs = [1, f]`) is reported when the document is parsed, `"f" is a function; call it as f(…)`, also when nothing reads the array. So a document that got a result without that element now has an error, as a value already did: `if 1 > 0 then [1] else [f]`, or `[1, e]` with an own function `e`, where the array took the constant 2.718…. Messages about a loop over `_` say `for _`, and a helper of a module `takes 1 argument`, not `1 arguments`.

- Calc internal (#854): split `inferFunction` and `simplify`. In type inference, the types of one function and what is known of them, unification, signatures, the names in scope, costs and the checks that wait for the whole body are modules with one owner each, and every kind of expression has its own rule. In the simplifier, so are proofs, folding, visits of document arrays, copies of functions and calls that definitions share, and cost, nesting and free names are modules of their own. No behaviour changes.

- Calc internal (#849): split `createSession`. The input values, transactions, the graph of definitions, pass budgets, batches, computed arrays, action checks and the compiling of expressions and row generators are modules with small interfaces and direct tests. Results, change sets, messages and step budgets stay the same.

- Calc (#875): four messages are right now. The advice to write `then` in a loop says `for _` as written, not `for { … }`. A value of a calculator is no longer "not used" when a helper with an error reads it. Calling a parameter or a local gives `"sum" is a local name here, not a function`, in a module too, where it was `unknown function`, and for an array too, where it was "a number". A problem in a function names it as the call is written: `in cheap.fee(…)`, not `in fee(…)`. An argument that the function doesn't read is no longer shown as 0, as in `fix(0)[7]` for `fix(9)[7]`.

- Calc (#869): messages name the private functions, values and inputs of a module as its author wrote them: `division by zero (in inverse, called on line 4)`, where it said `(in @0:inverse, …)`, and `"parts"` for `"$parts"`. A helper of a calculator is named as the call writes it (`cheap.fee`). What a document can have too keeps its module or instance: `depends on an error in cheap.qty` for `cheap::qty`, and `rates.base` for the `base` of a library. `UserFunction.params` lists the inputs of a module the same way (`price`, not `$price`). The keys of a program stay as they are.

- Calc (#918): a document with `if` nested in the conditions of other `if` expressions is no longer slow to start, and its constants are still worked out in advance. A local that is called like a function gets one message, not also a warning that nothing uses it, and `max()` takes “at least 1 argument”.

- Calc internal (#854): split `parser.ts`. Each kind of statement, expressions, loops, blocks, modules, error recovery, name and call checks, record resolution, input metadata, assertions and host expressions are modules with small interfaces and direct tests; `parse` composes them. Programs, diagnostics (text, order and positions), limits and step counts stay the same.

- Runtime internal (#775): split `buildScope`. Each family of views (values, number lines, meters, grids, shapes, pies, bars, tables, line charts, flowcharts, formulas) is a module that takes a small context and returns its views; conditions, live labels and the order of redrawing have modules and tests of their own. No change in behavior.

- Calc internal (#880): split `evaluate.ts`. The steps of a pass and of a page, the errors of evaluation, values, frames, arrays kept for the next pass, each kind of expression, values from and for a host, the check of values that a host sets, and generated rows are modules with direct tests. Results, messages, positions, limits and step counts stay the same.

- Calc (#894): near the limit on nesting, an array that a session already had could make a later expression fail with “nested too deeply” or “too many steps” where a fresh session gives a value. Now an array that another one has paid for is free wherever it is read.

- Calc internal (#939): split `prepareModules` and `tokenize`. Plain data that is read from a host without running its code, the text of modules within their shared limit, Calc sources and datasets as module bodies, and names, numbers, texts, operators and open brackets in Calc text are modules with one job each and direct tests. Tokens, blocks, messages, positions, limits and what is read of a host's objects stay the same.

- Calc (#855): when one `in` under a `not` stands inside another, each gets its own warning. For `not ([not ([1] in [[1, 2]])] in [[1, 2]])` both say "always 1" at their `not`; the outer one said "always 0".

- Calc (#931): a record field that reads a value with an error no longer counts as a number. So `v = [{ c: b }, { c: "s" }]`, where only `b` has an error, no longer gets a second message about different types, which also hid a wrong name inside the same expression. The same goes for `if`, `with`, `fold`, `scan`, comparisons, generated rows and arrays such as `[b]`. The field takes its type from the others, so their real differences are still reported. In a function, a loop with such a state no longer stops the check with `the check needs more than 500000 steps`. Messages call `[]` `an array` instead of `an empty array`. The elements of `[]` are unknown in the same way, so a loop over `[]` whose state holds one is no longer compared with its steps: `for q in [] do fold x = { c: q } for y in [1] do { c: { d: x } }` has no message now, as it never runs.

- Calc (#929): a `fold`, a `scan` or generated rows whose first value or step reads a value that has an error no longer give a second error about the number of steps when each step nests the one before. In a document, it also left everything after the loop unchecked.

- Calc (#926): a call of a function that has an error of its own no longer gives a second error about missing numbers, such as `this number can be missing` or, in a loop, `the check needs more than 500000 steps`, which also left the rest of the document unchecked. The message about another missing number no longer names an argument of such a call as the cause.

- Calc internal (#916): split `missing.ts`. What of a value can be missing, the steps, the results kept between expressions and for how long, the names in scope, the problems and their messages, what a condition rules out, what functions return, and the rules for arrays, calls and other expressions are modules with one owner each. Messages, positions, limits and step counts stay the same. The constraint of an input (`array[1..10] of { … }`) is read by a module of its own, `constraint-syntax.ts`, in place of one long function in `input-constraints.ts`.

- Calc internal (#861): the modules of `records` and `infer` no longer import each other in a circle when the code runs. New tests cover four rules of resolving.

- Calc internal (#940): split `createProgramDraft` and `createActionCheck`. The names of a program, its definitions, its arrays and the inputs that a host sets as a whole have one owner each while a document is read. For the action of a button or a control, `event`, the guard, the fields with the inputs they go to, and the constants that an input refuses are modules of their own, all with direct tests. Programs, messages and which one comes first, limits and step counts stay the same.

- Remark internal (#917): split `limitNesting`. The limit and its message, what each source line is nested in, the guard of quotes, lists and footnotes, the guard of `:::` containers, their place among the parser's extensions, and the flattening of what nests inside a line are units with one job each and direct tests. Trees, messages and limits stay the same.

- Calc internal (#881): split `lengths.ts`. The work an analysis may do, values that are read too deep, intervals and lengths, the names in scope, document names, conditions, the checks and their messages, and the rules for each kind of expression are modules with one owner each and direct tests. Warnings, lengths and simplified programs are the same.

- Fix (#866): a live label of a chart or a flowchart keeps its format when its `{ … }` block has a text with a `|`, as in `{{ { s = "a|b"; if s == "a|b" then n else 0 } | fixed:2 }}`. The browser got a piece of the expression as the format, so the value turned into `⚠ unknown format` at the first change of an input; generated bars ignored the format from the start and refused such a label if it was a text.

- Fix (#873): `{{…}}` in labels and math recognizes JSON-style Calc strings, so a `|` or brace in the string does not split or close the placeholder. Quotes in separate TeX groups, such as primes or inches in `{{5"} \over {6"}}`, still are TeX.

- Remark (#877): a problem that is found while a line without a position is evaluated, such as a division by zero in a `::bar` that a plugin added, is reported at the chart instead of nowhere. The same holds for the lines of line charts, flowcharts, number lines and tables and for the options of a control.

- Remark internal (#933): split `tex.ts`. Finding `{{…}}`, the shape of its braces, reading the source of a formula, numbers as TeX, text mode, parentheses, values in a formula, the nesting depth, forbidden commands and the KaTeX settings are modules with one job each and direct tests. Labels of charts, flowcharts, controls and quizzes no longer load anything about TeX to find placeholders. Formulas, labels, messages, limits and public exports stay the same.

- Isolate synthetic renderer browser fixtures from Playground startup and fail their tests on uncaught browser errors (#834).

- Quizzes internal (#934): split `validateQuizGroups` and `inspectQuizManifest`. The forms of quiz directives, the walk that knows the enclosing `:::when` blocks, the tally of a question, the group that waits for its submit, the reader of untrusted values, the limits of a whole manifest and its schema are modules with one job each and direct tests. Messages, their order, limits and the result of every manifest stay the same.

- Remark internal (#883): split `warnUnquotedAttributes`. The walk of the document, attribute blocks in a text, problems in a block, failed `:::when` lines, the words of a hint, places in the source and the limit of 50 hints are modules with small interfaces and direct tests. Hints, their places and their order are the same.

- Remark (#885): the hint about a `:::when` that failed to parse no longer comes where no block can start, in the label of a container and after the checkbox of a task. The hint about a block directive in the middle of a line, which stays there, also knows fences of four and more colons. It tells to move a string comparison to Calc only if the quote is in the condition, not if it comes later in the line, as in `:::when[x] *y* ::z{a=1"b}`. Hints have the right line in a document whose lines end with CR only.

- Calc (#902): parsing no longer takes twice as long for each line of a chain of conditions that choose between arrays of records, as in `a2 = if k then a1 else a1`. The length analysis reads each field of such a union once. Results are the same. A document that used up the limit of the analysis this way can get warnings and errors now that were missing.

- Fix (#888): a blank number is no longer 0. In `:edit`, `:slider` and `:input`, a blank `min`, `max` or `step` is the same as none, and with spaces in it too. In charts, meters, grids, number lines and generated rows it is an error, as in `::meter[Score]{value=score min=""}`. A box with `format=int` can start at a large number such as 1.5e21.

- Extract shared chart attribute/title helpers from the remark transform with explicit session and label-renderer references; preserve rendered output and diagnostics (#775).

- Playground internal (#893): split `enableSourceGutter`, which draws line numbers and marks of problems beside the editor. What to show for a text, the editor's size and styles, the hidden copy that is measured, the visible lines, the rows, when to paint and the remembered setting are modules with small interfaces and direct tests. Rows, notes and the time of a paint stay the same.

- Playground internal (#915): split `main.ts` and `readerText`. What the address asks for, the draft, the reader's values, the check of the source, the page that View shows, the sharing options, making a link and opening the first document are modules with small interfaces and direct tests, without shared variables; `main.ts` puts them together. The text for an AI chat has one function for each of its steps. Texts, focus, storage and addresses stay the same.

- Remark (#872): a mistake in a `::point` or `::range` of a number line, or in one `::option` of a select, radio or checkbox group, is reported at that line instead of the first line of the chart or control; the page shows the same message in the same place. That includes a repeated value, one outside the input's range, domain or constraint, and the warning about two spellings of the same text. With `options=` these are at the `::option` template, and problems with the array at the control. Mistakes about the whole chart or control, such as a missing default, stay at its first line.

- Runtime internal (#775): split `mountPage`. Reading the document, control values, choice domains, messages, keeping controls in step, action buttons, number boxes, browser-restored values and the formula queue have modules with their own interfaces; `mount` composes them, and `index.ts` only exports. No change in behavior or in the public API.

- Runtime internal (#899): split `highlightViewport`, which colors the code blocks of a long document near the viewport. The blocks that wait, the limits of a document, when a burst starts, one burst with its worker, one reply, one message to the worker and the pass for short documents are modules with small interfaces and direct tests. What is sent to the worker and when, the limits, the page and the public API stay the same.

- Remark internal (#775): isolate directive dispatch with explicit prepared renderer contexts, preserving quiz/action ordering, family traversal, mark rendering and source-recovery indexes.

- Remark internal (#775): split the rest of `activeTransform`, which is now a list of phases. Reading the host's modules, indexing the document, taking out Calc blocks, parsing, the checks of questions, seeds and answers, conditions, the contexts of controls and charts, the render walk, dead ends and publishing a quiz are modules with their own interfaces and tests. No change in output, messages or the public API.

- Remark internal (#775): isolate shared control-expression checks, retaining input-dependency state, finite-constant rules, source limits and diagnostics.

- Remark internal (#884): split `createInputRenderer`. Which input a control edits, text boxes, the range and step, the format of a number box, the attributes of the `<input>`, the condition of `disabled=`, what stands around the control, and the range that the controls of one input share are modules with their own interfaces and tests. No change in output, messages or limits.

- Remark internal (#775): keep shared finite-domain diagnostics with choice renderers, preserving value formatting, validation order and numeric-checkbox compatibility.

- Remark internal (#775): isolate shared generated table/bar/line helpers, preserving generator validation, runtime metadata and row diagnostics.

- Remark internal (#898): split `createChoiceRenderers`, which checked and rendered `:::radio` and `:::select` with one function, `:::select{multiple}` and `:::checkbox` with another. One function renders all four now. The attributes, the input that a control edits, the values it may offer, the checks of its options, the values that the controls of one input share, and the markup are modules with their own interfaces and tests. No change in output, messages or limits.

- Remark internal (#775): isolate live/repeated chart-label rendering, retaining shared budgets, hidden-state evaluation, label identity and diagnostic source positions.

- Remark internal (#911): split `generator.ts`, which the server and the runtime share. The rows of a generator, the neutral elements, the budget for Calc text, the text and the tone of a cell, tables, the label of a row, the cells of a bar chart, plain bars, stacked bars, the scale and the labels of the value axis, and the cells, the x axis, the data and the drawing of a line chart are modules with one job each and direct tests. `@vchernoy/remark-active/generator` exports the same names. Markup, texts, limits and messages stay the same.

- Remark internal (#922): split `renderLine` and `renderTable`. The options of a line chart and of a table, their `::series` and `::col` lines, the line that a problem belongs to, and the markup are modules with small interfaces and direct tests, as for generated bar charts. A limit that the blocks of a page share has one class, `PageLimit`, and one function puts the note in the place of a chart or table that can't be rendered. Messages, their order, limits and markup stay the same.

- Remark internal (#892): split `createChartLabelRenderers`. Reading a chart title or item label into text, `{{…}}` and `:value`, checking one expression, the span of a live value with the copy for a second place, and putting the label together are modules with small interfaces and direct tests; only the composition reports. Quiz checks find the `:value` directives of a label with the same module. Charts, messages, their places and order, limits and step counts are the same.

- Remark internal (#910): split `renderGeneratedBars`. The lines of a generated bar chart, the label of a row, the template with its value or segments, the line that a problem belongs to, and the figure are modules with small interfaces and direct tests, as for written bar charts. Messages and markup are the same.

- Remark internal (#775): split `renderBars` and `renderFlow`. The options of a chart, the options of its lines, the legend of stacked bars, plain bars, stacked bars, and the labels, graph and figure of a flowchart are modules with their own interfaces and tests. Written and generated bar charts read their options with the same code, and so do the lines of pies and bar charts. No change in output, messages or the public API.

- Remark internal (#775): isolate constant control-label rendering while retaining shared expression/text budgets, dependency checks, string-option handling and diagnostic order.

- Remark internal (#775): isolate unsupported-directive warnings and source recovery, preserving condition hints, diagnostic positions and traversal indexes.

- Remark internal (#775): move inline/grouped checkbox validation next to its renderer, preserving diagnostic ordering and source-recovery traversal indexes.

- Remark internal (#775): isolate legacy input and edit/slider attribute validation, preserving diagnostic order, formats, labels and calls to the shared input renderer.

- Remark internal (#775): move action-binding validation and button rendering into a per-document handler, preserving the shared binding quota, seed/guard checks and traversal order.

- Remark internal (#775): move conditional node rendering into a per-document module, preserving shared visibility, condition IDs, lazy diagnostics and deferred omission/error order.
- Runtime internal (#775): split `mountQuizzes`. Planning, seeds, snapshots, answers, choice order, feedback, layout and reading saved attempts have modules with their own interfaces, and `quiz-group.ts` runs one group with them. No change in behavior or in the public API.

## 0.46.0

- **Calc: record patterns everywhere a name is bound, and `_`.** Patterns nest (`{ pos: { x, y } } = s`), stand for function parameters (`fn dist({ x, y })`) and take loop elements and states apart (`for { x, y } in pts`, `fold { bal, n } = … for { y } in pts`). `_` marks a parameter or loop element that isn't read, or a field that must exist but isn't used (`{ x, y: _ }`). **Behavior change:** `_` is no longer an ordinary name. Details below.

- Examples and docs use record patterns (#809, #818): "Build a small Calc library" adds `zip` and `enumerate` written in Calc and builds its table with `for { i, x: { left, right } } in enumerate(zip(…))`; "Five phone plans", "How fast are my long runs?" (renaming `min: m`, since `min` is a built-in) and the lot editor (`fn cost({ qty, price })`) take records apart. `llms.txt` and the agent skill mention patterns and `_`.
- Calc: `_` is a placeholder (#818). It stands for a parameter the body doesn't read (`fn f(_, k) k * 2`), a loop element (`for _ in range(1, n) do 100`, `fold s = 1 for _ in …`), or the value of a record pattern's field: `{ x, y: _ } = p` requires `y` without binding or evaluating it, also in parameters and loops. It may repeat. **Behavior change:** `_` is no longer an ordinary name. Defining or reading it is an error (`"_" is a placeholder; give the value a name`, `"_" is a placeholder and has no value`), as are `{ x, _ }` (write the field's name: `{ x, y: _ }`), a statement pattern of only placeholders and `fold _ = …`. Field names are unaffected: `{ _: 1 }` and `r._` still work.
- Remark internal (#775): move text/numeric input and slider rendering into a per-document module, preserving shared range/disabled validation, text-editor quota, formatting and descriptions.

- Remark internal (#775): move numeric checkbox rendering into its own module, preserving shared peer-domain/range validation, action bindings and source diagnostics.

- Remark internal (#775): move callout and details rendering into its own module, retaining original title nodes, source positions and normal live-binding traversal.

- Calc: record patterns in `fold` and `scan` (#809). The element and the state can each be a pattern: `fold { bal, n } = { bal: 0, n: 0 } for { y } in pts do { bal: bal + y, n: n + 1 }`. A name can't be in both (`the state and the element need different names; "x" is in both`). `fold` and `scan` now also start a loop before `{ … } =`.
- Calc: record patterns in `for` (#809). `for { x, y } in pts if x > 0 then y` takes each element apart, with renaming and nesting; the names are locals of the filter and the body, a body ending in `if` without `else` still leaves the element out, and errors never show the hidden element. `zip` and `enumerate` written in Calc pair with it: `for { left, right } in zip(a, b) do left * right` (docs/CALC-LOOPS.md).
- Calc: record patterns as function parameters (#809). `fn dist({ x, y }) sqrt(x^2 + y^2)` takes its argument apart; patterns nest and mix with plain parameters (`fn scale({ pos: { x }, k }, s) …`). A wrong argument is reported at the argument, each parameter name is defined once (`"x" is already a parameter of f`), and an unused pattern name gets the parameter warning.
- Calc: nested record patterns (#809). `{ pos: { x, y }, m } = s` defines `x = s.pos.x`, `y = s.pos.y` and `m = s.m`, at the top level, in blocks and in function bodies. Each name reads only the fields on its path. Patterns nest at most 8 levels and name at most 64 fields in all; errors point at the field in the pattern, or at a function's argument.
- Calc internal (#809): destructuring patterns moved from `parser.ts` into a small `patterns.ts`, with no change in behavior.

- Remark internal (#775): move math rendering into its own module, preserving shared evaluation, locale, visibility, source diagnostics and TeX safety limits.

- Remark internal (#775): move value directive rendering into its own module; preserve shared text/evaluation budgets, missing/error displays, tone, units and source diagnostics.

- Remark internal (#775): move choice-option validation into its own module, preserving literal string warnings, scoped label values, source positions and shared generated-option/label quotas.

- Remark internal (#775): move scalar and array choice rendering into its own module, retaining shared domains, toggle compatibility, option validation and source positions.

- Remark internal (#775): move calculator and checkbox group rendering into its own module; retain child traversal, positioned diagnostics and the shared label-expression budget.

- Remark internal (#775): move generated-bar chart rendering into its own module with explicit dependencies; retain shared bar/segment, label-expression and string-output budgets.

- Remark internal (#775): move line-chart directive rendering into its own module with explicit dependencies; preserve shared generated-cell and chart-label budgets.

- Remark internal (#775): move pie directive rendering into its own module with explicit dependencies; keep chart labels and their document budget shared.

- Remark internal (#775): move flowchart directive rendering into its own module with explicit dependencies; preserve the shared document label-expression budget and rendered behavior.

- Calc and Runtime (#783): an error of a call inside a host-supplied module says "called in module rates"; it gave the module's line as if it were a line of the document. An unknown name that is local to a block of the document says so again when a module has a local of the same name.
- Styles (#785): add Paper, Technical and High Contrast, appearance and density preferences, sketch ink accents, themed tables and disclosures, and spacing for standalone checkboxes.
- Runtime CSS: with `style.css`, a formula with a rule or a raised, smashed or colored part paints within its own box or line, plus 0.5em; what goes further is cut, and in display math it gets 1em of padding above and below. Other formulas don't change.

## 0.45.0

- No new Calc language or directive constructs in this release; all changes are diagnostics, error positions, resource caps, TS 7 typing, CLI timeout, UI polish, offline research tooling, and documentation improvements.
- Calc/Remark (#783): document errors referencing a host-supplied module now name `in module <name>` instead of a fake document line, never leak module-private local hints into document diagnostics, and keep module-internal line numbers for errors inside the module itself.
- Remark (#771): report numeric `:value` evaluation errors at default inputs (not only string values) and warn on misspelled/ActiveMD-attributed unknown directives, misplaced `::name[` in prose, and `{{...}}` outside math/code.
- Runtime (#774): ship `css.d.ts` and add `types` conditions on `./style.css`, `./styles.css`, `./sketch.css`, and `./highlight.css` exports so side-effect imports type-check cleanly under TypeScript 7+.
- Controls (#777): match calculation actions, quiz buttons and grouped inputs. The playground toolbar and source pane follow the selected document style.
- Runtime CSS (#766): smooth plain question and control group corners in supporting browsers. Styled documents keep their own outlines.
- Calc (#481): cap cached string payloads in `DocumentArrayStore` at 1,000,000 bytes (2 bytes per UTF-16 code unit) in addition to the 50,000-element cap.
- CLI (#702): add opt-in `--timeout <ms>` (1–600000) to `activemd check` to run each document check in a dedicated `node:worker_threads` worker and terminate it on deadline without affecting default synchronous execution.
- Playground (#688): add Calc brace-aware Enter indentation, Markdown bullet/ordered/task list continuation and empty-marker exit, and a persistent `#auto-indent` opt-out checkbox.
- Calc (#772): a line number inside an error message ("already defined on line 6", "used before it is defined (line 11)", "opened on line 7", ...) is now the document's line when the host gives block lines, as `renderActive` and `activemd check` do; it used to count from the start of its calc block. Without block lines it still counts from 1 in each block, and a message about another block names that block. An expression outside a calc block names no line of its own. Lines of a host-supplied module (`modules`) still count from the start of the module.
- Docs (#773, #784): reorder `docs/CALC.md` as a progressive tutorial, complete and CI-test all 20 full document samples, verify internal heading links, bound safety claims in `README.md` and `docs/DESIGN.md` to Calc evaluation (noting unbounded Markdown parse time), and update `docs/DESIGN.md` status.
- Research (#708, #781): add offline fixed-only WASI manifest contract and provenance verifier under `docs/evidence/708-opaque-wasi/`.

## 0.44.0

- No new Calc language or directive constructs in this release; all changes are performance, host API, hardening, refactoring, and documentation improvements.
- Calc session array store (#481): share plain (record-free) computed document arrays across settled read evaluations (`session.get`, compiled expressions, and row generators) up to 50,000 elements until the next accepted input change, charging each reader the recorded step, page, and nesting costs so limits and errors remain independent of evaluation order.
- Render Worker (#750): add optional `{ diagnosticsOnly: true }` mode to `createRenderClient().render(markdown, options, mode)` and `RenderRequest.diagnosticsOnly` so hosts needing only diagnostics and quiz metadata omit HTML from reply JSON bounds/serialization and cross-thread cloning; `renderActive` still constructs the full HTML internally.
- Remark placeholder scanner (#748): align `recordOpen` in `tex.ts` with the Calc lexer (#742) by excluding non-letter Cyrillic code points `U+0482`–`U+0489`.
- Runtime (#746): add `inspectInputs(root, options?)` to `@vchernoy/active-runtime` so hosts can read authored defaults and validate `initialInputs` snapshots against both the Calc model and rendered control domains without cloning the DOM, calling `mount()`, attaching listeners, or loading KaTeX.
- Render client (#743): canonicalize plain-object key order in the `options` cache key and isolate cached `RenderOutcome` payloads via `structuredClone` so caller mutations cannot corrupt subsequent cache hits.
- Calc lexer (#742): exclude non-letter code points `U+0482`–`U+0489` (Cyrillic thousands sign and combining marks) from identifier character classes so only Latin and Cyrillic letters, digits and `_` are accepted.
- Docs and cleanup (#753, #755, #757, #760): streamline `README.md` with the full Calc/directive walkthrough in `docs/CALC.md`, extract standalone remark helpers into `plugin-helpers.ts`, expand diagnostics-only docs/tests, and remove unused imports/parameters and dead `free()`/`freeNames` code.

## 0.43.0

- Browser hosts can opt in to bounded rendering (#702). `createRenderClient` from `@vchernoy/active-runtime/render` and `serveRender(self)` from `@vchernoy/active-runtime/render/worker` render Markdown in the host's own module Worker, with a 3.5 s deadline, source and result bounds, cancellation and no synchronous fallback. A 32 KB document of nested images that kept a page busy for about a minute now ends as `timeout` while the page stays responsive. The published Worker is self-contained (about 940 KB minified, 290 KB gzipped), so Vite and Next.js need no settings.
- For hosts that use the Worker: publish `@vchernoy/active-runtime/render/worker-notices.txt` with your site; it holds ActiveMD's own MIT license and the third-party ones (#736). The Worker carries its own copy of the renderer and its dependencies, so fixes to them come only with an upgrade of the runtime package, not with host overrides.
- Nothing changes until a host opts in: `renderActive`, `mount`, the Calc language and the `activemd` command are as in 0.42.1. Server rendering is not covered and still needs a time limit of its own.
- The license files name the copyright holder as Slava Chernoy.
- CI builds production consumers of the published Worker with Vite and with Next 16.5.3 (Turbopack and webpack), in Chromium and Firefox under `worker-src 'self'` (#736).

## 0.42.1

- Playground editor (#687): optional locally remembered logical line numbers (default off), and severity-marked diagnostic line backgrounds in Edit. The bounded native-textarea overlay follows wraps and scroll, clears stale marks as source changes, and preserves the existing keyboard-accessible diagnostic links and caret status. Very large sources fall back to links/status without decoration. Reader/export and CLI contracts remain unchanged.

- A page with very many headings underlined with `=` or `-` no longer takes the Markdown parser time that grows with the square of its length (#678): 64 KB of them parsed in over 20 seconds, and now in about 1. The output is the same. Nested emphasis, strikethrough and images are still slow; hosts still need a size and time limit (DESIGN §4.10).

- Playground: render arbitrary Markdown for Edit diagnostics, View and values-sharing validation in a cancellable Worker (#702), with a 3.5 s work deadline and bounded source/result. The editor remains responsive to pathological parsing, and a failed render retains the last completed preview as inactive. No fallback to synchronous Markdown rendering. The public renderer package and other hosts are unchanged.

## 0.42.0

- CLI `activemd check --modules registry.json page.md` (#723) checks one document against an explicit versioned inline snapshot of Calc and data modules, optionally with typed scenarios. Bounded strict JSON, existing module validation and one shared Calc work budget; no implicit resolution or network. Module-mode renderer diagnostics retain severity/position but withhold message text. Existing no-module check contracts unchanged.

- CLI `activemd check --scenarios file.json page.md` (#703) checks named typed Calc cases against fresh defaults using atomic input edits, exact/tolerant structured expectations or independent domain rejections, with bounded JSON/work and deterministic CI exit codes. Unflagged checks are unchanged.

## 0.41.0

- Optional viewport-demand Python highlighting for long trusted documents (#717): opt-in marker discovery and bounded browser bursts color late visible ordinary fences without raising per-block worker limits. Small documents and the original eager API stay unchanged; canceled or budget-exhausted blocks stay plain. No execution or untrusted/shared-link highlighting. Long-view cold workers confirm readiness without source, with a separate 600 ms startup cap inside the original burst and active-time budgets; each source request keeps its 350 ms limit.

- Calc host API: `Session.setMany(changes, validate?)` (#703) atomically validates typed whole-input values against current state and final array capacity, then commits the dirty union once or joins a batch. Rejected maps leave prior edits and cached results untouched; `batch` itself remains non-atomic. Mounted sessions preserve widget domains and protected quiz seeds. No CLI scenario files yet. Structural Session implementations/mocks need the new required method.

## 0.40.0

- Optional static Python syntax coloring (#698) for trusted authored documents. `renderActive(markdown, { highlightCode: true })` and `remarkActive` mark small ordinary Python/py fences, without changing the synchronous plaintext renderer or executing/interpolating code. A separate lazy browser helper uses one local Lowlight worker with bounded input/token validation, deadline, cancellation and plaintext fallback. The Playground's **Highlight Python** opt-in works for local drafts/examples, not imported share links. Existing server rendering, exports and other hosts stay plain unless explicitly integrated; this is not a hard browser resource sandbox.

## 0.39.0

- Calc: `all(xs)` and `any(xs)` (#699). They give 1 when every element, or at least one, of an array of numbers is not 0, else 0; `all([])` is 1 and `any([])` is 0. `assert all(for i in range(1, len(terms) - 1) do terms[i] > terms[i - 1])` replaces `sum(for … do violation) == 0`. The array is computed in full, so errors and missing numbers in it stay errors. A document's own value, function or module named `all` or `any` keeps working.

- Playground: diagnostic navigation uses the current source revision, clamps columns to the logical line, and reveals the caret even in long wrapped documents. Diagnostics without editable positions are plain text; warnings have their own color (#687). The source editor also shows the active caret’s logical line and UTF-16 column and the total line count, including blank lines.

- Playground: Enter in the source editor preserves the current logical line's spaces and tabs (#688). Shift+Enter inserts a literal newline. The native undo history and draft saving still apply.

- The `activemd check` command is on npm as `@vchernoy/activemd`: `npx @vchernoy/activemd check page.md` (#537). README and the agent skill now use it. This version also corrects the package's page on npm, which still said that it wasn't there.

## 0.38.0

- **Upgrading hosts.** Upgrade the Calc, renderer and runtime packages together. For TypeScript: `Session` has a new required member, `batch`; a mock that recomputes at once can use `batch: run => run()`. `session.get` and `evaluate` can return `{ kind: 'none' }`, and computed arrays and records can hold `null`, only for documents that use `none`.
- **Documents that now get a message.** Errors: a comparison or a logical operator in an input's range bound (#425), a constant action field that its input can't take (#563), a `:::when` in a quiz question that reads an array, a record or a string (#412), and Markdown nested more than 50 levels (#670). Warnings, which fail `--strict`: unknown attributes on `:value` (#635), `:::else`, and `mean`, `min` or `max` of an array that can be empty (#547). Details below.
- Labelled calculator groups (#681) can contain short Markdown paragraphs, links and existing charts/visuals (pie, bars, line, flow, number line, meter, grid and shapes) in the same bordered fieldset. The existing labelled control/output row layout, sanitization and live calculation behavior remain unchanged. Unsupported nested containers and group attributes remain errors.
- An action (`apply=`) whose field is a constant its input can't take is now an error when the page renders, not only when the reader clicks (#563). With `input years = 30 in 1..60`, `::button[70 years]{apply="{years: 70}"}` and `apply="preset(70)"` give `apply: years: enter a number from 1 to 60`. This covers ranges and array constraints. Finite domains and string constraints already worked for a record written in place, and now also through a function or `with`. A field that reads an input is still checked when the action runs.
- Session change sets now include computed arrays (#413). With `input n = 2` and `xs = range(1, n)`, setting `n` to 3 used to report only `n`; now listeners also hear `xs`. An array a host has read is reported only when its result changed (items compared deeply, or an error's message and position), and `get` returns that frozen result without evaluating it again. Those re-evaluations share one step budget per change; past it, arrays are reported without being evaluated. An array nobody has read is reported whenever a name it reads changed, without being evaluated. Record fields count one by one: an array that reads only `r.k` isn't reported when only `r.j` changed. A change visits only the arrays that read it, in document order. The runtime doesn't read reported arrays for its controls.
- Strings in labels (#605). `{{…}}` and `:value[…]` in the title of a pie, bar or line chart and in slice, bar, segment and series labels can give a string: `::slice[US ({{name}})]{value=x}`. So can the label of generated bars: `::bar[{{row.name}}]{value=row.v}`. Other bracket labels (controls, groups, options, column headers, titles) take constant strings. The rules are those of `:value`: plain text, no numeric format ("format requires a number"), and each place the text appears counts toward the 256 KiB of Calc text. Before, a string there was the error "a number is needed here; this is a string"; flowchart node and edge labels still give it. Live updates need matching renderer and runtime versions.
- Generated tables: `good` and `bad` on `::col` color each cell by its row, with the meaning they have on `:value` (#605), e.g. `::col[Net]{value=row.net good="row.net >= 0" bad="row.net < 0"}`. `bad` wins, and an error in either is reported and gives that cell no tone. Each condition counts as a column toward the 4,000 generated table cells. Live updates need matching renderer and runtime versions.
- `:value` takes `prefix` and `suffix`, with the rules of a table column (#635). For example, `:value[net]{format=int prefix="$"}` shows `-$833` instead of the hand-written `\$:value[net]` giving `$-833`. Literal text, up to 16 characters each, numbers only. Other attributes on `:value` were always ignored; they now give a warning. The units survive live updates only with matching renderer and runtime versions.
- `assert expr, "message"` (#595): a failure says `assertion failed: one rate per term (the left side is 4, the right side is 5)`, your message first and the usual detail in parentheses. The message is one string literal of 1 to 300 characters, plain text, on the same line or the next. Like the assertion, it is left out of the source shipped to readers.
- Calc: missing numbers (#547). `none` is a number that is missing, as in `avg = if len(xs) == 0 then none else mean(xs)`. Arithmetic and numeric built-ins pass it along, `avg ?? 0` gives a fallback, and `isNone(avg)` is 1 or 0. `??` next to another operator needs parentheses. A condition, a comparison, an index, `sum(xs)` or an input that could read a missing number is an error that says what can be missing and what to write. Errors such as `mean([])` stay errors. For hosts, `session.get` and `evaluate` can give `{ kind: 'none' }`, array and record results hold `null` for a missing number, and `compile` reports one as an error unless you pass `{ missing: true }`.
- Calc: text built from numbers (#551). `join("2022-", text(last, "plain"))` names a table row, a bar or a `:value` after a number that updates. `text(x, format)` takes the formats of `:value`, always written out, and prints in the page's locale; `join` takes 2 to 8 strings, up to 4,096 UTF-8 bytes in all. `+` stays for numbers, and its message for a string now names both functions. A document's own `text` or `join` keeps working. Hosts that call `parse` themselves pass the locale as its fourth argument; without it `text` prints as en-US.
- Pages show a missing number as a dash, `—` (#547): in `:value`, math, generated tables and the live labels of charts and flowcharts, without its format, units or tone and without an error. A line chart leaves a gap. A bar, a segment or a slice isn't drawn and its text is `—`, and so is the total of a stacked bar with a missing segment. A chart with nothing but missing numbers says so or keeps its rows. Conditions, `show`, `good`/`bad`, `until`, `sortBy`, scale ends, actions, quiz answers, meters, grids, number lines and shapes still need a number and give an error when the page renders. For hosts, `compileRows` also takes `missing: n`, which allows a missing number only in the first `n` cells. Live updates need matching renderer and runtime versions. New example: How fast are my long runs?
- A call without arguments to a function named `sum`, `len` or `mean` whose own definition has an error no longer makes `parse` throw; the page shows the definition's error.
- A line chart's value axis and a number line with `format=compact` no longer mix the locale's short words with scientific notation (#408). When one tick needs scientific notation (below 0.000001 or from 10¹⁵), every tick but 0 uses it: 0, 5E14, 1E15, 1.5E15 instead of 0, 500T, 1E15, 1.5E15.
- A comparison, `in`, `not in`, `and`, `or` or `not` in an input range bound is now an error (#425). Before, `input x = 0 in 0..10` followed by a continuation line `  == 10`, or written as `0..10 == 10`, silently gave the range 0..1. Arithmetic, names and `if` in a bound work as before.
- Clearer diagnostics (#635):
  - An unknown character in Calc is named instead of printed as an empty token, such as `unexpected character "≤"; use "<="`. Typographic `≥`, `≠`, minus or dash signs, and curly quotes get the same hint. An emoji is reported whole.
  - A string after an expression reads `unexpected string after the expression`.
  - `:::else`, `:::elif`, `:::elseif` and `:::otherwise` now give a warning. There is no such container, so its text still shows on the page. Right after a `:::when`, the warning suggests the negated condition, such as `:::when[not (a > 3)]`; for `:::elif[c]` it adds `and (c)`.

- Index checks: an index that is always outside its array is now a warning instead of an error where it may never run: under a condition, or in a loop that may have no elements (#663). `if flag == 1 and len(data) > 0 then data[0] else 0` with an empty `data` says nothing, since `and` with a side that is always 0 is 0. In a module, the messages show the names you wrote, and an index keeps its parentheses (#664). The check is now bounded for documents with many inputs: one that took 3.6 seconds takes about 0.1 (#662).
- A page has a step limit of its own (#661): 10,000,000 steps for all the calculations of one render, or of one update after an input changes. Each expression already had 1,000,000, so a page of 9 KB could keep a server or a browser busy for 25 seconds; it now takes about 1.5. Past the limit, each further value, chart or table shows `the page took too many steps (limit 10000000)` in its place. The examples here take 28,000 steps at most, so ordinary pages don't change. Hosts can set `limits.maxPageSteps`, and `withinPage` from `@vchernoy/calc` applies it to their own evaluations. `session.batch` makes several `set` calls one change, and `mount` uses it for `initialInputs`: a page of 1,000 of them opens in under a second instead of half a minute. Calling a function or entering a block with hundreds of names is much faster.
- Fixed: working out the defaults, ranges and lists of many inputs no longer keeps `parse` busy for seconds (#673). Each input whose default, range or list isn't written as plain numbers prepared all the definitions above it again: 900 definitions and 600 inputs, 23 KB, took 10 seconds and now take 0.1. The definitions are prepared once for all inputs, and a list of plain strings needs no calculation at all, so documents such as 1,000 definitions with 184 lists of strings no longer give `the calculation took too many steps`. When the steps for all input metadata do run out, the input that used them up and every later one that needs some say so. A list of records is checked for duplicates in one pass: 390 inputs that share a list of 256 records take 0.5 seconds instead of 6. An array that fails is evaluated once for all the inputs that read it.
- Fixed: a small document no longer gets `the calculation took too many steps` for its inputs because of a constant in it that could have been large (#676). The steps for input metadata are now those really taken, not the most a constant could need, so `y = 1 + sum(for i in range(1, 3) do sum(for j in range(1, 3) do j))` above `input n = 1 in 0..1 + 1` is valid.
- Fixed: many calls to a function with a long body are parsed much faster (#677). What a function reads is worked out once, not for each argument of each call: 200 calls with 60 arguments to a function of 5,000 terms take 0.3 seconds instead of 5, or 2 instead of 8 when an argument reads an input.
- Calc: a call to a document's own function named like an array built-in (`sum`, `len`, `mean`, `range`, `isNone`, `text`, `join`) no longer runs the built-in when that function has an error (#675). With `fn text(x, y) x + zz`, `text(1, "plain")` gave `1`; it now says `depends on an error in text`, as for any other name. A call to a function whose text doesn't parse says the same, instead of `"f" is not a function`.
- Calc: a list of allowed values also works inside a record or array constraint (#578), wherever it has a number or a string: `input rows = [] in array[..30] of {ticker: ["VTI", "BND"], shares: 0..}`, or `{ticker: tickers, …}` for a constant array defined above. Before, only a whole input could have a list. The rules are those of a finite domain. A value outside a list is rejected by its path (`"rows[2].ticker" is outside its string domain`), whether it comes from the default, an action, the host or saved state. The lists of one input hold at most 1,024 values together. A checkbox group or multiple select on `array[..3] of ["A", "B"]` checks its options against the list. For hosts, the constraint's leaf has `values`. A misspelt type in a constraint is now named in its error.
- Calc: forgetting the quotes in a list of allowed values, `input t = "VTI" in [VTI, BND]`, now reports `unknown name "VTI"` at that name, and not only that the list has the wrong type (#671). A loop over an input or another name with an error no longer adds errors of its own, such as `"x" is a number, not a record`.
- Calc: an action that gives a record or array input a bad value names the input once (#671). Applying `{p: {t: "abcdef"}}` to `input p = {t: "abc"} in {t: string[1..5]}` says `"p.t" has string length 6, expected 1..5`, without `p: ` in front.
- Fixed: a generated stacked bar whose segments are all hidden no longer gets an empty drawing in the browser (#665).
- Fixed: a small document of deeply nested Markdown no longer makes `renderActive` throw (#670). Before, 3 KB of `- ` (1,500 nested lists) ended in a `RangeError`, and 8 KB of them took 4 seconds to get there. Now quotes, lists, footnotes, `:::` containers, emphasis, links and labels nest up to 50 levels together (`MAX_MARKDOWN_DEPTH`, a new export). Deeper markers are shown as text, the first one gets a positioned error, and the rest of the page renders. Pages within the limit render as before. The size of the Markdown is still the host's to limit; docs/DESIGN.md §4.10 now says so and suggests 256 KB for a server.
- Fixed: a byte order mark at the start of a document, which some Windows editors write, is ignored (#674). Before, the page's first directives were read one character off, so a valid `:value[1 + 2]` was reported as an incomplete expression. Positions count from the first real character.
- A text box that rejects a value of the wrong length names its visible label and the allowed length, such as `Fund ticker needs 1 to 5 characters`, not the Calc name of the input (#603).
- New package `packages/cli` with one command, `activemd check` (#537). It is what `npm run check` runs here, and is meant for authors outside the repository, who run it as `npx @vchernoy/activemd check page.md`. Output and exit codes for one file are the same as before. New: several files in one call (each line names its file, `--json` gives an array with one object per file, and the exit code is the highest one), `--strict` (warnings also exit with 1), `--help` and `--version`. A document over 1 MiB is refused, a slow writer on standard input no longer fails the check, and control characters in file names and messages are printed as `\u001b`.
- Fixed: `if (x in [1, 2]) then 10 else 20` is read as `if … then … else`. Before, the comma inside the brackets made it the call form `if(c, a, b)`, and it was an error.
- Clearer messages for common mistakes (#613):
  - An unknown name or function suggests a close one: `unknown name "totl"; did you mean "total"?`. This covers formulas, `:value`, conditions, math, `apply` targets and the `input=` of an edit or slider. Names of one or two letters get a suggestion only for their other case, and names inside a module body get none.
  - A `min` or `max` outside the input's range is named: `max 20 is outside n's range 1..10; min and max can only narrow it`. `range=` on an edit or slider says where the range goes, and `in 0 to 5` says to write `0..5`.
- Docs: a starter document with its first repaired error, and an example of replacing and cleaning up a mounted document in a host (#613).
- New warning: `mean`, `min` or `max` of an array that can be empty (#547). With `input n = 3 in 0..5` and `xs = range(1, n)`, `mean(xs)` gives `xs can be empty; mean needs at least one element (guard it: if len(xs) == 0 then none else mean(xs))`. Nothing is said under a condition or in a loop's body, for `sum(xs)`, or when calc can't be sure of the length. Evaluation is unchanged.
- Playground: a first visit opens a start page with one live calculation and the examples as cards (#540). Saved drafts, `?example=` and share links open as before. `?playground` opens the Playground directly, and the name in its header leads to the start page.
- Playground: **Share with your AI** copies what you see in View as plain text to paste into an AI chat: every input, the visible values, which conditions hold, and the rows of tables and charts, at most 20 each (#639). Nothing is sent, and quiz questions and answers are left out.
- A `:::when` condition inside a quiz question that reads an array, record or string input is now an error when the page renders, like every other display in a question (#412). Before, the page had no message and the quiz showed only `This quiz cannot be checked here`. As with any render error, the page then publishes none of its quizzes until the condition is fixed.
- Playground on phones: only the name and Edit/View stay at the top; the other controls are one row that scrolls sideways and leaves with the page. The start page is shorter, so its examples begin on the first screen. **Write your own** says that it opens an example to change or delete.

- Docs: the controls reference, and with it `llms-full.txt`, now has "Calc in one page": operators and their order, every built-in function, whole-number inputs, comparing decimals and `$` in text (#654).
- Docs: README, AGENTS.md, the agent skill, `llms.txt`, docs/DESIGN.md, docs/CONTROLS.md and the CALC-* notes now match 0.37.0 (#633). Shipped features are no longer described as proposals, the DESIGN §14 example passes `npm run check`, the limits and directive tables list every enforced limit and attribute, and CONTROLS.md covers local Calc modules.
- Docs: the README has a diagram of how a document becomes a live page and what each package does (#642).

## 0.37.0

- Local Calc modules support explicit imports and exports, reactive input bindings with `with`, calls with record overrides and functions that read module inputs (#611). A document can define several modules. Calls share the document's analysis and evaluation limits.
- Module inputs can declare a shape for empty arrays such as `input lots = [] in array of {ticker: string, units: number}`. Keep size limits, ranges and finite choices on editable document inputs.
- Hosts can prepare Calc libraries and JSON records with `prepareModules` and pass the resulting snapshot to `renderActive` or `remarkActive`. The browser receives every supplied entry. Only include content authorized for every reader. See the [host guide](docs/CALC-REGISTRY.md).
- Upgrade the three packages together so the renderer and browser interpret the same program.

- `llms-full.txt`, the one-file authoring reference, may now be up to 96 KiB (was 64 KiB): the controls guide and the indexed examples had 19 bytes left. `docs/CONTROLS.md` now describes `prefix`, `suffix` and `caption=hidden` of generated tables in full.
- Generated tables: `prefix` and `suffix` on `::col` put a unit around each number of a column, e.g. `::col[Amount]{value=row.amount format=int prefix="$"}` (#607). Literal text, up to 16 characters each, on numeric columns only. A negative number keeps its sign in front of the prefix (`-$1,234`). The units survive live updates only with matching renderer and runtime versions. See [A month's budget in one table](examples/household-budget.md).
- Generated tables: `caption=hidden` on `:::table` keeps the required title for screen readers (the table's caption and accessible name) and does not show it, for a table under a heading that already names it (#607).
- Fixed: Markdown backslash escapes in a label that has a `{{…}}` placeholder or a live `:value` (#605). `:::line[Pay in {{last | plain}} dollars, \$ per month]` printed `\$`; it now prints `$`, as the same title without a placeholder does. This covers every label read from source: control, option and group labels, chart and table titles, column headers, slice, bar, segment and series labels, flow node and edge labels and generated bar labels. `\\{{x}}` is now a backslash and a placeholder; `\{{` stays a literal `{{`. The exported `scanPlaceholders(text, { escapes: true })` returns its literal parts with these escapes resolved.
- `{{name \| format}}` works in a directive label inside a Markdown table cell (#605), where a bare `|` ends the cell: `:edit[Price in {{last \| plain}}]{input=p}`. Outside a table `\|` keeps its meaning.
- One message when a control names a declaration that failed (#603). `input t = "abcdefgh" in string[1..5]` with `::edit[T]{input=t}` reported the length error and then `"t" is not an input, so it can't have a control`. Every control kind, a quiz seed and `options=` now leave the declaration's error as the only message, and the control's place shows `⚠ "t" has an error`. An `apply` target says `depends on an error in t`.
- New warning: a string option whose unquoted `value=VOO` names a string constant with a different value (#603). The option is still the text `VOO`; write `value="VOO"` if the text is meant. No warning when the constant equals the text, or when the input's domain lists the text and not the constant's value.
- New warning: string domain values, or option values of one control, that are equal after Unicode normalization (NFC) but stored differently, such as `"\u00e9"` and `"e\u0301"` (#603).
- A checkbox bound to a string input says `t is a string input; use :::radio or :::select for a choice` and shows a note in place (#603). The inline form used to leave its source text in the paragraph.
- Fixed: a long chain of arrays, each built from the one before, no longer overflows the JS stack. A chain of `scan`, `for`, `fold` or record arrays that reads an input gives `the calculation is nested too deeply (limit 1000)` on every path (the first evaluation, input changes, bindings, table rows); from 479 `scan` arrays on it threw a `RangeError` everywhere but in `apply`. Preparing a document no longer throws on 630 record arrays or block locals (length analysis, which now follows such chains at any length) or on 32 arrays of deeply nested expressions (simplifier). If the stack still runs out before the nesting limit, the result is that same error value, and `apply`'s message for it now names the limit.

## 0.36.0

- Generate select, radio, list box and checkbox options from a fixed catalogue (#600). [Edit ETF positions](examples/etf-portfolio.md) or [track repeated purchases](examples/etf-lots.md).
- Improved diagnostics for string comparisons, invalid input types, output limits and malformed conditional labels (#595).


- String controls (#598). Bind single-line text to edits and exact strings to radio, select, checkbox groups and list boxes. See [Build a watchlist](examples/string-controls.md).

- String inputs (#596) support finite string choices, Unicode length constraints, records and nested arrays. Record domains constrain the entire value. The Playground stores string leaves as tagged values inside structured snapshots. Older readers can skip entries containing unknown tags.
- **Host migration.** `InputValue` includes strings at any depth. Use `program.textInputs` for scalar text metadata and `allInputValues()` for complete snapshots. Update storage validation before upgrading an embedding app. Numeric `program.inputs` and `inputValues()` retain their previous meaning.

- Calc S1 strings (#593). Double-quoted JSON literals, inferred fields, homogeneous arrays, selection and exact equality. See [bilingual plan labels](examples/plan-labels.md).
- **TypeScript migration.** Handle `{kind: 'string', value: string}` alongside numbers and errors in `evaluate` and `session.get`. Host records can include strings and an array result can have `element: 'string'`. Use `compileDisplay` for plain text or numbers. Keep `compile` for numeric contexts. Use `InputArray` and `InputRecord` for structured inputs.

- Structured inputs (#578, #590) support nested records and homogeneous arrays with per-level size constraints. Declared fixed lengths and provable comparisons against bounds can participate in constant assertions. Existing unannotated empty inputs remain numeric arrays.
- Hosts upgrading from 0.35.0 should handle recursive values in `InputValue` (number, HostArray or InputRecord). Use `allInputValues()` for complete snapshots. `inputValues()` only captures numbers. Validate the complete replacement, including the combined slot limit, before saving. Keep the Calc, renderer and runtime packages together.
- Playground (#589) keeps legacy numeric links and uses a separate versioned payload for structured values. Test restore and reset in any embedding application with its own persistence.
- Optional paired `require` and `message` on actions (#563) and stable numeric `sortBy` on generated tables (#567). Existing actions and tables need no new attributes. Sorting changes presentation only.
- Five new worked examples and expanded authoring guidance (#591).

## 0.35.0

**Finite domains, assertions and array lengths.** An input can list the only values it takes, a document can check facts about its constant tables at render, and Calc knows the length of every array, checking indexes before anything runs. Upgrade Calc, the renderer and the runtime together.

- **Compatibility change (#579).** Calc preserves the order and repeated members of numeric array inputs, including values restored or written by `apply`. Reordering a sequence now updates readers. Checkbox groups and multiple selects continue to store sorted selections and reject duplicates. Standalone hosts relying on selection semantics should validate and sort their own selections.

**Finite input domains and constant assertions** (#566, #553). See [DESIGN §4.2](docs/DESIGN.md#42-definitions-and-inputs) and the [deposit terms example](examples/deposit-terms.md).

- Calc: `input h = 10 in [10, 15, 20]` (or `in name` for a constant array) lists the only values an input can take: up to 256 unique constants, in written order, with the default among them. `Definition.domain` and `ArrayInput.domain` hold the list, and `range` is its smallest and largest value, so the interval and length analyses use the domain's hull (`range(1881, 2026 - h)` has 126 to 136 elements). On an array input the domain constrains every member. `checkInputValue`, `session.set`, `apply`, `evaluate` overrides and restored snapshots skip non-members ("choose one of [10, 15, 20]"), and `checkApply` rejects a constant field outside the domain. Positioned errors for a default outside the domain, repeated, empty, non-numeric, non-constant or oversized domains, and a domain on a record input. The snapshot format doesn't change. `formatDomain` and `MAX_DOMAIN_VALUES` are exported. This form was a parse error before.
- Calc: `assert expr` at the start of a top-level statement checks a fact about constants during analysis, within its own step budget. Nonzero passes silently; 0 is "assertion failed" (with both sides of a constant comparison), an error value is "assertion failed: …" (an index outside its array with the index check's wording), and a live expression is "assert needs a constant expression; this one depends on input …". A budget that runs out is a warning, "the assertion could not be checked within calc limits". An assertion defines no name, is never evaluated by a session and never narrows ranges or lengths for later code. `Program.assertions` lists the statements' spans. `assert` stays an ordinary name elsewhere (`assert = 5`).
- ActiveMD: a `:::radio`, `:::select`, numeric `:checkbox`, checkbox group or multiple select option outside the bound input's domain is an error; a domain value that no option offers is a warning. `:edit`, `:slider` and `:input` on a domain input are errors for now, as is a quiz seed input with a domain. A button or control `apply=` with a constant outside a domain is an error at render. Assertions are checked at render and blanked in the source shipped to the runtime (`data-active-calc`), so readers never run them.

**Lengths everywhere** (CALC-NESTED "Lengths"). Calc knows the smallest and largest length of every array in a program, folds `len(xs)` of a known length, and checks indexes before anything runs.

- Calc: the length analysis follows function results (the body at each call, with the arguments' values), record fields (`b.rates`, `rows[i].a`), elements of arrays of arrays, block locals and array inputs (0 to 256 members), besides literals, `range`, `for`, `scan`, `if` and names. `Session.lengthOf(name)` gives `{ min, max }` for any array name, with `element` for an array of arrays; `lengthOf(program, name)` is exported.
- Calc: `len(xs)` of a known length is a constant when making `xs` can't fail, even when its elements read inputs: `len([a, a + 1, 3])` is 3, so `range(0, len(xs))` is bounded and `limit=` or an option `value=` can use it. Evaluation results are unchanged; `len([1 / d])` doesn't fold.
- Calc: index checks. `xs[i]` whose index is outside every possible length is a positioned error ("xs[1] is always outside xs: the index is 1, and xs has 1 element (indexes 0 to 0)"; "xs[0.5] never reads an element: an index must be a whole number"; in a function, at the call: "in at(…): a[i] is always outside a: …"). One outside for some inputs in their declared ranges is a warning ("xs[i] can be outside xs: the index is 0 to 10, and xs has 3 elements (indexes 0 to 2)"), given only when the index and the length don't depend on the same input and no condition above the index reads what it reads. `len(xs)` tests (`if len(xs) > 2 then xs[2] else 0`, also in `and`/`or` and `for` filters) narrow the length. At run time such an index is still an error value, as before. `xs[len(xs) - k]` is checked against the length alone, so it warns when `xs` can have fewer than `k` elements. `len` folds only where evaluation can't fail on the way (`len(rows[2].a)` past the end of `rows` stays the error) and never by cancelling floating-point arithmetic.
- Upgrading: a document whose calc indexes past an array for some inputs now gets a render warning. If a control offers fewer values than the input's calc range, declare the narrower range (`input filing = 1 in 1..2`).

**Fixed**

- Calc: a long chain of `for` arrays, each built from the one before (`a1 = for x in a0 do x + 1` … `a1500`), no longer overflows the stack while the program is prepared: the chain is reported as nested too deeply, as a shorter one already was. A chain whose arrays each read the one before more than once (`[p[0] + 1, p[1]]`) is prepared in linear time; it took exponential time. Preparing a document no longer throws when folding a constant would overflow the stack in the evaluator (a long chain of `scan` arrays); the expression is left unfolded. Results are otherwise unchanged.

## 0.34.0

**Presets and linked controls.** A reader can apply a preset, swap two scenarios or move a slider that adjusts another input. Upgrade Calc, the renderer and the runtime together and load the matching runtime stylesheet.

- Actions (#574). A button such as `::button[Swap]{apply="{a: b, b: a}"}` applies a record of input changes together. An action on a control reads the proposed number or array as `event.value`. Input names and formulas still refer to the previous state. An invalid field rejects the entire change. Reset, restore, host writes and updates from other actions do not trigger actions.
- Calculator groups (#572). `:::controls[Title]` groups labelled edits, sliders, numeric checkboxes and read-only results in a native fieldset.
- List boxes (#573). Add `size=3` to `:::select` for three visible rows. Add `multiple` to edit an array of selected values. A multiple select and a checkbox group can share an array when their options have the same values.
- Numeric controls (#568, #569). Edits support plain text `prefix`, `suffix` and `help`. A reactive `disabled` condition on an edit or slider preserves its input value while preventing edits through that control.
- Examples and authoring tools. [Compare two fund fees](examples/compare-fees.md) and [link two portfolio sliders](examples/linked-allocation.md). [Bike rental](examples/numeric-checkboxes.md) demonstrates independent numeric checkboxes (#565). The Playground now provides a single [offline authoring reference](https://activemd.app/llms-full.txt) (#570).

## 0.33.0

**Independent numeric checkboxes** (#558, #560). Use `:checkbox[Include fees]{input=fees}` for one setting or group several `::checkbox` controls under a `:::checkboxes[Settings]` legend. Each checkbox writes 1 when checked and 0 when unchecked. The default must be 0 or 1 and any declared range must allow both.

- Controls bound to the same input stay in sync through edits, reset and restore. The mounted runtime rejects host writes outside the two allowed values and skips invalid saved values.
- Upgrade the renderer and runtime together. Earlier versions display the inline syntax literally with a warning. The existing singular `:::checkbox` with `::option` still edits an array. Calc syntax and the snapshot format are unchanged.

## 0.32.0

**Charts from arrays.** Generated bar and line charts take `rows=` like tables, and calc bounds the length of `rows` to warn about arrays that are always empty or longer than `limit=`.

- Charts: generated bar charts (plain and stacked) and line charts take `rows=`, an array computed in calc, after an optional `from=`, as tables do since 0.30.0 (#517): `:::bars[Balance]{rows=path limit=40}` with `::bar[Year {{row.year}}]{value=row.balance}`. `row` is each element; `until`, `limit`, `every`, `format` (also with `labels=none`), the text for screen readers and the budgets work as with `next=`, and the messages are the tables' ("a generated bars chart takes next= or rows=, not both …"); arrays of arrays are refused. An empty array is an empty chart ("Nothing to show."; a line chart with no rows now says so too). The runtime rebuilds the chart as the array's length changes, to the server's HTML. Pies have no generated form, so no `rows=`.
- Calc and charts: the part of the length analysis (CALC-NESTED "Lengths") that `rows=` needs. `CompiledRows.rowsLength()` gives the smallest and largest length of `rows` over the inputs' declared ranges (literals, `range` with ends from constants and input ranges, `for`, `scan`, `if`, blocks, array names; `possibleLength` and `LengthRange` are exported). A table or chart whose `rows` is always empty gets a render warning, and so does one without `until=` whose `rows` can have more rows than `limit=` shows (those rows were cut without a note). Function results, elements, fields, array inputs and inputs without a range are not followed and give no warning.
- Examples: phone-plans draws its bar chart from the table's `rows=` records (one `::bar` line instead of five), and loan-schedule computes its years once with a `scan` that the table and the chart both show with `rows=schedule`.

## 0.31.1

- Calc: a host expression that names a constant definition, such as `::option[Single]{value=Single}` with `Single = 1`, is a constant again in programs whose cost bound is over the step budget. A loop over `range(0, n)` with a live `n` is bounded by the most an array can hold, so such a program is evaluated unsimplified (#275), and `Session.compile` read names from that graph, where nothing is folded: every attribute that needs a constant (`option value`, `min`, `max`, `step`, `limit`) failed with "needs a finite numeric constant proven within calc limits". `compile` now folds against the prepared graph and still refuses an expression that reads an input, a live definition, or a name whose result in the session is an error.

## 0.31.0

**Nested data (CALC-NESTED milestone 4).** `fold`/`scan` loop over arrays of records and can keep the
best element as the state (one pass for "the best window and its year"); records can hold arrays
(`{ rates: [...], starts: [...] }`, `statuses[filing].starts[k]`); and arrays can hold arrays
(`m[i][j]`, ragged rows, array state). `==`, `!=` and `in` compare all of them by length, then
element by element. Bars with hidden value labels accept `format=` for their accessible text
(#520). The entries below give the details.

- Charts: bars with `labels=none` (plain and stacked, authored or generated) accept `format=`; the hidden labels and the text alternative use it, initially and after updates (#520, #521). The monitor example gained a 5K2K preset (#523).

- Calc: arrays of arrays (CALC-NESTED milestone 4c), which completes milestone 4. An element is a number, a record or an array: `rates = [[1.5, 2], [1.75, 2.25, 2.5]]` (ragged allowed), read with `rates[row][col]`, `len(rates[i])` and `for r in rates do sum(r)`; a `for` body can give an array (`for i in range(1, n) do range(1, i)`); records go inside arrays of arrays and records hold them (`b.m[1][0]`, array name `b.m`). `fold`/`scan` take rows as the source and an array as the state, of one type at every step (records in an array state, or in an array field of a record state, are evaluated in full at each step, like a record state); a `[]` in the state takes the type a step gives it, and a state that would hold itself is an error. Functions take and return them (a parameter that becomes an array element may now be an array). `==`, `!=` and `in` compare them by length, then element by element; `in` warns "always 0" (`not in`: "always 1") when the lengths known from the text rule out every element. Host results are `{ kind: 'array', element: 'array', items }` (`NestedArrayResult`, `HostArray`), every node counted toward `MAX_HOST_ITEMS`; `Program.nestedArrays` and the `ArrayType`/`ArraysOf` field types are new, and `Signature.elements` is no longer produced. "an array can't hold arrays yet" and "for … do can't give an array of arrays yet" are gone: `sum`/`mean`/`min`/`max` of an array of arrays is an error with a hint (`sum(for row in m do sum(row))`), types deeper than 64 levels are an error, and `rows=` on a table refuses an array of arrays.
- Calc: records can hold arrays (CALC-NESTED milestone 4b). A field is a number, a record, or an array of numbers or of records: `single = { rates: [10, 12, 22], starts: [0, 12400, 50400, 1e20] }`, read with `single.rates[i]`, `len(single.starts)` and `for r in single.rates`, in literals, `with`/`with new`, `if`, blocks, destructuring, function arguments and results (inferred), arrays of such records (`statuses[filing].starts[k]`) and `fold`/`scan` state. A document record's array field is an array name (`get('single')` lists `rates`; `get('single.rates')` is an `ArrayResult`), and host results show an array inside a record as a frozen array. `==`, `!=` and `in` compare array fields by length, then element by element; array fields of different element types are an error at the operator. A loop state's array field is shared, one step per copy. An array field counts as one leaf of `MAX_LEAVES`. `Shape` now has array field types (`FieldType`: `'array'`, `'empty'` or `{ rows }`) and `HostRecord` fields can be arrays. "a record field can't hold an array yet" is gone; arrays of arrays stay an error. Messages for records whose fields differ only in type now say "records of different types".
- Calc: `fold` and `scan` over an array of records (CALC-NESTED milestone 4a, #483). The element is a record with lazy fields, as in `for`, and the state may be a record of the same type, so one fold finds the best element and its key: `best = fold b = windows[0] for w in windows do if w.drip > b.drip then w else b` gives `best.start` with `best.drip`, with no second pass to find the year. Works in function bodies too, where the element type is inferred from the fields read (`fn best(ws) fold b = ws[0] for w in ws do if w.v > b.v then w else b`). An element that becomes the state is evaluated in full, like every record state. The message "fold over an array of records isn't supported yet" is gone. The `phone-plans` example finds the cheapest plan as a whole row with one fold.

## 0.30.0

**Tables from computed rows.** `:::table{from=y18 rows=years until=… limit=40}` shows an array
computed in calc, such as a `scan`, after an optional `from` row, with no step function (#517,
CALC-NESTED milestone 3). `until`, `limit` and `every` choose the rows shown, as with `next`, and
`limit` counts `from`; when the array runs out first, the table ends there with no note. The array
is computed in full; only its display is cut. `next` and `rows` can't be used together, and `rows`
is for tables only for now. The `phone-plans` example shows one row per plan with `rows=`.

## 0.29.0

- **Record state for loops.** `fold` and `scan` can carry a record, the same fields at every step (CALC-NESTED milestone 2, #482): `scan` gives an array of records and `fold` the final record, also in functions. `[]` keeps its open element type through names and function results (#513). The `loan-schedule` example folds its twelve months. The entries below give the details.

- Calc: preserve the unresolved element type of `[]` through bindings and generic function results, so empty aliases fit record-array parameters and branches. Typed numeric or record empty arrays keep their element constraints (#512).

- Calc: `fold` and `scan` can carry a record state (CALC-NESTED milestone 2, #482). The initial value is a number or a record, and each step must give the same type: `years = scan y = y18 for age in range(19, 57) do nextYear(y)` is an array of 39 records, and `fold` gives the final record (the initial one over an empty source). Every field of each state is evaluated before the next step, so long loops don't grow the stack and an error in any field is the loop's error ("the state of fold, field b: …"). Works in function bodies too, with the state's type inferred from the initial value. The source is still an array of numbers; record-array sources come in milestone 4.

## 0.28.0

- **Arrays of records, faster number formatting and quiz fixes.** Arrays can hold records with numeric fields, be read with `rows[i].f`, passed to functions and compared with `==` and `in` (#507); hosts read them as `{ kind: 'array', element: 'record' }`, so a host that reads `items` as numbers checks `element` first. Formatted numbers reuse `Intl.NumberFormat` objects (#485). Quiz questions keep constant labels and report array-input reads in more places (#412). The README has a section on arrays of records and `examples/phone-plans.md` uses them (#509). The entries below give the details.

- Calc: arrays of records with numeric fields (CALC-NESTED milestone 1, #507). `[{ a: 1 }, { a: 2 }]` and a `for` body that gives a record make one; every element has the same shape. `rows[i].f` reads a field (a `.` may now follow `]`), `for r in rows` binds each record, and `len` takes one; `sum`, `mean`, `min` and `max` of one are an error that suggests a column. Functions infer an array's element type, so `fn total(rows) sum(for r in rows do r.bal)` takes any records with a numeric `bal`, and `fn first(xs) xs[0]` returns what the array holds. Arrays of the same element type can be compared with `==`, `!=` and `in`: lengths first (different lengths are not equal and no element is read), then every element in order; lengths known from the text that differ warn "always 0". `session.get` gives `{ kind: 'array', element: 'record', items }` with frozen plain records, every field evaluated, at most `MAX_HOST_ITEMS` (100,000) nodes; `ArrayResult` is now a union, so a host that reads `items` as numbers checks `element` first. `fold`/`scan` over an array of records, record state, arrays of arrays and arrays in records come later.

- Remark: numeric edit/slider and radio/select labels keep native constant-label diagnostics in quizzes without treating inactive nested bindings as array-input reads (#412).

- Remark: constant number-line mark, meter/grid and shape labels keep native diagnostics in quizzes without treating inactive child bindings as live array-input reads; live attributes remain checked (#412).

- Remark: constant table/number-line/flow titles preserve native label diagnostics in quizzes without treating inactive child math/directives as live array-input reads (#412).

- Remark: generated table headers and segment labels preserve constant-label diagnostics in quizzes without treating inactive child math/directives as live array-input reads (#412).

- Remark: quiz questions diagnose array-input reads in generated bar-template placeholders with local `row` scope, preserving literal child syntax, escapes and invalid-label behavior (#412).

- Remark: generated bar/segment value and visibility checks in quizzes use local numeric/record `row` scope, preserving invalid-expression behavior and avoiding false array-input reports (#412).

- Remark: quiz questions diagnose array-input dependencies in generated line-series values and `x=` labels with numeric/record `row` scope, including hidden charts (#412).

- Remark: quiz questions diagnose array-input dependencies in generated table columns with local numeric/record `row` scope, including hidden tables (#412).

- Remark: quiz questions diagnose array-input dependencies in generated table/bar/line `from`, `next` and `until` chains before hidden pruning, preserving local `row` scope (#412).

- Remark: generated bar-chart titles in quiz questions report array-input dependency errors before hidden pruning, with the same label parsing as explicit charts (#412).

- Remark: line titles and series labels in quiz questions report positioned array-input dependency errors, including mixed inline values and hidden charts (#412).

- Remark: line-series `show=` expressions in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Calc: invalid membership on a function parameter also used as a record points to membership regardless of expression order (#425).

## 0.27.0

- **Loops, membership and fresher sessions.** `fold s = init for x in xs do E` and `scan …` accumulate over an array as syntax (#451); `e in xs` tests membership (#423); a value that reads a computed array no longer goes stale after an input change in large documents (#455); quiz questions report array-input reads in charts, flows, shapes and meters (#412). The entries below give the details.

- Calc: a value that reads a computed array is recomputed when an input the array reads changes, also in documents that run unsimplified because their cost bound is over the step budget; it no longer keeps a stale value (#455).

- Remark: mixed inline-`:value`/placeholder labels in explicit quiz pie/bar charts now report array-input reads before hidden pruning, while preserving literal child markup and invalid-label behavior (#412).

- Calc: `fold s = init for x in xs do E` gives the final state of a loop over an array, and `scan …` the array of states after each element, as syntax rather than functions that take a lambda. The state is a number in this version; `fold` and `scan` stay usable as names (#451).

- Remark: plain placeholder labels/titles in explicit pie/bar charts inside quiz questions report positioned array-input dependency errors, including derived reads and hidden charts. Escapes and child-math literals match the renderer (#412).

- Remark: flow-label placeholders in quiz questions report positioned array-input dependency errors, including derived reads and hidden flows. Escaped and literal nested label syntax follows the renderer, avoiding duplicate child-math diagnostics (#412).

- Remark: flow-node and flow-edge activation expressions in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Remark: live triangle, rectangle and circle arguments in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Remark: meter values and grid fill expressions in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Remark: number-line point values and range endpoints in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Remark: explicit bar and segment `value=`/`show=` expressions in quiz questions report positioned array-input dependency errors, including derived reads and hidden questions (#412).

- Remark: pie-slice `value=` and `show=` expressions in quiz questions now report positioned errors when they read array inputs, including derived dependencies and hidden questions (#412).

- Calc: membership mismatch messages inside functions list known concrete record fields or open parameter field requirements, instead of only saying "a record" (#425).

- Docs: explain the required `Session.allInputValues()` member for host implementations and mocks, its numeric-only adapter limits, and the distinction from typed persistence (#412).

- Calc: a newline splitting `not in` outside parentheses reports one clear positioned error and preserves following statements (#425).

- Calc: an invalid right operand of `in`/`not in` now keeps its original positioned diagnostic without an extra membership type error. Independent operand errors and ordinary type mismatches are preserved (#425).

- Calc: membership now works inside an input default’s `if`/`else if` condition without extra parentheses, while the final `in a..b` still declares its range (#425).

- Calc: membership operator `e in xs` and `e not in xs` (#423). It is 1 when some element of the array `xs` is `== e`, otherwise 0, so a checkbox group's option is tested with `10 in extras`, as in `:::when[10 in extras]`, instead of `sum(for x in extras do x == 10)` (which still works). It shares `==`'s comparison and typing: a non-array on the right, or a left side whose type can never equal the elements' (a record or an array against an array of numbers), is a positioned error, never a silent 0. It binds like `==` and can't be chained; the first match ends the scan, and each element compared costs a step. `input x = 5 in 0..10`, `input extras = [10] in 0..100` and `for x in xs …` read as before.

- Math: localized scientific power notation such as fa-IR now renders its exponent as a superscript instead of a literal caret, preserving localized digits and signs on the server and live (#408).

- Charts: refused live labels retain their source identity, so duplicate segments and series are still detected when a label reaches a source or expression limit (#411).

- Math: refuse KaTeX's console-writing `\message`, `\errmessage` and `\show` commands before server rendering or live updates. The formula is shown as escaped source with a positioned error, preventing document text and reader values from reaching the console (#405).

- Quizzes: array-input reads in question value `good=`/`bad=` tone conditions now produce the same positioned render error as the value expression, including derived names (#412).

## 0.26.0

- **Array indexing, array functions and checkbox groups.** `xs[i]` reads an array element counted from 0, functions take and return arrays, array inputs hold a set of numbers, and `:::checkbox` groups edit them. **Behaviour change for documents:** math can no longer define macros (`\def`, `\let` and the like are errors, #250). **Type change for hosts:** `session.get` returns an `ArrayResult` for an array name. The entries below give the details.

- Quizzes: question `:value` expressions and math placeholders that read an array input now report a positioned render error before the quiz becomes inert, including derived names and hidden branches (#412).

- Calc: rejected array-input defaults retain kind `array` in `Program.names`, including computed defaults and nested arrays; their errors and invalid input state are unchanged (#412).

- Checkbox groups: unsupported `:checkbox` and `::checkbox` forms now warn at their source position and suggest the `:::checkbox` container; their literal rendering is unchanged (#412).

- Calc: arrays phase 2a (#406). `xs[i]` reads an element, counted from 0, of any array (a name, a literal, `range(…)`, `(for …)`, a call); the index can follow an input, and one that is not a whole number from 0 to `len(xs) - 1` is a positioned error value. Like `.field`, `[` reads an element only on the same line. Functions take, build and return arrays of numbers, with types inferred as for records: `fn big(xs, limit) for x in xs if x > limit then x`, then `total = sum(big(prices, 10))` or `top = big(prices, 10)` as a document array; an array where a number is needed (or the reverse) is an error at the call, and a record still can't hold an array, also through a generic function. **Type change for hosts:** `session.get` returns `{ kind: 'array', items }` (`ArrayResult`, frozen, evaluated on request with the session's limits) for an array name instead of `undefined`, so `NameResult` is `Result | RecordResult | ArrayResult`.

- Checkbox groups (#86, part 2). `:::checkbox[Extras]{input=extras}` with `::option[Insurance (+{{value}})]{value=10}` lines edits an array input: a native fieldset with a legend and labelled checkboxes, keyboard operable (Tab, Space), with the calc default's members checked. Options are unique constants within the input's range and must include every default member; groups sharing an input offer the same values and stay in sync, and while mounted only offered values are accepted from setters and restored state. Toggles, `session.set`, `initialInputs` and `resetInputs()` update every group without synthetic events; a browser-restored selection is adopted unless the host restored one; a rejected toggle is undone and announced. Every invalid group is a positioned error, and a `:::when` that can hide the only group of the input it reads is reported. New example: "Extras for an order" (`examples/order-extras.md`).
- Calc: array inputs, the model for checkbox groups (#86, part 1). `input extras = [10] in 0..100` declares an input whose value is a set of distinct numbers, always in one canonical form: sorted ascending, `-0` as `0`, frozen. `input picked = []` is a real empty set. `in a..b` bounds every member. Members are constants; a repeated or out-of-range member is a positioned error, as are more than 256 members per input or 2,000 in all array inputs of a document. Formulas read it like any array: `len(extras)`, `sum(extras)`, `for x in extras do …`, and membership as `sum(for x in extras do x == 10)`; only readers recompute when it changes. **API:** `session.set(name, value)` and `evaluate(program, values)` take `number | readonly number[]` (`InputValue`); an array input accepts any order, rejects duplicates and values of the wrong type, and an equivalent reordering is no change. `session.inputValues()` is unchanged and never includes array inputs; the new `session.allInputValues()` includes them. `mount(…, { initialInputs })` accepts arrays, and a number saved for what is now an array input is skipped, so old numeric snapshots restore everything else. Snapshots (`evaluate` overrides, `initialInputs`) are checked against the document cap as a whole, so one selection can grow while another shrinks. New exports: `InputValue`, `ArrayInput`, `MAX_ARRAY_INPUT_LENGTH`, `MAX_ARRAY_INPUT_TOTAL`, `arrayInputsRead`, `canonicalArrayInputs`, and `Program.arrayInputs`. Numeric controls bound to an array input, and quiz answers or conditions that read one, are positioned errors; a quiz group that reads one stays inert. The checkbox control follows in part 2.

- **Behaviour change for documents:** math can no longer define macros (#250). A formula that uses `\def`, `\gdef`, `\edef`, `\xdef`, `\let`, `\futurelet`, `\global`, `\newcommand`, `\renewcommand` or `\providecommand` is not handed to KaTeX: it shows its source in red ("macro definitions aren't supported in ActiveMD math"), on the server and after live updates, and the author gets a positioned error naming the command. Before, KaTeX expanded such macros, which could build nesting that the 100-level limit (#243) doesn't see, with an outcome that could depend on the browser. KaTeX internal commands (names with `@`, such as `\df@tag`, which `\tag{\df@tag}` turns into a self-referring macro) are refused too. Only whole command names match, so `\left` or `\leftarrow` are unaffected. No example or documented formula used them. New exports: `texMacro(tex)` and `TEX_MACRO_COMMANDS`.

- Remark: all `:::numberline` blocks of a document together have at most 2,000 ticks and marks (#355); a number line counts its ticks plus its points and ranges, at most 74. One past the limit shows the positioned error "document exceeds 2000 number-line ticks and marks in total" instead of its drawing (also reported in a hidden `when` branch), counted in source order like grid cells; one refused for another reason uses none of it. Every example and documented number line renders as before.


- Number formats (#391): `compact` uses the locale's scientific notation, with the same N significant digits, below 0.000001 and from 10¹⁵ in magnitude, so its text stays short: 5e-324 reads 5E-324 instead of about 330 characters, and 1e308 reads 1E308 instead of about 400. Other formats are unchanged: `auto`, `plain`, `int` and `fixed:N` keep writing every digit (1e308 has 309), since they promise no exponent. The notation follows the value rounded to N significant digits, so 9.99999e-7 and 0.000001 read the same, as do 999999999999999 and 1e15.
- Math (#391): in `{{… | fmt}}`, each run of non-numeric characters in the formatted text is one `\text{…}` instead of one per character, so compact words in Arabic, Devanagari and other scripts (with combining marks) shape as words in KaTeX's HTML output. The sign of a scientific exponent is set as an ordinary symbol, so "1.2E-7" doesn't read as a subtraction.
- Line charts (#391): when both `min` and `max` are fixed closer together than `format` can show, the end labels get the least extra precision that tells them apart, up to 15 digits: `min=9950 max=10050 format=compact` reads 9.95K and 10.1K instead of 10K twice. Labels that already differ, and the data table, are unchanged.

- Live chart titles: an open overflowing data table updates its accessible scroll-group name after a title-only input change, without waiting for a resize (#392).
- Live chart labels (#392): a stacked chart's segment labels count toward the 256 label expressions, and are reported, once instead of once per bar. A `:value` in a chart label that doesn't compile is now reported inside a hidden `when` too, like an invalid `{{…}}`. Diagnostics name a live label by its source rather than its current text. Rendered HTML is unchanged, except for the text of error notes (which now name a live label by its source) and documents near the label budget, where fewer expressions are now charged.

## 0.25.0

- **Calc `for` bodies, and a parse-time fix for nested loops.** `do` may be left out before a body that starts with `{`, `if` or `for`, and a body that ends in an `if` without `else` leaves the element out. Nested `for` loops no longer take exponential time to prepare. The 0.23.0 filter `if … do` keeps working, with a warning. The entries below give the details.
- Calc: nested `for` loops are prepared in time linear in their depth (#397 review). Since 0.23.0, a `for` whose source or filter held another `for` was costed three times per level, so 20 nested levels could stall `parse` for minutes; they now take milliseconds.
- Calc: `for` bodies (#396). `do` can be left out before a body that starts with `{`, `if` or `for`, which can't continue the expression before them: `for x in xs { y = x * 2; y + 1 }`. A body that ends in an `if` without `else` leaves the element out: `for p in prices if p > 10 then p`, `for x in xs { t = x * 1.2; if t > 15 then t }` (the condition sees the body's locals), and `if … then … else if … then …` with no final `else`. That is the only place an `if` may lack `else`; in an operand, an argument, a local or a `then` branch it is a positioned error. A source that ends in `}` needs `do` before a `{` body. The 0.23.0 filter `for x in xs if c do e` keeps working, with a warning that suggests `then`, and `else` after it is an error. Documents and examples now use `then`.

## 0.24.0

- **Line charts, live chart labels and two number formats.** `:::line` over generated rows (with its scale fixes), live values from `:value[…]` and `{{…}}` in chart titles and labels, the `plain` and `compact` formats, `format=` on a legacy `:input` slider, and the empty array `[]`. **Behaviour changes for documents:** `:value` inside a pie, bars or line title or label now shows the live value instead of the variable name and a warning; `format=` on a legacy `:input` number box, which was silently ignored, is now a positioned error that points to `:edit{format=…}`, and an unknown format on a legacy slider is an error too.
- Number formats (#144): `plain` and `plain:N` are `auto` and `fixed:N` without digit grouping, so a year reads 2026, not 2,026 (`:::line{x=… xformat=plain}`). `compact` and `compact:N` write large numbers short in the locale's words (1.2K, 3.4M, "1,2 млн") with N significant digits (2 by default, 1 to 15). Both work everywhere a format does: `:value`, `{{… | fmt}}`, slider readouts, charts, tables and line charts (`:edit` boxes keep `int` and `fixed:N`). Legacy `:input[x]{widget=slider}` takes `format=` for its readout, like `:slider`; on a legacy number box it is a positioned error pointing to `:edit{format=…}`. Line charts (#383): the value axis never steps by less than the format shows for `auto` and `plain` (0.000001) or for `compact` (relative to the largest number), so tiny values no longer get several gridlines labeled "0". Currency formats are not included: they need a currency and locale policy.

- Charts: live values in titles and labels (#240). In a `:::pie`, `:::bars` or `:::line` title and in a written `::slice`, `::bar`, `::segment` or a `::series` label, `:value[expr]{format=…}` and `{{expr | fmt}}` with a non-constant expression now show the current value and update with their inputs, instead of the expression's source with a warning (`:value`) or an error (`{{…}}`). The text for screen readers follows: the chart's name, the bar and legend text, a stacked bar's segment text and a line chart's data table caption and headers. The runtime renders the same HTML as the server after live changes. A value that fails shows `⚠ message` with a positioned error. Constant `{{…}}` is unchanged, a control directive in a label still warns, and the values count toward the 256 label expressions per document. Control, option and group labels, number lines, flowchart titles, table headers and generated-bar segments keep constant labels. Charts without live labels render the same HTML as before. The compound interest example's pie title now shows the term.


- Calc: the empty array literal `[]` (#388). Before, it was an error ("an array needs at least one element"). It fits wherever any array does: `if n > 0 then range(1, n) else []`, a `for` source, `sum`/`len` (0) and `mean`/`min`/`max` (the existing empty-array errors). A name whose value is only ever `[]` gets a warning, since calc can't add to it later.

- Playground: changing or replacing source also clears Include my values (#352), as it already cleared Include my quiz answers (#338). A share link made after editing or loading an example in place carries no `&in=` values until the box is ticked again for that document. An Edit/View switch on unchanged source keeps it.

- Line charts: defer server SVG construction until after sanitizing, avoiding a drawing that was immediately discarded. Rendered output is unchanged (#383).

- Line charts: fixed-end scales reduce the number of intervals when intermediate ticks cannot be represented distinctly, preserving both endpoints instead of repeating labels/gridlines (#383).

- Line charts (#365, part 2): `:::line[Title]{from next until limit every format min max x xformat xlabel}` with 1 to 8 `::series[Label]{value=expr color=N show=expr}` lines draws one line per series over generated rows, with the same generator attributes and `row` as `:::table`. The value axis runs from min(0, smallest) to max(0, largest) rounded out to round steps (2 to 6 labeled gridlines, never two labels with the same text in the chart's `format`), or from constant `min` and/or `max` (both: up to four equal steps the format can tell apart; values beyond are clamped). Rows are evenly spaced by their row number, so `every` keeps true spacing; `x=expr` labels them (formatted with `xformat`), otherwise they are numbered from 0, and about six x labels are shown so they don't overlap on a phone. A value that fails breaks its line at that row (a point between two gaps is a dot), shows `⚠ message` in the data table and the status line, and is reported at its series; nothing throws. `show=expr` (a document expression; it can't read `row`) removes a series from the drawing, the scale, the legend and the table while it is 0. The plot and legend are `aria-hidden`; the text alternative is a real table (x as the row header, then each series) that is always available to assistive technology and shown on screen by a "Show data" toggle. While the opened table is wider than its box, the runtime makes it a named tab stop ("Scrollable data: …"), so the keyboard can scroll it in Safari too. The SVG is drawn from numbers and fixed class names only, after sanitizing on the server (from the new `data-active-line-values`) and with DOM calls in the runtime, which renders the same HTML as the server after live changes. It scales to its container, works in every document style, dark mode and forced colors. A chart counts its most shown rows times (series + 1) toward the 4,000 generated table cells per document. Examples: "Savings, year by year" adds a line chart of the balance and what was paid in, and a new "What fees cost over time" (`examples/fees-over-time.md`) follows a balance with and without fees for up to 50 years.

## 0.23.0

- **Calc syntax, arrays and faster updates.** `if c then a else b`, function bodies that are any expression, destructuring, one newline rule, arrays of numbers (phase 1), generated rows for `:::table` and `:::bars`, and `session.set` recomputing only what a change reaches. **Behaviour changes for documents:** more reserved words (`then`, `else`, `cond`, `true`, `false`, `nil`, `none`, `missing`, `end`, `def`, `for`, `do`, `const`) are errors as names, and inside blocks a line that starts with `-`, `+` or `(` continues the line before it (#361). The entries below give the details.
- Generated rows (#365): `:::table` and `:::bars` can make their rows from a first row and a step instead of listing them. `from=expr` is the first row (a record or a number), `next=expr` the row after `row`, `until=expr` a live stop condition (the row for which it holds is the last one shown), `limit=N` a constant cap of 1 to 200 rows (required; not `max`, which bars use for their scale) and `every=N` shows every Nth row and always the last. Inside these expressions `row` is the current row, type-checked as `from`'s type; it hides a document name `row` (with a warning) and a block local hides it. The number of rows is live; the columns, segments and limit are constant. New `:::table[Title]` with 1 to 12 `::col[Header]{value=expr format=fmt}` lines renders an accessible table (caption, column headers, a row header per row) that scrolls inside its own box. A generated `:::bars` takes one `::bar[Year {{row.year}}]` line as the template of every bar, with `value=` or followed by `::segment` lines, so its label is live text and needs no `label=` attribute; `direction`, `stack`, `labels`, `format`, `max` and `show` work as in a written chart. Errors stop the rows with a status line (`⚠ until, row 4: …`) or show in their cell, all positioned; reaching `limit` before `until` is a warning and a status line. Every step counts toward the calc step limit; tables count their most shown rows times columns toward 4,000 generated cells per document, generated charts their most shown bars times segments toward the existing 2,000 bars and segments. Calc: `session.compileRows({ from, next, until, cells })` and `pickRows`. Examples: "Savings, year by year" now generates its table and stacked columns for 1 to 40 years with no hand-chained years, and a new "Loan schedule" (`examples/loan-schedule.md`) stops with the year the loan is paid off, so an extra monthly payment removes rows. The line chart (`:::line`) follows in a later change.
- Charts: follow-ups to #364 (#372). When `show=` hides every item of a chart, it says "Nothing to show.": a pie no longer says "every slice is 0", and bars no longer leave an empty list. A stacked bar whose segments are all hidden is hidden as a whole, instead of reading "B: ; total". A stacked total too large for a number (two `1e308` segments) is left out instead of reading "∞". Without CSS subgrid, the value above a vertical column is centered instead of at its right edge. While a flowchart or a row of vertical columns overflows, the runtime makes it a tab stop so the keyboard can scroll it in Safari too; one that fits adds none. Charts without `show=` render the same HTML as before.
- Calc: arrays of numbers, phase 1 (#376). `prices = [12, 30, 7.5]`, `range(1, n)` (whole numbers, inclusive, empty when the end is below the start), `for m in months do E` to map and `for p in prices if p > 10 do E` to also filter, and `sum`, `len`, `mean`, and `min`/`max` with one array argument. An array can be a document name, a block local or an `if` result, and its length can follow an input, up to 10,000 elements. Evaluation is strict, with steps charged per element; an error in an element is the array's error, and `mean`, `min` and `max` of an empty array are errors. Where a number is needed (arithmetic, `:value`, `{{…}}`, `when`, attributes, record fields), a whole array is a positioned error that suggests `sum(…)` or `len(…)`. Not yet: indexing, arrays of records or of arrays, arrays in user functions, `==` on arrays, showing an array, and a host result (`session.get` returns `undefined` for an array name; `names` lists it with kind `'array'`). `sum`, `len`, `mean` and `range` remain usable as names, and a user function with one of these names replaces the built-in. `[` and `]` are now operators, so a stray bracket in an already invalid block reports a different error.
- Calc: `session.set` and `reset` recompute only what the change reaches (#371). The session indexes once which definitions read which, and visits only those reachable from the changed input, in document order. It no longer copies every result or checks every definition. An input that one definition reads costs about the same in a program of 500 or 8,000 definitions (8,000: about 1,200 µs → 0.5 µs). An input that every definition reads is up to about 15% faster. Results and change notifications are unchanged. The runtime keeps one `set` per `input` event: Chromium already delivers at most one `input` event per frame during a slider drag, even with a slow handler, so coalescing per frame would not help there.
- Charts: vertical columns, stacked bars and `show=` (#364). `:::bars{direction=up}` draws columns on the same scale as rows, with negatives below a zero line and labels under the columns; many columns scroll inside the chart at phone widths. A stacked bar is a `::bar[Label]` line followed by its `::segment[Label]{value=expr color=N}` lines (up to 8, the same labels in the same order in every bar, one legend); `stack=sum` (default) stacks positives up and negatives down from 0, `stack=percent` normalizes each bar to 100% and needs values of 0 or more. `labels=total` (default for stacked charts), `value` or `none`. Each bar reads as one sentence for screen readers: "10 years: Contributed 70,000, Growth 45,000, Lost to fees 12,000; total 127,000". `show=expr` on `::bar`, `::segment` and `::slice` removes the item from the drawing, the scale, the legend and the text while it is 0, live; an evaluation error keeps it shown and is reported at its line. All bar charts of a document together have at most 2,000 bars and segments (a plain bar counts 1). Every invalid combination is a positioned error. Plain bar and pie charts render the same HTML as before. New example: "Where the money comes from" (`examples/stacked-bars.md`).
- Calc: a record-valued call is evaluated once per document record, not once per field (#351). The live fields of `r = f(x)` or `{ a, b } = f(x)` read one shared call, which runs once per evaluation pass, so a local that several fields use runs once. Constant fields still fold, and each field keeps its own dependencies. Reducing a function to one field is now done once per function and field, not once per call. In a 40-year recurrence with a 12-field record, parsing went from about 5× to about 2× the cost of the same calculator written with plain names, and evaluation and input updates from about 4–5× to about 1–1.6×. Values and diagnostics are unchanged.
- Calc: more reserved words, kept for future features (#367): `cond`, `true`, `false`, `nil`, `none`, `missing`, `end`, `def`, `for`, `do` and `const`. They can't name a value, input, function, parameter, local, destructured name or record field; a document that used one gets the positioned "is a reserved word" error. A `then = …` or `else = …` line after an unfinished `if` now says the word is reserved and which `if` read it, instead of `unexpected "="`.
- Calc: `if c then a else b` (#222), a keyword form of `if(c, a, b)`. The condition and branches are any expression (a block, a record, another `if`). `else` is required, and the else-branch extends to the end of the expression. `else if` chains are one multi-branch `if`, and `then` and `else` may start their own lines. `then` and `else` are now reserved words, like `if` and `fn`: a document that used them as names gets the existing "is a reserved word" error at that name. `if(c, a, b)` with commas keeps working, including `if (c, a, b)` with a space. A parenthesized condition without a comma, `if (x + 1) * 2 > 3 then …`, is the keyword form. Errors name a missing `then` or `else`.
- Calc: one newline rule (#361). A statement continues across a newline for as long as the next token can continue it, at the top level, in blocks and in function bodies. `x = 1 +` then `2`, `x = 1` then `+ 2`, a function body on the line after `fn f(x)`, `with` or an input's `in 0..10` on the next line, and a call whose `(` starts the next line now work. Records and parentheses need no special case. A continuation that wasn't meant, such as `a = b` followed by `(a + 1) * 2` in a block, is an error whose message ends "(line N was read as a continuation of line M; end line M with \";\" to start a new statement)". `fn f(x) { x } + 1` is now `x + 1`. Only text that was an error before changes meaning, except inside blocks, where a line starting with `-`, `+` or a call's `(` now continues the one before; Calc's checks report such a glue with the hint.
- Calc: destructure a record into names (#357). `{ x, y } = p` defines `x = p.x` and `y = p.y`, at the top level, in blocks and in function bodies; `{ x: px } = p` renames, and `{ x } = p` takes part of the record. The names are ordinary definitions (single assignment, define-before-use, unused-local warnings in blocks). A missing field or a number on the right is reported at the pattern with the existing field messages, once. A malformed pattern still defines its names, as errors. Messages now say "the record" instead of an internal name for a hidden block local.
- Calc: a function body can be any expression, as on the right side of `=` (#356): `fn foo(a) a + 1`, `fn clamp(x, lo, hi) min(max(x, lo), hi)`, and a record body without extra braces, `fn pt(x) { a: x, b: 2 }` (before, `{ { a: x, b: 2 } }`). Every body accepted before keeps its meaning. The body starts on the line of `fn`; a braced body is still one block or record with nothing after it; `fn f(x) = x` now says to drop the `=`.
- Remark: all `::grid` blocks of a document together have at most 2,000 cells (five grids of 400). A grid that would go past it shows the error "document exceeds 2000 grid cells in total" in place of its cells (also reported when the grid is in a hidden `when` branch); a grid refused for another reason renders no cells and uses none of the budget. Each cell is an element in the HTML, so before, a document of many grids rendered to very large HTML.

## 0.22.0

- **Records in functions, `with`, `==` and the host record kind (#316, #323, #327, #333).** Records can be passed to and returned from user functions, derived with `with` and `with new`, and compared with `==` and `!=`; `session.get` returns `{ kind: 'record', fields }` for a record-valued name. The entries below give the details.
- Docs: a Records section in the README and the calc package README; CALC-RECORDS, CALC-FUNCTIONS and DESIGN now say which release shipped each phase, and the README no longer calls 0.21.0's quiz snapshots unreleased.
- Examples: "Savings, year by year" (`examples/savings-years.md`) keeps each year in a record and computes it from the last with one function and `with`. "Which monitor, which cable?" picks the resolution as one record (`screen.width`, `screen.height`) instead of two parallel `if`s, and "Running pace" splits a time with two record-returning functions (`minSec(s).min`, `hourMin(s).h`) instead of four. Every value is unchanged; a test compares each binding with the previous version across the inputs' ranges.

- Playground: changing or replacing source clears Include my quiz answers, so a new quiz needs a fresh sharing opt-in. Switching Edit/View on unchanged source retains the choice (#338).

- Calc: an input bound that uses a comparison of records through a function, such as `0..lim * same({v: 1}, {v: 1})`, is now a constant when it evaluates within the step limit. Before, it falsely reported `unknown name "lim"` for a constant defined just above. If it can't be evaluated, the real error is shown (for example the step limit or a division by zero) (#346).
- Calc: a comparison of constant records through a function folds to a constant (#336), so `input n = 1 in 0..same({v: 1}, {v: 1})` works with `fn same(a, b) { a == b }`, as `0..({v: 1} == {v: 1})` already did. The folded constant records the steps its evaluation took; a definition like `ok = same({v: 1}, {v: 1})` still runs the comparison when evaluated, so the host's step limit is unchanged. A comparison too big for the budget is not folded.
- Calc: `RecordResult`'s `kind` and `fields` are `readonly` in TypeScript (#337), matching the frozen entry `session.get` shares, so a typed host can't write to it. Code that only reads it needs no change.
- Calc: an error in a record is reported once, where it is (#331). Before, a value that depended on it misled its readers. `x = bad with { q: 2 }`, `x = bad` or `x = f()` (with `fn f() { bad }`) then `y = x.q` said `"x" is a number, not a record`. `if(c, bad, { q: 1 })` said "the branches of if must all be records with the same fields, or all numbers". An `if` branch with the error now takes the other branches' shape, so the record still works when another branch is taken (`(if(1, { q: 1 }, bad) with { q: 3 }).q` is 3), and reading the errored branch reports its error. A value whose type depends only on the error now has an unknown type: reading its fields adds no diagnostic, and the reader's value is "depends on an error in x". Bindings behave the same. Values without an error keep their type errors.
- Calc: the host result kind for records, phase 5 (#333). `session.get('student')` now returns `{ kind: 'record', fields: ['age', 'income'] }` for a record-valued name instead of `undefined`, so a host can tell a record from an unknown name, list its fields and read each one by its dotted name (`session.get('student.age')`). Nested records work the same way (`session.get('q.state')`). No values are included, so no field is evaluated. **Type change for hosts:** `session.get` now returns the new `NameResult` (`Result | RecordResult`), and `evaluateExpr`'s lookup accepts it. Code that read `.value` only after checking `kind === 'value'`, as the runtime and remark do, needs no change; code that assumed `value | error` from `session.get` should handle `record`. `Result`, `evaluate()` and bindings are unchanged.
- Calc: a large record from a function can be derived and read: `(d(1) with {v: 2}).v` reads one field however many fields `d(1)` has, in the document, in bindings and in functions, as `d(1).v` already did (#330, #332). A derived record that becomes names (`y = d(1) with {v: 2}`) is still limited to 2000 numeric fields, with a positioned error, and so is a record literal as written. Before, a short document whose function returned a deeply nested record could make `parse` throw a `RangeError` or run out of memory with `(d(1) with {v: 2}).v`.
- Calc: a derive with an errored base or patch now reports its dependency error, including in functions and bindings, rather than a generic whole-record result message (#331).

- Calc: comparing records, phase 4 (#327). `a == b` is 1 when two records have the same fields and every field is equal, nested records included, and `!=` is its opposite: `student == { age: 25, income: 100000 }`, `older(s) != s`. Comparing records with different fields, or a record with a number, is a positioned error that names the field, not a silent 0: `records with different fields can't be compared: { x } and { x, tax }; only one has "tax"`. In functions, `fn same(x, y) { x == y }` works for two numbers or two records of the same shape. A comparison reads every field of both sides, so an error in any field is reported, and each field compared counts toward the step limit. A comparison of constant records folds to a constant. Records still can't be ordered with `<`. Hashing, which only sets and dictionaries would need, is left for later. Design: `docs/CALC-RECORDS.md`.
- Calc: unused-local warnings for block-produced records combine uses across all flattened fields and appear once per source local (#325). A local used by another field or a retained replaced field is no longer falsely reported as unused.

- Calc: deriving records, phase 3 (#323). `older = student with { age: student.age + 1 }` copies a record with some fields replaced, and `taxed = student with new { tax: 20 }` copies it with fields added; `student` itself is unchanged. `with` only replaces and `with new` only adds, so a typo is an error instead of a new field: `"student" has no field "incme"; did you mean "income"? Use with new to add a field`. A replaced field keeps its type. Derives chain left to right (`p with { a: 1 } with new { b: 2 }`) and nest (`q with { state: q.state with { balance: 0 } }`), and the right side can be any record: a literal, a name, an `if` or a call. In a function, `fn older(s) { s with { age: s.age + 1 } }` works for any record with `age` and keeps its other fields: `older({ age: 25, income: 1 })` is `{ age: 26, income: 1 }`. `with new` on a parameter whose fields depend on the call is a positioned error for now. Unchanged fields are shared and evaluated at most once, and constants still fold per field, also through calls: `older({ age: 25, income: rate }).age` is the constant 26. `with` and `new` are now reserved words. Design: `docs/CALC-RECORDS.md`.
- Calc: records in functions, phase 2 (#316). Records can be passed to and returned from user functions, nested ones included: `fn year(s) { b = s.balance * (1 + rate / 100); { balance: b, basis: s.basis, tax: s.tax + b * 0.15 } }`, then `y1 = year(y0)` and `y2 = year(y1)`, and `:value[year(y1).tax]`. Types are inferred from each function's body, with no annotations: a parameter needs the fields the body reads (an argument may have more), a result has exactly the fields written, and `fn wrap(x) { { value: x } }` works for numbers and records alike. Every call is checked against its function: `argument 1 of bal has no field "balance"`, at the argument. A body whose uses contradict each other (`x.a + x * 2`) is an error at the function even if it is never called, and both branches of an `if` must have the same fields, even if only one is read. Fields stay lazy and are evaluated at most once; a constant field of a call's result stays constant next to a live one (`pair(5, rate).c`). A record result becomes one name per field, as in phase 1, so hosts are unchanged. Inferred types are bounded (64 levels of nesting, 2000 parts per signature), and a record that becomes names has at most 2000 numeric fields. A function rejected because of its records is now reported once, at the function; its calls depend on that error instead of saying "is not a function". `with` and `==` on records are still to come. Design: `docs/CALC-RECORDS.md`.
- Playground: a Content Security Policy lets only the playground's own scripts run and allows connections only to its own site, so scripts a host injects, such as Cloudflare Web Analytics on vchernoy.xyz, are blocked (#321).
- Playground: an **Include my quiz answers** checkbox next to Share link (shown for documents with a quiz, off on every visit) adds your quiz progress to the link: the recipient sees the same questions, your answers and, if you checked, your result. Unticked, they start the quiz fresh. Quiz progress now also survives switching between Edit and View (#318).

## 0.21.1

- Quiz choice shuffling preserves prose between choices. Destroy restores each label to its exact authored position, so same-DOM remounts retain saved attempts even with prose between choices (#309).

## 0.21.0

- **Quizzes: Start, Check, Retake, with a snapshot per group (#301). Behaviour change.** Each quiz group now has one button in three states. Before **Start** its questions are hidden, and a line where the group begins ("Quiz · 4 questions") shows the Start button. At Start the group takes a snapshot of every input it reads (its question texts and math, its answers, its enclosing `when` conditions and its seed, drawn anew) and its questions and grading use only that snapshot, so moving a slider, another tab syncing inputs, a host calling `session.set` or **Reset** no longer changes questions under the reader's answers; a note says when the document's values differ ("This quiz uses the values from when you started. Retake to use the new ones."). **Check** grades from the snapshot and locks the fields; **Retake** (formerly Retry) takes a new snapshot and seed and clears the answers. The seed is never written to the document session any more, so hosts that save or share document inputs no longer carry it (`initialInputs` ignores it). `resetInputs()` returns every group to Not started. `::quiz-submit[Check]{start="…" retake="…"}` overrides the Start and Retake labels. New state API: `mounted.quizState()`, `mount(root, { quizState })` and `onQuizState(state)` (after Start, an answer, Check, Retake and Reset) with the exported `QuizState` (version 1: per group a fingerprint, status, snapshot inputs and raw responses; no readable answer key). The fingerprint covers the group's questions, answers, choices and conditions, the inputs it reads and the document's calc source, so an attempt saved before an edit to any of them is dropped (not regraded); moving the quiz or editing other prose keeps it. Stale or invalid entries are ignored per group, and restoring a checked group recomputes feedback without calling `onQuizAttempt`. `onQuizAttempt` attempts gain `inputs`, the snapshot. Without JavaScript or a manifest the HTML is unchanged. Host integration (TypeBridge, course-platform, the playground) follows separately.
- Calc: records, phase 1 (#298). `student = { age: 25, income: 100000 }` defines a record, and `student.age` reads a field. Access chains (`q.state.balance`) and works on a literal (`{ a: 1 }.a`), a block result or an `if` whose branches are records with the same fields. Records can be defined at the top level or as block locals, and nested. Wherever a number is needed (arithmetic, `:value`, `{{…}}`, `when`, control attributes), a whole record is a positioned error that names a field: `"student" is a record { age, income }; use a field, such as student.age`. Fields are lazy, and constants fold per field, so `limits = { max: 100, step: rate }` makes `limits.max` usable as a range end. Other errors: unknown field (with a close match), a duplicate field, more than 64 fields, a field read on a number, and `if` branches with different fields. Records can't yet be passed to or returned from functions, derived with `with`, or compared with `==`; each gets a positioned "not yet" error. Each numeric field is its own definition, named with dots (`student.age`), so hosts and the evaluator are unchanged. In `{{…}}`, a record literal anywhere inside counts as Calc, so `{{ 2 * ({ a: 10 }.a) }}` works while TeX such as `\sqrt{{a^{2}}}` stays TeX. A control label (#128) can't use a field of a record that also holds an input, even a constant field; attributes such as `max` still accept that constant. Design: `docs/CALC-RECORDS.md`.
- Playground: an **Include my values** checkbox next to Share link adds the values you see now to the link, so the recipient opens your scenario instead of the authored defaults. It is off on every visit, so personal numbers are never sent by accident. Older links open as before; values that don't fit the document, or are damaged, are ignored, and Reset values restores the defaults (#293).
- Playground: the Examples picker groups the examples under labelled separators, most interesting first: Tech (fetching 1 million records, queue recovery, monitor and cable), Finance, Math and science, Toy examples, then Controls and syntax. Groups and order come from the `##` headings in `examples/README.md` (#290).
- An error inside a function body now names the document line of the call (#286). Before, the line was counted inside the call's own calc block, so a call in a later block said "line 1". `parse` takes an optional `line` per block (the document line where its text starts); `renderActive` passes it, and the rendered root carries the lines as `data-active-calc-lines` so `mount` names the same ones. A call in a binding (`:value[inv(0)]`, math, `when`), whose error is shown where the call is, now says only the function: "division by zero (in inv)". Spans stay block-relative, so diagnostics are positioned as before. Without block lines (a host calling `parse` directly, or an older renderer), lines count from 1 in each block, as before.
- Saved quiz state is dropped when a question's own content changed: its prompt text, a binding or format in it, or a math template (#304). The fingerprint now also covers each question's text with its live elements replaced by their expressions, read before values, locale or choice order change anything. Saved states from before this change are dropped once.
- `destroy()` leaves quiz questions as authored: feedback removed and choices back in their authored order, so a host that mounts the same DOM again with a saved `quizState` restores a checked attempt instead of dropping it as stale (#307).

## 0.20.0

- Calc: user functions (#275). `fn name(params) { … }` defines a function whose body is a Calc block: `fn f3(x, y) { z = x + y + 1; x^2 - z }`, then `c = f3(1, 2)`. Functions are defined at the top level of a calc block and called anywhere below them, in later calc blocks and in bindings (`:value[f3(a, 2)]`, `when`, attributes). A body sees its parameters and the document names defined above the function, never the caller's locals; a function may call functions defined above it, so there is no recursion. Arguments are passed by need: one the body doesn't use is never evaluated, and a used one is evaluated once. A call depends on whatever inputs its function reads, so changing one recomputes exactly its callers. Calls whose needed arguments are constant fold to a number, and calls with some constant arguments are specialised. Errors are positioned: arity, unknown or later functions, a function used as a value and duplicate parameters; an unused parameter gets a warning, and an error inside a body names the call (`(in f, called on line 4)`). A function, or a call, that would nest more than 1000 levels deep through the functions it calls is an error at its definition; a host's tighter `maxDepth` is enforced where evaluation actually goes. Design: `docs/CALC-FUNCTIONS.md`.
- Examples use functions where a formula repeated: the loan payment's interest over other terms (`interestOver(years)`), the running pace's hours, minutes and seconds and Riegel's estimate, the free-fall time on each world (`fallTime(gravity)`) and each appliance's yearly cost (`yearlyCost(w)`). Every value is unchanged; a test compares each definition and binding with the old version across the inputs' ranges.

## 0.19.2

- A control whose `step` can't reach the input's starting value now explains why and how to fix it: the step counts from the start of the range, so the message lists the first few values it reaches and suggests starts that would work. For `input records = 1000000 in 1..100000000` with `step=1000` it says to start the range at 0 or 1000, or use another step.
- A formatted `:edit` box (`format=int` or `format=fixed:N`) no longer requires its `step` to reach the starting value. It is a text box whose arrow keys and step buttons add the step to the current value, so nothing is snapped: `input records = 1000000 in 1..100000000` with `step=1000` now works and steps 1,000,000 → 1,001,000. Sliders and plain number boxes still check, since the browser snaps them to the step.
- Styles: a formatted `:edit` box (`format=…`) now looks like a plain number box in the playground and in the sketch, brutal, notebook and chalkboard styles. Their rules only matched `input[type="number"]`, so the formatted box, a text box, kept the browser's default dark square border. The room a formatted box keeps for its arrows now wins over any padding a style or host page sets, so long values no longer run under the arrows.
- A number box without both bounds (no `in a..b`, `min` or `max`) is now as wide as a formatted box of the same value: both take 8 characters, or more when the starting value needs it (up to 12, or 14 with separators). Before, a plain box always took 8 and a formatted one only its starting value's length, so `:edit{input=x}` and `:edit{input=x format=int}` next to each other differed.
- A formatted `:edit` box's arrows now behave like a number box's: with a mouse or trackpad they show only while the box is hovered or focused (touch screens still always show them), and while the box has focus the wheel or a trackpad swipe over it steps it. An unfocused box lets the page scroll.
- An inline slider's own readout now sits on the text baseline, like a `:value` next to a slider with `output=none` (#271). It was centred on the slider, so `:slider{input=x}%` showed the number about a pixel below the `%` after it. The slider itself stays centred on the line; sliders without a readout and sliders in a control group are unchanged.

## 0.19.1

- Math: a formula whose groups (`{…}`, `\left…\right`, `\begin…\end`) nest more than 100 levels deep is not handed to KaTeX (#243). It shows the same red error as in 0.19.0, "the formula is nested too deeply", but at a fixed depth instead of wherever the stack runs out. The depth is counted from the source, skipping `%` comments and `\verb` text; nesting built by macros (`\def`, `\newcommand`) is still covered only by the catch (#250). KaTeX's parser has no depth limit; `\frac{` overflowed at about 600 levels in Node and about 300 on half the stack. The author now also gets a positioned error in `renderActive(…).messages`, and a warning when the formula fits now but some values (a negative number before `^` adds 3 levels) would push it past the limit. New exports: `MAX_TEX_DEPTH` and `texDepth`.
- A constant chart or control label that contains a value or control binding, which would be flattened rather than rendered, now gets a positioned warning at that binding (#240, #254). Rendering is unchanged.
- Examples (#251): the loan payment names each compound factor locally, free fall uses named choice IDs, and compound interest adds a deposit and earned-interest pie, hidden when the deposit is empty.

## 0.19.0

- Examples (#241): the ladder in "Visuals" tones its angle, shows it on a meter and checks it against the one-in-four rule; "API throughput" shows the share of the rate limit in use on a meter and the concurrency that reaches it.
- Examples (#232): the loan payment shows a pie of loan against interest, the first payment's split and total interest over other terms in a bar chart; split the bill picks the tip with a radio (a custom tip only when chosen) and notes what rounding up adds; the phone plans compare both bills in a bar chart and mark the break-even on a number line.
- Examples (#228): richer free fall (planet radio, custom gravity shown only when chosen, fall times on four worlds), right triangle (to-scale drawing and angles with `atan2`/`deg`), running pace (times over other distances, bars, a Riegel estimate) and appliance cost (an appliance select with a custom power box, yearly costs in bars).
- Calc: blocks. `{ defs; result }` is an expression with immutable local definitions, so a formula's intermediate steps no longer become document-wide names: `tax = { taxable = max(0, income - 14600); taxable * 0.1 }`. Locals are visible from their definition to the end of the block and may shadow outer names; only locals the result needs are evaluated, and an unused local gets a warning. Blocks work in calc blocks, `:value[…]`, `when` conditions and quoted attributes, and a constant block can be an input default or range end. Design: `docs/CALC-BLOCKS.md` (#217).
- Placeholders accept Calc blocks: `$$ {{ { y = x * 2; y } }} $$`, flow labels and control labels (constant there, as before) share one scanner, `scanPlaceholders`, exported with `placeholders` (#234). In a run of opening braces a placeholder opens at the last two, as math always did, so a block right after `{{` needs a space (`{{{ y = 2; y }}}` is reported with that hint). Inner braces count only when the text looks like a block (it starts with `{` or has a `;`), so double-braced TeX such as `\sqrt{{a^{2}}}` and `\frac{{x_{1}}}{2}` renders as before. Changes: a control label's `{{{{base}}}}` now shows the value in literal braces (`{{100}}`) instead of a "malformed interpolation" error, and an unclosed `{{` in math is now reported instead of shown as TeX.
- An input's default or range that isn't a constant names what it depends on: `the range end depends on input "x" through "k"`, or `the default depends on "z", which depends on input "x"` (#234).
- `PLACEHOLDER` (brace-free only) is deprecated; use `scanPlaceholders`.
- Math nested too deeply for KaTeX (about 2000 levels of braces) shows a red error, "the formula is nested too deeply", instead of throwing from `renderActive` or stopping live updates. `renderKatex` is the never-throwing renderer both use (#244).
- The unquoted-attribute hint also covers `{` and `}` and quotes the whole block: `max={ u = 10; u * 100 }` suggests `max="{ u = 10; u * 100 }"` (#234).
- Examples: "Percentages: practice" (`examples/percent-quiz.md`): a discount calculator and a seeded quiz with number, single-choice and multiple-choice questions; each Retry draws a new set of numbers (#230).
- Examples: fixes and polish (#225). Budget bars no longer show a division-by-zero error at zero income; the Rule of 72 example compares the estimate with the exact doubling time (`ln`) and no longer misstates rates below 1%; every edit and slider control has an accessible name instead of its variable name; the trip example shows currency and an unrounded share; formulas keep trailing zeros (`{{x | fixed:2}}`); the examples index is one set of grouped tables in Playground order.
- Examples: "Which monitor, which cable?" (`examples/monitor.md`): pixel density, screen size and data rate of a monitor, compared with DisplayPort links in a bar chart. It is also in the Playground's Examples picker.

## 0.18.5

- Inline controls get a little room above and below, so boxes on consecutive lines (for example a list of inline `:edit` fields) no longer touch or overlap their borders (#211).
- Playground: the reader-values help no longer says that loading any example restores authored defaults. Each example keeps its own saved values; editing source, Reset values or choosing the example already shown restores the defaults (#207).
- Playground: the Examples picker offers every document in `examples/`, named as in the examples index, and a first visit opens `examples/compound-interest.md`. The built-in sample string (compound interest plus a trip calculator) is gone; the trip calculator is `examples/splitting-trip.md`. Old `?example=sample` and `?example=api-rate-limit` links still work. Saved reader values for the API throughput example from 0.18.4 start over, because it is now stored under its file name (#210).

## 0.18.4

- Playground: an **Examples** picker offers the built-in sample, API throughput and queue recovery (named `?example=` links still work), and reader values survive a reload in the same browser, separately for the draft and each example. Reset values, editing source and loading an example restore authored defaults; share links still carry authored defaults only (#203).

## 0.18.3

- Formatted number boxes (`:edit{format=…}`) get step buttons like native number boxes: a press steps, holding repeats, and the button at a bound is disabled. They stay out of the Tab order and the accessibility tree (#197).

## 0.18.2

- Radio groups look like the other controls: no fieldset frame, a plain legend above evenly spaced options, and standalone-control spacing (#191).
- A run of two or more standalone controls is wrapped in `<div class="active-control-group">` and laid out as one grid: labels in a column (long ones wrap), every box starting at the same x, slider readouts after their range. Below 36em, and in browsers without subgrid, each label sits above its box instead (#189).
- `:edit{format=int|fixed:N}` shows large numbers with the locale's digit grouping (`1 500 000`) in a text box with `role=spinbutton`; it reads typed text in the locale's own way, steps with the arrow keys and re-formats on commit when that loses no digits. Plain `:edit` is unchanged (#190).

## 0.18.1

- Explain forbidden characters such as `<` and `>=` in unquoted directive attributes with a positioned quoting hint (#172).
- Standalone `::edit`, `::slider` and `:::select` render as their own paragraph (`<p class="active-control">`). Before, they could share a line on wide pages or stack without spacing; inline controls are unchanged (#184).

## 0.18.0

- Flowcharts: `:::flow[Title]{direction=down|right}` with `::node[Label]{id=… shape=box|round|diamond active=expr}` and `::edge[Label]{from=… to=… active=expr}` children. A deterministic layered layout on a CSS grid, edges as one SVG drawn from numbers only after sanitizing, live `{{…}}` values in labels, `active=` highlights for the current path, and a visually hidden list of steps as the text alternative. Limits: 40 nodes, 80 edges, 12 layers, 8 nodes per layer. New `@vchernoy/remark-active/flow` export (#162).
- Number lines: `:::numberline[Title]{min max ticks}` with `::point[Label]{value=…}` and `::range[Label]{from=… to=…}` marks on a constant axis, listed as text beside the drawing (#167).
- Meters: `::meter[Label]{value=… low high optimum}` (and inline `:meter`), a native `<meter>` with the value as text (#168).
- Grids: `::grid[Label]{total=100 filled=…}` shows N of M as cells, with "N of M" as text (#169).
- Tone: `:value[x]{good=… bad=…}` colors a value and adds ▲ / ▼ when a condition holds (#170).
- Shapes: `::triangle{a b angle}`, `::rect{width height}` and `::circle{r}` drawn to scale from live sizes, with the sizes (and a triangle's third side) as text (#171). New `@vchernoy/remark-active/visuals` export (#173).
- Docs: flowcharts in [docs/CONTROLS.md](docs/CONTROLS.md) (#175).

## 0.17.0

- An unquoted attribute value with spaces, such as `::bar[X]{value=min(a, b)}`, now gets a positioned error at the attribute with the fix (`value="min(a, b)"`), instead of a misleading error or silently becoming text (#163).
- Bar charts: `:::bars[Title]` with `::bar[Label]{value=expression}` children. Horizontal bars on one scale, negatives left of a zero line, `max=` for a fixed scale, `labels=value|none`, `format=`, and `color=1`…`8` per bar. The rows are a text list; the SVG is drawn from numbers only, after sanitizing (#160).
- Docs: [docs/CONTROLS.md](docs/CONTROLS.md), a syntax reference for every directive with each attribute's kind (live expression, constant expression, literal, input name) (#165).

## 0.16.1

- Render Markdown blockquotes with a vertical rule in the shared runtime stylesheet (#154, #155).

## 0.16.0

- Formats: `pct:N` for a number already in percent (`:value[us]{format=pct}` shows 60 as "60%"), next to `percent:N` for a fraction; `percent` and `pct` alone mean N = 0. They work everywhere a number is formatted: `:value`, `{{…}}`, slider readouts and pie labels (#144).
- Pie: `share=percent:N` sets the percentage format with the same specs as everywhere else; `digits=N` stays as a synonym, and HTML rendered with it keeps working (#151).

## 0.15.0

- Pie slices: optional `color=1`…`8`, so one meaning keeps one color across charts (`::slice[Bonds]{value=bonds color=3}`); without it the slice's position decides, as before (#148).

## 0.14.0

- Pie charts: `:::pie[Title]` with `::slice[Label]{value=expression}` children. Values are weights, normalized to percentages of the total, and the chart redraws when inputs change. `labels=percent|value|both|none`, `digits=`, `format=`. The legend is the text alternative; the SVG is drawn from numbers only, after sanitizing. New `@vchernoy/remark-active/chart` export for hosts (#143).
- Sliders: `output=none` hides the slider's own number (show it yourself with `:value[…]{format=…}` or an `:edit` on the same input), and `format=` formats it with the `:value` specs, e.g. `:slider{input=share format=percent:0}` (#142). Without either attribute nothing changes.

## 0.13.1

- Math: a positive number formatted only with grouping or decimal separators no longer gets parentheses after a binary operator: `$$1000 + {{2000|fixed}}$$` shows 1000+2,000 instead of 1000+(2,000) (#139). Negative numbers, scientific notation and the `^` case keep them.

## 0.13.0

- Document styles: `@vchernoy/active-runtime/styles.css` with `data-active-style` = `sketch`, `brutal` (neo-brutalism), `notebook` and `chalkboard`, plus `ACTIVE_STYLES` / `activeStyle()` for host pickers. The 0.12 `active-sketch` class and `sketch.css` keep working. Buttons keep their outline in the document ink when their text uses another colour. The playground's Hand-drawn toggle becomes a Style list (a saved Hand-drawn choice carries over).

## 0.12.0

- Optional hand-drawn look: `@vchernoy/active-runtime/sketch.css` restyles controls, questions and callouts with uneven outlines under an `.active-sketch` ancestor class (CSS only; controls stay native). The playground has a remembered Hand-drawn toggle.

## 0.11.0

- Constant control labels accept the same optional format suffix as math, such as `{{base | fixed:2}}` (#132).
- `fixed` is shorthand for `fixed:0` in prose values, math, and control labels (#132).

## 0.10.0

- Standalone edit and slider controls display their explicit bracket labels. Inline labels continue to supply accessible names (#127, #129).
- Numeric control and radio/select labels interpolate finite Calc constants. Each option label can use its own declared number as `value` (#128, #130).

## 0.9.0

- Optional `mount(…, { onQuizAttempt })` notifies hosts after successful Check with a detached, deeply frozen, versioned self-check snapshot (accepted responses, actual seed and score rows). No answer key, source, DOM, restore or persistence is included (#48).

- Calc input defaults and range endpoints accept proven finite constants from earlier definitions (#123, #125).
- Radio/select values and numeric control bounds and steps accept constant Calc expressions (#123, #124).

## 0.8.0

- Seeded quiz variants (#48): a group bound to `seed=name` draws that input within its declared range when the attempt starts and again on Retry (always a different value when the range allows), never on Check; dependents and math update. Unbound groups write no input. Optional `mount(…, { quizSeedSource })` for reproducible draws; a range with no integer leaves the group inert.
- Seeded groups show each choice question's options in a seed-derived order, reshuffled on Retry and keyed by choice identity (#48). Unseeded groups keep the authored order.
- Synchronize all three versions/internal/playground pins at exact 0.8.0.

## 0.7.0

- Render quizzes with Check / Retry (#48): with `renderActive(…, { quizManifest: true })`, valid question groups render as accessible controls carrying only identities, and `mount(root, { quiz })` grades a group against live values, shows per-question feedback and the score, freezes it, and Retry reopens only that group. The playground opts in. Seeded variants and a host attempt API follow.
- A quiz group whose manifest does not match its rendered controls stays inert; groups bound to `seed=` stay inert ("Randomized quizzes cannot be checked here yet.") until the seed lifecycle ships (#114, #115).
- Phone-plan example: the break-even sentence appears only when the plans actually cross (#113).
- Synchronize all three versions/internal/playground pins at exact 0.7.0.

## 0.6.2

- Generated footnote links now point at their sanitized ids, so footnote references and back-links scroll to their targets (#106, #110).
- Headings get safe GitHub-style ids (unique, Unicode-aware, with the sanitizer's clobber prefix), and local `#fragment` links resolve to them (#106, #111).
- Synchronize all three versions/internal/playground pins at exact 0.6.2.

## 0.6.1

- Keep colon-number text such as `3:1` or `16:10` in radio/select titles, option labels and edit/slider accessible names; Markdown had read `:1` as an unknown directive and dropped it (#100, #103).
- Open the playground's example in View on a first visit, so newcomers see the document working before its source (#101).
- Add a phone-plan comparison example (#102).
- Synchronize all three versions/internal/playground pins at exact 0.6.1.

## 0.6.0

- Add readable inline/standalone edit and slider directives with optional accessible-only bracket labels; preserve all legacy input syntax and calc-owned defaults (#90).
- Add native numeric select lists with visible labels, bounded validated choices, synchronized controls, accepted-state restoration and reset (#92).
- Extend authoring validation for quiz question/control types, expected expressions, tolerance, accepted-choice flags, seed bindings and point values (#70–#74, #80).
- Add pure identity-based answer checking, seeded choice ordering and weighted scores; opt-in bounded quiz metadata and runtime inspection/compilation/group self-check helpers (#75, #78–#79, #82–#84, #88). These do not implement quiz UI, attempt freezing, Retry or persistence.
- Isolate concurrent playground browser fixture caches (#77).
- Add native numeric radio groups with visible legends, keyboard navigation, shared choice validation, and calc-owned defaults (#85, #95).
- Refresh author/package docs and executable examples; synchronize all three versions/internal/playground pins at exact 0.6.0. Checkbox groups and button actions remain future work.

## 0.5.0

- Add deterministic seeded numeric draws and pure numeric answer checking; validate quiz groups before conditional pruning. These are foundations, not a complete quiz runtime/attempt API (#64, #65, #67).
- Add a named theme-aware prose color palette shared by sanitized rendering and optional runtime styling (#66).
- Show accessible inline input validation; preserve playground reader values across mode switches and improve phone control grouping and keyboard scrolling for wide formulas (#59–#63).
- Correct whole-count steps in sample people/night/year controls (#58).
- Fail closed when a release retry encounters package versions from a different or unknown source commit (#53).
- Synchronize all three package versions, internal dependencies and playground pins at exact 0.5.0.

- Parenthesize negative/compound numeric math placeholders before powers and after binary operators, preserving plain positive values, authored grouping and text-mode labels (#30).

- Add validated runtime `initialInputs` restoration for rendered/model-only inputs before refresh, synchronize programmatic model changes with peer controls, and expose `resetInputs()` for authored defaults and stale-error cleanup (#54).

- Preserve Markdown phrasing and typeset inline math in callout titles and details summaries, including live calc placeholders and conditional laziness (#32).

## 0.4.0

- Omit proven-false `when` subtrees and their runtime binding data before serialization (#46), preserving live initially hidden conditions, nested updates, source validation and lazy errors.

- Prepare calc definitions and document expressions with conservative constant propagation, range comparison proofs and lazy branch elimination (#45). Keep live dependencies, source diagnostics and evaluation-limit behavior; expose proven constant conditions to rendering.

## 0.3.0

- Logarithmic, exponential and trigonometric calc functions, angle conversions and shadowable `pi`/`e` constants (#41, #43). Invalid domains and nonfinite results use positioned errors; existing evaluation budgets remain in force.
- Positioned stray-container-fence warnings, including consecutive leftover lines, with guidance on longer outer fences and combined conditions (#40, #42).
- Documented radians, domains, constant shadowing, cross-engine approximation differences, and exact doubling-time versus Rule of 72 examples.
- All three packages, internal dependencies and playground pins are prepared at exact 0.3.0. Publishing uses the Actions release workflow.

## 0.2.0

Conditions (#31):

- Numeric comparisons, short-circuit logic, lazy multi-branch `if`, and rounded negative-safe `even`/`odd`; exact equality and existing deterministic budgets.
- Sanitized retained `:::when` blocks, nested visibility to depth 8, positioned condition/structural errors, and lazy hidden bindings. Calc blocks inside `when` are rejected; hidden controls retain global values.
- Positioned static self-hiding-control errors through transitive/enclosing dependencies and cross-block cycle warnings.
- Powers and roots example, including zero-safe formulas and the hidden-input `if()` gating pattern.

Styles and controls (typebridge#302; never released as 0.1.3):

- Share the playground callout palette, tinted backgrounds and title styles through optional scoped runtime CSS with overridable `--active-callout-*` variables and light/dark defaults.
- Optional stylesheet prefers locally installed STIX Two Math, Cambria Math and Latin Modern Math, with generic math fallback; no bundled fonts or requests.
- Runtime number controls use a bounded character width derived from range, starting value and decimal step; unbounded controls retain the default.
- Preserve native centered MathML matrix positions by removing the center-column override (#27).

- All three packages and internal dependencies are pinned to 0.2.0.

## 0.1.2

- Optional `@vchernoy/active-runtime/style.css`: scoped compact inputs, invalid-input outline and native MathML column alignment; consumed by the playground.
- `{{expr | spec}}` math placeholders share `:value` formats and locale-aware, TeX-safe substitution for server defaults and runtime updates. Existing `{{expr}}` output is unchanged; invalid formats report positioned diagnostics.
- All three packages and internal dependencies are pinned to 0.1.2; published through the Actions release workflow.

## 0.1.1 (2026-11-14)

No code changes. This release was made to verify token-free npm trusted publishing (OIDC) through `publish.yml`. It is published with provenance.

## 0.1.0 (2026-11-14)

First release (v0, see [docs/DESIGN.md](docs/DESIGN.md) §0).

### @vchernoy/calc

- `input x = n [in a..b]` and `name = expr`; numbers, `+ - * / % ^`, unary minus, parentheses.
- Built-ins: `round`, `min`, `max`, `abs`, `floor`, `ceil`, `sqrt`.
- Single assignment and define-before-use, with diagnostics and positions; errors are values.
- Limits on source size, definitions, nesting depth and evaluation steps.
- `createSession`: inputs, incremental recompute, change listeners, compiled binding expressions.
- Locale-aware `formatNumber` and `parseUserNumber`.

### @vchernoy/remark-active

- `calc` blocks, `:input[x]` (number box, slider; several per input, kept in sync), `:value[expr]{format}`.
- `{{expr}}` in `$…$` and `$$…$$`, typeset by KaTeX (MathML by default, `trust: false`).
- GFM, callouts `:::note|tip|warning|danger|important|exercise`, `:::details`.
- Untrusted-safe pipeline: raw HTML dropped, images become links, `rehype-sanitize`.
- `renderActive()` returns sanitized HTML with default values and positioned messages.

### @vchernoy/active-runtime

- `mount(root)` makes a rendered document live: controls, views and formulas update selectively.
- Range checks per control, restored-value adoption, lazy KaTeX, `destroy()`.
