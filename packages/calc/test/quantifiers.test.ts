/* Quantifiers over truth arrays (#699): all(xs) and any(xs), strict, with "not 0" as truth, as in a condition. */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string, maxSteps = DEFAULT_LIMITS.maxSteps) => parse([{ id: 'b', text }], { ...DEFAULT_LIMITS, maxSteps });
const num = (value: number) => ({ kind: 'value', value });
const found = (p: Program) => p.diagnostics.map(d => ({ severity: d.severity, message: d.message, line: d.span.line, column: d.span.column }));
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(found(p), text).toEqual([]);
  return createSession(p).get('v');
}

describe('all and any', () => {
  it('reads truth as "not 0", with all([]) 1 and any([]) 0', () => {
    expect([v('all([1, 1])'), v('all([1, 0])'), v('any([0, 0])'), v('any([0, 1])')]).toEqual([num(1), num(0), num(0), num(1)]);
    expect([v('all([2, -0.5])'), v('any([0, -3])')]).toEqual([num(1), num(1)]);
    expect([v('all([])'), v('any([])'), v('all(range(5, 1))'), v('any(for x in [1, 2] if x > 5 then x)')]).toEqual([num(1), num(0), num(1), num(0)]);
  });

  it('reads comparisons from for, a function parameter and a record column', () => {
    const terms = 'terms = [1, 3, 5]';
    expect(v('all(for i in range(1, len(terms) - 1) do terms[i] > terms[i - 1])', terms)).toEqual(num(1));
    expect(v('both(terms)', `${terms}\nfn both(xs) all(xs) and not any(for x in xs do x < 0)`)).toEqual(num(1));
    expect(v('any(for r in rows do r.bal < 0)', 'rows = [{ bal: 1 }, { bal: -1 }]')).toEqual(num(1));
  });

  it('follows its inputs', () => {
    const s = createSession(program('input n = 2 in 0..5\nok = all(for x in range(1, n) do x < 3)\nsome = any(for x in range(1, n) do x > 3)'));
    expect([s.get('ok'), s.get('some')]).toEqual([num(1), num(0)]);
    s.set('n', 4);
    expect([s.get('ok'), s.get('some')]).toEqual([num(0), num(1)]);
    s.set('n', 0);
    expect([s.get('ok'), s.get('some')]).toEqual([num(1), num(0)]);
  });

  it('is strict: every element is computed, so a later error is not hidden', () => {
    for (const f of ['all', 'any']) {
      const s = createSession(program(`input d = 0\nv = ${f}([${f === 'all' ? 0 : 1}, 1 / d])`));
      expect(s.get('v'), f).toMatchObject({ kind: 'error', message: 'division by zero', span: { line: 2 } });
    }
  });

  it('works in assert, which folds it', () => {
    expect(found(program('xs = [1, 2]\nassert all(for x in xs do x > 0)\nassert any([])'))).toEqual([
      { severity: 'error', message: 'assertion failed', line: 3, column: 8 },
    ]);
  });
});

describe('all and any: types and missing numbers', () => {
  it('is known to be 0 or 1 by the index analysis', () => {
    const prelude = 'input n = 1 in 0..100\nys = range(1, n)';
    expect(found(program(`${prelude}\nv = [5, 6][any(ys)]`))).toEqual([]);
    expect(found(program(`${prelude}\nv = [5, 6][all(ys) + 5]`))).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringContaining('always outside') })]);
  });

  it.each(['all', 'any'])('%s needs an array of numbers, at the argument', f => {
    for (const [argument, message] of [
      ['1', `${f} needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is a number`],
      ['["a"]', `${f} needs an array of numbers; this is an array of strings`],
    ]) {
      expect(found(program(`v = ${f}(${argument})`))).toEqual([{ severity: 'error', message, line: 1, column: 9 }]);
    }
    expect(found(program(`v = ${f}([{ a: 1 }])`))[0]).toMatchObject({ column: 9, message: expect.stringContaining(`${f}(for r in … do r.a)`) });
    expect(found(program(`v = ${f}([[1]])`))[0]).toMatchObject({ column: 9, message: expect.stringContaining('array of arrays') });
    expect(found(program(`fn g(xs) ${f}(xs)\nv = g(["a"])`))[0]).toMatchObject({ severity: 'error', line: 2 });
    expect(found(program(`v = ${f}([1], [2])`))).toEqual([{ severity: 'error', message: `${f} takes 1 argument, got 2`, line: 1, column: 5 }]);
  });

  it.each(['all', 'any'])('%s rejects a missing element; handle it first', f => {
    expect(found(program(`xs = [1, none]\nv = ${f}(xs)`))).toEqual([{
      severity: 'error', line: 2, column: 9,
      message: `an element of "xs" can be missing, and ${f} needs numbers; leave the missing ones out first, such as ${f}(for x in xs if not isNone(x) then x)`,
    }]);
    expect(v(`${f}(for x in [1, none] if not isNone(x) then x)`)).toEqual(num(1));
  });

  it('gives a number, so it can be a condition', () => {
    expect(v('if all([1]) and not any([0]) then "yes" else "no"')).toEqual({ kind: 'string', value: 'yes' });
  });
});

describe('all and any: names and budgets', () => {
  it('leaves the names to documents', () => {
    expect(v('all + any', 'all = 1\nany = 2')).toEqual(num(3));
    expect(v('all(2)', 'fn all(x) x * 10')).toEqual(num(20));
    expect(v('all.total', 'module m {\n  input x = 1\n  total = x\n  export {total}\n}\nmodule all = m with {x: 4}')).toEqual(num(4));
  });

  it('charges a step per element', () => {
    const text = 'v = all(range(1, 5000))';
    expect(createSession(program(text)).get('v')).toEqual(num(1));
    for (const f of ['all', 'any']) {
      const tight = createSession(program(`v = ${f}(range(1, 5000))`), { ...DEFAULT_LIMITS, maxSteps: 6000 });
      expect(tight.get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
    }
  });
});
