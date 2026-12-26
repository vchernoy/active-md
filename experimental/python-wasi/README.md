# Optional Python runner (experimental, not published)
 
This is an isolated private package outside the ActiveMD npm workspaces. It does not modify Calc, remark, renderer, standard runtime, SSR, export, syntax highlighting or production documents. The historical #710/#712 research snapshots remain in [evidence](../../docs/evidence/708-opaque-wasi/SOURCE-BUILD.md); this package is the reusable candidate that a future trusted host may integrate only after review. No compiled Python, bundles or notices are committed/published. Do not redistribute the comparison artifact or the new artifact until source/linked notices and owner distribution approval are established.

## Trusted integration contract

Default is **disabled**, no fetch, no worker, no DOM changes. A host may lazily import `createPythonRunner` from `host.mjs` (typed contract `host.d.ts`) on explicit user Run, after an authored static ordinary Python code block has been accepted by the host. Never derive configuration from Markdown or reader input. Never auto-run on load, render, input change, or navigation. The host supplies a trusted manifest (`enabled: true`, same-origin HTTPS immutable asset-base URL, exact SHA-256 hashes of frame and worker (raw research implementation only)) and uses the exact source build archive SHA pinned in `artifact.json`. Loopback HTTP only for local testing. No public integration or artifact publication here.

```ts
// Host code, only on explicit user action; not document code.
const runner = createPythonRunner(trustedConfig);
const result = await runner.run({ source: codeText, fixture: '4\\n', n: 4, trace: true }, { signal });
// Render output/stderr/error strictly as text. Stop with runner.stop().
// On route/component teardown call runner.dispose().
```

No registry, dynamic arbitrary code URLs, external scripts, remote package install or arbitrary JS bridge. Fixed asset routes `python.zip`, `worker.js`, `frame.html`. The internal source research helper `preparePythonAssets` (not a packed export) is a Node-only trusted build/startup function: use the reviewed built frame/worker and exact archive. It returns data for serving the immutable frame body with a hash-only CSP and response sandbox. It defaults to disabled config; a host must explicitly enable it. A production host must use an approved immutable manifest, no redirect/middleware substitution, no dynamic user endpoint, correct content type, CSP and response headers, identity Content-Encoding (compressed transfer rejected because Content-Length could otherwise describe encoded rather than decoded bytes), and no secrets/application state in the guest. The parent preflights all three digests with bounded streamed fetches, credentials omitted and redirects rejected. The frame URL must remain immutable between preflight and navigation; a compromised/tricky same-origin server/XSS is not protected by this design (TOCTOU between preflight and frame navigation is a trusted-server contract). The parent CSP must permit these exact trusted routes. Local demo server shows the contract, not a production server. No absolute process isolation guarantee.

Each explicit run creates an opaque sandboxed iframe with source-window/nonce/origin handshake, transferred one-use MessagePort, verified fixed Blob Worker, strict result phases and shape, independent parent absolute 16s deadline, 12s startup/3s executing deadlines, explicit abort/Stop/cleanup. No arbitrary JS from the Python guest; readonly virtual stdlib and source/input files, fixture also supplies finite stdin, no persistent FS or network capabilities. Runtime core only 42 enumerated preview1 imports; other imports denied. Linear memory 64 MiB linker cap, 8KiB source, 2KiB fixture, 4KiB output, 64 trace lines and 1KiB trace channel, 50k host calls, 512 descriptor slots, 1MiB per I/O call, 16MiB cumulative I/O/host-copy allowance. Invalid ranges, vectors, huge offsets rejected before calling shim. Raw stdout/stderr shares the 4KiB cap; decoded UTF-8 text also shares a 4KiB cap (stdout then stderr), invalid bytes become replacement characters, output truncation preserves complete-codepoint prefixes and sets the truncation flag. No binary output API. Bounded streaming reads count identity response bytes and recheck fixed digests. Trusted archive parsing/compile and worker copies, structured clone and browser JS overhead are outside the linear cap; browser throttling affects deadlines. No hard portable process memory/time limit.

