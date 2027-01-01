import type { Program } from '@vchernoy/calc';

/** The values an attempt was started with, by input, in declaration order: every input its group reads, seed included. */
export type Snapshot = ReadonlyMap<string, number>;

/** The inputs that `names` read, directly or through definitions, in declaration order. */
export function inputsRead(program: Program, names: Iterable<string>): string[] {
  const definitions = new Map(program.definitions.map(definition => [definition.name, definition]));
  const seen = new Set<string>();
  const queue = [...names];
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = definitions.get(name);
    if (definition?.kind === 'value') queue.push(...definition.deps);
  }
  return program.inputs.map(input => input.name).filter(name => seen.has(name));
}

/** The document's current `values` for `inputs`, with a new value for the seed; undefined when one is missing. */
export function takeSnapshot(inputs: readonly string[], values: ReadonlyMap<string, number>, seed: string | undefined, newSeed: () => number | undefined): Snapshot | undefined {
  const taken = new Map<string, number>();
  for (const name of inputs) {
    const value = name === seed ? newSeed() : values.get(name);
    if (value === undefined) return undefined;
    taken.set(name, value);
  }
  return taken;
}

/** Whether the document's values for the inputs the group reads differ from its snapshot (the seed aside). */
export const isStale = (snapshot: Snapshot, values: ReadonlyMap<string, number>, seed: string | undefined): boolean =>
  [...snapshot].some(([name, value]) => name !== seed && !Object.is(values.get(name), value));
