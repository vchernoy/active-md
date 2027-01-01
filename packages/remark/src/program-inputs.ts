import type { Program } from '@vchernoy/calc';

/** The inputs of a program by kind, and the names whose value can change with one. */
export type ProgramInputs = {
  numbers: ReadonlySet<string>;
  arrays: ReadonlySet<string>;
  texts: ReadonlyMap<string, NonNullable<Program['textInputs']>[number]>;
  /** The inputs that one :edit, :slider or :input can hold, for its unknown-input hint. */
  single: ReadonlySet<string>;
  /** Every input and every definition that reads one, directly or through other definitions. */
  dependent: ReadonlySet<string>;
};

export function listInputs(program: Program): ProgramInputs {
  const numbers = new Set(program.inputs.map(input => input.name));
  const arrays = new Set((program.arrayInputs ?? []).map(input => input.name));
  const texts = new Map(program.textInputs?.map(input => [input.name, input]));
  const dependent = new Set([...numbers, ...arrays, ...texts.keys()]);
  for (const def of program.definitions) if (def.kind === 'input' && def.record) dependent.add(def.name);
  // Definitions are in an order where each comes after the ones it reads.
  for (const def of (program.source ?? program).definitions) {
    if ([...def.deps].some(name => dependent.has(name))) dependent.add(def.name);
  }
  return { numbers, arrays, texts, single: new Set([...numbers, ...texts.keys()]), dependent };
}
