import type { UserFunction } from './types.js';

/** Results of one kind. While a layer is there, they are read through it, and new ones go into it. */
class Table<K, V> {
  private readonly kept = new Map<K, V>();
  private layer: Map<K, V> | undefined;
  get(key: K): V | undefined { return this.layer?.get(key) ?? this.kept.get(key); }
  set(key: K, value: V): void { (this.layer ?? this.kept).set(key, value); }
  /** Starts a layer; returns what ends it. */
  begin(): () => void {
    const outer = this.layer;
    this.layer = new Map();
    return () => { this.layer = outer; };
  }
  clear(): void { this.kept.clear(); }
}
/** A table as the part of the analysis that fills it sees it. How long its results stay isn't its business. */
export type Results<K, V> = Pick<Table<K, V>, 'get' | 'set'>;

/**
 * The results that the analysis of missing numbers reuses, in tables, and how long they stay. What a document's own
 * analysis finds is kept; what one host expression finds goes into a layer of its own, dropped with it. So the memory
 * is bounded by the steps of the document and of one expression, and an expression's answer never depends on what was
 * compiled before it.
 */
export class Kept {
  private readonly tables: Pick<Table<unknown, unknown>, 'begin' | 'clear'>[] = [];
  private readonly numbers = this.table<UserFunction | string, number>();
  private nextNumber = 0;

  /** A new table. */
  table<K, V>(): Results<K, V> {
    const table = new Table<K, V>();
    this.tables.push(table);
    return table;
  }

  /** A short name for a function or a field in the keys of the tables. It is never given again, not even after its layer. */
  numberOf(x: UserFunction | string): number {
    let n = this.numbers.get(x);
    if (n === undefined) this.numbers.set(x, n = this.nextNumber++);
    return n;
  }

  /** Runs `run`, and drops what it put into the tables. It still finds what was there. */
  apart<T>(run: () => T): T {
    const ends: (() => void)[] = [];
    try {
      for (const table of this.tables) ends.push(table.begin());
      return run();
    } finally { for (const end of ends) end(); }
  }

  /** Drops everything. */
  clear(): void { for (const table of this.tables) table.clear(); }
}
