/** A line chart's value axis: from `lo` (bottom) to `hi` (top), with evenly spaced `ticks` from lo to hi. */
export type LineScale = { lo: number; hi: number; ticks: number[] };

const clean = (n: number) => { const r = Number(n.toPrecision(12)); return Object.is(r, -0) ? 0 : r; };

/** A round tick step of at least `raw` (and `floor`): 1, 2, 2.5 (from 25 up) or 5 times a power of ten. */
export function niceStep(raw: number, floor = 0): number {
  const r = Math.max(raw, floor);
  if (!(r > 0) || !Number.isFinite(r)) return floor > 0 ? floor : 1;
  const e = Math.floor(Math.log10(r));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m === 2.5 && e < 1) continue;
    const step = clean(m * 10 ** e);
    if (step >= r * (1 - 1e-9)) return step;
  }
  return clean(10 ** (e + 1));
}

/**
 * Rounds a tick to 12 significant digits only when that moves it by a negligible part of the step, so a large
 * end with a small span (min=1e12, values up to 1e12 + 1) keeps distinct ticks instead of collapsing (#382).
 */
function snap(v: number, step: number): number {
  const c = clean(v);
  return Math.abs(c - v) <= step * 1e-6 ? c : v;
}

const increasing = (ticks: readonly number[]) => ticks.every((t, i) => Number.isFinite(t) && (i === 0 || t > ticks[i - 1]!));

/**
 * Ticks lo + i·step, computed in halves so the top one can't overflow; undefined unless they are finite and
 * strictly increasing. `top` replaces the last tick (a fixed max).
 */
function stepped(lo: number, step: number, n: number, top?: number): LineScale | undefined {
  // Rounding out near ±1.7e308 can overflow to Infinity intervals; a scale has at most a handful (#387 review).
  if (!(n >= 1 && n <= 100)) return undefined;
  const ticks = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? lo : i === n && top !== undefined ? top : snap(2 * (lo / 2 + i * (step / 2)), step)));
  return increasing(ticks) ? { lo, hi: ticks[n]!, ticks } : undefined;
}

/** One interval from lo to hi. */
const single = (lo: number, hi: number): LineScale => ({ lo, hi, ticks: [lo, hi] });

/** Up to 4 equal intervals from lo to hi (lo < hi), none narrower than `floor`, for fixed ends and as the fallback. */
function even(lo: number, hi: number, floor: number): LineScale {
  const half = hi / 2 - lo / 2;
  let n = 4;
  while (n > 1 && half / n * 2 < floor * (1 - 1e-9)) n--;
  // At large fixed ends, intermediate values may round to the same double. Reduce the bounded interval
  // count until every tick is distinct; one interval always preserves the two supplied ends (#383).
  for (; n > 1; n--) {
    const ticks = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? lo : i === n ? hi : snap(2 * (lo / 2 + half * (i / n)), (half / n) * 2)));
    if (increasing(ticks)) return { lo, hi, ticks };
  }
  return single(lo, hi);
}

/** Round steps up from a fixed `min` to the largest value. */
function scaleFromMin(min: number, largest: number, floor: number): LineScale {
  const top = Math.max(largest, min);
  if (!(top > min)) {
    // Every value at or below min: one step up, at least 1, so a flat line at min=5 reads 5 and 6, not 5.000001.
    const up = min + Math.max(floor, 1);
    return single(min, up > min ? up : min + Math.abs(min) / 2 ** 40);
  }
  const step = niceStep((top / 2 - min / 2) / 2, floor);
  const n = Math.max(1, Math.ceil(top / step - min / step - 1e-9));
  return stepped(min, step, n) ?? even(min, top, floor);
}

/** Round steps down from a fixed `max` to min(0, smallest). */
function scaleToMax(max: number, smallest: number, floor: number): LineScale {
  const bottom = Math.min(0, smallest);
  if (bottom === 0) return even(0, max, floor);
  const step = niceStep((max / 2 - bottom / 2) / 2, floor);
  const n = Math.max(1, Math.ceil(max / step - bottom / step - 1e-9));
  return stepped(2 * (max / 2 - n * (step / 2)), step, n, max) ?? even(bottom, max, floor);
}

/** From min(0, smallest) to max(0, largest), both rounded out to a round step. */
function automaticScale(smallest: number, largest: number, floor: number): LineScale {
  const lo0 = Math.min(0, smallest), hi0 = Math.max(0, largest);
  if (hi0 === lo0) return single(0, floor > 1 ? floor : 1);
  const step = niceStep((hi0 / 2 - lo0 / 2) / 2, floor);
  const lo = clean(Math.floor(lo0 / step + 1e-9) * step), hi = Math.ceil(hi0 / step - 1e-9) * step;
  // At least one interval: values too small for the step (5e-324) still get a top tick above the bottom one.
  const n = Math.max(1, Math.round(hi / step - lo / step));
  return (Number.isFinite(lo) ? stepped(lo, step, n) : undefined) ?? even(lo0, hi0, floor);
}

/**
 * The value axis over the shown values. Automatic: from min(0, smallest) to max(0, largest), both rounded out to a
 * round step, so there are 2 to 6 equal intervals. `min` and `max` fix an end (values beyond it are clamped there):
 * with both, up to 4 equal intervals no narrower than `floor`; with one, round steps from the fixed end. `floor` is the smallest step (stepFloor).
 * Halved differences keep values near the numeric limit from overflowing.
 */
export function lineScale(values: readonly number[], min?: number, max?: number, floor = 0): LineScale {
  if (min !== undefined && max !== undefined) return even(min, max, floor);
  const largest = values.reduce((a, v) => Math.max(a, v), -Infinity);
  const smallest = values.reduce((a, v) => Math.min(a, v), Infinity);
  if (min !== undefined) return scaleFromMin(min, largest, floor);
  if (max !== undefined) return scaleToMax(max, smallest, floor);
  return automaticScale(smallest, largest, floor);
}

/** Where a value sits on the scale, from 0 (bottom) to 1 (top); values beyond an end are clamped to it. */
export function scaleAt(v: number, s: LineScale): number {
  const c = Math.min(Math.max(v, s.lo), s.hi);
  const span = s.hi / 2 - s.lo / 2;
  return span > 0 ? (c / 2 - s.lo / 2) / span : 0;
}
