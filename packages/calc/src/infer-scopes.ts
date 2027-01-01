import type { Term } from './infer-types.js';

/** The names a function's body binds: its parameters, loop names and block locals, with their types. */
export type TypeScopes = {
  /** A name's type: null for a block local not defined yet, undefined for a name of the document. */
  lookup(name: string): Term | null | undefined;
  /** Enter the scope of these names. */
  enter(names: Iterable<readonly [string, Term | null]>): void;
  /** The type of a local of the innermost scope. A repeated local is a parse error; the first one counts. */
  define(name: string, type: Term): void;
  /** Leave the innermost scope. */
  leave(): void;
};

export function createTypeScopes(): TypeScopes {
  const scopes: Map<string, Term | null>[] = [];
  return {
    lookup(name) {
      for (let i = scopes.length - 1; i >= 0; i--) { const t = scopes[i]!.get(name); if (t !== undefined) return t; }
      return undefined;
    },
    enter: names => { scopes.push(new Map(names)); },
    define(name, type) {
      const scope = scopes[scopes.length - 1]!;
      if (scope.get(name) === null) scope.set(name, type);
    },
    leave: () => { scopes.pop(); },
  };
}
