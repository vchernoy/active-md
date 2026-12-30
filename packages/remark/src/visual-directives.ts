import { formatNumber, type createSession, type Diagnostic, type Format, type Result } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { Paragraph } from 'mdast';
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive';

import { parseSliceColor } from './chart.js';
import { MAX_GRID, MAX_GRID_CELLS, MAX_MARKS, MAX_NUMBERLINE_ITEMS, SHAPE_ARGS, SHAPE_LABEL, SHAPE_NAMES, gridFilled, numberLine, shapeDrawing, shapeProblem, shapeText, ticksOf, type Mark, type ShapeKind } from './visuals.js';

type CompiledExpr = ReturnType<ReturnType<typeof createSession>['compile']>;
type Directive = TextDirective | LeafDirective | ContainerDirective;

/** Explicit dependencies passed from `activeTransform` to visual directive renderers (#775). */
export type VisualContext = {
  locale: string | undefined;
  numberlineItems: number;
  gridCells: number;
  at: (node: { position?: { start: { line: number; column: number } } | undefined }) => { line: number; column: number } | undefined;
  report: (d: Pick<Diagnostic, 'message' | 'severity'>, place: { line: number; column: number } | undefined) => void;
  showError: (node: Directive, message: string, source?: Directive) => void;
  isVisible: (node: object) => boolean;
  constantControlValue: (raw: string, field: string) => number | string;
  formatAttribute: (raw: string | null | undefined) => Format | string;
  titleOf: (node: ContainerDirective | LeafDirective | TextDirective) => string;
  controlLabel: (node: Directive | Paragraph) => string;
  liveAttribute: (raw: string | null | undefined, what: string) => CompiledExpr | string;
  caption: (title: string) => ElementContent;
};

