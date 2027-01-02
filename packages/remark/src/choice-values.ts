import type { InputConstraint, Range } from '@vchernoy/calc';
import type { ChoiceKind } from './choice-attributes.js';
import type { ArrayInput, ChoiceInput } from './choice-input.js';
import type { ChoiceValue } from './option-rows.js';

/** What the declaration of an input says about the options of its controls. */
export type AllowedValues = {
  /** The options are strings; otherwise they are numbers. */
  strings: boolean;
  /** The only values that the input takes, if it lists them. */
  members: readonly ChoiceValue[] | undefined;
  /** The range of a number, if the input doesn't list its values. */
  range: Range | undefined;
  /** What one string must be like. */
  constraint: InputConstraint | undefined;
  /** What is chosen at the start: one value, or the members of an array. */
  defaults: readonly ChoiceValue[];
};

/** What may be chosen for an input, or why nothing can: its members are not single values. */
export function allowedValues(kind: ChoiceKind, input: ChoiceInput): AllowedValues | { problem: string } {
  // Numbers and strings are definitions, which have a kind. Arrays are kept apart.
  if (!('kind' in input)) return allowedMembers(kind, input);
  const defaults = [input.default];
  if (input.text) return { strings: true, members: input.choices, range: undefined, constraint: input.constraint, defaults };
  return { strings: false, members: input.domain, range: input.domain ? undefined : input.range, constraint: undefined, defaults };
}

function allowedMembers(kind: ChoiceKind, { type, choices, domain, range, constraint, default: value }: ArrayInput): AllowedValues | { problem: string } {
  // An array of numbers can have no type.
  if (type && type !== 'array' && type !== 'strings') return { problem: `${kind} requires an array of numbers or strings` };
  const element = constraint?.kind === 'array' ? constraint.element : undefined;
  // `in ["A", "B"]` and `in array[..3] of ["A", "B"]` (#578) list the members a reader can choose alike.
  const listed = element?.kind === 'number' || element?.kind === 'string' ? element.values : undefined;
  const members = choices ?? domain ?? (listed && [...listed]);
  return {
    strings: type === 'strings', members, constraint: listed ? undefined : element, defaults: value as readonly ChoiceValue[],
    range: members ? undefined : element?.kind === 'number' ? element.range : range,
  };
}
