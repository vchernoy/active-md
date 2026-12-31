import { normalizeSelection } from '@vchernoy/remark-active/selection';
import { listenTextEdit } from './text-edit.js';
import { inputWidth } from './input-width.js';
import { boxFormat, boxWidth, parseBox, showBox, showExact, showsExactly, stepBox, type BoxFormat } from './formatted-input.js';
import { mountQuizzes, planQuizzes, type QuizSeedSource } from './quiz-ui.js';
import { EMPTY_QUIZ_STATE, type QuizState } from './quiz-state.js';
import type { CompletedQuizAttempt } from './quiz-attempt.js';
import { buildScope, type Scope, type ScopeContext } from './scope.js';
import { textCopies } from './value-views.js';
import type { View } from './view.js';
import { withinPage, canonicalStructuredInput, canonicalStructuredInputs, inputMembers, createSession, parse, type InputValue, type Limits, type Program, type Session } from '@vchernoy/calc';
import { renderKatex, type MathOutput } from '@vchernoy/remark-active/tex';
import { StringOutput } from '@vchernoy/remark-active/generator';
import type katex from 'katex';

let nextProblemId = 0;
let nextRadioGroupId = 0;

type Katex = Pick<typeof katex, 'renderToString'>;

export type MountOptions = {
  /** Locale for formatting values; should match the one used to render. */
  locale?: string;
  /** Math output; should match the one used to render. */
  output?: MathOutput;
  limits?: Limits;
  /**
   * Validated reader values applied before the first refresh; accepted entries override browser autofill.
   * Scalar inputs take a number or a string of the declared type. Arrays preserve order and
   * repetitions. Only checkbox groups and multiple selects store distinct, sorted values. An entry of the wrong type,
   * an invalid one, or one for an unknown name is skipped and that input keeps its default. A
   * numeric-only snapshot from before an input became an array restores everything else unchanged.
   */
  initialInputs?: ReadonlyMap<string, InputValue>;
  /** How to load KaTeX, which is needed only when a formula's values change. Default: `import('katex')`. */
  loadKatex?: () => Promise<Katex>;
  /**
   * The `quiz` manifest from `renderActive(source, { quizManifest: true })` (#48). With it, each rendered
   * quiz group gets one Start / Check / Retake button and its own snapshot of the inputs it reads (#301);
   * without it (or if it does not fit this document) the groups stay inert.
   */
  quiz?: unknown;
  /**
   * A `QuizState` from `mounted.quizState()` or `onQuizState` to restore (#301). Untrusted: entries that are
   * invalid, or whose fingerprint no longer matches this document's group, are ignored per group.
   * Restoring a checked group recomputes its feedback without calling `onQuizAttempt`.
   */
  quizState?: unknown;
  /** Called synchronously after every quiz change (Start, an answer, Check, Retake, Reset) with the new state. */
  onQuizState?: (state: QuizState) => void;
  /**
   * Entropy for seeded quiz attempts: a uniform integer in `[0, size)`. Default: the platform
   * CSPRNG. Supply your own for reproducible attempts (tests, proctored hosts).
   */
  quizSeedSource?: QuizSeedSource;
  /** Synchronous completed self-check notification; detached/frozen, no answer key or restore. */
  onQuizAttempt?: (attempt: CompletedQuizAttempt) => void;
};

export type Mounted = {
  session: Session;
  program: Program;
  /** Resolves after formulas re-rendered for the latest change (useful in tests). */
  settled(): Promise<void>;
  /** Restore authored defaults, synchronize all controls, clear stale validation errors and return every quiz group to Not started. */
  resetInputs(): void;
  /** The quiz groups' state (#301): status, snapshot and responses, no answer key. Pass it back as `mount(…, { quizState })`. */
  quizState(): QuizState;
  /** Remove listeners; the page keeps its current state. */
  destroy(): void;
};

export type InspectInputsOptions = {
  /** Locale for parsing and formatting defaults; should match the one used to render. */
  locale?: string;
  limits?: Limits;
  /** Candidate reader values validated against both the Calc model and rendered control domains. */
  initialInputs?: ReadonlyMap<string, InputValue>;
};

export type InspectedInputs = {
  /** Authored default values from the Calc program (numeric, text, array and record inputs). */
  defaults: ReadonlyMap<string, InputValue>;
  /** Values accepted by both the Calc model and rendered control domains after applying initialInputs. */
  values: ReadonlyMap<string, InputValue>;
  /** True when initialInputs was omitted, or when every entry matched an accepted value with no missing or extra keys. */
  accepted: boolean;
};

type Control = HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement;