/** :::numberline[Title]{min max ticks? format?} with ::point and ::range children (#167). */
export function renderNumberline(node: ContainerDirective, ctx: VisualContext): void {
  const attrs = node.attributes ?? {};
  const fail = (message: string) => { ctx.showError(node, message); node.children = []; };
  if (Object.keys(attrs).some(key => !['min', 'max', 'ticks', 'format'].includes(key))) return fail('numberline accepts only min, max, ticks and format');
  if (attrs.min === undefined || attrs.max === undefined) return fail('numberline needs min= and max=');
  const min = ctx.constantControlValue((attrs.min ?? '').trim(), 'min');
  const max = ctx.constantControlValue((attrs.max ?? '').trim(), 'max');
  if (typeof min === 'string') return fail(min);
  if (typeof max === 'string') return fail(max);
  if (!(min < max)) return fail(`min must be less than max (got ${min} and ${max})`);
  let step: number | undefined;
  if (attrs.ticks !== undefined) {
    const parsed = ctx.constantControlValue((attrs.ticks ?? '').trim(), 'ticks');
    if (typeof parsed === 'string') return fail(parsed);
    if (!(parsed > 0)) return fail('ticks must be greater than 0');
    step = parsed;
  }
  const ticks = ticksOf(min, max, step);
  if (!ticks) return fail('ticks gives more than 50 ticks; use a larger step');
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return fail(format);
  const title = ctx.titleOf(node);
  if (!title) return fail('numberline needs a nonempty bracket title, e.g. :::numberline[Fractions]{min=0 max=1}');
  const rows = node.children.slice(1);
  if (!rows.length || rows.length > MAX_MARKS) return fail(`numberline needs 1 to ${MAX_MARKS} points or ranges`);
  const shown = ctx.isVisible(node);
  type Row = { label: string; kind: 'point' | 'range'; exprs: string[]; color: number; results: Result[] };
  const items: Row[] = [];
  let points = 0;
  for (const row of rows) {
    if (row.type !== 'leafDirective' || (row.name !== 'point' && row.name !== 'range')) return fail('numberline children must be ::point[label]{value=…} or ::range[label]{from=… to=…}');
    const keys = row.name === 'point' ? ['value'] : ['from', 'to'];
    const rowAttrs = row.attributes ?? {};
    if (Object.keys(rowAttrs).some(key => key !== 'color' && !keys.includes(key))) return fail(`a ${row.name} accepts only ${keys.join(', ')} and color`);
    const rawColor = rowAttrs.color;
    const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
    if (typeof explicit === 'string') return fail(explicit.replace('bar color', `${row.name} color`));
    const name = ctx.controlLabel(row).trim();
    if (!name) return fail(`each ${row.name} needs a nonempty bracket label`);
    const exprs: string[] = [];
    const results: Result[] = [];
    for (const key of keys) {
      const compiled = ctx.liveAttribute(rowAttrs[key], `${row.name} "${name}" ${key}`);
      if (typeof compiled === 'string') { if (shown || !rowAttrs[key]?.trim()) return fail(compiled); exprs.push(rowAttrs[key]!.trim()); results.push({ kind: 'value', value: 0 }); continue; }
      exprs.push(rowAttrs[key]!.trim());
      results.push(shown ? compiled.evaluate() : { kind: 'value', value: 0 });
    }
    const color = explicit ?? (row.name === 'point' ? (points % 7) + 1 : 8);
    if (row.name === 'point') points++;
    items.push({ label: name, kind: row.name, exprs, color, results });
  }
  // Charged only for a number line that renders, like grid cells; reported even in a hidden branch.
  const cost = ticks.length + items.length;
  if (ctx.numberlineItems + cost > MAX_NUMBERLINE_ITEMS) {
    const message = `document exceeds ${MAX_NUMBERLINE_ITEMS} number-line ticks and marks in total`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return fail(message);
  }
  ctx.numberlineItems += cost;
  let error: { index: number; message: string } | undefined;
  for (const [index, item] of items.entries()) {
    const bad = item.results.find(r => r.kind === 'error' || !Number.isFinite(r.value));
    if (bad && shown) { error = { index, message: bad.kind === 'error' ? bad.message : 'a value must be a finite number' }; break; }
  }
  if (error) ctx.report({ message: `${items[error.index]!.kind} "${items[error.index]!.label}": ${error.message}`, severity: 'error' }, ctx.at(rows[error.index]!));
  const values = (item: Row) => item.results.map(r => (r.kind === 'value' ? r.value : NaN));
  const text = (item: Row) => {
    const [a, b] = values(item).map(v => formatNumber(v, format, ctx.locale));
    return item.kind === 'point' ? a! : `${a} to ${b}`;
  };
  const marks: Mark[] = items.map(item => item.kind === 'point'
    ? { kind: 'point', value: values(item)[0]!, color: item.color }
    : { kind: 'range', from: values(item)[0]!, to: values(item)[1]!, color: item.color });
  const drawing = shown && !error ? numberLine(min, max, ticks, marks, format, ctx.locale) : undefined;
  node.children = [];
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-numberline'], dataActiveChart: 'numberline',
      dataActiveMin: String(min), dataActiveMax: String(max), ...(step !== undefined ? { dataActiveTicks: String(step) } : {}),
      ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
    },
    hChildren: [
      ctx.caption(title),
      // The drawing goes in after sanitizing (rehypeActivePies), from this checked JSON.
      { type: 'element', tagName: 'div', properties: { className: ['active-visual-graphic'], ...(drawing ? { dataActiveSvg: JSON.stringify(drawing) } : {}) }, children: [] },
      { type: 'element', tagName: 'ul', properties: { className: ['active-chart-legend', 'active-marks-list'], role: 'list', ariaLabel: `Number line: ${title}` }, children: items.map((item, i): ElementContent => ({
        type: 'element', tagName: 'li', properties: {
          className: ['active-chart-item'], dataActiveColor: String(item.color),
          ...(item.kind === 'point' ? { dataActivePoint: item.exprs[0] } : { dataActiveFrom: item.exprs[0], dataActiveTo: item.exprs[1] }),
        },
        children: [
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-swatch', `active-chart-c${item.color}`, ...(item.kind === 'range' ? ['active-chart-swatch-range'] : [])] }, children: [] },
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-label'] }, children: [{ type: 'text', value: item.label }] },
          { type: 'element', tagName: 'span', properties: { className: ['active-chart-share', ...(error?.index === i ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : error ? (error.index === i ? `⚠ ${error.message}` : '') : text(item) }] },
        ],
      })) },
    ],
  };
}

