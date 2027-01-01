import type { PlannedGroup } from './quiz-plan.js';
import type { SavedResponse } from './quiz-restore.js';
import type { QuizResponseState } from './quiz-state.js';

/** The answer fields and choices of a quiz group. */
export type QuizAnswers = {
  /** The controls in on-screen order (a shuffle reorders choices), so Start and Retake focus the first one shown. */
  controls(): HTMLInputElement[];
  /** Accepted responses, or the numeric field whose text is not a number. */
  read(): { responses: Map<string, number | readonly string[]> } | { problem: HTMLInputElement | undefined };
  /** What the reader entered, as it is saved: raw text, choices in manifest order. */
  capture(): QuizResponseState[];
  /** Enter saved responses. */
  write(saved: ReadonlyMap<string, SavedResponse>): void;
  /** Empty and unlock every control. */
  clear(): void;
  /** Disable every control. */
  lock(): void;
};

export function createQuizAnswers({ group, questions, answers, choices }: Pick<PlannedGroup, 'group' | 'questions' | 'answers' | 'choices'>): QuizAnswers {
  const choiceEls = (id: string) => choices.get(id) ?? [];
  const controls = (): HTMLInputElement[] => group.questions.flatMap((question, index) => question.type === 'number'
    ? [answers.get(question.id)].filter((el): el is HTMLInputElement => !!el)
    : [...questions[index]!.querySelectorAll<HTMLInputElement>('input[data-active-choice]')].filter(el => el.dataset.activeChoice === question.id));
  return {
    controls,
    read: () => {
      const accepted = new Map<string, number | readonly string[]>();
      for (const question of group.questions) {
        if (question.type === 'number') {
          const input = answers.get(question.id);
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
    },
    capture: () => group.questions.map((question): QuizResponseState => question.type === 'number'
      ? { questionId: question.id, type: 'number', text: answers.get(question.id)?.value ?? '' }
      : { questionId: question.id, type: question.type,
          choices: question.choices.filter(choice => choiceEls(question.id).some(el => el.value === choice.id && el.checked)).map(choice => choice.id) }),
    write: saved => {
      for (const question of group.questions) {
        const response = saved.get(question.id);
        if (!response) continue;
        if ('text' in response) { const input = answers.get(question.id); if (input) input.value = response.text; }
        else for (const el of choiceEls(question.id)) el.checked = response.choices.includes(el.value);
      }
    },
    clear: () => {
      for (const control of controls()) {
        control.disabled = false;
        if (control.type === 'text') control.value = '';
        else control.checked = false;
      }
    },
    lock: () => { for (const control of controls()) control.disabled = true; },
  };
}
