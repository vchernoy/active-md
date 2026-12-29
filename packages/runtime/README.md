# @vchernoy/active-runtime

Makes a document rendered by [`@vchernoy/remark-active`](../remark/README.md) live in the browser. Plain DOM, no framework.

```ts
import { renderActive } from '@vchernoy/remark-active';   // on the server, or in the browser
import { mount } from '@vchernoy/active-runtime';
import '@vchernoy/active-runtime/style.css'; // optional theme-neutral control/math layout

container.innerHTML = renderActive(markdown, { locale }).html;
const live = mount(container, { locale });   // later: live.destroy()
```

- Reads the calc program from `data-active-calc` on `.active-doc` and starts a session.
- `input[data-active-input]` and `select[data-active-input]` controls set inputs; several controls of one input stay in sync (the one being edited is never rewritten); values outside the input's range are rejected (`aria-invalid`, a `title` and the browser's validation message), and nothing changes.
- `[data-active-value]` views and `[data-active-tex]` formulas are redrawn only when a value they use changes. KaTeX is loaded on the first formula update (`loadKatex` to supply it yourself).
- Values the browser restored into controls (back/forward, autofill) are adopted on mount.
- Use the same `locale` (and math `output`) as the renderer so updated text matches the first render.

### Replace the document, and clean up

A preview renders new Markdown into the same container again and again. Destroy the old mount first, so its listeners
and observers don't pile up. Destroy it once more when the container goes away.

```ts
import { renderActive } from '@vchernoy/remark-active';
import { mount, type Mounted } from '@vchernoy/active-runtime';

export function preview(container: HTMLElement, locale = 'en-US') {
  let live: Mounted | undefined;
  const close = () => {
    live?.destroy();
    live = undefined;
    container.replaceChildren();
  };
  const show = (markdown: string) => {
    close();
    const { html, messages } = renderActive(markdown, { locale });
    container.innerHTML = html;           // sanitized
    live = mount(container, { locale });
    return messages;                      // positioned errors and warnings for the author
  };
  return { show, close };
}
```

