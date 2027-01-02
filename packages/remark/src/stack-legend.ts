import type { ElementContent } from 'hast';
import type { LeafDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { sliceColor } from './chart-colors.js';
import type { ChartProblem } from './chart-items.js';
import type { ChartLabel, ChartLabelFn } from './directive-context.js';
import { labelSource } from './plugin-helpers.js';

/** A ::bar line and the ::segment lines after it. `name` is how messages call it: `bar "2024"`. */
export type SegmentedBar = { name: string; node: LeafDirective; segments: readonly LeafDirective[] };
/** One segment of every bar. `text` is its label's current text, `name` its label in messages (#392). */
export type LegendSegment = { text: string; name: string; content: ElementContent[]; color: number };

/**
 * The legend of a stacked chart. Every bar has the same segments in the same order, and a segment has one color, so one
 * legend explains all bars. The first bar names the segments; the other bars are compared with it.
 */
export function createStackLegend(barCount: number, shown: boolean, ctx: { file: VFile; chartLabel: ChartLabelFn }) {
  const entries: { label: ChartLabel; source: string; color?: { value: number; bar: string } }[] = [];
  let firstBar = '';
  const emptyLabel = (where: LeafDirective): ChartProblem => ({ problem: 'each segment needs a nonempty bracket label', where });

  return {
    /** Adds a segment of the first bar. Gives the segment's name in messages. */
    add(bar: SegmentedBar, segment: LeafDirective): string | ChartProblem {
      // Each bar's text names its segments, so a string in the name is repeated once per bar.
      const label = ctx.chartLabel(segment, shown, 1 + barCount);
      if (!label.content.length) return emptyLabel(segment);
      if (entries.some(entry => entry.label.key === label.key)) return { problem: `segment "${label.name}" appears twice in ${bar.name}; the segments of a bar need different labels`, where: segment };
      firstBar = bar.name;
      entries.push({ label, source: labelSource(segment, ctx.file).trim() });
      return label.name;
    },

    /** Checks segment `s` of a later bar against the first bar. Gives the segment's name in messages. */
    match(bar: SegmentedBar, segment: LeafDirective, s: number): string | ChartProblem {
      const entry = entries[s];
      // Only the first bar's segment labels are rendered. A later bar's label with the same source is the same label,
      // so it isn't evaluated, charged to the label budget or reported again (#392).
      const label = entry && entry.source === labelSource(segment, ctx.file).trim() ? entry.label : ctx.chartLabel(segment, shown);
      if (!label.content.length) return emptyLabel(segment);
      const sameLabel = entry?.label.key === label.key;
      if (sameLabel && bar.segments.length === entries.length) return label.name;
      const names = entries.map(({ label: { name } }) => name).join(', ');
      return { problem: `${bar.name} must have the same segments as ${firstBar}, in the same order (${names}), so the chart has one legend`, where: sameLabel ? bar.node : segment };
    },

    /** Gives segment `s` the color that a bar has for it. `name`: the segment's name in this bar. */
    setColor(s: number, value: number, name: string, bar: SegmentedBar): ChartProblem | undefined {
      const entry = entries[s]!;
      if (entry.color && entry.color.value !== value) return { problem: `segment "${name}" has color ${value} here but color ${entry.color.value} in ${entry.color.bar}; a segment keeps one color, for one legend`, where: bar.segments[s]! };
      entry.color = { value, bar: bar.name };
      return undefined;
    },

    /** The segments in order; one without a color= gets the color of its position. */
    segments: (): LegendSegment[] => entries.map(({ label: { text, name, content }, color }, s) => ({ text, name, content, color: sliceColor(s, color?.value) })),
  };
}
