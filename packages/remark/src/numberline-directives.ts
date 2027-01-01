import type { ElementContent } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import type { ConstantControlValueFn, Directive, DirectiveBaseContext, FormatAttrFn, NodePosition, ShowErrorFn } from './directive-context.js';
import { numberlineFigure } from './numberline-figure.js';
import { failedMark, readMarks, type MarkContext } from './numberline-marks.js';
import { numberlineOptionProperties, readNumberlineOptions } from './numberline-options.js';
import { MAX_NUMBERLINE_ITEMS } from './visuals.js';

/** What number lines need; document-renderer.ts puts it together. `numberlineItems` counts the ticks and marks of the whole document. */
export type NumberlineContext = DirectiveBaseContext & MarkContext & {
  locale: string | undefined;
  numberlineItems: number;
  showError: ShowErrorFn;
  constantControlValue: ConstantControlValueFn;
  formatAttribute: FormatAttrFn;
  titleOf: (node: Directive) => string;
  caption: (title: string) => ElementContent;
};

/** :::numberline[Title]{min max ticks? format?} with ::point and ::range children (#167). */
export function renderNumberline(node: ContainerDirective, ctx: NumberlineContext): void {
  const attrs = node.attributes ?? {};
  // As in a bar chart: a problem in one child line is at that line.
  const fail = (message: string, where: NodePosition = node) => { ctx.showError(node, message, where); node.children = []; };
  const options = readNumberlineOptions(attrs, ctx);
  if (typeof options === 'string') return fail(options);
  const title = ctx.titleOf(node);
  if (!title) return fail('numberline needs a nonempty bracket title, e.g. :::numberline[Fractions]{min=0 max=1}');
  const shown = ctx.isVisible(node);
  const marks = readMarks(node.children.slice(1), shown, ctx);
  if ('problem' in marks) return fail(marks.problem, marks.where);
  // Charged only for a number line that renders, like grid cells; reported even in a hidden branch.
  const cost = options.ticks.length + marks.length;
  if (ctx.numberlineItems + cost > MAX_NUMBERLINE_ITEMS) {
    const message = `document exceeds ${MAX_NUMBERLINE_ITEMS} number-line ticks and marks in total`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.numberlineItems += cost;
  const failed = shown ? failedMark(marks) : undefined;
  if (failed) ctx.report({ message: `${failed.mark.name}: ${failed.message}`, severity: 'error' }, ctx.at(failed.mark.node));
  node.children = [];
  node.data = numberlineFigure({
    title, caption: ctx.caption(title), properties: numberlineOptionProperties(attrs, options), options, marks, shown, failed, locale: ctx.locale,
  });
}
