import { withinPage, pageStepsUsed, structuredInputsRead, createSession, DEFAULT_LIMITS, shuffleChoiceIds, type Limits, type Program, type Session } from '@vchernoy/calc';
import type { QuizGroup } from '@vchernoy/remark-active';
import { checkQuizGroup, type QuizGroupCheck } from './quiz-check.js';
import { compileQuizManifest } from './quiz-compile.js';
import { completedQuizAttempt, type CompletedQuizAttempt } from './quiz-attempt.js';
import { freezeGroupState, MAX_RESPONSE_TEXT, questionContent, quizFingerprint, stateEntries, type QuizGroupState, type QuizResponseState, type QuizState } from './quiz-state.js';

let nextQuizRadioName = 0;

const points = (value: number): string => String(Number(value.toFixed(6)));

/**
 * A uniform integer in `[0, size)` for `size <= 2^32`. Anything else (a non-integer, out of range,
 * `undefined` or a throw) counts as a failed draw: the attempt does not start.
 */
export type QuizSeedSource = (size: number) => number | undefined;
const SEED_MAX = 4294967295;
/**
 * Choice shuffles use high counters to avoid overlapping typical low author counters.
 * These counters are also valid for `rand` and `randInt`.
 */
const SHUFFLE_DRAW_BASE = 0x40000000;
const SHUFFLE_DRAW_STRIDE = 4096;
/** Each rejection-sampling attempt succeeds with probability > 1/2, so 64 bound the work. */
const MAX_DRAW_ATTEMPTS = 64;
const cryptoSource: QuizSeedSource = size => {
  // Rejection sampling keeps the draw uniform for sizes that do not divide 2^32; never bias on exhaustion.
  const limit = Math.floor(2 ** 32 / size) * size;
  const word = new Uint32Array(1);
  for (let attempt = 0; attempt < MAX_DRAW_ATTEMPTS; attempt++) {
    crypto.getRandomValues(word);
    if (word[0]! < limit) return word[0]! % size;
  }
  return undefined;
};
/** Ask the source for a uniform integer in `[0, size)`; undefined when it fails or misbehaves. */
function draw(source: QuizSeedSource, size: number): number | undefined {
  let value: number | undefined;
  try { value = source(size); } catch { return undefined; }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < size ? value : undefined;
}

/** The integers a seed input may take: its declared range (clamped to calc's seed domain) or all seeds. */
function seedBounds(session: Session, name: string): { min: number; size: number } | undefined {
  const input = session.program.inputs.find(candidate => candidate.name === name);
  if (!input) return undefined;
  const min = Math.max(0, Math.ceil(input.range?.min ?? 0));
  const max = Math.min(SEED_MAX, Math.floor(input.range?.max ?? SEED_MAX));
  return max >= min ? { min, size: max - min + 1 } : undefined;
}

/** A quiz group whose rendered controls fit the manifest: the runtime owns its questions (#301). */
type PlannedGroup = {
  group: QuizGroup;
  submit: HTMLElement;
  button: HTMLButtonElement;
  status: HTMLElement;
  /** Question elements in manifest (document) order. */
  questions: HTMLElement[];
  answers: ReadonlyMap<string, HTMLInputElement>;
  choices: ReadonlyMap<string, HTMLInputElement[]>;
  /** Each question's content as authored (`questionContent`), read before anything changes it; part of the fingerprint. */
  content: string[];
  bounds: { min: number; size: number } | undefined;
};

export type QuizPlan = {
  manifest: unknown;
  groups: PlannedGroup[];
  /** Question elements of mounted groups: the document session must not drive their bindings. */
  claimed: ReadonlySet<HTMLElement>;
  /** Seed inputs of mounted groups: they live only in group snapshots. */
  seeds: ReadonlySet<string>;
};

const INERT = 'This quiz cannot be checked here.';

/**
 * Find the quiz groups that fit the manifest (#48) before anything evaluates, so the document session never binds
 * their questions. Groups that don't fit get a notice and stay inert, driven by the document as before. Compiles
 * against the document session only to validate; nothing is evaluated and no input changes.
 */
