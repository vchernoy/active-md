import type { Budget, Mark } from './budget.js';
import type { DocumentArrayEntry, DocumentArrayStore } from './document-array-store.js';
import type { Expr } from './types.js';
import { isArray, type ArrayValue, type Value } from './values.js';

/** A document array that is being evaluated, measured from its start. */
export type ArrayBuild = {
  readonly name: string;
  readonly expr?: Expr;
  readonly mark: Mark;
  /** The document arrays that it has read and that its cost covers, with their exact expressions. */
  readonly reads: Map<string, Expr | undefined>;
  /** It read an array that was paid for outside it, or that failed: what it took is not what it takes on its own. */
  partial: boolean;
};

/**
 * One pass's use of a session's store of document arrays (#481). An array is taken from the store only where the pass
 * ends up with the steps that evaluating it would have left, and where the nesting it needs fits. The arrays that it
 * reads are free from then on, wherever they are read, as they are once a pass has evaluated them (#894). So the limits
 * on steps and on nesting stop a pass with the store where they stop one without. `done`: the arrays that the
 * pass has a value for.
 */
export class ArrayReuse {
  /** Arrays that are paid for, as parts of those taken from the store. */
  private paid?: Set<string>;
  /** The arrays being evaluated, each read by the one before. */
  private builds?: ArrayBuild[];

  constructor(private readonly store: DocumentArrayStore, private readonly done: ReadonlyMap<string, Value>) {}

  /** The pass reads an array that it has a value for, so this costs it nothing more. */
  again(name: string): void {
    const build = this.builds?.at(-1);
    if (build && !build.reads.has(name)) build.partial = true;
  }

  /** The pass touched a shared record fold kept only in `pass.loops`, not in the session store (#925). */
  shared(): void {
    const build = this.builds?.at(-1);
    if (build) build.partial = true;
  }

  /** The array's value from the store, paid for; undefined when the pass has to evaluate it. */
  take(name: string, budget: Budget, expr?: Expr): Value | undefined {
    const entry = this.store.get(name);
    if (!entry || entry.expr !== expr) return undefined;
    // An array that reads this one has paid for it, its nesting included: the pass would have its value by now.
    if (this.paid?.has(name)) {
      this.again(name);
      return entry.value;
    }
    // Its cost covers the arrays it reads. With one of them paid for already, it would be charged twice.
    if (entry.deps.some(d => this.done.has(d) || this.paid?.has(d)) || !budget.fits(entry)) return undefined;
    budget.charge(entry);
    this.pay(name, entry);
    return entry.value;
  }

  /** The array is about to be evaluated. `finish` or `fail` ends it. */
  start(name: string, budget: Budget, expr?: Expr): ArrayBuild {
    const build: ArrayBuild = { name, ...(expr ? { expr } : {}), mark: budget.mark(), reads: new Map(), partial: false };
    (this.builds ??= []).push(build);
    return build;
  }

  fail(build: ArrayBuild, budget: Budget): void {
    this.builds?.pop();
    budget.since(build.mark);
    const outer = this.builds?.at(-1);
    if (outer) outer.partial = true;
  }

  /** The array has its value: the store keeps it if its cost is known in full and there is room. */
  finish(build: ArrayBuild, value: Value, budget: Budget): void {
    this.builds?.pop();
    const cost = budget.since(build.mark);
    const outer = this.builds?.at(-1);
    if (outer) {
      if (build.partial) outer.partial = true;
      else {
        outer.reads.set(build.name, build.expr);
        for (const [name, depExpr] of build.reads) outer.reads.set(name, depExpr);
      }
    }
    const { store } = this;
    const reads = [...build.reads];
    if (build.partial || store.has(build.name) || !reads.every(([d, depExpr]) => store.matches(d, depExpr))) return;
    const size = plainArraySize(value, store.remaining(), store.remainingBytes());
    if (size) store.set(build.name, { value, ...(build.expr ? { expr: build.expr } : {}), ...cost, deps: reads.map(([d]) => d), ...size });
  }

  private pay(name: string, entry: DocumentArrayEntry): void {
    if (entry.deps.length) {
      this.paid ??= new Set();
      for (const d of entry.deps) this.paid.add(d);
    }
    const build = this.builds?.at(-1);
    if (build) {
      build.reads.set(name, entry.expr);
      for (const d of entry.deps) build.reads.set(d, this.store.get(d)?.expr);
    }
  }
}

/** Counts unique elements and string bytes (UTF-16 * 2) in a plain (record-free) array DAG iteratively; returns undefined if any record is present or either limit is exceeded (#481). */
export function plainArraySize(v: Value, maxElements: number, maxBytes: number): { elements: number; bytes: number } | undefined {
  if (!isArray(v)) return undefined;
  let elements = 0;
  let bytes = 0;
  const seen = new Set<ArrayValue>([v]);
  const pending: ArrayValue[] = [v];
  while (pending.length) {
    const cur = pending.pop()!;
    elements += cur.items.length;
    if (elements > maxElements) return undefined;
    for (const item of cur.items) {
      if (typeof item === 'string') {
        bytes += item.length * 2;
        if (bytes > maxBytes) return undefined;
      } else if (item !== null && typeof item === 'object') {
        if (!isArray(item)) return undefined;
        if (!seen.has(item)) {
          seen.add(item);
          pending.push(item);
        }
      }
    }
  }
  return { elements, bytes };
}