Call `show(markdown)` for each edit and `close()` when the preview closes, for example in the cleanup of a React effect.
Readers' values start from the defaults each time. To keep them, read `live.session.allInputValues()` before
closing and pass the result as `initialInputs`, as in [Restoring reader inputs](#restoring-reader-inputs-050).

The optional stylesheet is scoped to `.active-doc`, sizes number/range controls, marks invalid inputs with the current text color, and honors KaTeX MathML column alignment. A number box is `--active-input-ch` characters wide (plus room for its arrows). `mount` sizes each number box and formatted `:edit{format=…}` box itself and sets `--active-input-ch` inline on the element: a box with both bounds takes the length of its longest bound or starting value plus one (3–12 characters; 3–14 for a formatted box, counted as shown, with separators); a box without both bounds takes 8, or more when the starting value needs it (up to 12, or 14 formatted). The stylesheet's default `8` applies only before `mount`. Because the value is inline, setting `--active-input-ch` on an ancestor has no effect; to size a box, override it on the element with `!important` (`.my-doc input[data-active-input="price"] { --active-input-ch: 10 !important; }` sizes every box of the input `price`), or set its `width` with a more specific selector than `.active-doc .active-input input[type="number"]`. Load this stylesheet with the renderer in lazy integrations; importing the runtime JavaScript does not load CSS automatically. It adds no fonts, requests or theme palette.

### Rendering untrusted Markdown in a Worker (0.43.0, #702)

`renderActive` is synchronous, and some short inputs take the Markdown parser seconds or minutes
([DESIGN §4.10](../../docs/DESIGN.md#410-limits)). A browser host that renders text it doesn't control can
opt in to rendering in a Worker that it can terminate. Your Worker entry is two lines (`serveRender` is that subpath's only export):

```js
// render-worker.js — a dedicated module Worker entry point, not imported into the page
import { serveRender } from '@vchernoy/active-runtime/render/worker';
serveRender(self);
```

```js
import { createRenderClient } from '@vchernoy/active-runtime/render';
import { mount } from '@vchernoy/active-runtime';

const renderer = createRenderClient({
  createWorker: () => new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' }),
});
let live;

async function show(container, markdown) {
  const result = await renderer.render(markdown, { locale: 'en-US' }); // the options of renderActive
  if (result.kind === 'cancelled') return;        // a newer call owns the preview
  if (result.kind !== 'ok') return result.kind;   // keep the last preview and say why
  const { html, messages } = result.payload;      // add `quizManifest: true` to get `quiz` for mount
  live?.destroy();
  container.innerHTML = html;
  live = mount(container, { locale: 'en-US' });
  return messages;
}
// On unmount: renderer.close(); live?.destroy();
```

`import.meta.url` with `new URL(…)` is how Vite, webpack and Turbopack find a Worker entry and emit it from your site.

**No bundler settings.** `./render/worker` is published as one self-contained file with its dependencies inside
(about 940 KB minified, 290 KB gzipped), so your bundler only has to emit it. Your page does not load it until the first
render. The licenses of the bundled code are in `@vchernoy/active-runtime/render/worker-notices.txt`; publish that file
with your site; it includes ActiveMD’s own MIT notice as well as the third-party notices. The Worker carries its own
copy of the renderer, Calc and their bundled dependencies, including KaTeX, micromark and hast-util-sanitize. Host
dependency overrides cannot patch those embedded copies, and dependency scanners that inspect only your host’s
installed package graph may not report them. Upgrade this package to get fixes to the bundled code.

A Content-Security-Policy must allow your own Worker (`worker-src 'self'`); check the built site under it.

CI builds consumers of the compiled public exports with Vite's defaults and Next 16.5.3 in both Turbopack and
webpack modes, then renders through the generated same-origin Worker in Chromium and Firefox under
`worker-src 'self'`. The Next fixture uses static export and a CPU budget, with no resolver aliases, loader
rules or extra Worker conditions. These checks cover the tested versions, not every host configuration.

**Diagnostics-only replies (unreleased, #750).** A host needing messages and quiz metadata can call
`renderer.render(markdown, options, { diagnosticsOnly: true })`. An `ok` reply keeps the same payload shape,
with `html: ''`, all messages, and `quiz` when requested and valid. Full rendering remains the default;
results and pending requests are keyed separately by mode.

The Worker still calls `renderActive`: it builds and sanitizes the full HTML internally before discarding it.
This mode avoids counting/JSON-serializing the HTML in the reply bound and cloning it to the page; it does not
reduce the renderer's HTML construction cost or provide a memory ceiling. Source limits, message count,
remaining reply bytes (including quiz metadata), startup/render deadlines and cancellation still apply.
A host must not replace its preview DOM with the empty HTML from this mode. This API is not in published 0.43.0.

**Outcomes.** `render` never throws or rejects and never renders on the page's thread:

| `kind` | Meaning |
| --- | --- |
| `ok` | `payload`: sanitized `html`, `messages`, and `quiz` if you asked for it |
| `cancelled` | a different request, `cancel()` or `close()` took over |
| `source-size` / `result-size` | over a bound below |
| `timeout` | the render passed its deadline; the Worker was terminated |
| `unavailable` | no Worker: it failed to load, crashed, or the options can't be sent to it |
| `render-error` | the renderer threw, or `markdown` wasn't a string; no details, since they can contain the source |

**Bounds** (`RENDER_WORKER_LIMITS`, each can be set in `createRenderClient`): `maxSourceBytes` 262,144 UTF-8 bytes,
`maxResultBytes` 8 MiB and `maxMessages` 2,000 for the serialized reply, `startupMs` 10,000, `deadlineMs` 3,500.

**What it does not do.** `renderActive` sanitizes inside the Worker, so `html` is what you would get on the page's
thread; insert it unchanged, and don't take HTML from a Worker you didn't write. Only Markdown rendering moves:
`mount` still parses and evaluates Calc and builds the DOM on the page's thread, under Calc's limits. It is not a
memory ceiling or a sandbox. It does not cover server rendering: a server needs its own deadline, for example
with `node:worker_threads`, and concurrency limits.

### Optional static Python coloring (0.40.0, #698)

The synchronous renderer and `mount()` do **not** load a highlighter or execute code.
For a trusted author's document, render with `highlightCode: true` and use the optional
`@vchernoy/active-runtime/highlight` subpath only when the resulting DOM contains a marked
ordinary Python/py fence. Other fences, metadata (e.g. `python active`), and unsupported
or oversized code remain plain. Do not enable this for arbitrary shared links: the isolated
worker has workload/response limits and a deadline, but browsers provide no hard worker heap
ceiling and regex work can allocate before token validation.

Example with a bundler that emits local module Worker assets. The worker entry is authored
and chosen by the host, never a path selected by the document:

```js
// python-worker.js — a dedicated Worker entry point, not imported into the page
import { pythonHighlightReply } from '@vchernoy/active-runtime/highlight/worker';
self.onmessage = ({ data }) => {
  const reply = pythonHighlightReply(data);
  if (reply) self.postMessage(reply);
};
```

```ts
// In the browser, after installing the sanitized author document.
// Abort on every revision (also on hiding/unmounting), including while imports load.
let coloring: AbortController | undefined;
function enhanceAuthorDocument(container: HTMLElement) {
  coloring?.abort();
  if (!container.querySelector('pre > code[data-active-highlight="python"]')) return;
  const current = coloring = new AbortController();
  void Promise.all([
    import('@vchernoy/active-runtime/highlight'),
    import('@vchernoy/active-runtime/highlight.css'),
  ]).then(([{ highlightCode }]) => {
    if (!current.signal.aborted) return highlightCode(container, {
      signal: current.signal,
      createWorker: () => new Worker(new URL('./python-worker.js', import.meta.url), { type: 'module' }),
    });
  }).catch(() => { /* no Worker/import/offline support: code stays plain */ });
}
function closeAuthorDocument() { coloring?.abort(); /* destroy the live mount too */ }
```

Use a container with the renderer's `.active-doc` wrapper for the palette. The optional CSS
has light/dark and notebook/chalkboard colors (also works with `data-theme` overrides);
hosts with a different background can override its `--active-code-*` variables.
The same sanitized code text, whitespace, native selection and accessibility semantics stay
in the DOM. Only fixed-role spans with text nodes are inserted; an ongoing selection, changed
code node, replaced revision, malformed message or declined/failed task remains plain.
One worker and one outstanding request per document, even when a new enhancement supersedes
the old one. Terminate the worker after completion, cancellation or timeout.

- Max 2,048 UTF-8 bytes including the rendered newline, 192 UTF-16 units per line, 80
  newline-separated lines, eight candidates / 8,192 bytes in source order. Both renderer and
  worker/client check their own limits. Empty or all-whitespace fences are skipped.
- Token output validates exact text, an allowlist of nine roles, up to 512 traversed
  nodes / segments and worker tree depth 24. No HTML, URLs or inline style from the worker.
- 350 ms per block, including asynchronous worker startup, and 1,200 ms aggregate worker-stage
  deadline from host timers. Tab scheduling and the ordinary Markdown parser can increase
  elapsed time; this is not a real-time CPU, heap or process isolation guarantee.
- No arbitrary grammar path, additional network calls from source, interpolation or execution.
  The fixed Python grammar is bundled in the local worker; do not weaken the host CSP to
  accommodate this enhancement. The worker code itself is trusted dependency code, not a
  sandbox providing a general network/storage boundary against scripts.
- SSR / hydration stay plain: only run the enhancement after hydration in a host-owned
  subtree that will not be rewritten by a framework without cancellation. Existing export
  paths do not call it. A host can serialize already-colored **static** HTML with the
  optional CSS and notices, without including any worker; otherwise export plain code.
  Actual Course Platform / TypeBridge integration and interactive single-HTML export remain
  separate review/testing gates.
- Lowlight (MIT), highlight.js (BSD-3-Clause) and transitive notices are included in
  `highlight-notices.txt` in this package. Include the notices when redistributing the worker.
  The Playground emits and links them.

For long, trusted documents (#717, 0.41.0), a host may explicitly pair renderer
`highlightCode: 'viewport'` with runtime `mode: 'viewport'` in the options above.
The renderer and client independently cap discovery at 256 marked candidates / 128 KiB.
The runtime requires the host's lifetime AbortSignal and a working IntersectionObserver;
without either, or within the original small-document budget, it uses the bounded eager
pass above. Otherwise, near-viewport blocks (150 px margin) are scheduled in bursts after
a 120 ms quiet period. At most one worker and request are outstanding; each burst retains
the original 8-block / 8 KiB / 1,200 ms limits. Before sending source, a long-view
burst uses a source-free readiness control exchange (ID 0, handled by the same
`pythonHighlightReply` worker entry) capped externally at 600 ms within that burst.
Each actual source request keeps its 350 ms deadline. Startup spends active burst
and revision time, not a source attempt; missing readiness ends the enhancement.
Across one mounted document revision,
at most 128 attempted blocks, 64 KiB of attempted text, 32 worker bursts, 6 seconds of
active worker-stage elapsed time, and 8,192 inserted DOM nodes are allowed. Existing
per-block input/output limits still apply. Timeouts or worker failures end the revision.
A block that leaves the observer margin while in flight, or a tab hidden during work,
cancels the worker; later activity can schedule different unattempted blocks. No block is
retried, even if canceled or selected; no colors are evicted (preserving selection/copy).
When any budget is exhausted, further blocks remain plain. This is bounded demand-driven
coverage, not a guarantee that every fence will be colored. The returned promise can
remain pending while observing a long document; abort it on document replacement,
hide/unmount, or before a new enhancement. A fresh enhancement is for a fresh mounted
document, not recurring retries on the same DOM. No additional grammar or external
network, process or heap isolation is provided.

The current Playground uses viewport mode with a tab-local author **Highlight Python** checkbox (off by
default and disabled for a document opened from a shared link), the fixed module Worker
factory and cancellation above. No interpreter or reactive code block behavior is added.

### Optional document styles

```ts
import '@vchernoy/active-runtime/style.css';
import '@vchernoy/active-runtime/styles.css';
import { ACTIVE_STYLES, activeStyle } from '@vchernoy/active-runtime';

// Build a picker from ACTIVE_STYLES ({ id, label }), then:
container.dataset.activeStyle = activeStyle(choice); // 'plain' | 'sketch' | 'brutal' | 'notebook' | 'chalkboard'
```

`styles.css` restyles inputs, dropdowns, radios, checkboxes, sliders, the quiz Check button, questions and callouts under an ancestor with `data-active-style`:

| id | Look |
| --- | --- |
| `sketch` | Hand-drawn, uneven outlines (the 0.12 class `active-sketch` is an alias) |
| `brutal` | Neo-brutalism: thick outlines, hard shadows, a bright accent |
| `notebook` | Lined paper with blue ink; answers are written on the line |
| `chalkboard` | Chalk on a dark green board |

Change or remove the attribute at any time; `plain` and unknown values render the plain look, so hosts may store the id as is (`activeStyle()` normalizes it). It is CSS only: controls stay native, so keyboard, focus and assistive technology work as without it. Sketch and brutal follow the text color in light and dark themes; notebook and chalkboard set their own paper and text colors (and the callout palette that suits them). Under forced colors, radios, checkboxes and sliders fall back to native drawing; tilts are off under `prefers-reduced-motion`. No fonts or requests: font stacks only name fonts already on the device. Customize with `--active-style-ink`, `--active-style-paper`, `--active-style-accent` and `--active-style-font`. `sketch.css` (0.12) still works and now loads every style.

## Inspecting authored defaults and candidate inputs (unreleased, #746)

```ts
import { inspectInputs } from '@vchernoy/active-runtime';

const { defaults, values, accepted } = inspectInputs(container, {
  locale: 'en-US',
  initialInputs: savedInputs, // omit to read authored defaults
});
```

`root` may be `.active-doc` or contain it. Match the renderer's `locale` and optional
`limits`. `defaults` and `values` are readonly maps of all declared numeric, text, array
and record inputs, including inputs without a control. `values` applies compatible
candidate entries using the same model and rendered-control validation as `mount`.
Rejected entries keep their authored defaults; other valid entries can still apply.

Without `initialInputs`, `accepted` is true. With it, `accepted` is true only for a
complete snapshot with exactly the declared keys and an exact accepted value for every
entry. Missing/extra keys, rejected values or selection normalization (such as reordering
a checkbox array) make it false. Structured comparisons use guarded own data descriptors;
they do not invoke host getters or proxy get traps. Inaccessible descriptors make the
comparison fail. This lets a host distinguish an unchanged snapshot from a partial repair.

Inspection does not change the DOM, assign radio names, attach listeners, adopt browser
control values, evaluate views or load KaTeX. It still parses Calc and validates inputs
under the supplied limits. It does not initialize quiz attempts or inspect quiz state.
A root without `.active-doc` throws the same missing-document error as `mount`.

## Restoring reader inputs (0.5.0)

Pass `initialInputs: new Map([['x', 5]])` to `mount`. The runtime iterates declared
inputs (including model-only inputs), accepts finite numeric values through the model
validator, and also checks every authored control's min/max bounds. Unknown names,
definitions, invalid values and out-of-range entries are skipped individually. Accepted
values are installed before the first runtime refresh, with no host subscription events
for the initial batch. Source and authored defaults are unchanged.

Accepted entries win over browser-restored/autofilled controls, even when equal to the
authored default. Skipped entries retain normal browser restoration behavior. Slider
steps keep their existing nearest-position behavior; the model/readout retains the
accepted number. Public session setters now synchronize peer controls as well as views;
the control actively being edited is not rewritten under the cursor. Model setters still
validate model ranges; hosts restoring state should use `initialInputs` to additionally
validate all authored control bounds.

The `session.setMany(changes, validate?)` API (0.41.0, #703) performs one typed atomic host
edit. Mounted sessions check their existing widget choice domains and protected quiz seeds
against canonical staged values before any edit commits; a rejection updates neither
controls nor views. It uses the usual change notification, does not fire widget `apply`
actions, and joins an enclosing batch without flushing it. See the [Calc transaction
contract](../calc/README.md#atomic-host-input-edits-0410).

For asynchronous restore, keep the rendered container hidden/staged, load saved values,
call `mount(container, { initialInputs })`, then `await live.settled()` before revealing
it so math and conditional visibility agree. Subscribe for persistence only after mount
and restoration settle. The runtime stores no inputs and schedules no startup events;
this API does not introduce quizzes, event initializers, or a persistence layer.

`live.resetInputs()` returns every input to its authored default as one model reset,
synchronizes controls and clears unfinished invalid control text even when the model
already equals defaults. It also returns every quiz group to Not started (#301). Await
`live.settled()` for math updates. Reset does nothing after `destroy()`. Hosts own storage deletion/reset policy and lifecycle cancellation.

## Quiz metadata inspection (0.6.0)

`inspectQuizManifest(value)` validates unknown object data against the bounded v1
compiler metadata schema and copies only known fields into an independent manifest.
It returns `{ kind: 'valid', manifest }` or an invalid `reason` (`malformed`, `version`,
`too-large`). Empty documents are valid; malformed/oversized groups and ambiguous
identities are rejected atomically. It does not parse JSON, compile expressions,
prove source/session compatibility, sanitize label Markdown into HTML, mount quizzes,
initialize seeds or persist answers. Existing `mount()` behavior is unchanged.

`compileQuizManifest(value, session)` prepares inspected quiz metadata against a trusted
calc session, returning `kind: 'compiled'` with independent `manifest`, group-ID
`conditions` and numeric-question-ID `answers` maps, or an all-or-nothing invalid result.
It checks declared seed inputs and expression diagnostics without evaluating answers,
changing inputs or mounting controls. Expressions stay bound to the supplied session.
This helper does not prove source/DOM provenance or enable quiz attempts.

`checkQuizGroup(prepared, groupId, responses)` checks one prepared visible group using
host-parsed numeric responses or choice-ID arrays. It returns `hidden`, `invalid`, or
`checked` with detached weighted result rows. It applies current session conditions and
expected answers without changing inputs or enabling quiz UI. This self-check
helper does not manage attempts, Retake, persistence or authoritative grading.

## Quizzes: Start, Check, Retake (#48, #301)

Render with `renderActive(source, { quizManifest: true })` and pass the returned `quiz` to
`mount(root, { quiz })`. Each `::quiz-submit` group gets one button that moves through three states:

| State | Button | The reader sees |
|---|---|---|
| Not started | **Start** | The group's questions are hidden. Where the group begins, a line says it is a quiz (`Quiz · 4 questions`), followed by the Start button. |
| Started | **Check** | The questions, with open fields. The button is back where the author put `::quiz-submit`, and focus moves to the first field. |
| Checked | **Retake** | Per-question feedback and the score; fields are locked. Retake starts again with empty fields and focuses the first one. |

**Snapshot.** At Start (and Retake) the group takes a snapshot of every input it reads: the inputs read by
the bindings and math inside its questions, its answer expressions and its enclosing `when` conditions,
directly or through definitions. A group bound to `seed=name` draws `name` into the snapshot, within the
input's declared range (on Retake, a value other than the last one when the range allows); pass
`quizSeedSource` for reproducible draws. The group's questions are bound to their own calc session that
holds the snapshot, and Check grades against it, so the questions, the expected answers and the feedback
always agree, whatever the reader, another tab or the host does to the document's inputs afterwards. The seed
is never written to the document session (its authored default stays there, and `initialInputs` cannot set
it). When a document input the group reads differs from its snapshot, a note says: "This quiz uses the values
from when you started. Retake to use the new ones." A group that reads no inputs has an empty snapshot and the
same flow. Seeded groups show choice options in an order derived from the snapshot's seed; grading is by choice
identity.

`resetInputs()` also returns every group to Not started: answers, feedback and snapshot are dropped and the
questions are hidden again. Without the manifest, or with one that does not fit the HTML, the groups stay
inert and keep the server HTML, as before. The HTML carries only identities; answers stay in the manifest.

Labels: the `::quiz-submit[Check]` text is the Check label; Start and Retake default to "Start" and "Retake",
and the remark attributes `start="…"` and `retake="…"` override them.

### Quiz state: save, restore, share (#301)

```ts
const live = mount(root, {
  quiz: rendered.quiz,
  quizState: saved,                         // optional: from an earlier quizState() / onQuizState
  onQuizState(state) { saveSoon(state); },  // after Start, an answer, Check, Retake and Reset
});
const state: QuizState = live.quizState();
```

`QuizState` is `{ version: 1, groups }`, one entry per mounted group:

- `group`: the group id; `fingerprint`: a hash of everything the attempt depends on (the manifest group
  with its answers, choices and conditions, each question's text and binding expressions, the inputs it reads,
  and the document's calc source, without source positions), so state from an edited document is dropped instead of misapplied;
- `status`: `'idle'`, `'started'` or `'checked'`;
- `inputs`: the snapshot as `[name, value][]`, seed included (empty while idle);
- `responses`: per question, `{ questionId, type: 'number', text }` with the raw text the reader typed (an
  unfinished entry such as `1.` survives) or `{ questionId, type, choices }` with the chosen choice ids.

The state holds no answer key in readable form. The fingerprint hashes it, which reveals nothing new: restoring
needs the manifest (or the document source), which already contains it. `onQuizState` is
synchronous; debounce your own saving. It is not called on mount or restore, nor for a Check that is refused
(text that is not a number). Restoring is per group and untrusted: an entry whose fingerprint does not match,
whose snapshot does not name exactly the group's inputs (with values the inputs accept and a seed in range),
or whose responses don't fit the questions is ignored and that group starts Not started. Restoring a
`checked` group recomputes its feedback from the snapshot and responses without calling `onQuizAttempt`.

### Completed-attempt notification (0.9.0)

```ts
const rendered = renderActive(markdown, { quizManifest: true });
root.innerHTML = rendered.html;
const live = mount(root, {
  quiz: rendered.quiz,
  onQuizAttempt(attempt) {
    // Your own opt-in handling; the runtime performs no storage or network work.
    showCompletedScore(attempt.groupId, attempt.earned, attempt.max);
  },
});
```

`onQuizAttempt` is synchronous and runs once after each successful Check, after feedback,
control freezing and the Retake state are installed. Initialization, Start, invalid/hidden checks,
Retake (successful or failed), restoring a checked group and destroy emit nothing. A later successful
Check after Retake produces a new attempt. Synchronous callback exceptions are contained so checking still works;
hosts must handle failures of their own asynchronous work.

The exported `CompletedQuizAttempt` is a detached, deeply frozen JSON-compatible object:
`version: 1`, `manifestVersion: 1`, `groupId`, `seed` (null or `{ input, value }`), `inputs`
(the group's snapshot as `[name, value][]`, seed included; added in #301), `responses`, `earned`, `max`,
and `results`. Responses carry question identity/type plus a
finite numeric `value` (null when unanswered) or an array of selected choice identities
(empty when unanswered). Result rows carry `questionId`, `correct`, `points`, and `earned`.
No raw input text, expected answer/expression, tolerance, label, source or DOM enters it.
Later calc changes, DOM edits, Retake and other groups cannot mutate an earlier attempt.

This is client-side self-check output, not authoritative grading. Schema versions and positional
identities describe the data; they do not prove source compatibility or provide a restore token.
For saving and restoring what the reader sees, use the quiz state above; the runtime itself stores
nothing. Hosts decide consent, compatibility, identifiers and storage themselves.


## Numeric choice controls (0.6.0)

Readable edit/slider controls use the same runtime paths as legacy number/range
controls. Selects use native change events and share the same numeric binding and
reset API. The mounted session rejects values absent from its select option domains,
including public setters and numeric peer edits. Initial restored values must fit
all controls; a removed option retains the authored default. Pure calc sessions do
not acquire widget domains. Source/defaults are never rewritten. Group/option labels
are visible, unlike edit/slider bracket names. Optional CSS bounds long dropdowns
and wraps group labels. Checkbox controls for calc inputs are not provided by these APIs;
quizzes are described above.

Radio groups use native names scoped per mounted group. They share numeric option
validation, peer synchronization and reset behavior with selects.
