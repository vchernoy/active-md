import { sliceColor } from './chart-colors.js';
import { round4 } from './rounding.js';

/** One drawn slice: a path, or the whole disc when one slice has everything. Zero slices are not drawn. */
export type PieShape = { index: number; color: number; d?: string; full?: true };

/** Slice geometry on the unit circle (viewBox -1 -1 2 2), clockwise from 12 o'clock. */
export function pieShapes(shares: readonly number[], colors: readonly number[] = []): PieShape[] {
  const shapes: PieShape[] = [];
  let start = 0;
  for (const [index, share] of shares.entries()) {
    if (share <= 0) continue;
    const color = sliceColor(index, colors[index]);
    shapes.push(share >= 1 - 1e-9 ? { index, color, full: true } : { index, color, d: slicePath(start, share) });
    start += share;
  }
  return shapes;
}

/** The point of the circle at a part of the way around. */
function pointAt(part: number): string {
  const angle = 2 * Math.PI * part - Math.PI / 2;
  return `${round4(Math.cos(angle))} ${round4(Math.sin(angle))}`;
}

function slicePath(start: number, share: number): string {
  const end = start + share;
  // More than half the circle is drawn as two arcs through the middle: a single arc whose
  // endpoints round to the same point (a slice of nearly 100%) would not be drawn at all.
  const arcs = share > 0.5 ? `A1 1 0 0 1 ${pointAt(start + share / 2)}A1 1 0 0 1 ${pointAt(end)}` : `A1 1 0 0 1 ${pointAt(end)}`;
  return `M0 0L${pointAt(start)}${arcs}Z`;
}

/** The SVG markup for the server render: only numbers and fixed class names. */
export function pieSvg(shares: readonly number[], colors: readonly number[] = []): string {
  const parts = pieShapes(shares, colors).map(s => s.full
    ? `<circle class="active-chart-slice active-chart-c${s.color}" r="1"></circle>`
    : `<path class="active-chart-slice active-chart-c${s.color}" d="${s.d}"></path>`);
  return `<svg class="active-pie-svg" viewBox="-1 -1 2 2" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
