import type { DocumentArrayStore } from './document-array-store.js';
import { EvalError } from './evaluation-error.js';
import { currentPage } from './page-steps.js';
import { PassValues } from './pass-values.js';
import { DEFAULT_LIMITS } from './types.js';

/** What a part of a pass takes. `work`: the steps really taken, where `steps` counts a bound. `peakDepth`: the levels that it nests below where it starts. */
export type Cost = { readonly steps: number; readonly work: number; readonly peakDepth: number };
/** A place in a pass from which its cost is measured. */
export type Mark = { readonly depth: number; readonly used: number; readonly work: number; readonly peakDepth: number };

/** The steps and the nesting that one evaluation pass may take. What the pass has worked out goes with it. */
export class Budget {
  private used = 0;
  private workUsed = 0;
  /** Current evaluation nesting. The parser bounds one expression's height, but a chain of block locals is resolved recursively (#217). */
  private depth = 0;
  /** The deepest nesting since the last `mark`; kept only for a pass that measures arrays. */
  private peakDepth = 0;
  private page = currentPage();
  private worked: PassValues | undefined;
  /**
   * `whole` is for a pass over a document's definitions. It counts for the page but the page's limit doesn't stop it:
   * it is one budget for all of them, and its results are kept, so a later update must not find them failed.
   * `store`: the session's arrays for a pass that only reads the current values (#481).
   */
  constructor(private readonly max: number, private readonly maxNesting = DEFAULT_LIMITS.maxDepth * 5, private readonly whole = false, readonly metadata = false, private readonly store?: DocumentArrayStore) {}
  /** What the pass has worked out so far. Made when first needed: most passes evaluate one small expression that needs none of it. */
  get pass(): PassValues { return this.worked ??= new PassValues(this.metadata, this.whole || this.metadata ? undefined : this.store); }
  /**
   * The budget for the constants in a document's input metadata. It is charged the steps really taken, not the most a
   * folded constant could have cost: one budget serves every input, and a bound of 10,000 elements for each list whose
   * length isn't known would use it up in a document that does almost nothing (#676).
   */
  static metadata(max: number, maxNesting: number): Budget { return new Budget(max, maxNesting, true, true); }
  /** A budget of `max` steps for a trial within this one. Its steps count for the page; `spend` them here if it is used. */
  trial(max: number): Budget { return new Budget(max, this.room(), this.whole, this.metadata); }
  /** A budget for what this pass has paid for and needs the value of: what it takes counts for nothing. The pass stays the same. */
  prepaid(): Budget {
    const budget = new Budget(Infinity, Infinity);
    budget.page = undefined;
    budget.worked = this.pass;
    return budget;
  }

  enter(): void {
    if (++this.depth > this.maxNesting) { this.depth--; throw this.tooDeep(); }
    if (this.store && this.depth > this.peakDepth) this.peakDepth = this.depth;
  }
  leave(): void { if (this.depth > 0) this.depth--; }
  /** The current nesting, for `overflowed`. */
  nesting(): number { return this.depth; }
  /** Nesting levels still available. */
  room(): number { return this.maxNesting - this.depth; }
  fitsNesting(levels: number): boolean { return this.depth + levels <= this.maxNesting; }
  /**
   * The nesting limit's error, for an evaluation that began at nesting `depth` and ran out of JS
   * stack before the limit. The nesting returns to `depth`: an overflow can skip a `leave`.
   */
  overflowed(depth: number): EvalError { this.depth = depth; return this.tooDeep(); }
  private tooDeep(): EvalError { return new EvalError({ kind: 'error', message: `the calculation is nested too deeply (limit ${this.maxNesting})` }); }

  /** `work`: the steps really taken, when `count` is a bound: what the page and a metadata budget count. */
  step(count = 1, work = count): void {
    const { page } = this;
    if (this.metadata) count = work;
    if (page) {
      // Work this budget refuses isn't done, so it can't use up the page.
      const refused = this.used + count > this.max;
      page.take(refused ? 1 : work);
      if (page.spent() && !refused && !this.whole) throw new EvalError({ kind: 'error', message: `the page took too many steps (limit ${page.max})` });
    }
    this.spend(count);
    this.workUsed += work;
  }
  /** Take steps from this budget alone: a trial's, which the page has counted. */
  spend(count: number): void { if ((this.used += count) > this.max) throw new EvalError({ kind: 'error', message: `the calculation took too many steps (limit ${this.max})` }); }
  /** Steps of its own that are left, whatever the page has left. */
  own(): number { return this.max - this.used; }
  remaining(): number { return this.page && !this.whole ? Math.min(this.own(), this.page.left()) : this.own(); }
  /** Whether the page's steps are used up, so an error may be the page's rather than the expression's own. */
  pageSpent(): boolean { return !!this.page && this.page.spent(); }

  /** Whether something that takes `cost` ends here without reaching a limit. */
  fits(cost: Cost): boolean { return !(this.own() < cost.steps || this.page?.spent(cost.work)) && this.fitsNesting(cost.peakDepth); }
  /** Takes what something cost when it was evaluated, in place of evaluating it. */
  charge(cost: Cost): void { this.step(cost.steps, cost.work); }
  /** Starts to measure what is evaluated from here on; `since` ends it. One can be inside another, whose nesting doesn't count for the outer one. */
  mark(): Mark {
    const mark = { depth: this.depth, used: this.used, work: this.workUsed, peakDepth: this.peakDepth };
    this.peakDepth = this.depth;
    return mark;
  }
  since(mark: Mark): Cost {
    const peakDepth = this.peakDepth - mark.depth;
    this.peakDepth = mark.peakDepth;
    return { steps: this.used - mark.used, work: this.workUsed - mark.work, peakDepth };
  }
}
