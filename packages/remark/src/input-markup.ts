import { formatNumber, parseFormat } from '@vchernoy/calc';
import type { Element } from 'hast';
import { element, span } from './hast-nodes.js';
import type { DisabledCondition } from './input-disabled.js';
import type { InputProperties } from './input-element.js';
import type { Widget } from './input-target.js';

export type InputView = {
  /** The input that it edits. */
  name: string;
  /** For the style sheet. */
  widget: Widget | 'text';
  label: string | undefined;
  properties: InputProperties;
  disabled: DisabledCondition | undefined;
  /** prefix=, suffix= and help=. */
  notes: { [part in NotePart]?: string | null | undefined };
  /** A slider's own live number, with its format=; undefined if it has none. */
  output: { value: number; format: string | undefined } | undefined;
  locale: string | undefined;
};
type NotePart = 'prefix' | 'suffix' | 'help';

/** What stands in the text: the <input> of a checked control with its label, condition, notes and number around it. */
export function inputMarkup({ name, widget, label, properties, disabled, notes, output, locale }: InputView): Element {
  // Literal text only. Keep descriptions out of the control's name and value.
  const note = (part: NotePart): Element[] => (notes[part]?.trim() ? [span([`active-edit-${part}`], notes[part])] : []);
  const description = [notes.prefix, notes.suffix, notes.help].map(text => text?.trim()).filter(Boolean).join(' ');
  return element('label', { className: ['active-input', `active-input-${widget}`] }, [
    ...(label ? [span(['active-input-label'], label)] : []),
    ...(disabled ? [conditionError(disabled)] : []),
    ...note('prefix'),
    element('input', { ...properties, ...(disabled ? conditionProperties(disabled) : {}), ...(description ? { 'aria-description': description } : {}) }),
    ...note('suffix'),
    ...note('help'),
    ...(output ? [outputOf(name, output, locale)] : []),
  ]);
}

/** The last attribute tells the runtime that the condition locked the control, and not the host. */
const conditionProperties = ({ expression, locked }: DisabledCondition): InputProperties =>
  ({ dataActiveDisabled: expression, ...(locked ? { disabled: true, dataActiveDisabledDefault: 'true' } : {}) });

/** The place where a condition that has no value says why. */
const conditionError = ({ problem }: DisabledCondition): Element =>
  span(problem ? ['active-error'] : [], problem ?? [], { dataActiveDisabledError: 'true', ariaLive: 'polite', hidden: !problem });

function outputOf(name: string, { value, format: spec }: NonNullable<InputView['output']>, locale: string | undefined): Element {
  const format = parseFormat(spec);
  return element('output', { className: ['active-value'], dataActiveValue: name, ...(spec ? { dataActiveFormat: spec } : {}), ariaLive: 'polite' },
    [{ type: 'text', value: formatNumber(value, typeof format === 'string' ? undefined : format, locale) }]);
}
