import { isRadioGroup, isSelect, radioOptions, type Control } from './control-kinds.js';
import { parseBox, showBox, showExact } from './formatted-input.js';
import { announceBox, boxOf } from './number-box.js';

/** What the control shows, as the kind of value its input takes; NaN when there is none. */
export function controlValue(input: Control, text: boolean): number | string {
  if (isRadioGroup(input)) {
    const raw = radioOptions(input).find(option => option.checked)?.value;
    return text ? raw ?? NaN : Number(raw);
  }
  if (isSelect(input)) {
    // Empty text is a valid option. A listbox can also have no selected row.
    if (input.selectedIndex < 0 || (!text && input.value === '')) return NaN;
    return text ? input.value : Number(input.value);
  }
  if (text) return input.value;
  if (input.type === 'checkbox') return input.checked ? 1 : 0;
  const box = boxOf(input);
  if (box) return parseBox(input.value, box.locale);
  return input.valueAsNumber;
}

export function differsFromDefault(input: Control): boolean {
  if (isRadioGroup(input)) return radioOptions(input).some(option => option.checked !== option.defaultChecked);
  if (isSelect(input)) return input.value !== ([...input.options].find(option => option.defaultSelected)?.value ?? '');
  if (input.type === 'checkbox') return input.checked !== input.defaultChecked;
  return input.value !== input.defaultValue;
}

function matchesOption(raw: string, value: number | string): boolean {
  return typeof value === 'string' ? raw === value : Number(raw) === value;
}

export function writeControl(input: Control, value: number | string): void {
  if (isRadioGroup(input)) {
    for (const option of radioOptions(input)) option.checked = matchesOption(option.value, value);
  } else {
    if (!isSelect(input) && input.type === 'checkbox') { input.checked = value === 1; return; }
    const box = boxOf(input);
    if (box && typeof value === 'number') {
      // Values from peers, the session or initialInputs may have more decimals than the format; never round them.
      input.value = showExact(value, box);
      announceBox(input as HTMLInputElement, value, box);
    } else input.value = String(value);
  }
}

/** A control may narrow the input's range (min/max attributes); the session only knows the model's range. */
export function outsideControl(input: Control, value: number | string): string | undefined {
  if (isRadioGroup(input)) return radioOptions(input).some(option => matchesOption(option.value, value)) ? undefined : 'choose an available option';
  if (isSelect(input)) return [...input.options].some(option => matchesOption(option.value, value)) ? undefined : 'choose an available option';
  if (typeof value === 'string') return value.includes('\0') || /[\r\n]/.test(value) ? 'enter a single line without NUL' : undefined;
  if (input.type === 'checkbox') return value === 0 || value === 1 ? undefined : 'a checkbox accepts only 0 or 1';
  const min = input.min === '' ? -Infinity : Number(input.min);
  const max = input.max === '' ? Infinity : Number(input.max);
  if (value >= min && value <= max) return undefined;
  const box = boxOf(input);
  const show = (n: number) => box ? showBox(n, box) : String(n);
  if (Number.isFinite(min) && Number.isFinite(max)) return `enter a number from ${show(min)} to ${show(max)}`;
  return Number.isFinite(min) ? `enter a number of at least ${show(min)}` : `enter a number of at most ${show(max)}`;
}
