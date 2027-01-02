/** Rounds the coordinates of a drawing, which keeps the markup short. Gives 0, never -0. */
const rounder = (steps: number) => (n: number): number => {
  const r = Math.round(n * steps) / steps;
  return Object.is(r, -0) ? 0 : r;
};

/** For a drawing of 100 units. */
export const round2 = rounder(100);
/** For a drawing in em. */
export const round3 = rounder(1000);
/** For a drawing in a box of one unit. */
export const round4 = rounder(1e4);
