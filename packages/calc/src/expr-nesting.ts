import { byArray } from './array-chain.js';
import { children } from './expr-children.js';
import { DEFAULT_LIMITS, type Expr } from './types.js';

const arrayNesting = new WeakMap<Expr, number>();

/**
 * The deepest a function, or an expression calling one, may nest (#275): the default evaluation
 * limit. It is structural, independent of a host's limits, and keeps every pass within the stack.
 */
export const MAX_NESTING = DEFAULT_LIMITS.maxDepth * 5;

/**
 * An upper bound on how deeply evaluating an expression nests, counted as the evaluator counts
 * (#275). A call adds its function's depth to its deepest argument, since
 * a parameter's argument is evaluated where the body reads it; a reference to a local adds the
 * local's depth. Unused locals count too, since the simplifier's passes walk them; the result is
 * also a bound on how deeply those passes recurse. Each function's depth is measured once, at its definition, so this never
 * follows a call.
 */
export function nesting(e: Expr, local: ReadonlyMap<string, number>): number {
  const n = (x: Expr): number => nesting(x, local);
  switch (e.kind) {
    case 'num':
    case 'none':
    case 'str':
    case 'skip': return 1;
    case 'ref': return 1 + (local.get(e.name) ?? 0);
    case 'neg':
    case 'not': return 1 + n(e.arg);
    case 'if': return 1 + Math.max(...e.args.map(n));
    case 'coalesce':
    case 'bin': return 1 + Math.max(n(e.left), n(e.right));
    case 'call': return 1 + (e.target?.depth ?? 0) + Math.max(0, ...e.args.map(n));
    case 'array': return 1 + Math.max(0, ...e.items.map(n));
    // A document array is evaluated in document scope, where no local is visible (#376).
    case 'arrayRef': return 1 + (e.cell.expr ? byArray(e.cell.expr, arrayNesting, x => nesting(x, new Map())) : 0);
    case 'for': {
      const inner = new Map(local).set(e.name, 0);
      return 1 + Math.max(n(e.source), ...(e.filter ? [nesting(e.filter, inner)] : []), nesting(e.body, inner));
    }
    case 'loop': return 1 + Math.max(n(e.init), n(e.over), nesting(e.body, new Map(local).set(e.state, 0).set(e.name, 0)));
    case 'block': {
      // An unused local is never evaluated, but static passes (cost, preparation) still walk it.
      const scope = new Map(local);
      let deepest = 0;
      for (const d of e.defs) {
        const depth = nesting(d.expr, scope);
        scope.set(d.name, depth);
        deepest = Math.max(deepest, depth);
      }
      return 1 + Math.max(deepest, nesting(e.result, scope));
    }
    case 'record': return 1 + Math.max(...e.fields.map(f => n(f.expr)));
    case 'field': return 1 + n(e.of);
    case 'index': return 1 + Math.max(n(e.of), n(e.index));
    case 'with': return 1 + Math.max(n(e.base), n(e.rec));
  }
}

/** Whether an expression calls a user function. */
export function callsFunction(e: Expr): boolean {
  if (e.kind === 'call' && e.target) return true;
  if (e.kind === 'block') return e.defs.some(d => callsFunction(d.expr)) || callsFunction(e.result);
  return children(e).some(callsFunction);
}
