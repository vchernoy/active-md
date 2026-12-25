# Research: browser Python compatibility, isolation and recorded replay (#686)

**Ready for design review only. Do not merge before maintainer approval. No runtime dependency, executable-fence syntax, application integration or user code execution on document render.** This experiment used a disposable local-only browser harness, not a production sandbox. Ordinary syntax highlighting and numeric code interpolation (#105) are separate.

## Recommendation

**Pyodide is the better compatibility candidate if a Python educational runtime is eventually approved, but neither tested stock build is ready for arbitrary untrusted documents.** MicroPython is much smaller/faster to start but the actual corpus exposes many CPython standard library and language/runtime semantic differences. Its tracing build cannot provide locals needed by a variable visualizer. Pyodide is heavy, and both bridges/memory limits fail the intended isolation requirements. Prefer ordinary static code highlighting first and make a runner a separately reviewed explicit, lazy opt-in. Do not block educational publishing on execution.

## Aggregate compatibility evidence

Private educational benchmark; source, per-program observations, test methods, package mapping, revision identifiers, and corpus-specific harness are intentionally excluded from this public report. Only aggregate outcomes and generic runtime configuration are shared. No real network/desktop/system integrations were tested.

- CPython 3.12.16 reference: 65 independent programs compiled and executed in an offline test suite with 25 passing test methods (some use mocks).
- Pyodide npm 314.0.8 (CPython 3.14.2/Emscripten) and official MicroPython npm 1.29.0-6 WebAssembly standard and trace builds each compiled 65/65. Direct fixture executions exclude 19 programs requiring host/service/clock mocks. Compilation alone does not imply semantic compatibility.
- Pyodide core: 38/46 direct cases executed; 36 matched captured outputs/files, 2 have non-semantic environment differences accepted by the reference test assertions. Eight needed optional dependencies. With pinned optional WASM or pure Python packages loaded locally, all 65 programs executed; original offline reference tests passed 24/25 (one nondeterministic fixture), then 25/25 with only its test fixture made deterministic, not program source. Mocks do not establish actual host/service support.
- MicroPython: 46 direct cases attempted without a CPython-only argv setup; 10 completed, 9 matched outputs/files, one semantic difference, 36 failed due to absent modules/APIs or semantic restrictions. The full CPython-dependent test suite was not run through MicroPython. This is aggregate evidence, not a runtime guarantee for other programs.
- Real Chromium local ephemeral server at 390×844, Playwright 1.66.1, independently packaged Chromium 158.0.1 (standard downloader unavailable). One fresh worker per independent program, copied disposable virtual fixtures only; no real files or services. Server allowed only local runtime assets/harness, CSP blocked other origins; external request counter zero. No Firefox/WebKit or physical mobile results.

The public synthetic probes below are independently reproducible without access to any private repository. Aggregate compatibility results are reported, rather than disclosing underlying data or corpus-specific reproduction instructions.

## Load and memory cost

The server's actual runtime startup asset requests (without optional wheels or harness) were exactly these package core assets; byte sizes and gzip estimates from gzip of each file, not internet transfer time. On a shared cloud environment, local HTTP, no-store, tiny synthetic program; cold time includes initialization, **not** mobile network transfer.

| Runtime | Core asset bytes | Gzip bytes | Fresh worker init observations | Initial linear memory |
| --- | ---: | ---: | --- | ---: |
| Pyodide | 13,530,536 | 6,325,325 | 5.10s first; direct-case median 3.88s, range 2.79–5.73s | 31,457,280 B (~30 MiB) |
| MicroPython | 559,673 | 228,138 | 31ms first; median 45.6ms, range 23.3–97.6ms | 16,973,824 B |
| MicroPython trace | 602,610 | 239,900 | 32ms first, similar small probes | 17,039,360 B |

Pyodide core comprises loader 17,758 B, glue 1,250,259 B, WASM 9,597,892 B, stdlib ZIP 2,545,550 B and lockfile 119,077 B. The optional wheel set adds 3,804,768 B (3,741,676 B gzip of already-compressed wheels). Pyodide complete smoke with loaded wheels had ~45,350,912 B linear memory at end; startup/optional package load/suite ~6.5–9.6s in the two runs. No RSS/peak browser heap measurement. Warm 30 repeated small `sum(range(1000))` interpretations had ~0.4ms median across all builds, clock-granularity limited; not representative of arbitrary algorithms or phone performance.

A safe 2 MiB bytearray allocation succeeded in Pyodide without linear-memory growth; MicroPython's 1 MiB initial GC heap configuration rejected that allocation. This does not prove a hard total-memory cap. WASM memory section declares max 65,536 pages (4 GiB) for Pyodide and 32,768 pages (2 GiB) for both MicroPython variants, initial 480/259/260 pages. Stock binaries do NOT meet a small untrusted-runner memory requirement. Need a smaller fixed/bounded memory build and host-level safeguards; JS heap outside WASM still unbounded by that page limit.

## Trace and replay: concrete evidence

[trace-demo.py](686-python-runtimes/trace-demo.py) is an original synthetic probe, not a copied corpus lesson. It runs accumulation with list alias/mutation, binary search, factorial recursion and a caught exception; one final print. Source filename filtering, immutable bounded snapshots of exact primitive/list/dict types only (no user repr), per-step alias numbers, depth 2, up to 8 items per container, 12 locals, 128 events. Earlier snapshots retain old contents; ref numbers show alias within a single event, not stable identity across the full trace. A reference event tagged line is **before** executing that line; calls/returns/exceptions are labeled distinctly. Do not promise stack-frame details a runtime doesn't expose.

- CPython reference output: synthetic 4 results, 66 events (call/line/return/exception), 4,961 UTF-8 bytes for serialized trace line, no truncation.
- Pyodide actual browser: identical output and all 66 event tuples **including bounded local values and alias snapshots** compared to CPython. Trace run ~16 ms warm in this one observation.
- MicroPython standard: no sys.settrace. Trace variant: sys.settrace present, 68 events with event kinds, same final output; **frame.f_locals not available** (first probe failed explicitly; second line-only variant works). Call/line offsets differ (module call starts line 1 rather than CPython line 0). Do not promise exact source mapping or variable visualization with this build. ~10.7ms warm sample.
- Static recorded replay prototype [replay.html](686-python-runtimes/replay.html) reads only the synthetic recorded Pyodide trace in replay-data.json; current source line, locals including alias ref, stack derived from call/return, previous/next, range timeline, reset. Verified actual Chromium narrow viewport and keyboard End jump to step 66, output, backward to 65, reset to 1; no re-execution. This synthetic program has one final print; replay shows output only at final return (general output-prefix capture is not implemented). No highlighter dependency, no production UI.
- Typed binding probe in both runtimes: validated whole copied integer n in 0..8, set Python global in fresh worker and sum(range(n)); 4→6, 5→10, 99 rejected before execution. This is a host binding probe, **not** actual Calc runtime integration. Explicit Run should copy/validate Calc's value into fresh runtime, invalidate displayed old trace on input change, terminate obsolete worker, and only accept latest request token. No Python-to-Calc feedback, JS expression bindings or code auto-run on render.

A production tracer needs comprehensive bounded identity/alias/mutation snapshots, recursion/cycles, stack limits, before/after and output-prefix capture, serialized byte budget and truncation UI. Traces cannot be a security boundary: Python may disable callbacks or bypass the tracer. Backward steps read stored state, not reverse execution.

## Isolation experiments and blockers

Actual workers had CSP default-src none, self scripts + wasm-unsafe-eval, worker-src self, connect-src self only to load pinned local assets from a disposable allowlisted server. Context external route denied any other request. This is **not** a strict network-denying production worker after asset loading, and the page/worker share disposable origin. No cookies/private data supplied.

Observed on all builds:
- New worker had neither previous synthetic global nor prior virtual file; external termination worked after initialization on a synthetic infinite loop (1.5s running timeout plus startup, page responsive).
- Safe invalid-domain fetch through js bridge failed (JsException); external route allowed no requests. An absent synthetic outside-fixture file remained missing. No host FS mount used.
- 70 KiB synthetic print rejected by 64 KiB host output counter (I/O error, no output retained). This is not heap protection; the program can allocate before printing or catch the error and keep executing. Worker timeout needed independently.
- **Both builds expose the generic Python js bridge including fetch.** Worker document/localStorage absent in these contexts, but unrestricted JS interop remains capable of host calls; this blocks intended "no generic JS bridge". Disallowing an import in Python or relying on worker alone is insufficient. Same-origin connect permission was needed to initialize local assets here; the attempted invalid-origin fetch is not proof of deny-all network for arbitrary code.
- Declared Wasm max memory as above is huge; no production fixed/small cap. Prototype stdout quota, one host timeout and initial GC heap size are not absolute limits on allocation or run time.

Before production: dedicated separate-origin isolation with no application cookies/data and an explicitly minimized Worker API, pinned preloaded assets, worker-specific network-denying policy after bootstrap, no generic JS bridge or unsafe capabilities, bounded source/fixture/input/stdout/serialized trace bytes, fixed or small max Wasm memory with heap accounting, externally terminated wall clock and concurrency limits, never use user real filesystem, and fresh runtime/session per independent run. Evaluate custom build restrictions and cross-browser compatibility. No arbitrary Python model or external packages fetched at runtime, no telemetry. Strict CSP on trusted assets, allowlisted imports at the runtime boundary, not brittle source regex restrictions. Do not weaken ActiveMD renderer CSP. No execution on document rendering; host-provided runner is lazy and available only behind explicit opt-in Run/Stop, preserving normal Calc-only documents and static code.

## Reproduction

See [research harness setup](686-python-runtimes/README.md). Public evidence contains only synthetic probes and recorded synthetic replay; private corpus capture and test-specific integration are not provided. Run in a disposable directory, not a production deployment. Runtime versions, assets, aggregate outcomes and limitations are recorded here. Package sources: [Pyodide versioned browser docs](https://pyodide.org/en/314.0.8/usage/index.html), [JS API](https://pyodide.org/en/stable/usage/api/js-api.html), [official MicroPython WebAssembly v1.29 port](https://github.com/micropython/micropython/blob/v1.29.0/ports/webassembly/README.md), [CPython tracing API](https://docs.python.org/3/library/sys.html#sys.settrace). Pyodide npm license MPL-2.0, MicroPython npm MIT; Python, bundled libraries, wheels and redistributed runtime notices/licenses need their own review before distribution. No dependency added to this repo.

## Decision requested

Prefer static highlighting/ordinary educational publishing now. If there is demand for execution or step visualizer, use Pyodide as the compatibility/trace candidate for a **separately reviewed security experiment**, not direct production dependency. MicroPython is viable only for a small explicitly documented compatible subset, despite impressive size/startup, and cannot currently support the same local-variable trace view. Need isolation/strict memory and capability design before untrusted execution, mobile device/browser testing, deterministic fixture correction and supported subset documentation. If no demand, retaining this research without shipping runner is valid. This PR is ready for review but must not merge before design approval.
