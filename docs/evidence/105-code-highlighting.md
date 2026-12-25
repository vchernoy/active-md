# Research: static syntax highlighting and reactive code templates (#105)

**Status:** proposal for review, not a language spec or implementation. Related: #686 (executing Python is a distinct feature). Dream Python/ActivePress needs ordinary Python code highlighting regardless of template interpolation.

## Current integration

- `packages/remark/src/render-active.ts` uses a synchronous unified/remark/rehype pipeline, with sanitization before trusted math/chart postprocessing. Ordinary Markdown fences become pre/code text.
- TypeBridge's viewer imports the same renderer and stylesheet; Course Platform uses it for active documents in both server and client preview. The outer/trusted MDX compilation path (site/course pages) is separate; it would need its own tested HAST integration, or Python articles rendered through ActiveMD.
- Do not confuse code highlighting with executing Python, or change ordinary fences to evaluate Calc. No network requests, scripts, executable HTML or new CSP permissions are needed for static highlighting.

## Recommendation: separate the delivery stages

1. **Static fences first**, especially Python. An allowlisted explicit language tag (e.g. python) activates a synchronous HAST tokenization helper. No auto-detection, no dynamic language imports, no interpretation of `{{...}}` in ordinary code. Unknown languages, omitted language, invalid/oversized or bounded-fallback input stay plain and keep source text/whitespace. Use existing renderer styling/theme conventions; tokens are text nodes and fixed CSS classes, not HTML strings. Reuse the same helper in trusted MDX if that proves needed for Dream Python.
2. **Opt-in reactive plain code** as a separately reviewed change: exact language + active metadata (e.g. python active), as proposed in the existing issue. Finite numeric Calc values only, plain/decimals formatting with locale-independent output, explicit escaping for literal template delimiters. None, strings, arrays, records, invalid format or evaluation errors should not silently generate broken code. Use last valid text with an accessible diagnostic for update failure; no execution. Preserve whitespace and copying. Cap placeholders and source/output and charge existing evaluation budgets; defaults/SSR/hydration match, when-blocks and quiz isolation behave like existing active outputs. Decide exact grammar and failure semantics with maintainer before implementation.
3. **Reactive highlighting** separately. Tokenizing an unsubstituted template once is not generally correct: a placeholder may appear inside a string, comment, or lexical boundary, and replacement can alter token classification. Initially make reactive fences plain rather than promising token stability. Later consider bounded re-tokenization of the final text or a deliberately restricted segment model; do not inject raw HTML or use unsafe DOM replacement.

## Candidate comparison (research prototype)

All three are MIT packages. Tested a Python-only entry point with no repository dependency edits; ESM browser bundles from esbuild 0.28.2, minified, target ES2022, gzip -c. Shiki used the JavaScript regex engine, Python grammar and github-light theme; lowlight registered only the explicit Python grammar; refractor core registered Python. These are standalone incremental estimates, not a measured ActiveMD bundle delta.

| Package | Browser JS bytes | gzip bytes | Normal 82-character highlight | Largest stress AST JSON |
| --- | ---: | ---: | ---: | ---: |
| lowlight 3.3.0 | 26,859 | 10,462 | 13.48 ms | 179,011 |
| refractor 5.0.0 | 32,930 | 12,204 | 11.16 ms | 2,097,180 |
| Shiki 4.8.2 | 268,512 | 73,644 | 129.72 ms | 33,438 |

Test input: Python pathlib import, typed function and f-string; five stress sources ~15–16 KiB: malformed f-string with repeated braces/quotes, 16,384 opening parentheses, repeated identifier characters, comment with escaping, repeated backslashes in a double-quoted string. Each sample in a fresh Node process with a 5-second wall-clock timeout. All completed; slowest highlight() of this small corpus: 41.01 ms (lowlight), 88.95 ms (refractor), 275.66 ms (Shiki). Initialization time excluded from highlight duration; Shiki's first actual call may include lazy grammar work. Measurements are single observations on shared cloud CPU, NOT guarantees. Refractor expanded parentheses into ~2 MB JSON token nodes despite tiny source, a useful reason for explicit output/DOM-node limits. Lowlight returned HAST with class tokens; refractor also HAST but Prism classes. Shiki emits token styling and heavier regex engine/themes; adapting output to a strict sanitizer and synchronous renderer is more involved.

