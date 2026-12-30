import { withinPage, type InputValue } from '@vchernoy/calc';
import { readSnapshot, snapshot } from './snapshot';
import { ACTIVE_STYLES, activeStyle, mount, type ActiveStyle, type Mounted } from '@vchernoy/active-runtime';
import type { QuizManifest, RenderMessage } from '@vchernoy/remark-active';
import { createPlaygroundRenderer, renderFailureText, renderOptions } from './render';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { setupAIInstructions } from './ai-instructions';
import { enableAutoIndent } from './auto-indent';
import { enableSourcePosition, revealSourceOffset, sourceOffset } from './source-navigation';
import { enableSourceGutter } from './source-gutter';
import { copyOrShow } from './clipboard';
import { watchMathScroll } from './math-scroll';
import { defaultExample, EXAMPLES, findExample } from './examples';
import { showHome } from './home';
import { readerText } from './reader-text';
import { decodeShare, DocumentTooLarge, encodeDocument, MAX_DOCUMENT_BYTES, QuizTooLarge, shareLink, ValuesTooLarge } from './share';
import '@vchernoy/active-runtime/style.css';
import '@vchernoy/active-runtime/styles.css';
import './style.css';

// A named example (?example=id, or the /demo/ alias) never reads or replaces the regular Playground
// draft; its edits are tab-local. Only bundled examples resolve, so unknown names never become fetch
// paths. Earlier names (sample, api-rate-limit) keep working.
const params = new URLSearchParams(location.search);
const demoAlias = /\/demo\/(?:index\.html)?$/.test(location.pathname);
/** The named example this page shows, or undefined for the regular Playground (the draft). */
const named = findExample(params.get('example')) ?? (demoAlias ? findExample('api-rate-limit') : undefined);
const exampleId = named?.id;
const isDemo = named !== undefined;
const example = (named ?? defaultExample).text;
/** The Playground's own address, without the /demo/ alias, query or hash. */
const home = location.pathname.replace(/demo\/(?:index\.html)?$/, '');

const STORE_KEY = 'active-md.playground.source.v1';
const STYLE_KEY = 'active-md.playground.style.v1';
const LEGACY_SKETCH_KEY = 'active-md.playground.sketch.v1';
// Reader values (#203), one entry per document context: the draft and each named example.
const INPUTS_KEY = `active-md.playground.inputs.v1:${exampleId ?? 'draft'}`;
// Local JSON is measured in JS code units. The link transport has separate byte limits.
const MAX_LOCAL_CHARS = 500_000;
const MAX_LOCAL_INPUTS = 2000;
const locale = navigator.language || 'en-US';
// The page ships KaTeX's CSS and fonts (bundled, no network), so use its HTML output; MathML stays for screen readers.
const output = 'htmlAndMathml' as const;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const source = $<HTMLTextAreaElement>('source');
const updateSourcePosition = enableSourcePosition(source, $('source-position'));
const gutter = enableSourceGutter(source, $('source-editor'), $('source-decoration'), $<HTMLInputElement>('line-numbers'), $('gutter-note'));
const editPane = $('edit-pane');
const viewPane = $('view-pane');
const doc = $('doc');
const problems = $<HTMLUListElement>('problems');
const problemsTitle = $('problems-title');
const status = $('status');
const renderState = $('render-state');
const renderer = createPlaygroundRenderer();
const resetValues = $<HTMLButtonElement>('reset-values');
const shareAI = $<HTMLButtonElement>('share-ai');
let uiEpoch = 0;
let liveManifest: QuizManifest | undefined;
const editButton = $<HTMLButtonElement>('mode-edit');
const viewButton = $<HTMLButtonElement>('mode-view');
const highlightOption = $<HTMLInputElement>('highlight-code');
// A deliberate, tab-local opt-in for the author's own draft or bundled example.
// This is not a resource sandbox for unknown shared documents.
highlightOption.checked = false;
highlightOption.disabled = location.hash.startsWith('#doc=');
let stopHighlight: AbortController | undefined;

let live: Mounted | undefined;
let stopMathScroll: (() => void) | undefined;
let readerInputs: ReadonlyMap<string, InputValue> | undefined;
/** Quiz progress (#318) kept across Edit/View like reader values: the runtime's QuizState, or a shared link's (untrusted). */
let readerQuiz: unknown;
// A shared link's decoded snapshots are candidates until mount accepts them.
// A failed initial View must not turn the sender's unvalidated data into "my" values/answers.
let pendingSenderSnapshot = false;
let mode: 'edit' | 'view' = 'edit';