const isSelect = (input: Control): input is HTMLSelectElement => input.tagName === 'SELECT';
/** A checkbox group (#86) is a fieldset too, but edits an array input; it is never a numeric control. */
const isCheckboxGroup = (el: Element): el is HTMLFieldSetElement => el.tagName === 'FIELDSET' && el.classList.contains('active-input-checkbox');
const isRadioGroup = (input: Control): input is HTMLFieldSetElement => input.tagName === 'FIELDSET' && !isCheckboxGroup(input);
type ArrayControl = HTMLFieldSetElement | HTMLSelectElement;
const arrayOptions = (group: ArrayControl) => isSelect(group)
  ? [...group.options] : [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
/** Read in display order. The selection binding sorts the result. */
function selectedValues(group: ArrayControl, text: boolean): number[] | string[] {
  const raw = arrayOptions(group).filter(option => 'selected' in option ? option.selected : option.checked).map(option => option.value);
  return text ? raw : raw.map(Number);
}
function writeSelection(group: ArrayControl, members: readonly (number | string)[], text: boolean): void {
  const chosenValues = new Set(members);
  for (const option of arrayOptions(group)) {
    const chosen = chosenValues.has(text ? option.value : Number(option.value));
    if ('selected' in option) option.selected = chosen;
    else option.checked = chosen;
  }
}
// Only inspect Calc's bounded, private copy, never re-read a host array after validation.
function outsideOptions(group: ArrayControl, value: InputValue, text: boolean): string | undefined {
  if (!Array.isArray(value)) return undefined;
  const offered = new Set(arrayOptions(group).map(option => text ? option.value : Number(option.value)));
  if (value.some(item => !offered.has(item))) return 'choose only available options';
  return undefined;
}
const radioOptions = (group: HTMLFieldSetElement) => [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

/** Formatted number boxes (#190) of mounted documents, with the format and locale they show values in. */
const boxes = new WeakMap<HTMLInputElement, BoxFormat>();

function controlValue(input: Control, text: boolean): number | string {
  if (isRadioGroup(input)) {
    const raw = radioOptions(input).find(option => option.checked)?.value;
    return text ? raw ?? NaN : Number(raw);
  }
  if (isSelect(input)) {
    // Empty text is a valid option. A listbox can also have no selected row.
    if (input.selectedIndex < 0 || (!text && input.value === '')) return NaN;
    return text ? input.value : Number(input.value);
  }
  if (text) return input.value;
  if (input.type === 'checkbox') return input.checked ? 1 : 0;
  const box = boxes.get(input);
  if (box) return parseBox(input.value, box.locale);
  return input.valueAsNumber;
}

/** The mouse step buttons a formatted box gets, since browsers draw arrows only on type="number" (#197). */
const steppers = new WeakMap<HTMLInputElement, { up: HTMLButtonElement; down: HTMLButtonElement }>();

/** A formatted box announces the last accepted value as a spin button does, and disables a step button at its bound. */
function announceBox(input: HTMLInputElement, value: number, box: BoxFormat): void {
  input.setAttribute('aria-valuenow', String(value));
  input.setAttribute('aria-valuetext', showExact(value, box));
  const stepper = steppers.get(input);
  if (stepper) {
    stepper.up.disabled = input.disabled || (input.max !== '' && value >= Number(input.max));
    stepper.down.disabled = input.disabled || (input.min !== '' && value <= Number(input.min));
  }
}

function differsFromDefault(input: Control): boolean {
  if (isRadioGroup(input)) return radioOptions(input).some(option => option.checked !== option.defaultChecked);
  if (isSelect(input)) return input.value !== ([...input.options].find(option => option.defaultSelected)?.value ?? '');
  if (input.type === 'checkbox') return input.checked !== input.defaultChecked;
  return input.value !== input.defaultValue;
}

function matchesOption(raw: string, value: number | string): boolean {
  return typeof value === 'string' ? raw === value : Number(raw) === value;
}

function writeControl(input: Control, value: number | string): void {
  if (isRadioGroup(input)) {
    for (const option of radioOptions(input)) option.checked = matchesOption(option.value, value);
  } else {
    if (!isSelect(input) && input.type === 'checkbox') { input.checked = value === 1; return; }
    const box = boxes.get(input as HTMLInputElement);
    if (box && typeof value === 'number') {
      // Values from peers, the session or initialInputs may have more decimals than the format; never round them.
      input.value = showExact(value, box);
      announceBox(input as HTMLInputElement, value, box);
    } else input.value = String(value);
  }
}

const NOTHING: ReadonlySet<string> = new Set();

/** Read the calc sources the renderer left on the document root. Anything malformed means "no calc". */
function readBlocks(doc: HTMLElement): { id: string; text: string; line?: number; module?: string }[] {
  try {
    const raw: unknown = JSON.parse(doc.dataset.activeCalc ?? '[]');
    if (!Array.isArray(raw)) return [];
    const lines = blockLines(doc);
    return raw.filter((t): t is string => typeof t === 'string').map((text, i) => {
      const line = lines[i];
      // Only a host's module has line 1: a block of the document starts below its opening fence. Its errors name the module (#783).
      const module = line === 1 ? /^module ([^\s{]+) \{\n/.exec(text)?.[1] : undefined;
      return { id: `calc-${i + 1}`, text, ...(Number.isSafeInteger(line) && (line as number) >= 1 ? { line: line as number } : {}), ...(module ? { module } : {}) };
    });
  } catch {
    return [];
  }
}

/** Each block's first document line (`data-active-calc-lines`, #286), so errors in functions name the renderer's lines. Optional. */
function blockLines(doc: HTMLElement): unknown[] {
  try {
    const lines: unknown = JSON.parse(doc.dataset.activeCalcLines ?? '[]');
    return Array.isArray(lines) ? lines : [];
  } catch {
    return [];
  }
}

function findDoc(root: HTMLElement): HTMLElement {
  const doc = root.matches('.active-doc') ? root : root.querySelector<HTMLElement>('.active-doc');
  if (!doc) throw new Error('active-md: no .active-doc element to mount');
  return doc;
}

function readDocumentProgram(doc: HTMLElement, options: { locale?: string; limits?: Limits }) {
  const blocks = readBlocks(doc);
  const bindings = new Map<string, typeof normalizeSelection>();
  for (const name of doc.dataset.activeSelections?.split(' ') ?? []) bindings.set(name, normalizeSelection);
  // Also support markup rendered before the root carried selection names.
  for (const el of doc.querySelectorAll<HTMLElement>('fieldset.active-input-checkbox[data-active-input], select[multiple][data-active-input]')) {
    bindings.set(el.dataset.activeInput!, normalizeSelection);
  }
  return { blocks, program: parse(blocks, options.limits, bindings, options.locale) };
}

function collectDocumentControls(doc: HTMLElement, program: Program, assignRadioNames: boolean) {
  // HTML exposes every option as text. Only the Calc declaration decides how to decode it.
  const textNames = new Set((program.textInputs ?? []).map(input => input.name));
  const inputNames = new Set([...program.inputs.map(input => input.name), ...textNames]);
  const textArrays = new Set((program.arrayInputs ?? []).filter(input => input.type === 'strings').map(input => input.name));
  const selectionInputs = new Map((program.arrayInputs ?? [])
    .filter(input => !input.type || input.type === 'array' || input.type === 'strings')
    .map(input => [input.name, input]));
  const controls = new Map<string, Control[]>();
  /** Checkbox groups and multiple selects sharing an array input stay in sync. */
  const arrayControls = new Map<string, ArrayControl[]>();
  for (const input of doc.querySelectorAll<Control>('input[data-active-input], select[data-active-input], fieldset[data-active-input]')) {
    const name = input.dataset.activeInput ?? '';
    if (isCheckboxGroup(input) || (isSelect(input) && input.multiple)) {
      if (selectionInputs.has(name)) arrayControls.set(name, [...(arrayControls.get(name) ?? []), input]);
      continue;
    }
    if (!inputNames.has(name)) continue;
    if (assignRadioNames && isRadioGroup(input)) {
      // Names are assigned per instance so separately mounted copies never uncheck one another.
      let groupName: string;
      do { groupName = `active-radio-${++nextRadioGroupId}`; }
      while (input.ownerDocument.getElementsByName(groupName).length);
      for (const option of radioOptions(input)) option.name = groupName;
    }
    controls.set(name, [...(controls.get(name) ?? []), input]);
  }
  return { controls, arrayControls, textNames, textArrays, selectionInputs };
}

function checkDomainProblem(
  name: string,
  value: InputValue,
  controls: ReadonlyMap<string, Control[]>,
  arrayControls: ReadonlyMap<string, ArrayControl[]>,
  textArrays: ReadonlySet<string>,
  checkBounds = false,
): string | undefined {
  // Checkbox options are the domain of an array input in this mounted session (#86).
  for (const group of arrayControls.get(name) ?? []) {
    const problem = outsideOptions(group, value, textArrays.has(name));
    if (problem) return problem;
  }
  if (typeof value === 'number' || typeof value === 'string') for (const input of controls.get(name) ?? []) {
    if (checkBounds || typeof value === 'string' || isSelect(input) || isRadioGroup(input) || input.type === 'checkbox') {
      const problem = outsideControl(input, value);
      if (problem) return problem;
    }
  }
}

function applyInitialInputs(
  session: Session,
  program: Program,
  controls: ReadonlyMap<string, Control[]>,
  arrayControls: ReadonlyMap<string, ArrayControl[]>,
  textArrays: ReadonlySet<string>,
  initialInputs: ReadonlyMap<string, InputValue> | undefined,
  excludedSeeds?: ReadonlySet<string>,
): Set<string> {
  // Initialize before exposing the session or refreshing views. Iterate declared inputs,
  // not an unbounded host snapshot; include inputs that have no rendered controls.
  const initialAccepted = new Set<string>();
  session.batch(() => {
    for (const { name } of program.inputs) {
      // A mounted group's seed lives only in its snapshot; the document keeps the authored default.
      if (excludedSeeds?.has(name)) continue;
      const value = initialInputs?.get(name);
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      if ((controls.get(name) ?? []).some(input => outsideControl(input, value))) continue;
      if (!session.set(name, value)) initialAccepted.add(name);
    }
    for (const { name } of program.textInputs ?? []) {
      const value = initialInputs?.get(name);
      if (typeof value === 'string' && !session.set(name, value)) initialAccepted.add(name);
    }
    // Validate all structured overrides against their final shared member budget. Apply
    // shrinking values first, including arrays nested inside records, to avoid transient overflow.
    if (initialInputs && (program.arrayInputs?.length || program.recordInputs?.length)) {
      const accepted = canonicalStructuredInputs(program, initialInputs, (name, value) =>
        !(arrayControls.get(name) ?? []).some(group => outsideOptions(group, value, textArrays.has(name))));
      const defaults = session.allInputValues();
      const order = [...accepted].map(([name, value]) => ({
        name, value, delta: inputMembers(value) - inputMembers(defaults.get(name)!),
      })).sort((a, b) => a.delta - b.delta);
      for (const { name, value } of order) if (!session.set(name, value)) initialAccepted.add(name);
    }
  });
  return initialAccepted;
}

function sameInputValue(a: InputValue | undefined, b: InputValue | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  // Match the own data descriptors Calc validated; never invoke host getters or proxy get traps.
  try {
    const sameProperty = (key: string): boolean => {
      const left = Object.getOwnPropertyDescriptor(a, key), right = Object.getOwnPropertyDescriptor(b, key);
      return !!left && !!right && 'value' in left && 'value' in right
        && sameInputValue(left.value as InputValue, right.value as InputValue);
    };
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) return false;
      const left = Object.getOwnPropertyDescriptor(a, 'length'), right = Object.getOwnPropertyDescriptor(b, 'length');
      if (!left || !right || !('value' in left) || !('value' in right) || left.value !== right.value) return false;
      for (let i = 0; i < left.value; i++) if (!sameProperty(String(i))) return false;
      return true;
    }
    const keys = Object.keys(a);
    return keys.length === Reflect.ownKeys(b).length && keys.every(sameProperty);
  } catch {
    return false;
  }
}

/**
 * Inspect a rendered document's authored input defaults and optionally validate an `initialInputs`
 * snapshot against both the Calc model and rendered control domains.
 * Does not mutate the DOM, attach listeners, evaluate views, or load KaTeX.
 */
export function inspectInputs(root: HTMLElement, options: InspectInputsOptions = {}): InspectedInputs {
  return withinPage(options.limits, () => {
    const doc = findDoc(root);
    const { program } = readDocumentProgram(doc, options);
    const session = createSession(program, options.limits);
    const { controls, arrayControls, textArrays, selectionInputs } = collectDocumentControls(doc, program, false);
    const defaults = session.allInputValues();
    if (!options.initialInputs) return { defaults, values: new Map(defaults), accepted: true };
    const setInput = session.set.bind(session);
    session.set = (name, value) => {
      if (arrayControls.has(name)) {
        const snapshot = canonicalStructuredInput(selectionInputs.get(name)!, value);
        if (typeof snapshot === 'string') return snapshot;
        value = snapshot;
      }
      return checkDomainProblem(name, value, controls, arrayControls, textArrays) ?? setInput(name, value);
    };
    const initialAccepted = applyInitialInputs(session, program, controls, arrayControls, textArrays, options.initialInputs);
    const values = session.allInputValues();
    const accepted = options.initialInputs.size === defaults.size
      && [...options.initialInputs].every(([name, expected]) => initialAccepted.has(name) && sameInputValue(values.get(name), expected));
    return { defaults, values, accepted };
  });
}

/**
 * Make a document rendered by @vchernoy/remark-active live. `root` is the `.active-doc` element or
 * contains it. Controls update the session; only views and formulas whose inputs changed are redrawn.
 */
export function mount(root: HTMLElement, options: MountOptions = {}): Mounted {
  // The first pass over the page shares a step limit (#661), and so does each update after it. Values the browser
  // restored are updates too, one per input, and quizzes have a pass of their own, so a page with too much to
  // calculate can still start and restore them.
  const { mounted, settleRestored, addQuizzes } = withinPage(options.limits, () => mountPage(root, options));
  withinPage(options.limits, settleRestored);
  withinPage(options.limits, addQuizzes);
  return mounted;
}

function mountPage(root: HTMLElement, options: MountOptions): { mounted: Mounted; settleRestored: () => void; addQuizzes: () => void } {
  const doc = findDoc(root);
  const { blocks, program } = readDocumentProgram(doc, options);
  const session = createSession(program, options.limits);
  const { controls, arrayControls, textNames, textArrays, selectionInputs } = collectDocumentControls(doc, program, true);
  const problems = new Map<Control, HTMLElement>();
  const clearProblem = (input: Control): void => {
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
    input.removeAttribute('title');
    const message = problems.get(input);
    if (message) message.textContent = '';
  };

  // Choice domains constrain this mounted session, including host setters and scalar peers.
  // Pure calc sessions retain their model range; widgets do not alter compiler proofs.
  const setInput = session.set.bind(session);
  const domainProblem = (name: string, value: InputValue, checkBounds = false): string | undefined =>
    checkDomainProblem(name, value, controls, arrayControls, textArrays, checkBounds);
  session.set = (name, value) => {
    // Like apply and restoration, compare the exact snapshot that will be committed.
    // A host proxy can report different values through indexing and property descriptors.
    if (arrayControls.has(name)) {
      const snapshot = canonicalStructuredInput(selectionInputs.get(name)!, value);
      if (typeof snapshot === 'string') return snapshot;
      value = snapshot;
    }
    return domainProblem(name, value) ?? setInput(name, value);
  };
  // Quiz groups that fit the manifest own their questions' bindings (#301): plan them before anything evaluates.
  const plan = options.quiz !== undefined ? planQuizzes(doc, options.quiz, session) : undefined;
  // The typed host transaction must not bypass mounted widget domains or protected quiz seeds.
  // Calc supplies the exact canonical copy and keeps every edit staged until all checks pass.
  const setInputs = session.setMany.bind(session);
  session.setMany = (changes, validate) => setInputs(changes, (name, value) => {
    if (plan?.seeds.has(name)) return 'cannot update a quiz seed';
    return domainProblem(name, value) ?? validate?.(name, value);
  });
  // An action (including a host action) must fit every destination before publishing any change.
  // Disabled and hidden widgets remain views of their inputs, just as on restore.
  const applyInputs = session.apply.bind(session);
  session.apply = (expression, edit, validate, guard) => {
    const targets = new Set<string>();
    const problem = applyInputs(expression, edit, (name, value) => {
      if (plan?.seeds.has(name)) return 'cannot update a quiz seed';
      targets.add(name);
      return domainProblem(name, value, true) ?? validate?.(name, value);
    }, guard);
    // A preset can also repair an invalid draft whose last accepted value already
    // matches the preset. Such a field is absent from the change notification.
    if (problem === undefined) for (const name of targets) {
      syncPeers(name);
      syncSelections(name);
    }
    return problem;
  };
  const claimed: ReadonlySet<HTMLElement> = plan?.claimed ?? new Set();
  const outsideQuizzes = (el: HTMLElement): boolean => {
    if (!claimed.size) return true;
    const question = el.closest<HTMLElement>('[data-active-question]');
    return !question || !claimed.has(question);
  };
  const initialChanges = new Set<string>();
  const stopInitialCollection = session.subscribe(changed => { for (const name of changed) initialChanges.add(name); });
  const initialAccepted = applyInitialInputs(session, program, controls, arrayControls, textArrays, options.initialInputs, plan?.seeds);
  stopInitialCollection();
  const initialValues = session.allInputValues();
  const cleanups: (() => void)[] = [];
  let pending: Promise<void> = Promise.resolve();
  let destroyed = false;
  let katexPromise: Promise<Katex> | undefined;
  const loadKatex = () => (katexPromise ??= (options.loadKatex ?? (async () => (await import('katex')).default))());
  // All scopes share one budget, including server-rendered strings that never need a refresh.
  const textOutput = new StringOutput();
  for (const el of doc.querySelectorAll<HTMLElement>('[data-active-value][dir=auto], [data-active-chart="table"] tbody [dir=auto], figure[data-active-row-label] .active-bars-list [dir=auto]')) {
    const view = el.dataset.activeValue !== undefined ? el : el.closest<HTMLElement>('[data-active-chart]') ?? el;
    textOutput.accept({ kind: 'string', value: el.textContent ?? '' }, view, textCopies(el));
  }
  const ctx: ScopeContext = {
    textOutput,
    textRetries: new Set(),
    unfinished: doc.dataset.activeUnfinished !== undefined,
    locale: options.locale,
    math: (el, source, display) => {
      pending = pending.then(async () => {
        const k = await loadKatex();
        // A destroyed mount must not touch the page (a newer mount may own these elements now).
        // Detached roots still update: the host may insert the document later.
        if (!destroyed && !el.closest('[data-active-when][hidden]')) el.innerHTML = renderKatex(k, source, display, options.output);
      }).catch(() => { /* keep the last rendering if KaTeX can't load */ });
    },
    conditionErrors: new Map([...doc.querySelectorAll<HTMLElement>('[data-active-when-error]')].map(el => [el.dataset.activeWhenError, el])),
  };
  // Disabled state is a view. Keep hidden branches dormant until their enclosing conditions allow a reveal.
  const controlViews: View[] = [];
  for (const [name, inputs] of controls) for (const input of inputs) {
    if (isSelect(input) || isRadioGroup(input) || input.dataset.activeDisabled === undefined) continue;
    const compiled = session.compile(input.dataset.activeDisabled, 'disabled');
    const error = input.closest('label')?.querySelector<HTMLElement>('[data-active-disabled-error]');
    const initialError = error?.textContent ?? '';
    const initiallyDisabled = input.disabled;
    const hostDisabled = initiallyDisabled && input.dataset.activeDisabledDefault !== 'true';
    const update = () => {
      const result = compiled.evaluate();
      input.disabled = hostDisabled || result.kind !== 'value' || result.value !== 0;
      const box = boxes.get(input);
      const value = session.get(name);
      if (box && value?.kind === 'value') announceBox(input, value.value, box);
      if (error) {
        error.classList.toggle('active-error', result.kind === 'error');
        error.hidden = result.kind !== 'error';
        error.textContent = result.kind === 'error' ? `disabled: ${result.message}` : '';
      }
    };
    controlViews.push({ el: input, deps: compiled.deps, update });
    cleanups.push(() => {
      input.disabled = initiallyDisabled;
      if (error) {
        error.classList.toggle('active-error', !!initialError);
        error.hidden = !initialError;
        error.textContent = initialError;
      }
    });
  }

  const documentScope = buildScope([doc], session, ctx, outsideQuizzes, controlViews);
  /** Quiz group scopes: their own sessions drive them, but document conditions can hide or show them. */
  const groupScopes: Scope[] = [];
  const refresh = (changed: ReadonlySet<string>, initial = false): void => withinPage(options.limits, () => {
    documentScope.refresh(changed, initial);
    for (const scope of groupScopes) scope.refresh(NOTHING);
  });

  /** Every control of each input: a number box and a slider may edit the same input and stay in sync. */
  let editing: Control | undefined;
  refresh(initialChanges, initialChanges.size === 0);
  const rejectedButtons = new Set<HTMLElement>();
  const clearRejectedButtons = (): void => {
    for (const message of rejectedButtons) message.textContent = '';
    rejectedButtons.clear();
  };
  const unsubscribe = session.subscribe(changed => {
    // An action's rejection describes the previous snapshot.
    clearRejectedButtons();
    refresh(changed);
    // Public session setters/reset must update controls too. Preserve the active edit's
    // text/caret; peers and programmatic changes show the accepted model value.
    for (const name of changed) { syncPeers(name, editing); syncSelections(name, editingGroup); }
  });
  cleanups.push(unsubscribe);

  /**
   * After any accepted submission (even of the current value), show the input's value in every other control and
   * clear their stale errors. The control the reader is editing is never rewritten under the cursor. A slider
   * whose step can't represent the value shows the nearest position; the model and the readout keep the value.
   */
  const clearComposition = new Map<Control, () => void>();
  const syncPeers = (name: string, editing?: Control): void => {
    // Only inputs have controls. A computed array in the change set (#413) is never read here,
    // so reporting it doesn't evaluate it.
    if (!controls.get(name)?.length) return;
    const r = session.get(name);
    if (r?.kind !== 'value' && r?.kind !== 'string') return;
    for (const other of controls.get(name) ?? []) {
      if (other === editing) continue;
      clearComposition.get(other)?.();
      if (controlValue(other, textNames.has(name)) !== r.value) writeControl(other, r.value);
      clearProblem(other);
    }
  };

  /** The array control being edited already shows the new value. */
  let editingGroup: ArrayControl | undefined;
  /** Show an array input's value in every peer, except the one being edited, and clear stale messages. */
  const syncSelections = (name: string, except?: ArrayControl): void => {
    const groups = arrayControls.get(name);
    const value = groups && session.allInputValues().get(name);
    if (!groups || !Array.isArray(value)) return;
    for (const group of groups) {
      if (group !== except) writeSelection(group, value, textArrays.has(name));
      const message = problems.get(group);
      if (message) message.textContent = '';
    }
  };

  // Only reader events invoke apply. Browser restoration and host writes stay ordinary sets.
  const actionGuard = ({ dataset }: HTMLElement) => dataset.activeRequire === undefined && dataset.activeMessage === undefined
    ? undefined : { require: dataset.activeRequire ?? '', message: dataset.activeMessage ?? '' };
  const feedback = (problem: string, note: string) => problem + (/[.!?…]$/.test(problem) ? ' ' : '. ') + note;
  const submit = (owner: Control, name: string, value: InputValue, reader: boolean): string | undefined =>
    reader && owner.dataset.activeApply !== undefined
      ? session.apply(owner.dataset.activeApply, { name, value }, undefined, actionGuard(owner))
      : session.set(name, value);

  const problemMessage = (input: Control | HTMLButtonElement): HTMLElement => {
    const message = input.ownerDocument.createElement('span');
    do { message.id = `active-input-problem-${++nextProblemId}`; }
    while (input.ownerDocument.getElementById(message.id));
    message.className = 'active-input-problem';
    message.setAttribute('aria-live', 'polite');
    message.setAttribute('aria-atomic', 'true');
    (input.closest('label') ?? input).insertAdjacentElement('afterend', message);
    return message;
  };
  for (const button of doc.querySelectorAll<HTMLButtonElement>('button[type=button][data-active-apply]')) {
    const message = problemMessage(button);
    const describedBy = button.getAttribute('aria-describedby');
    button.setAttribute('aria-describedby', [describedBy, message.id].filter(Boolean).join(' '));
    const click = (): void => {
      if (button.disabled) return;
      const problem = session.apply(button.dataset.activeApply, undefined, undefined, actionGuard(button));
      message.textContent = problem ? feedback(problem, 'No changes applied.') : '';
      if (problem) rejectedButtons.add(message);
      else rejectedButtons.delete(message);
    };
    button.disabled = false;
    button.addEventListener('click', click);
    cleanups.push(() => {
      button.disabled = true;
      button.removeEventListener('click', click);
      if (describedBy === null) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', describedBy);
      message.remove();
    });
  }

  const restorable: { name: string; input: Control; apply: () => boolean }[] = [];
  // Each scalar control or choice group updates one declared input.
  for (const [name, inputs] of controls) for (const input of inputs) {
    const message = problemMessage(input);
    const describedBy = input.getAttribute('aria-describedby');
    // aria-describedby supersedes the static aria-description. Include the visible units
    // and hint alongside the live error, with unique IDs even for repeated SSR fragments.
    const descriptions = input.hasAttribute('aria-description')
      ? Array.from(input.closest('label')?.querySelectorAll<HTMLElement>(':scope > :is(.active-edit-prefix, .active-edit-suffix, .active-edit-help)') ?? [])
      : [];
    const generated = descriptions.filter(el => !el.id);
    for (const el of generated) {
      let id: string;
      do { id = `active-edit-note-${++nextProblemId}`; } while (input.ownerDocument.getElementById(id));
      el.id = id;
    }
    const added = [...descriptions.map(el => el.id), message.id];
    input.setAttribute('aria-describedby', [describedBy, ...added].filter(Boolean).join(' '));
    problems.set(input, message);
    cleanups.push(() => {
      clearProblem(input);
      const ids = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && !added.includes(id));
      for (const el of generated) el.removeAttribute('id');
      if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
      else input.removeAttribute('aria-describedby');
      message.remove();
      problems.delete(input);
    });
    const box = !isSelect(input) && !isRadioGroup(input) ? boxFormat(input, options.locale) : undefined;
    if (box && !isSelect(input) && !isRadioGroup(input)) {
      boxes.set(input, box);
      cleanups.push(() => boxes.delete(input));
      // The renderer wrote the value in its own locale; show it in this one unless the browser restored an edit.
      const rendered = Number(input.getAttribute('aria-valuenow'));
      if (input.value === input.defaultValue && Number.isFinite(rendered)) {
        input.defaultValue = showExact(rendered, box);
        input.value = input.defaultValue;
        announceBox(input, rendered, box);
      }
      input.style.setProperty('--active-input-ch', String(boxWidth(box, input.min, input.max, input.value)));
    } else if (!isSelect(input) && !isRadioGroup(input) && input.type === 'number') input.style.setProperty('--active-input-ch', String(inputWidth(input.min, input.max, input.defaultValue, input.step)));
    const initialValue = initialValues.get(name);
    if (initialAccepted.has(name) && (typeof initialValue === 'string' || typeof initialValue === 'number')) writeControl(input, initialValue);
    const apply = (reader = false) => {
      const value = controlValue(input, textNames.has(name));
      let problem: string | undefined;
      editing = input;
      try {
        problem = Number.isNaN(value)
          ? (textNames.has(name) ? 'choose an available option' : 'enter a number')
          : outsideControl(input, value) ?? submit(input, name, value, reader);
      } finally { editing = undefined; }
      if (problem) {
        // A partial number (e.g. "2" on the way to 2027) may be outside a domain.
        // Keep the text for correction. Discrete controls can roll back immediately.
        if (reader && input.dataset.activeApply !== undefined &&
            (isSelect(input) || isRadioGroup(input) || input.type === 'range' || input.type === 'checkbox')) {
          syncPeers(name);
          message.textContent = feedback(problem, 'No changes applied.');
          return false;
        }
        if (isRadioGroup(input)) {
          syncPeers(name);
          return false;
        }
        if (textNames.has(name) && input.type === 'text' && problem !== input.dataset.activeMessage)
          problem = textEditFeedback(input, name, problem);
        input.setCustomValidity(problem);
        input.setAttribute('aria-invalid', 'true');
        input.title = problem;
        message.textContent = feedback(problem, 'Results use the last accepted value.');
        return false;
      }
      clearProblem(input);
      if (box) {
        const accepted = session.get(name);
        if (accepted?.kind === 'value') announceBox(input as HTMLInputElement, accepted.value, box);
      }
      // An explicit source field may override the proposed value, even on a no-op commit.
      // syncPeers preserves text/caret when the value already matches.
      syncPeers(name, reader && input.dataset.activeApply !== undefined ? undefined : input);
      return true;
    };
    if (!isSelect(input) && !isRadioGroup(input) && textNames.has(name)) {
      const listener = listenTextEdit(input, () => apply(true));
      clearComposition.set(input, listener.clear);
      cleanups.push(listener.destroy);
    } else {
      const event = isSelect(input) || isRadioGroup(input) || input.type === 'checkbox' ? 'change' : 'input';
      const onEdit = () => { if (!input.disabled) apply(true); };
      input.addEventListener(event, onEdit);
      cleanups.push(() => input.removeEventListener(event, onEdit));
    }
    if (box && !isSelect(input) && !isRadioGroup(input)) {
      // On commit, show an accepted value formatted again, unless that would hide digits the reader typed.
      const commit = (): void => {
        const value = parseBox(input.value, box.locale);
        if (!Number.isNaN(value) && !input.hasAttribute('aria-invalid') && showsExactly(value, box)) input.value = showBox(value, box);
      };
      // Step like a number box, from the typed value or else the last accepted one.
      const stepBy = (direction: 1 | -1): void => {
        if (input.disabled) return;
        const typed = parseBox(input.value, box.locale);
        const current = session.get(name);
        const from = !Number.isNaN(typed) ? typed : current?.kind === 'value' ? current.value : NaN;
        if (Number.isNaN(from)) return;
        input.value = showExact(stepBox(from, direction, input.step, input.min, input.max), box);
        apply(true);
      };
      const step = (event: KeyboardEvent): void => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        stepBy(event.key === 'ArrowUp' ? 1 : -1);
      };
      input.addEventListener('change', commit);
      input.addEventListener('keydown', step);
      cleanups.push(() => { input.removeEventListener('change', commit); input.removeEventListener('keydown', step); });
      cleanups.push(addStepper(input, stepBy));
      const accepted = session.get(name);
      if (accepted?.kind === 'value') announceBox(input, accepted.value, box);
    }
    restorable.push({ name, input, apply });
  }

  // Each array control sets the whole selection; its binding sorts and checks it.
  const restoredGroups: { name: string; apply: () => boolean }[] = [];
  for (const [name, groups] of arrayControls) for (const group of groups) {
    const message = problemMessage(group);
    const describedBy = group.getAttribute('aria-describedby');
    group.setAttribute('aria-describedby', [describedBy, message.id].filter(Boolean).join(' '));
    problems.set(group, message);
    // Differences from the rendered state are decided before anything is written: a browser-restored selection.
    const restored = arrayOptions(group).some(option => 'selected' in option
      ? option.selected !== option.defaultSelected : option.checked !== option.defaultChecked);
    const apply = (reader = false): boolean => {
      let problem: string | undefined;
      editingGroup = group;
      try { problem = submit(group, name, selectedValues(group, textArrays.has(name)), reader); }
      finally { editingGroup = undefined; }
      if (problem) {
        // The controls go back to the accepted value, and the reason is announced.
        syncSelections(name);
        message.textContent = feedback(problem, 'Results use the last accepted choice.');
        return false;
      }
      syncSelections(name, reader && group.dataset.activeApply !== undefined ? undefined : group);
      return true;
    };
    const onEdit = () => { if (!group.disabled) apply(true); };
    group.addEventListener('change', onEdit);
    cleanups.push(() => {
      group.removeEventListener('change', onEdit);
      const ids = (group.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== message.id);
      if (ids.length) group.setAttribute('aria-describedby', ids.join(' '));
      else group.removeAttribute('aria-describedby');
      message.remove();
      problems.delete(group);
    });
    if (initialAccepted.has(name)) syncSelections(name);
    else if (restored) restoredGroups.push({ name, apply });
  }
  const adoptedGroups = new Set<string>();
  for (const { name, apply } of restoredGroups) if (!adoptedGroups.has(name) && apply()) adoptedGroups.add(name);

  // The browser may have restored a value (back/forward cache, autofill): adopt it. A control counts as restored
  // if its value differs from what was rendered, decided before anything is applied, so values written by syncing
  // (a slider rounded to its step, say) are never mistaken for restored ones. One restored control per input wins.
  const restored = restorable.filter(({ name, input }) => !initialAccepted.has(name) && !Number.isNaN(controlValue(input, textNames.has(name))) && differsFromDefault(input));
  const adopted = new Set<string>();
  for (const { name, apply } of restored) {
    if (adopted.has(name)) continue;
    if (apply()) adopted.add(name);
  }

  // Empty edits cannot adopt a model value or suppress a valid restored peer.
  // If no peer was accepted, retain the edit and explain the unchanged model.
  for (const { name, input, apply } of restorable) {
    if (!initialAccepted.has(name) && !adopted.has(name) && Number.isNaN(controlValue(input, textNames.has(name)))) apply();
  }

  let quizzes: ReturnType<typeof mountQuizzes> | undefined;
  const addQuizzes = (): void => {
    if (!plan) return;
    quizzes = mountQuizzes(plan, {
      program, calc: blocks.map(block => block.text), session, limits: options.limits, source: options.quizSeedSource, onAttempt: options.onQuizAttempt, onState: options.onQuizState,
      scope: (roots, groupSession) => {
        const scope = buildScope(roots, groupSession, ctx, () => true);
        groupScopes.push(scope);
        scope.refresh(NOTHING, true);
        cleanups.push(groupSession.subscribe(changed => withinPage(options.limits, () => scope.refresh(changed))));
        return scope.deps;
      },
    }, options.quizState);
    cleanups.push(quizzes.destroy);
  };
  cleanups.push(watchScrollers(doc));

  const mounted: Mounted = {
    session,
    program,
    settled: () => pending,
    resetInputs: () => {
      if (destroyed) return;
      session.reset();
      // Even if the model already equals defaults, invalid unfinished control text
      // and its browser validity state must be reset explicitly.
      for (const name of controls.keys()) syncPeers(name);
      for (const name of arrayControls.keys()) syncSelections(name);
      clearRejectedButtons();
      // Every quiz group returns to Not started (#301).
      quizzes?.reset();
    },
    quizState: () => quizzes?.state() ?? EMPTY_QUIZ_STATE,
    destroy: () => {
      destroyed = true;
      for (const c of cleanups.splice(0)) c();
    },
  };
  return { mounted, settleRestored: () => { if (adopted.size || adoptedGroups.size) refresh(NOTHING); }, addQuizzes };
}

