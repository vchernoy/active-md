import { Budget } from './budget.js';
import { evaluateChanges } from './evaluate-expression.js';
import { formatDomain } from './input-constraints.js';
import { naming, type InputStore } from './input-store.js';
import { checkInputValue } from './input-values.js';
import { missingIn, PRESENT } from './missing.js';
import { parseRowExpression } from './parser.js';
import { arrayTypeName, isArrayType, sameArray, sameShape } from './records.js';
import { suggestion } from './suggest.js';
import type { Expr, FieldType, Limits, Program, ScalarResult, Shape } from './types.js';

/** A numeric precondition evaluated before an action. Zero returns the supplied plain text. */
export interface ApplyGuard {
  readonly require: string;
  readonly message: string;
}

/** An action that can be evaluated: a record of input values, and the condition it needs. */
export type CheckedAction = { expr: Expr; guard: { condition: Expr; message: string } | undefined };

/**
 * Check an action's text against the program, or say why it can never apply. `source`: the input whose edit it handles,
 * which gives it `event.value`. `protectedNames`: inputs it may not write.
 */
export type ActionCheck = (text: string, source?: string, protectedNames?: ReadonlySet<string>, guard?: ApplyGuard) => CheckedAction | string;

/** Steps for folding one action's constant fields (#566, #563), shared by all of them; a field that reads a live name is never a constant here. */
const APPLY_FOLD_STEPS = 10_000;

/** What `event` is known to be: a record that is there (#547). */
const EVENT = { name: 'event', value: PRESENT };