function say(text: string): void {
  status.textContent = text;
}

const aiFallback = $<HTMLDialogElement>('ai-fallback');
setupAIInstructions($('copy-ai'), aiFallback, say);
$('ai-close').addEventListener('click', () => aiFallback.close());
// Leaving a named example loses its tab-local edits, as with the Examples picker.
$('home-link').addEventListener('click', event => {
  if (isDemo && source.value !== example && !confirm('Leave this example? Your edits to it are not saved.')) event.preventDefault();
});

function save(): void {
  if (isDemo) return;
  try { localStorage.setItem(STORE_KEY, source.value); } catch { /* storage may be blocked; editing still works */ }
}

function stored(): string | null {
  try { return localStorage.getItem(STORE_KEY); } catch { return null; }
}

/**
 * The start page (#540) is for a visit that brings nothing with it: no example, shared document, saved draft or
 * saved reader values. ?home always shows it (except over a shared document); ?playground never does.
 */
function startsAtHome(): boolean {
  if (isDemo || location.hash.startsWith('#doc=')) return false;
  if (params.has('home')) return true;
  if (params.has('playground') || params.has('example') || stored() !== null) return false;
  try { return localStorage.getItem(INPUTS_KEY) === null; } catch { return true; }
}
const atHome = startsAtHome();