/** ::meter[Label]{value min? max? low? high? optimum? format?} and inline :meter (#168): a native <meter>. */
export function renderMeter(node: LeafDirective | TextDirective, ctx: VisualContext): void {
  const attrs = node.attributes ?? {};
  const keys = ['value', 'min', 'max', 'low', 'high', 'optimum', 'format'];
  if (Object.keys(attrs).some(key => !keys.includes(key))) return ctx.showError(node, 'meter accepts only value, min, max, low, high, optimum and format');
  const label = ctx.titleOf(node);
  if (!label) return ctx.showError(node, 'meter needs a nonempty bracket label, e.g. ::meter[Score]{value=score}');
  const limits: Record<string, number> = { min: 0, max: 1 };
  for (const key of ['min', 'max', 'low', 'high', 'optimum']) {
    if (attrs[key] === undefined) continue;
    const parsed = ctx.constantControlValue((attrs[key] ?? '').trim(), key);
    if (typeof parsed === 'string') return ctx.showError(node, parsed);
    limits[key] = parsed;
  }
  const { min, max, low, high, optimum } = limits as { min: number; max: number; low?: number; high?: number; optimum?: number };
  if (!(min < max)) return ctx.showError(node, `min must be less than max (got ${min} and ${max})`);
  for (const [key, v] of Object.entries({ low, high, optimum })) if (v !== undefined && (v < min || v > max)) return ctx.showError(node, `${key} must be between min and max`);
  if (low !== undefined && high !== undefined && low > high) return ctx.showError(node, 'low must not be greater than high');
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return ctx.showError(node, format);
  const compiled = ctx.liveAttribute(attrs.value, 'meter value');
  const shown = ctx.isVisible(node);
  if (typeof compiled === 'string') { if (shown || !attrs.value?.trim()) return ctx.showError(node, compiled); }
  const result: Result = shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: min };
  const ok = result.kind === 'value' && Number.isFinite(result.value);
  const message = result.kind === 'error' ? result.message : 'the value must be a finite number';
  if (shown && !ok) ctx.report({ message: `meter "${label}": ${message}`, severity: 'error' }, ctx.at(node));
  node.data = {
    hName: node.type === 'leafDirective' ? 'div' : 'span',
    hProperties: { className: ['active-meter'], dataActiveMeter: attrs.value!.trim(), ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}) },
    hChildren: [
      { type: 'element', tagName: 'span', properties: { className: ['active-meter-label'] }, children: [{ type: 'text', value: label }] },
      { type: 'element', tagName: 'meter', properties: {
        min: String(min), max: String(max),
        ...(low !== undefined ? { low: String(low) } : {}), ...(high !== undefined ? { high: String(high) } : {}), ...(optimum !== undefined ? { optimum: String(optimum) } : {}),
        ...(shown && ok ? { value: String((result as { value: number }).value) } : {}), ariaLabel: label,
      }, children: [] },
      { type: 'element', tagName: 'span', properties: { className: ['active-meter-value', ...(shown && !ok ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : ok ? formatNumber((result as { value: number }).value, format, ctx.locale) : `⚠ ${message}` }] },
    ],
  };
  node.children = [];
}

/** ::grid[Label]{total filled columns? color?} (#169): N out of M as a grid of cells, all plain HTML. */
export function renderGrid(node: LeafDirective, ctx: VisualContext): void {
  const attrs = node.attributes ?? {};
  if (Object.keys(attrs).some(key => !['total', 'filled', 'columns', 'color'].includes(key))) return ctx.showError(node, 'grid accepts only total, filled, columns and color');
  const label = ctx.titleOf(node);
  if (!label) return ctx.showError(node, 'grid needs a nonempty bracket label, e.g. ::grid[Chance of rain]{total=100 filled=rain}');
  const total = ctx.constantControlValue((attrs.total ?? '').trim(), 'total');
  if (attrs.total === undefined || typeof total === 'string') return ctx.showError(node, typeof total === 'string' && attrs.total !== undefined ? total : 'grid needs total= (a whole number from 1 to 400)');
  if (!Number.isInteger(total) || total < 1 || total > MAX_GRID) return ctx.showError(node, `total must be a whole number from 1 to ${MAX_GRID}`);
  let columns = Math.min(total, 10);
  if (attrs.columns !== undefined) {
    const parsed = ctx.constantControlValue((attrs.columns ?? '').trim(), 'columns');
    if (typeof parsed === 'string') return ctx.showError(node, parsed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) return ctx.showError(node, 'columns must be a whole number from 1 to 20');
    columns = parsed;
  }
  const rawColor = attrs.color;
  const explicit = rawColor === undefined || rawColor === null ? undefined : parseSliceColor(rawColor, 'bar');
  if (typeof explicit === 'string') return ctx.showError(node, explicit.replace('bar color', 'grid color'));
  const color = explicit ?? 1;
  const compiled = ctx.liveAttribute(attrs.filled, 'grid filled');
  const shown = ctx.isVisible(node);
  if (typeof compiled === 'string') { if (shown || !attrs.filled?.trim()) return ctx.showError(node, compiled); }
  const result: Result = shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: 0 };
  const filled = result.kind === 'error' ? result.message : gridFilled(result.value, total);
  if (shown && typeof filled === 'string') ctx.report({ message: `grid "${label}": ${filled}`, severity: 'error' }, ctx.at(node));
  const count = shown && typeof filled === 'number' ? filled : 0;
  // Charged only for a grid that renders its cells; reported even in a hidden branch, since it is
  // about the document, not the branch.
  if (ctx.gridCells + total > MAX_GRID_CELLS) {
    const message = `document exceeds ${MAX_GRID_CELLS} grid cells in total`;
    if (!shown) ctx.report({ message, severity: 'error' }, ctx.at(node));
    return ctx.showError(node, message);
  }
  ctx.gridCells += total;
  node.children = [];
  node.data = {
    hName: 'figure',
    hProperties: { className: ['active-chart', 'active-grid'], dataActiveChart: 'grid', dataActiveGrid: attrs.filled!.trim(), dataActiveGridTotal: String(total) },
    hChildren: [
      ctx.caption(label),
      { type: 'element', tagName: 'div', properties: { className: ['active-grid-cells', `active-grid-cols-${columns}`], ariaHidden: 'true' }, children: Array.from({ length: total }, (_, i): ElementContent => ({
        type: 'element', tagName: 'span', properties: { className: ['active-grid-cell', `active-chart-c${color}`, ...(i < count ? ['active-grid-on'] : [])] }, children: [],
      })) },
      { type: 'element', tagName: 'p', properties: { className: ['active-grid-text', ...(shown && typeof filled === 'string' ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : typeof filled === 'string' ? `⚠ ${filled}` : `${count} of ${total}` }] },
    ],
  };
}

