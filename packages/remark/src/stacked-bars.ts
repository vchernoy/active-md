import type { ElementContent } from 'hast';
import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { itemOptionsProblem, readColor, readShow, readValue, type ChartItemContext, type ChartProblem, type ItemValue, type ShowCondition } from './chart-items.js';
import { MAX_SEGMENTS } from './chart-limits.js';
import { createStackLegend, type LegendSegment, type SegmentedBar } from './stack-legend.js';

/** A ::bar line with the ::segment lines that follow it. */
export type BarLines = { bar: LeafDirective; segments: LeafDirective[] };
type StackedSegment = ItemValue & { show: ShowCondition | undefined; node: LeafDirective };
export type StackedBar = { name: string; content: ElementContent[]; show: ShowCondition | undefined; node: LeafDirective; segments: StackedSegment[] };
export type StackedBars = { bars: StackedBar[]; legend: LegendSegment[] };
type ReadContext = ChartItemContext & { file: VFile };

/** Reads a stacked chart: ::bar[Label]{show=expr} lines, each with its ::segment[Label]{value=expr color=N show=expr} lines. */
export function readStackedBars(groups: readonly BarLines[], shown: boolean, ctx: ReadContext): StackedBars | ChartProblem {
  const legend = createStackLegend(groups.length, shown, ctx);
  const bars: StackedBar[] = [];
  for (const [b, group] of groups.entries()) {
    const bar = readBarLine(group, shown, ctx);
    if ('problem' in bar) return bar;
    const lines: SegmentedBar = { name: bar.name, node: bar.node, segments: group.segments };
    for (const [s, node] of group.segments.entries()) {
      const problem = itemOptionsProblem(node.attributes, 'segment');
      if (problem) return { problem, where: node };
      const label = b === 0 ? legend.add(lines, node) : legend.match(lines, node, s);
      if (typeof label !== 'string') return label;
      const color = readColor(node.attributes!.color, 'segment');
      if (typeof color === 'string') return { problem: color, where: node };
      const conflict = color === undefined ? undefined : legend.setColor(s, color, label, lines);
      if (conflict) return conflict;
      const name = `${bar.name}, segment "${label}"`;
      const value = readValue(node.attributes!.value!, name, shown, ctx);
      if (typeof value === 'string') return { problem: value, where: node };
      const show = readShow(node.attributes!.show, name, shown, ctx);
      if (typeof show === 'string') return { problem: show, where: node };
      bar.segments.push({ ...value, show, node });
    }
    bars.push(bar);
  }
  return { bars, legend: legend.segments() };
}

/** Reads the ::bar line of a stacked bar. Its segments are still to be added. */
function readBarLine({ bar: node, segments }: BarLines, shown: boolean, ctx: ReadContext): StackedBar | ChartProblem {
  const attrs = node.attributes ?? {};
  const label = ctx.chartLabel(node, shown);
  const name = `bar "${label.name}"`;
  if (!label.content.length) return { problem: 'each bar needs a nonempty bracket label', where: node };
  if (!segments.length) return { problem: `${name} has no ::segment lines; in a stacked chart every bar needs them`, where: node };
  if (attrs.value !== undefined) return { problem: `${name} has value= and ::segment lines; give one or the other`, where: node };
  if (Object.keys(attrs).some(key => key !== 'show')) return { problem: `${name} has segments, so it takes only show=; values and colors go on its ::segment lines`, where: node };
  if (segments.length > MAX_SEGMENTS) return { problem: `${name} has ${segments.length} segments; a bar has at most ${MAX_SEGMENTS}`, where: segments[MAX_SEGMENTS]! };
  const show = readShow(attrs.show, name, shown, ctx);
  if (typeof show === 'string') return { problem: show, where: node };
  return { name, content: label.content, show, node, segments: [] };
}
