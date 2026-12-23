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
