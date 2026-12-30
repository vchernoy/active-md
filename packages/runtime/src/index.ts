import { normalizeSelection } from '@vchernoy/remark-active/selection';
import { listenTextEdit } from './text-edit.js';
import { inputWidth } from './input-width.js';
import { boxFormat, boxWidth, parseBox, showBox, showExact, showsExactly, stepBox, type BoxFormat } from './formatted-input.js';
import { mountQuizzes, planQuizzes, type QuizSeedSource } from './quiz-ui.js';
import { EMPTY_QUIZ_STATE, type QuizState } from './quiz-state.js';
import type { CompletedQuizAttempt } from './quiz-attempt.js';
import { withinPage, pageStepsUsed, canonicalStructuredInput, canonicalStructuredInputs, inputMembers, createSession, formatNumber, parse, parseFormat, type Format, type InputValue, type Limits, type Program, type Result, type ScalarResult, type Session } from '@vchernoy/calc';
import { renderKatex, placeholders, substitute, type MathOutput } from '@vchernoy/remark-active/tex';
import { SHAPE_ARGS, gridFilled, numberLine, shapeDrawing, shapeProblem, shapeText, ticksOf, type Drawing, type Mark, type ShapeKind } from '@vchernoy/remark-active/visuals';
import { BAR_LABELS, MISSING_TEXT, NOTHING_SHOWN, PIE_LABELS, STACK_LABELS, barRect, barState, barTextHidden, barTexts, pieShapes, pieState, pieTexts, shownBarLayout, shownBy, sliceColor, stackLayout, stackState, stackTexts, zeroLine, type BarDirection, type BarLabels, type BarStack, type PieLabels, type StackLabels } from '@vchernoy/remark-active/chart';
import { flowGeometry, parseFlowEdges, parseFlowSize } from '@vchernoy/remark-active/flow';
import { STRING_OUTPUT_LIMIT, StringOutput, MAX_ROWS, attributeName, barsCells, barsLabelCells, barsMissingCells, cellUnits, generatedBars, generatedLine, generatedTable, lineCells, parseLabelTemplate, rowsSource, cellText, toneCells, type BarsTemplate, type CellUnits, type RowsSource, type LineTemplate, type Piece, type SvgPiece } from '@vchernoy/remark-active/generator';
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

/** `readers`: views built from the text this one writes (a chart named by its live labels). */
type View = { el: HTMLElement; deps: ReadonlySet<string>; update(): void; readers?: View[] };

const NOTHING: ReadonlySet<string> = new Set();

/** For the expressions the renderer lets show a missing number (#547); the others keep their error, as in the render. */
const SHOWS_MISSING = { missing: true } as const;

const intersects = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some(x => b.has(x));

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

const SVG = 'http://www.w3.org/2000/svg';

/** Redraw a pie with DOM calls only (no markup strings): slices from the shared geometry, nothing when empty. */
function drawPie(box: HTMLElement, shares: readonly number[], colors: readonly number[]): void {
  const svg = box.ownerDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-pie-svg');
  svg.setAttribute('viewBox', '-1 -1 2 2');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const shape of pieShapes(shares, colors)) {
    const el = box.ownerDocument.createElementNS(SVG, shape.full ? 'circle' : 'path');
    el.setAttribute('class', `active-chart-slice active-chart-c${shape.color}`);
    if (shape.full) el.setAttribute('r', '1');
    else el.setAttribute('d', shape.d!);
    svg.append(el);
  }
  box.replaceChildren(...(shares.length ? [svg] : []));
}

