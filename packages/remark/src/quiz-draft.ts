import { createQuizBudget } from './quiz-budget.js';
import { conditionsOf, type QuizWhen } from './quiz-conditions.js';
import type { QuizNode } from './quiz-forms.js';
import type { QuizManifest, QuizNodeTag, QuizQuestion, QuizSource } from './quiz-manifest-types.js';
import { createQuestionEntry, type QuestionEntry } from './quiz-question-entry.js';

/** A manifest, and the entry that each quiz directive of the document has in it. */
export type CapturedQuiz = { manifest: QuizManifest; nodes: ReadonlyMap<object, QuizNodeTag> };

/**
 * The manifest of one document in the making. The directives are added in source order, and each operation throws once
 * the quiz is over a limit. `label`: gives the label of a node as written.
 */
export function createQuizDraft(label: (node: QuizNode) => string) {
  const manifest: QuizManifest = { version: 1, groups: [] };
  const nodes = new Map<object, QuizNodeTag>();
  const budget = createQuizBudget();
  /** The questions since the last submit. */
  let pending: QuizQuestion[] = [];

  return {
    /** `nested`: in another question. That is an error, and the question is in no group. */
    openQuestion(node: QuizNode, source: QuizSource, nested: boolean): QuestionEntry {
      const number = budget.question();
      const entry = createQuestionEntry(node, `question-${number}`, source);
      const { id, type } = entry.question;
      if (!nested) pending.push(entry.question);
      nodes.set(node, { kind: 'question', questionId: id, number, type });
      return entry;
    },
    addAnswer(node: QuizNode, entry: QuestionEntry | undefined): void {
      if (!entry?.setAnswer) return;
      entry.setAnswer(node, budget.text(label(node).trim()));
      nodes.set(node, { kind: 'answer', questionId: entry.question.id });
    },
    addChoice(node: QuizNode, source: QuizSource, entry: QuestionEntry | undefined): void {
      if (!entry?.addChoice) return;
      budget.choice();
      const choiceId = entry.addChoice(node, budget.text(label(node)), source);
      nodes.set(node, { kind: 'choice', questionId: entry.question.id, choiceId, type: entry.question.type });
    },
    /** Makes a group of the questions since the last submit, if there are any. `when`: the innermost block around the submit. */
    submit(node: QuizNode, source: QuizSource, when: QuizWhen | undefined): void {
      if (!pending.length) return;
      const id = `quiz-${manifest.groups.length + 1}`, seed = node.attributes?.seed;
      const conditions = conditionsOf(when);
      for (const { expression } of conditions) budget.text(expression);
      manifest.groups.push({ id, source, conditions, ...(typeof seed === 'string' ? { seed: budget.text(seed) } : {}), questions: pending });
      nodes.set(node, { kind: 'submit', groupId: id });
      pending = [];
    },
    finish(): CapturedQuiz {
      budget.whole(manifest);
      return { manifest, nodes };
    },
  };
}
