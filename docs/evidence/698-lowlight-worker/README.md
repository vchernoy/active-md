# Research proof: lazy Lowlight Python worker (#698)

**Design review only, not a production feature.** This standalone Vite app is not a workspace package, renderer change, Playground change, or publishable ActiveMD document. It tests the candidate from #691 against actual rendered documents without changing `renderActive`, Calc semantics, CSP, runtime execution or the existing offline exporters. #698 remains open.

## Reproduce

Node 22.12+ (tested Node 24), from this directory:

```sh
npm ci
npx playwright install chromium
npm run build
npm test
```

If the standard Chromium download is unavailable, the pinned Chromium 158.0.1 package can be used on a supported Linux cloud host: `USE_SPARTICUZ=1 npm test`. The alternate package supplies only the executable path, **not** Chromium.args (which include browser-security overrides). Playwright defaults keep web security enabled; the Linux cloud launch still uses --no-sandbox, so this is not an OS isolation test. The published 0.38.0 proof was rerun with that configuration: all assertions passed, worker 28,442 bytes / 10,744 gzip; synthetic timeout about 351 ms. The harness launches a local allowlisted loopback server, not a public service, with a restrictive test CSP. For the visible demo use `npx vite --host 127.0.0.1` and enter ordinary Markdown containing a fenced `python` or `py` block. This preview is static; it does not execute Python or mount Calc controls.

Default build uses pinned published `@vchernoy/remark-active@0.38.0`, `lowlight@3.3.0`, and explicit `highlight.js@11.11.2` Python grammar. A separate test uses the renderer from this checkout: build Calc and remark at repository root, then run `ACTIVE_MD_WORKSPACE=1 npm run build` and `npm test` here. Re-run the standard build if switching back. The isolated lockfile does not change root package/lockfile or production dependencies.

## Mechanism and containment

