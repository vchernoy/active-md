import type { Root } from 'mdast';
import { enterWhen, type QuizWhen } from './quiz-conditions.js';
import { createQuizDraft, type CapturedQuiz } from './quiz-draft.js';
import { quizDirective, type QuizNode } from './quiz-forms.js';
import type { QuizSource } from './quiz-manifest-types.js';
import type { QuestionEntry } from './quiz-question-entry.js';
import { walkWithConditions } from './quiz-walk.js';

export type { QuizChoice, QuizCondition, QuizGroup, QuizManifest, QuizNodeTag, QuizQuestion, QuizSource } from './quiz-manifest-types.js';

/** What is around a node: the innermost `:::when` block and the innermost question. */
type Surroundings = { when: QuizWhen | undefined; question: QuestionEntry | undefined };
const NOTHING: Surroundings = { when: undefined, question: undefined };

/** Capture original source before directive transforms/pruning. Validation gates publication separately. `label`: gives the label of a node as written. */
export function captureQuizManifest(root: Root, label: (node: QuizNode) => string): CapturedQuiz | { problem: string; source: QuizSource } {
  const draft = createQuizDraft(label);
  /** Where the walk is, for the message about a limit. */
  let source: QuizSource = { line: 1, column: 1 };
  try {
    walkWithConditions<Surroundings>(root, (node, _whens, around = NOTHING) => {
      const { when, question } = around;
      source = { line: node.position?.start.line ?? 1, column: node.position?.start.column ?? 1 };
      if (node.type === 'containerDirective' && node.name === 'when') return { when: enterWhen(node, source, when, label), question };
      const directive = quizDirective(node);
      // One in a wrong form has an error of its own, and isn't part of the quiz.
      if (!directive || directive.problem) return around;
      switch (directive.name) {
        case 'question': return { when, question: draft.openQuestion(node, source, question !== undefined) };
        case 'answer': draft.addAnswer(node, question); break;
        case 'choice': draft.addChoice(node, source, question); break;
        case 'quiz-submit': if (!question) draft.submit(node, source, when); break;
      }
      return around;
    });
    return draft.finish();
  } catch (error) { return { problem: error instanceof Error ? error.message : 'quiz manifest capture failed', source }; }
}
