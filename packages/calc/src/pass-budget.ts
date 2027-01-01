import { Budget } from './evaluate.js';
import type { Limits, ScalarResult } from './types.js';

/** The steps of an update that may take several passes of `maxSteps`. */
export type PassBudget = {
  /** Evaluate one definition. When the steps run out and a pass is left, the next one starts. */
  run(evaluate: (budget: Budget) => ScalarResult): ScalarResult;
};

export function createPassBudget(limits: Limits, passes: number): PassBudget {
  const start = () => new Budget(limits.maxSteps, limits.maxDepth * 5, true);
  let budget = start();
  return {
    run: evaluate => {
      const fresh = budget.own() === limits.maxSteps;
      const result = evaluate(budget);
      if (result.kind !== 'error' || budget.own() >= 0 || passes <= 1) return result;
      // Out of steps: the next pass starts here, or after this definition if it had all the steps of this one.
      passes--;
      budget = start();
      return fresh ? result : evaluate(budget);
    },
  };
}
