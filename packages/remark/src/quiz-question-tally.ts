import type { QuizFail, QuizNode } from './quiz-directives.js';
import type { WhenChain } from './quiz-walk.js';

/** One `:::question`, and what it was seen to contain. */
export type QuestionTally = {
  readonly node: QuizNode;
  readonly whens: WhenChain;
  addAnswer(node: QuizNode): void;
  /** Also checks the attributes of the choice. */
  addChoice(node: QuizNode): void;
  /** Checks the points and the type, once everything in the question is added. */
  check(): void;
};

type Controls = { answers: number; choices: number; acceptedChoices: number };

/** Counts the controls of one question, and checks whether they are what its type needs. */
export function createQuestionTally(node: QuizNode, whens: WhenChain, fail: QuizFail): QuestionTally {
  const controls: Controls = { answers: 0, choices: 0, acceptedChoices: 0 };
  // A question says its points itself or in its answer.
  const withPoints: QuizNode[] = hasPoints(node) ? [node] : [];
  return {
    node, whens,
    addAnswer(answer) {
      controls.answers++;
      if (hasPoints(answer)) withPoints.push(answer);
    },
    addChoice(choice) {
      controls.choices++;
      if (hasPoints(choice)) fail(choice, 'quiz points belong on the question, not an individual choice');
      const correct = choice.attributes?.correct;
      if (correct === '' || correct === null || correct === 'true') controls.acceptedChoices++;
      else if (correct !== undefined && correct !== 'false') fail(choice, 'quiz choice correct must be a boolean flag (true or false)');
    },
    check() {
      checkPoints(withPoints, fail);
      checkControls(node, controls, fail);
    },
  };
}

const hasPoints = (node: QuizNode): boolean => node.attributes?.points !== undefined;

/** `nodes`: everything that says the points of one question, in source order. */
function checkPoints(nodes: readonly QuizNode[], fail: QuizFail): void {
  for (const [index, node] of nodes.entries()) {
    const points = node.attributes?.points;
    if (typeof points !== 'string' || !points.trim() || !Number.isFinite(Number(points)) || Number(points) < 0) {
      fail(node, 'quiz question points must be a finite nonnegative number');
    }
    if (index > 0) fail(node, 'quiz question points must be declared only once');
  }
}

function checkControls(question: QuizNode, { answers, choices, acceptedChoices }: Controls, fail: QuizFail): void {
  const type = question.attributes?.type;
  if (type !== 'number' && type !== 'single' && type !== 'multiple') {
    fail(question, 'quiz question type must be number, single or multiple');
  } else if (type === 'number') {
    if (answers !== 1) fail(question, 'numeric quiz question must contain exactly one :answer control');
    if (choices) fail(question, 'numeric quiz question cannot contain ::choice controls');
  } else {
    if (!choices) fail(question, 'choice quiz question must contain at least one ::choice control');
    else if (type === 'single' && !acceptedChoices) fail(question, 'choice quiz question must mark at least one choice correct');
    if (answers) fail(question, 'choice quiz question cannot contain :answer controls');
  }
}
