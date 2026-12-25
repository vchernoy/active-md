# Research: capability-limited CPython/WASI in an opaque browser Worker (#708)

**Design/security review only. Not a production runtime or release artifact.** This is a focused follow-up to [#706](https://github.com/vchernoy/active-md/pull/706) and #700. It compares the stock/custom Pyodide route with a real capability-limited WASI command, using only public release artifacts and original synthetic programs. No runtime dependency in the workspace, actual ActiveMD/ActivePress/TypeBridge integration, execution on render, external deployment or live documents. Keep #708 open. Python learning content migration remains gated on actual reviewed runtime and host support.

> **Historical snapshot (#710):** The measurements and commands below refer to the comparison artifact and code at [commit `2e5dcc4a`](https://github.com/vchernoy/active-md/tree/2e5dcc4a/docs/evidence/708-opaque-wasi), not the current directory. The newer verified official source build and unchanged-binary runner are documented in [SOURCE-BUILD.md](SOURCE-BUILD.md). The comparison ZIP must not be distributed.

## Reproduce the historical comparison snapshot only

From this directory, with Node 22.12+ and a native Python 3 executable on PATH (for the fixed synthetic trace reference):

```sh
curl -fL -o python.zip https://github.com/brettcannon/cpython-wasi-build/releases/download/v3.14.2/python-3.14.2-wasi_sdk-24.zip
echo 'af31d6d63f8833fbaba7cd8013893fc06fdf9af3f6abfb14223d061858ac4a4f  python.zip' | sha256sum -c -
npm ci
node asset-audit.mjs
node policy-test.mjs
npx playwright install chromium
npm run build
npm test
```

On macOS the same SHA-256 can be checked with `shasum -a 256 python.zip`. On a compatible Linux machine where the standard Playwright browser download is unavailable, use `USE_SPARTICUZ=1 npm test` (pinned alternative executable **only**, never its web-security disabling argument list). The test checks actual Chromium launch flags through CDP and asserts the origin/storage behavior. In the cloud test the Chromium OS process sandbox is unavailable; normal web security/site isolation remains enabled. No Firefox/WebKit binaries or physical mobile device were available. Do not use a normal personal browser profile.

`npm run demo` prints a disposable loopback-only URL after the bundle is built. Explicit Run starts an opaque worker, Stop closes it. Only harmless synthetic code in this research demo; fixture is read-only. The runtime artifact and generated bundles are not committed or distributed by this PR. Run on your own isolated machine, not a public server.

## Recommendation and evidence boundary

We should advance the **constrained WASI command** as a candidate for a small, statically linked, non-networked Python teaching subset, not automatically replace Pyodide for all workloads. Unlike #706's generic FFI, this actual CPython binary imports only a known set of preview1 host functions; the opaque sandbox/Blob Worker loads successfully without giving the guest an arbitrary JS object. The observed browser storage, network and memory results are encouraging. They are not a security certification or an enforced whole-browser hard memory limit. A reproducible supported build, capability/host audit, bounded trace protocol, library coverage, target-browser checks and production host design remain blocking gates.

### Why not simply customize stock Pyodide?

Exact [Pyodide 314.0.8 Makefile.envs](https://github.com/pyodide/pyodide/blob/314.0.8/Makefile.envs) sets `ALLOW_MEMORY_GROWTH=1` and `MAXIMUM_MEMORY=4GB`. [API source](https://github.com/pyodide/pyodide/blob/314.0.8/src/js/api.ts) registers both `js` and `pyodide_js` during bootstrap, exposes the runtime module/API, then imports `pyodide.ffi`. [The import hook](https://github.com/pyodide/pyodide/blob/314.0.8/src/py/_pyodide/_importhook.py) stores JsProxy objects and [ffi implementation](https://github.com/pyodide/pyodide/blob/314.0.8/src/py/pyodide/ffi/__init__.py) exposes core C extension types. Removing module names or passing an empty `jsglobals` scope is not a proven capability cut. #706 demonstrated a bounded JS heap allocation via the still-exposed runtime module. No supported switch disabling every Python-to-JS proxy/API/bridge path was found in this release. Pyodide is MPL-2.0; any custom distributed build must review corresponding-source and covered-file obligations as explained in #706. A real custom cut must audit the runtime C/JS/Python boundary, all Emscripten imports, extension/native call surface and packages, not just change the import hook.

Promising upstream development: [issue #6482](https://github.com/pyodide/pyodide/issues/6482) closed; main at [f3ae13f](https://github.com/pyodide/pyodide/tree/f3ae13f3decd30343aafa1459ab85f48800bc7f1) adds `maxMemoryBytes` and a [real WebAssembly.Memory maximum](https://github.com/pyodide/pyodide/blob/f3ae13f3decd30343aafa1459ab85f48800bc7f1/src/js/memory-limit.ts), with [IMPORTED_MEMORY build flag](https://github.com/pyodide/pyodide/blob/f3ae13f3decd30343aafa1459ab85f48800bc7f1/Makefile.envs). Latest stable inspected is still 314.0.8. That new linear ceiling must be verified on a released/pinned compatible build, and does not bound JS heap or remove FFI. A custom Pyodide build would also need immutable bootstrap loading with no arbitrary script-URL channel, storage/capability denial, license/source compliance and an untrusted-runtime test suite. No Emscripten/custom Pyodide build was done here.

## Actual artifact and build-time memory gate

CPython **3.14.2** WASI SDK **24** command from [Brett Cannon's public release](https://github.com/brettcannon/cpython-wasi-build/releases/tag/v3.14.2) (same CPython version as tested Pyodide), publisher SHA-256 above. Python reports `3.14.2 (tags/v3.14.2-dirty:df79316, Dec 5 2025)`, Clang 18.1.2 WASI SDK. This is an older comparison artifact, not a vetted supported production release. Its ZIP has 583 entries, no complete visible license/notice inventory, and the artifact's flat `lib/` layout differs from the currently displayed tagged third-party workflow's nested/newer-version recipe. Treat exact digest as experiment identity, not sufficient provenance for distribution.

Original Wasm memory section: one defined nonshared memory, 640 initial pages (40 MiB), **no maximum**. Browser WebAssembly does not supply a lower max for memory defined internally by a module. For this *experiment only*, after hashing and verifying the exact ZIP, the code rewrites only its known memory section in an in-memory copy (flags 0 -> 1, same 640 initial, max 1024 pages = 64 MiB), verifies import types/names and compiles the changed bytes. No modified runtime file is published. Native engine refuses `memory.grow` beyond max; five 8 MiB Python bytearrays allocated, later allocation raises MemoryError with 975 pages current, native grow beyond 1024 still fails. No deliberately unbounded/OOM test. Do not rely on binary rewriting for release.

For production, build from exact supported CPython source and reviewed/pinned compatible WASI SDK, with a verified linker maximum (e.g. `-Wl,--max-memory=67108864`, initial size validated). Official [CPython v3.14.2 WASI tool](https://github.com/python/cpython/blob/v3.14.2/Tools/wasm/wasi/__main__.py) specifies SDK 24; [wasm-ld docs](https://lld.llvm.org/WebAssembly.html) document max-memory and no-grow settings. Reproduce SDK/build/source provenance; use stripped optimized release output, test interpreter startup and memory growth/refusal, and assert expected import and memory sections of each signed artifact. CPython [v3.14.2 configure](https://github.com/python/cpython/blob/v3.14.2/configure.ac) identifies wasm32-wasip1 as supported tier 2 and says WASI dynamic linking isn't implemented for this version. Do not promise dynamic C extension wheels. This environment has no WASI compiler/Wasmtime toolchain; no own CPython build or linker validation done. Use the official build process and document exact flags, toolchain digest and all dependency versions before release.

## Browser architecture and hard boundaries

```
trusted host, fixed pinned ZIP and Worker bundle URLs (explicit Run only)
  | host checks both SHA-256, no document-provided URL or Blob source
  v
opaque sandbox iframe, fixed hash-only inline script CSP, connect-src none
  | e.origin === host at frame; host verifies e.origin === "null" + exact window + random fragment ID
  | transfer MessageChannel capability + exact digest-verified trusted bundled Worker text + ZIP copy
  v
fresh Blob Worker (inherits opaque origin and CSP; no dynamic JS import by Python)
  | verified trusted archive -> constrained WASI function table + rechecked input/memory
  v
untrusted CPython command / virtual read-only stdlib and fixture files
  | bounded validated result -> frame and host -> text only
```

Unlike the direct URL Worker blocked in #706's opaque frame, the trusted **Blob Worker** works. Frame has both iframe sandbox and response `sandbox allow-scripts`, no allow-same-origin; CSP only the hash of the fixed inline bootstrap and Wasm compilation, worker-src blob:, connect-src none, no script URL source at all. `crypto.subtle` is not available in the opaque context, so the proof uses pinned pure-JS `@noble/hashes` SHA-256. Server serves fixed trusted routes (no query), calculates expected worker bundle digest from its built file, embeds it and the trusted host origin in hash-pinned frame bootstrap; host also independently verifies Worker bundle and archive SHA-256 before constructing iframe; frame independently checks transferred Worker text digest before Blob creation; Worker rechecks archive before unzip. Release should produce a reproducible build-manifest/pinned artifact digest instead of treating a live server-generated config as sufficient supply-chain integrity. User source/fixture cannot be passed as Blob code, URLs, or script. Browser tests mutate Worker bytes en route (host rejects before frame), bypass via direct trusted test-parent malformed Blob transfer (frame independently rejects), reject wrong archive digest in policy test. Blob code uses only the reviewed shim/helpers/stdlib runner. Blob Worker creation is allowed for trusted JS; this is **not** an untrusted JavaScript sandbox or a defense against arbitrary malicious worker code or browser/host library vulnerabilities.

Opaque target requires `targetOrigin = '*'` for first transfer, so use fixed local frame route with no redirect, random fragment ID (never sent in network request), actual source window identity + origin, then transferred MessagePort capability. Test same-nonce different opaque frame and wrong-origin host-origin messages both actually arrive and are not accepted; legitimate frame alone receives inputs. One active run; close port and remove frame on result/timeout/Stop, drop stale replies. Runner waits for ready or fails on incorrect id, unexpected phase/shape, oversized/malformed result or >2 Worker messages; host revalidates results and closes frame on error/deadline. Structured clone can consume memory **before** receiving validators; not a whole-process quota guarantee. Use no secrets/application credentials; real production target must still audit parent CSP/frame navigation, trusted manifest/CDN, origin and port lifecycle, independent deadlines, stale outputs, and permissions. Prototype same local origin for *trusted host only*; executing worker has opaque origin and guest has no JS bridge. A dedicated reviewed delivery origin may still be prudent for defense in depth.

### All 42 imports of this exact guest

All are functions in **wasi_snapshot_preview1** and no imported memory, JavaScript bridge or other module namespace; review exact list and deny any unexpected name/kind/count or duplicate. 26 mediated functions:

| Capability | Names | Restriction |
| --- | --- | --- |
| Fixed argv/env | `args_get`, `args_sizes_get`, `environ_get`, `environ_sizes_get` | only fixed ASCII argv and PYTHONHOME/PYTHONPATH, explicit pointer+length checks; source/Unicode input from read-only virtual files, not argv (shim counts code units, so avoid non-ASCII argv) |
| Clock/random | `clock_res_get`, `clock_time_get`, `random_get` | guest memory ranges checked; random bytes ≤64 KiB, no external data or network |
| Read-only file introspection | `fd_advise`, `fd_fdstat_get`, `fd_filestat_get`, `fd_prestat_get`, `fd_prestat_dir_name`, `path_filestat_get`, `fd_readdir` | in-memory stdlib and lesson preopens only; pointer/structure/path/buffer bounds; no OS handle |
| Read-only file lifecycle | `fd_close`, `fd_datasync`, `fd_fdstat_set_flags`, `fd_pread`, `fd_read`, `fd_seek`, `fd_sync`, `fd_tell`, `path_open` | exact read-only File objects, path cap 512 bytes, no create/truncate/write rights, max 512 descriptor slots, bounded pointer/vector/read copying, no host mount |
| Output | `fd_write` | only fd 1/2, validate iovec table/count/pointers/lengths/result pointer before shim; shared ≤4 KiB output |
| Lifecycle | `proc_exit`, `sched_yield` | local command exit/yield, no process spawn |

16 explicitly denied (return WASI NOTCAPABLE, never forward): `fd_filestat_set_size`, `fd_filestat_set_times`, `fd_pwrite`, `path_create_directory`, `path_filestat_set_times`, `path_link`, `path_readlink`, `path_remove_directory`, `path_rename`, `path_symlink`, `path_unlink_file`, `poll_oneoff`, `sock_accept`, `sock_recv`, `sock_send`, `sock_shutdown`. No descriptor writes except stdout/stderr, no arbitrary filesystem paths passed to host, no actual preopen outside supplied virtual trees, no persistent stdlib writes, no networking or native JS objects. Socket creation/connect is unavailable, even where a stdlib name imports. Async polling is deliberately unsupported; clocks/random may be nondeterministic (this is not Calc). Shim exposes additional APIs in its library (including OPFS adapters) that are **not instantiated or imported by this guest**. Keep all guest imports an explicit allowlist; do not just pass the shim's complete default table. Production audit the shim and WASI host bridge, including every pointer/result structure and malformed raw call, before enabling.

Bounds: source 8 KiB, fixture 2 KiB, finite integer 0–100, one run, Worker startup 12 s, Worker execute 3 s, independent parent absolute 16 s; each import call counted (50,000 then abort), descriptor slots 512, per-call iovecs 64, aggregate data in a call ≤1 MiB, output ≤4096 bytes, file paths ≤512 bytes. Validate raw iovec pointer ranges and total byte lengths **before** shim copies any guest buffer. Reject out-of-bounds output/result pointers and file creation/write rights. Synthetic policy test intentionally calls wrapper functions with invalid pointer/range/counts, output/FD quotas and unauthorized names; these are explicit unit probes of the actual wrapper, not a WASM fuzzer or proof of all hostile guest call sequences. Production needs fuzzing under actual browser host ABI and independently reviewed cap semantics. An attacker can still allocate before some validation or cause many legal transient host copies (though each, calls and deadline are bounded); browser GC and compiled code/ZIP memory outside linear Wasm remain important risks.

## Observations, actual browser and educational compatibility

Real Chromium 158.0.8127.0 / Playwright 1.66.1 with CDP-confirmed no disabling web-security/site-isolation flags, headless 390×844. The OS process sandbox was disabled in this test cloud. Synthetic suite passed:
- No archive/bundle/iframe requested on initial page load before Run, same trusted archive/bundle fetched once for multiple independent commands. Current typed `n=4` computes 6, reads fixture, Unicode source/fixture preserved exactly. Input nonfinite/fractional/out-of-range rejected before iframe.
- Basic standard library demo: dataclass, Counter, Decimal, math, re, pathlib, typing and json work. CPython `sys.settrace` simple line/local primitive example (11 events) matches exact native CPython 3.12.16 reference output, including accumulated result. #706/#704 Pyodide richer trace also worked; this proof just prints a small bounded trace, not a separate production trace schema/visualizer. Reliable global/stack/list snapshots, output-prefix replay and host trace message limits remain implementation work.
- `js`, `pyodide_js`, `_pyodide_core`, `ctypes`, `zlib`, `ssl`, `sqlite3`, `numpy` import absent. `asyncio` imports but sockets/poll unavailable; standard package availability doesn't imply capability support. Pyodide exact 314.0.8 (trusted local Node synthetic imports) has js/pyodide_js/_pyodide_core, ctypes, zlib, ssl, sqlite3, asyncio, dataclasses, Decimal and pathlib available; numpy absent without optional packages. WASI first scope could cover pure algorithms/basic files-as-input and teaching snippets, but not libraries requiring native extension loading, networking, SQLite, compressed streams or general mutable FS. Do not assume a Python curriculum is fully compatible; review actual lesson subset publicly/synthetically before adoption.
- Refused guest write/create/mkdir/host-only path/traversal and socket, only fixed virtual PYTHONHOME/PYTHONPATH. A prior defined Python global and attempted file creation absent in fresh session; second supplied fixture read correctly. No real host path opened. Read-only virtual filesystem deliberately limits educational file-write examples; later bounded scratch-FS design needs separate mutation quota and tests.
- Repeated 8 MiB allocations fail cleanly with MemoryError after five blocks, observed final 975 pages (60.94 MiB), within 64 MiB cap. Native grow beyond max throws. Oversized `os.write` rejects, prefix and bounded error/result retained without oversized JS copying. Descriptor limit triggered, pure policy tests exercise host-call limit and malformed pointers/iovecs/FDs/results. Output cap ≤4 KiB, error ≤512 chars, user source ≤8 KiB. Infinite loop killed by independent host-frame Worker timer; actual UI Stop and subsequent recovery work. Independently intercepted inert frame hit the parent absolute deadline at ~16.04s and was removed. Literal script-like stdout text does not create any script element.
- Worker diagnostics (trusted JS, not document code): `origin === "null"`, IndexedDB blocked, native fetch and importScripts against fixed local control endpoints blocked. Same tests in repeated opaque worker; no control endpoint or query/external request from the guest observed. Parent DOM inaccessible. Wrong-origin host and same-nonce different opaque frame ready messages actually delivered and ignored; verified tampered bundle rejection at both host and frame.
- CDP launch flags check and actual origin/SOP test together guard against the optional Chromium package's unsafe default flags. Do not claim Firefox/WebKit/mobile or general adversarial engine/host security proven.

### Size and memory tradeoffs

| Engine evidence (same CPython minor) | Transport/core sizes | CPU observations |
| --- | --- | --- |
| Stock Pyodide #706 | 13,530,536 raw core bytes / 6,398,577 gzip per file, no optional wheels | ~3s fresh initialization in reported Chromium |
| CPython WASI exact release | 14,108,609-byte ZIP (already compressed), 30,198,962-byte Wasm, 40,357,652-byte decompressed archive | Final browser proof ~1.09s hash/unzip/compile + ~0.18s instantiate+simple run; stdlib compatibility demo ~1.03s execution |
| WASI estimated stripped build | 7,818,899-byte valid Wasm, estimated ZIP **5,210,828 bytes** after removing only .debug_* sections and recompressing same stdlib (asset-audit.mjs; not an executed/released stripped build) | unmeasured; real build/strip/ABI tests required |

Optional targeted stock Pyodide import comparison (run in a separate temporary directory, not this WASI fixture; trusted local synthetic program only, no optional packages fetched):

```sh
npm install --no-save pyodide@314.0.8
node --input-type=module - <<'JS'
import {loadPyodide} from 'pyodide';
const p=await loadPyodide({jsglobals:Object.create(null)});
p.runPython(`import importlib
for name in ('js','pyodide_js','_pyodide_core','ctypes','zlib','ssl','sqlite3','asyncio','numpy','dataclasses','decimal','pathlib'):
    try:
        importlib.import_module(name)
        print(name,'available')
    except ImportError:
        print(name,'absent')`);
JS
```

This is comparable **core interpreter + bundled stdlib transport**, not equivalent library coverage or internet/device performance. The downloaded public WASI artifact has ~22.38 MB debug sections, so size-optimized supported build looks promising. Do not use the debug-strip estimate as a verified release/deployment. Host/opaque bootstrap/Worker build raw JS ~8.75/6.45/44.85 KB respectively; Worker gzip ~15.86 KB including in-memory WASI shim, decompressor and hash. Only trusted page shell and small JS load before Run. Local server test no external transmission.

Quantitative resource caveat: even with the engine's 64 MiB linear cap, trusted archive cache is 14.1 MB, one transferred archive copy 14.1 MB, unzip creates 40.4 MB output, in-memory transformed Wasm copy 30.2 MB. Some buffers may overlap before GC (roughly 98.8 MB raw buffers across host/worker if retained simultaneously, not measured peak). The compiled module, JS heap, interpreter overhead, browser renderer, and per-call bounded copies add unknown memory. No precise process-wide memory/CPU cap, RSS/peak JS measurement, browser engine isolation proof or low-memory phone test. Deadlines are independent JavaScript timers and can be throttled, not realtime guarantees. Review tighter precompiled/static asset handling and streaming, device footprint, opaque-worker CSP support in other browsers, host ABI fuzzing and real stress tests before production. If hard adversarial process-wide caps are required, browser workers alone cannot supply them; keep execution disabled rather than silently claim isolation.

## Release/license and implementation gates

1. **Build candidate:** pin a currently supported official CPython source/tag and SDK, produce reproducible reviewed Wasm with compile/link-time memory maximum, static stdlib subset, no unwanted imports, stripped debug output, archive manifest integrity and exact expected import/ABI/memory checks. The downloaded third-party experimental ZIP is **not ready to redistribute as-is**: old comparison version, reported dirty build, incomplete notice/source provenance and research-only in-memory rewrite. Follow [CPython PSF license](https://github.com/python/cpython/blob/v3.14.2/LICENSE), [builder MIT license](https://github.com/brettcannon/cpython-wasi-build/blob/v3.14.2/LICENSE), [WASI SDK](https://github.com/WebAssembly/wasi-sdk), [wasi-libc](https://github.com/WebAssembly/wasi-libc), LLVM/compiler-rt and all bundled CPython/dependency notices. Review exact licenses/attribution for statically linked libraries, source patches and redistributed stdlib. Builder license alone does not license each compiled input; no legal/security clearance asserted. Browser shim [MIT OR Apache-2.0](https://github.com/bjorn3/browser_wasi_shim), fflate MIT, noble hashes MIT, esbuild MIT; Playwright and Chromium are local test dependencies. Preserve complete notices and audited manifest in actual distribution; local bundle license comments retained but no complete redistributable notice inventory or runtime bytes committed here.
2. **Capability and memory gate:** audit all allowed host functions and exact import contract, robust range/copy/descriptor/IO limits, fuzz against malformed WASI calls, fresh opaque lifetime/integrity and storage/network denial in target browsers. Restrict lesson compatibility; choose explicitly validated bounded scratch FD/FS design only if needed. Independent security review and measured device/process footprint. No arbitrary FFI, dynamically installed package scripts, request path/query channels, host file mounts, backend execution, secrets or persistent opens. Retain fail-closed fallback.
3. **Host gate:** reuse explicit Run/Stop, bounded typed/cancelable messages, output as text, separate validated trace protocol, inert static Python when unavailable. Test actual ActivePress Course Platform #383 and TypeBridge/offline export, including origin/worker/frame CSP, cached verified assets, no auto-run on input/page changes, stale/malformed results, browser differences, output accessibility, low-memory devices. No production activation until approved. #698 static highlighting/Course Platform #382 remains independent. DreamPython migration stays blocked until both production capabilities usable. The next implementation should be reproducible supported build+host containment, not shipping this public experiment.
