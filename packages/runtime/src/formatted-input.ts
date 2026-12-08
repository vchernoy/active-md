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

const SPACES = /[\s\u00a0\u202f\u2009]/g;
/** Direction marks some locales put around numbers and signs (he-IL, ar-EG). */
const BIDI = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;

/** The locale's own digits 0..9 (Arabic-Indic for ar-EG, Persian for fa-IR), mapped to ASCII. */
function localDigits(locale: string | undefined): Map<string, string> {
  const format = new Intl.NumberFormat(locale, { useGrouping: false });
  return new Map(Array.from({ length: 10 }, (_, digit) => [format.format(digit), String(digit)]));
}

/**
 * Read text typed in the locale's own way: group separators (including spaces) are ignored, the locale's
 * decimal separator and its minus sign are understood. Anything else, or an empty box, reads as NaN.
 */
export function parseBox(text: string, locale: string | undefined): number {
  const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(-12345.6);
  const part = (type: string, fallback: string) => (parts.find(p => p.type === type)?.value ?? fallback).replace(BIDI, '') || fallback;
  const group = part('group', ',');
  const decimal = part('decimal', '.');
  const minus = part('minusSign', '-');
  const strip = (value: string) => value.replace(BIDI, '');
  let t = strip(text).replace(SPACES, '');
  for (const [local, ascii] of localDigits(locale)) if (local !== ascii) t = t.split(local).join(ascii);
  if (!/^[\s\u00a0\u202f\u2009]$/.test(group)) t = t.split(group).join('');
  t = t.split(minus).join('-').replace(/\u2212/g, '-');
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

/** The box's format when it keeps every digit of `value`; otherwise the same grouping with all of its decimals. */
export function showExact(value: number, box: BoxFormat): string {
  if (showsExactly(value, box)) return showBox(value, box);
  return new Intl.NumberFormat(box.locale, { useGrouping: true, minimumFractionDigits: box.digits, maximumFractionDigits: 20 }).format(value);
}

/** Decimal places of a number or numeric attribute, including exponent notation (1e-7 has 7). */
function decimalsOf(text: string): number {
  const [mantissa = '', exponent] = text.toLowerCase().split('e');
  const places = (mantissa.split('.')[1] ?? '').length - Number(exponent ?? 0);
  return Math.max(0, places);
}

/** One ArrowUp/ArrowDown step from `value`, rounded to the step's decimals and kept within min/max. */
export function stepBox(value: number, direction: 1 | -1, step: string, min: string, max: string): number {
  const size = Number(step) > 0 ? Number(step) : 1;
  const decimals = Math.max(decimalsOf(String(size)), decimalsOf(String(value)));
  let next = Number((value + direction * size).toFixed(Math.min(20, decimals)));
  if (min !== '' && Number.isFinite(Number(min))) next = Math.max(Number(min), next);
  if (max !== '' && Number.isFinite(Number(max))) next = Math.min(Number(max), next);
  return next;
}

/** Characters needed for the widest value the box can show, plus one, within 3..14. */
export function boxWidth(box: BoxFormat, min: string, max: string, current: string): number {
  const bounds = [min, max].filter(text => text.trim() && Number.isFinite(Number(text)));
  const lengths = bounds.map(text => showBox(Number(text), box).length);
  // Like a plain number box (inputWidth): without both bounds, 8 characters or more when the start needs it.
  const least = bounds.length < 2 ? 8 : 3;
  return Math.max(least, Math.min(14, Math.max(current.length, ...lengths) + 1));
}