/** `result`: the current result of a definition. */
export function createActionCheck(program: Program, inputs: InputStore, limits: Limits, result: (name: string) => ScalarResult | undefined): ActionCheck {
  // Like a generated row, event lives only in this expression's frame. A called function
  // can receive event.value as an argument but cannot capture the caller's local names.
  const eventScope = (source: string | undefined) => {
    const type: Shape = new Map([['value', (source === undefined ? undefined : inputs.type(source)) ?? 'number']]);
    const conflict = program.names.has('event') ? 'apply: "event" conflicts with a document name'
      : source === undefined ? 'event.value is available only for an input edit' : undefined;
    return { name: 'event', type, ...(conflict ? { conflict } : {}) };
  };
  type EventScope = ReturnType<typeof eventScope>;

  const checkGuard = (guard: ApplyGuard, scope: EventScope): Expr | string => {
    if (guard.require.length > limits.maxSourceLength) return 'require expression is too long';
    if (!guard.require.trim() || !guard.message.trim()) return 'require and message must both be nonempty';
    const test = parseRowExpression(program, guard.require, { id: 'require', limits, scope });
    if (!test.expr) return 'require: ' + (test.diagnostics[0]?.message ?? 'expected a number');
    const unsure = missingIn(program, guard.require)?.expression(test.expr, { need: 'a condition needs a number', scope: EVENT }).diagnostics[0];
    return unsure ? 'require: ' + unsure.message : test.expr;
  };

  /** Why an action may not write `name`. */
  const targetProblem = (name: string, protectedNames: ReadonlySet<string> | undefined): string | undefined => {
    if (protectedNames?.has(name)) return `"${name}" is a protected input`;
    if (inputs.names().has(name)) return undefined;
    // A target whose declaration failed already has its own error (#603), as a read of it does.
    return program.broken.has(name) ? `depends on an error in ${name}` : `"${name}" is not an input${program.names.has(name) ? '' : suggestion(name, inputs.names())}`;
  };

  /** An input always has a value (#547): a field that can be missing is refused, whatever it is now. */
  const missingProblem = (text: string, expr: Expr, written: WrittenFields, names: Iterable<string>): string | undefined => {
    const analysis = missingIn(program, text);
    if (!analysis) return undefined;
    const { value, diagnostics } = analysis.expression(expr, { scope: EVENT });
    if (diagnostics[0]) return diagnostics[0].message;
    for (const name of names) {
      const problem = analysis.field(value, name, written?.get(name), `the input "${name}" needs a value`);
      if (problem) return problem;
    }
    return undefined;
  };

  // Definitions that read no input, directly or through others: their results never change. Listed once, for the first action.
  let fixed: ReadonlySet<string> | undefined;
  const fixedNames = (): ReadonlySet<string> => fixed ??= definitionsWithoutInputs(program);

  /**
   * A field that is a constant its input refuses can never apply: outside a finite domain (#566), a range,
   * a length or a string domain (#563). Each field is evaluated alone and reads only constant definitions, so
   * one that reads a live name fails at once and waits for the commit. A field with an error of its own waits too.
   */
  const constantProblem = (expr: Expr, written: WrittenFields, names: Iterable<string>): string | undefined => {
    const fold = new Budget(APPLY_FOLD_STEPS);
    const constants = (name: string) => fixedNames().has(name) ? result(name) : undefined;
    const { span } = expr;
    for (const name of names) {
      if (fold.remaining() <= 0) break;
      const field: Expr = written?.get(name) ?? { kind: 'field', of: expr, name, nameSpan: span, span };
      const patch = evaluateChanges({ kind: 'record', fields: [{ name, nameSpan: span, expr: field }], span }, constants, fold);
      if (typeof patch === 'string') continue;
      const value = patch.get(name)!;
      const input = inputs.structured(name);
      const domain = program.inputs.find(d => d.name === name)?.domain ?? (input && 'domain' in input ? input.domain : undefined);
      const outside = domain && (Array.isArray(value) ? value : [value]).find(v => !domain.includes(v as number));
      if (domain && outside !== undefined) return `"${name}" takes one of ${formatDomain(domain)}, not ${outside}`;
      const issue = checkInputValue(program, name, value);
      if (issue) return naming(name, issue);
    }
    return undefined;
  };

  return (text, source, protectedNames, guard) => {
    if (text.length > limits.maxSourceLength) return 'apply expression is too long';
    const scope = eventScope(source);
    const condition = guard && checkGuard(guard, scope);
    if (typeof condition === 'string') return condition;
    const parsed = parseRowExpression(program, text, { id: 'apply', limits, record: true, scope });
    if (!parsed.expr || typeof parsed.type === 'string' || !parsed.type.size)
      return parsed.diagnostics[0]?.message ?? 'apply needs a nonempty record of input values';
    const { expr, type: fields } = parsed;
    if (source !== undefined) {
      const problem = targetProblem(source, protectedNames);
      if (problem) return problem;
    }
    for (const [name, type] of fields) {
      const problem = targetProblem(name, protectedNames) ?? typeProblem(name, inputs.type(name)!, type);
      if (problem) return problem;
    }
    const written: WrittenFields = expr.kind === 'record' ? new Map(expr.fields.map(f => [f.name, f.expr] as const)) : undefined;
    const problem = missingProblem(text, expr, written, fields.keys()) ?? constantProblem(expr, written, fields.keys());
    return problem ?? { expr, guard: condition && guard ? { condition, message: guard.message } : undefined };
  };
}

/** The fields of an action that is written as a record. */
type WrittenFields = ReadonlyMap<string, Expr> | undefined;

/** Why an input that takes `expected` can't get a value of type `given`. */
function typeProblem(name: string, expected: FieldType, given: FieldType): string | undefined {
  if (expected instanceof Map) {
    if (!(given instanceof Map)) return `"${name}" takes a record`;
    const why = sameShape(expected, given);
    return why && `"${name}" takes a matching record: ${why}`;
  }
  if (isArrayType(expected)) return !isArrayType(given) || sameArray(expected, given) ? `"${name}" takes ${arrayTypeName(expected)}` : undefined;
  if (given === expected) return undefined;
  return expected === 'string' ? `"${name}" takes a string` : `"${name}" takes a number`;
}

function definitionsWithoutInputs(program: Program): ReadonlySet<string> {
  const names = new Set<string>();
  for (const d of program.definitions) if (d.kind !== 'input' && [...d.deps].every(dep => names.has(dep))) names.add(d.name);
  return names;
}