Optional trace is a **best-effort instructional line-number sequence only**, with a distinct bounded output channel; no arbitrary object serialization/locals, no grading/security assurances (Python can disable or forge its own trace). User-supplied snippet itself may throw; report bounded stdout/stderr as plain text, not HTML. No persistent modules/wheels or desktop full stdlib: ssl, sqlite3, zlib, ctypes, NumPy and arbitrary JS bridge absent. More complete trace and lesson UI are independent follow-ups.

## Tests (isolated)

```sh
npm ci
npm run test:policy  # pure host/ABI/memory/stream checks; direct smoke when exact artifact exists
npm run build
scratch=/tmp/active-md-python-wasi-official
bash ../../docs/evidence/708-opaque-wasi/build-source.sh "$scratch"
cmp "$scratch/artifact.json" artifact.json
cp "$scratch/python.zip" .
npm run test:policy
npx playwright install chromium firefox
NATIVE_PYTHON="$scratch/Python-3.14.11/cross-build/x86_64-unknown-linux-gnu/python" npm test
BROWSER=firefox NATIVE_PYTHON="$scratch/Python-3.14.11/cross-build/x86_64-unknown-linux-gnu/python" npm test
```

For compatible Linux test environment only, `USE_SPARTICUZ=1` uses pinned alternate Chromium executable with normal Playwright flags, not its insecure web-security disabling flag list. WebKit test optional `BROWSER=webkit`, install separately. The separate CI workflow checks pure policy/build when this standalone module changes, no CPython binary publication or long toolchain downloads. Real browser tests must be run before any consumer activation; no automatic deployment or release from this package. See #708, course-platform#383. Root project license/redistribution and #712 toolchain provenance gates remain.

### Verified implementation checkpoint

The exact official CPython 3.14.11/SDK24 artifact was rebuilt after cloud reconnect, SHA-256 matched #712 and the manifest. Local Node 24.24.0 policy tests and actual guest smoke passed; complete loopback UI and protocol tests passed in both Chromium 158.0.8127.0 (normal web/site isolation, OS sandbox unavailable) and Firefox 162.0.1 (default Playwright configuration). No WebKit/mobile/production CSP test. The final tests covered finite stdin, optional trace line order, 64-event cap, disabled descriptor denial and oversized trace output, malformed pointers/offsets/lengths, cumulative copy quota, malformed/sparse trace arrays, 42 imports, actual engine memory ceiling and 8MiB allocations (5 succeeded then MemoryError, 974 pages), missing libraries, write/traversal/socket denial, fresh sessions, 4KiB raw and decoded stdout/stderr cap, invalid UTF-8 replacement expansion and multibyte boundary, gzip asset denial before iframe, descriptor cap, native CPython 3.14.11 synthetic trace reference, tampered frame and worker preflight, wrong-source/nonce delivery, opaque frame SOP and IndexedDB denial, timeout/Stop/abort/recovery, and no unexpected requests from tested guest. Production-intended worker has no diagnostic storage/fetch/script probes (the historical #712 research exercised those browser primitives explicitly); origin must be opaque or it refuses to run. Tests don't prove every possible WASI/browser exploit is blocked.

Final local cold compile/unzip + run: Chromium 836ms +257ms; Firefox 759ms +67ms. Absolute inert-frame deadline 16.012s / 16.094s respectively. Built worker 46,653 bytes (16,557 gzip), frame 8,453, demo host 11,452; 5,049,569-byte archive fetched only on explicit Run. These are local observations and not portable hard resource guarantees. No actual Course Platform/TypeBridge integration, asset publishing, or permission to run arbitrary public content has been activated. Normal root CI remains separate; optional policy CI checks this isolated package only.

## Private package / future Course Platform consumer (#383)

