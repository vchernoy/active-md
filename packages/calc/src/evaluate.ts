/** Evaluates a document: every definition of its program, in order, within one budget. */
import { Budget } from './budget.js';
import { evaluateDisplay } from './evaluate-expression.js';
import type { Lookup } from './evaluation.js';
import { canonicalStructuredInputs, checkInputValue } from './input-values.js';
import { writeFields } from './record-input.js';
import { DEFAULT_LIMITS, type InputArray, type InputRecord, type InputValue, type Limits, type Program, type ScalarResult } from './types.js';

export { isStackOverflow } from './evaluation-error.js';

/** Use the original graph when a host budget could affect constant definitions. */
export function evaluationProgram(program: Program, limits: Limits): Program {
  const bound = program.definitions.reduce((n, d) => n + (d.kind === 'value' ? d.expr.sourceCost ?? limits.maxSteps + 1 : 0), 0);
  return program.source && limits.maxSteps < bound ? program.source : program;
}

/**
 * Evaluate a whole program. `values` overrides input defaults (invalid overrides are ignored).
 * Returns a result for every defined name, including broken ones.
 */
export function evaluate(program: Program, values: ReadonlyMap<string, InputValue> = new Map(), limits: Limits = DEFAULT_LIMITS): Map<string, ScalarResult> {
  program = evaluationProgram(program, limits);
  const results = new Map<string, ScalarResult>();
  for (const [name, d] of program.broken) results.set(name, { kind: 'error', message: d.message, span: d.span });
  const budget = new Budget(limits.maxSteps, limits.maxDepth * 5, true);
  const accepted = canonicalStructuredInputs(program, values);
  const arrays = new Map<string, InputArray>();
  for (const input of program.arrayInputs ?? []) arrays.set(input.name, (accepted.get(input.name) ?? input.default) as InputArray);
  const fields = new Map<string, number | string>();
  for (const input of program.recordInputs ?? []) {
    writeFields(input.name, (accepted.get(input.name) ?? input.default) as InputRecord, fields, arrays);
  }
  for (const def of program.definitions) results.set(def.name, evaluateDefinition(program, def.name, results, values, budget, arrays, fields));
  return results;
}

/** @internal A lookup of results that also reads array inputs' current values (#86). */
export function withArrays(results: ReadonlyMap<string, ScalarResult>, arrays: ReadonlyMap<string, InputArray>): Lookup {
  if (!arrays.size) return n => results.get(n);
  return n => {
    const r = results.get(n);
    if (r) return r;
    const items = arrays.get(n);
    return items ? { kind: 'array', items } : undefined;
  };
}

/** @internal Evaluate one definition given the results so far. */
export function evaluateDefinition(program: Program, name: string, results: ReadonlyMap<string, ScalarResult>, values: ReadonlyMap<string, InputValue>, budget: Budget, arrays: ReadonlyMap<string, InputArray> = new Map(), fields?: ReadonlyMap<string, number | string>): ScalarResult {
  const index = program.names.get(name)?.index ?? -1;
  const def = index >= 0 ? program.definitions[index] : undefined;
  if (!def) return results.get(name) ?? { kind: 'error', message: `unknown name "${name}"` };
  if (def.kind === 'input') {
    if (def.text) {
      const v = def.record ? fields?.get(name) : values.get(name);
      return { kind: 'string', value: typeof v === 'string' && (def.record || !checkInputValue(program, name, v)) ? v : def.default };
    }
    if (def.record) return { kind: 'value', value: (fields?.get(name) as number | undefined) ?? def.default };
    const v = values.get(name);
    return { kind: 'value', value: typeof v === 'number' && checkInputValue(program, name, v) === undefined ? v : def.default };
  }
  return evaluateDisplay(def.expr, withArrays(results, arrays), budget);
}
