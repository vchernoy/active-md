import type { ElementContent } from 'hast';
import type { RootContent } from 'mdast';
import { sliceColor } from './chart-colors.js';
import { evaluateShow, readChartItem, type ChartItem, type ChartItemContext, type ChartProblem } from './chart-items.js';
import { MAX_SLICES } from './chart-limits.js';
import { element, span } from './hast-nodes.js';
import type { NumberResult } from './number-results.js';
import type { PieBody } from './pie-figure.js';
import type { PieOptions } from './pie-options.js';
import { pieState } from './pie-state.js';
import { pieTexts, type PieText } from './pie-texts.js';

/** A ::slice line with its value now and its color in the pie. */
export type Slice = ChartItem & { result: NumberResult; color: number };

/** Reads the ::slice[Label]{value=expr color=N show=expr} lines of a pie. Each value is evaluated before the next line is read. */
export function readSlices(lines: readonly RootContent[], shown: boolean, ctx: ChartItemContext): Slice[] | ChartProblem {
  if (!lines.length || lines.length > MAX_SLICES) return { problem: `pie needs 1 to ${MAX_SLICES} slices` };
  const slices: Slice[] = [];
  for (const line of lines) {
    if (line.type !== 'leafDirective' || line.name !== 'slice') return { problem: 'pie children must be ::slice[label]{value=expression}', where: line };
    const slice = readChartItem(line, 'slice', shown, ctx);
    if ('problem' in slice) return slice;
    slices.push({ ...slice, result: shown ? slice.compiled.evaluate() : { kind: 'value', value: 0 }, color: sliceColor(slices.length, slice.color) });
  }
  return slices;
}

/** Evaluates the show= conditions, reports the errors, and draws one legend row per slice: its color, its label and its share or value. */
export function drawSlices(slices: readonly Slice[], { labels, share, format }: PieOptions, shown: boolean, ctx: Pick<ChartItemContext, 'at' | 'report'> & { locale: string | undefined }): PieBody {
  // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
  const shows = slices.map(slice => evaluateShow(slice.show, slice.name, slice.node, shown, ctx));
  const visible = shows.map(show => !show.hidden);
  const state = shown ? pieState(slices.map(slice => slice.result), visible) : undefined;
  const { texts, status }: PieText = state ? pieTexts(state, slices.length, labels, share, format, ctx.locale, visible) : { texts: slices.map(() => ''), status: '' };
  if (state?.kind === 'error') ctx.report({ message: `${slices[state.index]!.name}: ${state.message}`, severity: 'error' }, ctx.at(slices[state.index]!.node));
  const rows = slices.map((slice, i): ElementContent => {
    const failed = state?.kind === 'error' && state.index === i;
    const problem = !failed && shows[i]!.problem;
    return element('li', {
      className: ['active-chart-item'], dataActiveSlice: slice.expression, ...(slice.show ? { dataActiveShow: slice.show.source } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}),
    }, [
      span(['active-chart-swatch', `active-chart-c${slice.color}`], []),
      span(['active-chart-label'], slice.content),
      span(['active-chart-share', ...(failed || problem ? ['active-error'] : [])], problem ? `⚠ ${problem}` : texts[i]!),
    ]);
  });
  return { shares: state?.kind === 'ok' ? state.shares : undefined, colors: slices.map(slice => slice.color), rows, status };
}
