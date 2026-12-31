/*
 * fold and scan (#451, docs/CALC-LOOPS.md): `fold s = init for x in xs do e` gives the final state;
 * `scan …` gives the array of states after each element. The state is a number in this slice.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const num = (value: number) => ({ kind: 'value', value });
const arr = (items: number[]) => ({ kind: 'array', items });
const get = (p: Program, name: string) => createSession(p).get(name);
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return get(p, 'v');
}
function onlyError(text: string) {
  const found = errors(program(text));
  expect(found, text).toHaveLength(1);
  return { message: found[0]!.message, line: found[0]!.span!.line, column: found[0]!.span!.column };
}

describe('loops: values', () => {
  it('folds to the final state', () => {
    expect(v('fold s = 0 for x in [1, 2, 3] do s + x')).toEqual(num(6));
    expect(v('fold p = 1 for x in range(1, 5) do p * x')).toEqual(num(120));
    // A running balance with a deposit each year.
    expect(v('fold b = 1000 for r in [10, -50, 100] do b * (1 + r / 100) + 100')).toEqual(num(((1000 * 1.1 + 100) * 0.5 + 100) * 2 + 100));
    // The step can ignore the element or the state.
    expect(v('fold last = 0 for x in [4, 7, 9] do x')).toEqual(num(9));
  });

  it('scans to the state after each element, without the initial value', () => {
    expect(v('scan s = 0 for x in [1, 2, 3] do s + x')).toEqual(arr([1, 3, 6]));
    const p = program('xs = [5, 1, 4]\nrun = scan m = 0 for x in xs do max(m, x)\nlast = run[2]\nn = len(run)\ntotal = sum(run)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect([s.get('run'), s.get('last'), s.get('n'), s.get('total')]).toEqual([arr([5, 5, 5]), num(5), num(3), num(15)]);
  });

  it('gives the initial value or [] over an empty source', () => {
    const empty = 'for x in [1] if x > 5 then x';
    expect(v(`fold s = 42 for x in ${empty} do s + x`)).toEqual(num(42));
    expect(v(`len(scan s = 42 for x in ${empty} do s + x)`)).toEqual(num(0));
    expect(v('fold s = 7 for x in [] do s + x')).toEqual(num(7));
  });

  it('follows inputs, lengths included', () => {
    const p = program('input n = 3 in 0..100\ninput r = 10 in 0..20\nbal = fold b = 100 for y in range(1, n) do b * (1 + r / 100)\nyears = scan b = 100 for y in range(1, n) do b * (1 + r / 100)\ncount = len(years)');
    expect(p.diagnostics).toEqual([]);
    expect([...p.definitions.find(d => d.name === 'bal')!.deps].sort()).toEqual(['n', 'r']);
    const s = createSession(p);
    expect((s.get('bal') as { value: number }).value).toBeCloseTo(133.1);
    s.set('n', 0);
    expect([s.get('bal'), s.get('count')]).toEqual([num(100), num(0)]);
    s.set('n', 10);
    expect(s.get('count')).toEqual(num(10));
  });

  it('nests, and works in blocks, functions, for bodies and if branches', () => {
    // A fold in a fold's step: the inner state and element are its own.
    expect(v('fold s = 0 for x in [1, 2] do s + fold t = 0 for y in range(1, x) do t + y')).toEqual(num(1 + 3));
    expect(v('{ xs = scan s = 0 for x in [1, 2, 3] do s + x; sum(xs) }')).toEqual(num(10));
    expect(v('total([1, 2, 3])', 'fn total(xs) fold s = 0 for x in xs do s + x')).toEqual(num(6));
    expect(v('sum(cum([1, 2, 3]))', 'fn cum(xs) scan s = 0 for x in xs do s + x')).toEqual(num(10));
    expect(v('compound(100, 10, 2)', 'fn compound(p, r, n) fold b = p for y in range(1, n) do b * (1 + r / 100)')).toMatchObject({ value: expect.closeTo(121) });
    // In a for body, an if in the step still needs its else (the loop gives a state for every element).
    expect(v('sum(for n in [2, 3] do fold s = 0 for x in range(1, n) do if x > 1 then s + x else s)')).toEqual(num(2 + 5));
    expect(v('sum(if 1 then scan s = 0 for x in [1, 2] do s + x else [0])')).toEqual(num(4));
  });
});

describe('loops: in bindings', () => {
  it('evaluates a loop written in a binding, such as :value[…]', () => {
    const p = program('xs = [1, 2, 3]');
    const s = createSession(p);
    expect(s.compile('fold t = 0 for x in xs do t + x').evaluate()).toEqual(num(6));
    expect(s.compile('sum(scan t = 0 for x in xs do t + x)').evaluate()).toEqual(num(10));
  });
});

describe('loops: constants', () => {
  it('folds a closed fold to a constant, usable in input metadata', () => {
    const p = program('total = fold s = 0 for x in [1, 2, 3] do s + x\ninput n = 1 in 0..total');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs[0]?.range).toEqual({ min: 0, max: 6 });
    expect(program('top = len(scan s = 0 for x in [1, 2] do s + x)\ninput n = 1 in 0..top').inputs[0]?.range).toEqual({ min: 0, max: 2 });
  });
});

describe('loops: scope', () => {
  it('shows the state and the element only in the step', () => {
    expect(onlyError('v = fold s = 0 for x in [1] do s + x\nw = s')).toEqual({ message: 'unknown name "s"; "s" is local to the fold on line 1', line: 2, column: 5 });
    expect(onlyError('v = sum(scan s = 0 for x in [1] do s + x) + x')).toMatchObject({ message: 'unknown name "x"; "x" is local to the scan on line 1' });
    // The initial value and the source are read outside the loop.
    expect(onlyError('v = fold s = s for x in [1] do s + x')).toMatchObject({ message: expect.stringMatching(/^unknown name "s"/), line: 1, column: 14 });
    expect(onlyError('v = fold s = 0 for x in [x] do s + x')).toMatchObject({ message: expect.stringMatching(/^unknown name "x"/), line: 1, column: 26 });
  });

  it('needs different names for the state and the element', () => {
    expect(onlyError('v = fold s = 0 for s in [1] do s')).toEqual({ message: 'the state and the element need different names: fold s = initial for x in array do step', line: 1, column: 20 });
  });

  it('shadows outer names in the step only', () => {
    expect(v('fold s = s * 10 for x in [x] do s + x', 's = 1\nx = 5')).toEqual(num(15));
    expect(v('fold s = 0 for x in [1, 2] do s + x + y', 'y = 100')).toEqual(num(203));
  });
});

describe('loops: types', () => {
  it('needs a number initial value and step, and an array source', () => {
    // An array state is supported since CALC-NESTED milestone 4c (nested-arrays.test.ts); its step must give the same type.
    expect(onlyError('v = len(fold s = [1] for x in [1] do 2)')).toEqual({ message: 'each step of fold gives the next state, an array of numbers like the initial value; this is a number', line: 1, column: 38 });
    // A record state is supported since #482; its step must give the same record (loop-records.test.ts).
    expect(onlyError('v = fold s = { a: 1 } for x in [1] do 1')).toEqual({ message: 'each step of fold gives the next state, a record { a } like the initial value; this is a number', line: 1, column: 39 });
    expect(onlyError('v = len(scan s = 0 for x in [1] do [x])')).toEqual({ message: 'each step of scan gives the next state, a number; this is an array', line: 1, column: 36 });
    expect(onlyError('v = fold s = 0 for x in 5 do s + x')).toEqual({ message: 'fold needs an array after "in", such as [1, 2, 3] or range(1, 10); this is a number', line: 1, column: 25 });
    expect(onlyError('v = len(scan s = 0 for x in 5 do s + x)')).toMatchObject({ message: expect.stringMatching(/^scan needs an array after "in"/) });
    // A fold is a number; a scan is an array.
    expect(onlyError('v = len(fold s = 0 for x in [1] do s + x)')).toMatchObject({ message: expect.stringMatching(/^len needs an array/) });
    expect(onlyError('v = 1 + scan s = 0 for x in [1] do s + x')).toMatchObject({ message: expect.stringMatching(/is an array/) });
  });

  it('checks types in function bodies too', () => {
    expect(errors(program('fn f(xs) fold s = [1] for x in xs do s'))).toEqual([]);
    expect(errors(program('fn f(xs) fold s = [1] for x in xs do 2')).map(d => d.message)).toEqual([expect.stringMatching(/^each step of fold gives the next state, an array like the initial value; this step is a number/)]);
    expect(errors(program('fn f(xs) fold s = 0 for x in xs do [s]')).map(d => d.message)).toEqual(['each step of fold gives the next state, a number like the initial value; this is an array']);
    expect(errors(program('fn f(n) fold s = 0 for x in n do s + x\nv = f(3)')).length).toBeGreaterThan(0);
  });

  it('needs an else in the step', () => {
    expect(onlyError('v = fold s = 0 for x in [1, 2] do if x > 1 then s + x')).toMatchObject({ message: 'expected "else": an if needs both branches, if condition then a else b' });
    // Also inside a for body, where an if without else would otherwise skip the element.
    expect(onlyError('v = sum(for n in [2] do fold s = 0 for x in [1] do if x > 1 then s)')).toMatchObject({ message: expect.stringMatching(/^expected "else"/) });
  });
});

describe('loops: fold and scan are still names', () => {
  it('reads them as names and function names', () => {
    expect(v('fold + scan', 'fold = 2\nscan = 3')).toEqual(num(5));
    expect(v('fold(4)', 'fn fold(x) x * 2')).toEqual(num(8));
    expect(v('scan * 2', 'scan = 3')).toEqual(num(6));
    // `==` is a comparison, not a loop.
    expect(v('if fold == 2 then 1 else 0', 'fold = 2')).toEqual(num(1));
  });
});

describe('loops: limits', () => {
  it('charges a step and the body per element', () => {
    const text = 'input n = 10 in 0..10000\nv = fold s = 0 for i in range(1, n) do s + i';
    const tight = createSession(program(text), { ...DEFAULT_LIMITS, maxSteps: 200 });
    expect(tight.get('v')).toEqual(num(55));
    tight.set('n', 10000);
    expect(tight.get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });

  it('stays within the array limit', () => {
    expect(get(program('v = len(scan s = 0 for i in range(1, 20000) do s + i)'), 'v')).toMatchObject({ kind: 'error', message: expect.stringContaining('limit 10000') });
    expect(get(program('v = len(scan s = 0 for i in range(1, 10000) do s + i)'), 'v')).toEqual(num(10000));
  });
});

describe('loops: newlines and syntax', () => {
  it('continues before for, in and do', () => {
    expect(v('fold s = 0\n  for x in [1, 2, 3]\n  do s + x')).toEqual(num(6));
    expect(v('fold s = 0 for x\n  in [1, 2]\n  do s + x')).toEqual(num(3));
  });

  it('reports malformed loops', () => {
    expect(onlyError('v = fold s = 0 x in [1] do s')).toMatchObject({ message: expect.stringMatching(/^expected "for" after the initial value/) });
    expect(onlyError('v = fold s = 0 for 1 in [1] do s')).toMatchObject({ message: expect.stringMatching(/^expected a name or a pattern \{ … \} after "for"/) });
    expect(onlyError('v = fold s = 0 for x of [1] do s')).toMatchObject({ message: expect.stringMatching(/^expected "in" after "for x"/) });
    expect(onlyError('v = fold s = 0 for x in [1] s + x')).toMatchObject({ message: expect.stringMatching(/^expected "do" before the step/) });
  });
});

describe('loops: errors at evaluation', () => {
  it('makes an error in one step the error of the loop', () => {
    const p = program('input d = 0 in 0..2\nv = fold s = 0 for x in [1, 2] do s + x / d');
    expect(get(p, 'v')).toMatchObject({ kind: 'error', message: 'division by zero' });
    const s = createSession(p);
    s.set('d', 1);
    expect(s.get('v')).toEqual(num(3));
  });
});
