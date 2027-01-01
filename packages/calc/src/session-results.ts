import { Budget } from './budget.js';
import { constant } from './builtins.js';
import { createChangeBatch } from './change-batch.js';
import { createComputedArrays } from './computed-arrays.js';
import { createDefinitionGraph } from './definition-graph.js';
import { DocumentArrayStore } from './document-array-store.js';
import { evaluate, evaluateDefinition, withArrays } from './evaluate.js';
import type { Lookup } from './evaluation.js';
import type { InputStore } from './input-store.js';
import { createPassBudget } from './pass-budget.js';
import { sameScalar } from './same-result.js';
import type { Limits, NameResult, Program, ScalarResult } from './types.js';

/** The results of a session's program for the current inputs. */
export type SessionResults = {
  /** What the evaluator reads: results and array inputs. */
  readonly read: Lookup;
  /** The result of a definition or a built-in constant. */
  scalar(name: string): ScalarResult | undefined;
  /** The result of any name: also a record's fields and an array's items. */
  get(name: string): NameResult | undefined;
  /** The steps for evaluating one expression of the host. */
  budget(): Budget;
  /** The `dirty` inputs changed: evaluate what they reach and tell the listeners, or leave it to the running batch. */
  update(dirty: ReadonlySet<string>): void;
  /** Evaluate what the running batch has changed so far. */
  settle(): void;
  batch<T>(run: () => T): T;
  subscribe(listener: (changed: ReadonlySet<string>) => void): () => void;
};

export function createSessionResults(program: Program, inputs: InputStore, limits: Limits): SessionResults {
  const results = evaluate(program, new Map(), limits);
  const read = withArrays(results, inputs.arrays);
  const graph = createDefinitionGraph(program.definitions, inputs.arrays.keys());
  // A record's fields come from its source, so its entry never changes (and is never in a change set).
  // Shared by every get: frozen, so a host can't change what later calls return.
  const records = new Map<string, NameResult>();
  for (const [name, shape] of program.records ?? []) records.set(name, Object.freeze({ kind: 'record', fields: Object.freeze([...shape.keys()]) }));
  const listeners = new Set<(changed: ReadonlySet<string>) => void>();
  const batch = createChangeBatch((names, passes) => evaluateChange(names, passes));
  /** Cross-cell cache of plain computed document arrays for the current settled input state (#481). Not used while a batch holds changes back. */
  const arrayStore = new DocumentArrayStore();
  const budget = (): Budget => new Budget(limits.maxSteps, limits.maxDepth * 5, false, false, batch.open() ? undefined : arrayStore);
  const arrays = createComputedArrays(program, limits, read, inputs.arrays, budget);

  const evaluateChange = (dirty: ReadonlySet<string>, passes: number): void => {
    arrayStore.clear();
    const changed = new Set<string>();
    const steps = createPassBudget(limits, passes);
    // A changed array input is itself a change, so its controls and views hear about it.
    for (const name of dirty) if (inputs.arrays.has(name)) {
      changed.add(name);
      if (name.includes('.')) changed.add(name.slice(0, name.indexOf('.')));
    }
    graph.walk(dirty, def => {
      const result = steps.run(budget => evaluateDefinition(program, def.name, results, inputs.scalars, budget, inputs.arrays, inputs.fields));
      const differs = !sameScalar(result, results.get(def.name));
      if (differs) {
        changed.add(def.name);
        if (def.kind === 'input' && def.record) changed.add(def.record);
      }
      results.set(def.name, result);
      return differs;
    });
    arrays.refresh(dirty, changed);
    if (changed.size) for (const l of [...listeners]) l(changed);
  };

  const scalar = (name: string): ScalarResult | undefined => {
    const value = !program.names.has(name) ? constant(name) : undefined;
    return results.get(name) ?? (value === undefined ? undefined : { kind: 'value', value });
  };
  return {
    read, scalar, budget,
    get: name => scalar(name) ?? records.get(name) ?? arrays.get(name),
    update: dirty => { if (!batch.hold(dirty)) evaluateChange(dirty, 1); },
    settle: batch.settle,
    batch: batch.run,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
