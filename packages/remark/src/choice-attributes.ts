import type { ControlAttributes } from './input-target.js';

/** The four controls with a list of options, as messages call them. A `multiple select` is :::select{multiple}. */
export type ChoiceKind = 'radio' | 'select' | 'multiple select' | 'checkbox';
/** `size`: how many rows a select shows at once; undefined if the browser decides. */
export type ChoiceControl = { kind: ChoiceKind; size: number | undefined };

const MAX_SIZE = 256;

/** True if a reader can choose several values, so the control edits an array input. */
export const choosesSeveral = (kind: ChoiceKind): boolean => kind === 'multiple select' || kind === 'checkbox';

/** Which control the attributes of a :::radio, :::select or :::checkbox (`directive`) make, or the first problem. What input= and options= name is checked later. */
export function readChoiceControl(directive: string, attrs: ControlAttributes, actionKeys: readonly string[]): ChoiceControl | { problem: string } {
  const allowed = ['input', 'options', ...(directive === 'select' ? ['size', 'multiple'] : []), ...actionKeys];
  if (Object.keys(attrs).some(key => !allowed.includes(key))) {
    return { problem: directive === 'checkbox' ? 'checkbox accepts only input=, options=, apply=, require= and message=; defaults belong in calc'
      : `${directive} accepts only ${allowed.join(', ')}; defaults belong in calc` };
  }
  if (directive !== 'select') return { kind: directive === 'checkbox' ? 'checkbox' : 'radio', size: undefined };
  const { size, multiple } = attrs;
  if (size !== undefined && (!/^[1-9][0-9]{0,2}$/.test(size ?? '') || Number(size) > MAX_SIZE)) return { problem: `select size must be an integer from 1 to ${MAX_SIZE}` };
  if (multiple !== undefined && multiple !== '') return { problem: 'use multiple without a value for an array input' };
  return { kind: multiple === undefined ? 'select' : 'multiple select', size: size === undefined ? undefined : Number(size) };
}
