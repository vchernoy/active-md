import { parseFormat, type Format } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { ContainerDirective } from 'mdast-util-directive';
import { evaluateShow, readChartItem, type ChartItem } from './chart-items.js';
import { MAX_SLICES, PIE_LABELS, pieState, pieTexts, sliceColor, type NumberResult, type PieLabels } from './chart.js';
import type { CaptionFn, ChartLabel, ChartTitleFn, DirectiveBaseContext, LiveAttrFn, NodePosition, Session, ShowErrorFn } from './directive-context.js';
import type { LeafDirective } from 'mdast-util-directive';
import type { Paragraph } from 'mdast';

export type PieContext = DirectiveBaseContext & {
  locale: string | undefined;
  session: Session;
  showsMissing: { readonly missing: true };
  showError: ShowErrorFn;
  chartTitle: ChartTitleFn;
  chartLabel: (node: LeafDirective | Paragraph, shown: boolean) => ChartLabel;
  liveAttribute: LiveAttrFn;
  caption: CaptionFn;
};

/**
 * :::pie[Title]{labels=… share=… format=…} with ::slice[Label]{value=expr} children (#143). Values are
 * weights, normalized to shares of the total. Renders a figure: a caption, an empty graphic box (the
 * SVG is added after sanitizing, from numbers only) and a legend list that is also the text alternative.
 */
export function renderPie(node: ContainerDirective, ctx: PieContext): void {
  const attrs = node.attributes ?? {};
  // As in a bar chart: a problem in one child line is at that line, or at the chart if a plugin made the line.
  const fail = (message: string, where: NodePosition = node) => { ctx.showError(node, message, where.position ? where : node); node.children = []; };
  if (Object.keys(attrs).some(key => !['labels', 'share', 'digits', 'format'].includes(key))) return fail('pie accepts only labels, share (or digits), and format');
  const labels = (attrs.labels ?? 'percent') as PieLabels;
  if (!PIE_LABELS.includes(labels)) return fail(`unknown labels "${attrs.labels ?? ''}" (use percent, value, both or none)`);
  // The percentages: share=percent:N (#151), or the older digits=N, which means the same.
  let share: Format = { kind: 'percent', digits: 0 };
  if (attrs.share !== undefined && attrs.digits !== undefined) return fail('use share=percent:N or digits=N, not both');
  if (attrs.share !== undefined || attrs.digits !== undefined) {
    const what = attrs.share !== undefined ? 'share' : 'digits';
    if (labels !== 'percent' && labels !== 'both') return fail(`${what} sets how percentages are shown; it needs labels=percent or labels=both`);
  }
  if (attrs.share !== undefined) {
    const parsed = parseFormat(attrs.share ?? undefined);
    if (typeof parsed === 'string') return fail(parsed);
    if (parsed.kind !== 'percent') return fail('share is a fraction of the total: use share=percent or share=percent:N');
    share = parsed;
  }
  if (attrs.digits !== undefined) {
    if (!/^\d{1,2}$/.test(attrs.digits ?? '') || Number(attrs.digits) > 15) return fail('digits must be a whole number from 0 to 15');
    share = { kind: 'percent', digits: Number(attrs.digits) };
  }
  let format: Format = { kind: 'auto' };
  if (attrs.format !== undefined) {
    if (labels !== 'value' && labels !== 'both') return fail('format sets how values are shown; it needs labels=value or labels=both');
    const parsed = parseFormat(attrs.format ?? undefined);
    if (typeof parsed === 'string') return fail(parsed);
    format = parsed;
  }
  const shown = ctx.isVisible(node);
  const heading = ctx.chartTitle(node, shown);
  const title = heading.text;
  if (!heading.content.length) return fail('pie needs a nonempty bracket title, e.g. :::pie[Portfolio]');
  const slices = node.children.slice(1);
  if (!slices.length || slices.length > MAX_SLICES) return fail(`pie needs 1 to ${MAX_SLICES} slices`);
  const items: (ChartItem & { result: NumberResult; color: number })[] = [];
  for (const slice of slices) {
    if (slice.type !== 'leafDirective' || slice.name !== 'slice') return fail('pie children must be ::slice[label]{value=expression}', slice);
    const item = readChartItem(slice, 'slice', shown, ctx);
    if ('problem' in item) return fail(item.problem, item.where);
    items.push({ ...item, result: shown ? item.compiled.evaluate() : { kind: 'value', value: 0 }, color: sliceColor(items.length, item.color) });
  }
  // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
  const shows = items.map(item => evaluateShow(item.show, item.name, item.node, shown, ctx));
  const visible = shows.map(s => !s.hidden);
  const state = shown ? pieState(items.map(item => item.result), visible) : { kind: 'empty' as const };
  const text = shown ? pieTexts(state, items.length, labels, share, format, ctx.locale, visible) : { texts: items.map(() => ''), status: '' };
  if (state.kind === 'error') ctx.report({ message: `${items[state.index]!.name}: ${state.message}`, severity: 'error' }, ctx.at(slices[state.index]!));
  node.children = [];
  const legend: ElementContent[] = items.map((item, i) => {
    const failed = state.kind === 'error' && state.index === i;
    const problem = !failed && shows[i]!.problem;
    return {
      type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveSlice: item.expression, ...(item.show ? { dataActiveShow: item.show.source } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}) }, children: [
        { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${item.color}`] }, children: [] },
        { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: item.content },
        { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(failed || problem ? ['active-error'] : [])] }, children: [{ type: 'text', value: problem ? `⚠ ${problem}` : text.texts[i]! }] },
      ],
    };
  });
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-pie'], dataActiveChart: 'pie', dataActivePieLabels: labels,
      ...(attrs.share !== undefined || attrs.digits !== undefined ? { dataActivePieShare: `percent:${(share as { digits: number }).digits}` } : {}),
      ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
      // Shares for the server-rendered SVG (added after sanitizing); the runtime recomputes them.
      ...(state.kind === 'ok' ? { dataActivePieShares: state.shares.join(',') } : {}),
      dataActivePieColors: items.map(item => item.color).join(','),
    },
    hChildren: [
      ctx.caption(heading),
      // A named image; its data is in the legend list beside it, which stays outside the image.
      { type: 'element', tagName: 'div', properties: { className: ['active-pie-graphic'], role: 'img', ariaLabel: `Pie chart: ${title}` }, children: [] },
      { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend'] }, children: legend },
      { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !text.status }, children: [{ type: 'text', value: text.status }] },
    ],
  };
}
