import { authored } from './internal-names.js';
import { placeholder, typeName, type Resolved, type ResolvedRecord } from './resolved.js';
import { isArrays } from './shapes.js';
import { arrayTypeName, fieldList } from './type-names.js';
import type { ArrayType, Diagnostic, Expr, Shape } from './types.js';

/** A resolved value where the language needs a number. */

/** The numeric expression of `r`, or a placeholder after reporting why it isn't a number. `message` replaces the usual one. */
export function asNumber(r: Resolved, problems: Diagnostic[], message?: string): Expr {
  if (r.t === 'number' || r.t === 'unknown') return r.expr;
  const span = r.t === 'record' ? r.span : r.expr.span;
  problems.push({ severity: 'error', span, message: message ?? notNumber(r) });
  return placeholder(span);
}

function notNumber(r: Resolved): string {
  if (r.t === 'record') return recordAsNumber(r);
  if (r.t === 'array' && !r.strings) return arrayAsNumber(r.expr, r.rows, r.of);
  return `a number is needed here; this is ${typeName(r)}`;
}

function recordAsNumber(r: ResolvedRecord): string {
  const first = r.shape.keys().next().value as string;
  return r.label
    ? `"${r.label}" is a record { ${fieldList(r.shape)} }; use a field, such as ${r.label}.${first}`
    : `this is a record { ${fieldList(r.shape)} }; use one of its fields, such as .${first}`;
}

/** Where an array can't go (#376), say what can be done instead; for records, name a column (#507). */
function arrayAsNumber(e: Expr, rows?: Shape, of?: ArrayType): string {
  const name = e.kind === 'ref' || e.kind === 'arrayRef' ? authored(e.name) : undefined;
  const what = name ? `"${name}"` : 'this', arg = name ?? '…';
  if (of) return `${what} is ${arrayTypeName({ of })}; use len(${arg}), or reduce each element, such as sum(for row in ${arg} do ${isArrays(of) ? 'len(row)' : 'sum(row)'})`;
  if (rows) return `${what} is an array of records { ${fieldList(rows)} }; use len(${arg}), or a column, such as sum(for r in ${arg} do r.${rows.keys().next().value as string})`;
  return `${what} is an array; use sum(${arg}), len(${arg}), mean(${arg}), min(${arg}) or max(${arg}) to get a number from it`;
}
