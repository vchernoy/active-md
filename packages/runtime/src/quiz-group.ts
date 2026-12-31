import { createSession, pageStepsUsed, structuredInputsRead, withinPage, type Limits, type Program, type Session } from '@vchernoy/calc';
import { createQuizAnswers } from './quiz-answers.js';
import { completedQuizAttempt, type CompletedQuizAttempt } from './quiz-attempt.js';
import { checkQuizGroup } from './quiz-check.js';
import { createChoiceOrder } from './quiz-choice-order.js';
import { compileQuizManifest, type QuizCompilation } from './quiz-compile.js';
import { createQuizFeedback } from './quiz-feedback.js';
import { createQuizLayout } from './quiz-layout.js';
import type { PlannedGroup } from './quiz-plan.js';
import { readSavedAttempt } from './quiz-restore.js';
import { cryptoSource, drawSeed, type QuizSeedSource } from './quiz-seed.js';
import { inputsRead, isStale, takeSnapshot, type Snapshot } from './quiz-snapshot.js';
import { freezeGroupState, quizFingerprint, type QuizGroupState } from './quiz-state.js';

/** What a quiz group needs from the mounted document. */
export type QuizGroupHost = {
  program: Program;
  /** The document's calc sources, part of each group's fingerprint. */
  calc: readonly string[];
  /** The document session: snapshots are taken from it, and it is never written. */
  session: Session;
  limits: Limits | undefined;
  source: QuizSeedSource | undefined;
  onAttempt: ((attempt: CompletedQuizAttempt) => void) | undefined;
  /** Bind the views and conditions under `roots` to `session`; returns the names they read. */
  scope(roots: HTMLElement[], session: Session): ReadonlySet<string>;
};

/** A mounted group: Not started, started or checked. */
export type MountedQuizGroup = {
  id: string;
  capture(): QuizGroupState;
  /** Restore a saved entry; false when it doesn't fit, and the group may then need a reset. */
  restore(entry: Record<string, unknown>): boolean;
  /** Back to Not started. */
  reset(): void;
  /** The document's inputs changed: say whether the attempt still uses their values. */
  inputsChanged(): void;
  destroy(): void;
};

/** A group's own calc session and what its questions read from it. */
type PreparedGroup = {
  session: Session;
  compiled: Extract<QuizCompilation, { kind: 'compiled' }>;
  /** The inputs the group reads, in declaration order. */
  inputs: string[];
};

/** Bind a group to a session of its own; undefined when it can't be checked. */
function prepareGroup({ group, questions }: PlannedGroup, manifest: unknown, host: QuizGroupHost): PreparedGroup | undefined {
  // A group evaluates the whole program again (#661).
  if (pageStepsUsed() >= 1) return undefined;
  const session = createSession(host.program, host.limits);
  const compiled = compileQuizManifest(manifest, session, group.id);
  if (compiled.kind !== 'compiled') return undefined;
  const read = new Set(host.scope(questions, session));
  for (const condition of compiled.conditions.get(group.id) ?? []) for (const name of condition.deps) read.add(name);
  for (const question of group.questions) for (const name of compiled.answers.get(question.id)?.deps ?? []) read.add(name);
  if (group.seed !== undefined) read.add(group.seed);
  // A snapshot holds numeric inputs only (#86): a group whose questions read an array input would grade
  // against its default selection, so it stays inert.
  if (structuredInputsRead(session.program, read).length) return undefined;
  return { session, compiled, inputs: inputsRead(session.program, read) };
}

/**
 * One group's Start / Check / Retake button. `changed` is called after every change by the reader; undefined when the
 * group can't be checked here.
 */