/** Draw a number line or shape (#167, #171) with DOM calls only; nothing when there is no drawing. */
function drawDrawing(box: HTMLElement, drawing: Drawing | undefined, cls: string): void {
  if (!drawing) { box.replaceChildren(); return; }
  const doc = box.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('viewBox', `0 0 ${drawing.box[0]} ${drawing.box[1]}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const s of drawing.shapes) {
    const el = doc.createElementNS(SVG, s.tag);
    el.setAttribute('class', s.cls);
    for (const [k, v] of Object.entries(s.a)) el.setAttribute(k, String(Math.round(v * 100) / 100));
    if (s.points) el.setAttribute('points', s.points.map(n => Math.round(n * 100) / 100).join(' '));
    if (s.tag === 'text') { el.setAttribute('text-anchor', s.anchor ?? 'middle'); el.textContent = s.text ?? ''; }
    svg.append(el);
  }
  box.replaceChildren(svg);
}

/** Redraw one bar's row with DOM calls only, from its segments (one for a plain bar); an empty row when there is nothing to draw. */
function drawBar(track: HTMLElement, parts: readonly { x: number; width: number; color: number }[] | undefined, zero: number | undefined, direction: BarDirection, segments = false): void {
  if (!parts) { track.replaceChildren(); return; }
  const doc = track.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-bar-svg');
  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const part of parts) {
    if (!(part.width > 0)) continue;
    const rect = doc.createElementNS(SVG, 'rect');
    rect.setAttribute('class', `active-chart-bar${segments ? ' active-chart-segment' : ''} active-chart-c${part.color}`);
    const r = barRect(part, direction);
    for (const [name, value] of [['x', r.x], ['y', r.y], ['width', r.width], ['height', r.height]] as const) rect.setAttribute(name, String(value));
    svg.append(rect);
  }
  if (zero !== undefined) {
    const line = doc.createElementNS(SVG, 'line');
    line.setAttribute('class', 'active-bar-zero');
    const z = zeroLine(zero, direction);
    for (const [name, value] of [['x1', z.x1], ['x2', z.x2], ['y1', z.y1], ['y2', z.y2]] as const) line.setAttribute(name, String(value));
    svg.append(line);
  }
  track.replaceChildren(svg);
}

/** A neutral element from the shared generator code (#365), as DOM nodes: the same HTML the server renders. */
function fromPiece(doc: Document, piece: Piece | string): Node {
  if (typeof piece === 'string') return doc.createTextNode(piece);
  const el = doc.createElement(piece.tag);
  for (const [prop, value] of Object.entries(piece.props ?? {})) el.setAttribute(attributeName(prop), value === true ? '' : Array.isArray(value) ? value.join(' ') : value);
  for (const child of piece.children ?? []) el.append(fromPiece(doc, child));
  return el;
}

/** An SVG drawing from the shared generator code (#365), as SVG DOM nodes: the same markup the server inserts. */
function fromSvgPiece(doc: Document, piece: SvgPiece): Element {
  const el = doc.createElementNS(SVG, piece.tag);
  for (const [name, value] of piece.attrs) el.setAttribute(name, value);
  for (const child of piece.children ?? []) el.append(fromSvgPiece(doc, child));
  return el;
}

type RowSpec = RowsSource & { until?: string; limit: number; every: number };

/** A generated control's row attributes (#365): from and next, or rows (#517) after an optional from; checked, undefined when they don't fit. */
function rowSpec(el: HTMLElement): RowSpec | undefined {
  const { activeRowFrom: from, activeRowNext: next, activeRowRows: rows, activeRowUntil: until } = el.dataset;
  const limit = Number(el.dataset.activeRowLimit);
  const every = el.dataset.activeRowEvery === undefined ? 1 : Number(el.dataset.activeRowEvery);
  const source: RowsSource | undefined = rows !== undefined ? (next === undefined ? { ...(from !== undefined ? { from } : {}), rows } : undefined) : from !== undefined && next !== undefined ? { from, next } : undefined;
  if (!source || !Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS || !Number.isInteger(every) || every < 1 || every > limit) return undefined;
  return { ...source, ...(until !== undefined ? { until } : {}), limit, every };
}

/** The calc spec of a generated control with these cells. */
function rowsSpec(spec: RowSpec, cells: readonly string[]) {
  return { ...rowsSource(spec), ...(spec.until !== undefined ? { until: spec.until } : {}), cells };
}

/** Draw a flow's edges with DOM calls only, from the figure's numbers (when the host didn't add the server SVG). */
function drawFlow(fig: HTMLElement, grid: HTMLElement): void {
  const size = parseFlowSize(fig.dataset.activeFlowSize);
  const edges = size && parseFlowEdges(fig.dataset.activeFlowEdges, size);
  if (!size || !edges) return;
  const geometry = flowGeometry(size, edges, fig.dataset.activeFlowDirection === 'right' ? 'right' : 'down');
  const svg = grid.ownerDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'active-flow-svg');
  svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`);
  svg.setAttribute('width', `${geometry.width}em`);
  svg.setAttribute('height', `${geometry.height}em`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const edge of geometry.edges) {
    const g = grid.ownerDocument.createElementNS(SVG, 'g');
    g.setAttribute('class', `active-flow-edge${edge.back ? ' active-flow-back' : ''}${edge.on ? ' active-flow-on' : ''}`);
    for (const [name, d] of [['active-flow-line', edge.line], ['active-flow-head', edge.head]] as const) {
      const path = grid.ownerDocument.createElementNS(SVG, 'path');
      path.setAttribute('class', name);
      path.setAttribute('d', d);
      g.append(path);
    }
    svg.append(g);
  }
  grid.prepend(svg);
}

/** What a scope of bindings needs from its mount. */
type ScopeContext = {
  textOutput: StringOutput;
  textRetries: Set<View>;
  /** The page's step limit (#661) stopped the render before its end. */
  unfinished: boolean;
  locale: string | undefined;
  /** Render math for `el` (asynchronously, through the mount's KaTeX queue). */
  math(el: HTMLElement, source: string, display: boolean): void;
  conditionErrors: ReadonlyMap<string | undefined, HTMLElement>;
};

/** The views and `when` conditions under some roots, bound to one session (#301: quiz groups bind their own). */
type Scope = {
  /** Every name the scope's bindings read directly. */
  deps: ReadonlySet<string>;
  /** Re-evaluate conditions and update views that became visible or whose deps changed. */
  refresh(changed: ReadonlySet<string>, initial?: boolean): void;
};

/**
 * Build the views and conditions found under `roots` (elements for which `include` holds), bound to `session`.
 * The document scope excludes elements inside mounted quiz questions; each quiz group builds its own.
 */
