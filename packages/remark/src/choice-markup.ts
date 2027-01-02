import type { Element } from 'hast';
import type { ChoiceControl } from './choice-attributes.js';
import { element, span, text } from './hast-nodes.js';
import type { ActionProperties } from './input-element.js';
import type { ChoiceOption, ChoiceValue } from './option-rows.js';

/** A control that has passed every check. */
export type ChoiceView = ChoiceControl & {
  /** The input that it edits. */
  name: string;
  title: string;
  options: readonly Pick<ChoiceOption, 'value' | 'label'>[];
  /** What is chosen at the start. */
  chosen: readonly ChoiceValue[];
  action: ActionProperties;
};

/** A labelled list for a select, and a fieldset with a button for each option for the others. */
export function choiceMarkup({ kind, size, name, title, options, chosen, action }: ChoiceView): Element {
  const starts = new Set(chosen);
  if (kind === 'radio' || kind === 'checkbox') {
    return element('fieldset', { className: [`active-input-${kind}`], dataActiveInput: name, ...action }, [
      element('legend', {}, [text(title)]),
      ...options.map(({ value, label }) => element('label', {}, [element('input', { type: kind, value: String(value), checked: starts.has(value) }), text(label)])),
    ]);
  }
  return element('label', { className: ['active-input', 'active-input-select'] }, [
    span(['active-input-label'], title),
    element('select', { dataActiveInput: name, ...action, ariaLabel: title, ...(size !== undefined ? { size } : {}), multiple: kind === 'multiple select' },
      options.map(({ value, label }) => element('option', { value: String(value), selected: starts.has(value) }, [text(label)]))),
  ]);
}
