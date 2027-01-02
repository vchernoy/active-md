import { checkConstraint, validText, type InputConstraint } from '@vchernoy/calc';
import type { ChoiceOption, ChoiceProblem, ChoiceValue } from './option-rows.js';

/** What is wrong with the texts of the options of one control. */
export type OptionTexts = {
  /** The first option that the input can't take. */
  problem: ChoiceProblem | undefined;
  /** Two options that look the same, both before the one with the problem. `where`: the second one. */
  warning: { message: string; where: ChoiceOption['node'] } | undefined;
};

/** Checks the values of a control for strings. An option that is a number has nothing to check here. */
export function checkOptionTexts(kind: string, options: readonly ChoiceOption[], constraint: InputConstraint | undefined): OptionTexts {
  const wrong = firstProblem(options, constraint);
  const alike = lookAlikes(wrong ? options.slice(0, wrong.index) : options);
  return {
    problem: wrong && { problem: wrong.problem, where: options[wrong.index]!.node },
    warning: alike && {
      message: `${kind} options ${alike.first + 1} and ${alike.second + 1} have values that are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling`,
      where: options[alike.second]!.node,
    },
  };
}

function firstProblem(options: readonly ChoiceOption[], constraint: InputConstraint | undefined): { index: number; problem: string } | undefined {
  for (const [index, { value }] of options.entries()) {
    const problem = textProblem(value, constraint);
    if (problem) return { index, problem };
  }
  return undefined;
}

function textProblem(value: ChoiceValue, constraint: InputConstraint | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (!validText(value) || /[\0\r\n]/.test(value)) return 'option needs a valid single-line string up to 4096 UTF-8 bytes';
  return constraint && checkConstraint('option', value, constraint);
}

/**
 * The first two options whose values differ only in Unicode normalization (#603), so that a reader sees the same text
 * twice. One pair says enough about a control. An exact duplicate is no such pair: it is an error of its own.
 */
function lookAlikes(options: readonly ChoiceOption[]): { first: number; second: number } | undefined {
  const spelled = new Map<string, number>();
  for (const [second, { value }] of options.entries()) {
    if (typeof value !== 'string') continue;
    const key = value.normalize('NFC'), first = spelled.get(key);
    if (first === undefined) spelled.set(key, second);
    else if (options[first]!.value !== value) return { first, second };
  }
  return undefined;
}
