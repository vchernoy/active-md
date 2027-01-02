/**
 * Checks an assertion (#553) against the complete program, within its own budget. It must fold to a constant: nonzero passes
 * and says nothing; 0, an error value or a live result is a positioned error. A budget that runs out leaves it unchecked,
 * with a warning. Nothing is added to the program: an assertion is never evaluated for readers and never narrows what later
 * code knows.
 */
import { Budget } from './budget.js';
import { evaluateDisplay } from './evaluate-expression.js';
import { fullName } from './internal-names.js';
import { checkIndexes } from './lengths.js';
import { pageStepsUsed } from './page-steps.js';
import { inputBehind, provenConstant } from './proven-constants.js';
import { simplifyExpression } from './simplify.js';
import type { Diagnostic, Expr, Limits, Program, Result, Span } from './types.js';

/** A statement `assert expr, "message"` whose names and calls are right, with its calls linked. */
export type Assertion = { readonly expr: Expr; readonly span: Span; readonly message?: string };

/** With a message (#595), a failure says it first and the detail after it in parentheses. */
export function checkAssertion(program: Program, a: Assertion, limits: Limits): Diagnostic[] {
  const { expr } = a;
  const error = (message: string, span = expr.span): Diagnostic[] => [{ severity: 'error', span, message }];
  const head = `assertion failed${a.message === undefined ? '' : `: ${visible(a.message)}`}`;
  const result = fold(program, expr, limits);
  switch (result.kind) {
    case 'number': return result.value !== 0 ? [] : error(`${head}${comparedSides(program, expr, limits)}`);
    case 'live': return error(`assert needs a constant expression; this one depends on ${liveCause(program, result.deps)}`);
    case 'error': {
      // An index outside its array is reported with the length analysis's wording (CALC-NESTED "Checks").
      const index = /^(index |an index must)/.test(result.message) ? checkIndexes(program, expr).find(d => d.severity === 'error') : undefined;
      const { message, span } = index ?? result;
      // Inside a function, the error is at the assertion; the message says where (#286).
      const within = span && span.block === expr.span.block && span.start >= expr.span.start && span.end <= expr.span.end;
      return error(a.message === undefined ? `${head}: ${message}` : `${head} (${message})`, within ? span : expr.span);
    }
    case 'string': case 'unchecked':
      return [{ severity: 'warning', span: a.span, message: `the assertion could not be checked within calc limits (${pageStepsUsed() >= 1 ? 'of the whole page' : `${limits.maxSteps} steps`})` }];
  }
}

type Folded = { kind: 'number'; value: number } | { kind: 'string'; value: string }
  | Extract<Result, { kind: 'error' }>
  /** It reads a name that is not a proven constant. */
  | { kind: 'live'; deps: ReadonlySet<string> }
  /** The budget ran out. */
  | { kind: 'unchecked' };

/** The constant that `expr` is. */
function fold(program: Program, expr: Expr, limits: Limits): Folded {
  const maxDepth = limits.maxDepth * 5;
  // Simplification proves most assertions without running them; it has a budget of its own.
  const trial = new Budget(limits.maxSteps, maxDepth);
  const result = simplifyExpression(program, expr, trial);
  if (trial.remaining() >= 0) {
    if (result.constant !== undefined && (result.expr.sourceDepth ?? 0) <= maxDepth) return { kind: 'number', value: result.constant };
    if (result.deps.size) return { kind: 'live', deps: result.deps };
  }
  // Otherwise run it as written, within the assertion's own budget, reading the proven constants.
  // A document name that is not one makes it live.
  let live: string | undefined;
  const budget = new Budget(limits.maxSteps, maxDepth);
  const evaluated = evaluateDisplay(expr, name => {
    if (!program.names.has(name)) return undefined;
    const value = provenConstant(name, program.names, program.definitions);
    if (value) return value;
    live ??= name;
    return { kind: 'error', message: `"${name}" is not a constant` };
  }, budget);
  if (live !== undefined) return { kind: 'live', deps: new Set([live]) };
  if (budget.remaining() < 0 || (evaluated.kind === 'error' && /^the calculation (took too many steps|is nested too deeply)/.test(evaluated.message))) return { kind: 'unchecked' };
  if (evaluated.kind === 'none') return { kind: 'error', message: 'the result is missing', span: expr.span };
  return evaluated.kind === 'value' ? { kind: 'number', value: evaluated.value } : evaluated;
}

/** What makes an assertion live, as its error names it. */
function liveCause(program: Program, deps: ReadonlySet<string>): string {
  const input = [...deps].find(d => program.arrayInputs?.some(i => i.name === d))
    ?? [...deps].map(d => inputBehind(d, program.names, program.definitions)).find(n => n !== undefined);
  return input !== undefined ? `input "${input}"` : `"${fullName([...deps][0]!, program.modules)}", which is not a proven constant`;
}

/** What each side of a failed comparison is, when both are constants. */
function comparedSides(program: Program, e: Expr, limits: Limits): string {
  if (e.kind !== 'bin' || !['==', '!=', '<', '<=', '>', '>='].includes(e.op)) return '';
  const describe = (side: Expr): string | undefined => {
    const result = fold(program, side, limits);
    return result.kind === 'number' ? `${result.value}` : result.kind === 'string' ? quoted(result.value) : undefined;
  };
  const left = describe(e.left), right = describe(e.right);
  return left !== undefined && right !== undefined ? ` (the left side is ${left}, the right side is ${right})` : '';
}

/** A string for a one-line diagnostic: bounded and unambiguous, without splitting a surrogate pair. */
function quoted(text: string): string {
  const chars = Array.from(text);
  const shown = visible(JSON.stringify(chars.slice(0, 64).join('')));
  return chars.length > 64 ? shown + '…' : shown;
}

/** Text as one unambiguous line: control characters, line separators and bidirectional controls are written as escapes. */
function visible(text: string): string {
  return text.replace(/[\u0000-\u001f]/g, c => JSON.stringify(c).slice(1, -1))
    .replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}
