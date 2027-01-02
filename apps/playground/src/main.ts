// The Playground's page: makes its parts and says what happens when the reader does something.
import 'katex/dist/katex.min.css';
import '@vchernoy/active-runtime/style.css';
import '@vchernoy/active-runtime/styles.css';
import './style.css';
import { setupAIInstructions } from './ai-instructions';
import { rememberDocumentStyle, rememberRootChoice } from './appearance';
import { enableAutoIndent } from './auto-indent';
import { createChanges } from './changes';
import { createDraft } from './draft';
import { enableExamplePicker } from './example-picker';
import { createHighlightOption } from './highlight-option';
import { showHome } from './home';
import { createModeSwitch, isModeShortcut, type Mode } from './mode-switch';
import { openDocument } from './opening';
import { dropShareLink, readAddress, showShareLink } from './page-address';
import { createProblemList } from './problem-list';
import { createReaderProgress } from './reader-progress';
import { createPlaygroundRenderer, renderOptions, type Render } from './render';
import { createSavedInputs } from './saved-inputs';
import type { SharedDocument } from './share';
import { shareDocument } from './share-document';
import { createShareOptions } from './share-options';
import { shareWithAI } from './share-with-ai';
import { createShareableState } from './shareable-state';
import { createSourceCheck } from './source-check';
import { enableSourceGutter } from './source-gutter';
import { enableSourcePosition } from './source-navigation';
import { createStatusLine } from './status-line';
import { createViewPane } from './view-pane';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const locale = navigator.language || 'en-US';
const address = readAddress(location);
const source = $<HTMLTextAreaElement>('source');
const doc = $('doc');
const status = createStatusLine($('status'));
const { say } = status;

// What is kept between visits
const draft = createDraft(address.named);
const savedInputs = createSavedInputs(address.named ? address.example.id : 'draft', say);

// What a late answer is checked against
/** Changes of the text: a share link made from an older one is discarded. */
const edits = createChanges();
/** Changes of what the page shows: another text, another mode, another View. */
const turns = createChanges();

const renderer = createPlaygroundRenderer();
const render: Render = (text, colorCode = false) => renderer.render(text, renderOptions(locale, colorCode));

// Edit
const updateSourcePosition = enableSourcePosition(source, $('source-position'));
const gutter = enableSourceGutter(source, $('source-editor'), $('source-decoration'), $<HTMLInputElement>('line-numbers'), $('gutter-note'));
const problems = createProblemList({ source, title: $('problems-title'), list: $('problems'), gutter, jumped: updateSourcePosition });
const shareOptions = createShareOptions($<HTMLInputElement>('share-values'), $<HTMLInputElement>('share-quiz'), $('share-quiz-label'));
/** They need a page that works, so only View has them. */
const pageButtons = [$<HTMLButtonElement>('reset-values'), $<HTMLButtonElement>('share-ai')];
const modes = createModeSwitch({
  buttons: { edit: $('mode-edit'), view: $('mode-view') },
  panes: { edit: $('edit-pane'), view: $('view-pane') },
  viewOnly: pageButtons,
});
const check = createSourceCheck({ source, editing: () => modes.mode() === 'edit', turns, render, problems, options: shareOptions });

// View
const highlight = createHighlightOption($<HTMLInputElement>('highlight-code'), !address.shared);
const progress = createReaderProgress();
const view = createViewPane({
  source, doc, state: $('render-state'), mathHint: $('math-scroll-hint'), pageButtons,
  locale, turns, render, highlight, progress, savedInputs, options: shareOptions,
});
const shareable = createShareableState({
  page: view.page, progress, savedInputs, locale,
  render: text => render(text, modes.mode() === 'view' && highlight.wanted()), // what View asked for is not rendered again
});

async function setMode(next: Mode, focus = true): Promise<void> {
  check.cancel();
  turns.add();
  modes.show(next);
  if (next === 'view') {
    gutter.clear();
    await view.show();
  } else {
    view.leave();
    updateSourcePosition();
    gutter.refresh();
    if (focus) source.focus();
    await check.now();
  }
}

