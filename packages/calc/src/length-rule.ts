import type { LengthChecks } from './length-checks.js';
import type { DocumentLengths } from './length-documents.js';
import type { Nesting } from './length-nesting.js';
import type { Place } from './length-scope.js';
import type { Value } from './length-values.js';
import type { Work } from './length-work.js';
import type { Expr, ExprOf } from './types.js';

/** What the rules that analyse each kind of expression work with. Each part has one owner; the rules keep no state. */
export type Analysis = {
  /** What an expression inside the one a rule is at is, or undefined when that is unknown, too deep or past the budget. */
  value(e: Expr, at: Place): Value | undefined;
  readonly work: Work;
  readonly nesting: Nesting;
  readonly documents: DocumentLengths;
  readonly checks: LengthChecks;
};

/** Analyses one kind of expression. */
export type Rule<K extends Expr['kind']> = (e: ExprOf<K>, at: Place, cx: Analysis) => Value | undefined;
