/** What the operators and functions of numbers give, and the errors of their operands. Nothing here evaluates an expression. */
import { failure } from './evaluation-error.js';
import type { Expr, ExprOf } from './types.js';
import { isNone, NONE, type Maybe } from './values.js';

export function finite(x: number, expr: Expr): number {
  if (!Number.isFinite(x)) throw failure('result is not a finite number', expr.span);
  return x;
}

export const negated = (v: Maybe): Maybe => (isNone(v) ? v : -v);

/** Both operands are evaluated, so an error in either is the result; then a missing one makes the result missing. */
export function arithmetic(expr: ExprOf<'bin'>, a: Maybe, b: Maybe): Maybe {
  // Dividing by zero is an error whatever is divided (#547).
  if (isNone(a) && b === 0 && (expr.op === '/' || expr.op === '%')) return binary(expr, 0, 0);
  return isNone(a) || isNone(b) ? NONE : binary(expr, a, b);
}

export function binary(expr: ExprOf<'bin'>, a: number, b: number): number {
  switch (expr.op) {
    case '==': return Number(a === b);
    case '!=': return Number(a !== b);
    case '<': return Number(a < b);
    case '<=': return Number(a <= b);
    case '>': return Number(a > b);
    case '>=': return Number(a >= b);
    case 'and': return Number(a !== 0 && b !== 0);
    case 'or': return Number(a !== 0 || b !== 0);
    case '+': return finite(a + b, expr);
    case '-': return finite(a - b, expr);
    case '*': return finite(a * b, expr);
    case '/':
      if (b === 0) throw failure('division by zero', expr.span);
      return finite(a / b, expr);
    case '%':
      if (b === 0) throw failure('remainder of division by zero', expr.span);
      return finite(a % b, expr);
    case '^': {
      const r = a ** b;
      if (Number.isNaN(r)) throw failure('a negative number to a fractional power', expr.span);
      return finite(r, expr);
    }
    // Membership is evaluated over the array before this (#423); a number on the right is a bug in a hand-built tree.
    case 'in': throw failure('in needs an array on the right', expr.right.span);
  }
}
