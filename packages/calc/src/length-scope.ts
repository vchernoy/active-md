import type { Deps } from './length-deps.js';
import type { Lazy } from './length-values.js';
import type { Work } from './length-work.js';
import type { Span } from './types.js';

/**
 * The locals, parameters and narrowed names in scope, innermost first. A block's names share one map, and each
 * local sees only the ones before it (`seen`), so a block of many locals copies nothing.
 */
export class Env {
  private constructor(private readonly own: ReadonlyMap<string, { at: number; value: Lazy }>, private readonly seen: number, private readonly outer?: Env) {}
  static of(names: readonly (readonly [string, Lazy])[], work: Work, outer?: Env): Env {
    work.lazies(names.length);
    const own = new Map<string, { at: number; value: Lazy }>();
    for (const [name, value] of names) own.set(name, { at: 0, value });
    return new Env(own, Infinity, outer);
  }
  /** The locals of a block, in order. `value` makes one of them, with the names it sees. */
  static block<T extends { readonly name: string }>(defs: readonly T[], work: Work, outer: Env, value: (def: T, before: Env) => Lazy): Env {
    work.lazies(defs.length);
    const own = new Map<string, { at: number; value: Lazy }>();
    for (const def of defs) own.set(def.name, { at: own.size, value: value(def, new Env(own, own.size, outer)) });
    return new Env(own, Infinity, outer);
  }
  get(name: string, work: Work): Lazy | undefined {
    for (let env: Env | undefined = this; env; env = env.outer) {
      work.names(1);
      const found = env.own.get(name);
      if (found && found.at < env.seen) return found.value;
    }
    return undefined;
  }
}

/** The name that a document array has in an `Env` while a test of its length narrows it. No author can write it. */
export const narrowedName = (name: string): string => '@' + name;

/** Where an expression is analysed. */
export type Place = {
  readonly env: Env;
  /** Inputs and names read by the conditions this expression is under: an index they touch is guarded. */
  readonly guards: Deps;
  /** Levels of expressions around it, through function bodies, up to a document name. A lazy value has the depth of its place, not of the one that reads it. */
  readonly depth: number;
  /** In a function call: the outermost call in document code (where problems are reported), and the function, also as the innermost call writes it. */
  readonly site?: { readonly span: Span; readonly fn: string; readonly callee: string };
  /** The functions whose bodies it is in. */
  readonly fns: ReadonlySet<string>;
  /** The document name it belongs to. */
  readonly owner?: string;
};

/** One level inside. */
export const deeper = (at: Place): Place => ({ ...at, depth: at.depth + 1 });
