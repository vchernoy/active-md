/* Missing numbers (#547) at the boundary with hosts: results, compiled expressions, rows, actions, change sets. */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, parseExpression, type RowsSpec } from '../src/index.js';

const TEXT = `input n = 0 in 0..3
input y = 5 in 0..10
input ys = [1, 2]
input r = { a: 1, b: 2 }
x = if n == 0 then none else n
xs = [1, x, 3]
rows = for i in range(1, 3) do { i: i, v: if i == n then none else i, vs: [i, x] }
grid = [[x], [2, 3]]
rec = { v: x, w: 1 }
big = x ?? 0`;
const session = (text: string) => createSession(parse([{ id: 'b', text }]));
const open = () => {
  const p = parse([{ id: 'b', text: TEXT }]);
  expect(p.diagnostics).toEqual([]);
  return createSession(p);
};
const NEEDED = '"x" can be missing, and a value is needed here; use x ?? 0, or test isNone(x) first';

describe('results', () => {
  it('give { kind: none } for a name, and null inside an array', () => {
    const s = open();
    expect(s.get('x')).toEqual({ kind: 'none' });
    expect(s.get('rec.v')).toEqual({ kind: 'none' });
    expect(s.get('rec')).toEqual({ kind: 'record', fields: ['v', 'w'] });
    expect(s.get('xs')).toEqual({ kind: 'array', items: [1, null, 3] });
    expect(s.get('grid')).toEqual({ kind: 'array', element: 'array', items: [[null], [2, 3]] });
    expect(s.set('n', 2)).toBeUndefined();
    expect(s.get('rows')).toEqual({ kind: 'array', element: 'record', items: [{ i: 1, v: 1, vs: [1, 2] }, { i: 2, v: null, vs: [2, 2] }, { i: 3, v: 3, vs: [3, 2] }] });
    expect(s.get('x')).toEqual({ kind: 'value', value: 2 });
    expect(evaluate(s.program).get('x')).toEqual({ kind: 'none' });
    expect([...s.program.optional!]).toEqual(['x', 'xs', 'rows', 'grid', 'rec.v']);
  });

  it('are frozen, and hold null only for a missing number', () => {
    const s = open();
    const xs = s.get('xs'), rows = s.get('rows');
    expect(Object.isFrozen(xs) && xs?.kind === 'array' && Object.isFrozen(xs.items)).toBe(true);
    expect(rows?.kind === 'array' && rows.items.every(r => Object.isFrozen(r))).toBe(true);
    for (const v of s.allInputValues().values()) expect(JSON.stringify(v)).not.toContain('null');
  });

  it('take part in change sets', () => {
    const s = open();
    const heard: string[][] = [];
    s.subscribe(changed => heard.push([...changed].sort()));
    for (const name of ['xs', 'grid', 'rows']) s.get(name);
    s.set('n', 1); // none → 1
    s.set('n', 0); // 1 → none
    expect(heard).toEqual([['grid', 'n', 'rec.v', 'rows', 'x', 'xs', 'big'].sort(), ['grid', 'n', 'rec.v', 'rows', 'x', 'xs', 'big'].sort()]);
    // Missing before and after is no change.
    const t = createSession(parse([{ id: 'b', text: 'input n = 0 in 0..3\nx = if n < 2 then none else n\nxs = [x]' }]));
    t.get('xs');
    let changed: string[] = [];
    t.subscribe(c => { changed = [...c]; });
    t.set('n', 1);
    expect(changed).toEqual(['n']);
  });
});

