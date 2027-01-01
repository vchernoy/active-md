import type { Session } from '@vchernoy/calc';

/**
 * A uniform integer in `[0, size)` for `size <= 2^32`. Anything else (a non-integer, out of range,
 * `undefined` or a throw) counts as a failed draw: the attempt does not start.
 */
export type QuizSeedSource = (size: number) => number | undefined;

/** The integers a seed input may take: `size` of them from `min`. */
export type SeedBounds = { min: number; size: number };

const SEED_MAX = 4294967295;
/** Each rejection-sampling attempt succeeds with probability > 1/2, so 64 bound the work. */
const MAX_DRAW_ATTEMPTS = 64;

export const cryptoSource: QuizSeedSource = size => {
  // Rejection sampling keeps the draw uniform for sizes that do not divide 2^32; never bias on exhaustion.
  const limit = Math.floor(2 ** 32 / size) * size;
  const word = new Uint32Array(1);
  for (let attempt = 0; attempt < MAX_DRAW_ATTEMPTS; attempt++) {
    crypto.getRandomValues(word);
    if (word[0]! < limit) return word[0]! % size;
  }
  return undefined;
};

/** Ask the source for a uniform integer in `[0, size)`; undefined when it fails or misbehaves. */
function draw(source: QuizSeedSource, size: number): number | undefined {
  let value: number | undefined;
  try { value = source(size); } catch { return undefined; }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < size ? value : undefined;
}

/** A seed input's declared range, clamped to calc's seed domain, or all seeds. */
export function seedBounds(session: Session, name: string): SeedBounds | undefined {
  const input = session.program.inputs.find(candidate => candidate.name === name);
  if (!input) return undefined;
  const min = Math.max(0, Math.ceil(input.range?.min ?? 0));
  const max = Math.min(SEED_MAX, Math.floor(input.range?.max ?? SEED_MAX));
  return max >= min ? { min, size: max - min + 1 } : undefined;
}

export const seedFits = ({ min, size }: SeedBounds, value: number): boolean => Number.isInteger(value) && value >= min && value < min + size;

/** A new seed; on Retake it differs from the last one (`differFrom`) whenever the range allows. */
export function drawSeed(source: QuizSeedSource, bounds: SeedBounds, differFrom?: number): number | undefined {
  if (differFrom !== undefined && bounds.size > 1 && differFrom >= bounds.min && differFrom < bounds.min + bounds.size) {
    const offset = draw(source, bounds.size - 1);
    if (offset === undefined) return undefined;
    const value = bounds.min + offset;
    return value >= differFrom ? value + 1 : value;
  }
  const offset = draw(source, bounds.size);
  return offset === undefined ? undefined : bounds.min + offset;
}
