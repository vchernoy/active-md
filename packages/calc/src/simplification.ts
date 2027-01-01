import type { Budget } from './evaluate.js';
import type { Facts, Locals } from './simplify-facts.js';
import type { FunctionCopies } from './simplify-functions.js';
import type { Visits } from './simplify-visits.js';
import type { ExprOf, Expr, Program } from './types.js';

/** What the rules that simplify each kind of expression work with. Each part has one owner; the rules keep no state. */
export type Simplification = Visits & {
  /** What is proven of document names. */
  readonly known: Facts;
  readonly names: Program['names'];
  readonly budget: Budget;
  readonly functions: FunctionCopies;
};

/** Simplifies one kind of expression. `scope`: the block locals it can read. */
export type Rule<K extends Expr['kind']> = (e: ExprOf<K>, scope: Locals, cx: Simplification) => Expr;

/** `e`, which takes `steps` more than it says: those of what was simplified away around it. */
export const charged = (e: Expr, steps: number): Expr => ({ ...e, steps: (e.steps ?? 1) + steps });
