/** What the reader agrees to put in a share link beside the text. */
export type Included = { readonly values: boolean; readonly quiz: boolean };

/** The checkboxes "Include my values" and "Include my quiz answers". */
export type ShareOptions = {
  chosen(): Included;
  /** Include my quiz answers is offered only for documents with a quiz. */
  offerQuiz(quiz: { groups: readonly unknown[] } | undefined): void;
  /** Consent belongs to the source the reader opted into sharing: values (#352) and quiz answers (#338). */
  withdraw(): void;
};

/** Off on every visit (#293, #318): a reader's numbers and answers can be personal, so they travel only when asked. */
export function createShareOptions(values: HTMLInputElement, quiz: HTMLInputElement, quizLabel: HTMLElement): ShareOptions {
  const withdraw = () => {
    values.checked = false;
    quiz.checked = false;
  };
  withdraw();
  return {
    chosen: () => ({ values: values.checked, quiz: quiz.checked && !quizLabel.hidden }),
    offerQuiz(quiz) { quizLabel.hidden = !quiz?.groups.length; },
    withdraw,
  };
}
