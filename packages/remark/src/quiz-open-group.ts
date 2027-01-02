import type { QuizFail, QuizNode } from './quiz-directives.js';
import type { WhenChain } from './quiz-walk.js';

/** A question of the group, and the `:::when` blocks around it. */
export type GroupedQuestion = { readonly node: QuizNode; readonly whens: WhenChain };

/** The questions since the last `::quiz-submit`. The next one closes their group. */
export function createOpenGroup(fail: QuizFail) {
  let questions: GroupedQuestion[] = [];
  return {
    add(question: GroupedQuestion): void { questions.push(question); },
    /** A group is shown or hidden as a whole, so its questions and its submit must have the same blocks around them. */
    submit(node: QuizNode, whens: WhenChain): void {
      if (!questions.length) fail(node, 'quiz-submit has an empty question group');
      for (const question of questions) {
        if (question.whens !== whens) fail(question.node, 'quiz question and its submit must share the same enclosing when blocks');
      }
      questions = [];
    },
    /** The document has no more submits. */
    end(): void {
      for (const question of questions) fail(question.node, 'quiz question has no following quiz-submit');
    },
  };
}