/**
 * Flowcharts and vertical columns scroll sideways inside themselves (#372). Chrome and Firefox let the keyboard reach
 * a scroller that overflows; Safari doesn't, so while one overflows it gets tabindex=0, and loses it when it fits, as
 * those browsers do: a chart that fits adds no tab stop. A flow's scroller has no name of its own, so it gets one; the
 * column list keeps its "Bar chart: …" name. Returns the cleanup that restores the markup.
 */
function watchScrollers(doc: HTMLElement): () => void {
  const scrollers = [...doc.querySelectorAll<HTMLElement>('.active-flow-scroll, .active-bars-up > .active-bars-list, .active-line > .active-line-data')];
  if (!scrollers.length || typeof ResizeObserver === 'undefined') return () => {};
  const flow = (el: HTMLElement) => el.classList.contains('active-flow-scroll');
  // A line chart's data table scrolls only while "Show data" is open; closed, it is a 1px box for screen readers
  // and must not be a tab stop (#382 review). Opening it resizes it, which runs update.
  const closed = (el: HTMLElement) => el.classList.contains('active-line-data') && !el.parentElement?.querySelector<HTMLDetailsElement>(':scope > .active-line-toggle')?.open;
  // Flowcharts and data tables are named after their chart while they are tab stops; vertical columns are a list.
  const named = (el: HTMLElement) => flow(el) || el.classList.contains('active-line-data');
  const clear = (el: HTMLElement) => {
    el.removeAttribute('tabindex');
    if (named(el)) { el.removeAttribute('role'); el.removeAttribute('aria-label'); }
  };
  const update = () => {
    for (const el of scrollers) {
      if (closed(el) || !(el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)) { clear(el); continue; }
      el.tabIndex = 0;
      if (named(el)) {
        // Name it after its chart, so several flowcharts on a page are told apart (#374 review).
        const title = el.closest('figure')?.querySelector('figcaption')?.textContent?.trim();
        const what = flow(el) ? 'Scrollable flowchart' : 'Scrollable data';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', title ? `${what}: ${title}` : what);
      }
    }
  };
  // The scroller's own size, and its content's: a column hidden by show=, a label's text or a font changes the width.
  const resize = new ResizeObserver(update);
  for (const el of scrollers) {
    resize.observe(el);
    for (const child of el.children) resize.observe(child);
  }
  // Live chart titles can change without resizing the table or its box (#392). Observe only captions,
  // so updating the scroll group's attributes cannot trigger this observer again.
  const titles = new MutationObserver(update);
  for (const el of scrollers) {
    if (!named(el)) continue;
    const caption = el.closest('figure')?.querySelector('figcaption');
    if (caption?.querySelector('[data-active-value]')) titles.observe(caption, { childList: true, characterData: true, subtree: true });
  }
  update();
  return () => {
    resize.disconnect();
    titles.disconnect();
    for (const el of scrollers) clear(el);
  };
}