describe('compiled expressions', () => {
  it('refuse one that can be missing, by default', () => {
    const s = open();
    for (const compile of [s.compile, s.compileDisplay]) {
      const c = compile('x');
      expect(c.diagnostics).toEqual([{ severity: 'error', message: NEEDED, span: { block: 'expression', start: 0, end: 1, line: 1, column: 1 } }]);
      expect(c.evaluate()).toMatchObject({ kind: 'error', message: NEEDED });
      expect([...c.deps]).toEqual(['x']);
      expect(c.constant).toBeUndefined();
      expect(compile('x ?? 1').evaluate()).toEqual({ kind: 'value', value: 1 });
      expect(compile('big').evaluate()).toEqual({ kind: 'value', value: 0 });
    }
    // Also while it has a value: the answer is about every input.
    s.set('n', 3);
    expect(s.compile('x').evaluate().kind).toBe('error');
    expect(s.compile('rec.v + 1').diagnostics[0]?.message).toBe('this number can be missing because "rec.v" can be missing, and a value is needed here; give it a value with ??, or name it and test isNone(name) first');
    expect(s.compile('x > 1').diagnostics[0]?.message).toContain(`"x" can be missing, and ">" can't compare a missing number`);
    expect(s.compile('none').diagnostics[0]?.message).toBe('none is a missing number, and a value is needed here');
    expect(s.compile('if isNone(x) then 0 else x').evaluate()).toEqual({ kind: 'value', value: 3 });
  });

  it('give { kind: none } to a host that asks for it', () => {
    const s = open();
    const c = s.compile('x', undefined, undefined, { missing: true }), d = s.compileDisplay('rec.v * 2', undefined, undefined, { missing: true });
    expect([c.diagnostics, c.missing, c.evaluate(), d.missing, d.evaluate()]).toEqual([[], true, { kind: 'none' }, true, { kind: 'none' }]);
    s.set('n', 2);
    expect([c.evaluate(), d.evaluate()]).toEqual([{ kind: 'value', value: 2 }, { kind: 'value', value: 4 }]);
    expect(s.compile('y + 1', undefined, undefined, { missing: true })).not.toHaveProperty('missing');
    // A decision on a missing number stays an error.
    expect(s.compile('x > 1', undefined, undefined, { missing: true }).diagnostics).toHaveLength(1);
    expect(s.compile('n * k', undefined, new Map([['k', 3]]), { missing: true }).evaluate()).toEqual({ kind: 'value', value: 6 });
  });

  it('never fold a constant past the analysis', () => {
    const s = createSession(parse([{ id: 'b', text: 'x = if 1 then 5 else none\nz = none' }]));
    expect(s.compile('x').constant).toBeUndefined();
    expect(s.compile('x', undefined, undefined, { missing: true })).toMatchObject({ constant: 5, missing: true });
    expect(s.compile('z', undefined, undefined, { missing: true }).constant).toBeUndefined();
    expect(s.compile('z ?? 2').constant).toBe(2);
    expect(parseExpression(s.program, 'x').expr).toBeUndefined();
  });

  it('check an expression with none over a document without one', () => {
    const s = createSession(parse([{ id: 'b', text: 'input n = 0\nfn f(v) v > 1\nfn g(v) v + 1' }]));
    expect(s.compile('f(none)').diagnostics[0]?.message).toContain('in f(…): "v" can be missing');
    expect(s.compile('g(none)').diagnostics).toHaveLength(1);
    expect(s.compile('g(none) ?? n').evaluate()).toEqual({ kind: 'value', value: 0 });
  });

  it('work under a budget that runs the unsimplified program', () => {
    const p = parse([{ id: 'b', text: `${TEXT}\nslow = sum(range(1, 5000)) + (x ?? 1)` }]);
    const s = createSession(p, { maxSourceLength: 10_000, maxDefinitions: 100, maxSteps: 400, maxDepth: 200 });
    expect(s.program).not.toBe(p);
    expect(s.get('x')).toEqual({ kind: 'none' });
    expect(s.compile('x').diagnostics[0]?.message).toBe(NEEDED);
    expect(s.compile('x', undefined, undefined, { missing: true }).evaluate()).toEqual({ kind: 'none' });
  });
});

