import type { Program } from '@vchernoy/calc';
import type { Session } from './directive-context.js';
import type { ControlAttributes } from './input-target.js';

export type TextInput = NonNullable<Program['textInputs']>[number];

const MAX_TEXT_BOXES = 64;

/** Reads the text boxes of one document. Each that meets the other rules counts, also if its disabled condition is refused afterwards. */
export function createTextBoxReader(session: Pick<Session, 'get'>) {
  let count = 0;
  /** The text that the box starts with, or why `directive` can't edit this string input. */
  return function readTextBox(directive: string, attrs: ControlAttributes, input: Pick<TextInput, 'name' | 'default' | 'choices'>): { value: string } | { problem: string } {
    if (directive !== 'edit') return { problem: `${input.name} is a string input; use :edit for text` };
    if (input.choices) return { problem: `${input.name} takes only listed strings; bind it with :::radio or :::select` };
    if (['min', 'max', 'step', 'format'].some(key => attrs[key] !== undefined)) return { problem: 'min, max, step and format require a number; use string length constraints in Calc for text' };
    const current = session.get(input.name);
    const value = current?.kind === 'string' ? current.value : input.default;
    if (/[\r\n\0]/.test(value)) return { problem: 'a text edit needs a single line without NUL' };
    if (++count > MAX_TEXT_BOXES) return { problem: `too many text edits (limit ${MAX_TEXT_BOXES})` };
    return { value };
  };
}
