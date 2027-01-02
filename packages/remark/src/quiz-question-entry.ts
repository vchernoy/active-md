import type { QuizNode } from './quiz-forms.js';
import type { ChoiceQuestion, NumberQuestion, QuizSource } from './quiz-manifest-types.js';

/**
 * A `:::question` of the manifest, which is completed by what stands in it. It has only the operation that its type
 * allows. Nothing is checked here: a quiz with a mistake in its source isn't used (quiz-groups.ts, quiz-answers.ts).
 */
export type QuestionEntry = NumberEntry | ChoiceEntry;
type NumberEntry = {
  readonly question: Readonly<NumberQuestion>;
  setAnswer(node: QuizNode, expected: string): void;
  addChoice?: undefined;
};
type ChoiceEntry = {
  readonly question: Readonly<ChoiceQuestion>;
  setAnswer?: undefined;
  /** Gives the id of the choice, which is unique in its question. */
  addChoice(node: QuizNode, labelSource: string, source: QuizSource): string;
};

/** A question with a type that doesn't exist takes a number, as one without a type does. */
export function createQuestionEntry(node: QuizNode, id: string, source: QuizSource): QuestionEntry {
  const points = node.attributes?.points, type = node.attributes?.type;
  const base = { id, points: numberOr(1, points), source };
  return type === 'single' || type === 'multiple' ? choiceEntry({ ...base, type, choices: [] })
    : numberEntry({ ...base, type: 'number', expected: '', tolerance: 0, relative: false }, points !== undefined);
}

/** `hasPoints`: the question says its points itself; otherwise its answer can. */
function numberEntry(question: NumberQuestion, hasPoints: boolean): NumberEntry {
  return {
    question,
    setAnswer({ attributes }, expected) {
      question.expected = expected;
      question.tolerance = numberOr(0, attributes?.tolerance);
      question.relative = isSet(attributes?.relative);
      if (!hasPoints) question.points = numberOr(question.points, attributes?.points);
    },
  };
}

function choiceEntry(question: ChoiceQuestion): ChoiceEntry {
  return {
    question,
    addChoice({ attributes }, labelSource, source) {
      const id = `choice-${question.choices.length + 1}`;
      question.choices.push({ id, labelSource, correct: isSet(attributes?.correct), source });
      return id;
    },
  };
}

type Attribute = string | null | undefined;
const numberOr = (fallback: number, value: Attribute): number => (value === undefined ? fallback : Number(value));
/** A flag is set by its name alone or by `=true`. */
const isSet = (value: Attribute): boolean => value === '' || value === null || value === 'true';
