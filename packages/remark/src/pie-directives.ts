import { parseFormat, type createSession, type Diagnostic, type Format } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import { MAX_SLICES, PIE_LABELS, parseSliceColor, pieState, pieTexts, shownBy, sliceColor, type NumberResult, type PieLabels } from './chart.js';

/**
 * A chart title or item label (#240): its current text (for text alternatives), its name in messages (a live label's
 * source, #392), an identity for comparisons, and its markup. Evaluation stays in the shared document context.
 */
export type ChartLabel = { text: string; name: string; key: string; content: ElementContent[] };

export type PieContext = {
  locale: string | undefined;
  session: ReturnType<typeof createSession>;
  showsMissing: { readonly missing: true };
  showError: (node: TextDirective | LeafDirective | ContainerDirective, message: string) => void;
  isVisible: (node: object) => boolean;
  chartTitle: (node: ContainerDirective, shown: boolean) => ChartLabel;
  chartLabel: (node: LeafDirective | Paragraph, shown: boolean) => ChartLabel;
  liveAttribute: (raw: string | null | undefined, what: string) => ReturnType<ReturnType<typeof createSession>['compile']> | string | undefined;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  caption: (title: string | ChartLabel) => ElementContent;
};

/**
 * :::pie[Title]{labels=… share=… format=…} with ::slice[Label]{value=expr} children (#143). Values are
 * weights, normalized to shares of the total. Renders a figure: a caption, an empty graphic box (the
 * SVG is added after sanitizing, from numbers only) and a legend list that is also the text alternative.
 */
export function renderPie(node: ContainerDirective, ctx: PieContext): void {
  const attrs = node.attributes ?? {};
  const fail = (message: string) => { ctx.showError(node, message); node.children = []; };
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
  const items: { label: string; content: ElementContent[]; expression: string; result: NumberResult; color: number; show?: string; showCompiled?: ReturnType<typeof ctx.session.compile>; node: LeafDirective }[] = [];
  for (const slice of slices) {
    if (slice.type !== 'leafDirective' || slice.name !== 'slice') return fail('pie children must be ::slice[label]{value=expression}');
    const raw = slice.attributes?.value;
    if (!raw?.trim() || Object.keys(slice.attributes ?? {}).some(key => !['value', 'color', 'show'].includes(key))) return fail('each slice needs value= with a calc expression, and optionally color= and show=');
    const rawColor = slice.attributes?.color;
    const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor);
    if (typeof explicit === 'string') return fail(explicit);
    const sliceLabel = ctx.chartLabel(slice, shown);
    const name = sliceLabel.name;
    if (!sliceLabel.content.length) return fail('each slice needs a nonempty bracket label');
    const compiled = ctx.session.compile(raw.trim(), 'value', undefined, ctx.showsMissing);
    const diagnostic = compiled.diagnostics[0];
    if (diagnostic && shown) return fail(`slice "${name}": ${diagnostic.message}`);
    // show= (#364): a falsy value leaves the slice out of the pie, the legend and the text.
    const rawShow = slice.attributes?.show;
    const checked = rawShow === undefined ? undefined : ctx.liveAttribute(rawShow, `slice "${name}" show`);
    if (typeof checked === 'string' && (shown || !rawShow?.trim())) return fail(checked);
    // Hidden `when`: keep an invalid expression for the runtime to ctx.report when revealed (#366 review).
    const show = typeof checked === 'string' ? ctx.session.compile(rawShow!.trim(), 'value') : checked;
    items.push({ label: name, content: sliceLabel.content, expression: raw.trim(), result: shown ? compiled.evaluate() : { kind: 'value', value: 0 }, color: sliceColor(items.length, explicit), ...(show && typeof show !== 'string' ? { show: rawShow!.trim(), showCompiled: show } : {}), node: slice });
  }
  const shows = items.map(item => {
    const r = shown ? item.showCompiled?.evaluate() : undefined;
    if (r?.kind !== 'error') return { hidden: !shownBy(r) };
    ctx.report({ message: `slice "${item.label}": show: ${r.message}`, severity: 'error' }, ctx.at(item.node));
    return { hidden: false, problem: `show: ${r.message}` };
  });
  const visible = shows.map(s => !s.hidden);
  const state = shown ? pieState(items.map(item => item.result), visible) : { kind: 'empty' as const };
  const text = shown ? pieTexts(state, items.length, labels, share, format, ctx.locale, visible) : { texts: items.map(() => ''), status: '' };
  if (state.kind === 'error') ctx.report({ message: `slice "${items[state.index]!.label}": ${state.message}`, severity: 'error' }, ctx.at(slices[state.index]!));
  node.children = [];
  const legend: ElementContent[] = items.map((item, i) => {
    const failed = state.kind === 'error' && state.index === i;
    const problem = !failed && shows[i]!.problem;
    return {
      type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveSlice: item.expression, ...(item.show !== undefined ? { dataActiveShow: item.show } : {}), ...(shows[i]!.hidden ? { hidden: true } : {}) }, children: [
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
