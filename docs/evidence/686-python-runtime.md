# Research: browser Python runtime, isolation and recorded replay (#686)

**Ready for design review only. Do not merge before maintainer approval.** No production dependency, executable-fence syntax, application integration or execution on document render.

## Recommendation

Pyodide is the better candidate for an educational variable visualizer in this experiment: the original synthetic trace preserved local values and aliases exactly against CPython. MicroPython starts much faster and is substantially smaller, but the tested standard build lacks tracing and the tracing build does not expose frame locals. Neither stock build is ready for untrusted code. Prefer ordinary highlighting (#105), then consider an explicit, lazy opt-in runner separately. These tiny probes do not establish general program or package compatibility; evaluate the intended language/library subset before adoption.

## Setup and scope

Only original synthetic probes in [the harness directory](686-python-runtimes/README.md) were used. CPython 3.12.16 is the reference; pinned browser packages are Pyodide npm 314.0.8 (CPython 3.14.2) and MicroPython npm 1.29.0-6 standard/trace builds. Real Chromium 158.0.1, Playwright 1.66.1, loopback HTTP with no-store, viewport 390×844, one fresh worker per probe. Eight harness modes and CPython reference/replay assertions passed. No Firefox/WebKit or physical-device measurements. No real services, host filesystem mounts or application data.

## Load and memory cost

The startup browser requests below exclude the small harness and any optional wheels. Gzip estimates use `gzip -n -c` separately on each downloaded file. Startup observed in one fresh worker per runtime on shared cloud compute; local HTTP, not internet transfer or phone performance.

| Runtime | Core asset bytes | Gzip bytes | Fresh worker initialization | Initial linear memory |
| --- | ---: | ---: | ---: | ---: |
| Pyodide | 13,530,536 | 6,354,704 | 2,394 ms | 31,457,280 B |
| MicroPython | 559,673 | 229,598 | 21.3 ms | 16,973,824 B |
| MicroPython trace | 602,610 | 241,985 | 23.2 ms | 17,039,360 B |

Pyodide requests loader (17,758 B), glue (1,250,259 B), WASM (9,597,892 B), stdlib ZIP (2,545,550 B), lockfile (119,077 B). MicroPython requests the 110,120 B loader and a 449,553 B or 492,490 B WASM binary. Warm 30 repeated `sum(range(1000))` interpretations had medians 0.2 ms / 0.4 ms / 0.4 ms respectively, clock-granularity limited. These are neither general performance benchmarks nor complete memory measurements; no browser RSS/JS heap peak measurement.

A 2 MiB bytearray succeeded in Pyodide with unchanged observed linear memory; both MicroPython builds configured with a 1 MiB initial GC heap rejected it. This is not hard total-memory protection. The tested stock WASM binaries declare large maximum linear memory in their memory sections (65,536 × 64 KiB pages for Pyodide, 32,768 for MicroPython; 4 GiB and 2 GiB respectively); see bounded-memory design below. JS heap is outside that limit.

## Trace and replay: concrete evidence

[trace-demo.py](686-python-runtimes/trace-demo.py) is an original synthetic probe. It runs accumulation with list alias/mutation, binary search, factorial recursion and a caught exception; one final print. Source filename filtering, immutable bounded snapshots of exact primitive/list/dict types only (no user repr), per-step alias numbers, depth 2, up to 8 items per container, 12 locals, 128 events. Earlier snapshots retain old contents; ref numbers show alias within a single event, not stable identity across the full trace. A reference event tagged line is **before** executing that line; calls/returns/exceptions are labeled distinctly. Do not promise stack-frame details a runtime doesn't expose.

- CPython reference output: synthetic 4 results, 66 events (call/line/return/exception), 4,961 UTF-8 bytes for serialized trace line, no truncation.
- Pyodide actual browser: identical output and all 66 event tuples **including bounded local values and alias snapshots** compared to CPython. Trace run 12.6 ms execution in this observation.
- MicroPython standard: no sys.settrace. Trace variant: sys.settrace present, 68 events with event kinds, same final output; **frame.f_locals not available** (the line-only probe works). Call/line offsets differ (module call starts line 1 rather than CPython line 0). Do not promise exact source mapping or variable visualization with this build. 9.6 ms execution in this observation.
- Static recorded replay prototype [replay.html](686-python-runtimes/replay.html) reads only the synthetic recorded Pyodide trace in replay-data.json; current source line, locals including alias ref, stack derived from call/return, previous/next, range timeline, reset. Verified actual Chromium narrow viewport and keyboard End jump to step 66, output, backward to 65, reset to 1; no re-execution. This synthetic program has one final print; replay shows output only at final return (general output-prefix capture is not implemented). No highlighter dependency, no production UI.
- Typed binding probe in both runtimes: validated whole copied integer n in 0..8, set Python global in fresh worker and sum(range(n)); 4→6, 5→10, 99 rejected before execution. This is a host binding probe, **not** actual Calc runtime integration. Explicit Run should copy/validate Calc's value into fresh runtime, invalidate displayed old trace on input change, terminate obsolete worker, and only accept latest request token. No Python-to-Calc feedback, JS expression bindings or code auto-run on render.

A production tracer needs comprehensive bounded identity/alias/mutation snapshots, recursion/cycles, stack limits, before/after and output-prefix capture, serialized byte budget and truncation UI. Traces cannot be a security boundary: Python may disable callbacks or bypass the tracer. Backward steps read stored state, not reverse execution.

## Isolation experiments and blockers

Actual workers had CSP default-src none, self scripts + wasm-unsafe-eval, worker-src self, connect-src self only to load pinned local assets from a disposable allowlisted server. Context external route denied any other request. This is **not** a strict network-denying production worker after asset loading, and the page/worker share disposable origin. No cookies or application data supplied.

Observed on all builds:
- New worker had neither previous synthetic global nor prior virtual file; external termination worked after initialization on a synthetic infinite loop (1.5s running timeout plus startup, page responsive).
- Safe invalid-domain fetch through js bridge failed (JsException); external route allowed no requests. An absent synthetic outside-fixture file remained missing. No host FS mount used.
- 70,000-byte synthetic print rejected by 64 KiB host output counter (I/O error, no output retained). This is not heap protection; the program can allocate before printing or catch the error and keep executing. Worker timeout needed independently.
- **Both builds expose the generic Python js bridge including fetch.** Worker document/localStorage absent in these contexts, but unrestricted JS interop remains capable of host calls; this blocks intended "no generic JS bridge". Disallowing an import in Python or relying on worker alone is insufficient. Same-origin connect permission was needed to initialize local assets here; the attempted invalid-origin fetch is not proof of deny-all network for arbitrary code.
- Declared Wasm max memory as above is huge; no production fixed/small cap. Prototype stdout quota, one host timeout and initial GC heap size are not absolute limits on allocation or run time.

Before production: dedicated separate-origin isolation with no application cookies/data and an explicitly minimized Worker API, pinned preloaded assets, worker-specific network-denying policy after bootstrap, no generic JS bridge or unsafe capabilities, bounded source/fixture/input/stdout/serialized trace bytes, fixed or small max Wasm memory with heap accounting, externally terminated wall clock and concurrency limits, never use user real filesystem, and fresh runtime/session per independent run. Evaluate custom build restrictions and cross-browser compatibility. No arbitrary Python model or external packages fetched at runtime, no telemetry. Strict CSP on trusted assets, allowlisted imports at the runtime boundary, not brittle source regex restrictions. Do not weaken ActiveMD renderer CSP. No execution on document rendering; host-provided runner is lazy and available only behind explicit opt-in Run/Stop, preserving normal Calc-only documents and static code.

## Reproduction

See [research harness setup](686-python-runtimes/README.md). The checked-in trace and replay are generated entirely from the synthetic program included here. Package sources: [versioned Pyodide browser docs](https://pyodide.org/en/314.0.8/usage/index.html), [JS API](https://pyodide.org/en/stable/usage/api/js-api.html), [official MicroPython WebAssembly v1.29 port](https://github.com/micropython/micropython/blob/v1.29.0/ports/webassembly/README.md), [CPython tracing API](https://docs.python.org/3/library/sys.html#sys.settrace). Pyodide npm license MPL-2.0, MicroPython npm MIT; bundled libraries and runtime notices/licenses need their own review before distribution. No dependency added to this repo.

## Decision requested

Prefer static highlighting and ordinary educational publishing now. If execution or step visualization is useful, Pyodide is the candidate for a **separately reviewed security experiment**, not a direct production dependency. MicroPython is viable only for an explicitly documented compatible subset and cannot currently support the same local-variable visualization. Establish isolation, strict resource limits, capability boundaries, intended compatibility subset and device/browser checks before untrusted execution. No production changes proposed.
