import type { InputConstraint } from './input-constraints.js';
import type { Deps } from './length-deps.js';
import { known, num, str, type Lazy, type Value } from './length-values.js';
import type { ArrayInputDeclaration, World } from './length-world.js';
import { MAX_ARRAY_INPUT_LENGTH } from './types.js';

/** What the length analysis knows of an input, over every value that its declaration accepts. */

/** An input's number or text. */
export function inputValue(name: string, { range, text }: NonNullable<ReturnType<World['input']>>): Value {
  if (text) return str(true);
  const bounded = range && Number.isFinite(range.min) && Number.isFinite(range.max);
  return num(bounded ? range.min : -Infinity, bounded ? range.max : Infinity, { exact: !!bounded, deps: new Set([name]), safe: true });
}

/** An array input. Without a declared size it has from 0 to MAX_ARRAY_INPUT_LENGTH members. */
export function arrayInputValue(name: string, { range, constraint }: ArrayInputDeclaration): Value {
  const deps = new Set([name]);
  if (constraint) return constrained(constraint, deps);
  return { k: 'arr', len: { min: 0, max: MAX_ARRAY_INPUT_LENGTH, exact: false, deps, loose: true },
    elem: num(range?.min ?? -Infinity, range?.max ?? Infinity, { deps, safe: true }), safe: true };
}

/** A declaration bounds every future edit. The default alone never proves a length.
 * Leave reachability conservative because shared document budgets can narrow a domain. */
function constrained(c: InputConstraint, deps: Deps): Value {
  if (c.kind === 'string') return str(true);
  if (c.kind === 'number') return num(c.range?.min ?? -Infinity, c.range?.max ?? Infinity, { deps, safe: true });
  if (c.kind === 'record') {
    const fields = new Map<string, Lazy>();
    for (const [name, field] of c.fields) fields.set(name, known(constrained(field, deps)));
    return { k: 'rec', fields, safe: true };
  }
  const { min, max } = c.size;
  const loose = min === 0 && max === MAX_ARRAY_INPUT_LENGTH;
  return { k: 'arr', safe: true, elem: constrained(c.element, deps),
    len: { min, max, deps, exact: min === max, loose } };
}
