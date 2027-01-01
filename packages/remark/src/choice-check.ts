import { choosesSeveral, type ChoiceKind } from './choice-attributes.js';
import type { AllowedValues } from './choice-values.js';
import type { NodePosition } from './directive-context.js';
import type { ChoiceProblem, ChoiceValue } from './option-rows.js';

/** A value that a control offers, and the line that offers it. */
export type OfferedValue = { value: ChoiceValue; node: NodePosition };

/** The first thing that is wrong with the options of a control of the input `name`. First each option in turn, then all of them together. */
export function optionsProblem(kind: ChoiceKind, name: string, offered: readonly OfferedValue[], { members, range, defaults }: Pick<AllowedValues, 'members' | 'range' | 'defaults'>): ChoiceProblem | undefined {
  const values = new Set<ChoiceValue>();
  for (const { value, node } of offered) {
    if (values.has(value)) return { problem: `${kind} option values must be unique`, where: node };
    if (typeof value === 'number' && range && (value < range.min || value > range.max)) return { problem: `${kind} option is outside the calc input range`, where: node };
    values.add(value);
  }
  const missing = defaults.find(value => !values.has(value));
  if (missing !== undefined) {
    return { problem: choosesSeveral(kind) ? `${kind} options must include every member of the calc default; ${showChoice(missing)} is missing`
      : `${kind} options must contain the calc default` };
  }
  return domainProblem(kind, name, offered, members);
}

/** The first value that the input can't take. `domain`: the only values that it takes (#566), if it lists them. */
export function domainProblem(kind: ChoiceKind, name: string, offered: readonly OfferedValue[], domain: readonly ChoiceValue[] | undefined): ChoiceProblem | undefined {
  const outside = domain && offered.find(({ value }) => !domain.includes(value));
  return outside && { problem: `${kind} option ${showChoice(outside.value)} is not in the calc domain of ${name}, ${showDomain(domain)}`, where: outside.node };
}

/** A warning about the values of the domain that no option offers, for a control without a problem. */
export function domainGap(kind: ChoiceKind, name: string, offered: readonly OfferedValue[], domain: readonly ChoiceValue[] | undefined): string | undefined {
  const missing = domain?.filter(value => !offered.some(option => option.value === value));
  if (!missing?.length) return undefined;
  return `${kind} offers no option for ${showDomain(missing)} in the calc domain of ${name}; readers can't choose ${missing.length === 1 ? 'it' : 'them'} here`;
}

/** A value in a message. */
export const showChoice = (value: ChoiceValue): string => (typeof value === 'number' ? String(value)
  : JSON.stringify(value.length > 64 ? value.slice(0, 64) + '…' : value));

const showDomain = (values: readonly ChoiceValue[]): string =>
  '[' + values.slice(0, 10).map(showChoice).join(', ') + (values.length > 10 ? `, … ${values.length - 10} more` : '') + ']';
