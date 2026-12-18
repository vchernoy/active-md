import type { InputRecord, Shape } from './types.js';

/** Build a deeply immutable default in the same declaration order as fieldsOf. */
export function recordDefault(shape: Shape, next: () => number): InputRecord {
  return Object.freeze(Object.fromEntries([...shape].map(([field, type]) =>
    [field, type instanceof Map ? recordDefault(type, next) : next()])));
}

/** Only own data fields of the declared shape. Don't call host getters or retain host objects. */
export function checkedRecord(name: string, shape: Shape, value: unknown): InputRecord | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return `"${name}" takes a record`;
  const entries: [string, number | InputRecord][] = [];
  for (const [field, type] of shape) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    const path = `${name}.${field}`;
    if (!descriptor || !('value' in descriptor)) return `missing data field "${path}"`;
    if (type instanceof Map) {
      const nested = checkedRecord(path, type, descriptor.value);
      if (typeof nested === 'string') return nested;
      entries.push([field, nested]);
    } else {
      if (!Number.isFinite(descriptor.value)) return `"${path}" takes a finite number`;
      entries.push([field, descriptor.value as number]);
    }
  }
  if (Reflect.ownKeys(value).length !== shape.size) return `"${name}" has unexpected fields`;
  return Object.freeze(Object.fromEntries(entries));
}

/** Only validated records reach this step. Each leaf has a private definition for incremental reads. */
export function writeFields(name: string, value: InputRecord, fields: Map<string, number>, dirty?: Set<string>): void {
  for (const [key, item] of Object.entries(value)) {
    const path = `${name}.${key}`;
    if (typeof item !== 'number') writeFields(path, item, fields, dirty);
    else if (!Object.is(fields.get(path), item)) {
      fields.set(path, item);
      dirty?.add(path);
    }
  }
}
