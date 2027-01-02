import { describe, endsInNone } from './expr-facts.js';
import { whole } from './record-form.js';
import { tooDeep, tooManyLeaves } from './record-limits.js';
import type { Report } from './resolve-report.js';
import { arrayOf, elementOf, isEmptyArray, onlyNumbers, openArray, placeholder, typeName, typeOf, unresolved, type Resolve, type Resolved } from './resolved.js';
import { refineType, whyDifferent } from './shape-match.js';
import { isArrayType, isShape } from './shapes.js';
import { fieldTypeName, kindName } from './type-names.js';
import type { Expr, FieldType } from './types.js';

/** Array literals, and reading one element of an array. */

/**
 * An array of numbers (#376), of records of one shape (#507) or of arrays of one type (milestone 4c,
 * ragged allowed); every element has the first one's type, refined by later elements:
 * `[{ xs: [] }, { xs: rows }]` holds `{ xs: rows }` (milestone 4b), and `[[], [1]]` holds arrays of numbers.
 */
export function resolveArray(e: Extract<Expr, { kind: 'array' }>, resolve: Resolve, report: Report): Resolved {
  /** The first element whose type is known, and the type of the elements so far. */
  let first: { index: number; type: FieldType } | undefined;
  const items: Expr[] = [];
  for (const [index, item] of e.items.entries()) {
    const r = resolve(item);
    const type = typeOf(r);
    // Records are checked against the shape so far, refined by earlier elements (#527 review).
    const wrong = first && type !== 'unknown' ? mismatch(e.items, first, { index, type, r }) : undefined;
    if (wrong) {
      report.error(wrong.at.span, wrong.message);
      items.push(placeholder(item.span));
      continue;
    }
    if (type !== 'unknown') first = first ? { index: first.index, type: refineType(first.type, type) } : { index, type };
    items.push(whole(r));
  }
  const expr: Expr = { ...e, items };
  if (!first) return items.length ? openArray(expr) : { t: 'array', expr, empty: true };
  const { type } = first;
  if (isShape(type) && tooManyLeaves(type, e.span, report.problems, 'the records in this array have')) return unresolved(e.span);
  if (isArrayType(type) && tooDeep({ of: type }, e.span, report.problems)) return unresolved(e.span);
  return arrayOf(expr, type);
}

/** Why an element can't stand beside the earlier ones, and the element to change; undefined when it can. */
function mismatch(items: readonly Expr[], first: { index: number; type: FieldType }, next: { index: number; type: FieldType; r: Resolved }): { at: Expr; message: string } | undefined {
  const sameKind = kindName(first.type) === kindName(next.type);
  const why = sameKind ? whyDifferent(first.type, next.type) : undefined;
  if (sameKind && !why) return undefined;
  const earlier = items[first.index]!, at = items[next.index]!;
  // `none` among strings, records or arrays (#547), whichever comes first.
  if (!sameKind && endsInNone(at)) return { at, message: onlyNumbers(fieldTypeName(first.type)) };
  if (!sameKind && endsInNone(earlier)) return { at: earlier, message: onlyNumbers(typeName(next.r)) };
  return { at, message: `every element of an array has the same type: element ${first.index + 1} is ${fieldTypeName(first.type)}, element ${next.index + 1} is ${fieldTypeName(next.type)}${why && isShape(next.type) ? `; ${why}` : ''}` };
}

/** `xs[i]` (#406): an element of the array, a number or a run-time record (#507); the index is a number. */
export function resolveIndex(e: Extract<Expr, { kind: 'index' }>, of: Resolved, index: Expr, report: Report): Resolved {
  const name = describe(e.of);
  if (of.t === 'array') {
    const at: Expr = { ...e, of: of.expr, index };
    // An element of `[]` (also a record field typed by `[]`, milestone 4b) is left open, as a `for` element of `[]` is.
    if (isEmptyArray(of)) return { t: 'unknown', expr: at };
    const element = elementOf(of, at);
    return element.t === 'record' && name && !name.endsWith(')') ? { ...element, label: `${name}[…]` } : element;
  }
  if (of.t === 'unknown') return { t: 'unknown', expr: { ...e, of: of.expr, index } };
  return report.fail(e.of.span, of.t === 'record'
    ? `${of.label ? `"${of.label}"` : 'this'} is a record, not an array; read it by field, such as .${[...of.shape.keys()][0]}`
    : `${name ? `"${name}"` : 'this value'} is ${typeName(of)}, not an array, so it can't be indexed`, e.span);
}
