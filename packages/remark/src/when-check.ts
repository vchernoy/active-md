import { DEFAULT_LIMITS, type Program } from '@vchernoy/calc';
import { findCycles } from './when-cycles.js';
import { gatesOfInputs, type ControlCheck } from './when-gates.js';
import { inputDependencies, inputNames } from './when-inputs.js';
import { StepsExhausted, WhenSteps } from './when-steps.js';

/** A condition: of a :::when, or of the input `disabledInput`, whose control it disables. `deps`: the names it reads. */
export type WhenCheck = { expression: string; disabledInput?: string; deps: ReadonlySet<string> };
export type WhenProblem = { index: number; severity: 'error' | 'warning'; message: string };

/**
 * Conditions that can take a control away for good, as it is the only way to change them back. Only what depends on what is
 * looked at, not the values. `controls`: those of the document, with the conditions around them, which are places in `blocks`.
 */
export function checkWhenControls(program: Program, blocks: readonly WhenCheck[], controls: readonly ControlCheck[], maxSteps = DEFAULT_LIMITS.maxSteps): WhenProblem[] {
  if (!blocks.length || !controls.length) return [];
  try {
    return findProblems(program, blocks, controls, new WhenSteps(maxSteps));
  } catch (error) {
    if (!(error instanceof StepsExhausted)) throw error;
    return [{ index: error.at, severity: 'error', message: `conditional control analysis took too many steps (limit ${maxSteps})` }];
  }
}

function findProblems(program: Program, blocks: readonly WhenCheck[], controls: readonly ControlCheck[], steps: WhenSteps): WhenProblem[] {
  const gates = gatesOfInputs(controls, inputNames(program), steps);
  if (![...gates.values()].some(conditions => conditions.size) && !blocks.some(block => block.disabledInput)) return [];
  const inputsOf = inputDependencies(program, steps);
  const problems: WhenProblem[] = [];
  const graph = blocks.map((block, index) => {
    steps.moveTo(index);
    steps.take();
    const edges = new Set<number>();
    for (const name of inputsOf(block.deps)) {
      steps.take();
      const conditions = gates.get(name);
      const message = deadEnd(block, name, conditions?.has(index) ?? false);
      if (message) problems.push({ index, severity: 'error', message });
      for (const condition of conditions ?? []) { steps.take(); if (condition !== index) edges.add(condition); }
    }
    return edges;
  });
  // A cycle is a warning: it doesn't prove that the reader can get stuck.
  for (const index of findCycles(graph, steps)) problems.push({ index, severity: 'warning', message: 'cycle between control conditions and their inputs; some controls may become inaccessible' });
  return problems;
}

/** Why a condition that depends on the input `name` can take away its control. `isGate`: it can hide or lock every control of it. */
function deadEnd({ expression, disabledInput }: WhenCheck, name: string, isGate: boolean): string | undefined {
  if (disabledInput === name) return `disabled condition for ${name} depends on its own input (including dependencies through definitions)`;
  return isGate ? `${name} can hide its own only control: :::when[${expression}] depends on ${name} (including dependencies through definitions)` : undefined;
}
