# Calc blocks: value-producing nested scopes

Status: **implemented** (decisions D1–D5 below). The Calc core (lexer, parser, scope rules, lazy
locals, constancy) landed in #224; `{{…}}` placeholders in math and labels share one scanner
(`scanPlaceholders`, D1) and accept blocks since #234. Records were designed in #216 and shipped in
0.21.0 ([CALC-RECORDS.md](CALC-RECORDS.md)); this note uses their brace spelling (`{ name: value }`),
and a block can return a record.
Statement separators follow #218 (merged in #219). Released in 0.19.0. The note was written as the
design before the implementation; passages about the code before blocks are in the past tense.

Baseline: ActiveMD [`3bfe830`](https://github.com/vchernoy/active-md/tree/3bfe830).

## Why

Before blocks, every Calc name was document-wide. A formula with a few intermediate steps left those
steps as top-level names (`taxable`, `low`, `middle`, …). They could collide with other formulas,
they showed up wherever names are listed, and a second, similar formula needed a fresh set of
names. A block groups the steps of one computation and yields one value. Its names stay inside.

## The form

A block is an expression. It contains zero or more immutable local definitions followed by
exactly one result expression:

```calc
x = { y = 2; 5 * y } * 10 + 13     // 113; y is not visible outside
z = { y = 2; y^2 } + { 1 }         // 5
```

Inside a block, newlines and `;` separate statements, as they do at the top level of a calc
block (#218). Empty segments are ignored, so a trailing `;` is allowed. A newline follows the one
rule of DESIGN.md "Statements" (#361): a statement continues as long as the next token can
continue it, so `t` followed by a line `+ 1` is `t + 1`, while a next line that starts a
statement starts one. A mistaken continuation, such as `a = b` followed by `(a + 1) * 2` (a call
of `b`), is an error with a hint to end the line with `;`. Inside parentheses, newlines are spaces
and `;` is an error, as at the top level.

```calc
input income = 85000 in 0..1000000

tax = {
  taxable = max(0, income - 14600)
  low = min(taxable, 11600)
  middle = min(max(taxable - 11600, 0), 47150 - 11600)
  high = max(taxable - 47150, 0)
  low * 0.10 + middle * 0.12 + high * 0.22
}
```

### Decided brace cases (#217 comment)

| Source | Meaning |
| --- | --- |
| `{ x = 3; x + 1 }` | block, result `4` |
| `{ x }`, `{ 1 }` | block with only a result: the same as `x`, `1` |
| `{ x: 3 }` | record (#216) |
| `{ { x: 3 } }` | block returning the record `{ x: 3 }` |
| `{}` | empty record by grammar; **rejected in the first version** with a positioned diagnostic |

Consequences:

- Records have no field shorthand. `{ x }` can't mean `{ x: x }`, so every field is spelled `name: value`.
- After `{`, the parser looks at the first tokens. `name :` starts a record. Anything else
  (`name =`, or an expression) starts a block. `}` right away is the empty-record case.

## Scope rules

1. **Lexical, immutable.** A block reads names from enclosing blocks and document definitions.
   It cannot change them, and none of its names are visible outside it.
2. **Order.** A local is visible from its definition to the end of its block. Document names
   follow the existing rule: only definitions that come earlier can be used.
3. **Shadowing** across scopes is allowed, inputs included, with no warning: a local `rate` hides a
   document `rate` inside the block. Names are immutable, so `rate = 0.05` in a block can only
   define a new local. With rules 5 and 6, one name has one meaning in a block: a block that
   defines `rate` cannot also read the outer `rate` (D3, decided).
4. **No duplicates** in one block: `{ t = 1; t = 2; t }` is an error at the second `t`.
5. **Use before a local definition is an error, even when an outer name exists.** In
   `t = 1; a = { u = t; t = 2; u }`, the `t` in `u = t` is an error ("`t` is used before its
   definition in this block, line …"). It does not silently read the outer `t`.
6. **Self reference** is an error, as at the top level: `{ t = t + 1; t }`.
7. **Inputs stay at document scope.** `input` inside a block is a syntax error.
8. Reserved words and name rules are unchanged.

A block needs no capture list. An explicit way to reach a shadowed outer name (`use x as outerX`)
is not proposed. Rename the local instead.

## Values, types and evaluation

- A block's result type is its final expression's type: a number, a string, a record, an array
  or another block's result. No annotations are needed.
- Dependencies are the block's **free names**: document names read by any local or by the result,
  directly or through nested blocks. Local names never appear in `Definition.deps`. Changing an
  input recomputes exactly the definitions and directives that depend on it, as for any definition.
- **Evaluation follows dependencies from the result** (D2, decided). A local that the result does not
  need is not evaluated, so a failing unused local does not fail the block. This matches the top
  level, where an error spreads only to the names that use it. An unused local gets a warning.
- Lazy `if(...)` keeps working: in `if(c, { … }, { … })` only the chosen branch's block is
  evaluated. Both branches must yield compatible types (both numbers, both strings, or records with the
  same fields). No Missing value fills in for an absent branch.
- Steps and `maxDepth` count block nesting and local evaluation like any other expression nodes.

### Constancy

Expression preparation (#45) treats a block like any other expression. A block whose free names
are all proven constants folds to its value. Local definitions fold first, and constant locals
propagate into later locals and the result. An input-dependent local makes the block live, unless
existing simplification discards it (for example a leading constant `if` condition). Name
validation still runs before simplification, so a bad name inside a discarded branch is still
an error. An input's default is never proof of a constant.

```calc
input x = 5 in 0..{ units = 10; units * 100 }    // ok: the upper bound folds to 1000
input y = 1 in 0..{ k = x; k * 2 }               // error: the range end depends on input x (through k)
```

## Where blocks can appear

Anywhere Calc accepts an expression. Each site keeps its own result and constancy rule; the rule
applies to the whole expression, block included.

| Site | Rule kept | Example |
| --- | --- | --- |
| Definitions, operands, arguments, `if` branches | any numeric result | `fee = if(total > 10000, 0, { base = 300; base * 1.2 })` |
| `when` condition | numeric truthiness: 0 is false, any finite nonzero number is true | `:::when[{ adjusted = x + 2; adjusted > 5 }]` |
| `:value[…]`, chart values, math `{{…}}` | numeric result; live | `:value[{ y = 2; y * x }]` |
| Input default and range ends; `min`/`max`/`step`; option `value`; chart scales | proven constant | `max="{ u = 10; u * 100 }"` |
| Control, group and option labels `{{…}}` | constant, and no direct or transitive input reference at all (#128) | `{{ { m = value * 12; m } \| fixed:2 }}` |

In `when`, a block can be the whole condition (`{ a = x + 2; a > 5 }`), the result can be used
as a number (`{ a = x - 3; a }` is true unless `x` is 3), or a block can be an operand of the
outer comparison (`{ a = x + 2; a } > 5`). A record-valued condition is a type error at the
condition's position. For user-facing examples, prefer a named definition in
a calc block and a short reference in `when` or a placeholder.

In an option label, `value` keeps its meaning inside blocks. A local named `value` shadows it,
like any other local.

## Markdown and LaTeX boundaries

Checked on the baseline with `micromark-extension-directive`:

- **Quoted attributes keep braces intact:** `max="{ u = 10; u * 100 }"` arrives as written.
- **Unquoted attributes stop at `}`:** `max={1}` arrives as `{1`. The quoting hint (#163, #172)
  also fires for `{` and `}` since #234 and quotes the whole block (`attribute-problems.ts`).
- **Bracket contents keep braces:** `:::when[{ a = x + 2; a > 5 }]` and `:value[{ y = 2; y * 3 }]`
  arrive intact.

Placeholders needed a new scanner. Before blocks, three places found `{{…}}`, with two different
rules:

- **Math** used `PLACEHOLDER` in `packages/remark/src/tex.ts` (`/\{\{([^{}]*?)\}\}/`, applied
  in `plugin.ts`). It matched only brace-free text, so extra opening braces before a placeholder
  stayed TeX. `PLACEHOLDER` is still exported, deprecated.
- **Flow labels and control labels** used `indexOf('{{')` and `indexOf('}}')` loops in
  `plugin.ts`. Text with an inner brace was rejected as malformed.

All three now use one shared scanner, `scanPlaceholders` in `placeholder-scan.ts` (#234), with these rules:

- **Where a placeholder opens (D1, decided: option A).** In a run of opening braces, the
  placeholder opens at the last two. Extra braces before them are TeX in math, and literal text
  in labels. This was the math rule before blocks, so `x^{{{n}}+1}` keeps rendering as
  `x^{` + value + `+1}`.
- **Where it ends.** After the opening `{{`, count `{`/`}` depth. The placeholder ends at the
  first `}}` at depth zero. The complete text goes to the common Calc parser. A ` | format`
  suffix is split only at depth zero.
- **Inner braces count only for a block shape** (decided in the review of #239). A placeholder
  whose text has braces must look like a block: the first non-space character after `{{` is `{`,
  or the text contains `;`. Otherwise the braces are TeX grouping, as before blocks, so
  redundant TeX braces keep rendering: `\sqrt{{a^{2}}}`, `\frac{{x_{1}}}{2}`, `{{\mathbf{v}}}`,
  `{{ \text{a} }}`. In labels, inner braces without a block shape are a malformed interpolation.
  - Missed on purpose: a result-only block that is not first, such as `{{ 2 * {n} }}`. It means
    `2 * n`, and stays literal TeX.
  - Read as Calc although meant as TeX: a double-brace group that starts with a group or has a
    `;`, such as `\frac{{ {a}+b }}{c}`. These show an error, never a silent wrong value.
  - Newlines do not count: a multi-line block either starts the placeholder or uses `;`.
- **Blocks directly inside a placeholder need a space** after `{{`: `{{ { y = 2; y } }}`. The
  space is a hint, not a requirement: `{{ {` is a placeholder holding a block, `{ {{` is a TeX
  group around a placeholder, and `{{{` follows the rule above. Written without the space,
  `{{{ y = 2; y }}}` is reported with a hint to add it. After that space, nested blocks count
  depth normally, so five nested blocks around `10` are written `{{ {{{{{10}}}}} }}`, not seven
  braces in a row.
- An unclosed placeholder gets a positioned diagnostic. Existing literal and escape behaviour
  (`\{{`) is unchanged.
- Math and labels use the same rule, so authors learn it once.

### D1: `{{{` in math (decided: option A)

Before blocks, TeX authors could put a TeX group around a placeholder with no spaces. In
`x^{{{n}}+1}`, the regex skipped the first `{` and matched `{{n}}`. A scanner that opened at the
first `{{` would read `{{` + `{n}` + `}+1}` and report an error, breaking documents that worked. Option A
keeps them working, and the cost is a space before a block placed directly inside a placeholder.
The rejected option B opened at the first `{{`, as sketched in #217. It allowed seven braces in
a row, but needed a scan of published documents and a migration note.

Labels gained a meaning rather than lost one. Before, `{{{{base}}}}` in a control label was a
"malformed interpolation". Under option A, it shows the value with literal braces around it
(`{{100}}`); `control-labels.test.ts` changed with the scanner (#234).

## Errors (worked)

| Source | Diagnostic (position) |
| --- | --- |
| `a = { t = 2; t * 3 }` then `b = t` | unknown name `t` (at `t` in `b`); hint: `t` is local to the block at line 1 |
| `a = { t = 2 }` | a block must end with an expression; `t = 2` is a definition (at `t = 2`) |
| `a = {}` | an empty record has no fields (at `{}`) |
| `a = { t = 1; t = 2; t }` | `t` is already defined in this block, line … (at the second `t`) |
| `t = 1` then `a = { u = t; t = 2; u }` | `t` is used before its definition in this block (at `t` in `u = t`) |
| `a = { t = 2; t * 3` | missing `}` for the block opened at … (at the end of the expression) |
| `a = { t = 2; t } }` | unexpected `}` (at the extra brace) |
| `input y = 1 in 0..{ k = x; k }` | the range end depends on input `x` through `k` (at the block) |

## Examples

**Nested scope**

```calc
area = {
  w = 3
  h = { pad = 1; w + pad }     // inner block reads w from the enclosing block
  w * h                        // 12
}
```

**Record-valued result**

```calc
year = {
  taxable = max(0, income - 14600)
  { taxable: taxable, tax: taxable * 0.12 }
}
due = year.tax
```

**Input-driven block in a condition**

```markdown
:::when[{ adjusted = x + 2; adjusted > 5 }]
More than five after adjustment.
:::
```

**Annual tax: what improves, and what doesn't.** The `tax` block in "The form" above replaces
four top-level names (`taxable`, `low`, `middle`, `high`) with one. A reader of the calc block
sees one result with its steps grouped. A second year still needs a second block with the same
steps; scopes alone don't remove that repetition. User functions do: `fn` with a block body
([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), #275; released in 0.20.0). Arrays and loops later
shipped as syntax, with no lambdas ([CALC-ARRAYS.md](CALC-ARRAYS.md), [CALC-LOOPS.md](CALC-LOOPS.md)).

## Decisions

- **D1, `{{{` in math:** option A, see above.
- **D2, lazy locals:** decided. Evaluate only what the result needs, and warn about unused
  locals. Names in unused locals are still validated.
- **D3, shadowing inputs:** decided. Allowed by rule 3, with no warning. Rules 5 and 6 already
  stop a block from reading an outer name it shadows.
- **D4, a keyword `if` with block branches:** decided in #222 as `if E then E else E`. The
  condition and branches are any expression, blocks included, and `else` is required. The
  rejected spellings were `if c { … } else { … }` (a branch would have to be a block), `if c a
  else b` (the condition swallows the branch), `if (c) a else b` and `a if c else b`. See DESIGN.md.
- **D5, `{{name}}` in math:** decided. `{{…}}` evaluates its expression and inserts the value,
  for a name defined by a block as for any other. The proposal to typeset a definition from a
  lone `{{name}}` (DESIGN §6) is dropped, so no rule for typesetting a block is needed.

## Future reuse

Keep a block's rules reusable as a function or lambda body: a call would add immutable parameter
bindings in a new scope and then evaluate the block. That leaves room for user functions, `match`
or `case` branches, and lambdas for array operations (#108). User-defined functions were out of
scope here; they were since built this way ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md), #275;
released in 0.20.0). Arrays and loops (`for`, `fold`, `scan`) later shipped too, with no lambdas
([CALC-ARRAYS.md](CALC-ARRAYS.md), [CALC-LOOPS.md](CALC-LOOPS.md)). Still out of scope: optional types.

## Test plan (historical)

The plan written with the design: behaviour tests first, the existing suite as a baseline, each
new positive test failing for the intended reason, and each negative test asserting its
diagnostic text and source span. The tests are in `packages/calc/test/blocks.test.ts` and, for
placeholders and attributes, `packages/remark/test/block-placeholders.test.ts`,
`control-block-attributes.test.ts` and `unquoted-attributes.test.ts`.

- **Calc:**
  - one-line and multiline blocks give equal results;
  - nesting at several depths, sibling blocks, and blocks as operands, arguments and `if` branches;
  - every row in "Errors (worked)";
  - the brace cases `{}`, `{ x }`, `{ { x } }` and `{ x: 3 }`;
  - a trailing `;`, and `;` inside parentheses inside a block.
- **Dependencies:**
  - constant blocks fold;
  - direct and indirect input dependencies recompute;
  - input defaults and both range ends accept constant blocks and reject input-dependent ones.
- **`when`:**
  - through the real directive parser and renderer: a block ending in a comparison, a numeric
    result (zero and nonzero), a block as an operand, and a nested block;
  - changing an input across the threshold shows and hides the content.
- **Host:**
  - placeholders in math and labels: nested braces with and without spaces, adjacent
    placeholders, an unclosed placeholder, a `| fixed:2` suffix, `\{{` escapes, the D1
    compatibility case `x^{{{n}}+1}`, a block placeholder without the space (`{{{ y }}}` reads
    as a TeX or literal `{` around `{{ y }}`), and `{{{{base}}}}` in a label;
  - quoted constant attributes (`max`, `step`) accept constant blocks and reject input-dependent
    ones;
  - the unquoted `max={1}` hint;
  - option-local `value` inside a block in an option label.