- Use the actual configured unified parser and renderer pipeline. Inspect only original mdast `code` nodes whose language is explicitly `python` or `py` and metadata is absent. After the normal sanitizer has run, match the HAST pre/code node by original source offset and exact text (including the renderer's final newline). A matching language class alone is insufficient, e.g. `python active` remains literal and uncolored. No language detection, no dynamic grammar path based on user input. Code contents, including `{{...}}`, are literal. Renderer diagnostics/program/quiz and runtime mounting aren't replaced by this research API.
- The worker is created **only when at least one eligible bounded block exists**. One worker per document, one outstanding request at a time, one registered Python grammar; no eager all-language bundle. One local hashed worker chunk, not a remote runtime package fetch. Unknown languages, missing language, other metadata, empty code or over-limit source remain plain.
- Both sides validate the input: max 2,048 UTF-8 bytes per block, 192 UTF-16 code units per line, 80 lines, at most eight blocks and 8,192 UTF-8 bytes across candidate blocks. The host reserves candidates in source order so the eligibility map is bounded too. This adds a linear AST scan; it is not a limit on the normal Markdown input or parser itself.
- Worker deadline is 350 ms per block (including startup) and 1,200 ms across the worker stage, enforced by host timers; failure/time limit terminates the worker and leaves remaining blocks plain. Worker is terminated after successful completion too. The synthetic deadline test uses a finite busy-loop worker and proves that the host timer remains responsive and termination is called before the synthetic task completes. Timers are not real-time scheduler guarantees; tab suspension/throttling, renderer work and worker startup can increase observed total latency.
- Worker flattens Lowlight's AST to bounded text/role pairs, with ≤512 traversed nodes, ≤24 depth and exact flattened input equality. Role mapping is a fixed small palette; unsupported token styles become plain or inherit the parent role. Host independently validates the response count, lengths, fixed role allowlist, and exact original code text. Only trusted text nodes and `span.active-code-<known role>` are constructed after the existing sanitizer; no untrusted raw HTML, attributes/URLs/inline styles, grammar imports, script evaluation or executable interpolation.
- **Important limit:** Lowlight may allocate or run regex work internally before our AST budget is checked. Browser Worker isolation plus a host timer is useful containment, not a hard heap/CPU sandbox. Exact language syntax validity is not checked: syntactically incomplete Python may receive colors if the tokenizer emits bounded, faithful tokens. Oversize, failed, non-faithful or over-budget output is plain. Do not ship as a guarantee for arbitrary hostile documents; consider a deliberately smaller grammar/lexical subset, process-level isolation with resource ceilings for server work, and browser memory/slow-device evaluation.

## Actual browser and bundle evidence

Fresh test at ActiveMD main `f04dff9596a728d4a33d406f2eb6574aea3a2daa`, real Chromium 158.0.1 / Playwright 1.66.1, headless 390×844. Both builds passed the same assertions:

| Build | Baseline initial JS bytes | Research no-language initial JS bytes | Helper overhead | Python-only worker bytes / gzip |
| --- | ---: | ---: | ---: | ---: |
| Published 0.38.0 | 878,377 | 881,686 | 3,309 | 28,442 / 10,744 |
| Current main | 877,744 | 888,100 | 10,356 | 28,442 / 10,744 |

Measured actual distinct JS assets requested by the browser after page load (raw file bytes, excluding CSS/HTML; gzip via Node gzip of the worker file). The research helper is **not** free in a no-language document; the expensive Lowlight/grammar chunk, however, has zero requests and zero Worker constructions for all nine noneligible cases. This is a separate demo build, not a measurement of the production Playground or TypeBridge bundle.

Checked via actual Chromium:
- Ordinary no-language, unknown, uppercase unsupported, misleading metadata and over-limit inputs produce HTML byte-identical to synchronous plain renderer, with no worker asset requested.
- Two ordinary Python/py fences color via exactly one Worker / one worker chunk request; a same-text `python active` fence remains plain. Both light and dark palette colors, horizontal code overflow, literal HTML/script-like text, emoji, whitespace and template characters retain the original code text. No script element introduced. Native selection text equals the plain renderer (browser may omit final newline from selection even when DOM text includes it); system clipboard not tested.
- Malformed injected replies (unknown role, added text, too many tokens), unavailable Worker and a bounded alternating quote/brace stress block fall back to plain. Ten small fences schedule at most eight. A synthetic stuck Worker terminates and the UI timer is responsive (bounded-worker test total elapsed ~579–777 ms including Markdown processing; not a 350 ms end-to-end guarantee).
- Mixed Calc + code document serializes the same HTML as normal rendering after removing only coloring spans; static code never performs interpolation.
- Already-colored static HTML and inline CSS serialize into an offline document with zero requests and the same code text/styles. This does **not** verify the actual interactive single-HTML TypeBridge exporter, its CSP, Calc runtime, or SSR/hydration. Actual server-side coloring and mobile device/cross-browser checks remain unimplemented. No external requests observed under the harness's strict CSP/allowlist. No performance claim on phones.

## Smallest next production slice (decision in #698)

Keep existing synchronous `renderActive()` fully unchanged by default. Consider an **explicit opt-in** that returns bounded, trusted eligible-fence metadata from the existing parser/renderer pass, avoiding the extra research VFile/parser/host bundle overhead. A host enhancement can then lazily import the Worker client only when that metadata is nonempty, with cancellation/revision checks for stale views, use one local worker with the reviewed limits, and insert validated static spans without replacing code text or changing surrounding Calc/quiz DOM. On any unsupported host, disabled worker/CSP, limit or failure, retain the original plain code.

Start with the reviewed author-preview or trusted publishing path, not untrusted general rendering until the resource model is accepted. Keep SSR plain and conditionally enhance only after hydration (or design an independently bounded server path if identical pre-colored HTML is required). For offline export, choose and test one explicit contract: precompute static coloring before generating single HTML and embed only trusted spans/CSS, or plain fallback if no permitted worker; do not rely on fetching a separate chunk from a downloaded HTML file. Test the actual TypeBridge/Course Platform host, selection/copy and revision cancellation, screen reader and device performance, CSP/no-language asset requests, and stale/failed output before shipping. Keep #105 reactive interpolation and #686 executable Python separate. No separate implementation issue or production integration is proposed by this PR.
