import type { Expr } from './types.js';

/** The expressions directly inside another, in the order they are written. */
export function children(e: Expr): readonly Expr[] {
  switch (e.kind) {
    case 'bin':
    case 'coalesce': return [e.left, e.right];
    case 'neg':
    case 'not': return [e.arg];
    case 'call':
    case 'if': return e.args;
    case 'block': return [...e.defs.map(d => d.expr), e.result];
    case 'record': return e.fields.map(f => f.expr);
    case 'field': return [e.of];
    case 'index': return [e.of, e.index];
    case 'with': return [e.base, e.rec];
    case 'array': return e.items;
    case 'for': return e.filter ? [e.source, e.filter, e.body] : [e.source, e.body];
    case 'loop': return [e.init, e.over, e.body];
    default: return [];
  }
}
