import { asNumber } from './as-number.js';
import { endsInNone } from './expr-facts.js';
import { branchArgs, whole } from './record-form.js';
import type { Report } from './resolve-report.js';
import { arrayType, onlyNumbers, toArray, typeName, type Form, type Resolved } from './resolved.js';
import { refine, refineArray, sameArray, sameShape } from './shape-match.js';
import { holdsUnknown } from './shapes.js';
import { differ, lists } from './type-names.js';
import type { ArrayType, Expr } from './types.js';

type If = Extract<Expr, { kind: 'if' }>;
/** A branch: its source and its value. */
type Branch = { at: Expr; value: Resolved };

/** An `if` gives one type: all its branches must have it. `parts`: its resolved arguments, conditions and values in turn. */
export function resolveIf(e: If, parts: readonly Resolved[], report: Report): Resolved {
  const conds: Expr[] = [], branches: Branch[] = [];
  parts.forEach((value, i) => {
    if (i % 2 === 0 && i < parts.length - 1) conds.push(asNumber(value, report.problems));
    else branches.push({ at: e.args[i]!, value });
  });
  const has = (t: Resolved['t']): boolean => branches.some(b => b.value.t === t);
  const fail = (message: string, at: Expr = e): Resolved => report.fail(at.span, message, e.span);

  // `none` joins numbers only (#547): the branch that gives it is the one to change.
  const other = branches.find(b => b.value.t === 'string' || b.value.t === 'record' || b.value.t === 'array');
  const none = other && branches.find(b => b.value.t === 'number' && endsInNone(b.at));
  if (none) return fail(onlyNumbers(typeName(other!.value)), none.at);
  if (has('string') && (has('number') || has('array') || has('record'))) return fail('a string branch of if requires strings in all branches');
  // Arrays (#376): every branch an array (or of unknown type), or none.
  if (has('array')) {
    if (has('number') || has('record')) return fail('the branches of if must all be arrays, all numbers, or all records with the same fields');
    return arrayBranches(e, conds, branches, report);
  }
  // A branch of unknown type (it reads a name with an error, #331) is not a mismatch: it takes
  // the known branches' shape, so the record still works when another branch is taken, and
  // reading a field of the unknown branch reaches its error.
  if (has('record')) {
    if (has('number')) return fail('the branches of if must all be records with the same fields, or all numbers');
    return recordBranches(e, conds, branches, report);
  }
  // Every branch reads a name with an error (#331): the type is unknown, not a number.
  return { t: has('string') ? 'string' : has('number') ? 'number' : 'unknown', expr: chosen(e, conds, branches) };
}

/** The `if` itself, when no branch is a record. */
const chosen = (e: If, conds: readonly Expr[], branches: readonly Branch[]): Expr =>
  ({ ...e, args: branchArgs(conds, branches.map(b => (b.value as { expr: Expr }).expr)) });

/** Every branch holds the same element type (#507); `[]` fits any. */
function arrayBranches(e: If, conds: readonly Expr[], branches: readonly Branch[], report: Report): Resolved {
  let type: ArrayType = 'empty';
  for (const { at, value } of branches) {
    if (value.t !== 'array') continue;
    const t = arrayType(value);
    const why = sameArray(type, t);
    if (why) return report.fail(at.span, `the branches of if give arrays of different element types: ${why}`, e.span);
    type = refineArray(type, t);
  }
  return toArray(chosen(e, conds, branches), type);
}

/** Every branch is a record of one shape; the record stays apart, so that reading a field reads it from each branch. */
function recordBranches(e: If, conds: Expr[], branches: readonly Branch[], report: Report): Resolved {
  const [first, ...rest] = branches.map(b => b.value).filter(v => v.t === 'record');
  let shape = first!.shape;
  for (const r of rest) {
    const why = sameShape(shape, r.shape);
    if (why) return report.fail(r.span, `the branches of if give records ${differ(shape, r.shape)}${lists(shape, r.shape)}; ${why}`, e.span);
    shape = refine(shape, r.shape);
  }
  // Another branch may know more of the shape than one with an unknown field, whose form then doesn't have it.
  const values = branches.map(({ value }): Form => (value.t === 'record' && !holdsUnknown(value.shape) ? value.form : { k: 'expr', expr: whole(value) }));
  return { t: 'record', shape, form: { k: 'if', conds, values }, span: e.span };
}
