/** What the tests of the rules for one kind of expression share: expressions without a parser, and a resolver of names and literals. */
import { createReport } from '../src/resolve-report.js';
import { createScope, type ScopeOptions } from '../src/resolve-scope.js';
import { ofType, type Resolve } from '../src/resolved.js';
import type { Type } from '../src/shapes.js';
import type { Expr, FieldType, Shape, Span } from '../src/types.js';

export const at = (start: number): Span => ({ block: 'c', start, end: start + 1, line: 1, column: start + 1 });
export const num = (value: number, start = 0): Expr => ({ kind: 'num', value, span: at(start) });
export const str = (value: string, start = 0): Expr => ({ kind: 'str', value, span: at(start) });
export const ref = (name: string, start = 0): Expr => ({ kind: 'ref', name, span: at(start) });
export const none = (start = 0): Expr => ({ kind: 'none', span: at(start) });
export const shape = (fields: Record<string, FieldType>): Shape => new Map(Object.entries(fields));

/** A resolver that knows the document names in `types`, and literals. Other expressions are numbers. */
export function resolving(types: Record<string, Type> = {}, options: ScopeOptions = {}) {
  const report = createReport();
  const scope = createScope(name => types[name], options);
  const resolve: Resolve = e => (e.kind === 'ref' ? ofType(scope.read(e.name, e.span).type, e) : { t: e.kind === 'str' ? 'string' : 'number', expr: e });
  return {
    report, scope, resolve,
    /** The errors, then the warnings, each after the place it points at. */
    messages: () => [...report.problems, ...report.warnings].map(d => `${d.span.start}: ${d.message}`),
  };
}
