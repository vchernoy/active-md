import type { QuizGroupCheck } from './quiz-check.js';
import type { PlannedGroup } from './quiz-plan.js';

const points = (value: number): string => String(Number(value.toFixed(6)));

/** What Check says: a verdict under each question, the score in the group's status line, and the answers marked invalid. */
export type QuizFeedback = {
  show(result: Extract<QuizGroupCheck, { kind: 'checked' }>): void;
  /** Nothing is graded: `field` holds text that is not a number. */
  showNotANumber(field: HTMLInputElement | undefined): void;
  /** Take the verdicts and marks away; the status line keeps its text. */
  clear(): void;
};

export function createQuizFeedback({ group, questions, answers, status }: Pick<PlannedGroup, 'group' | 'questions' | 'answers' | 'status'>): QuizFeedback {
  return {
    showNotANumber: field => {
      status.textContent = 'Enter a number for each numeric answer, or leave it empty.';
      field?.setAttribute('aria-invalid', 'true');
    },
    show: result => {
      for (const row of result.results) {
        const el = questions[group.questions.findIndex(question => question.id === row.questionId)];
        if (!el) continue;
        el.classList.add(row.correct ? 'active-question-correct' : 'active-question-incorrect');
        const feedback = el.ownerDocument.createElement('p');
        feedback.className = 'active-question-feedback';
        feedback.textContent = row.correct ? `Correct (${points(row.earned)} of ${points(row.points)})` : `Not correct (0 of ${points(row.points)})`;
        el.append(feedback);
        if (!row.correct) answers.get(row.questionId)?.setAttribute('aria-invalid', 'true');
      }
      status.textContent = `Score: ${points(result.earned)} of ${points(result.max)}`;
    },
    clear: () => group.questions.forEach((question, index) => {
      const el = questions[index]!;
      el.classList.remove('active-question-correct', 'active-question-incorrect');
      el.querySelector('.active-question-feedback')?.remove();
      answers.get(question.id)?.removeAttribute('aria-invalid');
    }),
  };
}
