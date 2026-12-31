import type { Program } from './types.js';

/**
 * The array inputs (#86) that `names` read, directly or through definitions, in declaration order. Hosts
 * that copy numeric input values (quiz snapshots, numeric-only saved state) use it to refuse what they
 * can't carry, rather than silently evaluating against a default selection.
 */
export function arrayInputsRead(program: Program, names: Iterable<string>): string[] {
  return structuredInputsRead(program, names).filter(name => program.arrays?.has(name));
}

/** Inputs a numeric-only snapshot cannot carry, including reads through individual fields. */
export function structuredInputsRead(program: Program, names: Iterable<string>): string[] {
  if (!program.arrayInputs?.length && !program.recordInputs?.length && !program.textInputs?.length) return [];
  const definitions = new Map(program.definitions.map(d => [d.name, d]));
  const seen = new Set<string>();
  const queue = [...names];
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const definition = definitions.get(name);
    if (definition?.kind === 'input' && definition.record) seen.add(definition.record);
    if (name.includes('.')) seen.add(name.slice(0, name.indexOf('.')));
    if (definition) queue.push(...definition.deps);
  }
  return [...(program.arrayInputs ?? []), ...(program.recordInputs ?? []), ...(program.textInputs ?? [])].map(i => i.name).filter(name => seen.has(name));
}
