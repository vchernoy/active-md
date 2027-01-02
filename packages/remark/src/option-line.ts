import { validText } from '@vchernoy/calc';
import type { RootContent } from 'mdast';
import type { LeafDirective } from 'mdast-util-directive';
import type { AtFn, ConstantControlValueFn, ReportFn } from './directive-context.js';
import { literalNameWarning, type LiteralNameContext } from './option-literal-name.js';
import type { ChoiceOption, ChoiceValue } from './option-rows.js';
import { labelText } from './plugin-helpers.js';

export type OptionLineContext = LiteralNameContext & {
  /** The label of an option, which can show the option's value. */
  controlLabel: (node: LeafDirective, optionValue: ChoiceValue) => string;
  constantControlValue: ConstantControlValueFn;
  at: AtFn;
  report: ReportFn;
};

/** Reads the `::option` lines that an author writes, each on its own. */
export function createOptionLineReader(ctx: OptionLineContext) {
  const { file, controlLabel, constantControlValue, at, report } = ctx;

  /** The value is literal text, even when it looks like a number or a Calc name. */
  function readText(option: LeafDirective, value: string, listed: ReadonlySet<string> | undefined): ChoiceOption | string {
    // Bound literal values before interpolating them into a label.
    if (!validText(value)) return 'option needs a valid string up to 4096 UTF-8 bytes';
    const warning = literalNameWarning(option, value, listed, ctx);
    if (warning) report({ message: warning, severity: 'warning' }, at(option));
    const label = controlLabel(option, value);
    return label.trim() ? { value, label, node: option } : 'each option needs a nonempty label';
  }

  function readNumber(option: LeafDirective, raw: string): ChoiceOption | string {
    const value = constantControlValue(raw, 'option value');
    if (typeof value === 'string') return value;
    // -0 is 0, as it is for the input.
    return { value: value === 0 ? 0 : value, label: controlLabel(option, value), node: option };
  }

  /** One line of a `kind` control as an option, or why it isn't one. `listed`: the only strings that the input takes, if it lists them. */
  return function readOptionLine(line: RootContent, kind: string, strings: boolean, listed?: ReadonlySet<string>): ChoiceOption | string {
    if (line.type !== 'leafDirective' || line.name !== 'option') return `${kind} children must be ::option[label]{value=${strings ? 'text' : 'number'}}`;
    const { value, ...others } = line.attributes ?? {};
    if (typeof value !== 'string' || (!strings && !value.trim()) || Object.keys(others).length || !labelText(line, file).trim()) {
      return strings ? 'each option needs a nonempty label and a string value only' : 'each option needs a nonempty label and finite numeric value only';
    }
    return strings ? readText(line, value, listed) : readNumber(line, value);
  };
}
