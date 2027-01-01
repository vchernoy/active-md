/**
 * Calls to a document's calculator modules (#611). `order({ price: 5 })` names inputs, and `order.total(5)` a helper
 * that also reads inputs: both become calls of an ordinary function, with the module's inputs as positional arguments.
 */
import { ParseError } from './parse-error.js';
import type { Calculator, Expr, ModuleCalls, Span } from './types.js';

/**
 * `qualifier`: the module a call names, when its function has another name. `authored`: the helper as written and how many
 * inputs were added before its arguments. `moduleKeys`: the inputs, when the record that gives them is known only later.
 */
type ResolvedCall = { fn: string; args: Expr[]; qualifier?: string | undefined; authored?: { name: string; hidden: number }; moduleKeys?: string[] };

/** One argument per input of a module: a value the call gives, or else the input's default or binding. */
export function calculatorArgs(defaults: Calculator['defaults'], values: ReadonlyMap<string, Expr>, span: Span): Expr[] {
  return Array.from(defaults, ([key, value]) => values.get(key) ??
    (typeof value === 'number' ? { kind: 'num', value, span } : { kind: 'ref', name: typeof value === 'string' ? value : value.key, span }));
}

/** The function and arguments of a call at `start`. `qualifier` is the name before the dot of `order.total(…)`. A call to anything else stays as it is. */
export function resolveModuleCall(calculators: ModuleCalls | undefined, fn: string, args: Expr[], qualifier: string | undefined, start: Span): ResolvedCall {
  const call = qualifier === undefined ? { fn, args } : helperCall(calculators, fn, args, qualifier, start);
  const calculator = calculators?.get(call.fn);
  return calculator ? calculatorCall(calculator, call, start) : call;
}

function helperCall(calculators: ModuleCalls | undefined, fn: string, args: Expr[], qualifier: string, start: Span): ResolvedCall {
  const instance = calculators?.get(qualifier);
  const helper = instance?.helpers?.get(fn.slice(qualifier.length + 1));
  if (!instance || !helper) return { fn, args, qualifier };
  if (args.length !== helper.arity) throw new ParseError(`${fn} takes ${helper.arity} argument${helper.arity === 1 ? '' : 's'}, got ${args.length}`, start);
  const captures = helper.inputs.map((input): Expr => {
    const name = instance.defaults.get(input);
    if (typeof name !== 'string') throw new ParseError(`${fn} requires a binding for "${input}"`, start);
    return { kind: 'ref', name, span: start };
  });
  return { fn: helper.fn, args: [...captures, ...args], qualifier, authored: { name: fn, hidden: captures.length } };
}

function calculatorCall({ defaults, target }: Calculator, call: ResolvedCall, start: Span): ResolvedCall {
  const { fn, args } = call;
  const overrides = args[0];
  if (args.length > 1) throw new ParseError(`${fn} accepts one record or no arguments`, args[1]!.span);
  const resolved = target === fn ? call : { ...call, qualifier: fn, fn: target };
  // Literal fields are known now. Delay projection of other records until analysis.
  if (overrides && overrides.kind !== 'record')
    return { ...resolved, moduleKeys: [...defaults.keys()], args: [overrides, ...calculatorArgs(defaults, new Map(), start)] };
  const values = new Map<string, Expr>();
  for (const field of overrides?.fields ?? []) {
    if (!defaults.has(field.name)) throw new ParseError(`unknown input "${field.name}" of module "${fn}"`, field.nameSpan);
    values.set(field.name, field.expr);
  }
  return { ...resolved, args: calculatorArgs(defaults, values, start) };
}
