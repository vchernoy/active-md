import type { LeafDirective } from 'mdast-util-directive';
import { barsLabelCells, type BarsTemplate } from './bars-cells.js';
import type { GeneratedBars } from './bars-rows.js';
import type { BarLines } from './stacked-bars.js';

/** The part of a generated chart's template that a problem is in: how messages call it, and its line. */
export type TemplatePart = { what: string; where: LeafDirective };

/** The part that the expression at `cell` is in. The cells are in `barsCells` order: label placeholders, values, show conditions. */
export function partOfCell(template: BarsTemplate, { bar, segments }: BarLines, cell: number): TemplatePart {
  const value = cell - barsLabelCells(template);
  if (value < 0) return { what: 'label', where: bar };
  const values = template.segments?.length ?? 1;
  if (value < values) return template.segments ? { what: `segment "${template.segments[value]!.label}"`, where: segments[value]! } : { what: 'value', where: bar };
  const shows = [bar, ...segments].filter(line => line.attributes?.show !== undefined);
  return { what: 'show', where: shows[value - values]! };
}

/** The part that the first problem of the built rows is in. */
export function partOfProblem(template: BarsTemplate, { bar, segments }: BarLines, { where, segment }: NonNullable<GeneratedBars['problem']>): TemplatePart {
  if (where === 'label') return { what: 'label', where: bar };
  const show = where === 'show' ? ' show' : '';
  return segment < 0 ? { what: `bar${show}`, where: bar } : { what: `segment "${template.segments![segment]!.label}"${show}`, where: segments[segment]! };
}
