# Optional static Python highlight: first supported host slice

This implementation follows the independent [Lowlight worker proof](README.md) and
the accepted #698 scope. It is **not** a Python interpreter, reactive code
interpolation, a hard resource sandbox, or a migration to ActivePress. The
Playground offers the trusted local-author opt-in (off by default, not offered
for imported share documents). Other hosts stay unchanged until they choose and
verify the same opt-in and lifecycle. See the [runtime integration guide](../../../packages/runtime/README.md#optional-static-python-coloring-unreleased-698).

## Browser chunk measurements

Built the production Playground from main 0954951 (before the changes) and this
slice with Node 24.24.0, npm 11.21.3 and the pinned lockfile. The ordinary
production build emits one main JavaScript chunk; the coloring helper, optional
CSS and fixed Python-only worker are separate hashed local assets. File sizes
in bytes (gzip level 9, each file separately):

| Asset | Main before this slice (raw / gzip) | This slice (raw / gzip) |
|---|---:|---:|
| Initial JS | 1,091,137 / 329,583 | 1,092,585 / 330,257 |
| Lazy coloring helper JS | - | 3,040 / 1,482 |
| Lazy palette CSS | - | 1,986 / 400 |
| Lazy Python worker JS | - | 28,740 / 10,920 |

So the initial marker support and lazy import bootstrap cost 1,448 raw bytes
(674 gzip); it is not a literally zero-byte change. The token-role palette and validator are also in the
lazy runtime protocol, not that initial marker module. The highlighter helper,
palette and grammar worker have **no requests or Worker construction** in the
actual production-bundled browser tests for opted-out, unmarked, unsupported,
metadata or over-limit documents. Two small ordinary Python/py fences use one
Worker and one worker asset. No all-language registry is bundled. Sizes reflect
this build, not other hosts or a latency claim about phones.

Reproduce with `npm ci && npm run build` and then:

```sh
for file in apps/playground/dist/assets/{index-,highlight-,python-highlight-worker-}*; do
  case "$file" in *.js|*.css)
    printf '%s: ' "$file"
    wc -c < "$file"
    gzip -9c "$file" | wc -c
    ;;
  esac
done
```

Browser tests exercise the actual production chunks (`e2e/playground-highlighting.spec.ts`).
They compare no-language requests, literal text and actual native selection/copy,
light/dark and authored paper/board colors, narrow viewport, Calc reader values,
cancellation during both lazy import and active Worker, deadline fallback,
malformed structured-clone reply, unauthorized/cross-origin worker asset paths,
shared-link policy and offline serialization of already-colored static DOM.
The renderer/runtime unit tests additionally cover document and block deadlines,
size/aggregate/token limits, stale DOM and ongoing selection. Before the final module-only split of the token protocol into the lazy client,
the full unit suite passed all 4,181 tests with three workers (the first default
parallel run failed two existing timing-only assertions; thresholds were not
changed), and all 173 Chromium browser tests passed. After the split, the same
17 focused unit and six production browser tests, typecheck, build and
release packaging check passed. Exact-head full CI remains the review gate.
The actual Course Platform / TypeBridge and interactive exporter integrations are not part
of this PR.

The pinned Playwright browser download returned HTTP 403 on the local cloud;
the alternate local Chromium 158.0.1 executable was launched using **normal
Playwright defaults**, not the alternate package's arguments (which include
web-security-disabling flags). The original #705 published-0.38 standalone
browser proof was independently rerun with this launch; all assertions passed,
including 28,442 raw / 10,744 gzip Python worker size and ~351 ms synthetic
deadline fallback. The local launch still used Playwright's `--no-sandbox`
because OS process sandboxing is unavailable in that environment; it is a
browser behavior/CSP test, not an OS containment test. The CI browser workflow
continues to exercise the project's pinned Chromium and Firefox.

The worker deadline contains slow tokenization away from the main page, not
arbitrary memory pressure or guaranteed real-time termination. The fixed local
module is trusted dependency code, not a sandbox against adversarial scripts.
No actual Python code is ever executed in this feature.
