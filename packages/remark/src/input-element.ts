import type { BoxFormat } from './input-format.js';
import type { InputRange } from './input-range.js';
import type { Widget } from './input-target.js';

/** The attributes of an <input>. */
export type InputProperties = Record<string, string | number | boolean>;
/** The action of a control, for the runtime: apply=, and the guard that require= and message= give it. */
export type ActionProperties = { dataActiveApply?: string; dataActiveRequire?: string; dataActiveMessage?: string };

/** What every kind of control says. `name`: the input that it edits. `ariaLabel`: undefined if a screen reader takes the label beside it. */
export type InputBinding = { name: string; action: ActionProperties; ariaLabel: string | undefined };

/** A number box or a slider that has passed every check. `step` is the element's, as elementStep gives it. */
export type NumberControl = { widget: Widget; start: number; range: InputRange; step: number | 'any'; format: BoxFormat | undefined };

export function textBoxProperties(value: string, { name, action, ariaLabel }: InputBinding): InputProperties {
  return { type: 'text', value, dataActiveInput: name, autoComplete: 'off', ...(ariaLabel !== undefined ? { ariaLabel } : {}), ...action };
}

export function numberProperties({ widget, start, range: { lo, hi }, step, format }: NumberControl, { name, action, ariaLabel }: InputBinding): InputProperties {
  return {
    type: widget === 'slider' ? 'range' : format ? 'text' : 'number', value: format?.text ?? String(start), dataActiveInput: name, ...action,
    ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}),
    step: format && step === 'any' ? 1 : step,
    // The browser doesn't know that this text box holds a number.
    ...(format ? {
      role: 'spinbutton', dataActiveFormat: format.spec, ariaValueNow: start, ariaValueText: format.text,
      inputMode: lo !== undefined && lo >= 0 ? (format.kind === 'int' ? 'numeric' : 'decimal') : 'text',
      ...(lo !== undefined ? { ariaValueMin: lo } : {}), ...(hi !== undefined ? { ariaValueMax: hi } : {}),
      autoComplete: 'off',
    } : {}),
    ...(ariaLabel !== undefined ? { ariaLabel } : {}),
  };
}
