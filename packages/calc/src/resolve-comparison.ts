import { describe, literalItems, literalLength } from './expr-facts.js';
import { whole } from './record-form.js';
import type { Report } from './resolve-report.js';
import type { Scope } from './resolve-scope.js';
import { arrayType, elementOf, isEmptyArray, ofType, onlyNumbers, typeName, typeOf, type Resolved, type ResolvedRecord } from './resolved.js';
import { refineArray, sameArray, sameShape } from './shape-match.js';
import { comparisons, elementComparisons } from './shape-sizes.js';
import { isRows } from './shapes.js';
import { differ, fieldList, lists } from './type-names.js';
import type { Expr, Shape, Span } from './types.js';

type Binary = Extract<Expr, { kind: 'bin' }>;

/** What `==`, `!=` and `in` decide before run time: whether the two sides can be compared, and what that costs. */
export type Comparisons = {
  /** `left == right` or `left != right`. */
  equality(e: Binary, left: Resolved, right: Resolved): Resolved;
  /**
   * `e in xs` (#423): 1 when some element `x` of `xs` has `x == e`. It is typed as `e == x` would be,
   * for an element `x`, except that every pair `==` refuses is an error here too, worded for `in`: the
   * left side's type must be the element type, or the result could never be 1.
   */
  membership(e: Binary, left: Resolved, right: Resolved): Resolved;
  /** The `in` about to be resolved stands under a `not` at `span`: `x not in xs` warns "always 1" where `x in xs` warns "always 0" (milestone 4c). */
  negated(e: Binary, span: Span): void;
};

/**
 * What `==` decides about two operands before run time (R7, #327), shared by `!=` and `in` (#423).
 * `numbers`: compared as numbers. `records`: compared field by field, costing `steps`. `arrays`
 * (#507): compared by length, then element by element, each element costing `steps` more. `unknown`:
 * a side reads a name with an error, so nothing more is said. The rest can never be compared:
 * `kind` (a record and a number), `shape` (records with different fields), `mixed` (an array and
 * something else, or arrays of different element types).
 */
type Equality =
  | { k: 'numbers' }
  | { k: 'records' | 'strings'; steps: number }
  | { k: 'arrays'; steps: number }
  | { k: 'unknown' }
  | { k: 'mixed'; why: string }
  | { k: 'kind'; record: ResolvedRecord }
  | { k: 'shape'; left: Shape; right: Shape; why: string };

function compare(left: Resolved, right: Resolved): Equality {
  const mixed = (): Equality => ({ k: 'mixed', why: `${typeName(left)} can't be compared with ${typeName(right)}` });
  const plain = (r: Resolved): boolean => r.t === 'number' || r.t === 'unknown';
  if (plain(left) && plain(right)) return { k: 'numbers' };
  if (left.t === 'unknown' || right.t === 'unknown') return { k: 'unknown' };
  if (left.t === 'string' || right.t === 'string') return left.t === right.t ? { k: 'strings', steps: Infinity } : mixed();
  if (left.t === 'array' || right.t === 'array') {
    if (left.t !== 'array' || right.t !== 'array') return mixed();
    // `[]` fits any element type, at any level (milestone 4c).
    const a = arrayType(left), b = arrayType(right);
    if (!sameArray(a, b)) return { k: 'arrays', steps: elementComparisons(refineArray(a, b)) };
    const why = isRows(a) && isRows(b) && sameShape(a.rows, b.rows);
    return why ? { k: 'mixed', why: `arrays of records ${differ(a.rows, b.rows)} can't be compared${lists(a.rows, b.rows)}; ${why}` }
      : { k: 'mixed', why: `arrays of different element types can't be compared: ${typeName(left)} and ${typeName(right)}` };
  }
  if (left.t !== 'record' || right.t !== 'record') return { k: 'kind', record: (left.t === 'record' ? left : right) as ResolvedRecord };
  const why = sameShape(left.shape, right.shape);
  return why ? { k: 'shape', left: left.shape, right: right.shape, why } : { k: 'records', steps: comparisons(left.shape) };
}

const elements = (n: number): string => `${n} element${n === 1 ? '' : 's'}`;

