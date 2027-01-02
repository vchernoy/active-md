import { MAX_ARRAY_LENGTH } from './builtins.js';
import { MAX_FIELDS } from './record-limits.js';

/**
 * Plain JSON data that a host gives, read without running its code: no getters and no toJSON. A Proxy still sees each
 * read and can throw or change its answer, so every function reads a property once and the caller keeps what it gets.
 */

/** Why a module of a host is refused, in words for its author. Any other error comes from reading the host's objects. */
export class InvalidModule extends Error {}

/** The value of an own enumerable data property. */
export function ownValue(obj: object, key: string | number): unknown {
  const d = Object.getOwnPropertyDescriptor(obj, key);
  if (!d?.enumerable || !('value' in d)) throw new InvalidModule('expected an own data property');
  return d.value;
}

/** Every own key of a plain record, also those that `ownValue` or the rules for names refuse later. */
export function recordKeys(obj: object): readonly (string | symbol)[] {
  const proto = Object.getPrototypeOf(obj);
  if (proto !== null && proto !== Object.prototype) throw new InvalidModule('expected a plain record');
  const keys = Reflect.ownKeys(obj);
  if (!keys.length || keys.length > MAX_FIELDS) throw new InvalidModule(`expected 1 to ${MAX_FIELDS} record fields`);
  return keys;
}

/** The length of an array without holes and without other properties. The keys of one that is too long are not read. */
export function denseLength(array: readonly unknown[]): number {
  const length = array.length;
  if (!length || length > MAX_ARRAY_LENGTH || Reflect.ownKeys(array).length !== length + 1)
    throw new InvalidModule(`expected a dense array with 1 to ${MAX_ARRAY_LENGTH} elements`);
  return length;
}
