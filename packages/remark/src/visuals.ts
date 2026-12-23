import { axisFormat, formatNumber, type Format } from '@vchernoy/calc';
import { CHART_COLORS } from './chart.js';

/**
 * Number lines (#167), grids (#169) and shapes (#171): pure layout shared by the server render and the
 * browser runtime. A drawing is a list of primitives with numeric geometry, fixed class names and text that
 * is either a formatted number or a validated short name, so it can be serialized, checked and drawn after
 * sanitizing (server) or with DOM calls (runtime).
 */

export type Shape = {
  tag: 'line' | 'rect' | 'circle' | 'polygon' | 'text';
  cls: string;
  a: Record<string, number>;
  points?: number[];
  text?: string;
  anchor?: 'start' | 'middle' | 'end';
};
export type Drawing = { box: [number, number]; shapes: Shape[] };

const ATTRS: Record<Shape['tag'], readonly string[]> = {
  line: ['x1', 'y1', 'x2', 'y2'],
  rect: ['x', 'y', 'width', 'height'],
  circle: ['cx', 'cy', 'r'],
  polygon: [],
  text: ['x', 'y'],
};
const CLASS = /^active-[a-z0-9-]+( active-[a-z0-9-]+)*$/;
/**
 * Shape text: formatted numbers (in any locale, so any separators and direction marks) and names validated at
 * render. It is always escaped when drawn; this only bounds its length and keeps control characters out.
 */
const TEXT = /^[^\p{Cc}]{0,400}$/u;
const MAX_SHAPES = 600;

const round = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};

