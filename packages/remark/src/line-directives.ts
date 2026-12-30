import type { createSession, CompiledRows, Diagnostic, Format, RowsResult, RowsSpec, ScalarResult } from '@vchernoy/calc';
import type { Element, ElementContent } from 'hast';
import type { Paragraph, Root } from 'mdast';
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive';
import { parseSliceColor, sliceColor } from './chart.js';
import { GENERATOR_KEYS, MAX_SERIES, MAX_TABLE_CELLS, generatedLine, lineCells, rowCapacity, type Generator, type LineTemplate, type Piece } from './generator.js';
import type { ChartLabel } from './pie-directives.js';

type Session = ReturnType<typeof createSession>;

/** Explicit dependencies; tableCells remains shared with generated tables and other line charts. */
export type LineContext = {
  locale: string | undefined;
  session: Session;
  tableCells: number;
  isVisible: (node: object) => boolean;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  generatorOf: (attrs: Record<string, string | null | undefined>, what: string) => Generator | string;
  formatAttribute: (raw: string | null | undefined) => Format | string;
  constantControlValue: (raw: string, field: string) => number | string;
  chartTitle: (node: ContainerDirective, shown: boolean) => ChartLabel;
  chartLabel: (node: LeafDirective | Paragraph, shown: boolean, copies?: number) => ChartLabel;
  liveAttribute: (raw: string | null | undefined, what: string) => ReturnType<Session['compile']> | string;
  rowsSpec: (g: Generator, cells: readonly string[]) => RowsSpec;
  chainProblem: (rows: CompiledRows<ScalarResult>) => string | undefined;
  warnRowShadow: (node: ContainerDirective, what: string) => void;
  reportRows: (node: ContainerDirective, label: string, result: RowsResult<ScalarResult>, limit: number, hasUntil: boolean) => void;
  reportRowsLength: (node: ContainerDirective, label: string, rows: CompiledRows<ScalarResult>, g: Generator) => void;
  rowProperties: (g: Generator) => Record<string, string>;
  toHast: (piece: Piece | string) => ElementContent;
  caption: (title: string | ChartLabel) => ElementContent;
  repeatLabel: (content: readonly ElementContent[], where: { position?: Root['position'] }) => ElementContent[];
};

/**
 * :::line[Title]{from next until? limit every? format? min? max? x? xformat? xlabel?} with 1–8
 * ::series[Label]{value=expr color? show?} children (#365): one line per series over the generated rows, on one
 * value axis. The plot is aria-hidden; a real data table (x, then each series) is the text alternative, visually
 * hidden until "Show data" is opened. The row count is live; the series, colors, limit and scale ends are constant.
 */
