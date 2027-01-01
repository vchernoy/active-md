/**
 * The constant values in the metadata of inputs (#673): defaults, ranges and domains. Each can read the definitions above its
 * input, but not another input. All inputs of a document share one budget of steps.
 */
import { Budget } from './budget.js';
import { constant } from './builtins.js';
import { evaluateArray, evaluateExpr } from './evaluate-expression.js';
import type { ProgramDraft } from './program-draft.js';
import { notConstant, provenConstant } from './proven-constants.js';
import { growingProgram, simplifyExpression } from './simplify.js';
import type { Diagnostic, Expr, InputRecord, Limits, Program, Span } from './types.js';

/** The elements of an array of constants, before its length and the elements are checked. */
export type ConstantList = { numbers: readonly number[] } | { choices: readonly string[] | readonly InputRecord[] };

export type InputConstants = {
  /** The value of `expr`, or undefined with a problem. `role`: what it is for, as the message names it. */
  number(expr: Expr, role: string, problems: Diagnostic[]): number | undefined;
  text(expr: Expr, problems: Diagnostic[]): string | undefined;
  /** The values a domain lists, or undefined with a problem. `choices`: they may be strings or records, not only numbers. */
  list(expr: Expr, choices: boolean, problems: Diagnostic[]): ConstantList | undefined;
};

const literalNumber = (e: Expr): number | undefined => e.kind === 'num' ? e.value : e.kind === 'neg' && e.arg.kind === 'num' ? -e.arg.value : undefined;

export function createInputConstants(draft: ProgramDraft, limits: Limits): InputConstants {
  const maxDepth = limits.maxDepth * 5;
  const budget = Budget.metadata(limits.maxSteps, maxDepth);
  const prepared = growingProgram(draft.names, budget);
  const spent = (): boolean => budget.remaining() < 0;
  const tooManySteps = `the calculation took too many steps (limit ${limits.maxSteps})`;
  /** `expr` simplified with the definitions above, prepared; undefined once the budget is used up, which is then the problem. */
  const prepare = (expr: Expr, problems: Diagnostic[]): { program: Program; simplified: ReturnType<typeof simplifyExpression> } | undefined => {
    const program = prepared(draft.definitions);
    if (!spent()) return { program, simplified: simplifyExpression(program, draft.bind(expr), budget) };
    problems.push({ severity: 'error', span: expr.span, message: tooManySteps });
    return undefined;
  };
  return {
    number(expr, role, problems) {
      // Preserve literal metadata even under a restrictive evaluation budget.
      const literal = literalNumber(expr);
      if (literal !== undefined) return literal;
      const found = prepare(expr, problems);
      if (!found) return undefined;
      const { expr: proven, deps, constant: folded } = found.simplified;
      const proved = (): boolean => !spent() && (proven.sourceDepth ?? 0) <= maxDepth;
      if (folded !== undefined && proved()) return folded;
      // A closed expression the simplifier didn't fold: a comparison of records of unknown cost
      // (#328), or one that fails. Evaluate the prepared expression itself: its source still reads
      // names, which have no values here (#346). A value within the budget is a proven constant.
      const { source: _source, ...closed } = proven;
      const evaluated = !deps.size ? evaluateExpr(closed as Expr, () => undefined, budget) : undefined;
      if (evaluated?.kind === 'value' && proved()) return evaluated.value;
      problems.push({ severity: 'error', span: evaluated?.kind === 'error' ? evaluated.span ?? expr.span : expr.span,
        message: evaluated?.kind === 'error' ? evaluated.message : spent() ? tooManySteps : notConstant(role, deps, expr, draft.names, found.program.definitions, draft.modules) });
      return undefined;
    },
    text(expr, problems) {
      if (expr.kind === 'str') return expr.value;
      const found = prepare(expr, problems);
      if (!found) return undefined;
      const { expr: proven, deps } = found.simplified;
      if (!deps.size && proven.kind === 'str' && (proven.sourceDepth ?? 0) <= maxDepth && !spent()) return proven.value;
      problems.push({ severity: 'error', span: expr.span, message: spent() ? tooManySteps : 'a string default must be constant' });
      return undefined;
    },
    list(expr, choices, problems) {
      // Literal values need no evaluation, even under a restrictive budget.
      if (expr.kind === 'array') {
        if (choices && expr.items.length && expr.items.every(e => e.kind === 'str')) return { choices: Object.freeze(expr.items.map(e => (e as { value: string }).value)) };
        const numbers = expr.items.map(literalNumber);
        if (numbers.every(n => n !== undefined)) return { numbers };
      }
      const fail = (message: string, span: Span = expr.span): undefined => { problems.push({ severity: 'error', span, message }); };
      const found = prepare(expr, problems);
      if (!found) return undefined;
      const { expr: simplified, deps } = found.simplified;
      // Used up by this list: its names were left in place, so what it depends on isn't known.
      if (spent()) return fail(tooManySteps);
      if (deps.size) {
        const arrayInput = [...deps].find(d => draft.arrayInputs.some(i => i.name === d));
        return fail(arrayInput !== undefined ? `the domain depends on input "${arrayInput}"; input metadata must be a constant` : notConstant('domain', deps, expr, draft.names, found.program.definitions, draft.modules));
      }
      // Evaluate the proven expression (a branch the analysis decided is gone), reading constants' values.
      const { source: _source, sourceCost: _cost, guards: _guards, sourceDepth, ...proven } = simplified;
      if ((sourceDepth ?? 0) > maxDepth) return fail('a domain needs constant numbers proven within calc limits');
      const evaluated = evaluateArray(proven as Expr, name => {
        const value = draft.names.has(name) ? undefined : constant(name);
        return value === undefined ? provenConstant(name, draft.names, found.program.definitions) : { kind: 'value', value };
      }, budget, 'the domain');
      if (choices && evaluated.kind === 'array' && (evaluated.element === 'string' || evaluated.element === 'record')) return { choices: evaluated.items as readonly string[] | readonly InputRecord[] };
      if (evaluated.kind === 'error') return fail(evaluated.message, evaluated.span);
      if (evaluated.element !== undefined || spent()) return fail('a domain needs constant numbers proven within calc limits');
      return { numbers: evaluated.items as readonly number[] }; // the analysis has refused a missing one (#547)
    },
  };
}
