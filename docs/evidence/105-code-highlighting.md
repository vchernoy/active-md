# Research: static syntax highlighting and reactive code templates (#105)

**Status:** proposal for review, not a language spec or implementation. Related: #686 (executing Python is a distinct feature). Ordinary Python lessons are a potential independent use of static code highlighting, without Calc interpolation. The exact active-fence design and implementation order in #105 remain separate.

## Current integration

- `packages/remark/src/index.ts` uses a synchronous unified/remark/rehype pipeline, with sanitization before trusted math/chart postprocessing. Ordinary Markdown fences become pre/code text.
- TypeBridge's viewer imports the same renderer and stylesheet; Course Platform renders reader documents on the server (`lib/active-render.ts` delegates to `lib/active-render-core.ts`); the reader client receives rendered HTML and mounts the runtime. As of its main revision `abd09ff0`, the admin editor also dynamically imports `renderPlainActive` from `lib/active-render-core.ts` for plain-document browser preview (`components/admin/LiveActivePreview.tsx`); dataset/shared-module previews stay server-side. The outer/trusted MDX compilation path is separate; separately verify its highlighting needs.
- Do not confuse code highlighting with executing Python, or change ordinary fences to evaluate Calc. No network requests, scripts, executable HTML or new CSP permissions are needed for static highlighting.

## Recommendation: preserve #105's plain-first sequence; separate ordinary static fences

