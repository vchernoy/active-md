import { createSession, withinPage, type InputValue, type Limits, type Program, type Session } from '@vchernoy/calc';
import type { MathOutput } from '@vchernoy/remark-active/tex';
import { bindActionButtons } from './action-buttons.js';
import { createControlMessages } from './control-messages.js';
import { createScalarSync, createSelectionSync } from './control-sync.js';
import { disabledViews } from './disabled-views.js';
import { collectDocumentControls } from './document-controls.js';
import { findDoc, readDocumentProgram } from './document-program.js';
import { guardChanges, guardSet } from './guarded-session.js';
import { applyInitialInputs } from './initial-inputs.js';
import { createMathQueue, type Katex } from './math-queue.js';
import type { CompletedQuizAttempt } from './quiz-attempt.js';
import { EMPTY_QUIZ_STATE, type QuizState } from './quiz-state.js';
import { mountQuizzes, planQuizzes, type QuizSeedSource } from './quiz-ui.js';
import { bindControls } from './bind-controls.js';
import { buildScope, type Scope, type ScopeContext } from './scope.js';
import { watchScrollers } from './scrollers.js';
import { pageTextOutput } from './text-output.js';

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

const NOTHING: ReadonlySet<string> = new Set();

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
  const found = collectDocumentControls(doc, program, true);
  const messages = createControlMessages();
  const scalars = createScalarSync(session, found, messages);
  const selections = createSelectionSync(session, found, messages);
  guardSet(session, found);
  // Quiz groups that fit the manifest own their questions' bindings (#301): plan them before anything evaluates.
  const plan = options.quiz !== undefined ? planQuizzes(doc, options.quiz, session) : undefined;
  guardChanges(session, found, plan?.seeds ?? NOTHING, name => {
    scalars.show(name);
    selections.show(name);
  });
  const claimed: ReadonlySet<HTMLElement> = plan?.claimed ?? new Set();
  const outsideQuizzes = (el: HTMLElement): boolean => {
    if (!claimed.size) return true;
    const question = el.closest<HTMLElement>('[data-active-question]');
    return !question || !claimed.has(question);
  };
  const initialChanges = new Set<string>();
  const stopInitialCollection = session.subscribe(changed => { for (const name of changed) initialChanges.add(name); });
  const initialAccepted = applyInitialInputs(session, program, found, options.initialInputs, plan?.seeds);
  stopInitialCollection();
  const hostValues = new Map([...session.allInputValues()].filter(([name]) => initialAccepted.has(name)));

  const cleanups: (() => void)[] = [];
  let destroyed = false;
  const formulas = createMathQueue(options.loadKatex, options.output);
  const ctx: ScopeContext = {
    textOutput: pageTextOutput(doc),
    textRetries: new Set(),
    unfinished: doc.dataset.activeUnfinished !== undefined,
    locale: options.locale,
    math: formulas.render,
    conditionErrors: new Map([...doc.querySelectorAll<HTMLElement>('[data-active-when-error]')].map(el => [el.dataset.activeWhenError, el])),
  };
  const disabled = disabledViews(session, found.controls);
  cleanups.push(disabled.restore);
  const documentScope = buildScope([doc], session, ctx, outsideQuizzes, disabled.views);
  /** Quiz group scopes: their own sessions drive them, but document conditions can hide or show them. */
  const groupScopes: Scope[] = [];
  const refresh = (changed: ReadonlySet<string>, initial = false): void => withinPage(options.limits, () => {
    documentScope.refresh(changed, initial);
    for (const scope of groupScopes) scope.refresh(NOTHING);
  });
  refresh(initialChanges, initialChanges.size === 0);

  const buttons = bindActionButtons(doc, session);
  cleanups.push(session.subscribe(changed => {
    buttons.clearRejected();
    refresh(changed);
    // Public session setters/reset must update controls too. Preserve the active edit's
    // text/caret; peers and programmatic changes show the accepted model value.
    for (const name of changed) { scalars.changed(name); selections.changed(name); }
  }), buttons.destroy);
  const controls = bindControls(found, { session, locale: options.locale, messages, scalars, selections, initial: hostValues });
  cleanups.push(controls.destroy);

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
    settled: formulas.settled,
    resetInputs: () => {
      if (destroyed) return;
      session.reset();
      // Even if the model already equals defaults, invalid unfinished control text
      // and its browser validity state must be reset explicitly.
      scalars.showAll();
      selections.showAll();
      buttons.clearRejected();
      // Every quiz group returns to Not started (#301).
      quizzes?.reset();
    },
    quizState: () => quizzes?.state() ?? EMPTY_QUIZ_STATE,
    destroy: () => {
      destroyed = true;
      formulas.stop();
      for (const c of cleanups.splice(0)) c();
    },
  };
  return { mounted, settleRestored: () => { if (controls.restored) refresh(NOTHING); }, addQuizzes };
}
