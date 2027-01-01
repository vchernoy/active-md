/** `module name = other with { … }` (#611): an instance of a calculator module with some of its inputs bound. */
import { allowsModuleName, arrayFunction } from './builtins.js';
import type { Declarations } from './declarations.js';
import type { ExprParser } from './expression-parser.js';
import { calculatorArgs } from './module-call.js';
import { join, ParseError } from './parse-error.js';
import type { Statement } from './statement.js';
import { isWord } from './token-cursor.js';
import type { Span } from './types.js';

/**
 * From `=`; `module` at `start` and the name have been read. Bind once in document scope. A call reads just the bindings
 * it does not override, so caller locals cannot capture their expressions or force discarded bindings.
 */
export function parseInstance(p: ExprParser, name: string, nameSpan: Span, start: Span, scope: Declarations): Statement[] {
  p.next();
  p.continueLine();
  const base = p.next();
  const source = base.t === 'name' && scope.calculators.get(base.value);
  if (!source) throw new ParseError('expected an earlier calculator module', base.span);
  if (arrayFunction(name) && !allowsModuleName(name)) throw new ParseError('instance name conflicts with an array built-in', nameSpan);
  p.continueLine();
  const op = p.next();
  if (!isWord(op, 'with')) throw new ParseError('expected "with" and a binding record', op.span);
  const bindings = p.expr();
  if (bindings.kind !== 'record' || !p.atStatementEnd()) throw new ParseError('expected a literal record of input bindings', bindings.span);
  const defaults = new Map(source.defaults);
  const out: Statement[] = [];
  for (const field of bindings.fields) {
    if (!defaults.has(field.name)) throw new ParseError(`unknown input "${field.name}" of module "${source.target}"`, field.nameSpan);
    const key = `${name}::${field.name}`;
    out.push({ kind: 'value', name: key, nameSpan: field.nameSpan, expr: field.expr, span: field.expr.span, binding: source.declarations.get(field.name)! });
    defaults.set(field.name, key);
  }
  // With every input bound, the name is also the module's data.
  if ([...defaults.values()].every(v => typeof v === 'string')) {
    const span = join(start, bindings.span);
    out.push({ kind: 'value', name, nameSpan, expr: { kind: 'call', fn: source.target, args: calculatorArgs(defaults, new Map(), nameSpan), span }, span });
  }
  scope.declareModule(name, { ...source, defaults });
  return out;
}