The candidate version is `0.0.0-experimental.1`, **private and not published**. No copy/paste of runner code into the consumer. Local packaging builds the browser-only `dist/runner.mjs` and Node-only `dist/assets.mjs`, frame and Worker bytes, exact SHA-256/length manifest, declarations, MIT license and four runtime helper license texts. `npm pack` uses a strict allowlist (no source/demo/test tooling, Python ZIP or Wasm). Consumer installs a local reviewed tarball in an isolated fixture. CI repeats the same package smoke and pure policy tests; it does not download or redistribute CPython. No dependency on this package has been added to Course Platform or core ActiveMD.

```sh
npm ci
npm run test:policy
npm run build
npm run test:pack
# Optional local temporary pack (not publication):
npm pack --ignore-scripts --pack-destination /tmp
```

In a trusted host server, import `loadPythonAssets` from the package subpath `/assets`. Disabled by default: it returns null without even reading a manifest or archive. When explicitly enabled **in a disposable loopback fixture only**, it verifies the packaged frame/Worker against the trusted package manifest, checks the exact archive supplied by the caller, and prepares immutable frame/Worker/ZIP route bodies and exact CSP. Any file/digest mismatch fails closed. The runtime archive is deliberately absent from the tarball. The packed root browser API also wraps the source runner and refuses non-loopback hosts, absent browser location or cross-origin asset base when enabled, except for the explicit disposable distinct-loopback research pair below. The raw source helper/runner are not package exports; `/assets` exposes only the loopback-guarded loader and its declaration. Import the root browser API lazily only following explicit Run; no static client import on universal pages. The local test imports the actual packed root and server API from an offline fresh consumer directory, checks no fetch/disabled return, rejects non-loopback/other-origin enabling at every advertised entrypoint (including direct raw helper import attempted and denied), tampered Worker bytes and same-length fake archive, verifies each packaged bundle digest and notices. It also compares two local tarballs byte-for-byte. The tarball is a private candidate; do not publish it or ship runtime/link notices until distribution gate is approved. Package manifest is trusted as part of the pinned package integrity, not independent publisher attestation.

**Course Platform integration gate:** its future reviewed route must use a distinct dedicated cookieless asset domain (not merely another port/subdomain sharing authentication cookies), no Clerk or application middleware/auth/DB/secrets, no cookies/authorization accepted there, exact immutable identity-encoded asset responses, narrowly configured CORS with headers exposed for preflight, opaque sandboxed frame with strict CSP and explicitly configured parent origin, no arbitrary redirects. Same-origin iframe navigation can carry cookies even though the opaque frame cannot read parent cookies; existing #714 proof uses same-origin loopback only, **not a solution for production auth separation**. The packaged loader explicitly rejects all non-loopback origins. The distinct-loopback fixture below is a research-only step, not permission to use any public or real application host. Real hosted integration and actual security review still precede enabling. Author runnable marker and site enablement must be trusted site configuration, never control authority merely because preview/admin renders an MDX page. Static fallback remains normal for unsupported sites/browsers. No actual Course Platform code changed while #394 is under review.

## Link inventory / release provenance checkpoint

Before the cloud scratch reset, the pinned #712 source-built Wasm was relinked with the official identical command plus linker map output. The output name must stay `python.wasm` (changing basename changes Wasm custom name bytes); matching the original basename yielded byte-identical SHA-256 `a43a35eb8b0e2ad11d86d71394f9b7448e1f19037882c552296bbc9be5da1b11`. The observed linker map identified these 14 archives and actual linked members:

- CPython vendored HACL*: HMAC (2), BLAKE2 (3), MD5 (1), SHA1 (1), SHA2 (1), SHA3 (1).
- CPython vendored expat (4) and mpdecimal (14).
- SDK wasi-libc (256), libdl (1), emulated-getpid (1), emulated-process-clocks (2), emulated-signal (2).
- SDK LLVM compiler-rt builtins present (.c.obj members, count not recorded before reset); SDK crt1-command.o present. 210 direct CPython objects in Modules/Objects/Parser/Programs/Python were observed.

