export const MAX_TICKS = 50;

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
