import { round4 } from './rounding.js';

/** `right`: horizontal bars (the default); `up`: vertical columns on the same scale. */
export type BarDirection = 'right' | 'up';
export const BAR_DIRECTIONS: readonly BarDirection[] = ['right', 'up'];

/** One rectangle in a bar's unit box, in the chart's direction: `x`/`width` along the value axis map to SVG geometry. */
export function barRect(bar: { x: number; width: number }, direction: BarDirection = 'right'): { x: number; y: number; width: number; height: number } {
  return direction === 'up'
    ? { x: 0.15, y: round4(1 - bar.x - bar.width), width: 0.7, height: bar.width }
    : { x: bar.x, y: 0.15, width: bar.width, height: 0.7 };
}

/** The zero line in a bar's unit box. */
export function zeroLine(zero: number, direction: BarDirection = 'right'): { x1: number; x2: number; y1: number; y2: number } {
  return direction === 'up' ? { x1: 0, x2: 1, y1: round4(1 - zero), y2: round4(1 - zero) } : { x1: zero, x2: zero, y1: 0, y2: 1 };
}

/** The SVG for one bar's row (server render): only numbers and fixed class names. */
export function barSvg(bar: { x: number; width: number }, color: number, zero?: number, direction: BarDirection = 'right'): string {
  return stackSvg(bar.width > 0 ? [{ ...bar, color }] : [], zero, direction, false);
}

/** The SVG for one (stacked) bar (server render): only numbers and fixed class names. */
export function stackSvg(parts: readonly { x: number; width: number; color: number }[], zero: number | undefined, direction: BarDirection = 'right', segments = true): string {
  const rects = parts.filter(p => p.width > 0).map(p => {
    const r = barRect(p, direction);
    return `<rect class="active-chart-bar${segments ? ' active-chart-segment' : ''} active-chart-c${p.color}" x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"></rect>`;
  }).join('');
  const z = zero !== undefined ? zeroLine(zero, direction) : undefined;
  const axis = z ? `<line class="active-bar-zero" x1="${z.x1}" x2="${z.x2}" y1="${z.y1}" y2="${z.y2}"></line>` : '';
  return `<svg class="active-bar-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">${rects}${axis}</svg>`;
}
