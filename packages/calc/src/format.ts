/**
 * Number formatting and parsing for bindings.
 * Formats: "auto" (default; up to 6 significant decimals), "fixed" (0 digits), "fixed:N", "int",
 * "percent:N" for a fraction (0.08 → 8%) and "pct:N" for a number already in percent (8 → 8%).
 * "percent" and "pct" alone mean N = 0, like "fixed".
 * "plain" and "plain:N" are "auto" and "fixed:N" without digit grouping (a year: 2026, not 2,026) (#144).
 * "compact:N" writes large numbers short in the locale's words (1.2K, 3.4M) with N significant digits
 * (1 to 15); "compact" alone means N = 2 (#144). Below 1e-6 or from 1e15 in magnitude, where the locale's words run
 * out and the text would grow to hundreds of digits (5e-324, 1e308), compact uses the locale's scientific notation with
 * the same N significant digits instead (1.2E-7, 1E308), so its text stays short (#391).
 */
export type Format =
  | { kind: 'auto' }
  | { kind: 'fixed'; digits: number }
  | { kind: 'percent'; digits: number }
  | { kind: 'pct'; digits: number }
  | { kind: 'int' }
  | { kind: 'plain'; digits?: number }
  /** `scientific` writes every nonzero number in scientific notation. No format name sets it; see axisFormat (#408). */
  | { kind: 'compact'; digits: number; scientific?: true };

const FORMATS = 'auto, int, fixed:N, plain or plain:N without digit grouping, compact or compact:N (1.2K) with N significant digits, percent:N for a fraction or pct:N for a number already in percent';

export function parseFormat(spec: string | undefined): Format | string {
  if (!spec || spec === 'auto') return { kind: 'auto' };
  if (spec === 'fixed') return { kind: 'fixed', digits: 0 };
  if (spec === 'int') return { kind: 'int' };
  if (spec === 'plain') return { kind: 'plain' };
  if (spec === 'compact') return { kind: 'compact', digits: 2 };
  if (spec === 'percent' || spec === 'pct') return { kind: spec, digits: 0 };
  const m = /^(fixed|percent|pct|plain|compact):(\d{1,2})$/.exec(spec);
  if (m && Number(m[2]) <= 15 && !(m[1] === 'compact' && Number(m[2]) === 0)) return { kind: m[1] as 'fixed' | 'percent' | 'pct' | 'plain' | 'compact', digits: Number(m[2]) };
  return `unknown format "${spec}" (use ${FORMATS}, with N from 0 to 15, or 1 to 15 for compact)`;
}

/** Magnitudes from which compact switches to scientific notation: below COMPACT_TINY or from COMPACT_HUGE (#391). */
const COMPACT_TINY = 1e-6;
const COMPACT_HUGE = 1e15;

/**
 * Whether compact:N writes a value in scientific notation: decided on the value rounded to N significant digits, so
 * 9.99999e-7 (which rounds to 0.000001) and 1e-6 read the same way, as do 999999999999999 and 1e15 (#402 review).
 */
function compactScientific(value: number, digits: number): boolean {
  if (value === 0 || !Number.isFinite(value)) return false;
  const rounded = Math.abs(Number(value.toPrecision(digits)));
  return rounded < COMPACT_TINY || rounded >= COMPACT_HUGE;
}

/**
 * The format for the numbers of one axis (#408). compact switches to scientific notation per number, so an axis from
 * 0 to 1.5e15 would read 0, 500T, 1E15, 1.5E15. When one of `values` needs scientific notation, all of them use it
 * (0, 5E14, 1E15, 1.5E15); zero stays 0. Every other format is returned as is.
 */
export function axisFormat(format: Format, values: readonly number[]): Format {
  return format.kind === 'compact' && values.some(v => compactScientific(v, format.digits)) ? { ...format, scientific: true } : format;
}

/**
 * Intl.NumberFormat objects, reused by locale and options (#485). Making one costs far more than
 * formatting with it, and a page formats the same few formats thousands of times (every table cell
 * and chart label). A formatter never changes once made, so sharing it can't change any text. The
 * keys come from a short list of formats, but the map is still bounded: past MAX_FORMATTERS it starts
 * again empty.
 */
