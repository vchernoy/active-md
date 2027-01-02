import { fieldsRead, namesRead, references } from './free-names.js';
import { scalar, scalarOf } from './simplify-facts.js';
import type { Visits } from './simplify-visits.js';
import { cost } from './static-cost.js';
import type { Expr, ExprOf, Span, UserFunction } from './types.js';

type Call = ExprOf<'call'>;

/** The functions of a program prepared against its constants (#275), by name; shared by its definitions and bindings. */
export type PreparedFunctions = Map<string, UserFunction>;

/**
 * Functions whose bodies are already prepared: prepared functions and their specialised or
 * projected copies (#316). A copy keeps its function's name but not its meaning, so it is never
 * looked up by name again.
 */
const ready = new WeakSet<UserFunction>();
/** A prepared function's body reduced to one field and simplified, per field (#351). */
const projections = new WeakMap<UserFunction, Map<string, Expr>>();
/** At most this many specialised copies per expression; further calls keep the prepared function. */
const MAX_SPECIALISATIONS = 64;

/** The copies of functions that simplified calls run. Each keeps its own scope: its parameters, never the caller's locals. */
export type FunctionCopies = {
  /** `fn` with constants folded in its body and its live free names; parameters stay live. */
  prepare(fn: UserFunction): UserFunction;
  /**
   * The call to a copy of the prepared `fn` with the constant arguments put in for their parameters and folded (#275).
   * The copy still takes every argument, but never reads the constant ones, whose cost moves to the call.
   * Undefined when no argument is constant, or past the limit of copies.
   */
  specialise(call: Call, fn: UserFunction, args: Expr[]): Expr | undefined;
  /**
   * The body of the prepared `fn` reduced to one field of the record it returns. It depends only on the function
   * and the field, so every call of the same function shares it (#351): a 40-year recurrence projects once, not 40 times.
   */
  projected(fn: UserFunction, field: string, nameSpan: Span): Expr;
};

export function createFunctionCopies(prepared: PreparedFunctions, visit: Visits['visit']): FunctionCopies {
  let specialisations = 0;
  return {
    prepare(fn) {
      if (ready.has(fn)) return fn;
      const done = prepared.get(fn.name);
      if (done) return done;
      const next = withBody(fn, visit(fn.body, new Map(fn.binders.map(p => [p, null]))));
      prepared.set(fn.name, next);
      return next;
    },
    specialise(call, fn, args) {
      const constants = args.map(a => (scalar(a) ? scalarOf(a) : null));
      if (!constants.some(v => v !== null) || specialisations >= MAX_SPECIALISATIONS) return undefined;
      specialisations++;
      const body = visit(fn.body, new Map(fn.binders.map((p, i) => [p, constants[i]!])));
      const copy = withBody(fn, body, fn.binders.filter((_, i) => constants[i] === null));
      const steps = (call.steps ?? 1) + args.reduce((n, a) => n + (scalar(a) ? cost(a) : 0), 0);
      return { ...call, args: args.map(a => (scalar(a) ? { ...a, steps: 0 } : a)), target: copy, steps };
    },
    projected(fn, field, nameSpan) {
      let byField = projections.get(fn);
      if (!byField) projections.set(fn, byField = new Map());
      let body = byField.get(field);
      if (!body) byField.set(field, body = visit(projectBody(fn.body, field, nameSpan), new Map(fn.binders.map(p => [p, null]))));
      return body;
    },
  };
}

/** A copy of `fn` with an already simplified body, whose parameters `live` have no value yet. */
export function withBody(fn: UserFunction, body: Expr, live: readonly string[] = fn.binders): UserFunction {
  const copy = { ...fn, body, free: references(body, new Set(), new Set(live)) };
  ready.add(copy);
  return copy;
}

/**
 * What a call must pass for parameter `i` of `fn`: a record literal whose fields the body reads one by one passes only
 * those fields (#323). Undefined for a parameter the body never reads: its argument is never evaluated (call by need),
 * so the call neither depends on it nor spends steps on it.
 */
export function neededArgument(fn: UserFunction, i: number, argument: Expr): Expr | undefined {
  const name = fn.binders[i]!;
  if (!namesRead(fn.body).has(name)) return undefined;
  if (argument.kind !== 'record') return argument;
  const read = fieldsRead(fn.body, name);
  return read ? { ...argument, fields: argument.fields.filter(f => read.has(f.name)) } : argument;
}
/** Stands for an argument that is never evaluated. */
export const unreadArgument = (argument: Expr): Expr => ({ kind: 'num', value: 0, span: argument.span, steps: 0, unread: true });

/**
 * A function body reduced to one field of the record it returns (#316): that field's expression
 * for a record literal, otherwise a field read on the body's result.
 */
function projectBody(body: Expr, field: string, nameSpan: Span): Expr {
  if (body.kind === 'record') return body.fields.find(f => f.name === field)!.expr;
  if (body.kind === 'block') {
    // A result that names one of the block's locals (`t = { … }; t`, or an alias `tmp = r; tmp`)
    // projects through that local's expression. Locals are single-assignment and no later local
    // of the block can hide a name the expression reads, so it means the same as the block's result.
    let result = body.result;
    for (let i = 0; i < body.defs.length && result.kind === 'ref'; i++) {
      const name = result.name;
      const named = body.defs.find(d => d.name === name);
      if (!named) break;
      result = named.expr;
    }
    return { ...body, result: projectBody(result, field, nameSpan) };
  }
  return { kind: 'field', of: body, name: field, nameSpan, span: body.span };
}
