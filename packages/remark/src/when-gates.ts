import type { WhenSteps } from './when-steps.js';

/** A control of the input `name`, and the conditions around it, by their place in the document's list of conditions. */
export type ControlCheck = { name: string; ancestors: readonly number[] };

/**
 * For each input that has a control, the conditions that can hide it: those around every one of its controls. With one
 * control outside a condition, the reader can still change the input there. `inputs`: the names that are inputs.
 */
export function hidingConditions(controls: readonly ControlCheck[], inputs: ReadonlySet<string>, steps: WhenSteps): Map<string, ReadonlySet<number>> {
  const hiding = new Map<string, ReadonlySet<number>>();
  for (const { name, ancestors } of controls) {
    steps.take();
    if (!inputs.has(name)) continue;
    const before = hiding.get(name);
    const around = new Set<number>();
    for (const condition of ancestors) { steps.take(); if (!before || before.has(condition)) around.add(condition); }
    hiding.set(name, around);
  }
  return hiding;
}
