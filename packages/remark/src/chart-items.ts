import type { CompiledMissingExpression } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { LeafDirective } from 'mdast-util-directive';
import { parseSliceColor } from './chart-colors.js';
import { shownBy } from './chart-values.js';
import type { ChartLabelFn, CompiledExpr, DirectiveBaseContext, LiveAttrFn, NodePosition, Session } from './directive-context.js';

/** What the lines of a pie or a written bar chart need to be read and evaluated. */
export type ChartItemContext = Pick<DirectiveBaseContext, 'at' | 'report'> & {
  session: Session;
  showsMissing: { readonly missing: true };
  chartLabel: ChartLabelFn;
  liveAttribute: LiveAttrFn;
};

/** Why a chart can't be rendered. `where`: the line with the problem; without it, the problem is the chart's. */
export type ChartProblem = { problem: string; where?: NodePosition };

export type ItemValue = { expression: string; compiled: CompiledMissingExpression };
/** A show= condition (#364): its source, for the runtime, and the compiled expression. */
export type ShowCondition = { source: string; compiled: CompiledExpr };

/** A line with one value: a ::slice, or a ::bar without segments. `name` is how messages call it: `bar "Rent"`. */
export type ChartItem = ItemValue & { name: string; content: ElementContent[]; color: number | undefined; show: ShowCondition | undefined; node: LeafDirective };

/** What is wrong with the set of options of a line with a value=, if anything. */
export function itemOptionsProblem(attrs: LeafDirective['attributes'], what: 'slice' | 'bar' | 'segment'): string | undefined {
  if (attrs?.value?.trim() && Object.keys(attrs).every(key => ['value', 'color', 'show'].includes(key))) return undefined;
  return `each ${what} needs value= with a calc expression, and optionally color= and show=`;
}

/** A color= option: undefined without one, or a message. */
export function readColor(raw: string | null | undefined, what: 'slice' | 'bar' | 'segment' | 'series' | 'point' | 'range'): number | string | undefined {
  return raw === undefined || raw === null ? undefined : parseSliceColor(raw, what);
}

/** A value= option, or a message. In a hidden chart an invalid one is kept: the runtime reports it when the chart is shown. */
export function readValue(raw: string, name: string, shown: boolean, ctx: Pick<ChartItemContext, 'session' | 'showsMissing'>): ItemValue | string {
  const expression = raw.trim();
  const compiled = ctx.session.compile(expression, 'value', undefined, ctx.showsMissing);
  const diagnostic = compiled.diagnostics[0];
  return diagnostic && shown ? `${name}: ${diagnostic.message}` : { expression, compiled };
}

/** A show= option: undefined without one, or a message. */
export function readShow(raw: string | null | undefined, name: string, shown: boolean, ctx: Pick<ChartItemContext, 'session' | 'liveAttribute'>): ShowCondition | string | undefined {
  if (raw === undefined) return undefined;
  const source = (raw ?? '').trim();
  const compiled = ctx.liveAttribute(raw, `${name} show`);
  if (typeof compiled !== 'string') return { source, compiled };
  // Inside a hidden `when` the error isn't reported yet, but the expression is kept, so the runtime
  // reports it (and keeps the item shown) once the branch is revealed (#366 review).
  return !shown && source ? { source, compiled: ctx.session.compile(source, 'value') } : compiled;
}

/** Evaluates a show= condition: falsy hides; an error keeps the item shown and is reported at its line. */
export function evaluateShow(show: ShowCondition | undefined, name: string, where: LeafDirective, shown: boolean, ctx: Pick<ChartItemContext, 'at' | 'report'>): { hidden: boolean; problem?: string } {
  if (!shown || !show) return { hidden: false };
  const result = show.compiled.evaluate();
  if (result.kind !== 'error') return { hidden: !shownBy(result) };
  ctx.report({ message: `${name}: show: ${result.message}`, severity: 'error' }, ctx.at(where));
  return { hidden: false, problem: `show: ${result.message}` };
}

/** Reads a ::slice, or a ::bar without segments. Every item problem points to its own line. */
export function readChartItem(node: LeafDirective, what: 'slice' | 'bar', shown: boolean, ctx: ChartItemContext): ChartItem | ChartProblem {
  const attrs = node.attributes ?? {};
  const problem = itemOptionsProblem(attrs, what);
  if (problem) return { problem, where: node };
  const color = readColor(attrs.color, what);
  if (typeof color === 'string') return { problem: color, where: node };
  const label = ctx.chartLabel(node, shown);
  if (!label.content.length) return { problem: `each ${what} needs a nonempty bracket label`, where: node };
  const name = `${what} "${label.name}"`;
  const value = readValue(attrs.value!, name, shown, ctx);
  if (typeof value === 'string') return { problem: value, where: node };
  const show = readShow(attrs.show, name, shown, ctx);
  if (typeof show === 'string') return { problem: show, where: node };
  return { ...value, name, content: label.content, color, show, node };
}