export function createComparisons(scope: Scope, report: Report): Comparisons {
  /** The last `in` found directly under a `not`. */
  let underNot: { e: Binary; span: Span } | undefined;
  const length = (r: Resolved): number | undefined => literalLength(whole(r), scope.length);

  const equality = (e: Binary, left: Resolved, right: Resolved): Resolved => {
    const fail = (message: string, span = e.span): Resolved => report.fail(span, message, e.span);
    const operands = () => ({ left: whole(left), right: whole(right) });
    const check = compare(left, right);
    // A string, a record or an array is never missing (#547).
    const none = e.left.kind === 'none' ? { at: e.left, other: right } : e.right.kind === 'none' ? { at: e.right, other: left } : undefined;
    if (none && (check.k === 'mixed' || check.k === 'kind')) return fail(onlyNumbers(typeName(none.other)), none.at.span);
    switch (check.k) {
      case 'mixed': return fail(check.why);
      case 'kind': return fail(`${check.record.label ? `"${check.record.label}"` : 'a record'} { ${fieldList(check.record.shape)} } can't be compared with a number`);
      // Records compare structurally at run time (#327); their shapes must match.
      case 'shape': return fail(`records ${differ(check.left, check.right)} can't be compared${lists(check.left, check.right)}; ${check.why}`);
      case 'arrays': {
        // Arrays compare by length, then element by element (#507). Lengths known from the text that
        // differ make the result always 0: almost always a mistake, so say so (the result is still right).
        const l = length(left), r = length(right);
        if (l !== undefined && r !== undefined && l !== r)
          report.warn(e.span, `always ${e.op === '==' ? 0 : 1}: ${describe(e.left) ?? 'the left side'} has ${elements(l)}, ${describe(e.right) ?? 'the right side'} has ${r}`);
        return { t: 'number', expr: { ...e, ...operands(), compareSteps: check.steps, compareArrays: true } };
      }
      case 'unknown': return { t: 'unknown', expr: { ...e, ...operands() } };
      case 'records': case 'strings': return { t: 'number', expr: { ...e, ...operands(), compareSteps: check.steps } };
      case 'numbers': return { t: 'number', expr: { ...e, ...operands() } };
    }
  };

  /** Lengths known from the text that rule out every element make `in` always 0: warn, as `==` does. */
  const warnNever = (e: Binary, left: Resolved, right: Expr): void => {
    const l = length(left);
    const items = literalItems(right);
    if (l === undefined || !items?.length) return;
    const lengths = items.map(i => literalLength(i, scope.length));
    if (!lengths.every(n => n !== undefined && n !== l)) return;
    const not = underNot?.e === e ? underNot : undefined;
    report.warn(not ? not.span : e.span, `always ${not ? 1 : 0}: ${describe(e.left) ?? 'the left side'} has ${elements(l)}, ${lengths.every(n => n === lengths[0]) ? `every element of the array has ${lengths[0]}` : `no element of the array has ${l}`}`);
  };

  const membership = (e: Binary, left: Resolved, right: Resolved): Resolved => {
    const fail = (message: string, span = e.span): Resolved => report.fail(span, message, e.span);
    if (right.t === 'unknown') return { t: 'unknown', expr: { ...e, left: whole(left), right: right.expr } };
    if (right.t !== 'array') return fail(`in needs an array on the right, such as [1, 2, 3] or a checkbox group's input; this is ${typeName(right)}`, right.t === 'record' ? right.span : right.expr.span);
    // `[]` holds no elements of any type, so it takes the left side's (#507): `{ a: 1 } in []` is 0.
    const element = isEmptyArray(right) ? ofType(typeOf(left), right.expr) : elementOf(right);
    const never = (detail = ''): Resolved => fail(`"in" compares ${typeName(left)} with an array of ${typeName(element, true)}; the types can never be equal${detail}`);
    if (left.t === 'array' && element.t !== 'array') return never();
    const operands = () => ({ left: whole(left), right: right.expr });
    const check = compare(left, element);
    if (check.k === 'unknown' || left.t === 'unknown') return { t: 'unknown', expr: { ...e, ...operands() } };
    switch (check.k) {
      case 'numbers': return { t: 'number', expr: { ...e, ...operands() } };
      case 'records': case 'strings': return { t: 'number', expr: { ...e, ...operands(), compareSteps: check.steps } };
      case 'arrays':
        // An array in an array of arrays (milestone 4c): compared by length, then element by element.
        warnNever(e, left, right.expr);
        // The cost of comparing two arrays depends on their lengths; a closed one is folded on a trial budget (#327).
        return { t: 'number', expr: { ...e, ...operands(), compareSteps: Infinity } };
      case 'shape': return never(`; ${check.why}`);
      default: return never();
    }
  };

  return { equality, membership, negated: (e, span) => { underNot = { e, span }; } };
}
