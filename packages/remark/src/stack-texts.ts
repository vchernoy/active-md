import { formatNumber, type Format } from '@vchernoy/calc';
import { MISSING_TEXT } from './number-results.js';
import type { BarStack, StackState } from './stack-state.js';

/** A stacked chart's texts: per bar, its total (or `⚠ …` on the failing bar), and per segment its part of the text alternative. */
export type StackTexts = { totals: string[]; parts: string[][] };

/**
 * The texts of a stacked chart, formatted with the chart's format: each bar's total, and each segment's part of the bar's
 * text alternative ("Contributed 70,000", then ", Growth 45,000" …; with `percent` also its share, "(55%)"). Hidden items
 * have no text, and a total too large for a number is empty. A missing segment (#547) reads "Growth —", and so does its
 * bar's total: as in Calc, a sum with a missing part is missing. On an error, the failing bar's total is `⚠ segment: message` and every other text is empty.
 */
export function stackTexts(state: StackState, shown: readonly (readonly boolean[])[], labels: readonly string[], stack: BarStack, format: Format, locale?: string): StackTexts {
  const totals = shown.map(() => '');
  const parts = shown.map(row => row.map(() => ''));
  if (state.kind === 'error') {
    totals[state.bar] = `⚠ ${labels[state.segment] ?? ''}: ${state.message}`;
    return { totals, parts };
  }
  shown.forEach((flags, b) => {
    const row = state.values[b] ?? [], missing = state.missing?.[b];
    const segments = [...row.keys()].filter(s => flags[s] === true);
    // A bar with nothing shown (hidden itself, or every segment hidden) has no text.
    if (!segments.length) return;
    const { sum, share } = barSum(row, segments);
    // A total beyond the largest number (two segments of 1e308) is left out rather than shown as ∞ (#372); the
    // segments still lay out, and their parts still give each value.
    totals[b] = missing?.includes(true) ? MISSING_TEXT : Number.isFinite(sum) ? formatNumber(sum, format, locale) : '';
    segments.forEach((s, i) => {
      const value = missing?.[s] ? MISSING_TEXT : formatNumber(row[s]!, format, locale);
      const percent = stack === 'percent' && !missing?.[s] ? ` (${formatNumber(share(s), { kind: 'percent', digits: 0 }, locale)})` : '';
      parts[b]![s] = `${i ? ', ' : ''}${labels[s] ?? ''} ${value}${percent}`;
    });
  });
  return { totals, parts };
}

/** The sum of a bar's shown segments, and the share of each in it. Scaled by the largest value, so that only the sum itself can be too large. */
function barSum(row: readonly number[], segments: readonly number[]): { sum: number; share: (segment: number) => number } {
  const m = Math.max(0, ...row.map(Math.abs));
  const total = m > 0 ? segments.reduce((sum, s) => sum + row[s]! / m, 0) : 0;
  return { sum: total * m, share: s => (total > 0 ? row[s]! / m / total : 0) };
}
