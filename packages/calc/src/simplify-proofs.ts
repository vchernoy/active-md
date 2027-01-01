import { LengthAnalysis } from './length-analysis.js';
import type { World } from './length-world.js';
import { NONE, type Facts, type Locals } from './simplify-facts.js';
import type { Expr, ExprOf, Program, Range, Span } from './types.js';

/**
 * Proofs from what every accepted input has in common: its range and its size. They never use the default,
 * a shadowing local, or a computed array whose evaluation might fail.
 */

/** The sizes of the array input whose length `x` is. */
function inputSize(x: Expr, known: Facts, scope: Locals): Range | undefined {
  if (x.kind !== 'call' || x.target || x.fn !== 'len' || x.args.length !== 1) return undefined;
  const a = x.args[0]!;
  return a.kind === 'arrayRef' || (a.kind === 'ref' && !scope.has(a.name)) ? known.get(a.name)?.size : undefined;
}

/**
 * Deliberately restricts interval proofs to a direct, total model input
 * (or a safe alias) versus a constant. No floating-point interval algebra.
 */
function rangeOf(x: Expr, known: Facts, scope: Locals): Range | undefined {
  if (x.kind === 'num') return { min: x.value, max: x.value };
  return x.kind === 'ref' && !scope.has(x.name) ? known.get(x.name)?.range : inputSize(x, known, scope);
}

/** Whether a comparison of two values in these ranges always holds (true) or never does (false). */
export function compareRanges(op: ExprOf<'bin'>['op'], a: Range, b: Range): boolean | undefined {
  const apart = a.max < b.min || a.min > b.max;
  const same = a.min === a.max && a.min === b.min && b.min === b.max;
  switch (op) {
    case '>': return a.min > b.max ? true : a.max <= b.min ? false : undefined;
    case '>=': return a.min >= b.max ? true : a.max < b.min ? false : undefined;
    case '<': return a.max < b.min ? true : a.min >= b.max ? false : undefined;
    case '<=': return a.max <= b.min ? true : a.min > b.max ? false : undefined;
    case '==': return apart ? false : same ? true : undefined;
    case '!=': return apart ? true : same ? false : undefined;
    default: return undefined;
  }
}

/** The result of a comparison that is the same for every accepted input. */
export function provenComparison(op: ExprOf<'bin'>['op'], left: Expr, right: Expr, known: Facts, scope: Locals): boolean | undefined {
  const a = rangeOf(left, known, scope), b = rangeOf(right, known, scope);
  return a && b && compareRanges(op, a, b);
}

/**
 * `len(xs)` of an array whose length is known and whose making can't fail (CALC-NESTED "Lengths"), even when its
 * elements read inputs.
 */
export function provenLength(call: ExprOf<'call'>, known: Facts, names: Program['names'], scope: Locals): number | undefined {
  const size = inputSize(call, known, scope);
  if (size && size.min === size.max) return size.min;
  return new LengthAnalysis(lengthWorld(known, names), { budget: 2_000, opaque: scope.keys() }).constantLength(call.args[0]!);
}

const NOWHERE: Span = { block: '', start: 0, end: 0, line: 1, column: 1 };
/** What the length analysis knows of document names while simplifying: proven constants and input ranges. */
function lengthWorld(known: Facts, names: Program['names']): World {
  return {
    input: name => { const f = known.get(name); return f?.range && f.value === undefined ? { range: f.range } : undefined; },
    // A missing number has no interval: unknown, like every value that can be missing.
    value: name => { const v = known.get(name)?.value; return v === NONE ? { kind: 'none', span: NOWHERE } : v; },
    array: () => undefined,
    arrayInput: name => (names.get(name)?.kind === 'array' ? {} : undefined),
  };
}