export function planQuizzes(doc: HTMLElement, manifest: unknown, session: Session): QuizPlan {
  const plan: QuizPlan = { manifest, groups: [], claimed: new Set(), seeds: new Set() };
  const submits = [...doc.querySelectorAll<HTMLElement>('[data-active-quiz-group]')];
  if (!submits.length) return plan;
  const compiled = compileQuizManifest(manifest, session);
  if (compiled.kind !== 'compiled') {
    for (const submit of submits) {
      const status = submit.querySelector<HTMLElement>('.active-quiz-status');
      if (status) status.textContent = INERT;
    }
    return plan;
  }
  // Compare dataset values rather than building selectors from host-supplied ids.
  const questions = [...doc.querySelectorAll<HTMLElement>('[data-active-question]')];
  const answers = [...doc.querySelectorAll<HTMLInputElement>('input[data-active-answer]')];
  const choices = [...doc.querySelectorAll<HTMLInputElement>('input[data-active-choice]')];
  const questionEl = (id: string) => questions.find(el => el.dataset.activeQuestion === id);
  const choiceEls = (id: string) => choices.filter(el => el.dataset.activeChoice === id);
  // Radio names are assigned per mount (sanitizing would prefix authored names).
  for (const group of compiled.manifest.groups) for (const question of group.questions) {
    if (question.type !== 'single') continue;
    let name: string;
    do { name = `active-quiz-${++nextQuizRadioName}`; } while (doc.ownerDocument.getElementsByName(name).length);
    for (const input of choiceEls(question.id)) input.name = name;
  }
  const claimed = plan.claimed as Set<HTMLElement>, seeds = plan.seeds as Set<string>;
  for (const submit of submits) {
    const group = compiled.manifest.groups.find(candidate => candidate.id === submit.dataset.activeQuizGroup);
    const button = submit.querySelector<HTMLButtonElement>('button.active-quiz-check');
    const status = submit.querySelector<HTMLElement>('.active-quiz-status');
    if (!group || !button || !status || plan.groups.some(planned => planned.group === group)) continue;
    const seed = group.seed;
    const bounds = seed === undefined ? undefined : seedBounds(session, seed);
    if (seed !== undefined && !bounds) {
      status.textContent = INERT;
      continue;
    }
    // A stale manifest can share ids with different controls: mount only when every question's rendered
    // controls are exactly the kind and choices the manifest describes.
    const fits = group.questions.every(question => {
      if (!questionEl(question.id)) return false;
      const answerCount = answers.filter(el => el.dataset.activeAnswer === question.id).length;
      const rendered = choiceEls(question.id);
      if (question.type === 'number') return answerCount === 1 && rendered.length === 0;
      const kind = question.type === 'single' ? 'radio' : 'checkbox';
      const ids = rendered.map(el => el.value);
      return answerCount === 0 && rendered.every(el => el.type === kind) && ids.length === question.choices.length
        && new Set(ids).size === ids.length && question.choices.every(choice => ids.includes(choice.id));
    });
    if (!fits) {
      status.textContent = INERT;
      continue;
    }
    const elements = group.questions.map(question => questionEl(question.id)!);
    for (const el of elements) claimed.add(el);
    if (seed !== undefined) seeds.add(seed);
    plan.groups.push({
      group, submit, button, status, questions: elements, bounds, content: elements.map(questionContent),
      answers: new Map(group.questions.flatMap(question => {
        const el = question.type === 'number' ? answers.find(input => input.dataset.activeAnswer === question.id) : undefined;
        return el ? [[question.id, el] as const] : [];
      })),
      choices: new Map(group.questions.filter(question => question.type !== 'number').map(question => [question.id, choiceEls(question.id)] as const)),
    });
  }
  return plan;
}

export type QuizHost = {
  program: Program;
  /** The document's calc sources, part of each group's fingerprint. */
  calc: readonly string[];
  /** The document session: snapshots are taken from it, and it is never written. */
  session: Session;
  limits: Limits | undefined;
  source: QuizSeedSource | undefined;
  onAttempt: ((attempt: CompletedQuizAttempt) => void) | undefined;
  onState: ((state: QuizState) => void) | undefined;
  /** Bind the views and conditions under `roots` to `session`; returns the names they read. */
  scope(roots: HTMLElement[], session: Session): ReadonlySet<string>;
};

export type MountedQuizzes = {
  state(): QuizState;
  /** Every group back to Not started; notifies `onState` once. */
  reset(): void;
  destroy(): void;
};

type Status = QuizGroupState['status'];
type Snapshot = ReadonlyMap<string, number>;

