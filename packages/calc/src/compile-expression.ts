import { evaluateDisplay, evaluateExpr } from './evaluate-expression.js';
import { parseExpression } from './parser.js';
import type { SessionResults } from './session-results.js';
import type { Diagnostic, DisplayResult, Expr, Limits, NoneResult, Program, Result, ScalarResult } from './types.js';

export type CompiledExpression = {
  readonly deps: ReadonlySet<string>;
  /** Names used before simplification, excluding scoped and built-in constants. */
  readonly sourceDeps: ReadonlySet<string>;
  /** Proven successful value for every supported input, not merely the default. */
  readonly constant?: number;
  readonly diagnostics: readonly Diagnostic[];
  /** Evaluate against the session's current results. */
  evaluate(): Result;
};

/** The option of a host that shows a missing number (#547). */
export type AllowMissing = { readonly missing: true };
/** An expression compiled with `{ missing: true }` (#547). `missing`: it can be missing, whatever its value is now. */
export type CompiledMissingExpression<T extends DisplayResult = Result> = Omit<CompiledExpression, 'evaluate'> & {
  readonly string?: true;
  readonly missing?: true;
  evaluate(): T | NoneResult;
};

export type CompiledDisplayExpression = Omit<CompiledExpression, 'evaluate'> & {
  readonly string?: true;
  evaluate(): DisplayResult;
};

/** What a session compiles and evaluates its host's expressions against. */
export type ExpressionContext = {
  /** The graph the session runs. */
  program: Program;
  /** The graph with constants folded. The session runs the unsimplified one when its budget can't cover the program's cost bound (#275). */
  prepared: Program;
  limits: Limits;
  results: Pick<SessionResults, 'read' | 'scalar' | 'budget'>;
};

export type CompileOptions = {
  constants?: ReadonlyMap<string, number> | undefined;
  /** For plain-text display: the expression may also be a string. */
  display: boolean;
  /** The host can show a missing number (#547). */
  missing: boolean;
};

/** Compile a binding expression of the host. */
export function compileExpression({ program, prepared, limits, results }: ExpressionContext, text: string, id: string | undefined, { constants, display, missing }: CompileOptions): CompiledMissingExpression<DisplayResult> {
  const c = parseExpression(program, text, id, limits, constants, display, missing);
  const original = c.expr?.source ?? c.expr;
  // The analysis refuses an expression that can be missing unless the host allows it; so does its value.
  const present = (r: ScalarResult): ScalarResult => (r.kind === 'none' && !missing ? { kind: 'error', message: 'this number is missing', ...(original ? { span: original.span } : {}) } : r);
  // In the unsimplified graph no name is folded, so even a reference to `Single = 1` would never be proven a
  // constant. Fold against the prepared graph instead: `constantValue` checks that every name the expression
  // reads has a successful result in this session, so a name the budget broke still fails.
  const folded = c.expr && c.expr.kind !== 'num' && program !== prepared ? parseExpression(prepared, text, id, limits, constants, display, missing).expr : c.expr;
  const constant = constantValue(folded, limits, results);
  return {
    ...(c.string ? { string: true } : {}),
    ...(c.missing ? { missing: true } : {}),
    deps: c.deps,
    sourceDeps: c.sourceDeps,
    ...(constant === undefined ? {} : { constant }),
    diagnostics: c.diagnostics,
    evaluate() {
      if (!c.expr) return invalidExpression(c.diagnostics);
      // A bare name shows that name's own result, including its error message. A function's name here is a call to one with an error (#675).
      if (original?.kind === 'ref' && program.names.get(original.name)?.kind !== 'function') {
        const result = results.scalar(original.name);
        if (!display && result?.kind === 'string') return { kind: 'error', message: 'this is a string, not a number', span: original.span };
        return result ? present(result) : { kind: 'error', message: `unknown name "${original.name}"` };
      }
      return present((display ? evaluateDisplay : evaluateExpr)(c.expr, results.read, results.budget()));
    },
  };
}

/** The value of a folded expression, only if its source fits the host's step and nesting limits (#275) and reads no failed name. */
function constantValue(folded: Expr | undefined, limits: Limits, results: Pick<SessionResults, 'scalar'>): number | undefined {
  if (folded?.kind !== 'num' || (folded.sourceCost ?? 1) > limits.maxSteps || (folded.sourceDepth ?? 0) > limits.maxDepth * 5) return undefined;
  return folded.guards?.some(name => results.scalar(name)?.kind === 'error') ? undefined : folded.value;
}

/** What an expression that didn't compile gives. */
export const invalidExpression = ([diagnostic]: readonly Diagnostic[]): Extract<Result, { kind: 'error' }> =>
  ({ kind: 'error', message: diagnostic?.message ?? 'invalid expression', ...(diagnostic ? { span: diagnostic.span } : {}) });
