import type { Expr, Span } from './types.js';

type Call = Extract<Expr, { kind: 'call' }>;
type Argument<T> = { t: T; e: Expr };

/**
 * Resolve a nonliteral override record after its complete shape is known. Both
 * document analysis and function inference must select exactly the same inputs.
 * A single lazy block local keeps a nested call from being copied per field.
 */
export function moduleArguments<T>(
  call: Call,
  read: (expr: Expr) => Argument<T>,
  shape: (type: T) => ReadonlyMap<string, T> | undefined,
  fail: (span: Span, message: string) => void,
): { args: Argument<T>[]; expr: Expr } {
  const { moduleKeys, ...plain } = call;
  if (!moduleKeys) {
    const args = call.args.map(read);
    return { args, expr: { ...plain, args: args.map(a => a.e) } };
  }
  const source = call.args[0]!;
  const span = source.span;
  const record = read(source);
  const fields = shape(record.t);
  if (!fields) fail(span, 'module overrides need a record with statically known fields');
  else for (const key of fields.keys()) {
    if (!moduleKeys.includes(key)) fail(span, `unknown input "${key}" of module "${call.qualifier ?? call.fn}"`);
  }
  const name = '@overrides';
  const args = moduleKeys.map((key, i): Argument<T> => {
    const t = fields?.get(key);
    if (t === undefined) return read(call.args[i + 1]!);
    const of: Expr = { kind: 'ref', name, span };
    return { t, e: { kind: 'field', of, name: key, nameSpan: span, span } };
  });
  const result: Expr = { ...plain, args: args.map(a => a.e) };
  const expr: Expr = { kind: 'block', defs: [{ name, nameSpan: span, span, expr: record.e }], result, span: call.span };
  return { args, expr };
}
