import { formatNumber, type Format } from '@vchernoy/calc';

/** The most characters (Unicode scalar values) of a column's `prefix` or `suffix` (#607). */
export const MAX_UNIT_LENGTH = 16;

/** The literal texts around a numeric column's cells: `prefix` and `suffix` on `::col` (#607). */
export type CellUnits = { prefix?: string; suffix?: string };

/**
 * A `prefix` or `suffix` as the page carries it: literal text, absent when empty or whitespace-only (spaces inside
 * a text are kept: `suffix=" %"`). Line endings are written as HTML parsing leaves them, so the text the server
 * renders and the text the runtime reads back from `data-active-cell-prefix` / `-suffix` are the same.
 */
export function unitText(raw: string | null | undefined): string | undefined {
  return raw?.trim() ? raw.replace(/\r\n?/g, '\n') : undefined;
}

/** Whether a unit text is within MAX_UNIT_LENGTH characters. An astral character is one character. */
export function unitFits(text: string): boolean {
  return text.length <= 2 * MAX_UNIT_LENGTH && [...text].length <= MAX_UNIT_LENGTH;
}

/** A column's units from its two texts; the runtime reads them from the header cell. A text the renderer refuses is dropped. */
export function cellUnits(prefix: string | null | undefined, suffix: string | null | undefined): CellUnits | undefined {
  const p = unitText(prefix), s = unitText(suffix);
  const units: CellUnits = { ...(p !== undefined && unitFits(p) ? { prefix: p } : {}), ...(s !== undefined && unitFits(s) ? { suffix: s } : {}) };
  return units.prefix !== undefined || units.suffix !== undefined ? units : undefined;
}

/**
 * The text of a numeric table cell: prefix + formatted number + suffix (#607). The one place that joins them, for
 * the server render and the runtime alike.
 *
 * A negative number keeps its sign in front of the prefix: `-$1,234`, not `$-1,234`. The sign is whatever the
 * format writes before the same number without a sign: `-` or `−` (U+2212), with the direction mark an RTL locale
 * puts around it (fa-IR writes LRM `−`, ar-EG ALM `-`, ps LRM `-` LRM). That whole lead moves, in logical order.
 * Where a locale writes the sign inside the text (Swahili compact `elfu -1.2`, Anii percent `% -12`), there is
 * no lead and the text is left as the locale wrote it, between the prefix and the suffix. So a sign is never
 * doubled or lost, and a value that shows no sign (`-0.004` as `0.00`) gets none here.
 */
export function cellText(value: number, format: Format, locale: string | undefined, units?: CellUnits): string {
  const text = formatNumber(value, format, locale);
  if (!units) return text;
  const { prefix = '', suffix = '' } = units;
  if (prefix && value < 0) {
    const unsigned = formatNumber(-value, format, locale);
    const lead = text.length - unsigned.length;
    if (lead > 0 && text.endsWith(unsigned)) return text.slice(0, lead) + prefix + unsigned + suffix;
  }
  return prefix + text + suffix;
}