The prior local notice collection completed exit 0: 137 official CPython source SBOM file checks, four distinct vendored source notice headers, 16 verified provenance files. SDK archive publisher attestation remains unavailable (two official retrieval routes match local pin, not signed attestation). This is actual linked-component evidence, not a complete certified source-level license SBOM. The final inventory script requires exactly 16 notice files: 11 independently pinned upstream digests and five generated files whose bytes are reconstructed from the exact verified official source tarball (including all 137 vendored SBOM hashes and four distinct leading source notice headers). Empty, missing and self-consistently substituted notices fail closed. It can reproduce a normalized inventory with exact archive member lists, SHA256 for linked archive and direct object files, all ZIP entries and notice file digests, rejecting drift from the observed library set or mismatched relink. Run against the trusted #712 scratch, not arbitrary supplied logs:

```sh
python3 linked-inventory-test.py
python3 linked-inventory.py /tmp/active-md-wasi-31411-build /tmp/linked-inventory.json
```

The cloud reset removed the built artifact and detailed map/notice output; the original byte-identical relink and prior exact notice acquisition were executed before reset. The recreated final package passed the map parser regression and independently pinned notice-manifest missing/substituted-file tests. The official CPython tarball and all 11 pinned notice sources were freshly downloaded without compiling; the final verifier accepted all 16 actual notices, then rejected a substituted CPython LICENSE whose manifest digest was also changed, and accepted the restored files. No fresh full link-inventory invocation (no heavy CPython rebuild). The packaged helper licenses are generated from exact pinned npm dev dependencies and included in the JS-only tarball; full CPython/SDK source notice collection is separate and required for runtime distribution. To complete release approval, independently rerun full inventory, map SDK objects back to exact source/notice obligations (including source files and imported headers), verify all distributed stdlib/source license notices (CPython's own documentation explicitly calls its list incomplete), preserve reviewed corresponding-source and linked notices as applicable, approve toolchain provenance/owner distribution and publish no runtime until approval.

After reset the final package pure policy/build and local offline pack/consumer smoke passed. No new linked-guest smoke or Chromium/Firefox package-consumer execution was run on these recreated packaging files (artifact unavailable); earlier #714 exact source runner browser tests remain separate evidence. The dedicated-origin browser host wrapper and actual Course Platform integration remain pending, not enabled.

### Distinct-site loopback consumer proof (research only)

The new explicit `dedicatedLoopback: true` mode is restricted at both packed entrypoints and the raw internal runner/asset builder to **HTTP `localhost:<port>` parent → `127.0.0.1:<different port>` asset site**, exact `/immutable/python-wasi/<pinned archive SHA256>/` base, no query/fragment/credentials/URL normalization. Other cross-origin, same-host/different-port, HTTPS and public-host pairs cannot enable this mode. It does not authorize an arbitrary hostname, production assets, or a document-supplied configuration. The old same-origin loopback research fixture remains separately usable; default is still disabled.

`dedicated-server.mjs` is a disposable local test consumer: pack and install the actual candidate into a temporary offline package, import its real exported server API, serve its real root bundle lazily on explicit Run, and use its exact hash-verified frame and Worker (no copied renderer/guest code). The local asset server has no authentication middleware, database, secrets or document input. It serves only the three immutable route bodies for that instance, requires exact Host/method/raw request target, rejects cookies/authorization/referer and other fetch metadata, uses exact parent-origin noncredentialed CORS for fetches and permits just iframe navigation to the frame with parent-specific CSP. Navigation cannot reliably authenticate the parent from HTTP headers: the browser's `frame-ancestors` and the frame's own exact source/origin/nonce checks enforce the boundary. The parent requires visible identity content encoding, length and expected type as well as exact SHA verification before creating the iframe. The fixed frame and guest Worker retain opaque origin, no network CSP and existing WASI memory/IO/host import bounds. Query rejection is not a guarantee that arbitrary malicious *parent* JavaScript cannot send a query to the endpoint; the guest has no JS/HTTP capability, and its opaque frame/Worker CSP must block requests. Neither origin separation nor the WASM linear memory cap establishes a whole-browser process/JS-heap quota.

Run only in a fresh disposable localhost browser context. Requires the exact verified official local build archive (not included in git or the tarball):

```sh
npm ci
npm run test:policy
npm run build
npm run test:pack
PYTHON_ARCHIVE=/tmp/active-md-python-wasi-official/python.zip npm run test:dedicated
PYTHON_ARCHIVE=/tmp/active-md-python-wasi-official/python.zip BROWSER=firefox npm run test:dedicated
```

The pure route tests check exact URL/path/query/method, credentials, Origin, and browser fetch-metadata distinctions. The real browser test exercises the actual packed consumer with no execution or Python asset load before Run, synthetic host-only cookie separation, guest fresh state and denied file/socket/JS access, exact hash/exposed headers/CORS, opaque frame/Worker DOM/storage/fetch/script access, wrong source/origin messages, user Stop/deadline and real text-only output. No data from actual accounts or actual Course Platform used. Until the exact artifact and both browser runs pass, regard the dedicated-host proof as incomplete. Production deployment, DNS, publishing, broader browser/device compatibility, source-linked notices, actual ActivePress authorization/content boundaries, and independent security review remain separate gates; no Python lesson import/activation is authorized by this experiment.

**Observed local proof:** fresh official CPython 3.14.11/SDK 24 build completed, including source notice collection and manifest comparison. Exact archive SHA and 5,049,569-byte length matched the pinned manifest. Actual linked inventory rerun: 14 linked archives, 211 direct objects, 573 ZIP entries, 16 provenance/notice files. This is reproduced component evidence, **not** complete certified linked-source license or publisher-attestation clearance. No runtime/archive/inventory/notices published or added to git.

Both actual dedicated packed-consumer browser runs passed: Chromium 158.0.8127.0 (CDP-confirmed normal web/site isolation; cloud OS sandbox unavailable) and Firefox 162.0.1 (default Playwright configuration). Cold local total 1039 ms / 1174 ms; reported compile+run 507+205 ms / 593+79 ms. The guest reported 42 allowed imports, 640 final linear-memory pages for the initial command, and the engine's maximum-growth denial. Every accepted asset request had cross-site fetch metadata, no cookie or Authorization header; the parent had its real synthetic HttpOnly cookie. Exact wrong-origin frame navigation reached the hash-pinned frame response and failed in each browser (Chromium ERR_BLOCKED_BY_RESPONSE, Firefox SEC_ERROR_UNKNOWN; no remote child navigation). Tampered bytes, wrong CORS, hidden encoding, gzip and inconsistent byte length were independently rejected before iframe creation. The opaque frame and Blob Worker negative probes issued no request to the asset site, and guest file modification/socket/JS bridge access, wrong-source/nonce/origin messages, stale state and unbounded worker loops were denied/stopped in the tested cases. Browser probes are explicit trusted test instrumentation, not capabilities available to Python. No WebKit/mobile, actual host/account integration, process-wide heap or hard realtime guarantees are asserted.

Final additional browser probes passed in both engines: IndexedDB, local/session storage, opaque-frame cookie persistence, CacheStorage and OPFS unavailable or denied in the frame (and IndexedDB/CacheStorage/OPFS in its Worker), with no probe HTTP request. The pre-existing complete same-origin browser suite also passed in both engines using the rebuilt pinned native CPython reference: five 8 MiB allocations then MemoryError at 974 pages; 11 matching native trace events; raw/decoded output and descriptor caps; inert-frame absolute deadline 16.028 / 16.031 s; timeout/Stop/hash checks. These are observed synthetic cases, not exhaustive security/compatibility assurance.

## Single-lesson line replay (local experiment, not published)

This fixture adds one fixed authored four-line Python lesson, with a bounded
integer input and explicit Run / Stop / Reset. It uses the **same actual packed
distinct-site loopback runner** and unchanged immutable asset server, frame,
Worker, transport, ABI policy and limits above. It does not interpret document
markup, accept code from a public document or use a live Course Platform
origin. It is never packed or deployed. Merely loading the page, editing an
input, or stepping through recorded events does not load the Python package,
start a guest or re-execute the program.

Use the verified source-built local archive (not committed or published):

```sh
npm ci
npm run build
PYTHON_ARCHIVE=/tmp/active-md-python-wasi-official/python.zip npm run demo:lesson
# Open the printed localhost URL only in a disposable local browser.
# Both browser tests require the exact archive and an installed engine.
PYTHON_ARCHIVE=/tmp/active-md-python-wasi-official/python.zip npm run test:lesson
PYTHON_ARCHIVE=/tmp/active-md-python-wasi-official/python.zip BROWSER=firefox npm run test:lesson
```

The lesson computes the sum of the integers from 1 to n. Run captures only the
existing bounded line-number trace (maximum 64 events). Previous, Next and First
replay the recorded events **after execution**; they are not interactive debugger
stepping, and there are no local-variable values or trustworthy grading events.
The parent checks line references against the exact authored text before showing
a replay. All output/error/line text uses text nodes, never HTML. For n=4, the
result is 10 and native CPython 3.14.11 visits lines
1,2,3,2,3,2,3,2,3,2,4; n=0 visits 1,2,4 and returns 0. For n=100, there
are 203 native line events; the guest reports only a bounded prefix, while
output remains 5050. Invalid input never calls the runner. Run is unavailable
while a previous run is active. Input edits invalidate prior results without
auto-running; Stop during loading cancels the request, and obsolete imports
cannot create a guest; Reset and page teardown dispose the runner/cache.

The policy test checks bounded source-line mapping and rejection of malformed
or out-of-range traces without a guest artifact. The actual browser lesson
test checks explicit lazy loading, no arbitrary source entry point in this
fixture, Stop during module import and during archive preflight, exact
native-oracle output/line replay, truncated trace, repeat runs, reset, tampered
worker digest failure, no accepted credentials or external requests, and frame
cleanup. The existing dedicated and same-origin tests independently exercise
adversarial guest, storage/network, output/memory/descriptor/ABI bounds and
timeout/kill; this lesson does not replace those tests or introduce a new
security boundary.

No additional trust config is authorized. The private package stays
loopback-only, unpublished and excludes the lesson, source archive and Wasm.
Before a real host pilot, review the actual dedicated immutable origin and
strict headers, source- and licensing/provenance gates (including still-open
source-level notice/attestation work), host authorization, cross-run clearing,
mobile/WebKit/resource behavior, and independent security review. Never
represent this as complete production isolation or a hard whole-process heap
quota. Static code remains the normal public fallback; no current ActiveMD or
ActivePress reader loads this fixture.

**Observed local result:** rebuilt the pinned official CPython 3.14.11/
WASI SDK 24 archive, verified its exact manifest and 5,049,569-byte SHA-256.
The actual packed fixed-lesson suite passed in Chromium 158.0.8127.0
(browser web/site isolation intact; OS sandbox unavailable in the local
environment) and Firefox 162.0.1 (default Playwright flags). After an
intentional canceled import, the first guest completed in 1,021/1,027 ms
respectively, including cold archive preflight. Both engines produced exact
native-reference outputs and bounded traces, recovered from Stop/reset, and
rejected altered Worker bytes before frame creation. No external requests or
accepted credential-bearing asset requests were observed. Both existing
dedicated and same-origin adversarial suites passed on the exact rebuilt
archive in both engines, including 42-import allowlist, denied JS/host
files/socket/storage requests, origin spoof rejection, five successful 8 MiB
allocations followed by allocation failure at 974 pages, output/trace caps,
and the inert-frame absolute deadline (16.029/16.016 s on this device).
These are synthetic local measurements, not exhaustive security evidence;
no public-origin, WebKit, mobile-device, or process-wide quota proof.
