import type { Cost } from './budget.js';
import type { Expr } from './types.js';
import type { Value } from './values.js';

/** A plain document array as a pass evaluated it, with exactly what it took (#481). */
export type DocumentArrayEntry = Cost & {
  readonly value: Value;
  /** The exact expression whose evaluation produced `value`, so simplified and source views never mix (#925). */
  readonly expr?: Expr;
  /** The document arrays that it reads, those that they read included. */
  readonly deps: readonly string[];
  readonly elements: number;
  readonly bytes: number;
};

/** Default cap on elements held in one session's cross-cell document array store (#481). */
export const MAX_STORED_ARRAY_ELEMENTS = 50_000;
/** Default cap on string bytes (2 bytes per UTF-16 code unit) held in one session's array store (#481). */
export const MAX_STORED_ARRAY_BYTES = 1_000_000;

/** Session-level store for computed document arrays shared across settled read evaluations (#481). */
export class DocumentArrayStore {
  private readonly entries = new Map<string, DocumentArrayEntry>();
  private elements = 0;
  private bytes = 0;

  constructor(
    private readonly maxElements = MAX_STORED_ARRAY_ELEMENTS,
    private readonly maxBytes = MAX_STORED_ARRAY_BYTES,
  ) {}

  get(name: string): DocumentArrayEntry | undefined { return this.entries.get(name); }
  has(name: string): boolean { return this.entries.has(name); }
  matches(name: string, expr?: Expr): boolean { const entry = this.entries.get(name); return !!entry && entry.expr === expr; }
  remaining(): number { return this.maxElements - this.elements; }
  remainingBytes(): number { return this.maxBytes - this.bytes; }

  set(name: string, entry: DocumentArrayEntry): boolean {
    if (this.entries.has(name)) return true;
    if (this.elements + entry.elements > this.maxElements) return false;
    if (this.bytes + entry.bytes > this.maxBytes) return false;
    this.entries.set(name, entry);
    this.elements += entry.elements;
    this.bytes += entry.bytes;
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.elements = 0;
    this.bytes = 0;
  }
}
