import type { InputValue } from '@vchernoy/calc';

/** A quiz manifest, as far as its seeds go. */
export type Seeded = { groups: readonly { seed?: string }[] } | undefined;

/** The inputs that choose the variant of a quiz. */
export const seedNames = (quiz: Seeded): Set<string> => new Set(quiz?.groups.flatMap(group => group.seed ?? []) ?? []);

/** Every visit draws its own quiz variant, so a seed is not one of the values to save or to share. */
export function withoutSeeds(values: ReadonlyMap<string, InputValue>, quiz: Seeded): Map<string, InputValue> {
  const seeds = seedNames(quiz);
  return new Map([...values].filter(([name]) => !seeds.has(name)));
}
