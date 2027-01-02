import { MAX_ARRAY_INPUT_LENGTH, type InputConstraint, type Program } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import type { Directive } from './directive-context.js';
import { createOptionLineReader, type OptionLineContext } from './option-line.js';
import type { ChoiceOption, ChoiceProblem, ChoiceValue } from './option-rows.js';
import { checkOptionTexts } from './option-texts.js';

export type ChoiceOptions = (node: ContainerDirective, kind: string, strings: boolean, constraint?: InputConstraint, domain?: readonly ChoiceValue[]) => ChoiceOption[] | ChoiceProblem | undefined;

/** The same document-owned helpers and counters used by every choice control (#775). */
export type ChoiceOptionsContext = OptionLineContext & {
  program: Pick<Program, 'strings' | 'rowShapes'>;
  brokenNote: (node: Directive, name: string) => boolean;
  generatedOptions: (node: ContainerDirective, strings: boolean) => ChoiceOption[] | ChoiceProblem;
};

/** One reader per document; generated quotas and label budgets stay in the supplied callbacks. */
export function createChoiceOptions(ctx: ChoiceOptionsContext): ChoiceOptions {
  const { program, brokenNote, generatedOptions, at, report } = ctx;
  const readOptionLine = createOptionLineReader(ctx);

  /** The options on the lines after the title, or the problem of the first line that is none. */
  function writtenOptions(node: ContainerDirective, kind: string, strings: boolean, domain: readonly ChoiceValue[] | undefined): ChoiceOption[] | ChoiceProblem {
    const lines = node.children.slice(1);
    if (!lines.length || lines.length > MAX_ARRAY_INPUT_LENGTH) return { problem: `${kind} needs 1 to ${MAX_ARRAY_INPUT_LENGTH} options` };
    const listed = strings && domain ? new Set(domain as readonly string[]) : undefined;
    const options: ChoiceOption[] = [];
    for (const line of lines) {
      const option = readOptionLine(line, kind, strings, listed);
      if (typeof option === 'string') return { problem: option, where: line };
      options.push(option);
    }
    return options;
  }

  /** Undefined if the array has an error of its own: then a note is already in place. */
  function optionsFromArray(node: ContainerDirective, source: string, strings: boolean): ChoiceOption[] | ChoiceProblem | undefined {
    return !program.rowShapes?.has(source) && brokenNote(node, source) ? undefined : generatedOptions(node, strings);
  }

  /** The options of a choice control, or the first problem: one in an option is at its line. Undefined means that a note is already in place. */
  return function choiceOptions(node, kind, strings, constraint, domain) {
    const source = node.attributes?.options;
    const options = source === undefined ? writtenOptions(node, kind, strings, domain) : optionsFromArray(node, source?.trim() ?? '', strings);
    if (!options || 'problem' in options) return options;
    const { problem, warning } = checkOptionTexts(kind, options, constraint);
    if (warning) report({ message: warning.message, severity: 'warning' }, at(warning.where));
    return problem ?? options;
  };
}
