import { MAX_ARRAY_INPUT_LENGTH, checkConstraint, validText, type InputConstraint, type Program } from '@vchernoy/calc';
import type { Paragraph } from 'mdast';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import type { AtFn, ConstantControlValueFn, Directive, ReportFn, Session } from './directive-context.js';
import { labelText } from './plugin-helpers.js';
import type { ChoiceOption, ChoiceProblem } from './option-rows.js';

type ChoiceValue = ChoiceOption['value'];
export type ChoiceOptions = (node: ContainerDirective, kind: string, strings: boolean, constraint?: InputConstraint, domain?: readonly ChoiceValue[]) => ChoiceOption[] | ChoiceProblem | undefined;

/** The same document-owned helpers and counters used by every choice control (#775). */
export type ChoiceOptionsContext = {
  program: Program;
  session: Session;
  file: VFile;
  textInputs: ReadonlyMap<string, NonNullable<Program['textInputs']>[number]>;
  controlLabel: (node: Directive | Paragraph, optionValue?: ChoiceValue, copies?: number) => string;
  constantControlValue: ConstantControlValueFn;
  showChoice: (value: ChoiceValue) => string;
  brokenNote: (node: Directive, name: string) => boolean;
  generatedOptions: (node: ContainerDirective, strings: boolean) => ChoiceOption[] | ChoiceProblem;
  at: AtFn;
  report: ReportFn;
};

/** One validator per document; generated quotas and label budgets stay in the supplied callbacks. */
export function createChoiceOptions(ctx: ChoiceOptionsContext): ChoiceOptions {
  const { program, session, file, textInputs, controlLabel, constantControlValue, showChoice,
    brokenNote, generatedOptions, at, report } = ctx;

  /** One ::option line, or a message. String options are literal directive values, even when they look like numbers or Calc names. */
  function readOption(option: ContainerDirective['children'][number], kind: string, strings: boolean, choices?: ReadonlySet<string>): ChoiceOption | string {
    if (option.type !== 'leafDirective' || option.name !== 'option') return `${kind} children must be ::option[label]{value=${strings ? 'text' : 'number'}}`;
    const raw = option.attributes?.value;
    if (typeof raw !== 'string' || (!strings && !raw.trim()) || Object.keys(option.attributes ?? {}).some(key => key !== 'value') || !labelText(option, file).trim()) {
      return strings ? 'each option needs a nonempty label and a string value only' : 'each option needs a nonempty label and finite numeric value only';
    }
    if (strings) {
      // Bound literal values before interpolating them into a label.
      if (!validText(raw)) return 'option needs a valid string up to 4096 UTF-8 bytes';
      warnLiteralName(option, raw, choices);
      const label = controlLabel(option, raw);
      if (!label.trim()) return 'each option needs a nonempty label';
      return { value: raw, label, node: option };
    }
    const value = constantControlValue(raw, 'option value');
    if (typeof value === 'string') return value;
    return { value: value === 0 ? 0 : value, label: controlLabel(option, value), node: option };
  }

  /**
   * A string option's value is literal text, while a numeric option's value=NAME is evaluated (#603). Warn when
   * the unquoted text names a string constant with another value: the author probably meant that value.
   */
  function warnLiteralName(option: LeafDirective, raw: string, choices?: ReadonlySet<string>): void {
    if (!program.strings?.has(raw) || textInputs.has(raw)) return;
    const compiled = session.compileDisplay(raw, 'control-attribute');
    if (compiled.diagnostics.length || compiled.deps.size) return;
    const result = compiled.evaluate();
    if (result.kind !== 'string' || result.value === raw) return;
    // The input's domain lists the text and not the constant's value: the text is what was meant.
    if (choices?.has(raw) && !choices.has(result.value)) return;
    // value=VOO and value="VOO" are the same attribute; only the source after the label tells them apart.
    const from = option.children.at(-1)?.position?.end.offset, to = option.position?.end.offset;
    if (from === undefined || to === undefined || /^\s*\]\{\s*value\s*=\s*["']/.test(String(file.value).slice(from, to))) return;
    report({ message: `option value ${raw} is the literal text "${raw}", not the Calc value ${raw} (${showChoice(result.value)}); write value="${raw}" if the text is meant`, severity: 'warning' }, at(option));
  }

  /** The options of a choice control, or the first problem: one in an option is at its line. Undefined means that a note is already in place. */
  function choiceOptions(node: ContainerDirective, kind: string, strings: boolean, constraint?: InputConstraint, domain?: readonly ChoiceValue[]): ChoiceOption[] | ChoiceProblem | undefined {
    const options: ChoiceOption[] = [];
    if (node.attributes?.options !== undefined) {
      const source = node.attributes.options?.trim() ?? '';
      if (!program.rowShapes?.has(source) && brokenNote(node, source)) return undefined;
      const generated = generatedOptions(node, strings);
      if ('problem' in generated) return generated;
      options.push(...generated);
    } else {
      const children = node.children.slice(1);
      if (!children.length || children.length > MAX_ARRAY_INPUT_LENGTH) return { problem: `${kind} needs 1 to ${MAX_ARRAY_INPUT_LENGTH} options` };
      const choices = strings && domain ? new Set(domain as readonly string[]) : undefined;
      for (const child of children) {
        const option = readOption(child, kind, strings, choices);
        if (typeof option === 'string') return { problem: option, where: child };
        options.push(option);
      }
    }
    // Values that differ only in Unicode normalization look the same to a reader (#603): one warning per control.
    // Exact duplicates are an error at the second one.
    const spelled = new Map<string, number>();
    let lookAlike = false;
    for (const [index, { value, node: where }] of options.entries()) {
      if (typeof value !== 'string') continue;
      if (!validText(value) || value.includes('\0') || /[\r\n]/.test(value)) return { problem: 'option needs a valid single-line string up to 4096 UTF-8 bytes', where };
      const problem = constraint && checkConstraint('option', value, constraint);
      if (problem) return { problem, where };
      if (lookAlike) continue;
      const key = value.normalize('NFC'), first = spelled.get(key);
      if (first === undefined) spelled.set(key, index);
      else if (options[first]!.value !== value) {
        lookAlike = true;
        report({ message: `${kind} options ${first + 1} and ${index + 1} have values that are the same text after Unicode normalization (NFC) but are stored differently, so a reader can't tell them apart; keep one spelling`, severity: 'warning' }, at(where));
      }
    }
    return options;
  }

  return choiceOptions;
}