describe('generated rows', () => {
  const problems = (spec: RowsSpec) => open().compileRows(spec).problems.map(p => [p.part, p.diagnostic.message]);
  it('may hold a missing number, but not show it or stop on it', () => {
    const s = open();
    s.set('n', 2);
    const rows = s.compileRows({ rows: 'rows', cells: ['row.i', 'row.v', 'row.v ?? 0'] });
    expect(rows.problems.map(p => [p.part, p.diagnostic.message])).toEqual([[1, '"row.v" can be missing, and a value is needed here; use row.v ?? 0, or test isNone(row.v) first']]);
    expect(rows.evaluate(5).cells.map(r => r.map(c => (c.kind === 'value' ? c.value : c.kind)))).toEqual([[1, 'error', 1], [2, 'error', 0], [3, 'error', 3]]);
    expect(problems({ rows: 'rows', cells: ['row.i'], until: 'row.v > 2' })).toEqual([['until', `"row.v" can be missing, and ">" can't compare a missing number; use row.v ?? 0, or test isNone(row.v) first`]]);
    expect(problems({ rows: 'rows', cells: ['row.i'], until: 'isNone(row.v)' })).toEqual([]);
    expect(problems({ rows: 'xs', cells: ['row'] })).toHaveLength(1);
    expect(problems({ rows: 'xs', cells: ['row ?? 0'] })).toEqual([]);
  });

  it('still checks the other cells and stop condition when one cell is invalid', () => {
    const s = open();
    const spec = { from: '1', next: 'row + 1', cells: ['if 1 then 5 else none', 'unknownName'] };
    const rows = s.compileRows(spec);
    expect(rows.problems.map(p => p.part)).toEqual([0, 1]);
    expect(rows.evaluate(1).cells[0]?.map(c => c.kind)).toEqual(['error', 'error']);
    const chain = s.compileRows({ ...spec, until: 'x > 2' });
    expect(chain.problems.map(p => p.part)).toContain('until');
    expect(chain.evaluate(1).end).toMatchObject({ kind: 'error', part: 'until' });
  });

  it('follow a chain until a row can be missing', () => {
    // b is missing from the second row on, a from the third.
    const chain = { from: '{ a: 1, b: 1 }', next: '{ a: row.b, b: none }' };
    expect(problems({ ...chain, cells: ['row.a', 'row.a ?? 0'] })).toEqual([[0, '"row.a" can be missing, and a value is needed here; use row.a ?? 0, or test isNone(row.a) first']]);
    expect(problems({ from: '1', next: 'if row > 2 then none else row + 1', cells: ['1'] })).toEqual([['next', `"row" can be missing, and ">" can't compare a missing number; use row ?? 0, or test isNone(row) first`]]);
  });

  it('give missing numbers only in the first cells when the host names a count', () => {
    const rows = createSession(parse([{ id: 'b', text: 'rows = [{ v: none, k: 1 }, { v: 2, k: 3 }]' }]))
      .compileRows({ rows: 'rows', cells: ['row.v', 'row.v', 'row.k'], missing: 1 });
    expect(rows.problems.map(p => [p.part, p.diagnostic.message])).toEqual([[1, '"row.v" can be missing, and a value is needed here; use row.v ?? 0, or test isNone(row.v) first']]);
    expect(rows.evaluate(5).cells.map(row => row.map(c => c.kind))).toEqual([['none', 'error', 'value'], ['value', 'error', 'value']]);
  });
  it('give missing cells to a host that asks for them', () => {
    const s = open();
    s.set('n', 2);
    const rows = s.compileRows({ rows: 'rows', cells: ['row.v'], displayColumns: 1, missing: true });
    expect(rows.problems).toEqual([]);
    expect(rows.evaluate(5).cells).toEqual([[{ kind: 'value', value: 1 }], [{ kind: 'none' }], [{ kind: 'value', value: 3 }]]);
    const numbers = s.compileRows({ from: '1', next: 'none', cells: ['row'], displayColumns: 0, missing: true });
    expect(numbers.evaluate(2).cells).toEqual([[{ kind: 'value', value: 1 }], [{ kind: 'none' }]]);
    const numericOnly = s.compileRows({ from: '1', next: 'none', cells: ['row'], missing: true });
    expect(numericOnly.problems).toEqual([]);
    expect(numericOnly.evaluate(2).cells).toEqual(numbers.evaluate(2).cells);
  });
});

describe('inputs', () => {
  it('never take a missing number', () => {
    const s = open();
    const none = null as unknown as number;
    expect(s.set('y', none)).toBe('"y" takes a number, not a missing one');
    expect(s.set('y', { kind: 'none' } as never)).toBe('"y" takes a number, not a record');
    expect(s.set('ys', [1, none])).toBe('each value must be a finite number');
    expect(s.set('r', { a: 1, b: none })).toBe('"r.b" takes a finite number');
    expect(s.set('x', 1)).toBe('"x" is not an input');
    expect(s.get('y')).toEqual({ kind: 'value', value: 5 });
  });

  it('are never written by an action whose field can be missing', () => {
    const s = open();
    const needs = (name: string) => `"x" can be missing, and the input "${name}" needs a value; use x ?? 0, or test isNone(x) first`;
    expect(s.checkApply('{ y: x }')).toBe(needs('y'));
    expect(s.checkApply('{ y: none }')).toBe('none is a missing number, and the input "y" needs a value');
    expect(s.checkApply('{ ys: [1, x] }')).toBe('an element can be missing because "x" can be missing, and the input "ys" needs a value; give it a value with ??, or name it and test isNone(name) first');
    expect(s.checkApply('{ r: { a: 1, b: x } }')).toBe('the field "b" can be missing, and the input "r" needs a value; give it a value with ??, or name it and test isNone(name) first');
    expect(s.checkApply('{ y: x ?? 1 }')).toBeUndefined();
    expect(s.checkApply('{ y: if x then 1 else 2 }')).toBe('"x" can be missing, and a condition needs a number; use x ?? 0, or test isNone(x) first');
    expect(s.checkApply('{ y: 1 }', undefined, undefined, { require: 'x > 1', message: 'no' })).toBe(`require: "x" can be missing, and ">" can't compare a missing number; use x ?? 0, or test isNone(x) first`);
    // Refused as a whole, also while x has a value.
    s.set('n', 2);
    expect(s.apply('{ y: x, ys: [9] }')).toBe(needs('y'));
    expect([s.get('y'), s.get('ys')]).toEqual([{ kind: 'value', value: 5 }, { kind: 'array', items: [1, 2] }]);
    expect(s.apply('{ y: x ?? 1, ys: [9] }')).toBeUndefined();
    expect(s.get('y')).toEqual({ kind: 'value', value: 2 });
  });
});