/** ::triangle, ::rect and ::circle (#171): a shape drawn to scale from live sizes. */
export function renderShape(node: LeafDirective, kind: ShapeKind, ctx: VisualContext): void {
  const attrs = node.attributes ?? {};
  const args = SHAPE_ARGS[kind];
  if (Object.keys(attrs).some(key => !args.includes(key) && key !== 'labels' && key !== 'format')) return ctx.showError(node, `${kind} accepts only ${args.join(', ')}, labels and format`);
  const title = ctx.titleOf(node);
  if (!title) return ctx.showError(node, `${kind} needs a nonempty bracket title, e.g. ::${kind}[Title]{…}`);
  const names = attrs.labels === undefined ? [...SHAPE_NAMES[kind]] : (attrs.labels ?? '').split(',').map(s => s.trim());
  if (names.length !== SHAPE_NAMES[kind].length || !names.every(n => SHAPE_LABEL.test(n))) {
    return ctx.showError(node, `labels needs ${SHAPE_NAMES[kind].length} comma-separated names of up to 8 letters, digits or spaces, e.g. labels="${SHAPE_NAMES[kind].join(', ')}"`);
  }
  const format = ctx.formatAttribute(attrs.format);
  if (typeof format === 'string') return ctx.showError(node, format);
  const shown = ctx.isVisible(node);
  const exprs: string[] = [];
  const results: Result[] = [];
  for (const key of args) {
    // The triangle's angle is optional: 90 degrees.
    const raw = key === 'angle' && attrs.angle === undefined ? '90' : attrs[key];
    const compiled = ctx.liveAttribute(raw, `${kind} ${key}`);
    if (typeof compiled === 'string') { if (shown || !raw?.trim()) return ctx.showError(node, compiled); }
    exprs.push(raw!.trim());
    results.push(shown && typeof compiled !== 'string' ? compiled.evaluate() : { kind: 'value', value: 1 });
  }
  const failed = results.findIndex(r => r.kind === 'error');
  const values = results.map(r => (r.kind === 'value' ? r.value : NaN));
  const problem = !shown ? undefined : failed >= 0 ? `${args[failed]}: ${(results[failed] as { message: string }).message}` : shapeProblem(kind, values);
  if (problem) ctx.report({ message: `${kind} "${title}": ${problem}`, severity: 'error' }, ctx.at(node));
  const drawing = shown && !problem ? shapeDrawing(kind, values, names) : undefined;
  node.children = [];
  node.data = {
    hName: 'figure',
    hProperties: {
      className: ['active-chart', 'active-shape'], dataActiveChart: 'shape', dataActiveShape: kind,
      dataActiveArgs: JSON.stringify(exprs), dataActiveLabels: names.join(','),
      ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
    },
    hChildren: [
      ctx.caption(title),
      { type: 'element', tagName: 'div', properties: { className: ['active-visual-graphic', 'active-shape-graphic'], ...(drawing ? { dataActiveSvg: JSON.stringify(drawing) } : {}) }, children: [] },
      { type: 'element', tagName: 'p', properties: { className: ['active-shape-text', ...(problem ? ['active-error'] : [])] }, children: [{ type: 'text', value: !shown ? '' : problem ? `⚠ ${problem}` : shapeText(kind, values, names, format, ctx.locale) }] },
    ],
  };
}
