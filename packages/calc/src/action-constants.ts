import type { ActionFields } from './action-fields.js';
import { Budget } from './budget.js';
import { evaluateChanges } from './evaluate-expression.js';
import { formatDomain } from './input-constraints.js';
import { naming, type InputStore } from './input-store.js';
import { checkInputValue } from './input-values.js';
import type { Expr, InputValue, Program, ScalarResult } from './types.js';

/** Steps for folding one action's constant fields (#566, #563), shared by all of them; a field that reads a live name is never a constant here. */
const APPLY_FOLD_STEPS = 10_000;

/** The first field that is a constant its input refuses, so that the action can never apply. */
export type ConstantCheck = (fields: ActionFields) => string | undefined;

/**
 * Each field is evaluated alone and reads only constant definitions, so one that reads a live name fails at once and waits
 * for the commit. A field with an error of its own waits too. `result`: the current result of a definition.
 */
export function createConstantCheck(program: Program, inputs: Pick<InputStore, 'structured'>, result: (name: string) => ScalarResult | undefined): ConstantCheck {
  // Listed once, when a field first reads a name.
  let fixed: ReadonlySet<string> | undefined;
  const constants = (name: string): ScalarResult | undefined => (fixed ??= definitionsWithoutInputs(program)).has(name) ? result(name) : undefined;

  const constantValue = (name: string, field: Expr, span: Expr['span'], fold: Budget): InputValue | undefined => {
    const patch = evaluateChanges({ kind: 'record', fields: [{ name, nameSpan: span, expr: field }], span }, constants, fold);
    return typeof patch === 'string' ? undefined : patch.get(name);
  };
  /** Why the input `name` refuses `value`: it is outside a finite domain (#566), a range, a length or a string domain (#563). */
  const refusal = (name: string, value: InputValue): string | undefined => {
    const input = inputs.structured(name);
    const domain = program.inputs.find(d => d.name === name)?.domain ?? (input && 'domain' in input ? input.domain : undefined);
    const outside = domain && (Array.isArray(value) ? value : [value]).find(v => !domain.includes(v as number));
    if (domain && outside !== undefined) return `"${name}" takes one of ${formatDomain(domain)}, not ${outside}`;
    const issue = checkInputValue(program, name, value);
    return issue && naming(name, issue);
  };

  return ({ expr, types, written }) => {
    const fold = new Budget(APPLY_FOLD_STEPS);
    const { span } = expr;
    for (const name of types.keys()) {
      if (fold.remaining() <= 0) break;
      const value = constantValue(name, written?.get(name) ?? { kind: 'field', of: expr, name, nameSpan: span, span }, span, fold);
      const problem = value === undefined ? undefined : refusal(name, value);
      if (problem) return problem;
    }
    return undefined;
  };
}

/** Definitions that read no input, directly or through others: their results never change. */
function definitionsWithoutInputs(program: Program): ReadonlySet<string> {
  const names = new Set<string>();
  for (const d of program.definitions) if (d.kind !== 'input' && [...d.deps].every(dep => names.has(dep))) names.add(d.name);
  return names;
}