/** Translate only a direct text constraint diagnostic. An action can instead fail on another field. */
function textEditFeedback(input: HTMLElement, name: string, problem: string): string {
  const prefix = `"${name}" `;
  if (!problem.startsWith(prefix)) return problem;
  const reason = problem.slice(prefix.length);
  const size = /^has string length \d+, expected (\d+)\.\.(\d+)$/.exec(reason);
  const label = input.getAttribute('aria-label') || name;
  if (size) {
    const [, min, max] = size;
    const count = min === max ? min : min === '0' ? `up to ${max}` : `${min} to ${max}`;
    return `${label} needs ${count} ${max === '1' ? 'character' : 'characters'}`;
  }
  return reason === 'takes a valid string of up to 4096 UTF-8 bytes'
    ? `${label} needs valid text of up to 4096 UTF-8 bytes` : problem;
}

/** A control may narrow the input's range (min/max attributes); the session only knows the model's range. */
function outsideControl(input: Control, value: number | string): string | undefined {
  if (isRadioGroup(input)) return radioOptions(input).some(option => matchesOption(option.value, value)) ? undefined : 'choose an available option';
  if (isSelect(input)) return [...input.options].some(option => matchesOption(option.value, value)) ? undefined : 'choose an available option';
  if (typeof value === 'string') return value.includes('\0') || /[\r\n]/.test(value) ? 'enter a single line without NUL' : undefined;
  if (input.type === 'checkbox') return value === 0 || value === 1 ? undefined : 'a checkbox accepts only 0 or 1';
  const min = input.min === '' ? -Infinity : Number(input.min);
  const max = input.max === '' ? Infinity : Number(input.max);
  if (value >= min && value <= max) return undefined;
  const box = boxes.get(input);
  const show = (n: number) => box ? showBox(n, box) : String(n);
  if (Number.isFinite(min) && Number.isFinite(max)) return `enter a number from ${show(min)} to ${show(max)}`;
  return Number.isFinite(min) ? `enter a number of at least ${show(min)}` : `enter a number of at most ${show(max)}`;
}

