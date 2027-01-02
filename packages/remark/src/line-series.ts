import type { ElementContent } from 'hast';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { sliceColor } from './chart-colors.js';
import { readColor, type ChartProblem, type ShowCondition } from './chart-items.js';
import type { ChartLabelFn, LiveAttrFn } from './directive-context.js';
import { MAX_SERIES, type LineTemplate } from './line-cells.js';

/** A ::series[Label]{value=expr color=N show=expr} line. `name` is how messages call it, `label` its current text, and `key` what tells it from the others. */
export type Series = { label: string; name: string; key: string; content: ElementContent[]; value: string; color: number; show?: ShowCondition; node: LeafDirective };
export type SeriesContext = { chartLabel: ChartLabelFn; liveAttribute: LiveAttrFn };

/** Reads the lines of a :::line. `shown`: whether the chart is, so that live labels are worth computing. */
export function readSeriesList(lines: ContainerDirective['children'], shown: boolean, ctx: SeriesContext): Series[] | ChartProblem {
  const list: Series[] = [];
  for (const line of lines) {
    if (line.type !== 'leafDirective' || line.name !== 'series') return { problem: 'line children must be ::series[Label]{value=expression}', where: line };
    if (list.length >= MAX_SERIES) return { problem: `a line chart has at most ${MAX_SERIES} series`, where: line };
    const series = readSeries(line, list, shown, ctx);
    if (typeof series === 'string') return { problem: series, where: line };
    list.push(series);
  }
  return list.length ? list : { problem: 'line needs 1 to 8 ::series[Label]{value=expression} lines' };
}

/** One line, after the series `before` it. A string is the problem. */
function readSeries(line: LeafDirective, before: readonly Series[], shown: boolean, ctx: SeriesContext): Series | string {
  const attrs = line.attributes ?? {};
  if (!attrs.value?.trim() || Object.keys(attrs).some(key => !['value', 'color', 'show'].includes(key))) return 'each series needs value= with a calc expression over row, and optionally color= and show=';
  const { text, name, key, content } = ctx.chartLabel(line, shown);
  if (!content.length) return 'each series needs a nonempty bracket label, e.g. ::series[Balance]{value=row.balance}';
  if (before.some(series => series.key === key)) return `series "${name}" appears twice; the series of a line chart need different labels`;
  const color = readColor(attrs.color, 'series');
  if (typeof color === 'string') return color;
  const series = { label: text, name, key, content, value: attrs.value.trim(), color: sliceColor(before.length, color), node: line };
  if (attrs.show === undefined) return series;
  const compiled = ctx.liveAttribute(attrs.show, `series "${name}" show`);
  return typeof compiled === 'string' ? compiled : { ...series, show: { source: attrs.show!.trim(), compiled } };
}

/** What the rows are computed and drawn from. */
export const lineTemplate = (x: string | undefined, list: readonly Series[]): LineTemplate =>
  ({ ...(x !== undefined ? { x } : {}), series: list.map(({ label, value, color, show }) => ({ label, value, color, ...(show ? { show: show.source } : {}) })) });
