import type { InputStore } from './input-store.js';
import { PRESENT } from './missing.js';
import type { Program, Shape } from './types.js';

/**
 * `event` in the expressions of an action: a record with the `value` that the reader gives the input whose edit the action handles.
 * Like a generated row, it lives only in the frame of these expressions. A called function can receive event.value as an
 * argument but cannot capture the caller's local names.
 */
export type ActionEvent = {
  readonly name: 'event';
  readonly type: Shape;
  /** The problem of an expression that reads it where it can't: there is no edit, or the document has a name `event` of its own. */
  readonly conflict?: string;
};

/** `source`: the input whose edit the action handles; a button's action has none. */
export function actionEvent(program: Program, inputs: Pick<InputStore, 'type'>, source: string | undefined): ActionEvent {
  const type: Shape = new Map([['value', (source === undefined ? undefined : inputs.type(source)) ?? 'number']]);
  const conflict = program.names.has('event') ? 'apply: "event" conflicts with a document name'
    : source === undefined ? 'event.value is available only for an input edit' : undefined;
  return { name: 'event', type, ...(conflict ? { conflict } : {}) };
}

/** What the analysis of missing numbers knows of `event`: a record that is there (#547). */
export const EVENT_PRESENT = { name: 'event', value: PRESENT };
