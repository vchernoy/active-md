import type { Functions } from './missing-functions.js';
import type { Needs } from './missing-needs.js';
import type { Names, Place } from './missing-scope.js';
import type { Steps } from './missing-steps.js';
import type { Missing, Values } from './missing-values.js';
import type { Expr, ExprOf } from './types.js';

/** What the rules that analyse each kind of expression work with. Each part has one owner; the rules keep no state. */
export type Analysis = {
  /** What can be missing in an expression inside the one a rule is at. It reports the problems in it to `at`. */
  value(e: Expr, at: Place): Missing;
  readonly steps: Steps;
  readonly values: Values;
  readonly names: Names;
  readonly needs: Needs;
  readonly functions: Functions;
};

/** Analyses one kind of expression. */
export type Rule<K extends Expr['kind']> = (e: ExprOf<K>, at: Place, cx: Analysis) => Missing;
