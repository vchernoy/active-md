# Research: browser Python compatibility, isolation and recorded replay (#686)

**Ready for design review only. Do not merge before maintainer approval. No runtime dependency, executable-fence syntax, application integration or user code execution on document render.** This experiment used a disposable local-only browser harness, not a production sandbox. Ordinary syntax highlighting and numeric code interpolation (#105) are separate.

## Recommendation

**Pyodide is the better compatibility candidate if a Python educational runtime is eventually approved, but neither tested stock build is ready for arbitrary untrusted documents.** MicroPython is much smaller/faster to start but the actual corpus exposes many CPython standard library and language/runtime semantic differences. Its tracing build cannot provide locals needed by a variable visualizer. Pyodide is heavy, and both bridges/memory limits fail the intended isolation requirements. Prefer ordinary static code highlighting first and make a runner a separately reviewed explicit, lazy opt-in. Do not block educational publishing on execution.

## Exact corpus and experiment

Used the 65 numbered independent programs at the reference revision in #686: vchernoy/python-examples `84a0519e5c84adaa3e846280e811315d0fce6cd6`. The four repository files were fetched at that revision; no source copied into this public evidence PR. The included scripts operate on a separately authorized local corpus checkout and produce local-only fixtures/results. **Do not commit the generated cases.json or raw outputs** (they include corpus source and fixtures).

- CPython 3.12.16, Pillow 13.0.0, cryptography 50.0.0, openpyxl 3.1.5, et_xmlfile 2.0.0. Existing compile command succeeds for all 65. Original offline suite: 25/25 test methods, all 65 programs executed, including explicit network/GUI/system/clock mocks. The suite is a behavioral oracle, not a claim of real external integration.
- Pyodide npm 314.0.8, actual CPython 3.14.2/Emscripten. Core plus local wheels for optional Pillow 12.2.0, cryptography 47.0.0/cffi/six/pycparser, micropip, pure openpyxl/et_xmlfile. Wheel hashes from pinned Pyodide lock verified; pure wheel versions exact. SQLite works in actual tests. No live package install or network calls during the browser runs.
- Official MicroPython npm `@micropython/micropython-webassembly-pyscript@1.29.0-6`: actual MicroPython v1.29.0-6.gc763859f35, webassembly, version reported 3.4.0; both standard .wasm and separately supplied settrace .wasm. Same JS wrapper. Do not infer CPython compatibility from reported version.
- Real Chromium in a local ephemeral port, 390×844 viewport; Playwright 1.66.1 and isolated Chromium package 158.0.1 (pinned Playwright downloads unavailable in this environment). Worker per independent direct program. No Firefox/WebKit or physical mobile device results, no production origin or data. Server only served allowlisted local runtime asset filenames and harness; CSP blocked other origins. Browser context external request counter zero. Inputs/copies of practice files came from that existing test suite's temporary directories, bounded to 500 KiB each. No machine filesystem mount from the browser; files are disposable virtual copies, not touched originals.
- Actual code compilation in each of the three WASM builds: 65/65, no syntax errors. Compilation alone does not show runtime support.

### Reference suite and actual direct fixture runs

Captured the first successful fixture execution for each program from the CPython suite, including deterministic inputs, argv, virtual file inputs and reference outputs. Of 65, 46 do not require host/service/clock mocks for that fixture; direct browser execution attempted these. The 19 mock-dependent examples are **not** unmodified live-browser integration tests. Pyodide additionally ran the actual original offline smoke suite with its own fixtures and mocks in the virtual filesystem; MicroPython import capability probes for omitted mock cases and a separate date/time-only probe clarify gaps. Do not silently replace or rewrite the author's scripts to claim a pass.

**Pyodide:**
- Core-only direct runs: 38/46 executed, 36 matched stdout (only trailing whitespace normalized) and compared file bytes; 8 needed optional dependencies not part of the npm core distribution. Example 3 file traversal order differed; the existing suite checks all desired filenames and the unreadable input, passed. Example 22 absolute temporary path and raw ZIP bytes differ; original ZIP member-content oracle passed. No claim of exact ZIP metadata equality.
- With all pinned optional assets locally present: original smoke suite executed **all 65**, 24/25 methods passed. The sole original failure was example 17 screenshot mock: date/time names collided (2 unique vs expected 3) because sleep was mocked but datetime.now was not. The real example requires an interval >=1s; the test's nondeterministic clock is the issue, not screenshot support. Re-ran as a separately labeled fixture variation patching only the clock of that one test, in both conceptual oracle contexts, without editing the program; Pyodide all **25/25 methods, all 65 executed, no skips/errors**. Recommend fixing the upstream test's deterministic clock independently. Real network, subprocess, screenshot, GUI and speech service execution was neither attempted nor validated.
- Mocked dependency imports (requests, bs4, Selenium, psutil, tqdm, pyautogui, gTTS, tkinter) were absent from these local assets where applicable; those tests use stubs and must not be described as actual supported host features. Pillow/cryptography require appropriate WASM wheels; spreadsheet wheels are pure Python; no ordinary native CPython extension reuse in WASM.

**MicroPython standard build:** the first harness accidentally assigned a read-only/missing sys.argv; discarded those setup-only failures and reran direct cases without assigning that CPython attribute. Outcome on actual unchanged source: 46 direct cases attempted, 10 completed, 9 matched outputs/files, example 54 **different meaning** (does not preserve dictionary insertion order, which the lesson relies on), 36 failed. Missing modules or methods/API differences are reported below; adding a subset of micropython-lib is possible research but does not turn it into CPython. Date example 8 separately executes using actual clock (different date from fixed oracle, not an exact test); example 21 actual probe lacks monotonic. Other mock/host cases were not directly executed; import probes identified missing modules. No actual Wi-Fi, desktop, external services or user files were accessed. We did not port the entire CPython unittest.mock harness into MicroPython, so this is not a full unmodified execution of all 65 there; explicit negative/untested categories below.

| Example | Pyodide evidence (full suite with wheels, mock qualifications as noted) | MicroPython standard evidence |
| ---: | --- | --- |
| 01 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 02 | offline mock pass | not run directly: offline mock/host; missing secrets |
| 03 | direct traversal order differs; suite pass | AttributeError: 'Path' object has no attribute 'is_symlink' |
| 04 | offline mock pass | not run directly: offline mock/host; missing urllib.parse, requests, bs4 |
| 05 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'PIL' |
| 06 | offline mock pass | not run directly: offline mock/host; missing urllib.parse, mimetypes, requests, bs4, selenium |
| 07 | offline mock pass | not run directly: offline mock/host; missing psutil |
| 08 | offline mock pass | actual date-clock run succeeds; fixed reference date not injected |
| 09 | direct exact stdout/files + suite pass | ImportError: no module named 'argparse' |
| 10 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 11 | offline mock pass | not run directly: offline mock/host; missing socket, urllib.parse |
| 12 | Pillow local wheel + progress mock pass | not run directly: offline mock/host; missing PIL, tqdm |
| 13 | offline mock pass | not run directly: offline mock/host; missing subprocess |
| 14 | offline mock pass | not run directly: offline mock/host; missing selenium, selenium.webdriver.chrome.options |
| 15 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 16 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'cryptography' |
| 17 | fixed-clock mock pass (original fixture failed) | not run directly: offline mock/host; missing pyautogui |
| 18 | direct exact stdout/files + suite pass | NameError: name 'format' isn't defined |
| 19 | direct exact stdout/files + suite pass | ImportError: no module named 'argparse' |
| 20 | direct exact stdout/files + suite pass | ImportError: no module named 'decimal' |
| 21 | offline mock pass | time.monotonic missing (actual probe) |
| 22 | direct absolute path/raw ZIP differ; suite member test pass | ImportError: no module named 'zipfile' |
| 23 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 24 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 25 | offline mock pass | not run directly: offline mock/host; missing gtts |
| 26 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'PIL' |
| 27 | offline mock pass | not run directly: offline mock/host; missing requests, bs4 |
| 28 | offline mock pass | not run directly: offline mock/host; missing csv, requests |
| 29 | direct exact stdout/files + suite pass | direct exact pass |
| 30 | offline mock pass | not run directly: offline mock/host; missing tkinter |
| 31 | direct exact stdout/files + suite pass | direct exact pass |
| 32 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'argparse' |
| 33 | offline mock pass | not run directly: offline mock/host; missing requests |
| 34 | direct exact stdout/files + suite pass | ImportError: no module named 'email' |
| 35 | direct exact stdout/files + suite pass | AttributeError: 'str' object has no attribute 'casefold' |
| 36 | offline mock pass | not run directly: offline mock/host; missing tkinter |
| 37 | direct exact stdout/files + suite pass | direct exact pass |
| 38 | direct exact stdout/files + suite pass | AttributeError: 'sha256' object has no attribute 'hexdigest' |
| 39 | direct exact stdout/files + suite pass | ImportError: no module named 'decimal' |
| 40 | direct exact stdout/files + suite pass | direct exact pass |
| 41 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'PIL' |
| 42 | direct exact stdout/files + suite pass | direct exact pass |
| 43 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'csv' |
| 44 | offline mock pass | not run directly: offline mock/host; missing requests |
| 45 | direct exact stdout/files + suite pass | ImportError: no module named 'collections.Counter' |
| 46 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'openpyxl' |
| 47 | direct exact stdout/files + suite pass | ImportError: no module named 'ipaddress' |
| 48 | local wheel semantic test pass (core-only import missing) | ImportError: no module named 'openpyxl' |
| 49 | offline mock pass | not run directly: offline mock/host; missing tkinter |
| 50 | direct exact stdout/files + suite pass | AttributeError: 'str' object has no attribute 'removeprefix' |
| 51 | direct exact stdout/files + suite pass | ImportError: no module named 'decimal' |
| 52 | direct exact stdout/files + suite pass | direct exact pass |
| 53 | direct exact stdout/files + suite pass | AttributeError: 'str' object has no attribute 'title' |
| 54 | direct exact stdout/files + suite pass | semantic difference: dictionary insertion order |
| 55 | direct exact stdout/files + suite pass | ImportError: no module named 'collections.Counter' |
| 56 | direct exact stdout/files + suite pass | ImportError: no module named 'decimal' |
| 57 | direct exact stdout/files + suite pass | direct exact pass |
| 58 | direct exact stdout/files + suite pass | direct exact pass |
| 59 | direct exact stdout/files + suite pass | ImportError: no module named 'csv' |
| 60 | direct exact stdout/files + suite pass | ValueError: regex too complex |
| 61 | direct exact stdout/files + suite pass | direct exact pass |
| 62 | direct exact stdout/files + suite pass | ImportError: no module named 'argparse' |
| 63 | direct exact stdout/files + suite pass | AttributeError: 'Path' object has no attribute 'is_symlink' |
| 64 | direct exact stdout/files + suite pass | ImportError: no module named 'dataclasses' |
| 65 | direct exact stdout/files + suite pass | ImportError: no module named 'sqlite3' |

All CPython original fixture assertions passed. The direct rows reflect actual outputs and files with the captured input, not a claim of exhaustive input coverage; the aggregate source compile check passed in both WASM builds. Mock-only cases are intentionally not executed against live host capabilities.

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

`[trace-demo.py](686-python-runtimes/trace-demo.py)` is an original synthetic probe, not a copied corpus lesson. It runs accumulation with list alias/mutation, binary search, factorial recursion and a caught exception; one final print. Source filename filtering, immutable bounded snapshots of exact primitive/list/dict types only (no user repr), per-step alias numbers, depth 2, up to 8 items per container, 12 locals, 128 events. Earlier snapshots retain old contents; ref numbers show alias within a single event, not stable identity across the full trace. A reference event tagged line is **before** executing that line; calls/returns/exceptions are labeled distinctly. Do not promise stack-frame details a runtime doesn't expose.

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

See [research harness setup](686-python-runtimes/README.md). Public evidence code only contains generic fixture capture/worker code, original synthetic traces and static replay (no private numbered examples or fixtures). Run in a disposable directory, not a production deployment. Local versions, exact assets, matrix and limitations are recorded here. Package sources: [Pyodide versioned browser docs](https://pyodide.org/en/314.0.8/usage/index.html), [JS API](https://pyodide.org/en/stable/usage/api/js-api.html), [official MicroPython WebAssembly v1.29 port](https://github.com/micropython/micropython/blob/v1.29.0/ports/webassembly/README.md), [CPython tracing API](https://docs.python.org/3/library/sys.html#sys.settrace). Pyodide npm license MPL-2.0, MicroPython npm MIT; Python, bundled libraries, wheels and redistributed runtime notices/licenses need their own review before distribution. No dependency added to this repo.

## Decision requested

Prefer static highlighting/ordinary educational publishing now. If there is demand for execution or step visualizer, use Pyodide as the compatibility/trace candidate for a **separately reviewed security experiment**, not direct production dependency. MicroPython is viable only for a small explicitly documented compatible subset, despite impressive size/startup, and cannot currently support the same local-variable trace view. Need isolation/strict memory and capability design before untrusted execution, mobile device/browser testing, deterministic fixture correction and supported subset documentation. If no demand, retaining this research without shipping runner is valid. This PR is ready for review but must not merge before design approval.
