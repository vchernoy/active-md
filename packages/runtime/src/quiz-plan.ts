import type { Session } from '@vchernoy/calc';
import type { QuizGroup } from '@vchernoy/remark-active';
import { compileQuizManifest } from './quiz-compile.js';
import { seedBounds, type SeedBounds } from './quiz-seed.js';
import { questionContent } from './quiz-state.js';

let nextQuizRadioName = 0;

/** A quiz group whose rendered controls fit the manifest: the runtime owns its questions (#301). */
export type PlannedGroup = {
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
  bounds: SeedBounds | undefined;
};

export type QuizPlan = {
  manifest: unknown;
  groups: PlannedGroup[];
  /** Question elements of mounted groups: the document session must not drive their bindings. */
  claimed: ReadonlySet<HTMLElement>;
  /** Seed inputs of mounted groups: they live only in group snapshots. */
  seeds: ReadonlySet<string>;
};

/** What a group that can't be mounted says. */
export const INERT = 'This quiz cannot be checked here.';

/** The rendered question elements and their controls, found by the ids in their markup. */
type RenderedQuestions = {
  question(id: string): HTMLElement | undefined;
  answers(id: string): HTMLInputElement[];
  choices(id: string): HTMLInputElement[];
};

function findQuestions(doc: HTMLElement): RenderedQuestions {
  // Compare dataset values rather than building selectors from host-supplied ids.
  const questions = [...doc.querySelectorAll<HTMLElement>('[data-active-question]')];
  const answers = [...doc.querySelectorAll<HTMLInputElement>('input[data-active-answer]')];
  const choices = [...doc.querySelectorAll<HTMLInputElement>('input[data-active-choice]')];
  return {
    question: id => questions.find(el => el.dataset.activeQuestion === id),
    answers: id => answers.filter(el => el.dataset.activeAnswer === id),
    choices: id => choices.filter(el => el.dataset.activeChoice === id),
  };
}

/** Radio names are assigned per mount (sanitizing would prefix authored names). */
function nameRadios(doc: Document, groups: readonly QuizGroup[], rendered: RenderedQuestions): void {
  for (const group of groups) for (const question of group.questions) {
    if (question.type !== 'single') continue;
    let name: string;
    do { name = `active-quiz-${++nextQuizRadioName}`; } while (doc.getElementsByName(name).length);
    for (const input of rendered.choices(question.id)) input.name = name;
  }
}

/**
 * A stale manifest can share ids with different controls: mount only when every question's rendered
 * controls are exactly the kind and choices the manifest describes.
 */
function fits(group: QuizGroup, rendered: RenderedQuestions): boolean {
  return group.questions.every(question => {
    if (!rendered.question(question.id)) return false;
    const answerCount = rendered.answers(question.id).length;
    const choices = rendered.choices(question.id);
    if (question.type === 'number') return answerCount === 1 && choices.length === 0;
    const kind = question.type === 'single' ? 'radio' : 'checkbox';
    const ids = choices.map(el => el.value);
    return answerCount === 0 && choices.every(el => el.type === kind) && ids.length === question.choices.length
      && new Set(ids).size === ids.length && question.choices.every(choice => ids.includes(choice.id));
  });
}

/**
 * Find the quiz groups that fit the manifest (#48) before anything evaluates, so the document session never binds
 * their questions. Groups that don't fit get a notice and stay inert, driven by the document as before. Compiles
 * against the document session only to validate; nothing is evaluated and no input changes.
 */
export function planQuizzes(doc: HTMLElement, manifest: unknown, session: Session): QuizPlan {
  const groups: PlannedGroup[] = [];
  const claimed = new Set<HTMLElement>(), seeds = new Set<string>();
  const plan: QuizPlan = { manifest, groups, claimed, seeds };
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
  const rendered = findQuestions(doc);
  nameRadios(doc.ownerDocument, compiled.manifest.groups, rendered);
  for (const submit of submits) {
    const group = compiled.manifest.groups.find(candidate => candidate.id === submit.dataset.activeQuizGroup);
    const button = submit.querySelector<HTMLButtonElement>('button.active-quiz-check');
    const status = submit.querySelector<HTMLElement>('.active-quiz-status');
    if (!group || !button || !status || groups.some(planned => planned.group === group)) continue;
    const seed = group.seed;
    const bounds = seed === undefined ? undefined : seedBounds(session, seed);
    if ((seed !== undefined && !bounds) || !fits(group, rendered)) {
      status.textContent = INERT;
      continue;
    }
    const questions = group.questions.map(question => rendered.question(question.id)!);
    for (const el of questions) claimed.add(el);
    if (seed !== undefined) seeds.add(seed);
    groups.push({
      group, submit, button, status, questions, bounds, content: questions.map(questionContent),
      answers: new Map(group.questions.filter(question => question.type === 'number').map(question => [question.id, rendered.answers(question.id)[0]!] as const)),
      choices: new Map(group.questions.filter(question => question.type !== 'number').map(question => [question.id, rendered.choices(question.id)] as const)),
    });
  }
  return plan;
}
