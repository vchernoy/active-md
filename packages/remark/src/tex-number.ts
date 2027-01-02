import { formatNumber, type Format } from '@vchernoy/calc';

/** A number as TeX: no grouping, "." as decimal point, at most 6 decimals. */
export function texNumber(value: number): string {
  const s = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  if (/e/i.test(s)) {
    const [m, e] = s.split(/e/i);
    return `${m}\\times 10^{${Number(e)}}`;
  }
  return s;
}

/**
 * A number in the format and the locale of the reader, as math. Some locales write scientific notation as
 * mantissa × localized-10 ^ exponent (#408): in math its exponent is raised.
 */
export function formattedTexNumber(value: number, format: Format, locale?: string): string {
  const text = formatNumber(value, format, locale);
  const power = /^(.+)×(\p{Decimal_Number}+)\^([\p{Cf}+\-−]*\p{Decimal_Number}+)$/u.exec(text);
  if (power) {
    // Built-in macros can enter text mode only when KaTeX expands them.
    const math = `${formattedTextToTex(power[1]!)}\\times ${formattedTextToTex(power[2]!)}^{${formattedTextToTex(power[3]!)}}`;
    return `\\TextOrMath{${formattedTextToTex(text)}}{${math}}`;
  }
  return formattedTextToTex(text);
}

const ESCAPES: Readonly<Record<string, string>> = {
  ',': '{,}', '%': '\\%', '\\': '\\backslash{}', '{': '\\{', '}': '\\}',
  '$': '\\$', '&': '\\&', '#': '\\#', '_': '\\_', '^': '\\text{\\textasciicircum}', '~': '\\text{\\textasciitilde}',
};

/**
 * Escape locale-formatted numeric text before it crosses the TeX boundary; it is valid in math and in text mode.
 * ASCII digits, "." and signs stay math; every other character that isn't a TeX special or a space is text, and a run
 * of them is one `\\text{…}`, so a compact word such as "مليون" or "हज़ार" (with its combining marks) is shaped as one
 * word (#391).
 */
export function formattedTextToTex(text: string): string {
  let out = '', run = '', afterText = false;
  for (const char of text) {
    const math = /^[0-9.+-]$/.test(char) ? char : /\s/u.test(char) ? '\\,' : ESCAPES[char];
    if (math === undefined) { run += char; continue; }
    if (run) { out += `\\text{${run}}`; run = ''; afterText = true; }
    // A sign right after a text run is an exponent's ("1.2E-7"): braced, KaTeX sets it as an ordinary symbol instead of
    // a binary minus with spaces around it (#402 review).
    out += afterText && (math === '-' || math === '+') ? `{${math}}` : math;
    afterText = false;
  }
  return run ? `${out}\\text{${run}}` : out;
}
