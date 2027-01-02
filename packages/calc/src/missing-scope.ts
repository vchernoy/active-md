import type { Problems } from './missing-problems.js';
import type { Steps } from './missing-steps.js';
import { PRESENT, type Missing } from './missing-values.js';

/** Locals, parameters and tested names in scope, innermost first. A name that isn't there is a document name. */
type Locals = { readonly names: ReadonlyMap<string, Missing>; readonly outer: Locals | undefined };

/** Where an expression is analysed: what its names are, and who is told of its problems. */
export type Place = { readonly locals?: Locals | undefined; readonly problems: Problems };

/** Inside `at`, where these names are known too. A block adds to them while it is analysed. */
export const inside = (at: Place, names: ReadonlyMap<string, Missing>): Place => ({ locals: { names, outer: at.locals }, problems: at.problems });

export function isLocal(name: string, at: Place): boolean {
  for (let scope = at.locals; scope; scope = scope.outer) if (scope.names.has(name)) return true;
  return false;
}

/** What the names that an expression reads can be: the document's own, kept here, and those in scope. */
export class Names {
  private readonly values = new Map<string, Missing>();
  /** For a document name, the name its missing number comes from. */
  private readonly causes = new Map<string, string>();

  constructor(private readonly steps: Steps) {}

  /** Document names that can be, or hold, a missing number. Any other name is present, or has an error of its own. */
  get ofDocument(): ReadonlyMap<string, Missing> { return this.values; }
  define(name: string, v: Missing): void { this.values.set(name, v); }
  /** The name whose missing number `name` has, if it isn't its own. */
  causeOf(name: string): string | undefined { return this.causes.get(name); }
  /** What the document name `name` is made of can be missing because `from` can. */
  blame(name: string, from: string): void {
    const root = this.causes.get(from) ?? from;
    if (root !== name) this.causes.set(name, root);
  }

  /** What `name` can be at `at`. */
  read(name: string, at: Place): Missing {
    for (let scope = at.locals; scope; scope = scope.outer) {
      this.steps.take();
      const v = scope.names.get(name);
      if (v) return v;
    }
    return this.readDocument(name);
  }
  readDocument(name: string): Missing { return this.values.get(name) ?? PRESENT; }
}
