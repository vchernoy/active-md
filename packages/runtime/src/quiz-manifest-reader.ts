import { DEFAULT_LIMITS } from '@vchernoy/calc';

/** Why a manifest is refused. */
export type ManifestProblem = 'malformed' | 'version' | 'too-large';
export class ManifestFailure extends Error { constructor(readonly reason: ManifestProblem) { super(reason); } }

/** Gives up on the whole manifest: nothing of an invalid one is used. */
export function fail(reason: ManifestProblem): never { throw new ManifestFailure(reason); }

/*
 * Each function below checks one value of untrusted data. The data can be a proxy or have getters, which may answer
 * differently the next time. So they read nothing twice, and they call no method of the data, such as its `map`.
 */

export function readRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('malformed');
  return raw as Record<string, unknown>;
}

/** An array with a checked length. Its entries are still to be read, so that a caller can refuse their number first. */
export type UntrustedList = { readonly length: number; map<T>(read: (entry: unknown) => T): T[] };

export function readList(raw: unknown, max = DEFAULT_LIMITS.maxDefinitions): UntrustedList {
  if (!Array.isArray(raw)) return fail('malformed');
  const length: unknown = raw.length;
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) return fail('malformed');
  if (length > max) return fail('too-large');
  return { length, map<T>(read: (entry: unknown) => T): T[] {
    const copied: T[] = [];
    for (let index = 0; index < length; index++) {
      // A hole, also one that a getter of an earlier entry made.
      if (!Object.hasOwn(raw, index)) return fail('malformed');
      copied.push(read(raw[index]));
    }
    return copied;
  } };
}

export const readBoolean = (raw: unknown): boolean => typeof raw === 'boolean' ? raw : fail('malformed');

export function readNonnegative(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return fail('malformed');
  return raw;
}

/** A line or a column: they count from 1. */
export function readPlace(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return fail('malformed');
  return raw;
}
