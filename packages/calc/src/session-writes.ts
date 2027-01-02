import type { ActionCheck } from './action-check.js';
import { Budget } from './budget.js';
import { evaluateChanges } from './evaluate-expression.js';
import { naming, type InputStore } from './input-store.js';
import { CAPACITY_PROBLEM, createTransaction, type InputTransaction, type ValidateInput } from './input-transaction.js';
import type { SessionResults } from './session-results.js';
import type { Session } from './session.js';
import type { InputValue, Limits, Program } from './types.js';

/** The ways to change a session's inputs. Each one changes everything it was asked to, or nothing. */
export type SessionWrites = Pick<Session, 'set' | 'setMany' | 'apply' | 'reset'>;

const BUSY = 'an action is already in progress';

export function createSessionWrites(program: Program, inputs: InputStore, limits: Limits, checkAction: ActionCheck, results: Pick<SessionResults, 'read' | 'settle' | 'update'>): SessionWrites {
  // While `apply` or `setMany` runs, a host's validation or a listener must not write.
  let busy = false;
  const exclusively = (write: () => string | undefined): string | undefined => {
    if (busy) return BUSY;
    busy = true;
    try { return write(); } finally { busy = false; }
  };
  const update = (dirty: ReadonlySet<string>): void => { if (dirty.size) results.update(dirty); };
  const commit = (transaction: InputTransaction, validateAll?: ValidateInput): string | undefined => {
    const dirty = new Set<string>();
    const problem = transaction.commit(dirty, validateAll);
    update(dirty);
    return problem;
  };
  /** The input values an action gives, evaluated against the committed ones. */
  const evaluateAction = (text: string, edit: { name: string; value: InputValue } | undefined, guard: Parameters<ActionCheck>[3]): ReadonlyMap<string, InputValue> | string => {
    const action = checkAction(text, edit?.name, undefined, guard);
    return typeof action === 'string' ? action
      : evaluateChanges(action.expr, results.read, new Budget(limits.maxSteps, limits.maxDepth * 5), edit?.value, action.guard);
  };

  return {
    set(name, value) {
      if (busy) return BUSY;
      const transaction = createTransaction(program, inputs, { keepEqualRecords: true });
      return transaction.stage(name, value) ?? commit(transaction);
    },
    setMany: (changes, validate) => exclusively(() => {
      const requested = requestedInputs(changes, inputs.names());
      if (typeof requested === 'string') return requested;
      const transaction = createTransaction(program, inputs, { keepEqualRecords: true });
      // Session input order, not the map's insertion order, controls validation and dirty names.
      for (const name of inputs.names()) {
        if (!requested.has(name)) continue;
        const problem = transaction.stage(name, requested.get(name)!);
        if (problem !== undefined) return naming(name, problem);
        if (transaction.overflows()) return CAPACITY_PROBLEM;
      }
      // Do not settle an enclosing batch. Its current inputs are authoritative for validation,
      // and its earlier dirty names must stay pending even if this transaction is rejected.
      return commit(transaction, validate);
    }),
    apply(text, edit, validate, guard) {
      if (guard && text === undefined) return 'require needs an apply expression';
      if (busy) return BUSY;
      results.settle();
      return exclusively(() => {
        const transaction = createTransaction(program, inputs, { validate, keepEqualRecords: false });
        const refused = edit && transaction.stage(edit.name, edit.value);
        if (refused !== undefined) return refused;
        if (text !== undefined) {
          const changes = evaluateAction(text, edit && { name: edit.name, value: transaction.pending.get(edit.name)! }, guard);
          if (typeof changes === 'string') return changes;
          for (const [name, value] of changes) {
            const problem = transaction.stage(name, value);
            if (problem !== undefined) return naming(name, problem);
          }
        }
        return commit(transaction);
      });
    },
    reset() {
      if (busy) return;
      const dirty = new Set<string>();
      inputs.reset(dirty);
      update(dirty);
    },
  };
}

/**
 * Copy only distinct, declared input names before inspecting any values. A malformed host iterator
 * cannot create an unbounded list or reenter the session with a write.
 */
function requestedInputs(changes: ReadonlyMap<string, InputValue>, names: ReadonlySet<string>): ReadonlyMap<string, InputValue> | string {
  const requested = new Map<string, InputValue>();
  try {
    for (const [name, value] of changes) {
      if (typeof name !== 'string') return 'input names must be strings';
      if (!names.has(name)) return `"${name}" is not an input`;
      if (requested.has(name)) return `"${name}" is supplied more than once`;
      requested.set(name, value);
    }
  } catch {
    return 'invalid input map';
  }
  return requested;
}
