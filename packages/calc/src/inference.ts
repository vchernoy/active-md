import type { InferenceNotes } from './infer-notes.js';
import type { Operands } from './infer-operands.js';
import type { PendingChecks } from './infer-pending.js';
import type { TypeScopes } from './infer-scopes.js';
import type { Term, TypeStore } from './infer-types.js';
import type { DocTypes } from './resolve-scope.js';
import type { ArrayCell, Expr, ExprOf, Signature, Span } from './types.js';

/** The signature of a document function; null for one with an error, whose calls have an unknown type (#675); undefined for any other name. */
export type Signatures = (fn: string) => Signature | null | undefined;

/** An expression's type, and the expression rewritten for run time. */
export type Walked = { t: Term; e: Expr };

/** Reports an error in the function's body. */
export type Fail = (span: Span, message: string) => void;

/** What the rules that infer each kind of expression work with. Each part has one owner; the rules keep no state. */
export type Inference = {
  readonly store: TypeStore;
  readonly scopes: TypeScopes;
  readonly operands: Operands;
  readonly pending: PendingChecks;
  readonly notes: InferenceNotes;
  readonly fail: Fail;
  /** The types of document names. */
  readonly doc: DocTypes;
  readonly sigs: Signatures;
  /** The cells of document arrays. */
  readonly arrays: ((name: string) => ArrayCell | undefined) | undefined;
  /** Infer an expression inside the one a rule is at. */
  walk(e: Expr): Walked;
};

/** Infers one kind of expression. */
export type Rule<K extends Expr['kind']> = (e: ExprOf<K>, cx: Inference) => Walked;
