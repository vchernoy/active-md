import type { Program } from '@vchernoy/calc';
import type { WhenSteps } from './when-steps.js';

/** The names of the inputs that a control can change: numbers, texts, and arrays (#86), which have checkboxes. */
export function inputNames(program: Program): Set<string> {
  return new Set([...program.inputs, ...(program.textInputs ?? []), ...(program.arrayInputs ?? [])].map(input => input.name));
}

/**
 * For an expression, given the names it reads: the inputs that it depends on, also through definitions. Each definition
 * and each set of names is followed once, as an untrusted document can have a long chain and many conditions that end in it.
 */
export function inputDependencies(program: Program, steps: WhenSteps): (reads: ReadonlySet<string>) => ReadonlySet<string> {
  const behind = inputsBehindDefinitions(program, steps);
  const known = new Map<string, Set<string>>();
  return reads => {
    const names: string[] = [];
    for (const name of reads) { steps.take(); names.push(name); }
    const key = JSON.stringify(names);
    let inputs = known.get(key);
    if (!inputs) known.set(key, inputs = union(names, behind, steps));
    return inputs;
  };
}

/** The inputs behind each name of the document. Definitions are in topological order, so those that one reads are known before it. */
function inputsBehindDefinitions(program: Program, steps: WhenSteps): Map<string, Set<string>> {
  const behind = new Map<string, Set<string>>();
  // Array inputs are not definitions.
  for (const { name } of program.arrayInputs ?? []) { steps.take(); behind.set(name, new Set([name])); }
  for (const def of program.definitions) {
    steps.take();
    const inputs = new Set<string>(def.kind === 'input' ? [def.name] : []);
    for (const dep of def.deps) {
      steps.take();
      for (const name of behind.get(dep) ?? []) { steps.take(); inputs.add(name); }
    }
    behind.set(def.name, inputs);
  }
  return behind;
}

function union(names: readonly string[], behind: ReadonlyMap<string, ReadonlySet<string>>, steps: WhenSteps): Set<string> {
  const inputs = new Set<string>();
  for (const name of names) for (const input of behind.get(name) ?? []) { steps.take(); inputs.add(input); }
  return inputs;
}
