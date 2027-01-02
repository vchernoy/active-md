import type { Format, Result } from '@vchernoy/calc';
import { barTextHidden, shownBy, stackLayout, stackState, stackTexts, type BarStack, type NumberResult, type StackLabels, type StackPart } from '@vchernoy/remark-active/chart';

/** The current results of a stacked chart's expressions: for each bar its show=, and for each of its segments show= and the value. */
export type StackResults = { shows: readonly (Result | undefined)[]; segmentShows: readonly (readonly (Result | undefined)[])[]; values: readonly (readonly NumberResult[])[] };

export type StackOptions = { stack: BarStack; labels: StackLabels; format: Format; locale: string | undefined; max: number | undefined };

export type StackTotal = {
  text: string;
  error: boolean;
  /** Only screen readers get the text. */
  quiet: boolean;
  /** There is no total to announce. */
  absent: boolean;
};

export type StackBarContent = {
  hidden: boolean;
  /** For each segment, its part of the text alternative. */
  parts: { hidden: boolean; text: string }[];
  total: StackTotal;
  /** The segments to draw; undefined for an empty row. */
  drawn: readonly StackPart[] | undefined;
};

/** What a stacked chart shows. `key`: whether any bar shows that segment. */
export type StackContent = { key: boolean[]; bars: StackBarContent[]; zero: number | undefined };

/** A show= that failed keeps its item shown, so the bar's text says why: the bar's own one, or else the first segment's. */
function showProblem(show: Result | undefined, segmentShows: readonly (Result | undefined)[], names: readonly string[]): string | undefined {
  if (show?.kind === 'error') return `show: ${show.message}`;
  for (const [s, result] of segmentShows.entries()) if (result?.kind === 'error') return `${names[s]}: show: ${result.message}`;
  return undefined;
}

/** Work out what the chart shows from its current results and the segments' names. */
export function stackContent({ shows, segmentShows, values }: StackResults, names: readonly string[], { stack, labels, format, locale, max }: StackOptions): StackContent {
  const visible = segmentShows.map((row, b) => row.map(r => shownBy(shows[b]) && shownBy(r)));
  const state = stackState(values, visible, stack);
  const texts = stackTexts(state, visible, names, stack, format, locale);
  const layout = state.kind === 'ok' ? stackLayout(state.values, visible, stack, max) : undefined;
  const bars = visible.map((row, b): StackBarContent => {
    // A bar with every segment hidden is hidden as a whole (#372), unless its own show= failed (#374 review).
    const shown = row.some(Boolean) || shows[b]?.kind === 'error';
    const failed = state.kind === 'error' && state.bar === b;
    const problem = failed ? undefined : showProblem(shows[b], segmentShows[b]!, names);
    const text = problem === undefined ? texts.totals[b]! : `⚠ ${problem}`;
    const error = failed || problem !== undefined;
    return {
      hidden: !shown,
      parts: segmentShows[b]!.map((r, s) => ({ hidden: !shownBy(r), text: texts.parts[b]![s]! })),
      // A total too large for a number has no text, and then no "; total" before it (#372).
      total: { text, error, quiet: !error && barTextHidden(labels, true, text), absent: state.kind === 'ok' && shown && !text },
      drawn: shown ? layout?.bars[b] : undefined,
    };
  });
  return { key: names.map((_, s) => visible.some(row => row[s]!)), bars, zero: layout?.zero };
}