export function mountQuizGroup(planned: PlannedGroup, manifest: unknown, host: QuizGroupHost, changed: () => void): MountedQuizGroup | undefined {
  const { group, submit, button, status, questions, bounds } = planned;
  const seed = group.seed;
  const prepared = prepareGroup(planned, manifest, host);
  if (!prepared) return undefined;
  const { session, compiled, inputs } = prepared;
  const fingerprint = quizFingerprint(group, inputs, host.calc, planned.content);
  const layout = createQuizLayout(planned);
  const answers = createQuizAnswers(planned);
  const order = createChoiceOrder(planned);
  const feedback = createQuizFeedback(planned);
  let current: QuizGroupState['status'] = 'idle';
  let snapshot: Snapshot | undefined;

  const seedValue = (): number | undefined => seed === undefined ? undefined : snapshot?.get(seed);
  /** Put a snapshot into the group's session; on failure the session goes back to defaults. */
  const apply = (next: Snapshot): boolean => {
    const applied = session.batch(() => [...next].every(([name, value]) => session.set(name, value) === undefined));
    if (!applied) session.reset();
    return applied;
  };
  const inputsChanged = (): void =>
    layout.setStale(current !== 'idle' && !!snapshot && isStale(snapshot, host.session.inputValues(), seed));
  /** Open the group on a snapshot already applied: empty, unlocked fields and no feedback. */
  const open = (next: Snapshot): void => {
    snapshot = next;
    current = 'started';
    const value = seedValue();
    // Unseeded groups keep the authored order.
    if (value !== undefined) order.shuffle(value);
    feedback.clear();
    answers.clear();
    status.textContent = '';
    layout.showQuestions();
    inputsChanged();
  };
  /** Start on the document's current values, with a newly drawn seed. */
  const start = (differFrom: number | undefined, failure: string): boolean => {
    const next = takeSnapshot(inputs, host.session.inputValues(), seed, () => bounds && drawSeed(host.source ?? cryptoSource, bounds, differFrom));
    if (!next || !apply(next)) {
      status.textContent = failure;
      return false;
    }
    open(next);
    answers.controls()[0]?.focus();
    return true;
  };
  /** Grade from the snapshot; returns whether the group is now checked. `notify` is false while restoring. */
  const grade = (notify: boolean): boolean => {
    const given = answers.read();
    if ('problem' in given) {
      status.textContent = 'Enter a number for each numeric answer, or leave it empty.';
      given.problem?.setAttribute('aria-invalid', 'true');
      if (notify) given.problem?.focus();
      return false;
    }
    const result = withinPage(host.limits, () => checkQuizGroup(compiled, group.id, given.responses));
    if (result.kind === 'hidden') { status.textContent = 'This quiz is not shown.'; return false; }
    if (result.kind === 'invalid') { status.textContent = 'This quiz could not be checked.'; return false; }
    feedback.clear();
    feedback.show(result);
    answers.lock();
    current = 'checked';
    layout.offerRetake();
    // Notify last: even a throwing/reentrant host sees a fully checked UI and detached data.
    if (notify && host.onAttempt) {
      const attempt = completedQuizAttempt(group, 1, given.responses, result, seedValue(), [...snapshot ?? []]);
      try { host.onAttempt(attempt); } catch { /* Host notification failure must not break checking. */ }
    }
    return true;
  };
  const reset = (): void => {
    const focused = submit.ownerDocument.activeElement;
    const hadFocus = !!focused && (submit.contains(focused) || questions.some(el => el.contains(focused)));
    current = 'idle';
    snapshot = undefined;
    session.reset();
    feedback.clear();
    answers.clear();
    status.textContent = '';
    layout.showIdle();
    inputsChanged();
    if (hadFocus) button.focus();
  };

  const act = (): boolean => {
    if (current === 'idle') return start(undefined, 'Could not start the quiz. Try Start again.');
    if (current === 'started') return grade(true);
    // A failed draw keeps the checked attempt as it is: never reopen on a stale or biased variant.
    return start(seedValue(), `Could not start a new attempt. Try ${layout.retakeLabel} again.`);
  };
  const onClick = (): void => { if (act()) changed(); };
  const onEdit = (): void => { if (current === 'started') changed(); };
  const editEvent = (control: HTMLInputElement) => control.type === 'text' ? 'input' : 'change';
  const controls = answers.controls();
  button.addEventListener('click', onClick);
  for (const control of controls) control.addEventListener(editEvent(control), onEdit);
  layout.showIdle();
  button.disabled = false;

  return {
    id: group.id,
    inputsChanged,
    reset,
    capture: () => freezeGroupState(current === 'idle' || !snapshot
      ? { group: group.id, fingerprint, status: 'idle', inputs: [], responses: [] }
      : { group: group.id, fingerprint, status: current, inputs: [...snapshot], responses: answers.capture() }),
    restore: entry => {
      const saved = readSavedAttempt(entry, { group, fingerprint, inputs, bounds });
      if (!saved) return false;
      if (saved.status === 'idle') return true;
      if (!apply(saved.snapshot)) return false;
      open(saved.snapshot);
      answers.write(saved.responses);
      return saved.status !== 'checked' || grade(false);
    },
    // Leave the questions as authored when this mount ends (#307): feedback removed and choices in their authored
    // order, so a host mounting the same DOM again reads the same content, and its fingerprint, as the first time.
    destroy: () => {
      layout.destroy();
      feedback.clear();
      order.restore();
      button.removeEventListener('click', onClick);
      for (const control of controls) control.removeEventListener(editEvent(control), onEdit);
    },
  };
}
