# Upstream Markdown parsing complexity (#701)

Follow-up to [#695](https://github.com/vchernoy/active-md/pull/695), [#678](https://github.com/vchernoy/active-md/issues/678) and [#702](https://github.com/vchernoy/active-md/issues/702). Research only. No parser, dependency, syntax, runtime, release, or host policy change; no upstream contact. Only local synthetic inputs already represented in the first investigation.

## Version and upstream status

On 2026-12-26 the main lockfile at `fb517e6e901bca1223d227fdf574794785680ec1` has blob `4141f35782a31b51f3524b3306329a7156b76e3a`. The local installed checkout's lockfile had the same Git blob and the installed parser versions were checked: Node 24.24.0, remark-parse 11.0.0, unified 11.0.5, mdast-util-from-markdown 2.1.0, micromark 4.0.3, micromark-core-commonmark 2.0.4, micromark-util-edit-map 1.0.0, micromark-util-subtokenize 2.1.0. The extended compatibility probe used remark-gfm 4.0.1, remark-directive 4.0.0 and remark-math 6.0.0.

The published [micromark release](https://github.com/micromark/micromark/releases) / [npm versions](https://www.npmjs.com/package/micromark?activeTab=versions), [remark release](https://github.com/remarkjs/remark/releases), and [edit-map package](https://www.npmjs.com/package/micromark-util-edit-map) show the current parser releases already match these pins (4.0.3 / 11.0.0 / 1.0.0). No newer published fix was identified; no downgrade or unrelated replacement tried.

There is relevant **existing upstream work**, not evidence of a released fix:

- [micromark #246](https://github.com/micromark/micromark/issues/246): repeated containers and setext headings have quadratic work.
- [micromark #256](https://github.com/micromark/micromark/issues/256): related edit-map prefix-copy report, closed as duplicate of #246.
- [micromark #249](https://github.com/micromark/micromark/pull/249) was still open, exact inspected head `63b9659020ad3081de351e22c21f3f9bf5a9de45`. Its proposed edit-map change leaves unchanged prefixes alone. It is not a published compatible release.
- [micromark #169](https://github.com/micromark/micromark/issues/169) is an older, closed performance report; its earlier subtokenization fixes do not establish that today's other cases are resolved.

## Discriminating test: prefix-copy candidate, not a parser switch

Bare unified + remark-parse, without extensions or ActiveMD. For each of the existing six shapes at approximately 1/2/4 KiB, run baseline and an in-memory equivalent of the #249 change in separate child processes, 256 MiB max old-space (not a whole-process RSS cap), 3500 ms external wall deadline including startup, one tiny ordinary warmup, one observation per mode/size. No installed package files edited. Candidate only swaps the EditMap.consume method until process exit. Instrument both variants to count nonempty edits and sum unchanged-prefix lengths and original suffix lengths preceding each edit batch. Record AST SHA-256 after timing; serialization is outside timing.

36/36 children completed. All 18 baseline/candidate AST hashes matched, including source positions. Times are milliseconds, not statistical benchmarks; different fresh processes and background load affect the numbers.

| Shape | Actual bytes (~1/2/4 KiB) | Baseline ms | Candidate ms | Nonempty edit batches at ~4 KiB |
|---|---|---|---|---:|
| Nested image | 1021/2047/4093 | 68.8 / 134.6 / 453.0 | 48.4 / 151.9 / 478.7 | 0 |
| Nested emphasis | 1021/2047/4093 | 49.0 / 71.6 / 141.7 | 40.8 / 58.8 / 134.9 | 0 |
| Nested strong | 1017/2041/4089 | 20.0 / 35.6 / 107.6 | 16.6 / 47.4 / 94.6 | 0 |
| Setext | 1020/2045/4095 | 33.8 / 50.9 / 152.6 | 21.6 / 37.9 / 63.7 | 819 |
| Incomplete HTML | 1024/2048/4096 | 11.8 / 23.2 / 70.0 | 13.7 / 20.3 / 55.4 | 0 |
| Ordinary | 1007/2033/4085 | 8.8 / 10.9 / 57.0 | 7.5 / 12.0 / 17.2 | 0 |

For setext, the deterministic event-work counts are more informative than one timing:

| Bytes | Edit batches | Unchanged-prefix event slots (baseline copies and re-appends; candidate keeps) | Original suffix slots |
|---:|---:|---:|---:|
| 1020 | 204 | 290904 | 1428 |
| 2045 | 409 | 1170149 | 2863 |
| 4095 | 819 | 4693689 | 5733 |

Doubling input approximately quadruples redundant prefix work while suffix work approximately doubles. Prefix lengths are not a count of all parser operations: the candidate still handles inserted events, sorts edits and performs the rest of parsing. It is useful for the setext case; the measurements cannot show meaningful improvement for shapes that never invoke nonempty edits. In particular, it is not a fix for nested image or emphasis complexity.

## Other hotspots (bounded CPU sampling and source audit)

Four additional fresh baseline children at ~4 KiB used an in-process Node inspector CPU profile (1 ms requested sample interval; no listener or file output). Main parsing timings differed from the table, as expected with profiling. Representative top self hit counts rather than percentages:

- Nested image (462 ms): event splice 138, label-end resolver 57, attention resolver 47, text resolve-all 45, GC 34. The installed core's label-end resolver resolves each media label, walks backwards, and repeatedly slices, resolves and reconstructs its already-tokenized contents. Nested labels revisit expanding event sequences. It uses the chunked splice helper, not EditMap.consume. This supports repeated copying/walking as the cause, not a precise asymptotic proof.
- Nested emphasis (152 ms): attention resolver 43, event splice 25, text resolve-all 20, resolve-all helper 14, GC 12. Attention searches backward for compatible openers and resolves/rebuilds the intervening events; nested groups repeatedly traverse resolved spans. Same-marker, modulo-three and opener/closer rules matter for correctness. Do not skip them with a raw delimiter limit.
- Setext (130 ms): GC 28, setext resolver 22, edit-map consume 14. Together with the instrumented prefix counts and candidate equality this identifies the avoidable work in #246/#249; it does not prove the remaining setext manipulation is linear.
- Incomplete HTML (66 ms): tokenizer main loop 15, state dispatcher 10, HTML-text instruction 10, instruction-close 6. Failed HTML instruction recognition traverses text before falling back; the samples and installed HTML-text implementation are consistent with repeated scanning of the remaining text. Further token-state accounting is needed for a complexity proof or safe patch.

Source touchpoints in the locally installed packages: micromark-core-commonmark 2.0.4 lib/label-end.js (resolveToLabelEnd), lib/attention.js (resolveAllAttention), lib/setext-underline.js and lib/html-text.js; micromark-util-edit-map 1.0.0 index.js (consume). These are investigation pointers, not a recommendation to patch forked parser code in ActiveMD.

## Correctness probe

A further local test parsed 20 x 20 pairs (each LF and CRLF, 800 comparisons total) with actual GFM/directive/math extensions. All candidate ASTs deep-equaled the baseline, including positions, text, node types and values. The small synthetic alphabet included setext and thematic breaks, independent and nested list/quote blocks, fenced code, emphasis/inline code, inline and reference links/images (including missing references), GFM tables/tasks/strikethrough, math, directives, inline HTML/character reference, blank lines, Cyrillic and emoji. This is a scoped differential test, not the complete upstream CommonMark/GFM suite or proof of universal correctness. An actual release integration needs upstream conformance and full ActiveMD parser/renderer/position and all host tests.

## Reproduce locally, with limits

The **existing** `scripts/bench-markdown-parse-678.mjs` already contains the fixture generators and bounded child-process harness. For the discriminating test above, the following one local child reproduces the baseline or candidate, with the same maximum 4 KiB input and external timeout. Execute from a checkout with the exact installed lockfile; choose MODE=base or MODE=candidate, change SHAPE among the listed shapes or SIZE among 1024/2048/4096. The timeout command is the GNU coreutils executable (on macOS where installed, gtimeout); do not run without an external deadline. Do not run against a deployed service, real documents, or larger sizes. The candidate method is a research-only equivalent of the small upstream change, not a copied dependency or production patch.

```bash
MODE=base SHAPE=setext SIZE=4096 timeout --signal=KILL 3.5s \
  node --max-old-space-size=256 --input-type=module <<'JS'
import {unified} from 'unified'
import remarkParse from 'remark-parse'
import {EditMap} from 'micromark-util-edit-map'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
const shapes = {
  nestedImage: n => '!['.repeat(n) + 'x' + '](b)'.repeat(n),
  nestedEmphasis: n => '*a '.repeat(n) + 'x' + ' a*'.repeat(n),
  nestedStrong: n => '**a '.repeat(n) + 'x' + ' a**'.repeat(n),
  setext: n => 'a\n==\n'.repeat(n),
  incompleteHtml: n => 'a <?'.repeat(n),
  ordinary: n => 'A plain sentence.\n\n'.repeat(n),
}
const {MODE, SHAPE, SIZE} = process.env
if (!['base', 'candidate'].includes(MODE) ||
    !Object.hasOwn(shapes, SHAPE) ||
    !['1024', '2048', '4096'].includes(SIZE)) throw Error('Invalid probe')
const f = shapes[SHAPE]
const input = f(Math.floor((Number(SIZE) - f(0).length) /
  (f(1).length - f(0).length)))
const processor = unified().use(remarkParse)
processor.parse('ordinary **warmup**')
const original = EditMap.prototype.consume
let batches = 0, prefix = 0, suffix = 0
function candidate(events) {
  this.map.sort((a, b) => a[0] - b[0])
  if (!this.map.length) return
  const pieces = []
  for (let i = this.map.length - 1; i >= 0; i--) {
    const [at, remove, add] = this.map[i]
    pieces.push(events.slice(at + remove), add)
    events.length = at
  }
  for (let i = pieces.length - 1; i >= 0; i--) {
    for (const event of pieces[i]) events.push(event)
  }
  this.map.length = 0
  this.index.clear()
}
EditMap.prototype.consume = function(events) {
  if (this.map.length) {
    batches++
    let first = Infinity
    for (const [at] of this.map) first = Math.min(first, at)
    prefix += first
    suffix += events.length - first
  }
  return (MODE === 'candidate' ? candidate : original).call(this, events)
}
const start = performance.now()
const tree = processor.parse(input)
const ms = performance.now() - start
console.log({shape: SHAPE, bytes: input.length, mode: MODE,
  ms, batches, prefix, suffix,
  ast: createHash('sha256').update(JSON.stringify(tree)).digest('hex')})
JS
```

## Recommendation and acceptance gate

1. **Keep independently cancellable rendering as the primary defense** (#702, Playground implementation #728). A successful setext optimization would not eliminate the other hot paths; retain input/result/concurrency limits and deadline behavior. No same-thread timer or pre-filter substitute.
2. Track the already open upstream #249 rather than creating a duplicate issue or immediately vendoring the unreleased patch. When a compatible version is released, test the exact resolved package graph in a fresh branch; compare setext and containers, known slow and ordinary Markdown, CommonMark/GFM spec and renderer syntax/position regressions, all actual hosts. Avoid negative regressions in text, links, references, nested markdown, directives, math, fenced code and GFM. Nonempty edit-map prefix operation count is a more stable target for upstream unit testing than wall-clock CI thresholds.
3. Leave nested inline and incomplete HTML algorithms as **separate** upstream research, not additional changes in this PR. A targeted solution likely needs changes to delimiter/event resolution or tokenizer failure bookkeeping and must preserve valid nesting, link/image restrictions, reference/escape semantics and exact positions. No justified safe replacement or patch for those algorithms was established. Further work should use existing public upstream's own test suites and bounded local differential profiling, not fuzzing a service.
4. No new dependency or source change in this report; no claimed package update, universal algorithmic complexity, public deployment or security guarantee. Upstream outreach requires separate maintainer approval.

The research environment had read-only filesystem access, so measurements use the available exact installed parser dependencies and in-memory code only. Full repository typecheck/test/build were not rerun: this is documentation only and requires the normal official CI and independent review before merge.
