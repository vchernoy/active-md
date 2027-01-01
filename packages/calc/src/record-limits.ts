import { shownName } from './internal-names.js';
import type { ResolvedRecord } from './resolved.js';
import { leaves } from './shape-sizes.js';
import { arrayDepth, MAX_ARRAY_DEPTH } from './shapes.js';
import type { ArrayType, Diagnostic, Expr, Shape, Span } from './types.js';

/** The limits on records and nested arrays, and the checks that report a value over one. */

/** At most this many fields in one record literal. */
export const MAX_FIELDS = 64;
/** At most this many expression nodes after resolving one statement or binding, so that projecting through blocks and `if` can't blow up. */
export const MAX_RESOLVED_NODES = 100_000;
/**
 * At most this many leaf fields in one record, nested ones included. Nested records can share
 * a shape (`{ a: r, b: r }`), so without this a few short lines could describe millions of fields.
 */
export const MAX_LEAVES = 2000;

/** Reports a record with too many leaf fields. `what`: how the message starts, with its verb. */
export function tooManyLeaves(shape: Shape, span: Span, problems: Diagnostic[], what = 'this record has'): boolean {
  const n = leaves(shape);
  if (n <= MAX_LEAVES) return false;
  problems.push({ severity: 'error', span, message: `${what} ${n} numeric fields in all, nested ones included (limit ${MAX_LEAVES})` });
  return true;
}

/**
 * Whether a record has too many numeric fields to become one name per field (#316): a function's
 * result can be far larger than any literal, since types can double at every call.
 */
export function tooManyFields(name: string, r: ResolvedRecord, problems: Diagnostic[]): boolean {
  const n = leaves(r.shape);
  if (n <= MAX_LEAVES) return false;
  problems.push({ severity: 'error', span: r.span, message: `"${shownName(name)}" would be a record with ${n} numeric fields in all, nested ones included (limit ${MAX_LEAVES}); read only the fields you need` });
  return true;
}

/** Reports an array type nested deeper than MAX_ARRAY_DEPTH (milestone 4c). */
export function tooDeep(t: ArrayType, span: Span, problems: Diagnostic[]): boolean {
  const depth = arrayDepth(t);
  if (depth <= MAX_ARRAY_DEPTH) return false;
  problems.push({ severity: 'error', span, message: `arrays nest at most ${MAX_ARRAY_DEPTH} deep; this one nests ${depth}` });
  return true;
}

/** How many nodes `exprs` have, counting shared subtrees each time; stops past `limit`. */
export function countNodes(exprs: readonly Expr[], limit = MAX_RESOLVED_NODES): number {
  let n = 0;
  const stack: Expr[] = [];
  for (const e of exprs) stack.push(e);
  while (stack.length && n <= limit) {
    const e = stack.pop()!;
    n++;
    switch (e.kind) {
      case 'neg': case 'not': stack.push(e.arg); break;
      case 'bin': case 'coalesce': stack.push(e.left, e.right); break;
      // Pushed one at a time: spreading a very long list into push() can overflow the call stack.
      case 'if': case 'call': for (const a of e.args) stack.push(a); break;
      case 'block': for (const d of e.defs) stack.push(d.expr); stack.push(e.result); break;
      case 'record': for (const f of e.fields) stack.push(f.expr); break;
      case 'field': stack.push(e.of); break;
      case 'with': stack.push(e.base, e.rec); break;
      default: break;
    }
  }
  return n;
}
