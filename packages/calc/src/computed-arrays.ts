import { Budget } from './budget.js';
import { evaluateArray } from './evaluate-expression.js';
import type { Lookup } from './evaluation.js';
import { fullName } from './internal-names.js';
import { sameArrayResult } from './same-result.js';
import type { Expr, Limits, NameResult, Program } from './types.js';

/** The results of a document's array names (#406), evaluated when asked for against the current values. */
export type ComputedArrays = {
  /**
   * An array name's result; undefined for other names. A computed array's result is kept once read, and refreshed when
   * a name it reads changes (#413), so a host that re-reads after a notification gets the same value without a second
   * evaluation. Array inputs are read fresh: they are reported directly.
   */
  get(name: string): NameResult | undefined;
  /**
   * After an update, find the computed arrays that `dirty` inputs or `changed` results affect, and add those whose
   * result changed to `changed`.
   */
  refresh(dirty: ReadonlySet<string>, changed: Set<string>): void;
};

/** `inputs`: the array inputs, which are no computed arrays. `readBudget`: the steps for one read. */
export function createComputedArrays(program: Program, limits: Limits, read: Lookup, inputs: ReadonlyMap<string, unknown>, readBudget: () => Budget): ComputedArrays {
  const cache = new Map<string, NameResult>();
  const affectedBy = affectedArrays(program, inputs);
  // Array results are frozen by evaluateArray; an error result is frozen here, so the one result a
  // session keeps (#413) can't be changed by a host.
  const evaluate = (name: string, expr: Expr, budget = new Budget(limits.maxSteps, limits.maxDepth * 5)): NameResult => {
    const r = evaluateArray(expr, read, budget, fullName(name, program.modules), program.rowShapes?.has(name) ? 'record' : program.nestedArrays?.has(name) ? 'array' : program.stringArrays?.has(name) ? 'string' : false);
    return r.kind === 'error' ? Object.freeze({ ...r, ...(r.span ? { span: Object.freeze({ ...r.span }) } : {}) }) : r;
  };
  return {
    get: name => {
      const expr = program.arrays?.get(name);
      if (!expr) {
        // An array name with an error reads as that error.
        const broken = program.names.get(name)?.kind === 'array' ? program.broken.get(name) : undefined;
        return broken ? { kind: 'error', message: broken.message, ...(broken.span ? { span: broken.span } : {}) } : undefined;
      }
      if (inputs.has(name)) return evaluate(name, expr);
      const cached = cache.get(name);
      if (cached) return cached;
      const budget = readBudget();
      const result = evaluate(name, expr, budget);
      // An error of the page's limit (#661) is not the array's own: the next page's work evaluates it again.
      if (!budget.pageSpent()) cache.set(name, result);
      return result;
    },
    // An affected array a host has read is evaluated again and reported only if its result differs; one nobody has read
    // is reported without being evaluated, since there is nothing to compare it with. The evaluations of one pass share
    // one step budget (DESIGN §4.10): once it runs out, the remaining affected arrays are dropped from the cache and
    // reported like unread ones, and the next get evaluates them afresh.
    refresh: (dirty, changed) => {
      let budget: Budget | undefined;
      for (const name of affectedBy(dirty, changed)) {
        const before = cache.get(name);
        if (!before) { changed.add(name); continue; }
        budget ??= new Budget(limits.maxSteps, limits.maxDepth * 5, true);
        const after = budget.remaining() > 0 ? evaluate(name, program.arrays!.get(name)!, budget) : undefined;
        // Out of steps: the result may be the shared budget's error rather than the array's own.
        if (!after || (after.kind === 'error' && budget.remaining() <= 0)) { cache.delete(name); changed.add(name); continue; }
        // An unchanged result keeps the object hosts already hold.
        if (!sameArrayResult(before, after)) { cache.set(name, after); changed.add(name); }
      }
    },
  };
}

/**
 * Finds the computed arrays that read a name of `dirty` or `changed`. They have no definition (#413), so a pass over the
 * definitions can't see them change. `arrayDeps` names record fields one by one, a whole record as all of its fields, so
 * `r.j` changing doesn't touch an array that reads only `r.k`. In document order, so what is reported, and what a shared
 * budget covers, is deterministic.
 */
function affectedArrays(program: Program, inputs: ReadonlyMap<string, unknown>): (dirty: ReadonlySet<string>, changed: ReadonlySet<string>) => string[] {
  const computed = [...program.arrays?.keys() ?? []].filter(name => !inputs.has(name));
  // The computed arrays that read each name, by position, listed once: a change costs the arrays it reaches, not
  // every array in the document.
  const readers = new Map<string, number[]>();
  // Without known deps (a program built elsewhere), any change may affect the array.
  const readAnything: number[] = [];
  computed.forEach((name, i) => {
    const deps = program.arrayDeps?.get(name);
    if (!deps) readAnything.push(i);
    else for (const dep of deps) {
      const list = readers.get(dep);
      if (list) list.push(i); else readers.set(dep, [i]);
    }
  });
  return (dirty, changed) => {
    if (!computed.length) return [];
    const affected = new Set(readAnything);
    const reach = (name: string): void => { for (const i of readers.get(name) ?? []) affected.add(i); };
    for (const names of [dirty, changed]) for (const name of names) {
      reach(name);
      // A dep that names a whole record covers each of its fields, at any depth.
      for (let i = name.indexOf('.'); i > 0; i = name.indexOf('.', i + 1)) reach(name.slice(0, i));
    }
    return [...affected].sort((a, b) => a - b).map(i => computed[i]!);
  };
}