function buildScope(roots: readonly HTMLElement[], session: Session, ctx: ScopeContext, include: (el: HTMLElement) => boolean, controlViews: View[] = []): Scope {
  const all = <T extends HTMLElement>(selector: string): T[] => roots.flatMap(root => [...root.querySelectorAll<T>(selector)]).filter(include);
  const views: View[] = [];
  const valueViews = new Map<Element, View>();
  // Views: <output data-active-value="expr" data-active-format="…" data-active-good="cond" data-active-bad="cond">
  for (const el of all<HTMLElement>('[data-active-value]')) {
    const expression = el.dataset.activeValue ?? '';
    // Outputs and chart labels (#605) can display plain text; the renderer refuses a string where only a number fits.
    const compiled = session.compileDisplay(expression, 'value', undefined, SHOWS_MISSING);
    const format = parseFormat(el.dataset.activeFormat);
    const units = cellUnits(el.dataset.activeValuePrefix, el.dataset.activeValueSuffix);
    // Tone (#170): bad wins over good; an error in either condition, or a missing number, gives no tone.
    const tones = (['bad', 'good'] as const).flatMap(key => {
      const raw = key === 'bad' ? el.dataset.activeBad : el.dataset.activeGood;
      return raw ? [{ key, compiled: session.compile(raw, 'value') }] : [];
    });
    const copies = textCopies(el);
    const view: View = {
      el, deps: new Set([...compiled.deps, ...tones.flatMap(t => [...t.compiled.deps])]),
      update: () => {
        const raw = typeof format === 'string' ? { kind: 'error' as const, message: format } : compiled.evaluate();
        const result = raw.kind === 'string' && el.dataset.activeFormat !== undefined
          ? { kind: 'error' as const, message: 'format requires a number' } : ctx.textOutput.accept(raw, el, copies);
        if (result.kind === 'string') el.dir = 'auto';
        else if (el.dir === 'auto') el.removeAttribute('dir');
        el.classList.toggle('active-text-limit', result.kind === 'error' && result.message === STRING_OUTPUT_LIMIT);
        showResult(el, result, typeof format === 'string' ? { kind: 'auto' } : format, ctx.locale, units);
        const checked = tones.map(t => ({ key: t.key, r: t.compiled.evaluate() }));
        const tone = result.kind === 'error' || result.kind === 'none' || checked.some(c => c.r.kind === 'error') ? undefined : checked.find(c => c.r.kind === 'value' && c.r.value !== 0)?.key;
        el.classList.toggle('active-tone-good', tone === 'good');
        el.classList.toggle('active-tone-bad', tone === 'bad');
      },
    };
    valueViews.set(el, view);
    views.push(view);
  }

  /** The names read by the live values (#240) in a chart's labels: the value views above update their text. */
  const liveValues = (els: readonly (Element | null | undefined)[]): View[] => els.flatMap(el => (el ? [...el.querySelectorAll('[data-active-value]')] : []))
    .flatMap(el => valueViews.get(el) ?? []);
  const liveDeps = (els: readonly (Element | null | undefined)[]): string[] => liveValues(els).flatMap(v => [...v.deps]);
  /** Add a view that reads the text of the live values in these labels. */
  const addReader = (view: View, labels: readonly (Element | null | undefined)[]): void => {
    for (const v of liveValues(labels)) (v.readers ??= []).push(view);
    views.push(view);
  };
  const formatOf = (raw: string | undefined): Format => { const parsed = parseFormat(raw); return typeof parsed === 'string' ? { kind: 'auto' } : parsed; };
  const numberOf = (r: Result): number | string => (r.kind === 'error' ? r.message : Number.isFinite(r.value) ? r.value : 'a value must be a finite number');

  // Number lines (#167): <figure data-active-chart="numberline"> with <li data-active-point|from|to> rows.
  for (const fig of all<HTMLElement>('figure[data-active-chart="numberline"]')) {
    const min = Number(fig.dataset.activeMin);
    const max = Number(fig.dataset.activeMax);
    const step = fig.dataset.activeTicks === undefined ? undefined : Number(fig.dataset.activeTicks);
    const ticks = Number.isFinite(min) && Number.isFinite(max) && min < max && (step === undefined || step > 0) ? ticksOf(min, max, step) : null;
    if (!ticks) continue;
    const format = formatOf(fig.dataset.activeFormat);
    const rows = [...fig.querySelectorAll<HTMLElement>('li.active-chart-item')].map(li => {
      const point = li.dataset.activePoint;
      const exprs = point !== undefined ? [point] : [li.dataset.activeFrom ?? '', li.dataset.activeTo ?? ''];
      const color = Number(li.dataset.activeColor);
      return { li, point: point !== undefined, compiled: exprs.map(e => session.compile(e, 'value')), color: Number.isInteger(color) && color >= 1 && color <= 8 ? color : 1 };
    });
    const box = fig.querySelector<HTMLElement>('.active-visual-graphic');
    views.push({
      el: fig, deps: new Set(rows.flatMap(r => r.compiled.flatMap(c => [...c.deps]))),
      update: () => {
        const values = rows.map(r => r.compiled.map(c => numberOf(c.evaluate())));
        const failed = values.findIndex(v => v.some(x => typeof x === 'string'));
        rows.forEach((row, i) => {
          const text = row.li.querySelector<HTMLElement>('.active-chart-share');
          if (!text) return;
          const v = values[i]!;
          const message = i === failed ? `⚠ ${v.find(x => typeof x === 'string')}` : failed >= 0 ? '' : v.map(x => formatNumber(x as number, format, ctx.locale)).join(' to ');
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', i === failed);
        });
        const marks: Mark[] = rows.map((row, i) => {
          const v = values[i] as number[];
          return row.point ? { kind: 'point', value: v[0]!, color: row.color } : { kind: 'range', from: v[0]!, to: v[1]!, color: row.color };
        });
        if (box) drawDrawing(box, failed >= 0 ? undefined : numberLine(min, max, ticks, marks, format, ctx.locale), 'active-visual-svg active-numberline-svg');
      },
    });
  }

  // Meters (#168): <div|span data-active-meter="expr"> with a native <meter> and a text value.
  for (const el of all<HTMLElement>('[data-active-meter]')) {
    const compiled = session.compile(el.dataset.activeMeter ?? '', 'value');
    const format = formatOf(el.dataset.activeFormat);
    const meter = el.querySelector('meter');
    const text = el.querySelector<HTMLElement>('.active-meter-value');
    views.push({
      el, deps: compiled.deps,
      update: () => {
        const v = numberOf(compiled.evaluate());
        if (meter) { if (typeof v === 'number') meter.value = v; else meter.removeAttribute('value'); }
        if (text) {
          const message = typeof v === 'number' ? formatNumber(v, format, ctx.locale) : `⚠ ${v}`;
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', typeof v === 'string');
        }
      },
    });
  }

  // Grids (#169): <figure data-active-chart="grid" data-active-grid="expr"> with fixed cells.
  for (const fig of all<HTMLElement>('figure[data-active-chart="grid"]')) {
    const compiled = session.compile(fig.dataset.activeGrid ?? '', 'value');
    const cells = [...fig.querySelectorAll<HTMLElement>('.active-grid-cell')];
    const text = fig.querySelector<HTMLElement>('.active-grid-text');
    views.push({
      el: fig, deps: compiled.deps,
      update: () => {
        const r = compiled.evaluate();
        const filled = r.kind === 'error' ? r.message : gridFilled(r.value, cells.length);
        cells.forEach((cell, i) => cell.classList.toggle('active-grid-on', typeof filled === 'number' && i < filled));
        if (text) {
          const message = typeof filled === 'number' ? `${filled} of ${cells.length}` : `⚠ ${filled}`;
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', typeof filled === 'string');
        }
      },
    });
  }

  // Shapes (#171): <figure data-active-chart="shape" data-active-shape="triangle" data-active-args='["a","b","90"]'>.
  for (const fig of all<HTMLElement>('figure[data-active-chart="shape"]')) {
    const kind = fig.dataset.activeShape as ShapeKind;
    if (!Object.hasOwn(SHAPE_ARGS, kind)) continue;
    let exprs: unknown;
    try { exprs = JSON.parse(fig.dataset.activeArgs ?? ''); } catch { continue; }
    if (!Array.isArray(exprs) || exprs.length !== SHAPE_ARGS[kind].length || !exprs.every(e => typeof e === 'string')) continue;
    const compiled = (exprs as string[]).map(e => session.compile(e, 'value'));
    const names = (fig.dataset.activeLabels ?? '').split(',');
    const format = formatOf(fig.dataset.activeFormat);
    const box = fig.querySelector<HTMLElement>('.active-visual-graphic');
    const text = fig.querySelector<HTMLElement>('.active-shape-text');
    views.push({
      el: fig, deps: new Set(compiled.flatMap(c => [...c.deps])),
      update: () => {
        const results = compiled.map(c => c.evaluate());
        const failed = results.findIndex(r => r.kind === 'error');
        const values = results.map(r => (r.kind === 'value' ? r.value : NaN));
        const problem = failed >= 0 ? `${SHAPE_ARGS[kind][failed]}: ${(results[failed] as { message: string }).message}` : shapeProblem(kind, values);
        if (box) drawDrawing(box, problem ? undefined : shapeDrawing(kind, values, names), 'active-visual-svg active-shape-svg');
        if (text) {
          const message = problem ? `⚠ ${problem}` : shapeText(kind, values, names, format, ctx.locale);
          if (text.textContent !== message) text.textContent = message;
          text.classList.toggle('active-error', !!problem);
        }
      },
    });
  }

  // Pie charts (#143): <figure data-active-chart="pie"> with <li data-active-slice="expr"> legend items.
  for (const fig of all<HTMLElement>('figure[data-active-chart="pie"]')) {
    const items = [...fig.querySelectorAll<HTMLElement>('li[data-active-slice]')];
    const compiled = items.map(li => session.compile(li.dataset.activeSlice ?? '', 'value', undefined, SHOWS_MISSING));
    const rawLabels = fig.dataset.activePieLabels as PieLabels | undefined;
    const labels: PieLabels = rawLabels && PIE_LABELS.includes(rawLabels) ? rawLabels : 'percent';
    // The percentage format (#151); HTML rendered before 0.16 carries data-active-pie-digits instead.
    const rawShare = parseFormat(fig.dataset.activePieShare);
    const rawDigits = Number(fig.dataset.activePieDigits ?? 0);
    const share: Format = typeof rawShare !== 'string' && rawShare.kind === 'percent' && fig.dataset.activePieShare
      ? rawShare
      : { kind: 'percent', digits: Number.isInteger(rawDigits) && rawDigits >= 0 && rawDigits <= 15 ? rawDigits : 0 };
    const parsed = parseFormat(fig.dataset.activeFormat);
    const format: Format = typeof parsed === 'string' ? { kind: 'auto' } : parsed;
    const colors = (fig.dataset.activePieColors ?? '').split(',').map(Number);
    const box = fig.querySelector<HTMLElement>('.active-pie-graphic');
    const status = fig.querySelector<HTMLElement>('.active-chart-status');
    // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
    const shows = items.map(li => (li.dataset.activeShow !== undefined ? session.compile(li.dataset.activeShow, 'value') : undefined));
    views.push({
      el: fig, deps: new Set([...compiled, ...shows].flatMap(c => (c ? [...c.deps] : []))),
      update: () => {
        const showResults = shows.map(c => c?.evaluate());
        const visible = showResults.map(shownBy);
        const state = pieState(compiled.map(c => c.evaluate()), visible);
        const text = pieTexts(state, items.length, labels, share, format, ctx.locale, visible);
        items.forEach((li, i) => {
          li.hidden = !visible[i];
          const share = li.querySelector<HTMLElement>('.active-chart-share');
          if (!share) return;
          const failed = state.kind === 'error' && state.index === i;
          const r = showResults[i];
          const message = !failed && r?.kind === 'error' ? `⚠ show: ${r.message}` : text.texts[i]!;
          if (share.textContent !== message) share.textContent = message;
          share.classList.toggle('active-error', failed || (r?.kind === 'error'));
        });
        if (status) { status.hidden = !text.status; status.textContent = text.status; }
        if (box) drawPie(box, state.kind === 'ok' ? state.shares : [], colors);
      },
    });
  }

  // Bar charts (#160, #364): <figure data-active-chart="bars"> with <li data-active-bar="expr"> rows, or with
  // data-active-bar-stack, rows of <span data-active-segment="expr"> parts. show= hides a bar or a segment.
  for (const fig of all<HTMLElement>('figure[data-active-chart="bars"]')) {
    const parsed = parseFormat(fig.dataset.activeFormat);
    const format: Format = typeof parsed === 'string' ? { kind: 'auto' } : parsed;
    const rawMax = Number(fig.dataset.activeBarMax);
    const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : undefined;
    const direction: BarDirection = fig.dataset.activeBarDirection === 'up' ? 'up' : 'right';
    const showOf = (el: HTMLElement) => (el.dataset.activeShow !== undefined ? session.compile(el.dataset.activeShow, 'value') : undefined);
    // Generated bars (#365): the figure carries the row generator and the template; rows are rebuilt on every change.
    if (fig.dataset.activeRowFrom !== undefined || fig.dataset.activeRowRows !== undefined) {
      const spec = rowSpec(fig);
      const label = parseLabelTemplate(fig.dataset.activeRowLabel);
      const list = fig.querySelector<HTMLElement>('.active-bars-list');
      if (!spec || !label || !list) continue;
      const key = [...fig.querySelectorAll<HTMLElement>('.active-bars-key > li')];
      const stacked = fig.dataset.activeBarStack !== undefined;
      const template: BarsTemplate = {
        label, ...(fig.dataset.activeRowShow !== undefined ? { show: fig.dataset.activeRowShow } : {}),
        ...(stacked
          ? { segments: key.map((li, s) => ({ label: li.querySelector('.active-chart-label')?.textContent ?? '', value: li.dataset.activeSegment ?? '', color: sliceColor(s, Number(li.dataset.activeColor)), ...(li.dataset.activeShow !== undefined ? { show: li.dataset.activeShow } : {}) })) }
          : { value: fig.dataset.activeBar ?? '', color: sliceColor(0, Number(fig.dataset.activeBarColor)) }),
      };
      const stack: BarStack = fig.dataset.activeBarStack === 'percent' ? 'percent' : 'sum';
      const rawLabels = fig.dataset.activeBarLabels;
      const labels = stacked ? (rawLabels && STACK_LABELS.includes(rawLabels as StackLabels) ? rawLabels as StackLabels : 'total') : (rawLabels && BAR_LABELS.includes(rawLabels as BarLabels) ? rawLabels as BarLabels : 'value');
      const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
      const rows = session.compileRows({ ...rowsSpec(spec, barsCells(template)), displayColumns: barsLabelCells(template), missing: barsMissingCells(template) });
      views.push({
        el: fig, deps: rows.deps,
        update: () => {
          const built = generatedBars(template, rows.evaluate(spec.limit, spec.every), { stack, labels, format, locale: ctx.locale, max, limit: spec.limit, hasUntil: spec.until !== undefined }, ctx.textOutput, fig);
          const items = built.items.map(item => fromPiece(list.ownerDocument, item) as HTMLElement);
          items.forEach((li, b) => {
            const track = li.querySelector<HTMLElement>('.active-bar-track');
            if (track && built.tracks[b]) drawBar(track, built.tracks[b], built.zero, direction, stacked);
          });
          list.replaceChildren(...items);
          list.hidden = built.empty;
          // The values the server would draw from, so the page stays the same HTML as a fresh render.
          if (built.values !== undefined) fig.dataset.activeBarValues = built.values;
          else delete fig.dataset.activeBarValues;
          key.forEach((li, s) => { li.hidden = !built.key[s]; });
          if (status) { status.hidden = !built.status; status.textContent = built.status; }
        },
      });
      continue;
    }
    // With show=, every bar may be hidden (#372): the list is hidden then, and the status says so.
    const list = fig.querySelector<HTMLElement>('.active-bars-list');
    const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
    const showEmpty = (empty: boolean) => {
      if (!status || !list) return;
      list.hidden = empty;
      status.hidden = !empty;
      status.textContent = empty ? NOTHING_SHOWN : '';
    };
    const rawStack = fig.dataset.activeBarStack;
    if (rawStack === undefined) {
      const rows = [...fig.querySelectorAll<HTMLElement>('li[data-active-bar]')];
      const compiled = rows.map(li => session.compile(li.dataset.activeBar ?? '', 'value', undefined, SHOWS_MISSING));
      const shows = rows.map(showOf);
      const rawLabels = fig.dataset.activeBarLabels as BarLabels | undefined;
      const labels: BarLabels = rawLabels && BAR_LABELS.includes(rawLabels) ? rawLabels : 'value';
      const colors = rows.map(li => sliceColor(0, Number(li.dataset.activeBarColor)));
      views.push({
        el: fig, deps: new Set([...compiled, ...shows].flatMap(c => (c ? [...c.deps] : []))),
        update: () => {
          const showResults = shows.map(c => c?.evaluate());
          const visible = showResults.map(shownBy);
          const state = barState(compiled.map(c => c.evaluate()), visible);
          const texts = barTexts(state, rows.length, format, ctx.locale, visible);
          const layout = state.kind === 'ok' ? shownBarLayout(state.values, max, visible) : undefined;
          rows.forEach((li, i) => {
            li.hidden = !visible[i];
            const value = li.querySelector<HTMLElement>('.active-chart-share');
            if (value) {
              const failed = state.kind === 'error' && state.index === i;
              // A show= that failed keeps the bar shown; its text says so.
              const r = showResults[i];
              const problem = !failed && r?.kind === 'error';
              const message = problem ? `⚠ show: ${r.message}` : texts[i]!;
              if (value.textContent !== message) value.textContent = message;
              value.classList.toggle('active-error', failed || problem);
              // labels=none hides the value from sight, not from screen readers; an error or a missing number stays visible.
              value.classList.toggle('active-visually-hidden', !failed && !problem && barTextHidden(labels, false, message));
            }
            const track = li.querySelector<HTMLElement>('.active-bar-track');
            const bar = layout?.bars[i];
            if (track) drawBar(track, bar ? [{ ...bar, color: colors[i]! }] : undefined, layout?.zero, direction);
          });
          showEmpty(!visible.some(Boolean));
        },
      });
      continue;
    }
    const stack: BarStack = rawStack === 'percent' ? 'percent' : 'sum';
    const rawLabels = fig.dataset.activeBarLabels as StackLabels | undefined;
    const labels: StackLabels = rawLabels && STACK_LABELS.includes(rawLabels) ? rawLabels : 'total';
    const rows = [...(list?.children ?? [])].filter((el): el is HTMLElement => el.tagName === 'LI');
    const bars = rows.map(li => {
      const parts = [...li.querySelectorAll<HTMLElement>('[data-active-segment]')];
      return {
        li, show: showOf(li), parts, track: li.querySelector<HTMLElement>('.active-bar-track'), total: li.querySelector<HTMLElement>('.active-chart-share'),
        compiled: parts.map(el => session.compile(el.dataset.activeSegment ?? '', 'value', undefined, SHOWS_MISSING)), shows: parts.map(showOf),
        colors: parts.map((el, s) => sliceColor(s, Number(el.dataset.activeColor))),
      };
    });
    const key = [...fig.querySelectorAll<HTMLElement>('.active-bars-key > li')];
    const segmentLabels = key.map(li => li.querySelector<HTMLElement>('.active-chart-label'));
    if (!bars.every(bar => bar.parts.length === key.length)) continue;
    addReader({
      // A segment label with live values (#240) is part of every bar's text, so the chart follows it too.
      el: fig, deps: new Set([...bars.flatMap(bar => [bar.show, ...bar.compiled, ...bar.shows].flatMap(c => (c ? [...c.deps] : []))), ...liveDeps(segmentLabels)]),
      update: () => {
        // Read now: the value views, which run first, have already updated the labels' live values.
        const names = segmentLabels.map(el => el?.textContent ?? '');
        const barShows = bars.map(bar => bar.show?.evaluate());
        const segShows = bars.map(bar => bar.shows.map(c => c?.evaluate()));
        const visible = bars.map((_, b) => segShows[b]!.map(r => shownBy(barShows[b]) && shownBy(r)));
        const state = stackState(bars.map(bar => bar.compiled.map(c => c.evaluate())), visible, stack);
        const texts = stackTexts(state, visible, names, stack, format, ctx.locale);
        const layout = state.kind === 'ok' ? stackLayout(state.values, visible, stack, max) : undefined;
        key.forEach((li, s) => { li.hidden = !visible.some(row => row[s]); });
        // A bar with every segment hidden is hidden as a whole (#372).
        // Hidden when every segment is hidden, unless the bar's own show= failed (#374 review).
        const rowShown = visible.map((row, b) => row.some(Boolean) || barShows[b]?.kind === 'error');
        bars.forEach((bar, b) => {
          bar.li.hidden = !rowShown[b];
          bar.parts.forEach((el, s) => {
            el.hidden = !shownBy(segShows[b]![s]);
            const text = texts.parts[b]![s]!;
            if (el.textContent !== text) el.textContent = text;
          });
          if (bar.total) {
            const failed = state.kind === 'error' && state.bar === b;
            // A show= that failed keeps its item shown; the bar's text says so.
            const barShow = barShows[b];
            const segError = segShows[b]!.findIndex(r => r?.kind === 'error');
            const problem = failed ? undefined : barShow?.kind === 'error' ? `show: ${barShow.message}` : segError >= 0 ? `${names[segError]}: show: ${(segShows[b]![segError] as { message: string }).message}` : undefined;
            const message = problem ? `⚠ ${problem}` : texts.totals[b]!;
            if (bar.total.textContent !== message) bar.total.textContent = message;
            bar.total.classList.toggle('active-error', failed || !!problem);
            bar.total.classList.toggle('active-visually-hidden', !failed && !problem && barTextHidden(labels, true, message));
            // A total too large for a number has no text, and then no "; total" before it (#372).
            const prefix = bar.total.previousElementSibling as HTMLElement | null;
            if (prefix) prefix.hidden = state.kind === 'ok' && rowShown[b]! && !message;
          }
          if (bar.track) drawBar(bar.track, layout && !bar.li.hidden ? layout.bars[b]!.map(part => ({ ...part, color: bar.colors[part.segment]! })) : undefined, layout?.zero, direction, true);
        });
        showEmpty(!rowShown.some(Boolean));
      },
    }, segmentLabels);
  }

  // Chart titles with live values (#240): the value views update the caption, and the chart's name follows it. The
  // view is on the caption, since a figure's own view tracks the figure's visibility.
  for (const fig of all<HTMLElement>('figure[data-active-chart="pie"], figure[data-active-chart="bars"]')) {
    const caption = fig.querySelector<HTMLElement>(':scope > figcaption');
    const named = fig.querySelector<HTMLElement>(':scope > .active-pie-graphic, :scope > .active-bars-list');
    if (!caption || !named || !caption.querySelector('[data-active-value]')) continue;
    const what = fig.dataset.activeChart === 'pie' ? 'Pie chart' : 'Bar chart';
    addReader({
      el: caption, deps: new Set(liveDeps([caption])),
      update: () => { named.setAttribute('aria-label', `${what}: ${caption.textContent ?? ''}`); },
    }, [caption]);
  }

  // Generated tables (#365): <div data-active-chart="table" data-active-row-from|next|until|limit|every> with one
  // <th data-active-cell="expr"> per column. The rows are rebuilt from the shared generator code on every change.
  // A column's units (#607) and tone conditions (#605) are on its header cell, read once here; the caption is constant and never rewritten.
  for (const box of all<HTMLElement>('[data-active-chart="table"]')) {
    const spec = rowSpec(box);
    const body = box.querySelector('tbody');
    const status = box.querySelector<HTMLElement>(':scope > .active-chart-status');
    if (!spec || !body) continue;
    const heads = [...box.querySelectorAll<HTMLElement>('thead th[data-active-cell]')];
    const formats = heads.map(th => formatOf(th.dataset.activeFormat ?? box.dataset.activeFormat));
    const units = heads.map(th => cellUnits(th.dataset.activeCellPrefix, th.dataset.activeCellSuffix));
    const tones = heads.map(({ dataset: { activeCellGood: good, activeCellBad: bad } }) => (good || bad ? { ...(good ? { good } : {}), ...(bad ? { bad } : {}) } : undefined));
    const cells = [...heads.map(th => th.dataset.activeCell ?? ''), ...toneCells(tones)];
    const { activeSortBy, activeOrder } = box.dataset;
    const order = activeSortBy && (activeOrder === 'asc' || activeOrder === 'desc') ? activeOrder : undefined;
    if (order && activeSortBy) cells.push(activeSortBy);
    const rows = session.compileRows({ ...rowsSpec(spec, cells), displayColumns: heads.length, missing: heads.length });
    views.push({
      el: box, deps: rows.deps,
      update: () => {
        const built = generatedTable(rows.evaluate(spec.limit, spec.every), formats, ctx.locale, spec.limit, spec.until !== undefined, order, ctx.textOutput, box, units, tones);
        body.replaceChildren(...built.rows.map(row => fromPiece(body.ownerDocument, row)));
        if (status) { status.hidden = !built.status; status.textContent = built.status; }
      },
    });
  }

  // Generated line charts (#365): <figure data-active-chart="line" data-active-row-*> with the x and series expressions
  // on the data table's column headers and each series' color and show= on its legend entry. Everything that depends
  // on values (axis labels, plot, table rows, hidden series, status) is rebuilt from the shared generator code.
  for (const fig of all<HTMLElement>('figure[data-active-chart="line"]')) {
    const spec = rowSpec(fig);
    const heads = [...fig.querySelectorAll<HTMLElement>('.active-line-data thead th')];
    const key = [...fig.querySelectorAll<HTMLElement>('.active-line-key > li')];
    const yAxis = fig.querySelector<HTMLElement>('.active-line-y');
    const xAxis = fig.querySelector<HTMLElement>('.active-line-x');
    const graph = fig.querySelector<HTMLElement>('.active-line-graph');
    const body = fig.querySelector<HTMLElement>('.active-line-data tbody');
    const status = fig.querySelector<HTMLElement>(':scope > .active-chart-status');
    if (!spec || !yAxis || !xAxis || !graph || !body || heads.length !== key.length + 1 || !key.length) continue;
    const [xHead, ...seriesHeads] = heads as [HTMLElement, ...HTMLElement[]];
    const series = key.map((li, s) => ({ label: seriesHeads[s]!.textContent ?? '', value: seriesHeads[s]!.dataset.activeCell ?? '', color: sliceColor(s, Number(li.dataset.activeColor)), ...(li.dataset.activeShow !== undefined ? { show: li.dataset.activeShow } : {}) }));
    const template: LineTemplate = { ...(xHead.dataset.activeCell !== undefined ? { x: xHead.dataset.activeCell } : {}), series };
    const end = (raw: string | undefined) => { const n = raw === undefined ? NaN : Number(raw); return Number.isFinite(n) ? n : undefined; };
    const min = end(fig.dataset.activeMin), max = end(fig.dataset.activeMax);
    const options = { format: formatOf(fig.dataset.activeFormat), xformat: formatOf(xHead.dataset.activeFormat), locale: ctx.locale, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), limit: spec.limit, hasUntil: spec.until !== undefined };
    const rows = session.compileRows({ ...rowsSpec(spec, lineCells(template)), missing: true });
    const shows = template.series.map(s => (s.show !== undefined ? session.compile(s.show, 'value') : undefined));
    addReader({
      // Series labels with live values (#240) name a series in the status text, so they are read on every update.
      el: fig, deps: new Set([...rows.deps, ...shows.flatMap(c => [...(c?.deps ?? [])]), ...liveDeps(seriesHeads)]),
      update: () => {
        const doc = fig.ownerDocument;
        series.forEach((s, i) => { s.label = seriesHeads[i]!.textContent ?? ''; });
        const built = generatedLine(template, rows.evaluate(spec.limit, spec.every), shows.map(c => c?.evaluate()), options);
        yAxis.replaceChildren(...built.yLabels.map(p => fromPiece(doc, p)));
        xAxis.replaceChildren(...built.xLabels.map(p => fromPiece(doc, p)));
        graph.replaceChildren(...(built.drawing ? [fromSvgPiece(doc, built.drawing)] : []));
        body.replaceChildren(...built.rows.map(p => fromPiece(doc, p)));
        key.forEach((li, s) => { li.hidden = !built.shown[s]; seriesHeads[s]!.hidden = !built.shown[s]; });
        // The values the server would draw from, so the page stays the same HTML as a fresh render.
        if (built.values !== undefined) fig.dataset.activeLineValues = built.values;
        else delete fig.dataset.activeLineValues;
        if (status) { status.hidden = !built.status; status.textContent = built.status; }
      },
    }, seriesHeads);
  }

  // Flowcharts (#162): <figure data-active-chart="flow">. The layout never changes after render; the runtime
  // toggles active-flow-on on every element with data-active-flow-on, and on the SVG edge its data-active-flow-edge
  // names. {{…}} in labels are ordinary value views (above).
  for (const fig of all<HTMLElement>('figure[data-active-chart="flow"]')) {
    const grid = fig.querySelector<HTMLElement>('.active-flow-grid');
    if (grid && !grid.querySelector('svg')) drawFlow(fig, grid);
    const items = [...fig.querySelectorAll<HTMLElement>('[data-active-flow-on]')].map(el => ({
      el, compiled: session.compile(el.dataset.activeFlowOn ?? '', 'value'), edge: el.dataset.activeFlowEdge,
    }));
    if (!items.length) continue;
    const lines = grid ? [...grid.querySelectorAll<SVGGElement>('.active-flow-svg > .active-flow-edge')] : [];
    views.push({
      el: fig, deps: new Set(items.flatMap(item => [...item.compiled.deps])),
      update: () => {
        for (const { el, compiled, edge } of items) {
          const r = compiled.evaluate();
          const on = r.kind === 'value' && r.value !== 0;
          el.classList.toggle('active-flow-on', on);
          if (edge !== undefined && /^\d{1,2}$/.test(edge)) lines[Number(edge)]?.classList.toggle('active-flow-on', on);
        }
      },
    });
  }

  // Formulas: <span|div data-active-tex="…{{expr}}…">, only those that use values.
  for (const el of all<HTMLElement>('[data-active-tex]')) {
    const tex = el.dataset.activeTex ?? '';
    const exprs = placeholders(tex).map(e => session.compile(e, 'math', undefined, SHOWS_MISSING));
    if (!exprs.length && !el.closest('[data-active-when]')) continue;
    const deps = new Set(exprs.flatMap(c => [...c.deps]));
    const display = el.dataset.activeDisplay === 'true';
    views.push({
      el, deps,
      update: () => {
        ctx.math(el, substitute(tex, exprs.map(c => c.evaluate()), ctx.locale), display);
      },
    });
  }

  const conditions = all<HTMLElement>('[data-active-when]').map(el => ({ el, compiled: session.compile(el.dataset.activeWhen ?? '', 'when') }));
  const wasVisible = new WeakMap<HTMLElement, boolean>();
  // Overflow depends on other views' byte use, even for an otherwise constant expression.
  const blocked = (el: HTMLElement): boolean => el.classList.contains('active-text-limit')
    || (el.dataset.activeChart === 'table' && !!el.querySelector('tbody .active-text-limit'))
    || (el.dataset.activeRowLabel !== undefined && !!el.querySelector('.active-bars-list .active-text-limit'));
  for (const v of views) {
    wasVisible.set(v.el, !v.el.closest('[data-active-when][hidden]'));
    if (blocked(v.el)) ctx.textRetries.add(v);
  }
  // Views the page's step limit (#661) stopped, with the part of the steps used before each: another pass tries a view
  // again, after its own, if it comes to it with more steps left. A render that ran out doesn't say where, so then it
  // is all of them.
  const unfinished = new Map<View, number>(ctx.unfinished ? views.map(v => [v, Infinity]) : []);
  const update = (v: View): void => {
    const used = pageStepsUsed();
    v.update();
    if (pageStepsUsed() >= 1) unfinished.set(v, used);
    else unfinished.delete(v);
    if (blocked(v.el)) ctx.textRetries.add(v);
    else ctx.textRetries.delete(v);
  };
  // Always initialize a control's live disabled state on first visibility, including at mount. Controls go first: one
  // that ran out of the page's steps would stay disabled.
  views.unshift(...controlViews);
  const refresh = (changed: ReadonlySet<string>, initial = false): void => {
    for (const { el, compiled } of conditions) {
      const parent = el.parentElement?.closest('[data-active-when]');
      let depth = 1;
      for (let p = parent; p; p = p.parentElement?.closest('[data-active-when]') ?? null) depth++;
      const allowed = !el.parentElement?.closest('[data-active-when][hidden]') && depth <= 8 && el.dataset.activeWhenDisabled !== 'true';
      const r = allowed ? compiled.evaluate() : undefined;
      const problem = r?.kind === 'error' ? r.message : undefined;
      el.hidden = !allowed || r?.kind !== 'value' || r.value === 0;
      const error = ctx.conditionErrors.get(el.dataset.activeWhenId);
      if (error) { error.hidden = !problem; error.textContent = problem ? `⚠ ${problem}` : ''; }
    }
    // Release old text for every changed view first. Two outputs exchanging a short
    // and a long value must fit independently of which one renders first.
    const before = ctx.textOutput.retainedBytes;
    const pending: View[] = [];
    for (const v of views) {
      const visible = !v.el.closest('[data-active-when][hidden]');
      if (visible && (!wasVisible.get(v.el) || (!initial && intersects(v.deps, changed)))) {
        ctx.textOutput.release(v.el);
        pending.push(v);
      }
      wasVisible.set(v.el, visible);
    }
    // Views stopped by the page's limit are tried again in page order, after the changed ones. A chart named by a live
    // label is drawn once, after its labels: a second drawing could run out of steps where the first did not.
    const drawn = new Set(pending);
    const retry = (v: View, stoppedAt: number): void => {
      if (pageStepsUsed() >= 1 || pageStepsUsed() >= stoppedAt || drawn.has(v) || v.el.closest('[data-active-when][hidden]')) return;
      ctx.textOutput.release(v.el);
      update(v);
      for (const reader of v.readers ?? []) if (!drawn.has(reader) && !unfinished.has(reader)) unfinished.set(reader, Infinity);
    };
    if (!initial) for (const [v, stoppedAt] of [...unfinished]) {
      if (!v.readers?.some(reader => drawn.has(reader))) continue;
      retry(v, stoppedAt);
      drawn.add(v);
    }
    for (const v of pending) update(v);
    if (!initial && unfinished.size) for (const v of views) {
      const stoppedAt = unfinished.get(v);
      if (stoppedAt !== undefined) retry(v, stoppedAt);
    }
    // One pass only, across the document and its quiz scopes. Retry previously blocked
    // views when an unrelated edit frees space, without rerunning successful bindings.
    if (ctx.textOutput.retainedBytes < before && ctx.textRetries.size) {
      const refreshed = new Set(pending);
      const readers = new Set<View>();
      for (const v of ctx.textRetries) {
        if (refreshed.has(v) || v.el.closest('[data-active-when][hidden]')) continue;
        ctx.textOutput.release(v.el);
        update(v);
        for (const reader of v.readers ?? []) readers.add(reader);
      }
      for (const reader of readers) update(reader);
    }
  };
  return {
    deps: new Set([...views.flatMap(v => [...v.deps]), ...conditions.flatMap(c => [...c.compiled.deps])]),
    refresh,
  };
}

