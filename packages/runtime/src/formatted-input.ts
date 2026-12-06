import { formatNumber, parseFormat, type Format } from '@vchernoy/calc';

/**
 * Formatted number boxes (#190): `:edit{format=int|fixed:N}` renders a text input with role="spinbutton"
 * that shows digit grouping for the document locale. These helpers read and write such a box.
 */
export type BoxFormat = { format: Format; digits: number; locale: string | undefined };

/** The box's format, when it is a formatted text box (`data-active-format` on a text input). */
export function boxFormat(input: HTMLInputElement, locale: string | undefined): BoxFormat | undefined {
  if (input.type !== 'text') return undefined;
  const format = parseFormat(input.dataset.activeFormat ?? undefined);
  if (typeof format === 'string' || (format.kind !== 'int' && format.kind !== 'fixed')) return undefined;
  return { format, digits: format.kind === 'fixed' ? format.digits : 0, locale };
}

const SPACES = /[\s   ]/g;

/**
 * Read text typed in the locale's own way: group separators (including spaces) are ignored, the locale's
 * decimal separator and its minus sign are understood. Anything else, or an empty box, reads as NaN.
 */
export function parseBox(text: string, locale: string | undefined): number {
  const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(-12345.6);
  const group = parts.find(part => part.type === 'group')?.value ?? ',';
  const decimal = parts.find(part => part.type === 'decimal')?.value ?? '.';
  const minus = parts.find(part => part.type === 'minusSign')?.value ?? '-';
  let t = text.replace(SPACES, '');
  if (!/^[\s   ]$/.test(group)) t = t.split(group).join('');
  t = t.split(minus).join('-').replace(/−/g, '-');
  if (decimal !== '.') t = t.split(decimal).join('.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
  return Number(t);
}

export function showBox(value: number, box: BoxFormat): string {
  return formatNumber(value, box.format, box.locale);
}

/** Whether showing `value` in the box keeps every digit (so re-formatting after an edit loses nothing). */
export function showsExactly(value: number, box: BoxFormat): boolean {
  return parseBox(showBox(value, box), box.locale) === value;
}

/** One ArrowUp/ArrowDown step from `value`, rounded to the step's decimals and kept within min/max. */
export function stepBox(value: number, direction: 1 | -1, step: string, min: string, max: string): number {
  const size = Number(step) > 0 ? Number(step) : 1;
  const decimals = (step.split('.')[1] ?? '').length;
  let next = Number((value + direction * size).toFixed(Math.min(20, decimals)));
  if (min !== '' && Number.isFinite(Number(min))) next = Math.max(Number(min), next);
  if (max !== '' && Number.isFinite(Number(max))) next = Math.min(Number(max), next);
  return next;
}

/** Characters needed for the widest value the box can show, plus one, within 3..14. */
export function boxWidth(box: BoxFormat, min: string, max: string, current: string): number {
  const lengths = [min, max].filter(text => text.trim() && Number.isFinite(Number(text))).map(text => showBox(Number(text), box).length);
  return Math.max(3, Math.min(14, Math.max(current.length, ...lengths) + 1));
}
