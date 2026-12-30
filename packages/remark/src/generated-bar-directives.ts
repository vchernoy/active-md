import { parseFormat, type createSession, type CompiledRows, type Diagnostic, type Format, type RowsResult, type RowsSpec, type ScalarResult } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph, Root } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';
import type { VFile } from 'vfile';
import { BAR_DIRECTIONS, BAR_LABELS, BAR_STACKS, MAX_BAR_ITEMS, MAX_SEGMENTS, STACK_LABELS, parseSliceColor, sliceColor, type BarDirection, type BarLabels, type BarStack, type StackLabels } from './chart.js';
import { MAX_FLOW_PLACEHOLDERS } from './flow.js';
import { GENERATOR_KEYS, barsCells, barsLabelCells, barsMissingCells, generatedBars, rowCapacity, type BarsTemplate, type Generator, type LabelPart, type Piece, type StringOutput } from './generator.js';
import { labelSource } from './plugin-helpers.js';
import { numericBinding } from './numeric-binding.js';
import { scanPlaceholders } from './tex.js';
import type { ChartLabel } from './pie-directives.js';
import type { ChoiceOption } from './option-rows.js';

/** Document-owned counters and string output are shared with every other renderer. */
export type GeneratedBarsContext = {
  file: VFile;
  locale: string | undefined;
  session: ReturnType<typeof createSession>;
  barItems: number;
  limits: { labelExpressions: number };
  textOutput: StringOutput;
  isVisible: (node: object) => boolean;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  generatorOf: (attrs: Record<string, string | null | undefined>, what: string) => Generator | string;
  constantControlValue: (raw: string, field: string) => number | string;
  chartTitle: (node: ContainerDirective, shown: boolean) => ChartLabel;
  controlLabel: (node: TextDirective | LeafDirective | ContainerDirective | Paragraph, optionValue?: ChoiceOption['value'], copies?: number) => string;
  rowsSpec: (g: Generator, cells: readonly string[]) => RowsSpec;
  chainProblem: (rows: CompiledRows<ScalarResult>) => string | undefined;
  warnRowShadow: (node: ContainerDirective, what: string) => void;
  reportRows: (node: ContainerDirective, label: string, result: RowsResult<ScalarResult>, limit: number, hasUntil: boolean) => void;
  reportRowsLength: (node: ContainerDirective, label: string, rows: CompiledRows<ScalarResult>, g: Generator) => void;
  rowProperties: (g: Generator) => Record<string, string>;
  caption: (title: string | ChartLabel) => ElementContent;
  toHast: (piece: Piece | string) => ElementContent;
};

/**
 * A generated :::bars (#365): the chart's one ::bar[Label {{row.…}}] line, with value= (plain) or followed by
 * ::segment lines (stacked), is the template of every row. The row count is live; everything else is as in a
 * written chart (#160, #364), whose rows these are, so the server draws them the same way.
 */