/**
 * Two step buttons inside a formatted box's right edge, like the native number-box arrows. A press steps once,
 * holding repeats. They are mouse and touch affordances only: skipped by Tab and hidden from assistive technology,
 * because the spin button already steps with ArrowUp/ArrowDown. Returns the cleanup that restores the markup.
 */
function addStepper(input: HTMLInputElement, stepBy: (direction: 1 | -1) => void): () => void {
  const doc = input.ownerDocument;
  const wrap = doc.createElement('span');
  wrap.className = 'active-stepped';
  const stepper = doc.createElement('span');
  stepper.className = 'active-stepper';
  stepper.setAttribute('aria-hidden', 'true');
  const button = (direction: 1 | -1): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = direction === 1 ? 'active-step-up' : 'active-step-down';
    b.dataset.activeStep = direction === 1 ? 'up' : 'down';
    return b;
  };
  const up = button(1), down = button(-1);
  stepper.append(up, down);
  input.replaceWith(wrap);
  wrap.append(input, stepper);
  steppers.set(input, { up, down });

  let delay: ReturnType<typeof setTimeout> | undefined;
  let repeat: ReturnType<typeof setInterval> | undefined;
  const stop = (): void => { clearTimeout(delay); clearInterval(repeat); delay = repeat = undefined; };
  const press = (event: Event): void => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-active-step]');
    if (!target || target.disabled || (event as PointerEvent).button > 0) return;
    // Keep the caret and focus in the box (no focus ring on a hidden button, no text selection while holding);
    // a tap leaves focus alone so a phone doesn't open its keyboard.
    event.preventDefault();
    if ((event as PointerEvent).pointerType !== 'touch') input.focus({ preventScroll: true });
    const direction = target.dataset.activeStep === 'up' ? 1 : -1;
    stop();
    stepBy(direction);
    delay = setTimeout(() => {
      repeat = setInterval(() => { if (target.disabled) stop(); else stepBy(direction); }, 60);
    }, 400);
  };
  stepper.addEventListener('pointerdown', press);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) stepper.addEventListener(type, stop);
  doc.defaultView?.addEventListener('blur', stop);
  // Like a number box in Chromium: while the box has focus, the wheel or a trackpad swipe over it steps once per
  // event, up for away from the reader. An unfocused box lets the page scroll, and pinch-zoom (ctrlKey) passes.
  const wheel = (event: WheelEvent): void => {
    if (doc.activeElement !== input || event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    stepBy(event.deltaY < 0 ? 1 : -1);
  };
  wrap.addEventListener('wheel', wheel, { passive: false });
  return () => {
    stop();
    wrap.removeEventListener('wheel', wheel);
    doc.defaultView?.removeEventListener('blur', stop);
    steppers.delete(input);
    wrap.replaceWith(input);
  };
}

export { inspectQuizManifest, type QuizManifestInspection } from './quiz-manifest.js';
export { compileQuizManifest, type QuizCompilation } from './quiz-compile.js';
export { checkQuizGroup, type QuizResponses, type QuizGroupCheck } from './quiz-check.js';
export type { CompletedQuizAttempt, CompletedQuizResponse } from './quiz-attempt.js';
export type { QuizSeedSource } from './quiz-ui.js';
export type { QuizState, QuizGroupState, QuizResponseState } from './quiz-state.js';
export { ACTIVE_STYLES, activeStyle, type ActiveStyle } from './styles.js';
