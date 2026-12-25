# Official CPython source build and bounded WASI host proof (#708)

**Experimental evidence, not a distribution or enabled product feature.** This advances the build gate from the earlier [comparison experiment](README.md) using an official maintenance release and a linker-enforced maximum, instead of redistributing or modifying the comparison ZIP. The existing opaque frame/Worker protocol and host WASI policy are re-exercised. Keep #708 open: there is no production asset publication, dependency integration, live document execution or Python content migration.

## Exact source, SDK and flags

- [CPython 3.14.11](https://www.python.org/downloads/release/python-31411/) was the current 3.14 maintenance release on 2026-12-25 (released 2026-12-08). This retains the 3.14 feature family used by the previous comparison, not its obsolete patch. Official XZ source SHA-256 `700b6544c39dab58dcde2d9358e77a3408995aa1bf9fa6eb51105432fe4e6335` matched the release page. The release provides Sigstore and SPDX metadata; we verified the published digest, not a Sigstore attestation.
- Exact [3.14.11 upstream WASI helper](https://github.com/python/cpython/blob/v3.14.11/Tools/wasm/wasi/__main__.py) specifies SDK 24. [Official wasi-sdk-24](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-24) x86_64 Linux tarball, asset ID 183500904, 118,879,731 bytes, SHA-256 `c6c38aab56e5de88adf6c1ebc9c3ae8da72f88ec2b656fb024eda8d4167a0bc5`. Independently retrieved via the release download URL and `GET /repos/WebAssembly/wasi-sdk/releases/assets/183500904?download=1` with `Accept: application/octet-stream`; both bytes/digests matched. The old release metadata does **not** publish an asset checksum, and the annotated tag is unsigned. This is a locally cross-checked digest pin, not publisher cryptographic attestation. Before distribution, strengthen toolchain provenance (e.g. approved verified source build/attestation); never silently accept a changed asset.
- SDK tag object `a6f46397e473699e9f29c878fd563f532e7c0e3c` points to `d2bea01edcc46f731156a817f710cdd9fc9c1c19`, with LLVM submodule `26a1d6601d727a96f4301d0d8647b5a42760ae0c` and wasi-libc `b9ef79d7dbd47c6c5bafdae760823467c2f60b70`; actual compiler identified Clang 18.1.2-wasi-sdk at the exact LLVM revision, actual linker LLD 18.1.2.
- Tested Linux x86_64, native GCC Debian 14.2.0, GNU Make 4.4.1, glibc 2.41, Python 3.12.16 driving configure, `SOURCE_DATE_EPOCH=1796745600`, native and target `--without-ensurepip`; WASI target also `--disable-test-modules`. Use the official helper configure stages and bounded `make -j2`, not its CPU-count parallelism. The native build Python is 3.14.11. Target `wasm32-wasip1` static extensions, not threads; `LDFLAGS='-Wl,--max-memory=67108864 -Wl,--strip-debug'`. The upstream initial memory 40 MiB and stack 16 MiB remain unchanged. `--host-runner false` deliberately avoids running an unrestricted WASI host or the generated `python.sh`; the subsequent proof uses the constrained host only. The configure/build were run directly, both succeeded.

The resulting artifact had 70 built-in modules, zero shared extension modules, 26 n/a for WASI, 9 disabled and 9 missing. OpenSSL, zlib, sqlite3, ctypes and NumPy were not available; no arbitrary JS import bridge. `asyncio` imports, but sockets/poll are denied by the host. CPython core math, dataclasses, containers, text handling, Decimal, typing, JSON and read-only fixture use worked. No promise of dynamic extension wheels, network, persistent storage or full desktop Python compatibility.

## Reproduce source build and proof

On a disposable Linux x86_64 machine with GCC, make, Python 3, curl, tar/xz, SHA256 tools, and enough storage. Avoid normal personal browser profiles. Run from this directory, choosing a nonexistent scratch path outside the repository. No runtime files are checked into the repository.

```sh
scratch=/tmp/active-md-wasi-31411-build
bash build-source.sh "$scratch"
# If the final manifest comparison fails, STOP and investigate provenance/flags/platform.
# Do not edit the expected fingerprint to silence the failure.
cp "$scratch/python.zip" ./python.zip
npm ci
node collect-host-notices.mjs "$scratch/host-notices"
node asset-audit.mjs
node policy-test.mjs
npm run build
npx playwright install chromium
NATIVE_PYTHON="$scratch/Python-3.14.11/cross-build/x86_64-unknown-linux-gnu/python" npm test
# Only when regular Playwright binary download is unavailable on compatible Linux:
# NATIVE_PYTHON="$scratch/Python-3.14.11/cross-build/x86_64-unknown-linux-gnu/python" USE_SPARTICUZ=1 npm test
```

`build-source.sh` pins source/SDK downloads, runs configure and make, creates a sorted fixed-time ZIP (`package-source.py`, source `Lib` with tests/GUI/ensurepip/bytecode-cache directories excluded), gathers and verifies provenance files (`collect-notices.py`), and compares its manifest to the reviewed [artifact.json](artifact.json). A mismatch is a blocker, not an invitation for automatic re-pinning. The same linked binary was packaged twice, exact manifest/ZIP digest matched. A second independent build from newly downloaded verified source/SDK in a different scratch directory via the script also produced **byte-identical Wasm, ZIP and artifact.json**, confirmed with `cmp` and SHA-256. The code now verifies the exact original bytes with no runtime section rewriting. Reproduction in a different host/toolchain environment is not automatically guaranteed. Both builds ran on the same tested Linux host; this is repeatability across scratch paths, not independent publisher attestation or a hermetic cross-host build.

## Exact artifact and actual measurements

| Item | Source build | Earlier 3.14.2 comparison |
|---|---:|---:|
| Archive bytes | 5,049,569 | 14,108,609 |
| Unpacked bytes | 17,956,923 | 40,357,652 |
| Wasm bytes | 7,303,148 | 30,198,962 |
| Wasm gzip bytes | 2,301,196 | see earlier comparison |
| Defined memory initial/max | 640 / 1024 pages | no linked max; proof added 1024 in memory |
| Source archive entries | 573 | 583 |

Official source-built archive SHA-256 `e16f8caf5e44037ee93b08da4a83a90543af9cc06f051315666f138b419fa813`; Wasm SHA-256 `a43a35eb8b0e2ad11d86d71394f9b7448e1f19037882c552296bbc9be5da1b11`. `asset-audit.mjs` verifies sizes, counts, digest, native Wasm validation, single nonshared defined memory with explicit 64 MiB max, no `.debug_*` sections; guest requires same exact 42 preview1 import names/kinds as the earlier proof. The memory verifier rejects uncapped, larger-max, shared, duplicate or missing memory sections, debug sections and invalid headers rather than transforming bytes; unit probes cover each and a valid minimal module. The 5.05 MB archive is a measured transport for this selected stdlib; the earlier #706 core Pyodide comparison was 13.53 MB raw across assets / 6.40 MB gzip, a different module set and transport scheme, not apples-to-apples functionality.

Actual Node 24.24.0 `runGuest` smoke prints `(3, 14, 11)` and sum 6; in the final run compile/unzip 308 ms, run 218 ms. Exact archive hash rejects invented bytes before unzip. The policy tests exercise malformed ranges/vectors/result pointers, unknown imports, descriptor/IO caps, host-call quotas, bad inputs and replies. This is not an exhaustive hostile WASM ABI fuzzer. Browser actual Chromium 158.0.8127.0, normal web/site isolation enabled (CDP flags checked), OS process sandbox unavailable (`--no-sandbox`); no Firefox/WebKit or physical mobile test. Final full browser test:

- Explicit first run, no runtime fetching before Run: archive/hash/unzip/compile 318 ms, simple execute 189 ms; warm archive/bundle bytes reused and fresh worker created each run. Separate initial run measured 418 ms / 197 ms. Timing is local observation, not user network latency or performance guarantee.
- 42 known imports, no JS bridge; opaque origin; native IndexedDB, fetch and importScripts denied; controlled endpoints saw no query/unauthorized requests, no external attempted request in the tested run. Writes/create/mkdir/path traversal/sockets denied and separate runs preserve no globals/files; Unicode/standard library result verified.
- 8 MiB repeated Python allocations hit MemoryError after 5, final 974 pages; native engine rejects growth beyond 1024. Large output forbidden except 4 KiB bound, descriptor cap reached; malformed reply/input and exact hash failures rejected. Trusted host frame/port identity test rejected rogue same-nonce and wrong-origin messages actually delivered, Worker 3s timeout, Stop/recovery, absolute inert frame deadline 16.016s. No rendering returned text as HTML. Synthetic trace 11 events matches exact **source-built native 3.14.11** reference. No production trace schema/replay yet.
- Final generated worker bundle 45,147 B / 15,957 gzip, frame 6,986 B, host 8,979 B. Raw known buffers approximately 5.05 MB cached + 5.05 MB transfer + 17.96 MB unpacked = 28.06 MB across host/worker if retained simultaneously, no extra transformed Wasm copy. This is **not measured peak**; Wasm memory, compiled code, GC/renderer, JS/shim allocations, archive parsing and structured clone introduce additional memory. No portable hard browser-wide heap/process cap, realtime timeout, or security certification.

## Provenance / notice package and remaining release gates

`notice-sources.json` pins exact upstream files plus current CPython source SPDX SBOM. `collect-notices.py` retrieves/verifies 11 upstream files, copies CPython `LICENSE`, `Doc/license.rst` (authors explicitly call its list incomplete) and expat COPYING, extracts four distinct leading license comments from vendored HACL*/mpdecimal files, compares 137 vendored source file SHA256 values against the official SPDX source SBOM, and emits a 16-file SHA256 provenance manifest including verification record. The SDK binary archive itself had no visible license files; we retrieved exact-revision wasi-sdk, wasi-libc aggregate Apache/LLVM/MIT, cloudlibc, musl COPYRIGHT, WASI headers, LLVM and compiler-rt texts separately. `collect-host-notices.mjs` also verifies the three installed runtime helper versions against the lock and copies four MIT/Apache notices with hashes; build and test tools are not shipped runtime code. Artifact and notices remain local; PR includes only source instructions and hashes. The source archive plus official SHA verifies original CPython sources; source SBOM is pinned at its observed official URL digest `a9764d52e47c5e4536f1304ddf9d889d96a4e2f04769281fa52e5fd1b537c8ee`. It lists source components, not an authoritative final linked-binary SBOM. The built-in set includes vendored expat 2.11.0, HACL* `8ba599b2f6c9701b3dc961db895b0856a2210f76`, mpdecimal 2.5.1; pip and ensurepip wheel omitted. Shipping must review exact linked archive/object sources and all shipped stdlib files, include complete required third-party notices (including browser shim/helpers bundling) and approved distribution manifest. This collection supplies concrete provenance for review, not legal clearance or a complete certified distribution SBOM.

Remaining gates: independent build/host review (including repeatable environment and toolchain provenance), target-browser and low-memory device verification, strict reviewed production asset manifest/server/host boundary and message lifecycle, real host integration with explicit Run/Stop/no auto-execution, bounded trace protocol if required, documented unsupported modules, upgrade process for CPython/security fixes, and compatibility testing of authorized content in its own repository. `#708` is not closed; downstream #383 and Python content migration remain blocked. No production runtime is enabled by this change.
