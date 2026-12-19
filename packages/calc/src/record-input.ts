import { isArrayType, isArrays, isRows } from './records.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, MAX_HOST_ITEMS, type FieldType, type InputArray, type InputRecord, type InputValue } from './types.js';

/** Array slots in an already validated value. Nested arrays count even inside a record. */
export function inputMembers(value: InputValue): number {
  if (typeof value === 'number') return 0;
  let count = Array.isArray(value) ? value.length : 0;
  for (const child of Array.isArray(value) ? value : Object.values(value)) count += inputMembers(child);
  return count;
}

/** Copy only the declared shape. Never call getters or host methods. Bound expansion of shared values. */
export function checkedValue(name: string, type: FieldType, value: unknown): InputValue | string {
  let nodes = 0, members = 0;
  const visit = (path: string, expected: FieldType, v: unknown): InputValue | string => {
    if (++nodes > MAX_HOST_ITEMS) return `"${name}" exceeds the input size limit of ${MAX_HOST_ITEMS}`;
    if (expected === 'string' || expected === 'strings') return 'string inputs are not supported';
    if (expected === 'number') return typeof v === 'number' && Number.isFinite(v) ? v : `"${path}" takes a finite number`;
    if (isArrayType(expected)) {
      if (!Array.isArray(v)) return `"${path}" takes an array`;
      const length: unknown = v.length;
      if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > MAX_ARRAY_INPUT_LENGTH)
        return `"${path}" takes at most ${MAX_ARRAY_INPUT_LENGTH} values`;
      if ((members += length) > MAX_ARRAY_INPUT_TOTAL) return `array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`;
      const element = isRows(expected) ? expected.rows : isArrays(expected) ? expected.of : 'number';
      const out: InputValue[] = [];
      for (let i = 0; i < length; i++) {
        const d = Object.getOwnPropertyDescriptor(v, i);
        if (!d || !('value' in d)) return `missing data element "${path}[${i}]"`;
        const item = visit(`${path}[${i}]`, element, d.value);
        if (typeof item === 'string') return item;
        out.push(item === 0 ? 0 : item);
      }
      return Object.freeze(out) as InputArray;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return `"${path}" takes a record`;
    // Match hostValue's accounting so every accepted array can be read back in full.
    if ((nodes += expected.size) > MAX_HOST_ITEMS) return `"${name}" exceeds the input size limit of ${MAX_HOST_ITEMS}`;
    const entries: [string, InputValue][] = [];
    for (const [field, fieldType] of expected) {
      const d = Object.getOwnPropertyDescriptor(v, field);
      if (!d || !('value' in d)) return `missing data field "${path}.${field}"`;
      const item = visit(`${path}.${field}`, fieldType, d.value);
      if (typeof item === 'string') return item;
      entries.push([field, item]);
    }
    if (Reflect.ownKeys(v).length !== expected.size) return `"${path}" has unexpected fields`;
    return Object.freeze(Object.fromEntries(entries));
  };
  // Proxies can throw even from descriptor and array checks.
  try { return visit(name, type, value); } catch { return `invalid value for "${name}"`; }
}

/** Compare canonical copies of two values that already have the same fixed schema. */
export function sameInput(a: InputValue, b: InputValue): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' || typeof b === 'number') return false;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => sameInput(item, b[i]!));
  for (const [key, item] of Object.entries(a)) if (!sameInput(item, (b as InputRecord)[key]!)) return false;
  return true;
}

/** Each leaf has a dotted read name. Only the enclosing record is a writable input. */
export function writeFields(name: string, value: InputRecord, fields: Map<string, number>, arrays: Map<string, InputArray>, dirty?: Set<string>): void {
  for (const [key, item] of Object.entries(value)) {
    const path = `${name}.${key}`;
    if (typeof item === 'number') {
      if (Object.is(fields.get(path), item)) continue;
      fields.set(path, item);
    } else if (Array.isArray(item)) {
      const previous = arrays.get(path);
      if (previous && sameInput(previous, item)) continue;
      arrays.set(path, item);
    } else {
      writeFields(path, item as InputRecord, fields, arrays, dirty);
      continue;
    }
    dirty?.add(path);
  }
}