const formatters = new Map<string, Intl.NumberFormat>();
const MAX_FORMATTERS = 256;
function numberFormat(locale: string | undefined, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  // JSON keeps an omitted locale (undefined → null) apart from any string, even '' (which throws).
  const key = JSON.stringify([locale ?? null, options]);
  let nf = formatters.get(key);
  if (!nf) {
    // An invalid locale throws here, as before, and nothing is stored.
    nf = new Intl.NumberFormat(locale, options);
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(key, nf);
  }
  return nf;
}

export function formatNumber(value: number, format: Format = { kind: 'auto' }, locale?: string): string {
  // pct: the number is already in percent (8 means 8%). Dividing by 100 for the locale's percent style
  // would round a float that is slightly off (8.35 / 100 shows as 8.3%), so the number is rounded as is,
  // like fixed:N, and only the percent sign and its place come from the locale's percent pattern.
  // The sign follows the locale's own negative pattern (tr-TR writes -%60), so the pattern is picked by
  // the rounded value's sign and the number goes in unsigned; a value that rounds to zero is positive.
  if (format.kind === 'pct') {
    const fixed: Format = { kind: 'fixed', digits: format.digits };
    const unsigned = formatNumber(Math.abs(value), fixed, locale);
    const negative = value < 0 && unsigned !== formatNumber(0, fixed, locale);
    let placed = false;
    return numberFormat(locale, { style: 'percent' }).formatToParts(negative ? -1 : 1).map(part => {
      if (part.type === 'integer' || part.type === 'group' || part.type === 'decimal' || part.type === 'fraction') {
        if (placed) return '';
        placed = true;
        return unsigned;
      }
      return part.value;
    }).join('');
  }
  const opts: Intl.NumberFormatOptions =
    format.kind === 'fixed' ? { minimumFractionDigits: format.digits, maximumFractionDigits: format.digits }
    : format.kind === 'percent' ? { style: 'percent', minimumFractionDigits: format.digits, maximumFractionDigits: format.digits }
    : format.kind === 'int' ? { maximumFractionDigits: 0 }
    : format.kind === 'plain' ? (format.digits === undefined ? { maximumFractionDigits: 6, useGrouping: false } : { minimumFractionDigits: format.digits, maximumFractionDigits: format.digits, useGrouping: false })
    : format.kind === 'compact' ? { notation: (format.scientific && value !== 0) || compactScientific(value, format.digits) ? 'scientific' : 'compact', maximumSignificantDigits: format.digits }
    : { maximumFractionDigits: 6 };
  const nf = numberFormat(locale, opts);
  // A negative value that rounds to zero would show as "-0" in any locale's spelling; show zero instead.
  if ((value < 0 || Object.is(value, -0)) && nf.format(-value) === nf.format(0)) return nf.format(0);
  return nf.format(value);
}

/**
 * Parse a number typed by a reader. Accepts the locale's decimal separator and also ".",
 * group separators (spaces, the locale's group character, "_"), a leading "+" or "-" and the Unicode minus.
 * Returns undefined if the text is not a number.
 */
export function parseUserNumber(text: string, locale?: string): number | undefined {
  const parts = numberFormat(locale).formatToParts(12345.6);
  const group = parts.find(p => p.type === 'group')?.value ?? ',';
  const decimal = parts.find(p => p.type === 'decimal')?.value ?? '.';
  let s = text.trim().replace(/\u2212/g, '-').replace(/[\s\u00a0\u202f_]/g, '');
  // A decimal comma is accepted only where the locale uses one; "." is always a decimal point
  // unless the text also has the locale's decimal comma (then "." groups digits, as in 1.234,5).
  const groupChar = decimal === ',' ? (s.includes(',') ? '.' : '') : group === '.' ? '' : group;
  if (groupChar) {
    const [int = '', ...rest] = s.split(decimal === ',' ? ',' : '.');
    if (int.includes(groupChar)) {
      // Groups must be three digits: reject "1,5" read as fifteen.
      if (!new RegExp(`^[+-]?\\d{1,3}(\\${groupChar}\\d{3})+$`).test(int)) return undefined;
      s = [int.split(groupChar).join(''), ...rest].join(decimal === ',' ? ',' : '.');
    }
  }
  if (decimal === ',') s = s.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
