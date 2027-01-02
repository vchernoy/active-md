import type { ChoiceKind } from './choice-attributes.js';
import type { ChoiceValue } from './option-rows.js';

type Values = ReadonlySet<ChoiceValue>;

const BESIDE_CHECKBOX = 'radio and select controls sharing a checkbox input must offer exactly 0 and 1';
/** What a message calls controls of one kind. */
const SAME: Record<ChoiceKind, string> = {
  radio: 'radio and select controls', select: 'selects', 'multiple select': 'multiple select groups', checkbox: 'checkbox groups',
};
/** What it calls them with one of the other kind that can have the same input. */
const MIXED: Record<ChoiceKind, string> = {
  radio: 'radio and select controls', select: 'radio and select controls',
  'multiple select': 'checkbox groups and multiple selects', checkbox: 'checkbox groups and multiple selects',
};

/**
 * The values that the controls with options of each input agree on. They edit one value, so a value chosen in one must be in all.
 * `toggles`: the inputs that have a checkbox so far. It switches between 0 and 1, so the others must offer just these.
 */
export function createSharedChoices(toggles: ReadonlySet<string>) {
  const shared = new Map<string, { kinds: Set<ChoiceKind>; values: Values }>();
  return {
    /** The values of an input that has a control with options on the page. */
    get: (name: string): Values | undefined => shared.get(name)?.values,
    /** Why a control with these values can't join the earlier ones of its input. */
    conflict(kind: ChoiceKind, name: string, values: Values): string | undefined {
      if (toggles.has(name) && !isBinary(values)) return BESIDE_CHECKBOX;
      const other = shared.get(name);
      if (!other || (other.values.size === values.size && [...values].every(value => other.values.has(value)))) return undefined;
      return `${([...other.kinds].every(earlier => earlier === kind) ? SAME : MIXED)[kind]} sharing an input must have the same option values`;
    },
    /** Why an input can't have a checkbox too. */
    toggleConflict(name: string): string | undefined {
      const values = shared.get(name)?.values;
      return values && !isBinary(values) ? BESIDE_CHECKBOX : undefined;
    },
    /** Enters a control, once it is sure to be on the page. */
    add(kind: ChoiceKind, name: string, values: Values): void {
      shared.set(name, { kinds: new Set(shared.get(name)?.kinds).add(kind), values });
    },
  };
}
export type SharedChoices = ReturnType<typeof createSharedChoices>;

const isBinary = (values: Values): boolean => values.size === 2 && values.has(0) && values.has(1);