/** Checks a drawing parsed from JSON: known tags and attributes, finite numbers, fixed classes, safe text. */
export function isDrawing(value: unknown): value is Drawing {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<Drawing>;
  if (!Array.isArray(d.box) || d.box.length !== 2 || !d.box.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)) return false;
  if (!Array.isArray(d.shapes) || d.shapes.length > MAX_SHAPES) return false;
  return d.shapes.every(s => {
    if (!s || typeof s !== 'object' || !Object.hasOwn(ATTRS, s.tag) || typeof s.cls !== 'string' || !CLASS.test(s.cls)) return false;
    if (!s.a || typeof s.a !== 'object') return false;
    const keys = Object.keys(s.a);
    if (keys.some(k => !ATTRS[s.tag].includes(k)) || keys.some(k => typeof s.a[k] !== 'number' || !Number.isFinite(s.a[k]))) return false;
    if (s.tag === 'polygon' && (!Array.isArray(s.points) || s.points.length > 16 || !s.points.every(n => typeof n === 'number' && Number.isFinite(n)))) return false;
    if (s.tag === 'text' && (typeof s.text !== 'string' || !TEXT.test(s.text) || !['start', 'middle', 'end'].includes(s.anchor ?? 'middle'))) return false;
    return true;
  });
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The SVG markup for the server render. Only call with a drawing that passed isDrawing. */
export function drawingSvg(d: Drawing, cls: string): string {
  const parts = d.shapes.map(s => {
    const attrs = Object.entries(s.a).map(([k, v]) => ` ${k}="${round(v)}"`).join('');
    if (s.tag === 'polygon') return `<polygon class="${s.cls}" points="${s.points!.map(round).join(' ')}"></polygon>`;
    if (s.tag === 'text') return `<text class="${s.cls}"${attrs} text-anchor="${s.anchor ?? 'middle'}">${escape(s.text!)}</text>`;
    return `<${s.tag} class="${s.cls}"${attrs}></${s.tag}>`;
  });
  return `<svg class="${cls}" viewBox="0 0 ${round(d.box[0])} ${round(d.box[1])}" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}

/** A chart color: an explicit 1–CHART_COLORS, else the fallback. */
export function colorOf(raw: number | undefined, fallback: number): number {
  return raw !== undefined && Number.isInteger(raw) && raw >= 1 && raw <= CHART_COLORS ? raw : fallback;
}

/* Number lines (#167) */

export const MAX_TICKS = 50;
export const MAX_MARKS = 24;
/** Ticks and marks in one document, all number lines together (#355): each is a few SVG elements and a list item. */
export const MAX_NUMBERLINE_ITEMS = 2000;
export type Mark = { kind: 'point'; value: number; color: number } | { kind: 'range'; from: number; to: number; color: number };

/** The tick values: multiples of `step` in [min, max], or just the ends without a step. Null when there are too many. */
export function ticksOf(min: number, max: number, step?: number): number[] | null {
  if (step === undefined) return [min, max];
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last - first + 1 > MAX_TICKS) return null;
  // Count with a separate integer: near 1e16, first + 1 can equal first, so k++ might never reach last.
  const ticks: number[] = [];
  for (let i = 0; i <= last - first && i < MAX_TICKS; i++) {
    const t = Number(((first + i) * step).toPrecision(12));
    if (ticks.at(-1) !== t) ticks.push(t);
  }
  // No multiple of the step in min..max: number the ends instead of drawing a bare axis.
  return ticks.length ? ticks : [min, max];
}

/** A number line 100 wide: the axis, ticks with formatted numbers, ranges as bands and points as dots. */
export function numberLine(min: number, max: number, ticks: readonly number[], marks: readonly Mark[], format: Format, locale?: string): Drawing {
  const left = 5;
  const width = 90;
  const axis = 4;
  const at = (v: number) => left + (width * (Math.min(Math.max(v, min), max) - min)) / (max - min);
  const tickFormat = axisFormat(format, ticks);
  const shapes: Shape[] = [{ tag: 'line', cls: 'active-numberline-axis', a: { x1: left, y1: axis, x2: left + width, y2: axis } }];
  for (const t of ticks) {
    shapes.push({ tag: 'line', cls: 'active-numberline-tick', a: { x1: at(t), y1: axis - 1.5, x2: at(t), y2: axis + 1.5 } });
    shapes.push({ tag: 'text', cls: 'active-numberline-number', a: { x: at(t), y: axis + 5.5 }, text: formatNumber(t, tickFormat, locale), anchor: 'middle' });
  }
  for (const m of marks) {
    if (m.kind !== 'range') continue;
    const lo = Math.min(m.from, m.to);
    const hi = Math.max(m.from, m.to);
    const clipped = lo < min || hi > max;
    shapes.push({ tag: 'rect', cls: `active-numberline-range active-chart-c${m.color}${clipped ? ' active-numberline-outside' : ''}`, a: { x: at(lo), y: axis - 1.2, width: Math.max(at(hi) - at(lo), 0.4), height: 2.4 } });
  }
  for (const m of marks) {
    if (m.kind !== 'point') continue;
    const outside = m.value < min || m.value > max;
    shapes.push({ tag: 'circle', cls: `active-numberline-point active-chart-c${m.color}${outside ? ' active-numberline-outside' : ''}`, a: { cx: at(m.value), cy: axis, r: 1.6 } });
  }
  return { box: [100, 11], shapes };
}

/* Shapes (#171) */

export type ShapeKind = 'triangle' | 'rect' | 'circle';
export const SHAPE_ARGS: Record<ShapeKind, readonly string[]> = { triangle: ['a', 'b', 'angle'], rect: ['width', 'height'], circle: ['r'] };
export const SHAPE_NAMES: Record<ShapeKind, readonly string[]> = { triangle: ['a', 'b', 'c'], rect: ['width', 'height'], circle: ['r'] };
/** A side or radius name drawn in the SVG: short and plain. */
export const SHAPE_LABEL = /^[A-Za-z0-9 ]{1,8}$/;

/** Checks the computed sizes: a message, or undefined when the shape can be drawn. */
export function shapeProblem(kind: ShapeKind, args: readonly number[]): string | undefined {
  const names = SHAPE_ARGS[kind];
  for (const [i, v] of args.entries()) {
    if (!Number.isFinite(v)) return `${names[i]} must be a finite number`;
    if (kind === 'triangle' && i === 2) { if (!(v > 0 && v < 180)) return `angle must be between 0 and 180 degrees (got ${v})`; continue; }
    if (!(v > 0)) return `${names[i]} must be greater than 0 (got ${v})`;
  }
  return undefined;
}

/** The third side of a triangle from two sides and the angle between them (degrees). */
export function thirdSide(a: number, b: number, angle: number): number {
  const m = Math.max(a, b);
  const x = a / m;
  const y = b / m;
  return m * Math.sqrt(Math.max(0, x * x + y * y - 2 * x * y * Math.cos((angle * Math.PI) / 180)));
}

/** A shape scaled uniformly into a 100 × 70 box, with its names beside the sides (or the radius). */
export function shapeDrawing(kind: ShapeKind, raw: readonly number[], names: readonly string[]): Drawing {
  // Only proportions matter: divide the lengths by the largest, so tiny and huge sizes neither underflow nor overflow.
  const lengths = kind === 'triangle' ? raw.slice(0, 2) : raw;
  const unit = Math.max(...lengths);
  const args = raw.map((v, i) => (kind === 'triangle' && i === 2 ? v : v / unit));
  const W = 100;
  const H = 70;
  const pad = 10;
  // Points in shape units, y up.
  const scaleTo = (pts: [number, number][]) => {
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-9), (H - 2 * pad) / Math.max(maxY - minY, 1e-9));
    const ox = (W - s * (maxX - minX)) / 2 - s * minX;
    const oy = (H + s * (maxY - minY)) / 2 + s * minY;
    return { map: (p: [number, number]): [number, number] => [ox + s * p[0], oy - s * p[1]], s };
  };
  const label = (text: string, x: number, y: number, anchor: Shape['anchor'] = 'middle'): Shape =>
    ({ tag: 'text', cls: 'active-shape-label', a: { x, y }, text, anchor });
  if (kind === 'circle') {
    const { map, s } = scaleTo([[-args[0]!, -args[0]!], [args[0]!, args[0]!]]);
    const [cx, cy] = map([0, 0]);
    const r = s * args[0]!;
    return { box: [W, H], shapes: [
      { tag: 'circle', cls: 'active-shape-fill', a: { cx, cy, r } },
      { tag: 'line', cls: 'active-shape-line', a: { x1: cx, y1: cy, x2: cx + r, y2: cy } },
      { tag: 'circle', cls: 'active-shape-dot', a: { cx, cy, r: 0.8 } },
      label(names[0]!, cx + r / 2, cy - 2),
    ] };
  }
  if (kind === 'rect') {
    const { map } = scaleTo([[0, 0], [args[0]!, args[1]!]]);
    const [x0, y0] = map([0, args[1]!]);
    const [x1, y1] = map([args[0]!, 0]);
    return { box: [W, H], shapes: [
      { tag: 'rect', cls: 'active-shape-fill', a: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } },
      label(names[0]!, (x0 + x1) / 2, y1 + 5),
      label(names[1]!, x1 + 2, (y0 + y1) / 2 + 1.2, 'start'),
    ] };
  }
  // Triangle: A at the origin, side a along x to B, side b at `angle` from it to C.
  const [a, b, angle] = args as [number, number, number];
  const t = (angle * Math.PI) / 180;
  const pts: [number, number][] = [[0, 0], [a, 0], [b * Math.cos(t), b * Math.sin(t)]];
  const { map } = scaleTo(pts);
  const [A, B, C] = pts.map(map) as [[number, number], [number, number], [number, number]];
  const centroid: [number, number] = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  // A name sits outside its side's midpoint, away from the centroid.
  const beside = (p: [number, number], q: [number, number], text: string): Shape => {
    const mx = (p[0] + q[0]) / 2;
    const my = (p[1] + q[1]) / 2;
    const dx = mx - centroid[0];
    const dy = my - centroid[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // Text grows away from the side: left of a side on the left, right of one on the right.
    const anchor: Shape['anchor'] = ux > 0.35 ? 'start' : ux < -0.35 ? 'end' : 'middle';
    return label(text, mx + 2.5 * ux, my + 2.5 * uy + (uy > 0.35 ? 3.5 : uy < -0.35 ? -1 : 1.5), anchor);
  };
  const shapes: Shape[] = [
    { tag: 'polygon', cls: 'active-shape-fill', a: {}, points: [A[0], A[1], B[0], B[1], C[0], C[1]] },
    beside(A, B, names[0]!),
    beside(A, C, names[1]!),
    beside(B, C, names[2]!),
  ];
  if (Math.abs(angle - 90) < 1e-9) {
    // The right-angle mark at A.
    const u = 4;
    shapes.push({ tag: 'line', cls: 'active-shape-mark', a: { x1: A[0] + u, y1: A[1], x2: A[0] + u, y2: A[1] - u } });
    shapes.push({ tag: 'line', cls: 'active-shape-mark', a: { x1: A[0] + u, y1: A[1] - u, x2: A[0], y2: A[1] - u } });
  }
  return { box: [W, H], shapes };
}

/** The text line under a shape: "a = 3, b = 4, c = 5, angle 90°". */
export function shapeText(kind: ShapeKind, args: readonly number[], names: readonly string[], format: Format, locale?: string): string {
  const f = (v: number) => formatNumber(v, format, locale);
  if (kind === 'triangle') {
    const [a, b, angle] = args as [number, number, number];
    return `${names[0]} = ${f(a)}, ${names[1]} = ${f(b)}, ${names[2]} = ${f(thirdSide(a, b, angle))}, angle ${f(angle)}°`;
  }
  return SHAPE_ARGS[kind].map((_, i) => `${names[i]} = ${f(args[i]!)}`).join(', ');
}

/* Grids (#169) */

export const MAX_GRID = 400;
/** Grid cells in one document, all grids together: each cell is an element in the HTML. */
export const MAX_GRID_CELLS = 2000;

/** How many cells are filled: rounded and clamped to 0..total; a message for a non-finite value. */
export function gridFilled(value: number, total: number): number | string {
  if (!Number.isFinite(value)) return 'filled must be a finite number';
  return Math.min(total, Math.max(0, Math.round(value)));
}
