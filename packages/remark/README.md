# @vchernoy/remark-active

The Markdown side of [active-md](../../README.md): a remark plugin and a ready-made, sanitized pipeline.

```ts
import { renderActive } from '@vchernoy/remark-active';

const { html, messages } = renderActive(markdown, { locale: 'en-US' });
// html: sanitized HTML, complete with default values (no JavaScript needed to read it)
// messages: [{ message, line, column, severity }] for the author
```

## What it handles

- ` ```calc ` blocks: collected in document order into one program (`@vchernoy/calc`), hidden from readers (`showCalc: true` shows them as code).
- Readable 0.6.0 controls: `:edit{input=name}` and `:slider[Accessible name]{input=name step=0.1}`, inline or standalone (`::`). Optional brackets name the control without inserting visible text; omission uses the binding name. Defaults are declared in calc.
- Numeric choices (0.6.0): `:::select[Label]{input=name}` or `:::radio[Label]{input=name}` with child `::option[Label]{value=number}` directives. The group and option labels are visible, and the calc default must match an option.
- Native select groups: `:::select[Visible label]{input=name}` with direct `::option[Visible option]{value=10}` children and closing `:::`. Require 1–256 unique finite numeric values, a matching calc default and compatible ranges/domains across controls. See [delivery](../../examples/select-control.md).
- Legacy `:input[name]` is a number box. Add `{widget=slider}` for a slider, with `min`, `max` and `step` (they may only narrow the input's range) and `label="…"`. An input may have several controls (say a number box and a slider): they stay in sync and must use the same range.
- Formatted number boxes (0.18.2): `:edit{input=name format=int}` or `format=fixed:N` shows the number with the locale's digit grouping (`1 500 000`) in a text box with `role=spinbutton`.
- `:value[expr]{format=fixed:2|percent:1|int}`: a read-only view of a value or expression.
- `{{expr}}` inside `$…$` and `$$…$$` inserts the value; formulas are typeset by KaTeX as MathML (`output: 'htmlAndMathml'` if the page loads KaTeX's CSS). `$$…$$` written inside a line is display math. A Calc block works too (0.19.0), with a space after `{{`: `{{ { y = x * 2; y } }}`; in a run of opening braces a placeholder opens at the last two, so `{{{ y = 2; y }}}` is reported with a hint to add the space. A formula nested more than 100 levels deep (`MAX_TEX_DEPTH`, 0.19.1), or one that defines a macro (`\def`, `\newcommand` …, #250), is shown as source with an error.
- `:value[expr]{good=… bad=…}` colors a value and adds ▲ / ▼ when a condition holds; `:mark[text]{color=…}` colors prose.
- `:::when[expr]` shows its content only while the condition is nonzero (nesting up to 8).
- Charts: `:::pie[Title]` with `::slice[Label]{value=…}`, and `:::bars[Title]` with `::bar[Label]{value=…}`.
- Flowcharts: `:::flow[Title]` with `::node[Label]{id=…}` and `::edge[Label]{from=… to=…}`.
- Visuals: `:::numberline[Title]` with `::point` / `::range`, `::meter`, `::grid`, and `::triangle` / `::rect` / `::circle`.
- Quizzes: `:::question` with `:answer[expr]` or `::choice[Label]`, closed by `::quiz-submit`; rendered as controls only with `quizManifest: true` (see below).
- GFM, plus callouts `:::note|tip|warning|danger|important|exercise` (optional `[Title]`) and `:::details[Summary]`.
- Unknown directives (`Note:this`, `:span[x]`) are put back as the text they came from.

Calc expressions anywhere (calc blocks, `:value[…]`, `when`, quoted attributes, `{{…}}`) may use Calc blocks `{ defs; result }` (0.19.0) and (0.20.0) calls to user functions defined with `fn`. Quote an attribute that holds a block: `max="{ u = 10; u * 100 }"`.

Every directive and attribute is listed in [docs/CONTROLS.md](../../docs/CONTROLS.md).

Errors appear inline (`⚠ message`) and as `messages` with document line and column.

## Heading links (0.6.2)

Use `## Later` with `[Jump](#later)`. Headings get unique GitHub-style slugs, and
known local fragments are matched to sanitizer-prefixed IDs. Duplicate headings
use numbered suffixes; Unicode works in literal or percent-encoded fragments.
Raw HTML IDs remain disallowed. Slugs use initial rendered text and stay fixed
when live values change. Unknown/external links are unchanged (0.6.2 and later).

## Safety

Raw HTML in the Markdown is dropped. Output goes through `rehype-sanitize` (GitHub's schema plus the elements and `data-active-*` attributes this plugin emits) before KaTeX runs with `trust: false`. Calc has no access to anything but numbers.

`renderActive` doesn't throw on deeply nested Markdown: markers more than 50 levels deep (`MAX_MARKDOWN_DEPTH`: quotes, lists, footnotes, `:::` containers, emphasis, links and labels together) are shown as text, with one positioned error (#670). The size of the Markdown is yours to limit; 256 KB is sensible on a server, together with a time limit if other people write the documents ([Limits](../../docs/DESIGN.md#410-limits)).

`activeSchema` is designed for this default pipeline, where the only HTML is what the plugin generated. It allows `className` and the existing control/chart `data-active-*` attributes on generated elements (the highlighting marker is restricted to code), and the steps after the sanitizer (math typesetting, chart and flow drawing) act on them. Don't combine it with `rehype-raw` or other author-supplied HTML: a host that allows raw HTML should use its own, narrower schema.

## Output for the runtime

The document is wrapped in `<div class="active-doc" data-active-calc="[…calc sources…]" data-active-calc-lines="[…first lines…]">`; the lines let the runtime name the same document lines in errors inside functions. Controls carry `data-active-input`, views `data-active-value` (and `data-active-format`), and math `data-active-tex` with the `{{…}}` template. `@vchernoy/active-runtime` reads these to make the page live.

## Optional static Python coloring (0.40.0, #698)

A trusted host may pass `highlightCode: true` to `renderActive`, `createProcessor` or
`remarkActive` in its own compatible pipeline. This marks up to eight small nonempty ordinary
fences with explicit lowercase language `python` or `py` and **no metadata**:
`<pre><code class="language-python" data-active-highlight="python">…</code></pre>`.
The marker follows the original code node via its properties, survives the default sanitizer
only on `code` with the fixed value `python`, and is not executable. The code stays plain,
escaped text, and the renderer remains synchronous with the same diagnostics and calculations.
For a trusted host choosing the unreleased long-document scheduler (#717),
`highlightCode: 'viewport'` marks at most 256 eligible fences / 128 KiB of text
with the same per-fence bounds. Discovery is not a promise to color all of them: the
optional browser mode applies separate viewport/work/DOM caps. The original
`highlightCode: true` still marks only eight / 8 KiB. Without the opt-in the output is unchanged. Nothing loads a grammar or tokenizes code on the server.

See [optional browser enhancement](../runtime/README.md#optional-static-python-coloring-0400-698)
for the trusted-host API, input limits, cancellation and its restricted resource model. Do not
enable this solely because a document or shared link requests it.

## Math helpers

- `scanPlaceholders(text, { escapes? })` finds `{{…}}` placeholders the way math and labels do (0.19.0) and returns `{ parts, matches, unclosed?, malformed? }`, where each match is `{ start, end, source }`; blocks are included. `placeholders(tex)` returns just the expressions, without format specs. `PLACEHOLDER` (brace-free placeholders only) is deprecated; use `scanPlaceholders`.
- `texDepth(tex)` counts how deeply a formula's groups (`{…}`, `\left…\right`, `\begin…\end`) nest, and `MAX_TEX_DEPTH` (100) is the deepest formula handed to KaTeX (0.19.1).
- `texMacro(tex)` returns the first macro-defining command in a formula (`'newcommand'` for `\newcommand`; the names are in `TEX_MACRO_COMMANDS`), or `undefined` (#250).
- `renderKatex(katex, tex, displayMode, output?)` renders with the KaTeX you pass and never throws: a formula deeper than `MAX_TEX_DEPTH`, one that defines a macro, or one KaTeX can't render, becomes KaTeX's red error with the source as text (0.19.0). `renderTex(tex, displayMode, output?)` does the same with the bundled KaTeX.

## Using the plugin in your own pipeline

Use `createProcessor(options)`: it returns the full unified pipeline that `renderActive` runs, so you can add your own plugins to it or call `process`/`processSync` yourself. The order is `remark-parse`, `remark-gfm`, `remark-directive`, `remark-math`, `remarkActive` (which also limits nesting while parsing, so attach it directly, after `remark-parse`), `remark-rehype`, then `rehypeActiveWrap`, image links, heading ids, footnote links, `rehype-sanitize` with `activeSchema`, `rehypeActiveKatex`, `rehypeActivePies` and `rehype-stringify` with `allowDangerousHtml`.

A hand-built pipeline from the exported pieces (`remarkActive` after `remark-directive` and `remark-math`; `rehypeActiveWrap` after `remark-rehype`, then the sanitizer, `rehypeActiveKatex` and `rehypeActivePies`) is partial. The image, heading and footnote steps are not exported, so it loses:

- image links: Markdown images stay `<img>` and load as soon as the page is shown;
- heading ids, and `#fragment` links that resolve to them;
- footnote links that point at the sanitized targets.

Without `rehypeActivePies`, pie and bar charts, flowchart edges, number lines and shapes have no SVG.

## Quiz metadata preparation (0.6.0)

`renderActive(source, { quizManifest: true }).quiz` exposes a bounded version1 manifest
only for an error-free render. It preserves source-order/hidden groups, generated
identities, original locations, conditions, seed names, normalized weights and numeric
answer options or stable choice IDs/correct flags. Choice `labelSource` is untrusted
Markdown, not HTML. The manifest is not embedded in HTML. With `quizManifest: true`, quiz
directives render as controls (0.7.0); passing the manifest to `mount(root, { quiz })` enables Start / Check / Retake (#301). `::quiz-submit[Check]{start="Begin" retake="Try again"}` overrides the Start and Retake labels; they reach the HTML as `data-active-quiz-start` / `data-active-quiz-retake` on the button (sanitized text attributes), while the button's text stays the Check label so the page without JavaScript is unchanged. Default callers have no quiz property; invalid or
oversized metadata is omitted atomically. See the [normalized quiz metadata contract](../../docs/DESIGN.md) for limits and identity/visibility scope.
