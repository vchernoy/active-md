import type { InputValue } from '@vchernoy/calc';
import type { Mounted } from '@vchernoy/active-runtime';

/**
 * The reader's values and quiz progress (#318) while no page is mounted: from one View to the next, or from a shared link
 * to its first View.
 */
export type ReaderProgress = {
  inputs(): ReadonlyMap<string, InputValue> | undefined;
  /** The runtime's QuizState, or what a shared link carried in its place. Untrusted: `mount` checks it. */
  quiz(): unknown;
  /**
   * They came with a shared link, and no page has accepted them yet. A failed first View must not turn the sender's
   * unvalidated data into "my" values and answers.
   */
  unaccepted(): boolean;
  /** For a page that is about to go away. */
  keep(page: Pick<Mounted, 'session' | 'quizState'>): void;
  takeFromLink(inputs: ReadonlyMap<string, InputValue> | undefined, quiz: unknown): void;
  /** A page was mounted with them, and dropped what doesn't fit its document. */
  accept(): void;
  forget(): void;
};

export function createReaderProgress(): ReaderProgress {
  const nothing = { inputs: undefined, quiz: undefined, unaccepted: false };
  let kept: { inputs: ReadonlyMap<string, InputValue> | undefined; quiz: unknown; unaccepted: boolean } = nothing;
  return {
    inputs: () => kept.inputs,
    quiz: () => kept.quiz,
    unaccepted: () => kept.unaccepted,
    keep(page) { kept = { ...kept, inputs: page.session.allInputValues(), quiz: page.quizState() }; },
    takeFromLink(inputs, quiz) { kept = { inputs, quiz, unaccepted: inputs !== undefined || quiz !== undefined }; },
    accept() { kept = { ...kept, unaccepted: false }; },
    forget() { kept = nothing; },
  };
}
