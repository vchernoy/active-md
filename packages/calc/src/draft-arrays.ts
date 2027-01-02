import { isArrays, isRows } from './shapes.js';
import type { ArrayCell, ArrayType, Expr, Program, Shape } from './types.js';

/** The arrays of a program that is being made. They are not definitions: each use reads the array's expression. */
export type DraftArrays = {
  /** What the program says of them: their expressions, what they read, and the types of their elements. */
  readonly parts: Required<Pick<Program, 'arrays' | 'arrayDeps' | 'rowShapes' | 'stringArrays' | 'emptyArrays' | 'nestedArrays'>>;
  /**
   * `cell`: what the array's uses share; it gets the expression here. `deps`: the document names that `expr` reads, which
   * this changes as `expand` does. An input has none: its uses read its own name.
   */
  add(name: string, type: ArrayType, cell: ArrayCell, expr: Expr, deps?: Set<string>): void;
  /**
   * Replaces each computed array in `deps` by the document names that it reads, and returns the same set. An
   * array name has no session result, so a definition that reads it depends on these instead: otherwise a session
   * running the unsimplified program would never recompute the reader when an input changes.
   */
  expand(deps: Set<string>): Set<string>;
};

export function createDraftArrays(): DraftArrays {
  const arrays = new Map<string, Expr>();
  /** What each computed array reads, with its own arrays already expanded. */
  const arrayDeps = new Map<string, ReadonlySet<string>>();
  const rowShapes = new Map<string, Shape>();
  const stringArrays = new Set<string>();
  const emptyArrays = new Set<string>();
  const nestedArrays = new Map<string, ArrayType>();
  const expand: DraftArrays['expand'] = deps => {
    for (const name of [...deps]) {
      const through = arrayDeps.get(name);
      if (!through) continue;
      deps.delete(name);
      for (const d of through) deps.add(d);
    }
    return deps;
  };
  return {
    parts: { arrays, arrayDeps, rowShapes, stringArrays, emptyArrays, nestedArrays },
    expand,
    add(name, type, cell, expr, deps) {
      arrays.set(name, expr);
      cell.expr = expr;
      if (isRows(type)) rowShapes.set(name, type.rows);
      else if (isArrays(type)) nestedArrays.set(name, type.of);
      else if (type === 'strings') stringArrays.add(name);
      else if (type === 'empty') emptyArrays.add(name);
      if (deps) arrayDeps.set(name, expand(deps));
    },
  };
}
