import { asNumber } from './as-number.js';
import { arrayFunction, takes } from './builtins.js';
import { describe } from './expr-facts.js';
import type { Report } from './resolve-report.js';
import { ofType, placeholder, typeName, type Resolve, type Resolved } from './resolved.js';
import { isArrays, isRows, type Type } from './shapes.js';
import { formatProblem, joinProblem } from './text.js';
import { arrayTypeName, fieldList } from './type-names.js';
import type { ArrayType, Expr, Shape } from './types.js';

/** Calls of built-in functions: each takes numbers, except those over arrays (#376) and texts (#551). */

type Call = Extract<Expr, { kind: 'call' }>;

/** What a built-in gives: `range` an array, `text` and `join` a string, the others a number. */
const resultType = (fn: string): Type => (fn === 'range' ? 'array' : fn === 'text' || fn === 'join' ? 'string' : 'number');

export function resolveBuiltin(e: Call, resolve: Resolve, report: Report): Resolved {
  const overArrays = arrayFunction(e.fn);
  // A wrong number of arguments is reported with the other call checks.
  if (overArrays && !takes(overArrays, e.args.length)) return ofType(resultType(e.fn), e);
  if (e.fn === 'text') {
    const problem = formatProblem(e);
    if (problem) report.error(problem.span, problem.message);
  }
  const number = (arg: Expr): Expr => asNumber(resolve(arg), report.problems);
  const argument = (arg: Expr, i: number): Expr => {
    switch (e.fn) {
      // isNone (#547) takes one number, missing or not.
      case 'range': case 'isNone': return number(arg);
      case 'text': return i === 0 ? number(arg) : arg;
      case 'join': return stringArgument(resolve(arg), arg, report);
      // With a single argument, `min` and `max` also take an array.
      case 'min': case 'max': {
        if (e.args.length > 1) return number(arg);
        const only = resolve(arg);
        return only.t === 'array' ? arrayArgument(e.fn, only, arg, report) : asNumber(only, report.problems);
      }
      default: return overArrays ? arrayArgument(e.fn, resolve(arg), arg, report) : number(arg);
    }
  };
  return ofType(resultType(e.fn), { ...e, args: e.args.map(argument) });
}

/** An argument of `join`. */
function stringArgument(r: Resolved, arg: Expr, report: Report): Expr {
  if (r.t === 'string' || r.t === 'unknown') return r.expr;
  report.error(arg.span, joinProblem(typeName(r), r.t === 'number', describe(arg)));
  return { kind: 'str', value: '', span: arg.span };
}

/** The argument of `sum`, `len`, `mean`, `all` or `any` (#376): an array; of numbers, except for `len` (#507). */
function arrayArgument(fn: string, r: Resolved, arg: Expr, report: Report): Expr {
  if (r.t === 'unknown') return r.expr;
  if (r.t === 'array') {
    const problem = fn === 'len' ? undefined : r.strings ? `${fn} needs an array of numbers; this is an array of strings`
      : r.rows ? columnHint(fn, r.rows, arg) : r.of ? rowsHint(fn, r.of, arg) : undefined;
    if (!problem) return r.expr;
    report.error(arg.span, problem);
    return placeholder(arg.span);
  }
  const span = r.t === 'record' ? r.span : r.expr.span;
  report.error(span, `${fn} needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is ${r.t === 'record' ? 'a record' : typeName(r)}`);
  return placeholder(span);
}

/** The hint for a reduction of an array of arrays (milestone 4c): `sum(for row in m do sum(row))`. */
function rowsHint(fn: string, of: ArrayType, arg: Expr): string {
  const name = describe(arg);
  const inner = isArrays(of) || isRows(of) || of === 'strings' ? `len(row)` : `${fn === 'len' ? 'sum' : fn}(row)`;
  return `${fn} needs an array of numbers; ${name ? `"${name}"` : 'this'} is ${arrayTypeName({ of })}: reduce each element first, such as ${fn}(for row in ${name ?? '…'} do ${inner})`;
}
/** The column hint for a reduction of an array of records (#507): `sum(for r in rows do r.bal)`. */
function columnHint(fn: string, rows: Shape, arg: Expr): string {
  const name = describe(arg);
  const field = [...rows].find(([, type]) => type === 'number')?.[0];
  const what = `${fn} needs an array of numbers; ${name ? `"${name}"` : 'this'} is an array of records { ${fieldList(rows)} }`;
  return field ? `${what}: use a column, such as ${fn}(for r in ${name ?? '…'} do r.${field})` : `${what} with no numeric column`;
}
