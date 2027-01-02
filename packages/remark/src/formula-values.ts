import { formatNumber, type Format } from '@vchernoy/calc';
import { MISSING_TEXT, type NumberResult } from './number-results.js';
import { numericBinding } from './numeric-binding.js';
import { scanPlaceholders, type PlaceholderMatch } from './placeholder-scan.js';
import { formattedTextToTex, formattedTexNumber, texNumber } from './tex-number.js';
import { needsParentheses } from './tex-parentheses.js';
import { textModeReader } from './tex-text-mode.js';

/** The calc expressions used in a TeX template, without optional format specs. */
export function placeholders(tex: string): string[] {
  return scanPlaceholders(tex).matches.map(m => numericBinding(m.source).expression);
}

/**
 * Substitute results into a template, in the order of {@link placeholders}. Every value is one TeX group, so `x^{{n}}`
 * and `\\sqrt{{n}}` keep the whole number as the argument.
 */
export function substitute(tex: string, results: readonly NumberResult[], locale?: string): string {
  const inTextMode = textModeReader(tex);
  let out = '', last = 0;
  for (const [i, match] of scanPlaceholders(tex).matches.entries()) {
    out += `${tex.slice(last, match.start)}{${resultAsTex(tex, match, results[i], inTextMode(match), locale)}}`;
    last = match.end;
  }
  return out + tex.slice(last);
}

/**
 * What a formula shows for a placeholder. Errors show as a red "?"; the message stays out of TeX. A missing number
 * (#547) is a dash set as text, valid wherever a group is, in math and in text mode.
 */
function resultAsTex(tex: string, match: PlaceholderMatch, result: NumberResult | undefined, textMode: boolean, locale: string | undefined): string {
  const { format, problem } = numericBinding(match.source);
  if (!problem && result?.kind === 'none') return formattedTextToTex(MISSING_TEXT);
  if (problem || result?.kind !== 'value') return '\\color{red}?';
  const number = numberAsTex(result.value, format, textMode, locale);
  // Unknown built-in/user macros may enter text mode only during expansion.
  // Let KaTeX choose at parse time: math gets visible parentheses, text gets
  // the unchanged number. Known text/verbatim contexts keep their old bytes.
  return !textMode && needsParentheses(tex, match, result.value, number) ? `\\TextOrMath{${number}}{\\left(${number}\\right)}` : number;
}

function numberAsTex(value: number, format: Format | undefined, textMode: boolean, locale: string | undefined): string {
  if (!format) return texNumber(value);
  return textMode ? formattedTextToTex(formatNumber(value, format, locale)) : formattedTexNumber(value, format, locale);
}