/** The inputs that `names` read, directly or through definitions, in declaration order. */
function inputsRead(program: Program, names: Iterable<string>): string[] {
  const definitions = new Map(program.definitions.map(definition => [definition.name, definition]));
  const seen = new Set<string>();
  const queue = [...names];
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = definitions.get(name);
    if (definition?.kind === 'value') queue.push(...definition.deps);
  }
  return program.inputs.map(input => input.name).filter(name => seen.has(name));
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * One Start / Check / Retake button per quiz group (#48, #301). The manifest comes from the host, never from
 * the HTML. At Start a group takes a snapshot of every input its questions, answers and conditions read, draws
 * its seed (if bound) and binds its questions to its own session holding that snapshot, so later input changes,
 * Reset of other values or host setters never change a started or checked attempt. Draft answers reveal
 * nothing; Check grades from the snapshot and freezes the group; Retake takes a new snapshot and reopens it.
 */
export function mountQuizzes(plan: QuizPlan, host: QuizHost, restore?: unknown): MountedQuizzes {
  const source = host.source ?? cryptoSource;
  const cleanups: (() => void)[] = [];
  type Controller = {
    id: string;
    capture(): QuizGroupState;
    restore(entry: Record<string, unknown>): boolean;
    reset(): void;
    changed(): void;
  };
  const controllers: Controller[] = [];
  let quiet = true;
  const state = (): QuizState => Object.freeze({ version: 1, groups: Object.freeze(controllers.map(controller => controller.capture())) });
  const emit = (): void => {
    if (quiet || !host.onState) return;
    const current = state();
    try { host.onState(current); } catch { /* Host notification failure must not break the quiz. */ }
  };

  for (const planned of plan.groups) {
    const { group, submit, button, status, questions, bounds } = planned;
    const seed = group.seed;
    // A group evaluates the whole program again (#661).
    if (pageStepsUsed() >= 1) { status.textContent = INERT; continue; }
    const groupSession = createSession(host.program, host.limits);
    const compiled = compileQuizManifest(plan.manifest, groupSession, group.id);
    if (compiled.kind !== 'compiled') { status.textContent = INERT; continue; }
    const read = new Set(host.scope(questions, groupSession));
    for (const condition of compiled.conditions.get(group.id) ?? []) for (const name of condition.deps) read.add(name);
    for (const question of group.questions) for (const name of compiled.answers.get(question.id)?.deps ?? []) read.add(name);
    if (seed !== undefined) read.add(seed);
    // A snapshot holds numeric inputs only (#86): a group whose questions read an array input would grade
    // against its default selection, so it stays inert.
    if (structuredInputsRead(groupSession.program, read).length) { status.textContent = INERT; continue; }
    const inputs = inputsRead(groupSession.program, read);
    const fingerprint = quizFingerprint(group, inputs, host.calc, planned.content);
    const answerEl = (id: string) => planned.answers.get(id);
    const choiceEls = (id: string) => planned.choices.get(id) ?? [];
    const doc = submit.ownerDocument;

    // Layout (#301): before Start, an intro line and the button stand where the first question starts and the
    // questions are hidden. A comment marks the submit block's authored place, where it returns at Start.
    const marker = doc.createComment(' active-quiz-submit ');
    submit.before(marker);
    const intro = doc.createElement('p');
    intro.className = 'active-quiz-intro';
    intro.textContent = `Quiz · ${group.questions.length} ${group.questions.length === 1 ? 'question' : 'questions'}`;
    const note = doc.createElement('p');
    note.className = 'active-quiz-note';
    note.setAttribute('aria-live', 'polite');
    note.hidden = true;
    questions[0]!.before(intro, note);
    // Restore the authored submit position before a host mounts this same DOM again (#304).
    // Keep the marker until after moving the submit: idle layout has moved it before the questions.
    cleanups.push(() => {
      marker.after(submit);
      marker.remove();
      intro.remove();
      note.remove();
    });

    const checkLabel = button.dataset.activeQuizLabel || button.textContent || 'Check';
    const startLabel = button.dataset.activeQuizStart || 'Start';
    const retakeLabel = button.dataset.activeQuizRetake || 'Retake';
    // Controls in on-screen order (a shuffle reorders choices), so Start and Retake focus the first one shown.
    const controls = () => group.questions.flatMap((question, index) => question.type === 'number'
      ? [answerEl(question.id)].filter((el): el is HTMLInputElement => !!el)
      : [...questions[index]!.querySelectorAll<HTMLInputElement>('input[data-active-choice]')].filter(el => el.dataset.activeChoice === question.id));
    let current: Status = 'idle';
    let snapshot: Snapshot | undefined;

    /** A new seed; on Retake it differs from the last one whenever the range allows. */
    const drawSeed = (differFrom?: number): number | undefined => {
      if (!bounds) return undefined;
      if (differFrom !== undefined && bounds.size > 1 && differFrom >= bounds.min && differFrom < bounds.min + bounds.size) {
        const offset = draw(source, bounds.size - 1);
        if (offset === undefined) return undefined;
        const value = bounds.min + offset;
        return value >= differFrom ? value + 1 : value;
      }
      const offset = draw(source, bounds.size);
      return offset === undefined ? undefined : bounds.min + offset;
    };
    /** The document's current values for the inputs the group reads, with a newly drawn seed. */
    const take = (differFrom?: number): Snapshot | undefined => {
      const values = host.session.inputValues();
      const taken = new Map<string, number>();
      for (const name of inputs) {
        const value = name === seed ? drawSeed(differFrom) : values.get(name);
        if (value === undefined) return undefined;
        taken.set(name, value);
      }
      return taken;
    };
    /** Put a snapshot into the group's session; on failure the session goes back to defaults. */
    const apply = (next: Snapshot): boolean => {
      const applied = groupSession.batch(() => [...next].every(([name, value]) => groupSession.set(name, value) === undefined));
      if (!applied) groupSession.reset();
      return applied;
    };
    /**
     * A seeded group shows each choice question's options in an order derived from the snapshot's seed
     * (reproducible, keyed by choice identity, so grading is unaffected). Labels move between their authored
     * slots, preserving any prose between choices. Unseeded groups keep the authored order.
     */
    const choiceSlots = group.questions.map((question, index) => {
      if (question.type === 'number') return [];
      const labels = choiceEls(question.id).map(input => input.closest('label'));
      return [...questions[index]!.querySelectorAll('label')].filter(label => labels.includes(label)).map(label => {
        const marker = doc.createComment(' active-quiz-choice ');
        label.before(marker);
        return { marker, label };
      });
    });
    /** Put a choice question's labels in `ids` order, one per original slot (#309). */
    const placeChoices = (index: number, ids: readonly string[]): void => {
      const question = group.questions[index]!;
      const labelOf = (id: string) => choiceEls(question.id).find(el => el.value === id)?.closest('label') ?? undefined;
      const labels = ids.map(labelOf);
      const slots = choiceSlots[index]!;
      if (labels.some(label => !label) || labels.length !== slots.length) return;
      slots.forEach(({ marker }, i) => marker.after(labels[i]!));
    };
    const orderChoices = (): void => {
      const seedValue = seed === undefined ? undefined : snapshot?.get(seed);
      if (seedValue === undefined) return;
      group.questions.forEach((question, index) => {
        if (question.type === 'number' || question.choices.length < 2) return;
        const shuffled = shuffleChoiceIds(question.choices.map(choice => choice.id), seedValue, SHUFFLE_DRAW_BASE + index * SHUFFLE_DRAW_STRIDE);
        if (shuffled.kind === 'shuffled') placeChoices(index, shuffled.ids);
      });
    };
    const clearFeedback = (): void => {
      group.questions.forEach((question, index) => {
        const el = questions[index]!;
        el.classList.remove('active-question-correct', 'active-question-incorrect');
        el.querySelector('.active-question-feedback')?.remove();
        answerEl(question.id)?.removeAttribute('aria-invalid');
      });
    };
    // Leave the questions as authored when this mount ends (#307): feedback removed and choices in their authored
    // order, so a host mounting the same DOM again reads the same content, and its fingerprint, as the first time.
    cleanups.push(() => {
      clearFeedback();
      for (const slots of choiceSlots) for (const { marker, label } of slots) {
        marker.after(label);
        marker.remove();
      }
    });
    const clearControls = (): void => {
      for (const control of controls()) {
        control.disabled = false;
        if (control.type === 'text') control.value = '';
        else control.checked = false;
      }
    };
    const show = (result: Extract<QuizGroupCheck, { kind: 'checked' }>): void => {
      for (const row of result.results) {
        const el = questions[group.questions.findIndex(question => question.id === row.questionId)];
        if (!el) continue;
        el.classList.add(row.correct ? 'active-question-correct' : 'active-question-incorrect');
        const feedback = doc.createElement('p');
        feedback.className = 'active-question-feedback';
        feedback.textContent = row.correct ? `Correct (${points(row.earned)} of ${points(row.points)})` : `Not correct (0 of ${points(row.points)})`;
        el.append(feedback);
        if (!row.correct) answerEl(row.questionId)?.setAttribute('aria-invalid', 'true');
      }
      status.textContent = `Score: ${points(result.earned)} of ${points(result.max)}`;
    };
    /** Whether the document's values for the inputs the group reads differ from its snapshot (the seed aside). */
    const changed = (): void => {
      const values = host.session.inputValues();
      const stale = current !== 'idle' && !!snapshot && [...snapshot].some(([name, value]) => name !== seed && !Object.is(values.get(name), value));
      if (note.hidden === !stale) return;
      note.hidden = !stale;
      note.textContent = stale ? 'This quiz uses the values from when you started. Retake to use the new ones.' : '';
    };
    const showIdle = (): void => {
      for (const el of questions) el.hidden = true;
      intro.hidden = false;
      intro.after(submit);
      button.textContent = startLabel;
    };
    /** Open the group on a snapshot already applied: empty, unlocked fields and no feedback. */
    const open = (next: Snapshot): void => {
      snapshot = next;
      current = 'started';
      orderChoices();
      clearFeedback();
      clearControls();
      status.textContent = '';
      for (const el of questions) el.hidden = false;
      intro.hidden = true;
      marker.after(submit);
      button.textContent = checkLabel;
      changed();
    };
    const startFrom = (differFrom: number | undefined, failure: string): boolean => {
      const next = take(differFrom);
      if (!next || !apply(next)) {
        status.textContent = failure;
        return false;
      }
      open(next);
      controls()[0]?.focus();
      return true;
    };
    /** Accepted responses, or the numeric field whose text is not a number. */
    const responses = (): { responses: Map<string, number | readonly string[]> } | { problem: HTMLInputElement | undefined } => {
      const accepted = new Map<string, number | readonly string[]>();
      for (const question of group.questions) {
        if (question.type === 'number') {
          const input = answerEl(question.id);
          const raw = input?.value.trim() ?? '';
          if (!raw) continue;
          const value = Number(raw);
          if (!Number.isFinite(value)) return { problem: input };
          accepted.set(question.id, value);
        } else {
          const chosen = choiceEls(question.id).filter(input => input.checked).map(input => input.value);
          if (chosen.length) accepted.set(question.id, chosen);
        }
      }
      return { responses: accepted };
    };
    const snapshotEntries = (): (readonly [string, number])[] => [...snapshot ?? []];
    /** Grade from the snapshot; returns whether the group is now checked. `notify` is false while restoring. */
    const grade = (notify: boolean): boolean => {
      const given = responses();
      if ('problem' in given) {
        status.textContent = 'Enter a number for each numeric answer, or leave it empty.';
        given.problem?.setAttribute('aria-invalid', 'true');
        if (notify) given.problem?.focus();
        return false;
      }
      const result = withinPage(host.limits, () => checkQuizGroup(compiled, group.id, given.responses));
      if (result.kind === 'hidden') { status.textContent = 'This quiz is not shown.'; return false; }
      if (result.kind === 'invalid') { status.textContent = 'This quiz could not be checked.'; return false; }
      clearFeedback();
      show(result);
      for (const control of controls()) control.disabled = true;
      current = 'checked';
      button.textContent = retakeLabel;
      // Notify last: even a throwing/reentrant host sees a fully checked UI and detached data.
      if (notify && host.onAttempt) {
        const attempt = completedQuizAttempt(group, 1, given.responses, result,
          seed === undefined ? undefined : snapshot?.get(seed), snapshotEntries());
        try { host.onAttempt(attempt); } catch { /* Host notification failure must not break checking. */ }
      }
      return true;
    };
    const reset = (): void => {
      const focused = doc.activeElement;
      const hadFocus = !!focused && (submit.contains(focused) || questions.some(el => el.contains(focused)));
      current = 'idle';
      snapshot = undefined;
      groupSession.reset();
      clearFeedback();
      clearControls();
      status.textContent = '';
      showIdle();
      changed();
      if (hadFocus) button.focus();
    };

    const onClick = (): void => {
      if (current === 'idle') {
        if (startFrom(undefined, 'Could not start the quiz. Try Start again.')) emit();
      } else if (current === 'started') {
        if (grade(true)) emit();
      } else {
        // A failed draw keeps the checked attempt as it is: never reopen on a stale or biased variant.
        if (startFrom(seed === undefined ? undefined : snapshot?.get(seed), `Could not start a new attempt. Try ${retakeLabel} again.`)) emit();
      }
    };
    const onEdit = (): void => { if (current === 'started') emit(); };
    button.addEventListener('click', onClick);
    cleanups.push(() => button.removeEventListener('click', onClick));
    for (const control of controls()) {
      const event = control.type === 'text' ? 'input' : 'change';
      control.addEventListener(event, onEdit);
      cleanups.push(() => control.removeEventListener(event, onEdit));
    }
    showIdle();
    button.disabled = false;

    controllers.push({
      id: group.id,
      changed,
      reset,
      capture: () => freezeGroupState(current === 'idle' || !snapshot
        ? { group: group.id, fingerprint, status: 'idle', inputs: [], responses: [] }
        : { group: group.id, fingerprint, status: current, inputs: snapshotEntries(),
            responses: group.questions.map((question): QuizResponseState => question.type === 'number'
              ? { questionId: question.id, type: 'number', text: answerEl(question.id)?.value ?? '' }
              : { questionId: question.id, type: question.type,
                  choices: question.choices.filter(choice => choiceEls(question.id).some(el => el.value === choice.id && el.checked)).map(choice => choice.id) }) }),
      restore: entry => {
        if (entry.fingerprint !== fingerprint) return false;
        const wanted = entry.status;
        if (wanted === 'idle') return true;
        if (wanted !== 'started' && wanted !== 'checked') return false;
        // The snapshot: exactly the inputs the group reads, each once, with finite values and a seed in range.
        const rawInputs = entry.inputs;
        if (!Array.isArray(rawInputs) || rawInputs.length !== inputs.length) return false;
        const next = new Map<string, number>();
        for (const pair of rawInputs.slice()) {
          if (!Array.isArray(pair) || pair.length !== 2) return false;
          const [name, value] = pair as unknown[];
          if (typeof name !== 'string' || !inputs.includes(name) || next.has(name) || typeof value !== 'number' || !Number.isFinite(value)) return false;
          if (name === seed && (!bounds || !Number.isInteger(value) || value < bounds.min || value >= bounds.min + bounds.size)) return false;
          next.set(name, value);
        }
        // Responses: known questions of the right type, each at most once; choices that exist, one for a single choice.
        const rawResponses = entry.responses;
        if (!Array.isArray(rawResponses) || rawResponses.length > group.questions.length) return false;
        const given = new Map<string, { text: string } | { choices: string[] }>();
        for (const raw of rawResponses.slice()) {
          if (!isRecord(raw)) return false;
          const question = group.questions.find(candidate => candidate.id === raw.questionId);
          if (!question || given.has(question.id) || raw.type !== question.type) return false;
          if (question.type === 'number') {
            if (typeof raw.text !== 'string' || raw.text.length > MAX_RESPONSE_TEXT) return false;
            given.set(question.id, { text: raw.text });
          } else {
            const chosen = raw.choices;
            if (!Array.isArray(chosen) || chosen.length > question.choices.length) return false;
            const ids = chosen.slice();
            if (!ids.every(id => typeof id === 'string' && question.choices.some(choice => choice.id === id)) || new Set(ids).size !== ids.length) return false;
            if (question.type === 'single' && ids.length > 1) return false;
            given.set(question.id, { choices: ids as string[] });
          }
        }
        // Inputs in declaration order, as captured.
        const ordered = new Map(inputs.map(name => [name, next.get(name)!] as const));
        if (!apply(ordered)) return false;
        open(ordered);
        for (const question of group.questions) {
          const response = given.get(question.id);
          if (!response) continue;
          if ('text' in response) { const input = answerEl(question.id); if (input) input.value = response.text; }
          else for (const el of choiceEls(question.id)) el.checked = response.choices.includes(el.value);
        }
        if (wanted === 'checked' && !grade(false)) { reset(); return false; }
        return true;
      },
    });
  }

  // Restore host state per group (#301): stale or invalid entries leave their group Not started.
  const restored = new Set<string>();
  for (const raw of stateEntries(restore, DEFAULT_LIMITS.maxDefinitions)) {
    try {
      if (!isRecord(raw) || typeof raw.group !== 'string' || restored.has(raw.group)) continue;
      const controller = controllers.find(candidate => candidate.id === raw.group);
      if (!controller) continue;
      restored.add(raw.group);
      if (!controller.restore(raw)) controller.reset();
    } catch { /* A throwing host object is an invalid entry. */ }
  }
  cleanups.push(host.session.subscribe(() => { for (const controller of controllers) controller.changed(); }));
  quiet = false;
  return {
    state,
    reset: () => {
      quiet = true;
      for (const controller of controllers) controller.reset();
      quiet = false;
      emit();
    },
    destroy: () => { quiet = true; for (const cleanup of cleanups.splice(0)) cleanup(); },
  };
}
