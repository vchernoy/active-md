import type { Root } from 'mdast';
import { quizDirective, type QuizFail, type QuizNode } from './quiz-directives.js';
import { createOpenGroup } from './quiz-open-group.js';
import { createQuestionTally, type QuestionTally } from './quiz-question-tally.js';
import { walkWithConditions, type WhenChain } from './quiz-walk.js';

export type QuizGroupDiagnostic = { message: string; node: QuizNode };

/**
 * Validate source order before any when evaluation/pruning; no rendering or grading yet. First come the problems of
 * the directives in source order, then those of each question as a whole, then the questions without a submit.
 */
export function validateQuizGroups(root: Root): QuizGroupDiagnostic[] {
  const problems: QuizGroupDiagnostic[] = [];
  const fail: QuizFail = (node, message) => { problems.push({ node, message }); };
  const questions: QuestionTally[] = [];
  const group = createOpenGroup(fail);

  /** `outer`: the question around this one. It can't have one, but the controls inside belong to the inner question. */
  const openQuestion = (node: QuizNode, whens: WhenChain, outer: QuestionTally | undefined): QuestionTally => {
    const question = createQuestionTally(node, whens, fail);
    questions.push(question);
    if (outer) fail(node, 'quiz questions cannot be nested');
    else group.add(question);
    return question;
  };
  const checkPlace = (control: 'answer' | 'choice', node: QuizNode, whens: WhenChain, question: QuestionTally | undefined): void => {
    if (!question) fail(node, `quiz ${control} must be inside a question container`);
    else if (whens !== question.whens) fail(node, `quiz ${control} must share its question's enclosing when blocks`);
  };

  walkWithConditions<QuestionTally>(root, (node, whens, question) => {
    const directive = quizDirective(node);
    if (!directive) return question;
    const { name, problem } = directive;
    if (problem) fail(node, problem);
    // The place of a control is checked in a wrong form too, but only a right one counts.
    if (name === 'answer' || name === 'choice') checkPlace(name, node, whens, question);
    if (problem) return question;
    switch (name) {
      case 'question': return openQuestion(node, whens, question);
      case 'quiz-submit':
        if (question) fail(node, 'quiz-submit must be outside question containers');
        else group.submit(node, whens);
        return question;
      case 'answer': question?.addAnswer(node); return question;
      case 'choice': question?.addChoice(node); return question;
    }
  });

  for (const question of questions) question.check();
  group.end();
  return problems;
}
