/** Replaces the free names of an expression: a module's members by their keys (#611), or a host's constants by their values. */
import type { Expr } from './types.js';

/** Rewrite free names before resolution, respecting parameters, locals and loop variables. */
export type NameRewrite = {
  ref(e: Extract<Expr, { kind: 'ref' }>): Expr;
  call?(e: Extract<Expr, { kind: 'call' }>, bound: ReadonlySet<string>): string | Extract<Expr, { kind: 'call' }>;
};

export function rewriteNames(e: Expr, scope: NameRewrite, bound: ReadonlySet<string> = new Set()): Expr {
  const sub = (x: Expr): Expr => rewriteNames(x, scope, bound);
  switch (e.kind) {
    case 'str': case 'num': case 'none':
    case 'skip':
    case 'arrayRef': return e; // the array reads document names, never scoped constants (#376)
    case 'coalesce': return { ...e, left: sub(e.left), right: sub(e.right) };
    case 'ref': return bound.has(e.name) ? e : scope.ref(e);
    case 'neg':
    case 'not': return { ...e, arg: sub(e.arg) };
    case 'call': {
      const call = { ...e, args: e.args.map(sub) };
      const target = scope.call?.(call, bound) ?? e.fn;
      return typeof target === 'string' ? { ...call, fn: target } : target;
    }
    case 'if': return { ...e, args: e.args.map(sub) };
    case 'bin': return { ...e, left: sub(e.left), right: sub(e.right) };
    case 'record': return { ...e, fields: e.fields.map(f => ({ ...f, expr: sub(f.expr) })) };
    case 'with': return { ...e, base: sub(e.base), rec: sub(e.rec) };
    case 'field': return { ...e, of: sub(e.of) };
    case 'index': return { ...e, of: sub(e.of), index: sub(e.index) };
    case 'array': return { ...e, items: e.items.map(sub) };
    case 'for': {
      const inner = new Set(bound).add(e.name);
      return { ...e, source: sub(e.source), ...(e.filter ? { filter: rewriteNames(e.filter, scope, inner) } : {}), body: rewriteNames(e.body, scope, inner) };
    }
    case 'loop': {
      const inner = new Set(bound).add(e.state).add(e.name);
      return { ...e, init: sub(e.init), over: sub(e.over), body: rewriteNames(e.body, scope, inner) };
    }
    case 'block': {
      const inner = new Set(bound);
      // Even a later definition hides the outer name throughout its block.
      for (const d of e.defs) inner.add(d.name);
      const defs = e.defs.map(d => ({ ...d, expr: rewriteNames(d.expr, scope, inner) }));
      return { ...e, defs, result: rewriteNames(e.result, scope, inner) };
    }
  }
}