describe('one expression after another', () => {
  // Each function calls the one before with its arguments turned round, so argument combinations multiply.
  const deep = (n: number) => 'x = none\nfn f0(a, b, c, d) (a ?? 0) + (b ?? 0) + c + d\n'
    + Array.from({ length: n }, (_, i) => `fn f${i + 1}(a, b, c, d) f${i}(b, c, d, a) + f${i}(1, b, d, c) + f${i}(d, 1, b, a)`).join('\n');

  it('gives the same answer however often it is compiled, and whatever was compiled before', () => {
    const level = (i: number) => `fn f${i}(a, b, c, d, e, f) if 1 then a else f${i - 1}(b, c, d, e, f, a) + f${i - 1}(1, b, c, d, e, f) + f${i - 1}(a, 1, c, d, e, f) + f${i - 1}(f, e, d, c, b, a)`;
    const text = ['x = none', 'fn f0(a, b, c, d, e, f) (a ?? 0) + b + c + d + e + f', ...Array.from({ length: 25 }, (_, i) => level(i + 1))].join('\n');
    const s = session(text), wide = 'f25(x, x, x, x, x, x) ?? 5';
    const first = s.compile(wide).diagnostics;
    expect(first.map(d => d.message)).toEqual([expect.stringContaining("calc can't tell whether a number here can be missing")]);
    for (let i = 0; i < 5; i++) expect(s.compile(wide).diagnostics).toEqual(first);
    expect(s.compile('f3(x, 1, 1, 1, 1, 1) ?? 5').diagnostics).toEqual([]);
    expect(s.compile(wide).diagnostics).toEqual(first);
  });

  it('explains a refused action however often it is asked, also when the document gave up', () => {
    const sum = `{ p: ${Array.from({ length: 100 }, () => '1').join(' + ')} + x }`;
    const s = session('x = none\ninput p = 1');
    const first = s.checkApply(sum);
    expect(first).toContain('this number can be missing because "x" can be missing');
    for (let i = 0; i < 3000; i++) if (s.checkApply(sum) !== first) throw new Error(`changed at call ${i}`);

    const level = (i: number) => `fn f${i}(a, b, c, d, e, f) if 1 then a else f${i - 1}(b, c, d, e, f, a) + f${i - 1}(1, b, c, d, e, f) + f${i - 1}(a, 1, c, d, e, f) + f${i - 1}(f, e, d, c, b, a)`;
    // The document has a larger budget than one host expression, and memoization can
    // finish a single family below that budget. Independent families cannot share call
    // cache entries, so together they still exhaust the document-wide allowance.
    const levels = ['fn f0(a, b, c, d, e, f) (a ?? 0) + b + c + d + e + f', ...Array.from({ length: 30 }, (_, i) => level(i + 1))];
    const families = Array.from({ length: 8 }, (_, i) => [
      ...levels.map(line => line.replace(/\bf(?=\d)/g, `f${i}_`)),
      `${i === 7 ? 'y' : `y${i}`} = f${i}_30(x, x, x, x, x, x)`,
    ]).flat();
    const wide = ['x = none', 'input p = 1', ...families].join('\n');
    const program = parse([{ id: 'b', text: wide }]);
    expect(program.diagnostics.map(d => d.message)).toEqual([expect.stringContaining("calc can't tell where a number can be missing")]);
    const lost = createSession(program);
    expect(lost.checkApply('{ p: 1 + x }')).toContain('this number can be missing');
    expect(lost.checkApply('{ p: 1 + y }')).toContain("calc can't tell whether");
  });

  it('quotes only the start of a very long name', () => {
    const long = 'n'.repeat(3000);
    const s = session(`${long} = none`);
    const [d] = s.compile(`1 + ${long} > 2`).diagnostics;
    expect(d!.message.length).toBeLessThan(600);
    expect(d!.message).toContain(`"${'n'.repeat(79)}…" can be missing`);
  });

  it('reuses what the document found, and mixes up no values of different expressions', () => {
    const s = session(`${deep(4)}\ny = f4(x, x, 1, 1)`);
    const alone = (e: string) => session(`${deep(4)}\ny = f4(x, x, 1, 1)`).compile(e).diagnostics;
    const expressions = ['f4(x, x, 1, 1) ?? 5', 'f4(1, 1, 1, 1)', 'f3(x, 1, x, 1)', 'f1({ a: x }.a, 1, 1, 1)', 'len([x, 1])', 'sum([[x], [1]][0])', 'f0(x, x, 1, 1)', 'f0(1, 1, x, 1)'];
    for (const e of [...expressions, ...expressions.reverse()]) expect(s.compile(e).diagnostics, e).toEqual(alone(e));
  });
});
