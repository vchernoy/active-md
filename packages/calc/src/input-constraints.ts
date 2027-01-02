import { isArrayType } from './records.js';
import type { Expr, FieldType, InputRecord, InputValue, Range } from './types.js';

/**
 * The constraint supplies a complete element type even when the initial array is empty.
 * `values` (#578): the only values the leaf takes, in written order. A number's `range` is then their
 * smallest and largest value, as for a domain of the whole input (#566).
 */
export type InputConstraint =
  | { kind: 'string'; size: Range; values?: ReadonlySet<string> }
  | { kind: 'number'; range?: Range; values?: ReadonlySet<number> }
  | { kind: 'array'; size: Range; element: InputConstraint }
  | { kind: 'record'; fields: ReadonlyMap<string, InputConstraint> };

/** A leaf written as a list of values (#578), before its values are known. `of`: their type, once it is resolved. */
export type ListConstraint = { kind: 'list'; expr: Expr; of?: 'string' | 'number' };
/** A constraint as parsed. */
export type WrittenConstraint = Extract<InputConstraint, { kind: 'string' | 'number' }> | ListConstraint
  | { kind: 'array'; size: Range; element: WrittenConstraint }
  | { kind: 'record'; fields: ReadonlyMap<string, WrittenConstraint> };

/** Replace each list of a constraint, in written order. `path` names its leaf from `name`, with `[]` for an element. */
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => InputConstraint): InputConstraint;
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => WrittenConstraint): WrittenConstraint;
export function replaceLists(name: string, c: WrittenConstraint, replace: (list: ListConstraint, path: string) => WrittenConstraint): WrittenConstraint {
  if (c.kind === 'list') return replace(c, name);
  if (c.kind === 'array') return { ...c, element: replaceLists(`${name}[]`, c.element, replace) };
  if (c.kind === 'record') return { ...c, fields: new Map([...c.fields].map(([field, child]) => [field, replaceLists(`${name}.${field}`, child, replace)])) };
  return c;
}

/** The type of the values. A list is part of the input, not of the type: its leaf is a plain string or number. */
export function constraintType(c: WrittenConstraint): FieldType {
  if (c.kind === 'list') return c.of ?? 'number';
  if (c.kind === 'number' || c.kind === 'string') return c.kind;
  if (c.kind === 'record') return new Map([...c.fields].map(([field, child]) => [field, constraintType(child)]));
  const item = constraintType(c.element);
  return item === 'string' ? 'strings' : item === 'number' ? 'array' : isArrayType(item) ? { of: item } : { rows: item };
}

/**
 * A finite domain (#566) as text for messages: `[10, 15, 20]`, or its first ten values and how many
 * more, so a message stays short.
 */
export function formatDomain(domain: readonly number[]): string {
  return domain.length <= 10 ? `[${domain.join(', ')}]` : `[${domain.slice(0, 10).join(', ')}, … ${domain.length - 10} more]`;
}

/** Apply refinements to a shape-checked, privately owned value. Report the offending path for default diagnostics. */
export function checkConstraint(name: string, value: InputValue, c: InputConstraint, onError?: (path: string) => void): string | undefined {
  const fail = (why: string) => { onError?.(name); return `"${name}" ${why}`; };
  if (c.kind === 'string') {
    if (typeof value !== 'string') return fail('takes a string');
    if (c.values) return c.values.has(value) ? undefined : fail('is outside its string domain');
    const n = [...value].length;
    if (n < c.size.min || n > c.size.max) return fail(`has string length ${n}, expected ${c.size.min}..${c.size.max}`);
  } else if (c.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fail('takes a finite number');
    // The range is only the hull of a list. -0 is 0, as in a Set.
    if (c.values) return c.values.has(value) ? undefined : fail(`takes one of ${formatDomain([...c.values])}`);
    if (c.range && (value < c.range.min || value > c.range.max)) {
      const { min, max } = c.range;
      return fail(`is outside ${min === -Infinity ? '' : min}..${max === Infinity ? '' : max}`);
    }
  } else if (c.kind === 'array') {
    if (!Array.isArray(value)) return fail('takes an array');
    const { min, max } = c.size;
    if (value.length < min || value.length > max)
      return fail(`has length ${value.length}, expected ${min === max ? min : min + '..' + max}`);
    for (let i = 0; i < value.length; i++) {
      const problem = checkConstraint(`${name}[${i}]`, value[i], c.element, onError);
      if (problem) return problem;
    }
  } else {
    if (typeof value !== 'object' || Array.isArray(value)) return fail('takes a record');
    for (const [field, child] of c.fields) {
      const problem = checkConstraint(`${name}.${field}`, (value as InputRecord)[field]!, child, onError);
      if (problem) return problem;
    }
  }
  return undefined;
}