Reproduction sketch:
```js
// Lowlight
import { createLowlight } from "lowlight";
import python from "highlight.js/lib/languages/python";
const hl = createLowlight({ python });
export const highlight = (source) => hl.highlight("python", source);
// Refractor: import { refractor } from "refractor/core";
// import python from "refractor/python"; refractor.register(python);
// Shiki: createHighlighterCore from shiki/core, engine from
// shiki/engine/javascript, @shikijs/langs/python, @shikijs/themes/github-light.
```
Bundle each entry with esbuild --bundle --minify --platform=browser --format=esm --target=es2022, gzip and record size. Compare locally before changing pinned production dependencies. Sources: [lowlight](https://github.com/wooorm/lowlight), [rehype-highlight](https://github.com/rehypejs/rehype-highlight), [rehype-sanitize highlighting](https://github.com/rehypejs/rehype-sanitize#example-syntax-highlighting), [refractor](https://github.com/wooorm/refractor), [Shiki bundles](https://shiki.style/guide/bundles), [Shiki performance](https://shiki.style/guide/best-performance).

**Provisional preference:** lowlight with explicit grammars (Python initially, other languages based on concrete demand), because it has a small synchronous AST entry point and no WASM/async setup requirement. Do not use default all-language registries or automatic detection.

## Security and resource model

The prototype does not establish a deterministic bound on regex runtime. Even bounded input can yield catastrophic regex complexity; limiting output after tokenization cannot prevent temporary resource exhaustion. ActiveMD handles untrusted documents and synchronous rendering, so a fully reviewed design must demonstrate acceptable adversarial latency for the chosen grammars, use conservative per-line/per-block/aggregate input and token budgets, and decide whether to restrict initial highlighting to trusted publishing paths or use separately bounded worker-based highlighting/fallback for untrusted documents. A timeout in the prototype subprocess is not a runtime guarantee. Do not weaken CSP or bypass an existing sanitizer to add colors.

Use HAST text/span nodes only, ensure flattened text exactly matches source; reject any unexpected element, property, or excessive token count (fallback plain). Fixed, reviewed token classes plus stylesheet, no inline styling nor arbitrary language-derived classes. Highlighting should not increase allowed HTML for user-supplied code. Keep high-contrast light/dark tokens, accessible plain code and mobile horizontal scroll. If the sanitized HTML is constructed by a later trusted AST-only transform, its security assumptions and location must be explicit.

## Acceptance tests for implementation, not claimed passed

- Real bilingual Dream Python fences: nested indentation, typing annotations, comments, strings, f-strings, multiline strings, and code containing HTML/script-like text or literal templates.
- Unknown/unsupported/no language, malformed metadata, long code and pathological regex/token inflation: plain fallback and source equality.
- SSR/client preview/export parity, both light/dark styles, keyboard selection and copy, mobile wrapping/scrolling; no network request or script execution.
- Sanitizer abuse tests; independent verification of service budgets (blocking on untrusted content is important). Measure baseline vs actual production bundle and runtime, not only isolated package size.
- Later active fence test cases for exact metadata, pure numeric formatting and negative values, escapes, none/invalid input, conditional hidden blocks, quiz scoping, updates, and reactive token correctness. 

## Maintainer decisions requested

- Approve separating static highlighting from active interpolation, with a Python-first implementation?
- Approve lowlight for a small-language prototype subject to performance/security validation? For untrusted renderers, prefer a bounded worker fallback if sync grammar safety isn't established; trusted site content may be separately considered.
- Keep reactive code spec explicit and independent from executable Python #686.

This is research only. No implementation, dependency changes, or merge until review.
