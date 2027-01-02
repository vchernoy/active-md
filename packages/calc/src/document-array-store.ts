import type { Cost } from './budget.js';
import type { Expr } from './types.js';
import type { Value } from './values.js';

/** A value that the store keeps, and its size. */
type Stored = { readonly value: Value; readonly elements: number; readonly bytes: number };
/** A plain document array as a pass evaluated it, with exactly what it took (#481). */
export type DocumentArrayEntry = Stored & Cost & {
  /** The document arrays that it reads and the shared folds that it runs, those of the arrays that it reads included. */
  readonly deps: readonly object[];
};

/** Default cap on elements held in one session's cross-cell document array store (#481). */
export const MAX_STORED_ARRAY_ELEMENTS = 50_000;
/** Default cap on string bytes (2 bytes per UTF-16 code unit) held in one session's array store (#481). */
export const MAX_STORED_ARRAY_BYTES = 1_000_000;

/**
 * Session-level store for computed document arrays shared across settled read evaluations (#481). An array is kept by its
 * expression, not by its name: the one as written and the simplified one don't cost the same, nor nest as deep (#925).
 */
export class DocumentArrayStore {
  private readonly arrays = new Map<Expr, DocumentArrayEntry>();
  /** What these arrays read that isn't kept with a cost of its own: shared folds, by their keys (#482), and other arrays. */
  private readonly parts = new Map<object, Stored>();
  private elements = 0;
  private bytes = 0;

  constructor(
    private readonly maxElements = MAX_STORED_ARRAY_ELEMENTS,
    private readonly maxBytes = MAX_STORED_ARRAY_BYTES,
  ) {}

  get(array: Expr): DocumentArrayEntry | undefined { return this.arrays.get(array); }
  value(key: object): Value | undefined { return (this.parts.get(key) ?? this.arrays.get(key as Expr))?.value; }
  has(key: object): boolean { return this.value(key) !== undefined; }
  remaining(): number { return this.maxElements - this.elements; }
  remainingBytes(): number { return this.maxBytes - this.bytes; }

  set(array: Expr, entry: DocumentArrayEntry): boolean { return this.add(this.arrays, array, entry); }
  setPart(key: object, part: Stored): boolean { return this.add(this.parts, key, part); }

  private add<K, V extends Stored>(to: Map<K, V>, key: K, entry: V): boolean {
    if (to.has(key)) return true;
    if (this.elements + entry.elements > this.maxElements) return false;
    if (this.bytes + entry.bytes > this.maxBytes) return false;
    to.set(key, entry);
    this.elements += entry.elements;
    this.bytes += entry.bytes;
    return true;
  }

  clear(): void {
    this.arrays.clear();
    this.parts.clear();
    this.elements = 0;
    this.bytes = 0;
  }
}
