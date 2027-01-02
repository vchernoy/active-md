import type { Budget, Cost, Mark } from './budget.js';
import type { DocumentArrayStore } from './document-array-store.js';
import type { Expr } from './types.js';
import { isArray, type ArrayValue, type RecordValue, type Value } from './values.js';

/** A document array that is being evaluated, measured from its start. */
export type ArrayBuild = {
  readonly array: Expr;
  readonly mark: Mark;
  /** The document arrays that it has read and the shared folds that it has run: its cost covers them. */
  readonly reads: Set<object>;
  /** What it read that was paid for before it, or that failed. With any, what it took is not what it takes on its own. */
  readonly outside: Set<object>;
  /** The values of those `reads` that the store has no cost for: folds, and arrays with something `outside` them. */
  readonly parts: Map<object, Value>;
};

/**
 * One pass's use of a session's store of document arrays (#481). An array is taken from the store only where the pass
 * ends up with the steps that evaluating it would have left, and where the nesting it needs fits. The arrays that it
 * reads and the shared folds that it runs (#482) are free from then on, wherever they are read, as they are once a pass
 * has evaluated them (#894, #925). So the limits on steps and on nesting stop a pass with the store where they stop one
 * without. An array is known by its expression, a fold by the key that its readers share.
 */
export class ArrayReuse {
  /** The arrays and the folds that the pass has evaluated, or paid for as parts of an array from the store. */
  private readonly paid = new Set<object>();
  /** The arrays being evaluated, each read by the one before. */
  private builds?: ArrayBuild[];

  constructor(private readonly store: DocumentArrayStore) {}

  /** The pass reads an array or a fold that it has paid for, so this costs it nothing more. */
  again(key: object): void {
    const build = this.builds?.at(-1);
    if (build && !build.reads.has(key)) build.outside.add(key);
  }

  /**
   * The value of an array or a fold that an array from the store has paid for, its nesting included: if the pass had
   * evaluated that array, it would have the value by now.
   */
  free(key: object): Value | undefined {
    if (!this.paid.has(key)) return undefined;
    this.again(key);
    return this.store.value(key);
  }

  /** The array's value from the store, paid for; undefined when the pass has to evaluate it. */
  take(array: Expr, budget: Budget): Value | undefined {
    const free = this.free(array);
    if (free !== undefined) return free;
    const entry = this.store.get(array);
    // Its cost covers what it reads. With a part of that paid for already, it would be charged twice.
    if (!entry || entry.deps.some(d => this.paid.has(d)) || !budget.fits(entry)) return undefined;
    budget.charge(entry);
    this.pay(array, entry.deps);
    return entry.value;
  }

  /** The pass has run a fold, for all that read it. */
  ran(key: object, state: Value): void {
    this.pay(key);
    this.builds?.at(-1)?.parts.set(key, state);
  }

  /** The array is about to be evaluated. `finish` or `fail` ends it. */
  start(array: Expr, budget: Budget): ArrayBuild {
    const build: ArrayBuild = { array, mark: budget.mark(), reads: new Set(), outside: new Set(), parts: new Map() };
    (this.builds ??= []).push(build);
    return build;
  }

  fail(build: ArrayBuild, budget: Budget): void {
    this.builds?.pop();
    budget.since(build.mark);
    this.builds?.at(-1)?.outside.add(build.array);
  }

  /** The array has its value: the store keeps it if its cost is known in full and there is room. */
  finish(build: ArrayBuild, value: Value, budget: Budget): void {
    this.builds?.pop();
    const cost = budget.since(build.mark);
    const { array, reads, outside, parts } = build, outer = this.builds?.at(-1);
    if (outer && outside.size) {
      for (const key of outside) if (!outer.reads.has(key)) outer.outside.add(key);
      for (const [key, part] of parts) outer.parts.set(key, part);
      outer.parts.set(array, value);
    }
    this.pay(array, reads);
    if (!outside.size) this.keep(build, value, cost);
  }

  /** What was read is paid for, by the array that reads it too. */
  private pay(key: object, deps: Iterable<object> = []): void {
    const reads = this.builds?.at(-1)?.reads;
    for (const read of [key, ...deps]) {
      this.paid.add(read);
      reads?.add(read);
    }
  }

  /** Adds the array to the store if there is room for it and its parts: a pass that takes it can read them for nothing. */
  private keep({ array, reads, parts }: ArrayBuild, value: Value, cost: Cost): void {
    const { store } = this, deps = [...reads];
    if (store.get(array) || !deps.every(d => store.has(d) || parts.has(d))) return;
    const size = plainSize(value, store.remaining(), store.remainingBytes());
    if (size && [...parts].every(([key, part]) => this.keepPart(key, part))) store.set(array, { value, ...cost, deps, ...size });
  }

  private keepPart(key: object, value: Value): boolean {
    const { store } = this;
    if (store.has(key)) return true;
    const size = plainSize(value, store.remaining(), store.remainingBytes());
    return !!size && store.setPart(key, { value, ...size });
  }
}

/**
 * Counts unique elements and string bytes (UTF-16 * 2) in a plain value's DAG iteratively; returns undefined if either
 * limit is exceeded (#481). An array with records isn't plain, as their fields may not be evaluated yet. In the state of
 * a fold, a record itself, they all are: each counts as an element.
 */
export function plainSize(v: Value, maxElements: number, maxBytes: number): { elements: number; bytes: number } | undefined {
  if (typeof v !== 'object') return undefined;
  const state = !isArray(v);
  let elements = 0;
  let bytes = 0;
  const seen = new Set<Value>([v]);
  const pending: (ArrayValue | RecordValue)[] = [v];
  while (pending.length) {
    const cur = pending.pop()!;
    const parts = isArray(cur) ? cur.items : cur.names().map(name => cur.cell(name)!.value!);
    elements += parts.length;
    if (elements > maxElements) return undefined;
    for (const item of parts) {
      if (typeof item === 'string') {
        bytes += item.length * 2;
        if (bytes > maxBytes) return undefined;
      } else if (typeof item === 'object') {
        if (!state && !isArray(item)) return undefined;
        if (!seen.has(item)) {
          seen.add(item);
          pending.push(item);
        }
      }
    }
  }
  return { elements, bytes };
}
