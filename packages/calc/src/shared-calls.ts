import type { Definition, Expr, ExprOf } from './types.js';

type Call = ExprOf<'call'>;
/** A chain of field reads `call.a.b` on a call to a user function, as the fields of a record-valued definition are (#351). */
export type FieldOfCall = { call: Call; path: readonly ExprOf<'field'>[] };

function fieldOfCall(def: Definition): FieldOfCall | undefined {
  if (def.kind !== 'value') return undefined;
  const path: ExprOf<'field'>[] = [];
  let x = def.expr;
  while (x.kind === 'field') { path.unshift(x); x = x.of; }
  return x.kind === 'call' && x.target && path.length ? { call: x, path } : undefined;
}

/** The chain `path` read on `of`. */
export function readPath(of: Expr, path: FieldOfCall['path']): Expr {
  return path.reduce<Expr>((read, field) => ({ ...field, of: read }), of);
}

/**
 * A call that a definition reads fields of directly is outside any block or function, so where
 * it is written decides it: the fields of `r = f(x)` or `{ a, b } = f(x)` read copies of one call.
 */
const keyOf = ({ span, fn }: Call): string => `${span.block}:${span.start}:${span.end}:${fn}`;

/** The calls whose fields several definitions read (#351). */
export type SharedCalls = {
  /** The definitions, with every field of one call reading one call node. */
  readonly definitions: readonly Definition[];
  /** The field of a shared call that `def` is, if it is one. */
  fieldOf(def: Definition): FieldOfCall | undefined;
  /** What `make` gives for a call, made once for all its fields. */
  once<T>(make: (call: Call) => T): (call: Call) => T;
};

export function findSharedCalls(definitions: readonly Definition[]): SharedCalls {
  const readers = new Map<string, number>();
  for (const def of definitions) {
    const field = fieldOfCall(def);
    if (field) readers.set(keyOf(field.call), (readers.get(keyOf(field.call)) ?? 0) + 1);
  }
  const fieldOf = (def: Definition): FieldOfCall | undefined => {
    const field = fieldOfCall(def);
    return field && readers.get(keyOf(field.call))! > 1 ? field : undefined;
  };
  const first = new Map<string, Call>();
  return {
    fieldOf,
    definitions: definitions.map(def => {
      const field = fieldOf(def);
      if (!field || def.kind !== 'value') return def;
      const call = first.get(keyOf(field.call));
      if (call) return { ...def, expr: readPath(call, field.path) };
      first.set(keyOf(field.call), field.call);
      return def;
    }),
    once<T>(make: (call: Call) => T) {
      const made = new Map<string, T>();
      return call => {
        const key = keyOf(call);
        if (!made.has(key)) made.set(key, make(call));
        return made.get(key)!;
      };
    },
  };
}
