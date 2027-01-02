import type { Drawing, Shape } from './drawing.js';
import type { ShapeKind } from './shape-sizes.js';

const W = 100;
const H = 70;
const PAD = 10;

type Point = [number, number];

/** A shape scaled uniformly into a 100 × 70 box, with its names beside the sides (or the radius). */
export function shapeDrawing(kind: ShapeKind, sizes: readonly number[], names: readonly string[]): Drawing {
  // Only proportions matter: divide the lengths by the largest, so tiny and huge sizes neither underflow nor overflow.
  const lengths = kind === 'triangle' ? sizes.slice(0, 2) : sizes;
  const unit = Math.max(...lengths);
  const parts = lengths.map(v => v / unit);
  const shapes = kind === 'circle' ? circle(parts[0]!, names)
    : kind === 'rect' ? rectangle(parts[0]!, parts[1]!, names)
    : triangle(parts[0]!, parts[1]!, sizes[2]!, names);
  return { box: [W, H], shapes };
}

/** Fits points, given in shape units with y up, into the box: `map` gives their places there, `s` how much they grow. */
function fit(points: readonly Point[]): { map: (p: Point) => Point; s: number } {
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * PAD) / Math.max(maxX - minX, 1e-9), (H - 2 * PAD) / Math.max(maxY - minY, 1e-9));
  const ox = (W - s * (maxX - minX)) / 2 - s * minX;
  const oy = (H + s * (maxY - minY)) / 2 + s * minY;
  return { map: p => [ox + s * p[0], oy - s * p[1]], s };
}

const label = (text: string, x: number, y: number, anchor: NonNullable<Shape['anchor']> = 'middle'): Shape =>
  ({ tag: 'text', cls: 'active-shape-label', a: { x, y }, text, anchor });

/** A disc with its radius. */
function circle(radius: number, names: readonly string[]): Shape[] {
  const { map, s } = fit([[-radius, -radius], [radius, radius]]);
  const [cx, cy] = map([0, 0]);
  const r = s * radius;
  return [
    { tag: 'circle', cls: 'active-shape-fill', a: { cx, cy, r } },
    { tag: 'line', cls: 'active-shape-line', a: { x1: cx, y1: cy, x2: cx + r, y2: cy } },
    { tag: 'circle', cls: 'active-shape-dot', a: { cx, cy, r: 0.8 } },
    label(names[0]!, cx + r / 2, cy - 2),
  ];
}

function rectangle(width: number, height: number, names: readonly string[]): Shape[] {
  const { map } = fit([[0, 0], [width, height]]);
  const [x0, y0] = map([0, height]);
  const [x1, y1] = map([width, 0]);
  return [
    { tag: 'rect', cls: 'active-shape-fill', a: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } },
    label(names[0]!, (x0 + x1) / 2, y1 + 5),
    label(names[1]!, x1 + 2, (y0 + y1) / 2 + 1.2, 'start'),
  ];
}

/** A at the origin, side a along x to B, side b at `angle` (degrees) from it to C. */
function triangle(a: number, b: number, angle: number, names: readonly string[]): Shape[] {
  const t = (angle * Math.PI) / 180;
  const corners: Point[] = [[0, 0], [a, 0], [b * Math.cos(t), b * Math.sin(t)]];
  const { map } = fit(corners);
  const [A, B, C] = corners.map(map) as [Point, Point, Point];
  const centroid: Point = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  return [
    { tag: 'polygon', cls: 'active-shape-fill', a: {}, points: [...A, ...B, ...C] },
    sideLabel(names[0]!, A, B, centroid),
    sideLabel(names[1]!, A, C, centroid),
    sideLabel(names[2]!, B, C, centroid),
    ...(Math.abs(angle - 90) < 1e-9 ? rightAngleMark(A) : []),
  ];
}

/** The name of a triangle's side from p to q: outside its midpoint, away from the centroid. */
function sideLabel(text: string, p: Point, q: Point, centroid: Point): Shape {
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const dx = mx - centroid[0];
  const dy = my - centroid[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  // Text grows away from the side: left of a side on the left, right of one on the right.
  const anchor = ux > 0.35 ? 'start' : ux < -0.35 ? 'end' : 'middle';
  return label(text, mx + 2.5 * ux, my + 2.5 * uy + (uy > 0.35 ? 3.5 : uy < -0.35 ? -1 : 1.5), anchor);
}

/** The two lines of the mark at a corner whose sides go right and up. */
function rightAngleMark([x, y]: Point): Shape[] {
  const u = 4;
  return [
    { tag: 'line', cls: 'active-shape-mark', a: { x1: x + u, y1: y, x2: x + u, y2: y - u } },
    { tag: 'line', cls: 'active-shape-mark', a: { x1: x + u, y1: y - u, x2: x, y2: y - u } },
  ];
}
