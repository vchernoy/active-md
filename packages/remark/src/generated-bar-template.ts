import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { readColor, type ChartProblem } from './chart-items.js';
import { sliceColor } from './chart-colors.js';
import { MAX_SEGMENTS } from './chart-limits.js';
import { readRowLabel, type RowLabelContext } from './generated-bar-label.js';
import type { BarsTemplate } from './bars-cells.js';
import type { BarLines } from './stacked-bars.js';

type Segment = NonNullable<BarsTemplate['segments']>[number];

export type BarsTemplateContext = RowLabelContext & {
  /** A segment's name. `copies` is how often the page repeats it. */
  controlLabel: (node: LeafDirective, optionValue: undefined, copies: number, of: 'chart') => string;
};

/** The one ::bar line of a generated chart, the template of every row, with the ::segment lines after it. */
export function templateLines(node: ContainerDirective): BarLines | ChartProblem {
  const [bar, ...rest] = node.children.slice(1);
  if (bar?.type !== 'leafDirective' || bar.name !== 'bar')
    return { problem: 'a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', ...(bar ? { where: bar } : {}) };
  const segments: LeafDirective[] = [];
  for (const row of rest) {
    if (row.type === 'leafDirective' && row.name === 'bar') return { problem: 'a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows=', where: row };
    if (row.type !== 'leafDirective' || row.name !== 'segment') return { problem: 'a generated bars chart has one ::bar line, optionally followed by ::segment lines', where: row };
    segments.push(row);
  }
  return { bar, segments };
}

/** Reads what each row shows. `capacity` is the most rows that the chart can have. */
export function readBarsTemplate({ bar, segments }: BarLines, capacity: number, ctx: BarsTemplateContext): BarsTemplate | ChartProblem {
  const label = readRowLabel(bar, ctx);
  if (typeof label === 'string') return { problem: label, where: bar };
  const show = bar.attributes?.show;
  if (show !== undefined && !show?.trim()) return { problem: "the bar's show needs a calc expression", where: bar };
  // Every row's text names its segments, so a string in the name is repeated once per row, and the legend has it too.
  const values = segments.length ? readSegments(bar, segments, 1 + capacity, ctx) : readPlainValue(bar);
  if ('problem' in values) return values;
  return { label, ...(show ? { show: show.trim() } : {}), ...values };
}

/** ::bar[Label]{value=expr color=N show=expr}, without segments. */
function readPlainValue(bar: LeafDirective): { value: string; color: number } | ChartProblem {
  const attrs = bar.attributes ?? {};
  if (!attrs.value?.trim() || !onlyItemOptions(attrs)) return { problem: 'the ::bar line needs value= with a calc expression over row, and optionally color= and show=', where: bar };
  const color = readColor(attrs.color, 'bar');
  if (typeof color === 'string') return { problem: color, where: bar };
  return { value: attrs.value.trim(), color: color ?? 1 };
}

/** ::bar[Label]{show=expr} and its ::segment[Label]{value=expr color=N show=expr} lines. */
function readSegments(bar: LeafDirective, lines: readonly LeafDirective[], copies: number, ctx: BarsTemplateContext): { segments: Segment[] } | ChartProblem {
  const attrs = bar.attributes ?? {};
  if (attrs.value !== undefined) return { problem: 'the ::bar line has value= and ::segment lines; give one or the other', where: bar };
  if (Object.keys(attrs).some(key => key !== 'show')) return { problem: 'the ::bar line has segments, so it takes only show=; values and colors go on its ::segment lines', where: bar };
  if (lines.length > MAX_SEGMENTS) return { problem: `a bar has at most ${MAX_SEGMENTS} segments`, where: lines[MAX_SEGMENTS]! };
  const segments: Segment[] = [];
  for (const line of lines) {
    const segment = readSegment(line, segments, copies, ctx);
    if (typeof segment === 'string') return { problem: segment, where: line };
    segments.push(segment);
  }
  return { segments };
}

/** One ::segment line, after the segments `before` it. A string is the problem. */
function readSegment(line: LeafDirective, before: readonly Segment[], copies: number, ctx: BarsTemplateContext): Segment | string {
  const attrs = line.attributes ?? {};
  if (!attrs.value?.trim() || !onlyItemOptions(attrs)) return 'each segment needs value= with a calc expression over row, and optionally color= and show=';
  const label = ctx.controlLabel(line, undefined, copies, 'chart').trim();
  if (!label) return 'each segment needs a nonempty bracket label';
  if (before.some(segment => segment.label === label)) return `segment "${label}" appears twice; the segments of a bar need different labels`;
  const color = readColor(attrs.color, 'segment');
  if (typeof color === 'string') return color;
  if (attrs.show !== undefined && !attrs.show?.trim()) return `segment "${label}" show needs a calc expression`;
  return { label, value: attrs.value.trim(), color: sliceColor(before.length, color), ...(attrs.show ? { show: attrs.show.trim() } : {}) };
}

const onlyItemOptions = (attrs: object): boolean => Object.keys(attrs).every(key => ['value', 'color', 'show'].includes(key));
