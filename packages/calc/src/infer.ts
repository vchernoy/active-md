import { inferArray, inferFor, inferIndex, inferLoop } from './infer-arrays.js';
import { inferCall } from './infer-calls.js';
import { fromType } from './infer-convert.js';
import { inferArrayRef, inferBlock, inferRef } from './infer-names.js';
import { createInferenceNotes } from './infer-notes.js';
import { createOperands } from './infer-operands.js';
import { inferBinary, inferCoalesce, inferIf, inferUnary } from './infer-operators.js';
import { createPendingChecks } from './infer-pending.js';
import { inferField, inferRecord, inferWith } from './infer-records.js';
import { createTypeScopes } from './infer-scopes.js';
import { createSignature } from './infer-signature.js';
import { LIMIT_MESSAGE, NUM, STR, TooLarge, TypeStore } from './infer-types.js';
import { ownName } from './internal-names.js';
import type { Fail, Inference, Rule, Signatures, Walked } from './inference.js';
import type { DocTypes } from './resolve-scope.js';
import type { Type } from './shapes.js';
import type { ArrayCell, Diagnostic, Expr, Signature, Span } from './types.js';

export { checkCall, showSignature } from './infer-signature.js';
export type { Signatures } from './inference.js';

/**
 * Types for user functions (#316, records phase 2): Hindley–Milner-style inference over the closed
 * set of Calc constraints.
 *
 * Each parameter starts as a fresh type variable. The body adds constraints: operators and
 * built-ins need numbers, a field access needs a record with that field, the branches of an `if`
 * must have the same type, and a call to an earlier function must fit that function's signature.
 * A variable's `needs` are the fields read from it, so a function accepts any record that has at
 * least those fields (open requirements), while every record value has an exact shape.
 *
 * The result is a signature, checked at each call with fresh copies of its variables. Checking
 * never depends on the simplifier or its specialisation cap: it runs once per function and once
 * per call.
 *
 * Also returns the body rewritten for run time: a document record named in the body becomes a record
 * value built from its numeric fields.
 */
export function inferFunction(name: string, at: Span, params: readonly string[], body: Expr, doc: DocTypes, sigs: Signatures, arrays?: (name: string) => ArrayCell | undefined, declaredParams: readonly Type[] = []):
  { signature?: Signature; body: Expr; problems: Diagnostic[] } {
  const problems: Diagnostic[] = [];
  const fail: Fail = (span, message) => { problems.push({ severity: 'error', span, message }); };
  const store = new TypeStore();
  const scopes = createTypeScopes();
  const operands = createOperands(store, fail);
  const notes = createInferenceNotes(store);
  const pending = createPendingChecks(store, operands, notes, fail);
  const walk = createWalk({ store, scopes, operands, pending, notes, fail, doc, sigs, arrays });
  try {
    // Keep conversion of nested parameter types inside the usual type budget.
    const types = params.map((_, i) => (i < declaredParams.length ? fromType(store, declaredParams[i]!) : store.openFor('parameter', store.fresh())));
    scopes.enter(params.map((param, i) => [param, types[i]!] as const));
    const result = walk(body);
    const numbers = pending.run();
    if (problems.length) return { body: result.e, problems };
    notes.write();
    return { signature: createSignature(store, types, result.t, numbers), body: result.e, problems };
  } catch (e) {
    if (!(e instanceof TooLarge)) throw e;
    return { body, problems: [{ severity: 'error', span: at, message: `the types in ${ownName(name)} are too large (${LIMIT_MESSAGE})` }] };
  }
}

/** Which rule infers each kind of expression. */
const RULES: { readonly [K in Expr['kind']]: Rule<K> } = {
  str: e => ({ t: STR, e }),
  num: e => ({ t: NUM, e }),
  // A missing number is a number (#547): where it can go is checked by the analysis in missing.ts.
  none: e => ({ t: NUM, e }),
  // A left-out element fits the other branches of its if, whatever their type (#396, #507).
  skip: (e, { store }) => ({ t: store.fresh(), e }),
  ref: inferRef,
  arrayRef: inferArrayRef,
  block: inferBlock,
  neg: inferUnary,
  not: inferUnary,
  coalesce: inferCoalesce,
  bin: inferBinary,
  if: inferIf,
  array: inferArray,
  for: inferFor,
  loop: inferLoop,
  index: inferIndex,
  call: inferCall,
  record: inferRecord,
  with: inferWith,
  field: inferField,
};

/** Infers an expression by the rule for its kind. */
function createWalk(parts: Omit<Inference, 'walk'>): Inference['walk'] {
  const walk = (e: Expr): Walked => (RULES[e.kind] as Rule<Expr['kind']>)(e, cx);
  const cx: Inference = { ...parts, walk };
  return walk;
}