The [latest design comment on #105](https://github.com/vchernoy/active-md/issues/105#issuecomment-7980131486) explicitly recommends implementing numeric plain-text interpolation first, then coloring, only when a page needs active fences. That remains the recommended order for #105; this research does not supersede it. **Ordinary fences** (no active metadata) are a potential independent task for Python educational content, not a prerequisite or a reason to begin reactive interpolation. If static highlighting is desired first for that independent use, track it separately after maintainer approval and keep #105's first change plain.

1. **Inside #105, opt-in reactive plain code first**, only once an actual document needs it and the maintainer agrees on the exact metadata: language followed by the single word active (e.g. python active). Other metadata stays literal; warn for Active or active=1 as proposed. Within the opted-in fence, an escaped opening delimiter prints literal opening braces. Insert finite numbers as locale-independent shortest round-trip decimal text, with only plain and plain:N formats; a negative number's sign is not parenthesized. None, strings, arrays, records, invalid format or evaluation errors are not silently inserted. Last valid code plus an accessible error when evaluation fails; no execution. Proposed limits from the issue: 16 KiB of code and 64 placeholders per block, one shared output character budget per document; also charge existing evaluation budgets. Update affected text nodes only, preserve indentation, selection and scroll; defaults/SSR/hydration, hidden conditions and quiz isolation need tests. Keep this stage without any highlighter.
2. **Ordinary static fences are a standalone, optionally earlier task**, especially Python when there is a concrete need. An allowlisted explicit language tag activates a HAST tokenization helper, subject to security and workload review. No auto-detection, dynamic language imports, or interpretation of template delimiters in ordinary code. Unknown languages, omitted language, invalid/oversized or bounded-fallback input stay plain and preserve source/whitespace. Tokens are text nodes and fixed CSS classes, not HTML strings. Do not tie implementation of ordinary highlighting to active metadata.
3. **Reactive highlighting later, separately**. The latest #105 comment proposes tokenizing once around stable placeholders; that is attractive for performance but should not be assumed lexically correct in arbitrary contexts: a placeholder may sit within a string, comment, or token boundary, and a replacement can change token classification. Retain plain first, then scope stable segments or use separately bounded re-tokenization of final text. Do not inject raw HTML or unsafe DOM replacement.

## Candidate comparison (research prototype)

All three compared packages are MIT. Lowlight used resolved highlight.js 11.11.2. Tested a Python-only entry point with no repository dependency edits; ESM browser bundles from esbuild 0.28.2, minified, target ES2022, gzip -c. Shiki used the JavaScript regex engine, Python grammar and github-light theme; lowlight registered only the explicit Python grammar; refractor core registered Python. These are standalone incremental estimates, not a measured ActiveMD bundle delta.

| Package | Browser JS bytes | gzip bytes | Normal 82-character highlight | Largest stress AST JSON characters |
| --- | ---: | ---: | ---: | ---: |
| lowlight 3.3.0 | 26,859 | 10,462 | 28.87 ms | 622,876 |
| refractor 5.0.0 | 32,930 | 12,204 | 6.24 ms | 2,097,180 |
| Shiki 4.8.2 | 268,512 | 73,644 | 94.21 ms | 967,211 |

Re-ran the same five stress inputs plus the independent reviewer's alternating-brace/quote malformed f-string as an explicit sixth vector. The largest column is the maximum **serialized AST character count on these specific vectors**, not a bound, not heap consumption, and not a proof that one candidate avoids amplification. The original five reproduced the prior sizes (lowlight 179,011 largest, refractor 2,097,180, Shiki 33,438); the extra vector makes lowlight and Shiki amplify heavily too.

| Exact vector | Input chars | Lowlight AST chars | Refractor AST chars | Shiki AST chars |
| --- | ---: | ---: | ---: | ---: |
| normal | 82 | 1,608 | 2,738 | 2,907 |
| quotes | 16,382 | 179,011 | 214,692 | 17,167 |
| mixed | 16,384 | 622,876 | 1,044,490 | 967,211 |
| nest | 16,384 | 16,482 | 2,097,180 | 16,824 |
| ident | 16,384 | 16,482 | 16,439 | 16,824 |
| comments | 15,001 | 25,192 | 25,152 | 25,441 |
| escape | 16,384 | 32,958 | 32,918 | 33,438 |

Each sample ran in a fresh Node process with a 5-second wall-clock timeout. All completed; slowest highlight() on this rerun: 67.49 ms (lowlight), 209.52 ms (refractor), 290.13 ms (Shiki). Initialization excluded from highlighted duration; Shiki's first call can initialize grammar work. Shared cloud CPU, single observations, no performance bound. Large token/JSON growth is a reason for hard resource limits and bounded execution for all candidates. Lowlight/refractor use HAST classes; Shiki emits styles and heavier regex engine/themes; adapting the output to a strict sanitizer and synchronous renderer is more involved.

Reproduction: pin lowlight@3.3.0, highlight.js@11.11.2, refractor@5.0.0, shiki@4.8.2 and esbuild@0.28.2 in an isolated directory. Exact input generator and runner, alongside the entries below:
```js
// run.mjs; invoke: timeout 5 node run.mjs low mixed
import {performance} from "node:perf_hooks";
const [name, vector] = process.argv.slice(2);
const start = performance.now();
const {highlight} = await import("./" + name + ".mjs");
const init = performance.now() - start;
const input = {
  normal: "from pathlib import Path\n\ndef greet(name: str) -> str:\n    return f'Hello {name}'\n",
  quotes: "f'" + "{".repeat(8190) + "'".repeat(8190),
  mixed: 'f"' + '{"'.repeat(8191),
  nest: "(".repeat(16384),
  ident: "a".repeat(16384),
  comments: "#" + 'x\\"'.repeat(5000),
  escape: '"' + "\\".repeat(16382) + '"',
}[vector];
const begin = performance.now();
const result = highlight(input);
console.log(name, vector, init, performance.now()-begin,
  JSON.stringify(result).length, input.length);
```

```js
// Lowlight
import { createLowlight } from "lowlight";
import python from "highlight.js/lib/languages/python";
const hl = createLowlight({ python });
export const highlight = (source) => hl.highlight("python", source);
```

```js
// prism.mjs
import {refractor} from "refractor/core";
import python from "refractor/python";
refractor.register(python);
export const highlight = source => refractor.highlight(source, "python");
```

```js
// shiki.mjs (resolved @shikijs/langs, themes and engine-javascript: 4.8.2)
import {createHighlighterCore} from "shiki/core";
import {createJavaScriptRegexEngine} from "shiki/engine/javascript";
import python from "@shikijs/langs/python";
import theme from "@shikijs/themes/github-light";
const hl = await createHighlighterCore({langs:[python], themes:[theme],
  engine:createJavaScriptRegexEngine()});
export const highlight = source => hl.codeToHast(source, {lang:"python", theme:"github-light"});
```
Save the lowlight entry as low.mjs. Bundle each entry with esbuild --bundle --minify --platform=browser --format=esm --target=es2022, gzip and record size. Compare locally before changing pinned production dependencies. Sources: [lowlight](https://github.com/wooorm/lowlight), [rehype-highlight](https://github.com/rehypejs/rehype-highlight), [rehype-sanitize highlighting](https://github.com/rehypejs/rehype-sanitize#example-syntax-highlighting), [refractor](https://github.com/wooorm/refractor), [Shiki bundles](https://shiki.style/guide/bundles), [Shiki performance](https://shiki.style/guide/best-performance).

**Provisional preference:** lowlight with explicit grammars (Python initially, other languages based on concrete demand), because it has a small synchronous AST entry point and no WASM/async setup requirement. Do not use default all-language registries or automatic detection.

## Security and resource model

The prototype does not establish a deterministic bound on regex runtime. Even bounded input can yield catastrophic regex complexity; limiting output after tokenization cannot prevent temporary resource exhaustion. ActiveMD handles untrusted documents and synchronous rendering, so a fully reviewed design must demonstrate acceptable adversarial latency for the chosen grammars, use conservative per-line/per-block/aggregate input and token budgets, and decide whether to restrict initial highlighting to trusted publishing paths or use separately bounded worker-based highlighting/fallback for untrusted documents. A timeout in the prototype subprocess is not a runtime guarantee. Do not weaken CSP or bypass an existing sanitizer to add colors.

Use HAST text/span nodes only, ensure flattened text exactly matches source; reject any unexpected element, property, or excessive token count (fallback plain). Fixed, reviewed token classes plus stylesheet, no inline styling nor arbitrary language-derived classes. Highlighting should not increase allowed HTML for user-supplied code. Keep high-contrast light/dark tokens, accessible plain code and mobile horizontal scroll. If the sanitized HTML is constructed by a later trusted AST-only transform, its security assumptions and location must be explicit.

## Acceptance tests for implementation, not claimed passed

- Representative Python lesson fences: nested indentation, typing annotations, comments, strings, f-strings, multiline strings, and code containing HTML/script-like text or literal templates.
- Unknown/unsupported/no language, malformed metadata, long code and pathological regex/token inflation: plain fallback and source equality.
- SSR/client preview/export parity, both light/dark styles, keyboard selection and copy, mobile wrapping/scrolling; no network request or script execution.
- Sanitizer abuse tests; independent verification of service budgets (blocking on untrusted content is important). Measure baseline vs actual production bundle and runtime, not only isolated package size.
- Later active fence test cases for exact metadata, pure numeric formatting and negative values, escapes, none/invalid input, conditional hidden blocks, quiz scoping, updates, and reactive token correctness. 

## Maintainer decisions requested

- Confirm #105's plain-first sequence and only implement an active fence when a concrete page requires it. If ordinary static Python highlighting is useful independently, approve a separate issue for it rather than changing #105's order.
- Approve lowlight for a small-language prototype subject to performance/security validation? For untrusted renderers, prefer a bounded worker fallback if sync grammar safety isn't established; trusted site content may be separately considered.
- Keep reactive code spec explicit and independent from executable Python #686.

This is research only. No implementation, dependency changes, or merge until review.
