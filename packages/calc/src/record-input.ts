import { isArrayType, isArrays, isRows } from './records.js';
import { MAX_ARRAY_INPUT_LENGTH, MAX_ARRAY_INPUT_TOTAL, MAX_HOST_ITEMS, MAX_STRING_BYTES, MAX_STRING_RESULT_BYTES, utf8Bytes, type FieldType, type InputArray, type InputRecord, type InputValue } from './types.js';

export function validText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_STRING_BYTES &&
    !/[\uD800-\uDFFF]/u.test(value) && utf8Bytes(value) <= MAX_STRING_BYTES;
}

/** Array slots in an already validated value. Nested arrays count even inside a record. */
export function inputMembers(value: InputValue): number {
  if (typeof value !== 'object') return 0;
  let count = Array.isArray(value) ? value.length : 0;
  for (const child of Array.isArray(value) ? value : Object.values(value)) count += inputMembers(child);
  return count;
}

/** Copy only the declared shape. Never call getters or host methods. Bound expansion of shared values. */
export function checkedValue(name: string, type: FieldType, value: unknown): InputValue | string {
  let nodes = 0, members = 0, bytes = 0;
  // A valid leaf may itself be a string. Keep failure out of the value channel.
  let problem: string | undefined;
  const reject = (message: string): never => { problem = message; throw new Error(); };
  const visit = (path: string, expected: FieldType, v: unknown): InputValue => {
    if (++nodes > MAX_HOST_ITEMS) return reject(`"${name}" exceeds the input size limit of ${MAX_HOST_ITEMS}`);
    if (expected === 'string') {
      if (!validText(v) || (bytes += utf8Bytes(v)) > MAX_STRING_RESULT_BYTES)
        return reject(`"${path}" needs valid bounded text`);
      return v;
    }
    if (expected === 'number') return typeof v === 'number' && Number.isFinite(v) ? v : reject(`"${path}" takes a finite number`);
    if (isArrayType(expected)) {
      if (!Array.isArray(v)) return reject(`"${path}" takes an array`);
      const length: unknown = v.length;
      if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || length > MAX_ARRAY_INPUT_LENGTH)
        return reject(`"${path}" takes at most ${MAX_ARRAY_INPUT_LENGTH} values`);
      if ((members += length) > MAX_ARRAY_INPUT_TOTAL) return reject(`array inputs can hold at most ${MAX_ARRAY_INPUT_TOTAL} values in one document`);
      const element = isRows(expected) ? expected.rows : isArrays(expected) ? expected.of : expected === 'strings' ? 'string' : 'number';
      const out: InputValue[] = [];
      for (let i = 0; i < length; i++) {
        const d = Object.getOwnPropertyDescriptor(v, i);
        if (!d || !('value' in d)) return reject(`missing data element "${path}[${i}]"`);
        const item = visit(`${path}[${i}]`, element, d.value);
        out.push(item === 0 ? 0 : item);
      }
      return Object.freeze(out) as InputArray;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return reject(`"${path}" takes a record`);
    // Match hostValue's accounting so every accepted array can be read back in full.
    if ((nodes += expected.size) > MAX_HOST_ITEMS) return reject(`"${name}" exceeds the input size limit of ${MAX_HOST_ITEMS}`);
    const entries: [string, InputValue][] = [];
    for (const [field, fieldType] of expected) {
      const d = Object.getOwnPropertyDescriptor(v, field);
      if (!d || !('value' in d)) return reject(`missing data field "${path}.${field}"`);
      const item = visit(`${path}.${field}`, fieldType, d.value);
      entries.push([field, item]);
    }
    if (Reflect.ownKeys(v).length !== expected.size) return reject(`"${path}" has unexpected fields`);
    return Object.freeze(Object.fromEntries(entries));
  };
  // Proxies can throw even from descriptor and array checks.
  try { return visit(name, type, value); }
  catch { return problem ?? `invalid value for "${name}"`; }
}

/** Compare canonical copies of two values that already have the same fixed schema. */
export function sameInput(a: InputValue, b: InputValue): boolean {
  if (a === b) return true; // Calc equality treats signed zeros as equal.
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => sameInput(item, b[i]!));
  for (const [key, item] of Object.entries(a)) if (!sameInput(item, (b as InputRecord)[key]!)) return false;
  return true;
}

/**
 * A text that two values of one schema share exactly when `sameInput` holds, to look for duplicates in a set. Fields
 * are sorted, since a record's order doesn't count; JSON writes -0 as 0 and quotes a string, unlike a number.
 */
export function inputKey(value: InputValue): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inputKey).join()}]`;
  const record = value as InputRecord;
  return `{${Object.keys(record).sort().map(field => `${JSON.stringify(field)}:${inputKey(record[field]!)}`).join()}}`;
}

/** Each leaf has a dotted read name. Only the enclosing record is a writable input. */
export function writeFields(name: string, value: InputRecord, fields: Map<string, number | string>, arrays: Map<string, InputArray>, dirty?: Set<string>): void {
  for (const [key, item] of Object.entries(value)) {
    const path = `${name}.${key}`;
    if (typeof item !== 'object') {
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
