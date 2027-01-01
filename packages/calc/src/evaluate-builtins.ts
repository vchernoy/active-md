/** Calls to what the language itself has: functions of numbers, of arrays and of text. Each group is a rule of its own, so a call nests by one small frame. */
import { finite } from './arithmetic.js';
import { builtin, MAX_ARRAY_LENGTH } from './builtins.js';
import { dependsOnError, failure, type EvalError } from './evaluation-error.js';
import type { Evaluation } from './evaluation.js';
import type { Frame } from './frames.js';
import { calleeName } from './internal-names.js';
import { numberText, TEXT_STEPS } from './text.js';
import { MAX_STRING_BYTES, utf8Bytes, type ExprOf } from './types.js';
import { array, isArray, isNone, items, maybe, NONE, num, numbers, type Value } from './values.js';

type Call = ExprOf<'call'>;
type CallRule = (expr: Call, cx: Evaluation, frame: Frame | undefined) => Value;

/** The rule for a call that is not to a user function. */
export function builtinRule({ fn, args }: Call): CallRule {
  switch (fn) {
    case 'join': return evalJoin;
    case 'text': return args.length === 2 ? evalText : evalNumeric;
    case 'range': return args.length === 2 ? evalRange : evalNumeric;
    case 'sum': case 'len': case 'mean': case 'all': case 'any': return args.length === 1 ? evalAggregate : evalNumeric;
    case 'min': case 'max': return args.length === 1 ? evalExtreme : evalNumeric;
    case 'isNone': return args.length === 1 ? evalIsNone : evalNumeric;
    default: return evalNumeric;
  }
}

/** A function of numbers, or a name that is not a function. */
function evalNumeric(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const b = builtin(expr.fn);
  if (!b) throw unknownFunction(expr, cx);
  // Every argument is evaluated, so an error in any is the result; then a missing one makes the result missing (#547).
  const args: number[] = [];
  let none = false;
  for (const e of expr.args) {
    const v = maybe(cx.evaluate(e, frame), e);
    if (isNone(v)) none = true; else args.push(v);
  }
  if (none) return NONE;
  const r = b.fn(args);
  if (typeof r === 'string') throw failure(r, expr.span);
  return finite(r, expr);
}

function unknownFunction(expr: Call, { lookup }: Evaluation): EvalError {
  // A call to a function whose definition has an error (#275) carries that error.
  return lookup(expr.fn)?.kind === 'error' ? dependsOnError(expr.shown ?? calleeName(expr), expr.span) : failure(`unknown function "${calleeName(expr)}"`, expr.span);
}

function evalIsNone(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  return Number(isNone(maybe(cx.evaluate(expr.args[0]!, frame), expr.args[0]!)));
}

/** `range(from, to)` (#376): an array of whole numbers. */
function evalRange(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const from = num(cx.evaluate(expr.args[0]!, frame), expr.args[0]!), to = num(cx.evaluate(expr.args[1]!, frame), expr.args[1]!);
  if (!Number.isInteger(from) || !Number.isInteger(to)) throw failure(`range needs whole numbers, got ${from} and ${to}`, expr.span);
  const length = Math.max(0, to - from + 1);
  if (length > MAX_ARRAY_LENGTH) throw failure(`range(${from}, ${to}) would have ${length} elements (limit ${MAX_ARRAY_LENGTH})`, expr.span);
  cx.budget.step(length);
  return array(Array.from({ length }, (_, i) => from + i), expr);
}

/** `sum`, `len`, `mean`, `all` and `any` (#376, #699) of an array. */
function evalAggregate(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const all = items(cx.evaluate(expr.args[0]!, frame), expr.args[0]!);
  cx.budget.step(all.length);
  if (expr.fn === 'len') return all.length;
  const xs = numbers(all, expr.args[0]!);
  // Quantifiers (#699): the array is already built, and truth is "not 0", as in a condition. all([]) is 1, any([]) is 0.
  if (expr.fn === 'all') return Number(xs.every(x => x !== 0));
  if (expr.fn === 'any') return Number(xs.some(x => x !== 0));
  if (expr.fn === 'mean' && !xs.length) throw failure('mean of an empty array', expr.span);
  let total = 0;
  for (const x of xs) total += x;
  return finite(expr.fn === 'mean' ? total / xs.length : total, expr);
}

/** `min` and `max` of one argument: of an array's elements, or the number itself. */
function evalExtreme(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const only = cx.evaluate(expr.args[0]!, frame);
  if (!isArray(only)) return maybe(only, expr.args[0]!);
  const xs = numbers(only.items, expr.args[0]!);
  cx.budget.step(xs.length);
  if (!xs.length) throw failure(`${expr.fn} of an empty array`, expr.span);
  return expr.fn === 'min' ? Math.min(...xs) : Math.max(...xs);
}

/** `text(value, format)` (#551): a step per character of the result, and more for formatting. */
function evalText(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const value = num(cx.evaluate(expr.args[0]!, frame), expr.args[0]!);
  cx.budget.step(TEXT_STEPS);
  const text = numberText(value, expr);
  if (text === undefined) throw unknownFunction(expr, cx);
  cx.budget.step(text.length);
  return text;
}

/** `join(a, b, …)` (#551): a step per character of the result. */
function evalJoin(expr: Call, cx: Evaluation, frame: Frame | undefined): Value {
  const parts: string[] = [];
  let units = 0;
  for (const e of expr.args) {
    const v = cx.evaluate(e, frame);
    if (typeof v !== 'string') throw failure('join takes strings', e.span);
    parts.push(v);
    units += v.length;
  }
  // Checked before anything is built. A UTF-16 unit takes at least a byte, so counting bytes is bounded work too.
  if (units <= MAX_STRING_BYTES) cx.budget.step(units);
  if (units > MAX_STRING_BYTES || parts.reduce((n, p) => n + utf8Bytes(p), 0) > MAX_STRING_BYTES)
    throw failure(`the joined text is too long (limit ${MAX_STRING_BYTES} UTF-8 bytes)`, expr.span);
  return parts.join('');
}
