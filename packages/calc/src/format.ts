/**
 * Number formatting and parsing for bindings.
 * Formats: "auto" (default; up to 6 significant decimals), "fixed" (0 digits), "fixed:N", "int",
 * "percent:N" for a fraction (0.08 → 8%) and "pct:N" for a number already in percent (8 → 8%).
 * "percent" and "pct" alone mean N = 0, like "fixed".
 */
export type Format = { kind: 'auto' } | { kind: 'fixed'; digits: number } | { kind: 'percent'; digits: number } | { kind: 'pct'; digits: number } | { kind: 'int' };

export function parseFormat(spec: string | undefined): Format | string {
  if (!spec || spec === 'auto') return { kind: 'auto' };
  if (spec === 'fixed') return { kind: 'fixed', digits: 0 };
  if (spec === 'int') return { kind: 'int' };
  if (spec === 'percent' || spec === 'pct') return { kind: spec, digits: 0 };
  const m = /^(fixed|percent|pct):(\d{1,2})$/.exec(spec);
  if (m && Number(m[2]) <= 15) return { kind: m[1] as 'fixed' | 'percent' | 'pct', digits: Number(m[2]) };
  return `unknown format "${spec}" (use auto, int, fixed:N, percent:N for a fraction or pct:N for a number already in percent, with N from 0 to 15)`;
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
    return new Intl.NumberFormat(locale, { style: 'percent' }).formatToParts(negative ? -1 : 1).map(part => {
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
    : { maximumFractionDigits: 6 };
  const nf = new Intl.NumberFormat(locale, opts);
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
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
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
