import type { Budget, Cost, Mark } from './budget.js';
import type { DocumentArrayStore, Price, Read, Shared } from './document-array-store.js';
import type { Evaluation } from './evaluation.js';
import type { Expr } from './types.js';
import type { Value } from './values.js';

/** An array or a fold that is being evaluated, measured from its start. */
export type Build = {
  readonly mark: Mark;
  readonly reads: Map<Shared, Read>;
  /** What the others that it read took inside it. */
  steps: number;
  work: number;
  /** It read a value that the store can't keep, such as an array of records, whose fields take their steps where they are read first. */
  open: boolean;
  /** The one that reads it. */
  readonly outer: Build | undefined;
};

/**
 * One pass's use of a session's store of document arrays (#481). The limits on steps and on nesting stop a pass with the
 * store exactly where they stop one without (#925). For that, an array from the store is charged what evaluating it here
 * would take: its own cost and that of the arrays and the record folds (#482) that it reads, without those that the pass
 * has evaluated or paid for already. These are free from then on, wherever they are read (#894).
 */
export class ArrayReuse {
  /** What the pass has evaluated, or paid for as a part of an array from the store. */
  private readonly paid = new Set<Shared>();
  /** What was paid for last, whose parts aren't in `paid` yet: a cell that reads one array never needs them there. */
  private last: Price | undefined;
  /** What the pass has evaluated and the store can't keep, and all that read it: what these take isn't the same in every pass. */
  private readonly open = new Set<Shared>();
  /** The innermost array or fold in progress. */
  private build: Build | undefined;
  /** Something that is paid for is being evaluated for its value. */
  private prepaid = false;

  constructor(private readonly store: DocumentArrayStore) {}

  /** The pass reads `key`, which its reader has the expression `expr` for. */
  read(key: Shared, expr: Expr, budget: Budget): void {
    const { build } = this;
    if (!build || this.prepaid) return;
    if (!build.reads.has(key)) build.reads.set(key, { key, expr, depth: budget.nesting() - build.mark.depth });
    if (this.open.has(key)) build.open = true;
  }

  /**
   * The value of `key`, paid for now or before; undefined when the pass has to evaluate it. `own`: what gives the value,
   * where that isn't `expr`.
   */
  take(key: Shared, expr: Expr, cx: Evaluation, own = expr): Value | undefined {
    this.read(key, expr, cx.budget);
    const stored = this.store.get(key);
    if (this.prepaid) return stored;
    if (this.allPaid().has(key)) return stored ?? this.again(own, cx);
    return stored !== undefined && this.pay(key, expr, cx.budget) ? stored : undefined;
  }

  /** The pass is about to evaluate something that is read. `finish` or `fail` ends it. */
  start(budget: Budget): Build | undefined {
    return this.prepaid ? undefined : this.build = { mark: budget.mark(), reads: new Map(), steps: 0, work: 0, open: false, outer: this.build };
  }

  fail(build: Build | undefined): void { if (build) this.build = build.outer; }

  /** It has its value. The store keeps an array if there is room, and what either took if that is known in full. */
  finish(build: Build | undefined, key: Shared, expr: Expr, value: Value, budget: Budget): void {
    if (!build) return;
    const { outer, reads, open } = build, all = budget.since(build.mark);
    this.build = outer;
    this.paid.add(key);
    this.took(all);
    // A fold's state is evaluated in full, whatever it holds.
    if (open || (typeof key === 'string' && !this.store.set(key, value))) {
      this.open.add(key);
      if (outer) outer.open = true;
    } else if (!this.store.cost(expr)) {
      this.store.setCost(expr, { steps: all.steps - build.steps, work: all.work - build.work, peakDepth: all.peakDepth, reads: [...reads.values()] });
    }
  }

  /**
   * Evaluates what an array from the store has paid for and the store has no value for, such as a fold that gives
   * several arrays. In a pass without the store it would have its value by now, so this takes no steps and no nesting.
   */
  private again(own: Expr, cx: Evaluation): Value {
    this.prepaid = true;
    try { return cx.within(cx.budget.prepaid()).evaluate(own); }
    finally { this.prepaid = false; }
  }

  /** Pays for an array in place of evaluating it, if its price is known and within the limits. */
  private pay(key: Shared, expr: Expr, budget: Budget): boolean {
    const price = this.store.price(key, expr, this.allPaid());
    if (!price || !budget.fits(price)) return false;
    budget.charge(price);
    this.last = price;
    this.took(price);
    return true;
  }

  /** `paid`, with the parts of the last array too. */
  private allPaid(): ReadonlySet<Shared> {
    for (const part of this.last?.parts ?? []) this.paid.add(part);
    this.last = undefined;
    return this.paid;
  }

  /** Something that the array or fold in progress read took this. */
  private took({ steps, work }: Cost): void {
    if (!this.build) return;
    this.build.steps += steps;
    this.build.work += work;
  }
}