export function renderGeneratedBars(node: ContainerDirective, ctx: GeneratedBarsContext): void {
  const attrs = node.attributes ?? {};
  const shown = ctx.isVisible(node);
  const fail = (message: string, where: { position?: Root['position'] } = node) => {
    if (shown) ctx.report({ message, severity: 'error' }, ctx.at(where));
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    node.children = [];
  };
  if (Object.keys(attrs).some(key => ![...GENERATOR_KEYS, 'labels', 'format', 'max', 'direction', 'stack'].includes(key))) return fail('a generated bars chart accepts only from, next, rows, until, limit, every, labels, format, max, direction and stack');
  const gen = ctx.generatorOf(attrs, 'bars chart');
  if (typeof gen === 'string') return fail(gen);
  const rest = node.children.slice(1);
  const template = rest[0];
  if (template?.type !== 'leafDirective' || template.name !== 'bar')
    return fail('a generated bars chart starts with one ::bar[Label {{row.…}}] line: the template of every bar', template ?? node);
  const segments: LeafDirective[] = [];
  for (const row of rest.slice(1)) {
    if (row.type === 'leafDirective' && row.name === 'bar') return fail('a generated bars chart has one ::bar line, the template of every bar; its rows come from from= and next=, or rows=', row);
    if (row.type !== 'leafDirective' || row.name !== 'segment') return fail('a generated bars chart has one ::bar line, optionally followed by ::segment lines', row);
    segments.push(row);
  }
  const segmented = segments.length > 0;
  const direction = (attrs.direction ?? 'right') as BarDirection;
  if (!BAR_DIRECTIONS.includes(direction)) return fail(`unknown direction "${attrs.direction ?? ''}" (use right or up)`);
  if (attrs.stack !== undefined && !segmented) return fail('stack needs stacked bars: ::segment lines after the ::bar line');
  const stack = (attrs.stack ?? 'sum') as BarStack;
  if (!BAR_STACKS.includes(stack)) return fail(`unknown stack "${attrs.stack ?? ''}" (use sum or percent)`);
  const labels = (attrs.labels ?? (segmented ? 'total' : 'value')) as BarLabels | StackLabels;
  if (segmented ? !STACK_LABELS.includes(labels as StackLabels) : !BAR_LABELS.includes(labels as BarLabels)) {
    if (labels === 'total') return fail('labels=total needs stacked bars (::segment lines); a plain bar shows its value with labels=value');
    return fail(`unknown labels "${attrs.labels ?? ''}" (use ${segmented ? 'total, value or none' : 'value or none'})`);
  }
  let format: Format = { kind: 'auto' };
  if (attrs.format !== undefined) {
    const parsed = parseFormat(attrs.format ?? undefined);
    if (typeof parsed === 'string') return fail(parsed);
    format = parsed;
  }
  let max: number | undefined;
  if (attrs.max !== undefined) {
    if (segmented && stack === 'percent') return fail('max has no effect with stack=percent: every bar fills the scale');
    const parsed = ctx.constantControlValue((attrs.max ?? '').trim(), 'max');
    if (typeof parsed === 'string') return fail(parsed);
    if (!(parsed > 0)) return fail('max must be greater than 0');
    max = parsed;
  }
  const heading = ctx.chartTitle(node, shown);
  // The title in messages is a live title's source (#392); the list's aria-label has its current text.
  const title = heading.name;
  if (!heading.content.length) return fail('bars needs a nonempty bracket title, e.g. :::bars[Monthly costs]');
  // The template's label: text with live {{expr | fmt}} placeholders that read row.
  const label: LabelPart[] = [];
  {
    const source = labelSource(template, ctx.file).trim();
    const scan = scanPlaceholders(source, { escapes: true });
    if (scan.unclosed !== undefined) return fail('unclosed {{ in the bar label', template);
    if (scan.malformed !== undefined) return fail('malformed {{…}} in the bar label: inner braces must form a Calc block, as in {{ { y = 2; y } }}', template);
    for (const piece of scan.parts) {
      if (typeof piece === 'string') { label.push(piece); continue; }
      if (label.filter(p => typeof p !== 'string').length >= MAX_FLOW_PLACEHOLDERS) return fail(`a bar label can have at most ${MAX_FLOW_PLACEHOLDERS} {{…}} placeholders`, template);
      if (++ctx.limits.labelExpressions > 256) return fail('document exceeds 256 label expressions', template);
      const inner = piece.source.trim();
      if (!inner) return fail('malformed {{…}} in the bar label', template);
      const binding = numericBinding(inner);
      if (binding.problem) return fail(`in {{${inner}}}: ${binding.problem}`, template);
      label.push({ expression: binding.expression, ...(inner.includes('|') ? { format: inner.slice(inner.indexOf('|') + 1).trim() } : {}) });
    }
    if (!label.some(p => typeof p !== 'string' || p.trim())) return fail('the ::bar line needs a nonempty bracket label, e.g. ::bar[Year {{row.year}}]', template);
  }
  const ta = template.attributes ?? {};
  const t: BarsTemplate = { label, ...(ta.show !== undefined ? { show: (ta.show ?? '').trim() } : {}) } as BarsTemplate;
  if (ta.show !== undefined && !ta.show?.trim()) return fail("the bar's show needs a calc expression", template);
  if (!segmented) {
    if (!ta.value?.trim() || Object.keys(ta).some(key => !['value', 'color', 'show'].includes(key))) return fail('the ::bar line needs value= with a calc expression over row, and optionally color= and show=', template);
    const explicit = ta.color === undefined || ta.color === null ? undefined : parseSliceColor(ta.color, 'bar');
    if (typeof explicit === 'string') return fail(explicit, template);
    Object.assign(t, { value: ta.value.trim(), color: explicit ?? 1 });
  } else {
    if (ta.value !== undefined) return fail('the ::bar line has value= and ::segment lines; give one or the other', template);
    if (Object.keys(ta).some(key => key !== 'show')) return fail('the ::bar line has segments, so it takes only show=; values and colors go on its ::segment lines', template);
    if (segments.length > MAX_SEGMENTS) return fail(`a bar has at most ${MAX_SEGMENTS} segments`, segments[MAX_SEGMENTS]!);
    const list: { label: string; value: string; color: number; show?: string }[] = [];
    for (const [s, seg] of segments.entries()) {
      const a = seg.attributes ?? {};
      if (!a.value?.trim() || Object.keys(a).some(key => !['value', 'color', 'show'].includes(key))) return fail('each segment needs value= with a calc expression over row, and optionally color= and show=', seg);
      // Every row's text names its segments, so a string in the name is repeated once per row.
      const name = ctx.controlLabel(seg, undefined, 1 + rowCapacity(gen.limit, gen.every)).trim();
      if (!name) return fail('each segment needs a nonempty bracket label', seg);
      if (list.some(x => x.label === name)) return fail(`segment "${name}" appears twice; the segments of a bar need different labels`, seg);
      const explicit = a.color === undefined || a.color === null ? undefined : parseSliceColor(a.color, 'segment');
      if (typeof explicit === 'string') return fail(explicit, seg);
      if (a.show !== undefined && !a.show?.trim()) return fail(`segment "${name}" show needs a calc expression`, seg);
      list.push({ label: name, value: a.value.trim(), color: sliceColor(s, explicit), ...(a.show !== undefined ? { show: (a.show ?? '').trim() } : {}) });
    }
    Object.assign(t, { segments: list });
  }
  // Only the label placeholders, the first cells, may be strings (#605).
  const labelCells = barsLabelCells(t);
  const rows = ctx.session.compileRows({ ...ctx.rowsSpec(gen, barsCells(t)), displayColumns: labelCells, missing: barsMissingCells(t) });
  const chain = ctx.chainProblem(rows);
  if (chain) return fail(`bars "${title}": ${chain}`);
  const cellProblems = rows.problems.filter(p => typeof p.part === 'number');
  // A value's or a show condition's problem is named before the label's.
  const cellProblem = cellProblems.find(p => (p.part as number) >= labelCells) ?? cellProblems[0];
  if (cellProblem) {
    // Which line the expression is on, in barsCells order: label placeholders (below 0 here), values, show conditions.
    const i = (cellProblem.part as number) - labelCells, nValues = t.segments ? t.segments.length : 1;
    const shows: LeafDirective[] = [...(t.show !== undefined ? [template] : []), ...segments.filter(seg => seg.attributes?.show !== undefined)];
    const where = i < 0 ? template : i < nValues ? (t.segments ? segments[i]! : template) : shows[i - nValues]!;
    const what = i < 0 ? 'label' : i < nValues ? (t.segments ? `segment "${t.segments[i]!.label}"` : 'value') : 'show';
    return fail(`bars "${title}", ${what}: ${cellProblem.diagnostic.message}`, where);
  }
  const placeholders = label.filter(p => typeof p !== 'string');
  if ([...rows.stringColumns ?? []].some(i => placeholders[i]!.format !== undefined)) return fail(`bars "${title}", label: format requires a number`, template);
  const cost = rowCapacity(gen.limit, gen.every) * (t.segments?.length ?? 1);
  if (ctx.barItems + cost > MAX_BAR_ITEMS) {
    const message = `document exceeds ${MAX_BAR_ITEMS} bars and segments in total (this generated chart can show ${cost})`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.barItems += cost;
  ctx.warnRowShadow(node, 'chart');
  const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
  const built = result ? generatedBars(t, result, { stack, labels, format, locale: ctx.locale, max, limit: gen.limit, hasUntil: gen.until !== undefined }, ctx.textOutput) : undefined;
  if (result) {
    ctx.reportRows(node, `bars "${title}"`, result, gen.limit, gen.until !== undefined);
    ctx.reportRowsLength(node, `bars "${title}"`, rows, gen);
    const p = built!.problem;
    if (p) {
      const where = p.where === 'label' ? template : p.where === 'show' ? (p.segment >= 0 ? segments[p.segment]! : template) : (p.segment >= 0 ? segments[p.segment]! : template);
      const what = p.where === 'label' ? 'label' : `${p.segment >= 0 ? `segment "${t.segments![p.segment]!.label}"` : 'bar'}${p.where === 'show' ? ' show' : ''}`;
      ctx.report({ message: `bars "${title}", ${what} (row ${p.row + 1}): ${p.message}`, severity: 'error' }, ctx.at(where));
    }
  }
  node.children = [];
  const key: ElementContent[] = (t.segments ?? []).map((seg, s): ElementContent => ({
    type: 'element', tagName: 'li', properties: { className: ['active-chart-item'], dataActiveColor: String(seg.color), dataActiveSegment: seg.value, ...(seg.show !== undefined ? { dataActiveShow: seg.show } : {}), ...(built && !built.key[s] ? { hidden: true } : {}) }, children: [
      { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${seg.color}`] }, children: [] },
      { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [{ type: 'text', value: seg.label }] },
    ],
  }));
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-bars', ...(segmented ? ['active-bars-stacked'] : []), ...(direction === 'up' ? ['active-bars-up'] : [])], dataActiveChart: 'bars',
      ...(attrs.labels !== undefined ? { dataActiveBarLabels: labels } : {}),
      ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
      ...(max !== undefined ? { dataActiveBarMax: String(max) } : {}),
      ...(direction === 'up' ? { dataActiveBarDirection: 'up' } : {}),
      ...(segmented ? { dataActiveBarStack: stack } : { dataActiveBar: t.value!, dataActiveBarColor: String(t.color) }),
      ...ctx.rowProperties(gen), dataActiveRowLabel: JSON.stringify(label), ...(t.show !== undefined ? { dataActiveRowShow: t.show } : {}),
      ...(built?.values !== undefined ? { dataActiveBarValues: built.values } : {}),
    },
    hChildren: [
      ctx.caption(heading),
      { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-list'], role: 'list', ariaLabel: `Bar chart: ${heading.text}`, ...(built?.empty ? { hidden: true } : {}) }, children: (built?.items ?? []).map(ctx.toHast) },
      ...(segmented ? [{ type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-bars-key'], ariaHidden: 'true' }, children: key } as ElementContent] : []),
      { type: 'element', tagName: 'p', properties: { className: ['active-chart-status'], hidden: !built?.status }, children: [{ type: 'text', value: built?.status ?? '' }] },
    ],
  };
}
