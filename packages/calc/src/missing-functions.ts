import type { Kept, Results } from './missing-kept.js';
import { Problems, type Problem } from './missing-problems.js';
import type { Analysis } from './missing-rule.js';
import type { Place } from './missing-scope.js';
import type { Steps } from './missing-steps.js';
import { PRESENT, type Missing } from './missing-values.js';
import type { UserFunction } from './types.js';

/** What a call gives, and the first problem that its arguments cause in the body, if any. */
type Called = { readonly value: Missing; readonly problem?: Problem };

/**
 * What document functions return. A body is analysed once with every argument present, which finds the problems that are
 * its own, and again for each other combination of arguments a call gives it.
 */
export class Functions {
  /** Per function: where its body has problems whatever the arguments are. */
  private readonly owns: Results<UserFunction, ReadonlySet<string>>;
  /** Per function and combination of arguments. */
  private readonly calls: Results<string, Called>;

  constructor(private readonly value: Analysis['value'], private readonly kept: Kept, private readonly steps: Steps) {
    this.owns = kept.table();
    this.calls = kept.table();
  }

  /** Where the body has problems with every argument present. The first time it is asked, `problems`, which must be empty, is told of them. */
  own(fn: UserFunction, problems: Problems): ReadonlySet<string> {
    let own = this.owns.get(fn);
    if (!own) {
      const value = this.value(fn.body, bodyOf(fn, [], problems));
      own = problems.places();
      this.calls.set(this.keyOf(fn, fn.binders.map(() => PRESENT)), { value });
      this.owns.set(fn, own);
    }
    return own;
  }

  /** A call with these arguments. The problems of the body belong to the function, so the caller's list isn't told of them. */
  call(fn: UserFunction, args: readonly Missing[]): Called {
    this.steps.take(1 + args.length);
    const own = this.own(fn, new Problems()), key = this.keyOf(fn, args);
    let done = this.calls.get(key);
    if (!done) {
      const problems = new Problems();
      const value = this.value(fn.body, bodyOf(fn, args, problems));
      const caused = problems.firstOutside(own);
      this.calls.set(key, done = { value, ...(caused ? { problem: caused } : {}) });
    }
    return done;
  }

  private keyOf(fn: UserFunction, args: readonly Missing[]): string { return `${this.kept.numberOf(fn)}(${args.map(a => a.id).join()}`; }
}

/** A function's body reads its parameters and the document, never the locals at the call. An argument that isn't given is present. */
const bodyOf = (fn: UserFunction, args: readonly Missing[], problems: Problems): Place =>
  ({ locals: { names: new Map(fn.binders.map((p, i) => [p, args[i] ?? PRESENT])), outer: undefined }, problems });
