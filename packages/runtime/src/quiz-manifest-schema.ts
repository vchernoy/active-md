import { scoreQuizGroup } from '@vchernoy/calc';
import type { QuizChoice, QuizCondition, QuizGroup, QuizQuestion, QuizSource } from '@vchernoy/remark-active';
import { fail, readBoolean, readList, readNonnegative, readPlace, readRecord } from './quiz-manifest-reader.js';
import { distinctNames, type ManifestTotals } from './quiz-manifest-totals.js';

/*
 * What a group, a question and a choice consist of. Each reader copies the fields it knows and nothing else. The order
 * of reading is part of the behavior: the first problem is the reason that the manifest is refused.
 */

/** How many `:::when` blocks can be around a group. */
const MAX_CONDITIONS = 8;

/** Reads the groups of one manifest, one after another. Their ids and seeds differ, and so do the ids of all questions. */
export function createGroupReader(totals: ManifestTotals): (raw: unknown) => QuizGroup {
  const readId = distinctNames(totals), readSeed = distinctNames(totals);
  const readQuestion = createQuestionReader(totals);
  return raw => {
    const group = readRecord(raw);
    const id = readId(group.id);
    const source = readSource(group.source);
    const conditions = readList(group.conditions, MAX_CONDITIONS).map(condition => readCondition(condition, totals));
    const seed = group.seed === undefined ? undefined : readSeed(group.seed);
    const questions = totals.questions(group.questions).map(readQuestion);
    // Each weight is finite, but their sum may not be.
    if (scoreQuizGroup(questions.map(question => ({ correct: false, points: question.points }))).kind === 'invalid') return fail('malformed');
    return { id, source, conditions, ...(seed === undefined ? {} : { seed }), questions };
  };
}

/** Reads the questions of one manifest, one after another. */
export function createQuestionReader(totals: ManifestTotals): (raw: unknown) => QuizQuestion {
  const readId = distinctNames(totals);
  return raw => {
    const question = readRecord(raw);
    const base = { id: readId(question.id), source: readSource(question.source), points: readNonnegative(question.points) };
    const type = question.type;
    if (type === 'number') {
      return { ...base, type, expected: totals.filledText(question.expected), tolerance: readNonnegative(question.tolerance), relative: readBoolean(question.relative) };
    }
    if (type !== 'single' && type !== 'multiple') return fail('malformed');
    const choices = totals.choices(question.choices).map(createChoiceReader(totals));
    if (type === 'single' && !choices.some(choice => choice.correct)) return fail('malformed');
    return { ...base, type, choices };
  };
}

/** Reads the choices of one question: their ids differ there, and other questions can have the same. */
function createChoiceReader(totals: ManifestTotals): (raw: unknown) => QuizChoice {
  const readId = distinctNames(totals);
  return raw => {
    const choice = readRecord(raw);
    return { id: readId(choice.id), labelSource: totals.text(choice.labelSource), correct: readBoolean(choice.correct), source: readSource(choice.source) };
  };
}

function readCondition(raw: unknown, totals: ManifestTotals): QuizCondition {
  const condition = readRecord(raw);
  return { expression: totals.filledText(condition.expression), source: readSource(condition.source) };
}

function readSource(raw: unknown): QuizSource {
  const { line, column } = readRecord(raw);
  return { line: readPlace(line), column: readPlace(column) };
}
