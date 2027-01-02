import type { ContainerDirective } from 'mdast-util-directive';
import type { ChartItemContext } from './chart-items.js';
import type { BlockErrors, CaptionFn, ChartTitleFn, DirectiveBaseContext, NodePosition } from './directive-context.js';
import { pieFigure } from './pie-figure.js';
import { pieOptionProperties, readPieOptions } from './pie-options.js';
import { drawSlices, readSlices } from './pie-slices.js';

/** What a pie needs; chart-contexts.ts puts it together (#775). */
export type PieContext = DirectiveBaseContext & ChartItemContext & Pick<BlockErrors, 'failBlock'> & {
  locale: string | undefined;
  chartTitle: ChartTitleFn;
  caption: CaptionFn;
};

/**
 * :::pie[Title]{labels=… share=… format=…} with ::slice[Label]{value=expr} children (#143). Values are
 * weights, normalized to shares of the total. Renders a figure: a caption, an empty graphic box (the
 * SVG is added after sanitizing, from numbers only) and a legend list that is also the text alternative.
 */
export function renderPie(node: ContainerDirective, ctx: PieContext): void {
  const attrs = node.attributes ?? {};
  // As in a bar chart: a problem in one child line is at that line.
  const fail = (message: string, where?: NodePosition) => ctx.failBlock(node, message, where);
  const options = readPieOptions(attrs);
  if (typeof options === 'string') return fail(options);
  const shown = ctx.isVisible(node);
  const title = ctx.chartTitle(node, shown);
  if (!title.content.length) return fail('pie needs a nonempty bracket title, e.g. :::pie[Portfolio]');
  const slices = readSlices(node.children.slice(1), shown, ctx);
  if ('problem' in slices) return fail(slices.problem, slices.where);
  const body = drawSlices(slices, options, shown, ctx);
  node.children = [];
  node.data = pieFigure(title.text, ctx.caption(title), pieOptionProperties(attrs, options), body);
}
