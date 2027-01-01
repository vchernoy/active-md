import { constant } from './builtins.js';
import { fromType } from './infer-convert.js';
import { ARR, NUM, STR } from './infer-types.js';
import type { Inference, Walked } from './inference.js';
import { isArrayType } from './records.js';
import { recordFromFields } from './record-value.js';
import type { ExprOf, LocalDefinition } from './types.js';

/** A name: a parameter or local of the body, otherwise a name of the document. */
export function inferRef(e: ExprOf<'ref'>, { store, scopes, doc, arrays }: Inference): Walked {
  const local = scopes.lookup(e.name);
  if (local) return { t: local, e };
  if (local === null) return { t: store.unknown(), e };
  const t = doc(e.name);
  if (isArrayType(t)) {
    // A document array is read in document scope, as at the top level (#376, #406).
    const cell = arrays?.(e.name);
    return { t: fromType(store, t), e: cell ? { kind: 'arrayRef', name: e.name, cell, span: e.span } : e };
  }
  if (t !== undefined && typeof t !== 'string') return { t: fromType(store, t), e: recordFromFields(e.name, t, e.span, arrays) };
  if (t === 'string') return { t: STR, e };
  if (t === 'number' || (t === undefined && constant(e.name) !== undefined)) return { t: NUM, e };
  // A name with an error, or one not defined yet: other checks report it.
  return { t: store.unknown(), e };
}

/** A document array in a function body (#406); its type comes from the reference that made it. */
export function inferArrayRef(e: ExprOf<'arrayRef'>, { store, doc }: Inference): Walked {
  const t = doc(e.name);
  return { t: isArrayType(t) ? fromType(store, t) : ARR, e };
}

/** A block: each local is in scope for the ones after it and for the result. */
export function inferBlock(e: ExprOf<'block'>, { scopes, walk }: Inference): Walked {
  scopes.enter(e.defs.map(d => [d.name, null] as const));
  const defs: LocalDefinition[] = [];
  for (const d of e.defs) {
    const w = walk(d.expr);
    scopes.define(d.name, w.t);
    defs.push({ ...d, expr: w.e });
  }
  const result = walk(e.result);
  scopes.leave();
  return { t: result.t, e: { ...e, defs, result: result.e } };
}
