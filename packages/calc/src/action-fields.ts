/** What an action writes, the fields of its record, and whether each can go to the input of its name, as far as their types tell. Nothing here evaluates an expression. */
import { EVENT_PRESENT, type ActionEvent } from './action-event.js';
import { parseRowExpression } from './host-expressions.js';
import type { InputStore } from './input-store.js';
import { missingIn } from './missing.js';
import { arrayTypeName, isArrayType, sameArray, sameShape } from './records.js';
import { isUnknown } from './shapes.js';
import { suggestion } from './suggest.js';
import type { Expr, FieldType, Limits, Program, Shape } from './types.js';

export type ActionFields = {
  /** The whole action. */
  readonly expr: Expr;
  readonly types: Shape;
  /** The expression of each field, for an action that is written as a record. Undefined for any other, such as a call. */
  readonly written: ReadonlyMap<string, Expr> | undefined;
};

/** The fields of the action in `text`, or why it isn't one. */
export function readFields(program: Program, text: string, event: ActionEvent, limits: Limits): ActionFields | string {
  const { expr, type, diagnostics } = parseRowExpression(program, text, { id: 'apply', limits, record: true, scope: event });
  if (!expr || typeof type === 'string' || !type.size) return diagnostics[0]?.message ?? 'apply needs a nonempty record of input values';
  return { expr, types: type, written: expr.kind === 'record' ? new Map(expr.fields.map(f => [f.name, f.expr] as const)) : undefined };
}

/** Why an action may not write `name`. */
export function targetProblem(program: Program, inputs: Pick<InputStore, 'names'>, name: string, protectedNames: ReadonlySet<string> | undefined): string | undefined {
  if (protectedNames?.has(name)) return `"${name}" is a protected input`;
  if (inputs.names().has(name)) return undefined;
  // A target whose declaration failed already has its own error (#603), as a read of it does.
  return program.broken.has(name) ? `depends on an error in ${name}` : `"${name}" is not an input${program.names.has(name) ? '' : suggestion(name, inputs.names())}`;
}

/** The first field that has no input that the action may write, or an input of another type. */
export function fieldProblem(program: Program, inputs: Pick<InputStore, 'names' | 'type'>, types: Shape, protectedNames: ReadonlySet<string> | undefined): string | undefined {
  for (const [name, type] of types) {
    // The type of a field that reads a name with an error isn't known.
    const problem = targetProblem(program, inputs, name, protectedNames) ?? (isUnknown(types, name) ? undefined : typeProblem(name, inputs.type(name)!, type));
    if (problem) return problem;
  }
  return undefined;
}

/** Why an input that takes `expected` can't get a value of type `given`. */
export function typeProblem(name: string, expected: FieldType, given: FieldType): string | undefined {
  if (expected instanceof Map) {
    if (!(given instanceof Map)) return `"${name}" takes a record`;
    const why = sameShape(expected, given);
    return why && `"${name}" takes a matching record: ${why}`;
  }
  if (isArrayType(expected)) return !isArrayType(given) || sameArray(expected, given) ? `"${name}" takes ${arrayTypeName(expected)}` : undefined;
  if (given === expected) return undefined;
  return expected === 'string' ? `"${name}" takes a string` : `"${name}" takes a number`;
}

/** An input always has a value (#547): a field that can be missing is refused, whatever it is now. `text`: the action's. */
export function missingProblem(program: Program, text: string, { expr, types, written }: ActionFields): string | undefined {
  const analysis = missingIn(program, text);
  if (!analysis) return undefined;
  const { value, diagnostics } = analysis.expression(expr, { scope: EVENT_PRESENT });
  if (diagnostics[0]) return diagnostics[0].message;
  for (const name of types.keys()) {
    const problem = analysis.field(value, name, written?.get(name), `the input "${name}" needs a value`);
    if (problem) return problem;
  }
  return undefined;
}
