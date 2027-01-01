import { sliceColor } from './chart.js';
import type { LineData } from './line-data.js';
import { scaleAt, type LineScale } from './line-scale.js';
import type { SvgPiece } from './pieces.js';

const round4 = (n: number) => { const r = Math.round(n * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };

/** A line across the plot at this height. */
const across = (className: string, y: string): SvgPiece => ({ tag: 'line', attrs: [['class', className], ['x1', '0'], ['x2', '1'], ['y1', y], ['y2', y]] });

/** The path of one series: a new part after every gap, and a part of one point as a line of no length, which is drawn as a dot. */
function seriesPath(values: readonly (number | undefined)[], x: (i: number) => string, y: (v: number) => string): string {
  let path = '';
  let started = false;
  values.forEach((v, i) => {
    if (v === undefined) { started = false; return; }
    const point = `${x(i)} ${y(v)}`;
    path += started ? `L${point}` : `M${point}${values[i + 1] === undefined ? `L${point}` : ''}`;
    started = true;
  });
  return path;
}

/**
 * The plot of a line chart, in a unit box stretched to the graph (viewBox 0 0 1 1, preserveAspectRatio none; the
 * CSS keeps strokes from scaling): a gridline at every tick, a zero line when 0 is inside the scale, and one path per
 * shown series. Rows sit at the middle of equal slots, one slot per generated row, so `every` keeps true spacing. A
 * gap (an error, or a hidden value) breaks the line; a point with gaps on both sides is drawn as a dot.
 */
export function lineDrawing(d: LineData, shown: readonly boolean[], colors: readonly number[], scale: LineScale): SvgPiece {
  const x = (i: number) => String(round4((d.rows[i]! + 0.5) / d.count));
  const y = (v: number) => String(round4(1 - scaleAt(v, scale)));
  const zero = scale.lo < 0 && scale.hi > 0;
  const children = scale.ticks.filter(t => !(zero && t === 0)).map(t => across('active-line-grid', y(t)));
  if (zero) children.push(across('active-line-zero', y(0)));
  d.values.forEach((list, s) => {
    const path = shown[s] ? seriesPath(list, x, y) : '';
    if (path) children.push({ tag: 'path', attrs: [['class', `active-line-path active-chart-c${sliceColor(s, colors[s])}`], ['d', path]] });
  });
  return { tag: 'svg', attrs: [['class', 'active-line-svg'], ['viewBox', '0 0 1 1'], ['preserveAspectRatio', 'none'], ['aria-hidden', 'true'], ['focusable', 'false']], children };
}
