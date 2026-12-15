import { expect, it } from 'vitest';
import { DEFAULT_LIMITS, evaluateExpr, parse, type Expr, type Program, type Result } from '../src/index.js';
import { Budget } from '../src/evaluate.js';

// Error guards inspect result kinds too; count numeric value reads, not metadata lookups.
const source = 'input filing = 1 in 1..2\nxs = if filing == 1 then [10, 20] else [30, 40]\n';
function expression(program: Program, name: string): Expr {
  const definition = program.definitions.find(definition => definition.name === name);
  if (definition?.kind !== 'value') throw new Error('Expected a scalar reader');
  return definition.expr;
}

it('reads a conditional document array once inside a loop calling a function (#481)', () => {
  const program = parse([{ id: 'cache', text: source + 'fn item(i) xs[i]\nout = sum(for i in [0, 1] do item(i))' }]);
  expect(program.diagnostics).toEqual([]);
  for (const filing of [1, 2]) {
    let reads = 0;
    const lookup = (name: string): Result | undefined => {
      if (name !== 'filing') return undefined;
      return { kind: 'value', get value() { reads++; return filing; } };
    };
    expect(evaluateExpr(expression(program, 'out'), lookup)).toEqual({ kind: 'value', value: filing === 1 ? 30 : 70 });
    expect(reads).toBe(1);
  }
});

it('shares successful named arrays across scalar readers in one pass, then reads new inputs in a fresh pass', () => {
  const program = parse([{ id: 'cache', text: source + 'first = xs[0]\nlast = xs[1]' }]);
  expect(program.diagnostics).toEqual([]);
  let filing = 1;
  let reads = 0;
  const lookup = (name: string): Result | undefined => {
    if (name !== 'filing') return undefined;
    return { kind: 'value', get value() { reads++; return filing; } };
  };
  const pass = new Budget(DEFAULT_LIMITS.maxSteps);
  expect(evaluateExpr(expression(program, 'first'), lookup, pass)).toEqual({ kind: 'value', value: 10 });
  expect(evaluateExpr(expression(program, 'last'), lookup, pass)).toEqual({ kind: 'value', value: 20 });
  expect(reads).toBe(1);

  filing = 2;
  const next = new Budget(DEFAULT_LIMITS.maxSteps);
  expect(evaluateExpr(expression(program, 'last'), lookup, next)).toEqual({ kind: 'value', value: 40 });
  expect(evaluateExpr(expression(program, 'first'), lookup, next)).toEqual({ kind: 'value', value: 30 });
  expect(reads).toBe(2);
});