/** The editor has another text by now: nothing of the old one may count for it, and the draft is what the editor holds. */
function textChanged(): void {
  view.discard();
  savedInputs.restart();
  shareOptions.withdraw();
  shareOptions.offerQuiz(undefined);
  edits.add();
  turns.add();
  renderer.cancel();
  dropShareLink();
  draft.save(source.value);
}

/** Replaces the text with that of the example this page shows. */
function replaceText(text: string): void {
  source.value = text;
  highlight.allow(true);
  textChanged();
  void setMode(modes.mode(), false);
  say('Example loaded.');
}

/**
 * A shared document takes the place of the text in the editor, and nothing of it is saved until the reader edits it.
 * `openDocument` chooses the mode right after this, which ends what was running for the old text.
 */
function takeLink(link: SharedDocument | undefined): void {
  highlight.allow(link === undefined);
  if (!link) return;
  view.discard();
  savedInputs.pause();
  source.value = link.text;
  // The runtime's initialInputs validation drops values that don't fit this document.
  progress.takeFromLink(link.inputs, link.quiz);
}

/** Leaving a named example loses its tab-local edits, so this asks first. */
const mayLeave = (question: string) => !address.named || source.value === address.example.text || confirm(question);

const aiFallback = $<HTMLDialogElement>('ai-fallback');
setupAIInstructions($('copy-ai'), aiFallback, say);
$('ai-close').addEventListener('click', () => aiFallback.close());
$('home-link').addEventListener('click', event => {
  if (!mayLeave('Leave this example? Your edits to it are not saved.')) event.preventDefault();
});

/** The start page (#540) is for a visit that brings nothing with it, a saved draft or saved reader values included. */
const atHome = address.startPage === 'always'
  || (address.startPage === 'on a first visit' && draft.read() === null && !savedInputs.exist());

enableAutoIndent(source, () => {
  updateSourcePosition();
  textChanged();
  check.soon();
}, $<HTMLInputElement>('auto-indent'));

$('mode-edit').addEventListener('click', () => { void setMode('edit'); });
$('mode-view').addEventListener('click', () => { void setMode('view'); });
$('highlight-code').addEventListener('change', () => {
  if (modes.mode() === 'view') void view.show();
});
document.addEventListener('keydown', e => {
  if (atHome || !isModeShortcut(e)) return;
  e.preventDefault();
  void setMode(modes.mode() === 'edit' ? 'view' : 'edit');
});

rememberRootChoice($<HTMLSelectElement>('appearance'), 'theme');
rememberRootChoice($<HTMLSelectElement>('density'), 'density');
rememberDocumentStyle($<HTMLSelectElement>('doc-style'), doc);
enableExamplePicker($<HTMLSelectElement>('examples'), { address, source, mayLeave, replaceText });

$('reset-values').addEventListener('click', () => {
  view.page()?.mounted.resetInputs(); // also returns every quiz to Not started
  progress.forget();
  savedInputs.forget();
  say('Reader values reset to authored defaults.');
});

const shareAIFallback = $<HTMLDialogElement>('share-ai-fallback');
$('share-ai-close').addEventListener('click', () => shareAIFallback.close());
$('share-ai').addEventListener('click', () => shareWithAI(doc, view.page(), { fallback: shareAIFallback, locale, say }));
$('share').addEventListener('click', () => shareDocument({
  source, edits, options: shareOptions, state: shareable, showLink: hash => showShareLink(hash, address), locale, say,
}));

document.body.classList.remove('starting');
if (atHome) showHome({ address: address.home, hasDraft: draft.read() !== null, locale, aiFallback });
else void openDocument({ address, draft, source, edits, mode: modes.mode, setMode: next => setMode(next, false), takeLink, page: view.page, quiz: shareable.quiz, status });
