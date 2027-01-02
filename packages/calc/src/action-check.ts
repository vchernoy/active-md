import { createConstantCheck } from './action-constants.js';
import { actionEvent } from './action-event.js';
import { fieldProblem, missingProblem, readFields, targetProblem } from './action-fields.js';
import { guardCondition, type ApplyGuard } from './action-guard.js';
import type { InputStore } from './input-store.js';
import type { Expr, Limits, Program, ScalarResult } from './types.js';

export type { ApplyGuard } from './action-guard.js';

/** An action that can be evaluated: a record of input values, and the condition it needs. */
export type CheckedAction = { expr: Expr; guard: { condition: Expr; message: string } | undefined };

/**
 * Check an action's text against the program, or say why it can never apply. `source`: the input whose edit it handles,
 * which gives it `event.value`. `protectedNames`: inputs it may not write.
 */
export type ActionCheck = (text: string, source?: string, protectedNames?: ReadonlySet<string>, guard?: ApplyGuard) => CheckedAction | string;

/** `result`: the current result of a definition. */
export function createActionCheck(program: Program, inputs: InputStore, limits: Limits, result: (name: string) => ScalarResult | undefined): ActionCheck {
  const constantProblem = createConstantCheck(program, inputs, result);
  // The order decides which problem an action with several gets.
  return (text, source, protectedNames, guard) => {
    if (text.length > limits.maxSourceLength) return 'apply expression is too long';
    const event = actionEvent(program, inputs, source);
    const condition = guard && guardCondition(program, guard, event, limits);
    if (typeof condition === 'string') return condition;
    const fields = readFields(program, text, event, limits);
    if (typeof fields === 'string') return fields;
    const problem = (source === undefined ? undefined : targetProblem(program, inputs, source, protectedNames))
      ?? fieldProblem(program, inputs, fields.types, protectedNames)
      ?? missingProblem(program, text, fields)
      ?? constantProblem(fields);
    return problem ?? { expr: fields.expr, guard: condition && guard ? { condition, message: guard.message } : undefined };
  };
}
