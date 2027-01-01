import type { InputValue } from '@vchernoy/calc';
import { isSelect, type ArrayControl } from './control-kinds.js';

export const arrayOptions = (group: ArrayControl) => isSelect(group)
  ? [...group.options] : [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];

/** Read in display order. The selection binding sorts the result. */
export function selectedValues(group: ArrayControl, text: boolean): number[] | string[] {
  const raw = arrayOptions(group).filter(option => 'selected' in option ? option.selected : option.checked).map(option => option.value);
  return text ? raw : raw.map(Number);
}

export function writeSelection(group: ArrayControl, members: readonly (number | string)[], text: boolean): void {
  const chosenValues = new Set(members);
  for (const option of arrayOptions(group)) {
    const chosen = chosenValues.has(text ? option.value : Number(option.value));
    if ('selected' in option) option.selected = chosen;
    else option.checked = chosen;
  }
}

// Only inspect Calc's bounded, private copy, never re-read a host array after validation.
export function outsideOptions(group: ArrayControl, value: InputValue, text: boolean): string | undefined {
  if (!Array.isArray(value)) return undefined;
  const offered = new Set(arrayOptions(group).map(option => text ? option.value : Number(option.value)));
  if (value.some(item => !offered.has(item))) return 'choose only available options';
  return undefined;
}

/** Whether the browser restored a selection other than the rendered one (back/forward cache, autofill). */
export const selectionRestored = (group: ArrayControl): boolean => arrayOptions(group).some(option => 'selected' in option
  ? option.selected !== option.defaultSelected : option.checked !== option.defaultChecked);
