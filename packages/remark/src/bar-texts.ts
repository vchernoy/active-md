import { formatNumber, type Format } from '@vchernoy/calc';
import type { BarState } from './bar-state.js';
import { MISSING_TEXT } from './number-results.js';

export type BarLabels = 'value' | 'none';
export const BAR_LABELS: readonly BarLabels[] = ['value', 'none'];
/** What a stacked bar shows as text: its total (default), each segment's value, or nothing (screen readers still get it). */
export type StackLabels = 'total' | 'value' | 'none';
export const STACK_LABELS: readonly StackLabels[] = ['total', 'value', 'none'];

/**
 * Whether a bar's value (or a stacked bar's total) is only for screen readers. labels=none hides it from sight, except
 * for a missing number (#547), whose empty row would look like 0. labels=value shows a stacked bar's segments instead.
 */
export function barTextHidden(labels: BarLabels | StackLabels, stacked: boolean, text: string): boolean {
  if (labels === 'none') return text !== MISSING_TEXT;
  return stacked && labels === 'value';
}

/** The value text of each bar: the formatted value, — when it is missing (#547), or `⚠ message` on the failing bar. With labels=none the
 * text is still there, visually hidden, so the list stays the text alternative. */
export function barTexts(state: BarState, count: number, format: Format, locale?: string, shown?: readonly boolean[]): string[] {
  if (state.kind === 'error') {
    const texts = Array.from({ length: count }, () => '');
    texts[state.index] = `⚠ ${state.message}`;
    return texts;
  }
  return state.values.map((v, i) => (shown && !shown[i] ? '' : state.missing?.[i] ? MISSING_TEXT : formatNumber(v, format, locale)));
}
