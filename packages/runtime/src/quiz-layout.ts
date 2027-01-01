import type { PlannedGroup } from './quiz-plan.js';

/**
 * Where a group's parts stand (#301): before Start, an intro line and the button stand where the first question starts
 * and the questions are hidden; after it, the button is back at its authored place.
 */
export type QuizLayout = {
  /** What the button says to start again. */
  readonly retakeLabel: string;
  /** Not started: the intro and Start. */
  showIdle(): void;
  /** Started: the questions and Check. */
  showQuestions(): void;
  /** Checked: the button offers Retake. */
  offerRetake(): void;
  /** Say, or stop saying, that the attempt uses older values than the document shows. */
  setStale(stale: boolean): void;
  destroy(): void;
};

export function createQuizLayout({ group, submit, button, questions }: Pick<PlannedGroup, 'group' | 'submit' | 'button' | 'questions'>): QuizLayout {
  const doc = submit.ownerDocument;
  // A comment marks the submit block's authored place, where it returns at Start.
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
  const checkLabel = button.dataset.activeQuizLabel || button.textContent || 'Check';
  const startLabel = button.dataset.activeQuizStart || 'Start';
  const retakeLabel = button.dataset.activeQuizRetake || 'Retake';
  return {
    retakeLabel,
    showIdle: () => {
      for (const el of questions) el.hidden = true;
      intro.hidden = false;
      intro.after(submit);
      button.textContent = startLabel;
    },
    showQuestions: () => {
      for (const el of questions) el.hidden = false;
      intro.hidden = true;
      marker.after(submit);
      button.textContent = checkLabel;
    },
    offerRetake: () => { button.textContent = retakeLabel; },
    setStale: stale => {
      if (note.hidden === !stale) return;
      note.hidden = !stale;
      note.textContent = stale ? 'This quiz uses the values from when you started. Retake to use the new ones.' : '';
    },
    destroy: () => {
      // Restore the authored submit position before a host mounts this same DOM again (#304).
      // Keep the marker until after moving the submit: idle layout has moved it before the questions.
      marker.after(submit);
      marker.remove();
      intro.remove();
      note.remove();
    },
  };
}
