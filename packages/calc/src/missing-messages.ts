import { authored, calleeName } from './internal-names.js';
import type { Missing } from './missing-values.js';
import type { Expr, ExprOf } from './types.js';

/** What messages about missing numbers call the code that they are about. */

/** A message quotes this much of a name: problems are remembered per call, so their text must stay small. */
export const clip = (name: string): string => (name.length > 80 ? `${name.slice(0, 79)}…` : name);

/** A name, or fields and elements read from one, as text. */
export function nameOf(e: Expr): string | undefined {
  if (e.kind === 'ref' || e.kind === 'arrayRef') return authored(e.name);
  if (e.kind === 'record') {
    // A record read by its name is a record of its fields' names, all written where the name was.
    const { name, expr } = e.fields[0]!;
    const field = expr.span === e.span ? nameOf(expr) : undefined;
    return field?.endsWith(`.${name}`) ? field.slice(0, -name.length - 1) : undefined;
  }
  if (e.kind !== 'field' && e.kind !== 'index') return undefined;
  const of = nameOf(e.of);
  return of && (e.kind === 'field' ? `${of}.${e.name}` : `${of}[…]`);
}

/** The function of a call as it was written: an instance of a module by its own name. */
export const callName = (e: ExprOf<'call'>): string =>
  (!e.authored && e.qualifier && !e.fn.startsWith(`${e.qualifier}.`) ? e.qualifier : calleeName(e));

/** The first place in a value that can be missing: `''` for itself, `.a`, `[…].b`. */
export function firstPath(v: Missing): string {
  if (v.k === 'arr') return `[…]${firstPath(v.of)}`;
  if (v.k !== 'rec') return '';
  const [name, field] = v.fields.entries().next().value!;
  return `.${name}${firstPath(field)}`;
}
