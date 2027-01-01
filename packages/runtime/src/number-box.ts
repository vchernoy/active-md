import type { Control } from './control-kinds.js';
import { boxFormat, boxWidth, parseBox, showBox, showExact, showsExactly, stepBox, type BoxFormat } from './formatted-input.js';
import { addStepper, stepButtons } from './stepper.js';

const boxes = new WeakMap<Control, BoxFormat>();

/** The format and locale a formatted number box (#190) of a mounted document shows values in; undefined for other controls. */
export const boxOf = (input: Control): BoxFormat | undefined => boxes.get(input);

/** A formatted box announces the last accepted value as a spin button does, and disables a step button at its bound. */
export function announceBox(input: HTMLInputElement, value: number, box: BoxFormat): void {
  input.setAttribute('aria-valuenow', String(value));
  input.setAttribute('aria-valuetext', showExact(value, box));
  const stepper = stepButtons(input);
  if (stepper) {
    stepper.up.disabled = input.disabled || (input.max !== '' && value >= Number(input.max));
    stepper.down.disabled = input.disabled || (input.min !== '' && value <= Number(input.min));
  }
}

/** Show this input's values in its format and in `locale`, if it is a formatted box, until `closeBox`. */
export function openBox(input: HTMLInputElement, locale: string | undefined): BoxFormat | undefined {
  const box = boxFormat(input, locale);
  if (!box) return undefined;
  boxes.set(input, box);
  // The renderer wrote the value in its own locale; show it in this one unless the browser restored an edit.
  const rendered = Number(input.getAttribute('aria-valuenow'));
  if (input.value === input.defaultValue && Number.isFinite(rendered)) {
    input.defaultValue = showExact(rendered, box);
    input.value = input.defaultValue;
    announceBox(input, rendered, box);
  }
  input.style.setProperty('--active-input-ch', String(boxWidth(box, input.min, input.max, input.value)));
  return box;
}

export const closeBox = (input: HTMLInputElement): void => { boxes.delete(input); };

/**
 * What a formatted box does besides taking text: it formats an accepted value on commit, and steps with the arrow
 * keys and its two buttons. `accepted` is the input's value in the model; `submit` sends the box's own text there.
 * Returns the cleanup that restores the markup.
 */
export function listenBox(input: HTMLInputElement, box: BoxFormat, model: { accepted(): number | undefined; submit(): void }): () => void {
  // On commit, show an accepted value formatted again, unless that would hide digits the reader typed.
  const commit = (): void => {
    const value = parseBox(input.value, box.locale);
    if (!Number.isNaN(value) && !input.hasAttribute('aria-invalid') && showsExactly(value, box)) input.value = showBox(value, box);
  };
  // Step like a number box, from the typed value or else the last accepted one.
  const stepBy = (direction: 1 | -1): void => {
    if (input.disabled) return;
    const typed = parseBox(input.value, box.locale);
    const current = model.accepted();
    const from = !Number.isNaN(typed) ? typed : current ?? NaN;
    if (Number.isNaN(from)) return;
    input.value = showExact(stepBox(from, direction, input.step, input.min, input.max), box);
    model.submit();
  };
  const step = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    stepBy(event.key === 'ArrowUp' ? 1 : -1);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', step);
  const removeStepper = addStepper(input, stepBy);
  const accepted = model.accepted();
  if (accepted !== undefined) announceBox(input, accepted, box);
  return () => {
    input.removeEventListener('change', commit);
    input.removeEventListener('keydown', step);
    removeStepper();
  };
}