/** How many times the page repeats a live value's text: a stacked chart's legend names each segment, and so does every bar's text. */
function textCopies(el: HTMLElement): number {
  const fig = el.closest('.active-bars-key')?.closest('figure');
  return fig ? 1 + fig.querySelectorAll('.active-bars-list > li').length : 1;
}

function showResult(el: HTMLElement, result: ScalarResult, format: Format, locale: string | undefined, units?: CellUnits): void {
  const text = result.kind === 'none' ? MISSING_TEXT : result.kind === 'string' ? result.value : result.kind === 'value' ? cellText(result.value, format, locale, units) : `⚠ ${result.message}`;
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('active-error', result.kind === 'error');
}

export { inspectQuizManifest, type QuizManifestInspection } from './quiz-manifest.js';
export { compileQuizManifest, type QuizCompilation } from './quiz-compile.js';
export { checkQuizGroup, type QuizResponses, type QuizGroupCheck } from './quiz-check.js';
export type { CompletedQuizAttempt, CompletedQuizResponse } from './quiz-attempt.js';
export type { QuizSeedSource } from './quiz-ui.js';
export type { QuizState, QuizGroupState, QuizResponseState } from './quiz-state.js';
export { ACTIVE_STYLES, activeStyle, type ActiveStyle } from './styles.js';
