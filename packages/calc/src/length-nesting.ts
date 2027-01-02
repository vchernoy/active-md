import { union, type Deps } from './length-deps.js';
import type { Place } from './length-scope.js';
import type { Lazy, Value } from './length-values.js';
import { MAX_DEPTH, type Work } from './length-work.js';
import type { Expr } from './types.js';

/**
 * `depth` in a place starts again where a lazy value (a record field, a block local, an argument)
 * or a document name is analysed, so a chain of those, each read by the next, nested without a
 * bound: the fields of 630 record arrays, each made from the one before, overflowed the JS stack.
 *
 * A lazy value or a document name first read LAZY_LIVE expressions deeper than its home is analysed
 * from that home instead (see `from`), so a chain of them costs no depth, whatever its length.
 * Documents stay below that: the examples reach 14 expressions, one inside another.
 */
const LAZY_LIVE = 64;
/**
 * Expressions analysed one inside another, however they are reached, before the innermost is
 * unknown. What still nests without a home to return to: lazy values made by an analysis still in
 * progress (the arguments of calls nested in one another), and anything at all once an analysis has
 * spent its budget again on values put off. The JS stack holds more than twice as many.
 */
const MAX_LIVE = 400;

/**
 * Where a value read too deep is analysed instead: the entry point, for document names and the lazy
 * values of names already analysed, or the block that made it, while that block's result is being
 * analysed (`active`). `live`: the expressions in progress there.
 */
export type Home = { readonly live: number; active: boolean };
/** Thrown to its home by a value that is read too deep to be analysed where it is read: `force` analyses it. */
class Deferred { constructor(readonly home: Home, readonly force: () => void) {} }
/**
 * The analysis of one remembered value, a document name's or a lazy value's. Once it is `settled`,
 * the lazy values made in it are part of what is remembered, and can be analysed from its `home`.
 */
type Scope = { settled: boolean; home(): Home | undefined };

/**
 * How deep one length analysis is nested, kept within the JS stack however long a chain of values is:
 * a value that is read too deep is put off to a home further out. `value` analyses an expression, between `enter` and `leave`.
 */
export class Nesting {
  /** Expressions being analysed, one inside another. */
  private live = 0;
  /** The entry point, active while an analysis is running. */
  private readonly entry: Home = { live: 0, active: false };
  /** The remembered value being analysed, innermost. */
  private scope: Scope = { settled: false, home: () => undefined };

  constructor(private readonly work: Work, private readonly value: (e: Expr, at: Place) => Value | undefined) {}

  /** Starts a visit of an expression with `depth` levels around it. False when it is too deep or past the budget: then it is unknown. Otherwise `leave` ends the visit. */
  enter(depth: number): boolean {
    this.work.countCopies();
    if (depth > MAX_DEPTH || !this.work.visit() || this.live >= MAX_LIVE) return false;
    this.live++;
    return true;
  }
  leave(): void { this.live--; }

  /** Runs an analysis from an entry point, the home of document names and of the lazy values of names already analysed. */
  start<T>(run: () => T): T {
    if (this.entry.active) return run();
    this.work.begin();
    return this.from(this.entry, run);
  }

  /** A home here, for the lazy values of a block whose result is then analysed `from` it. */
  home(): Home { return { live: this.live, active: false }; }

  /**
   * Runs an analysis at the home of document names and lazy values. When it reads one of them too
   * deep (LAZY_LIVE), it is abandoned: the value is analysed from here, on a shallow stack, and the
   * analysis starts again, now finding the value. That value may put off another in the same way,
   * so a chain of them is analysed from its far end in this loop, each link once more than otherwise.
   * A lazy value comes here only while what holds it outlasts the attempt (`Scope`): one made by
   * the abandoned analysis itself would be made anew by the next. What an abandoned analysis
   * reported is not reported twice, and the names it finished stay remembered. Its other visits are
   * made again (`Work.abandon`).
   */
  from<T>(home: Home, run: () => T): T {
    const deferred: (() => void)[] = [];
    home.active = true;
    try {
      for (;;) {
        const before = this.work.mark();
        try {
          if (!deferred.length) return run();
          deferred[deferred.length - 1]!();
          deferred.pop();
        } catch (e) {
          if (!(e instanceof Deferred) || e.home !== home) throw e;
          this.work.abandon(before);
          deferred.push(e.force);
        }
      }
    } finally { home.active = false; }
  }

  /**
   * Analyses a document name, which the caller then remembers. Read too deep, it is put off to the entry point, which
   * calls `again`.
   */
  remembered<T>(run: () => T, again: () => void): T {
    if (this.defersTo(this.entry)) throw new Deferred(this.entry, again);
    const before = this.work.mark();
    const outer = this.scope, scope: Scope = this.scope = { settled: false, home: () => this.entry };
    try {
      const v = run();
      scope.settled = true;
      this.work.keep(before);
      return v;
    } finally { this.scope = outer; }
  }

  /** A lazily evaluated local, field or argument: evaluated once, where first read, with the guards of both places. `block`: the home of the block whose local it is. */
  lazy(e: Expr, at: Place, block?: Home): Lazy {
    // While it is being analysed it reads as unknown, as a value that could read itself would.
    let state: 'new' | 'running' | 'done' = 'new';
    let v: Value | undefined;
    // Its home: the block that made it, or else that of the remembered value it was made in.
    const made = this.scope;
    const home = (): Home | undefined => (block?.active ? block : made.settled ? made.home() : undefined);
    const force = (guards: Deps): Value | undefined => {
      if (state !== 'new') return v;
      if (this.live >= LAZY_LIVE) {
        const h = home();
        if (this.defersTo(h)) throw new Deferred(h, () => { force(guards); });
      }
      state = 'running';
      const outer = this.scope, scope: Scope = this.scope = { settled: false, home };
      try {
        v = this.value(e, guards.size ? { ...at, guards: union(at.guards, guards, this.work) } : at);
        state = 'done';
        scope.settled = true;
      } finally {
        this.scope = outer;
        // Abandoned for a value deferred further out: analysed again when it is read again.
        if (state === 'running') state = 'new';
      }
      return v;
    };
    return { force };
  }

  /** Whether a value read here is analysed from `home` instead. */
  private defersTo(home: Home | undefined): home is Home {
    return !!home?.active && this.live >= home.live + LAZY_LIVE && this.work.canRepeat();
  }
}
