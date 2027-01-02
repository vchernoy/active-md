import { formatNumber, type Format } from '@vchernoy/calc';
import { NOTHING_SHOWN } from './chart-values.js';
import { MISSING_TEXT } from './number-results.js';
import type { PieState } from './pie-state.js';

/** What the legend shows beside each slice. */
export type PieLabels = 'percent' | 'value' | 'both' | 'none';
export const PIE_LABELS: readonly PieLabels[] = ['percent', 'value', 'both', 'none'];

export type PieText = { texts: string[]; status: string };

/** The legend text of each slice and the chart's status line (empty when the chart is drawn).
 * `share` formats the percentages: a percent format (#151), or a digit count as before 0.16. */
export function pieTexts(state: PieState, count: number, labels: PieLabels, share: Format | number, format: Format, locale?: string, shown?: readonly boolean[]): PieText {
  const texts = Array.from({ length: count }, () => '');
  if (state.kind === 'error') {
    texts[state.index] = `⚠ ${state.message}`;
    return { texts, status: '' };
  }
  // A missing slice (#547) isn't drawn, so its row says why, with labels=none too.
  state.missing?.forEach((missing, i) => { if (missing) texts[i] = MISSING_TEXT; });
  if (state.kind === 'empty') return { texts, status: emptyStatus(texts.filter((_, i) => !shown || shown[i])) };
  if (labels === 'none') return { texts, status: '' };
  const shareFormat: Format = typeof share === 'number' ? { kind: 'percent', digits: share } : share;
  for (let i = 0; i < count; i++) {
    if ((shown && !shown[i]) || state.missing?.[i]) continue;
    const percent = formatNumber(state.shares[i]!, shareFormat, locale);
    const value = formatNumber(state.values[i]!, format, locale);
    texts[i] = labels === 'percent' ? percent : labels === 'value' ? value : `${value} (${percent})`;
  }
  return { texts, status: '' };
}

/** Why there is no pie. `visible`: the texts of the slices that aren't hidden. */
function emptyStatus(visible: readonly string[]): string {
  if (!visible.length) return NOTHING_SHOWN;
  const missing = visible.filter(text => text === MISSING_TEXT).length;
  if (!missing) return 'Nothing to show: every slice is 0.';
  return missing === visible.length ? 'Nothing to show: no slice has a value.' : 'Nothing to show: every slice is 0 or missing.';
}
