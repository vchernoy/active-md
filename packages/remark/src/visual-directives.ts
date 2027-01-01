import { formatNumber, type Format, type Result } from '@vchernoy/calc';
import type { ElementContent } from 'hast';
import type { LeafDirective, TextDirective } from 'mdast-util-directive';

import { parseSliceColor } from './chart.js';
import type { ConstantControlValueFn, Directive, DirectiveBaseContext, FormatAttrFn, LiveAttrFn, ShowErrorFn } from './directive-context.js';
import { MAX_GRID, MAX_GRID_CELLS, SHAPE_ARGS, SHAPE_LABEL, SHAPE_NAMES, gridFilled, shapeDrawing, shapeProblem, shapeText, type ShapeKind } from './visuals.js';

/** What meters, grids and shapes need; document-renderer.ts puts it together (#775). */
export type VisualContext = DirectiveBaseContext & {
  locale: string | undefined;
  gridCells: number;
  showError: ShowErrorFn;
  constantControlValue: ConstantControlValueFn;
  formatAttribute: FormatAttrFn;
  titleOf: (node: Directive) => string;
  liveAttribute: LiveAttrFn;
  caption: (title: string) => ElementContent;
};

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