export function renderLine(node: ContainerDirective, ctx: LineContext): void {
  const attrs = node.attributes ?? {};
  const shown = ctx.isVisible(node);
  const fail = (message: string, where: { position?: Root['position'] } = node) => {
    if (shown) ctx.report({ message, severity: 'error' }, ctx.at(where));
    node.data = { hName: 'span', hProperties: { className: ['active-error'], role: 'note' }, hChildren: [{ type: 'text', value: `⚠ ${message}` }] };
    node.children = [];
  };
  const allowed = [...GENERATOR_KEYS, 'format', 'min', 'max', 'x', 'xformat', 'xlabel'];
  if (Object.keys(attrs).some(key => !allowed.includes(key))) return fail('line accepts only from, next, rows, until, limit, every, format, min, max, x, xformat and xlabel');
  const gen = ctx.generatorOf(attrs, 'line chart');
  if (typeof gen === 'string') return fail(gen);
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return fail(format);
  const xformat = ctx.formatAttribute(attrs.xformat);
  if (typeof xformat === 'string') return fail(`xformat: ${xformat}`);
  const end = (key: 'min' | 'max'): number | undefined | string => {
    if (attrs[key] === undefined) return undefined;
    const parsed = ctx.constantControlValue((attrs[key] ?? '').trim(), key);
    return typeof parsed === 'string' || Number.isFinite(parsed) ? parsed : `${key} must be a finite number`;
  };
  const min = end('min'), max = end('max');
  if (typeof min === 'string') return fail(min);
  if (typeof max === 'string') return fail(max);
  if (min !== undefined && max !== undefined && !(min < max)) return fail('min must be less than max');
  if (min === undefined && max !== undefined && !(max > 0)) return fail('max must be greater than 0 (the scale starts at 0 or below); give min too for a scale below 0');
  if (attrs.x !== undefined && !attrs.x?.trim()) return fail('x needs a calc expression over row, e.g. x=row.year');
  if (attrs.xlabel !== undefined && !attrs.xlabel?.trim()) return fail('xlabel needs text, e.g. xlabel=Year');
  const heading = ctx.chartTitle(node, shown);
  // The title in messages: a live title's source (#392).
  const title = heading.name;
  if (!heading.content.length) return fail('line needs a nonempty bracket title, e.g. :::line[Balance over time]');
  const lines = node.children.slice(1);
  const series: (LineTemplate['series'][number] & { name: string; key: string; content: ElementContent[]; node: LeafDirective; showCompiled?: ReturnType<typeof ctx.session.compile> })[] = [];
  for (const child of lines) {
    if (child.type !== 'leafDirective' || child.name !== 'series') return fail('line children must be ::series[Label]{value=expression}', child);
    if (series.length >= MAX_SERIES) return fail(`a line chart has at most ${MAX_SERIES} series`, child);
    const a = child.attributes ?? {};
    if (!a.value?.trim() || Object.keys(a).some(key => !['value', 'color', 'show'].includes(key))) return fail('each series needs value= with a calc expression over row, and optionally color= and show=', child);
    const seriesLabel = ctx.chartLabel(child, shown);
    const name = seriesLabel.name;
    if (!seriesLabel.content.length) return fail('each series needs a nonempty bracket label, e.g. ::series[Balance]{value=row.balance}', child);
    if (series.some(x => x.key === seriesLabel.key)) return fail(`series "${name}" appears twice; the series of a line chart need different labels`, child);
    const explicit = a.color === undefined || a.color === null ? undefined : parseSliceColor(a.color, 'series');
    if (typeof explicit === 'string') return fail(explicit, child);
    let showCompiled: ReturnType<typeof ctx.session.compile> | undefined;
    if (a.show !== undefined) {
      const compiled = ctx.liveAttribute(a.show, `series "${name}" show`);
      if (typeof compiled === 'string') return fail(compiled, child);
      showCompiled = compiled;
    }
    series.push({ label: seriesLabel.text, name, key: seriesLabel.key, content: seriesLabel.content, value: a.value.trim(), color: sliceColor(series.length, explicit), ...(a.show !== undefined ? { show: (a.show ?? '').trim() } : {}), node: child, ...(showCompiled ? { showCompiled } : {}) });
  }
  if (!series.length) return fail('line needs 1 to 8 ::series[Label]{value=expression} lines');
  const t: LineTemplate = { ...(attrs.x !== undefined ? { x: attrs.x!.trim() } : {}), series: series.map(({ label, value, color, show }) => ({ label, value, color, ...(show !== undefined ? { show } : {}) })) };
  const rows = ctx.session.compileRows({ ...ctx.rowsSpec(gen, lineCells(t)), missing: true });
  const chain = ctx.chainProblem(rows);
  if (chain) return fail(`line "${title}": ${chain}`);
  const cellProblem = rows.problems.find(p => typeof p.part === 'number');
  if (cellProblem) {
    const i = (cellProblem.part as number) - (t.x !== undefined ? 1 : 0);
    return i < 0 ? fail(`line "${title}", x: ${cellProblem.diagnostic.message}`) : fail(`line "${title}", series "${series[i]!.name}": ${cellProblem.diagnostic.message}`, series[i]!.node);
  }
  // The data table is most of the HTML: charged like a generated table, x plus one column per series.
  const cost = rowCapacity(gen.limit, gen.every) * (series.length + 1);
  if (ctx.tableCells + cost > MAX_TABLE_CELLS) {
    const message = `document exceeds ${MAX_TABLE_CELLS} generated table cells in total (this line chart can show ${cost})`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.tableCells += cost;
  ctx.warnRowShadow(node, 'line chart');
  const result = shown ? rows.evaluate(gen.limit, gen.every) : undefined;
  const shows = series.map(s => (shown ? s.showCompiled?.evaluate() : undefined));
  const built = result ? generatedLine(t, result, shows, { draw: false, format, xformat, locale: ctx.locale, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), limit: gen.limit, hasUntil: gen.until !== undefined }) : undefined;
  if (result) {
    ctx.reportRows(node, `line "${title}"`, result, gen.limit, gen.until !== undefined);
    ctx.reportRowsLength(node, `line "${title}"`, rows, gen);
    for (const p of built!.problems) {
      if (p.kind === 'x') ctx.report({ message: `line "${title}", x (row ${p.row + 1}): ${p.message}`, severity: 'error' }, ctx.at(node));
      else ctx.report({ message: `line "${title}", series "${series[p.series]!.name}"${p.kind === 'show' ? ': show' : ` (row ${p.row + 1})`}: ${p.message}`, severity: 'error' }, ctx.at(series[p.series]!.node));
    }
  }
  const isShown = (s: number) => !built || built.shown[s];
  const el = (tagName: string, properties: Element['properties'], children: ElementContent[] = []): ElementContent => ({ type: 'element', tagName, properties, children });
  const text = (value: string): ElementContent => ({ type: 'text', value });
  const xHeader = attrs.xlabel?.trim() || (t.x !== undefined ? 'x' : 'Row');
  node.children = [];
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-line'], dataActiveChart: 'line', ...ctx.rowProperties(gen),
      ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
      ...(min !== undefined ? { dataActiveMin: String(min) } : {}), ...(max !== undefined ? { dataActiveMax: String(max) } : {}),
      ...(built?.values !== undefined ? { dataActiveLineValues: built.values } : {}),
    },
    hChildren: [
      ctx.caption(heading),
      // The legend and the plot are pictures of the table below, which is what assistive technology reads.
      el('ul', { className: ['active-chart-legend', 'active-line-key'], ariaHidden: 'true' }, series.map((s, i) => el('li', {
        className: ['active-chart-item'], dataActiveColor: String(s.color), ...(s.show !== undefined ? { dataActiveShow: s.show } : {}), ...(isShown(i) ? {} : { hidden: true }),
      }, [el('span', { className: ['active-chart-swatch', `active-chart-c${s.color}`] }), el('span', { className: ['active-chart-label'] }, s.content)]))),
      el('div', { className: ['active-line-plot'], ariaHidden: 'true' }, [
        el('div', { className: ['active-line-y'] }, (built?.yLabels ?? []).map(ctx.toHast)),
        el('div', { className: ['active-line-graph'] }),
        el('div', { className: ['active-line-x'] }, (built?.xLabels ?? []).map(ctx.toHast)),
        ...(attrs.xlabel !== undefined ? [el('div', { className: ['active-line-xlabel'] }, [text(xHeader)])] : []),
      ]),
      el('details', { className: ['active-line-toggle'] }, [el('summary', {}, [text('Show data')])]),
      el('div', { className: ['active-line-data'] }, [
        el('table', {}, [
          el('caption', {}, ctx.repeatLabel(heading.content, node)),
          el('thead', {}, [el('tr', {}, [
            el('th', { scope: 'col', ...(t.x !== undefined ? { dataActiveCell: t.x } : {}), ...(attrs.xformat !== undefined ? { dataActiveFormat: attrs.xformat ?? '' } : {}) }, [text(xHeader)]),
            ...series.map((s, i) => el('th', { scope: 'col', dataActiveCell: s.value, ...(isShown(i) ? {} : { hidden: true }) }, ctx.repeatLabel(s.content, s.node))),
          ])]),
          el('tbody', {}, (built?.rows ?? []).map(ctx.toHast)),
        ]),
      ]),
      el('p', { className: ['active-chart-status'], hidden: !built?.status }, [text(built?.status ?? '')]),
    ],
  };
}