/** FNV-1a: saved reader values apply only to the exact source they were chosen for. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** Reader values saved in this browser for this context and exactly this source; malformed entries are dropped. */
function savedInputs(text: string): Map<string, InputValue> | undefined {
  if (!rememberInputs) return undefined;
  try {
    const raw = localStorage.getItem(INPUTS_KEY);
    if (!raw || raw.length > MAX_LOCAL_CHARS) return undefined;
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return undefined;
    const { source: print, inputs, state } = saved as { source?: unknown; inputs?: unknown; state?: unknown };
    if (print !== fingerprint(text) || !inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return undefined;
    const values = new Map<string, InputValue>();
    for (const [name, value] of Object.entries(inputs)) if (typeof value === 'number' && Number.isFinite(value)) values.set(name, value);
    if (values.size > MAX_LOCAL_INPUTS) return undefined;
    if (state !== undefined) {
      const restored = readSnapshot(state, MAX_LOCAL_INPUTS - values.size);
      if (!restored) return undefined;
      for (const [name, value] of restored.inputs) {
        if (values.has(name)) return undefined;
        values.set(name, value);
      }
    }
    return values.size ? values : undefined;
  } catch { return undefined; }
}

function saveInputs(text: string, values: ReadonlyMap<string, InputValue>): void {
  if (!rememberInputs) return;
  try {
    const raw = JSON.stringify({ source: fingerprint(text), ...snapshot(values) });
    if (raw.length <= MAX_LOCAL_CHARS) {
      localStorage.setItem(INPUTS_KEY, raw);
      return;
    }
  } catch { /* the browser may block storage */ }
  forgetInputs();
  say('Could not save these reader values for reload. You can still use them in this tab.');
}

/**
 * A shared link opens with authored defaults, or with the values its sender chose to include (#293),
 * even in a browser that saved values for the same text; it never overwrites those saved values.
 * Values are remembered again once the reader edits the text or loads an example.
 */
let rememberInputs = true;

function forgetInputs(): void {
  if (!rememberInputs) return; // A shared link never clears the values saved for the draft.
  try { localStorage.removeItem(INPUTS_KEY); } catch { /* storage may be blocked */ }
}

function showProblems(text: string, messages: RenderMessage[]): void {
  gutter.messages(text, messages);
  problems.replaceChildren(...messages.map(m => {
    const li = document.createElement('li');
    const offset = sourceOffset(text, m.line, m.column);
    const label = offset === undefined ? document.createElement('span') : document.createElement('button');
    label.className = m.severity;
    label.textContent = `${m.line ? `Line ${m.line}${m.column ? `:${m.column}` : ''} — ` : ''}${m.message}`;
    if (label instanceof HTMLButtonElement) {
      label.type = 'button';
      label.setAttribute('aria-label', `${m.severity === 'warning' ? 'Warning' : 'Error'}: ${label.textContent}`);
      label.addEventListener('click', () => {
        // A delayed click or keyboard activation must not jump into a newer revision.
        if (source.value === text && offset !== undefined) {
          revealSourceOffset(source, offset);
          updateSourcePosition();
        }
      });
    } else {
      const severity = document.createElement('span');
      severity.className = 'visually-hidden';
      severity.textContent = m.severity === 'warning' ? 'Warning: ' : 'Error: ';
      li.append(severity);
    }
    li.append(label);
    return li;
  }));
  problemsTitle.textContent = messages.length === 0 ? 'No problems' : messages.length === 1 ? '1 problem' : `${messages.length} problems`;
}

/** Include my quiz answers is offered only for documents with a quiz. */
const shareQuizLabel = $('share-quiz-label');
function offerQuiz(quiz: { groups: readonly unknown[] } | undefined): void {
  shareQuizLabel.hidden = !quiz?.groups.length;
}

function render(text: string, colorCode = false) {
  return renderer.render(text, renderOptions(locale, colorCode));
}

async function check(): Promise<void> {
  const text = source.value;
  const epoch = uiEpoch;
  problemsTitle.textContent = 'Checking…';
  problems.replaceChildren();
  gutter.clear();
  const result = await render(text);
  if (epoch !== uiEpoch || mode !== 'edit' || source.value !== text || result.kind === 'cancelled') return;
  if (result.kind === 'ok') {
    showProblems(text, result.payload.messages);
    offerQuiz(result.payload.quiz);
  } else {
    problemsTitle.textContent = renderFailureText(result.kind);
    offerQuiz(undefined);
  }
}

function stopView(preserve = true): void {
  stopHighlight?.abort();
  stopHighlight = undefined;
  stopMathScroll?.();
  stopMathScroll = undefined;
  if (live && preserve) { readerInputs = live.session.allInputValues(); readerQuiz = live.quizState(); }
  live?.destroy();
  live = undefined;
  liveManifest = undefined;
  doc.inert = true;
  resetValues.disabled = shareAI.disabled = true;
  if (!preserve) { readerInputs = undefined; readerQuiz = undefined; pendingSenderSnapshot = false; }
}

function previewStatus(message: string): void {
  // Leave the last completed page visible but noninteractive. It belongs to an
  // earlier snapshot, so never let it masquerade as the current source or values.
  renderState.textContent = message && doc.childNodes.length
    ? message + ' Showing the last completed preview (inactive).' : message;
}

async function showView(): Promise<void> {
  stopView();
  const epoch = ++uiEpoch;
  const text = source.value;
  const colorCode = highlightOption.checked && !highlightOption.disabled;
  previewStatus('Rendering…');
  const result = await render(text, colorCode);
  if (epoch !== uiEpoch || mode !== 'view' || source.value !== text || result.kind === 'cancelled') return;
  if (result.kind !== 'ok') {
    previewStatus(renderFailureText(result.kind));
    offerQuiz(undefined);
    return;
  }
  // The Worker returns sanitized HTML and the quiz manifest, never the internal Program.
  const { html, quiz } = result.payload;
  // Values from this tab win; otherwise use accepted values saved for this exact source.
  const initialInputs = readerInputs ?? savedInputs(text);
  const quizState = quiz && readerQuiz !== undefined ? { quizState: readerQuiz } : {};
  const staging = document.createElement('div');
  let mounted: Mounted;
  try {
    staging.innerHTML = html;
    mounted = mount(staging, { locale, output, ...(initialInputs ? { initialInputs } : {}), ...(quiz ? { quiz } : {}), ...quizState, loadKatex: async () => katex });
  } catch {
    previewStatus(renderFailureText('render-error'));
    offerQuiz(undefined);
    return;
  }
  doc.replaceChildren(...staging.childNodes);
  live = mounted;
  liveManifest = quiz;
  pendingSenderSnapshot = false;
  doc.inert = false;
  resetValues.disabled = shareAI.disabled = false;
  previewStatus('');
  offerQuiz(quiz);
  // Remember accepted reader values only; the source keeps authored defaults.
  mounted.session.subscribe(() => saveInputs(text, withoutSeeds(mounted.session.allInputValues(), quiz)));
  stopMathScroll = watchMathScroll(doc, $('math-scroll-hint'));
  // Neither the optional helper, style sheet nor grammar worker is loaded when
  // there is no eligible fence. Cancel even while the helper import is pending.
  if (colorCode && doc.querySelector('pre > code[data-active-highlight="python"]')) {
    const controller = stopHighlight = new AbortController();
    void import('./highlight').then(module => {
      if (!controller.signal.aborted) return module.highlightView(doc, controller.signal);
    }).catch(() => { /* unsupported CSP/offline/failed load: keep the literal code */ });
  }
}

async function setMode(next: 'edit' | 'view', focus = true): Promise<void> {
  clearTimeout(pendingCheck);
  uiEpoch++;
  mode = next;
  editButton.setAttribute('aria-pressed', String(next === 'edit'));
  viewButton.setAttribute('aria-pressed', String(next === 'view'));
  editPane.hidden = next !== 'edit';
  viewPane.hidden = next !== 'view';
  document.body.dataset.mode = next;
  resetValues.hidden = next !== 'view';
  shareAI.hidden = next !== 'view';
  if (next === 'view') {
    gutter.clear();
    await showView();
  } else {
    stopView();
    previewStatus('');
    updateSourcePosition();
    gutter.refresh();
    if (focus) source.focus();
    await check();
  }
}

let pendingCheck: number | undefined;
/** Bumped on every change to the text, so a share link made from an older text is discarded. */
let revision = 0;
/** Once the text changes, the address bar must not keep pointing at an older shared document. */
function dropShareHash(): void {
  // Consent belongs to the source the reader opted into sharing: values (#352) and quiz answers (#338).
  shareValues.checked = false;
  shareQuiz.checked = false;
  revision++;
  uiEpoch++;
  renderer.cancel();
  offerQuiz(undefined);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

enableAutoIndent(source, () => {
  updateSourcePosition();
  gutter.clear();
  stopView(false);
  rememberInputs = true;
  forgetInputs();
  dropShareHash();
  save();
  clearTimeout(pendingCheck);
  problems.replaceChildren();
  problemsTitle.textContent = 'Checking…';
  pendingCheck = window.setTimeout(() => { void check(); }, 250);
}, $<HTMLInputElement>('auto-indent'));

editButton.addEventListener('click', () => { void setMode('edit'); });
viewButton.addEventListener('click', () => { void setMode('view'); });
highlightOption.addEventListener('change', () => {
  if (mode === 'view') void showView();
});
document.addEventListener('keydown', e => {
  if (atHome) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    void setMode(mode === 'edit' ? 'view' : 'edit');
  }
});

// Restore only choices present in the controls. These preferences stay out of shared URLs.
for (const [id, attribute] of [['appearance', 'theme'], ['density', 'density']] as const) {
  const select = $<HTMLSelectElement>(id);
  const key = 'active-md.playground.' + id + '.v1';
  const apply = () => {
    const root = document.documentElement;
    if (select.selectedIndex === 0) delete root.dataset[attribute];
    else root.dataset[attribute] = select.value;
  };
  try {
    const saved = localStorage.getItem(key);
    if (saved && Array.from(select.options).some(option => option.value === saved)) select.value = saved;
  } catch { /* Use defaults when storage is blocked. */ }
  apply();
  select.addEventListener('change', () => {
    apply();
    try { localStorage.setItem(key, select.value); } catch { /* Session only. */ }
  });
}

// Optional document style (runtime styles.css): one attribute on the document's container, so it
// switches instantly and survives re-rendering. 0.12's Hand-drawn toggle becomes the "sketch" style.
const styleSelect = $<HTMLSelectElement>('doc-style');
for (const style of ACTIVE_STYLES) styleSelect.add(new Option(style.label, style.id));
function setStyle(style: ActiveStyle, remember = true): void {
  if (style === 'plain') delete doc.dataset.activeStyle;
  else doc.dataset.activeStyle = style;
  // Reuse the document palette for the toolbar, source pane and dialogs.
  if (style === 'plain') delete document.body.dataset.activeStyle;
  else document.body.dataset.activeStyle = style;
  styleSelect.value = style;
  if (remember) {
    try { localStorage.setItem(STYLE_KEY, style); } catch { /* storage may be blocked; the choice still applies */ }
  }
}
let savedStyle: ActiveStyle = 'plain';
try {
  savedStyle = activeStyle(localStorage.getItem(STYLE_KEY) ?? (localStorage.getItem(LEGACY_SKETCH_KEY) === 'on' ? 'sketch' : 'plain'));
} catch { /* default: plain */ }
setStyle(savedStyle, false);
styleSelect.addEventListener('change', () => setStyle(activeStyle(styleSelect.value)));

// Examples picker (#203): every file in examples/, labelled, ordered and grouped by examples/README.md. On the
// regular Playground the default example replaces the draft (after confirmation), as Example always
// did; any other example opens at its own ?example= address, so the draft is kept. Choosing the
// example already shown resets it to the authored text.
const picker = $<HTMLSelectElement>('examples');
// One <optgroup> per index heading: the browser draws each group's name as a separator.
for (const { id, label, group } of EXAMPLES) {
  let optgroup = picker.lastElementChild;
  if (!(optgroup instanceof HTMLOptGroupElement) || optgroup.label !== group) {
    optgroup = document.createElement('optgroup');
    (optgroup as HTMLOptGroupElement).label = group;
    picker.append(optgroup);
  }
  optgroup.append(new Option(label, id));
}
picker.value = '';
picker.addEventListener('change', () => {
  const chosen = findExample(picker.value);
  picker.value = '';
  if (!chosen) return;
  const { id, text } = chosen;
  const here = id === (exampleId ?? defaultExample.id);
  // In place, the text is replaced. Leaving a named example loses its tab-local edits; leaving the
  // regular Playground keeps the saved draft.
  const edited = source.value !== text && source.value.trim() !== '';
  if (here ? edited && !confirm('Replace your text with the example?')
    : isDemo && source.value !== example && !confirm('Open another example? Your edits to this one are not saved.')) return;
  if (!here) {
    location.assign(`${home}?example=${id}`);
    return;
  }
  stopView(false);
  rememberInputs = true;
  forgetInputs();
  source.value = text;
  highlightOption.disabled = false;
  dropShareHash();
  save();
  void setMode(mode, false);
  say('Example loaded.');
});

$('reset-values').addEventListener('click', () => {
  live?.resetInputs(); // also returns every quiz to Not started
  readerInputs = undefined;
  readerQuiz = undefined;
  forgetInputs();
  say('Reader values reset to authored defaults.');
});

type Seeded = { groups: readonly { seed?: string }[] } | undefined;
const seedNames = (quiz: Seeded) => new Set(quiz?.groups.flatMap(group => group.seed ?? []) ?? []);

/** Every visit draws its own quiz variant. Keep the reader snapshot separate. */
function withoutSeeds(values: ReadonlyMap<string, InputValue>, quiz: Seeded) {
  const seeds = seedNames(quiz);
  return new Map([...values].filter(([name]) => !seeds.has(name)));
}

function mountedInputs(): ReadonlyMap<string, InputValue> | undefined {
  return live ? withoutSeeds(live.session.allInputValues(), liveManifest) : undefined;
}

async function currentInputs(text: string, expectedRevision: number): Promise<ReadonlyMap<string, InputValue> | undefined> {
  if (pendingSenderSnapshot) return undefined;
  const before = mountedInputs();
  if (before) return before;
  // Sharing directly from Edit validates saved values with the same renderer
  // and control domains as View, without parsing Markdown on the UI thread.
  const result = await render(text, mode === 'view' && highlightOption.checked && !highlightOption.disabled);
  if (revision !== expectedRevision || source.value !== text || result.kind !== 'ok' || pendingSenderSnapshot) return undefined;
  const after = mountedInputs();
  if (after) return after;
  const { html, quiz } = result.payload;
  if (readerInputs) return withoutSeeds(readerInputs, quiz);
  const draft = document.createElement('template');
  draft.innerHTML = html;
  const initialInputs = savedInputs(text);
  const root = draft.content.querySelector<HTMLElement>('.active-doc');
  if (!root) return undefined;
  let preview: Mounted | undefined;
  try {
    preview = mount(root, { locale, output, ...(initialInputs ? { initialInputs } : {}), ...(quiz ? { quiz } : {}) });
    return withoutSeeds(preview.session.allInputValues(), quiz);
  } catch { return undefined; }
  finally { preview?.destroy(); }
}

// Share with your AI (#639): offered in View only, since it describes the page the reader sees. The text is ready before
// the first await, so Safari still counts the click as permission to use the clipboard.
const shareAIFallback = $<HTMLDialogElement>('share-ai-fallback');
$('share-ai-close').addEventListener('click', () => shareAIFallback.close());
$('share-ai').addEventListener('click', () => {
  if (!live) return;
  const quiz = liveManifest;
  const page = live;
  // It evaluates the formulas again, within one step limit (#661).
  const text = withinPage(undefined, () => readerText(doc, page, { locale, hidden: seedNames(quiz) }));
  if (text === undefined) say('This document has no inputs or live values to copy.');
  else void copyOrShow(text, shareAIFallback, () => say('Copied. Paste it into your AI chat.'));
});

/** Quiz progress to share: the live page's, else the one kept for the next View; none while every quiz is Not started. */
function currentQuiz(): unknown {
  if (pendingSenderSnapshot) return undefined;
  const state = live?.quizState() ?? readerQuiz;
  const groups = (state as { groups?: unknown } | undefined)?.groups;
  return Array.isArray(groups) && groups.some(group => (group as { status?: unknown }).status !== 'idle') ? state : undefined;
}

// Off on every visit (#293, #318): a reader's numbers and answers can be personal, so they travel only when asked.
const shareValues = $<HTMLInputElement>('share-values');
const shareQuiz = $<HTMLInputElement>('share-quiz');
shareValues.checked = false;
shareQuiz.checked = false;

$('share').addEventListener('click', async () => {
  try {
    const text = source.value;
    const selectedRevision = revision;
    const withValues = shareValues.checked;
    const withQuiz = shareQuiz.checked && !shareQuizLabel.hidden;
    if (pendingSenderSnapshot && (withValues || withQuiz)) {
      say('Open View successfully before including the sender’s values or quiz answers. Untick the sharing options to share the source only.');
      return;
    }
    const quiz = withQuiz ? currentQuiz() : undefined;
    const inputs = withValues ? await currentInputs(text, selectedRevision) : undefined;
    // Consent and the source must stay the same across the worker/encoding awaits.
    const stillCurrent = () => selectedRevision === revision && text === source.value &&
      withValues === shareValues.checked && withQuiz === (shareQuiz.checked && !shareQuizLabel.hidden);
    if (!stillCurrent()) {
      say('The text or sharing options changed while making the link; press Share link again.');
      return;
    }
    if (withValues && !inputs) {
      say('Could not render current values for this link. Try again, or untick Include my values to share the source.');
      return;
    }
    const hash = await shareLink(text, () => revision, value => encodeDocument(value, inputs, quiz));
    if (hash === undefined || !stillCurrent()) {
      say('The text or sharing options changed while making the link; press Share link again.');
      return;
    }
    // A link carries its document, so ?playground has nothing to add; a named example keeps its address.
    history.replaceState(null, '', location.pathname + (isDemo ? location.search : '') + hash);
    const url = location.href;
    const sentValues = hash.includes('&in=') || hash.includes('&s=');
    const sent = [sentValues && 'your current values', hash.includes('&quiz=') && 'your quiz questions and answers'].filter(Boolean);
    const what = [
      sent.length ? `It includes ${sent.join(' and ')}.`
        : !shareValues.checked && !withQuiz ? 'It opens with authored defaults; tick Include my values to send yours.'
        : 'It opens with authored defaults.',
      shareValues.checked && !sentValues ? 'There were no values to include.' : '',
      withQuiz && !hash.includes('&quiz=') ? 'No quiz was started, so there were no answers to include.' : '',
    ].filter(Boolean).join(' ');
    try {
      await navigator.clipboard.writeText(url);
      say(`Link copied (${url.length.toLocaleString(locale)} characters). ${what}`);
    } catch {
      say(`Link is in the address bar; copy it from there. ${what}`);
    }
  } catch (e) {
    say(e instanceof DocumentTooLarge
      ? `This document is too large for a link (${e.bytes.toLocaleString(locale)} bytes; the limit is ${MAX_DOCUMENT_BYTES.toLocaleString(locale)}).`
      : e instanceof ValuesTooLarge
        ? `This document has too many values to include in a link (${e.count.toLocaleString(locale)}); untick Include my values to share it with authored defaults.`
        : e instanceof QuizTooLarge
          ? 'Your quiz answers are too long to include in a link; untick Include my quiz answers to share the quiz fresh.'
        : 'This browser can\'t make share links.');
  }
});

async function start(): Promise<void> {
  // Show the saved document at once; a shared link (decoded asynchronously) replaces it below.
  const saved = isDemo ? null : stored();
  source.value = saved ?? example;
  const before = revision;
  let fromLink: string | undefined;
  let sharedInputs: Map<string, InputValue> | undefined;
  let damagedInputs = false;
  const skipped: string[] = [];
  let sharedQuiz: unknown;
  let damagedQuiz = false;
  let damagedLink = false;
  try {
    const shared = await decodeShare(location.hash);
    fromLink = shared?.text;
    sharedInputs = shared?.inputs;
    if (shared?.skippedInputs) skipped.push(...shared.skippedInputs);
    damagedInputs = shared?.damagedInputs === true;
    sharedQuiz = shared?.quiz;
    damagedQuiz = shared?.damagedQuiz === true;
  } catch {
    damagedLink = true;
    say(isDemo ? 'That share link is damaged; showing the demo example instead. Your regular Playground draft is kept.' : 'That share link is damaged; showing your last document instead.');
  }
  // If the reader typed or loaded the example meanwhile, their text wins (their edit already dropped the hash).
  if (revision !== before) return;
  highlightOption.disabled = fromLink !== undefined;
  if (fromLink !== undefined) {
    highlightOption.checked = false;
    stopView(false);
    rememberInputs = false;
    source.value = fromLink;
    // The runtime's initialInputs validation drops values that don't fit this document.
    readerInputs = sharedInputs;
    readerQuiz = sharedQuiz;
    pendingSenderSnapshot = sharedInputs !== undefined || sharedQuiz !== undefined;
  }
  // A shared link and a first visit (the example) open as a page, so newcomers see the
  // document working before its source; a document you saved in this browser opens for editing.
  // "Write your own" on the start page (?playground=edit) asks for the source.
  const writing = !isDemo && params.get('playground') === 'edit';
  const openingMode = fromLink !== undefined || (saved === null && !writing) ? 'view' : 'edit';
  await setMode(openingMode, false);
  if (revision !== before || mode !== openingMode) return;
  // The runtime drops quiz state that doesn't fit the document; then every quiz is still Not started.
  const quizRestored = sharedQuiz !== undefined && currentQuiz() !== undefined;
  if (sharedInputs && live) {
    const actual = live.session.allInputValues();
    for (const [name, value] of sharedInputs) {
      if (JSON.stringify(value) !== JSON.stringify(actual.get(name))) skipped.push(name);
    }
  }
  const names = skipped.slice(0, 5).map(name => name.slice(0, 48)).join(', ');
  const values = openingMode === 'view' && !live ? '' : (skipped.length ? ` Skipped or normalized the sender's values for ${names}${skipped.length > 5 ? '…' : ''}.`
    : sharedInputs?.size ? ' It opened with the sender\'s values; Reset values restores the authored defaults.'
    : damagedInputs ? ' Its values are damaged, so it shows the authored defaults.' : '')
    + (quizRestored ? ' It shows the sender\'s quiz questions and answers; Reset values starts the quizzes fresh.'
      : sharedQuiz !== undefined || damagedQuiz ? ' Its quiz answers could not be restored, so quizzes start fresh.' : '');
  if (writing && saved === null && fromLink === undefined && !damagedLink) {
    const hint = 'This is an example to start from. Change it, or delete it and write your own. Your text is saved in this browser.';
    say(hint);
    source.addEventListener('input', () => { if (status.textContent === hint) say(''); }, { once: true });
  } else if (isDemo && !damagedLink) say(`Demo edits stay in this tab. Your regular Playground draft is kept. Use Share link to keep a copy.${values}`);
  else if (fromLink !== undefined) say(`Opened a shared document. Editing it replaces the document saved in this browser.${values}`);
}

document.body.classList.remove('starting');
if (atHome) showHome({ address: home, hasDraft: stored() !== null, locale, aiFallback });
else void start();
