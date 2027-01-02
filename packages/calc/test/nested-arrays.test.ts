/*
 * Arrays of arrays (docs/CALC-NESTED.md milestone 4c): ragged literals, `m[i][j]`, `for` over rows
 * and `for` bodies that give arrays, records inside them and them inside records, fold/scan with an
 * array state, functions, `==` / `in`, host results, limits and positioned errors.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, MAX_HOST_ITEMS, parse, type Program } from '../src/index.js';

const program = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'b', text }], limits);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** `v = <text>` after `prelude`, expecting no diagnostics (or exactly the messages given). */
function v(text: string, prelude = '', messages: readonly string[] = []): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics.map(d => d.message), text).toEqual(messages);
  return createSession(p).get('v');
}
/** The errors of `text`, with their positions. */
function errorsAt(text: string) {
  return errors(program(text)).map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));
}
/** The warnings of `text`, with their positions. */
function warningsAt(text: string) {
  return program(text).diagnostics.filter(d => d.severity === 'warning').map(d => ({ message: d.message, line: d.span.line, column: d.span.column }));
}

// An illustrative rate table: rows by age band, columns by year.
const RATES = [[1.5, 2, 2.5, 3], [1.75, 2.25, 2.75, 3.25], [2, 2.5, 3, 3.5]];
const TABLE = `rates = ${JSON.stringify(RATES).replace(/,/g, ', ')}
input row = 1 in 0..2
input col = 2 in 0..3
pick = rates[row][col]
rowSums = for r in rates do sum(r)
colSums = for j in range(0, 3) do sum(for r in rates do r[j])
total = sum(for r in rates do sum(r))`;

describe('arrays of arrays: making and reading them', () => {
  it('makes ragged literals and reads them by index, len and for', () => {
    const m = 'm = [[1, 2], [3]]';
    expect(v('m[0][1] + m[1][0]', m)).toEqual(num(5));
    expect(v('len(m) * 10 + len(m[1])', m)).toEqual(num(21));
    expect(v('sum(for row in m do sum(row))', m)).toEqual(num(6));
    expect(v('[[[1, 2]], [[3]]][0][0][1]')).toEqual(num(2));
    const s = createSession(program(`${m}\nsums = for row in m do sum(row)`));
    expect(s.get('m')).toEqual({ kind: 'array', element: 'array', items: [[1, 2], [3]] });
    expect(s.get('sums')).toEqual({ kind: 'array', items: [3, 3] });
  });

  it('takes a lookup in a 2-D table, with row and column sums, as plain JS does', () => {
    const p = program(TABLE);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    const rowSums = RATES.map(r => r.reduce((a, b) => a + b, 0));
    const colSums = RATES[0]!.map((_, j) => RATES.reduce((a, r) => a + r[j]!, 0));
    expect(s.get('pick')).toEqual(num(RATES[1]![2]!));
    expect(s.get('rowSums')).toEqual({ kind: 'array', items: rowSums });
    expect(s.get('colSums')).toEqual({ kind: 'array', items: colSums });
    expect(s.get('total')).toEqual(num(rowSums.reduce((a, b) => a + b, 0)));
    s.set('row', 2);
    s.set('col', 0);
    expect(s.get('pick')).toEqual(num(RATES[2]![0]!));
    // Out of range is an error value, as for any index.
    expect(v('rates[3][0]', TABLE, ['rates[3] is always outside rates: the index is 3, and rates has 3 elements (indexes 0 to 2)'])).toMatchObject({ kind: 'error' });
  });

  it('gives arrays from a for body: a triangle', () => {
    const s = createSession(program('input n = 4 in 1..10\nt = for i in range(1, n) do range(1, i)\nsizes = for row in t do len(row)\ncount = sum(for row in t do len(row))'));
    expect(s.get('t')).toEqual({ kind: 'array', element: 'array', items: [[1], [1, 2], [1, 2, 3], [1, 2, 3, 4]] });
    expect(s.get('sizes')).toEqual({ kind: 'array', items: [1, 2, 3, 4] });
    expect(s.get('count')).toEqual(num(10));
    s.set('n', 6);
    expect(s.get('count')).toEqual(num(21));
    // A filter leaves rows out, as for any for.
    expect(v('len(for i in range(1, 5) if i % 2 == 0 then range(1, i))')).toEqual(num(2));
  });

  it('holds records inside arrays of arrays, and records hold arrays of arrays', () => {
    const grid = 'grid = [[{ v: 1 }, { v: 2 }], [{ v: 3 }]]';
    expect(v('grid[1][0].v + sum(for row in grid do sum(for c in row do c.v))', grid)).toEqual(num(9));
    expect(createSession(program(grid)).get('grid')).toEqual({ kind: 'array', element: 'array', items: [[{ v: 1 }, { v: 2 }], [{ v: 3 }]] });
    const b = 'b = { m: [[1, 2], [3]], n: 2 }';
    expect(v('b.m[1][0] + b.n + len(b.m[0])', b)).toEqual(num(7));
    const s = createSession(program(b));
    expect(s.get('b')).toEqual({ kind: 'record', fields: ['m', 'n'] });
    expect(s.get('b.m')).toEqual({ kind: 'array', element: 'array', items: [[1, 2], [3]] });
    expect(v('rows[1].m[0][0]', 'rows = [{ m: [[1]] }, { m: [[2], []] }]')).toEqual(num(2));
  });

  it('keeps [] open until another element gives it a type, at any level', () => {
    expect(v('[[], [1]][1][0]')).toEqual(num(1));
    expect(v('len([[], []][0])')).toEqual(num(0));
    expect(v('[[[]], [[{ a: 4 }]]][1][0][0].a')).toEqual(num(4));
    expect(v('len(if c then [[1]] else [])', 'c = 1')).toEqual(num(1));
    // An element of [[], []] is [], so reading one of its elements is an error value, not a type error.
    expect(v('[[], []][0][0]', '', ['this index is always outside the array, which is always empty'])).toMatchObject({ kind: 'error' });
    expect(createSession(program('e = for i in range(1, 0) do [i]')).get('e')).toEqual({ kind: 'array', element: 'array', items: [] });
  });
});

describe('arrays of arrays: fold and scan', () => {
  it('takes rows as the source and an array as the state', () => {
    const m = 'm = [[3, 1], [5, 9, 2], [4]]';
    expect(v('fold t = 0 for row in m do t + len(row)', m)).toEqual(num(6));
    // The row with the largest sum.
    expect(v('(fold best = m[0] for row in m do if sum(row) > sum(best) then row else best)[1]', m)).toEqual(num(9));
    expect(createSession(program('xs = scan s = [] for i in range(1, 3) do range(1, i)')).get('xs')).toEqual({ kind: 'array', element: 'array', items: [[1], [1, 2], [1, 2, 3]] });
    expect(createSession(program('xs = fold s = [0] for i in [1, 2, 3] do for x in s do x + i')).get('xs')).toEqual({ kind: 'array', items: [6] });
    // A record state may hold an array of arrays.
    expect(v('(fold s = { rows: [[0]] } for i in [1, 2] do s with { rows: [[i]] }).rows[0][0]')).toEqual(num(2));
  });

  it('evaluates the records in an array state at each step, so long loops stay shallow (#529 review)', () => {
    expect(v('(fold s = [{ x: 0 }] for i in range(1, 1000) do [{ x: s[0].x + i }])[0].x')).toEqual(num(500500));
    expect(v('(fold s = [[{ x: 0 }]] for i in range(1, 1000) do [[{ x: s[0][0].x + i }]])[0][0].x')).toEqual(num(500500));
    // Also records in an array field of a record state (milestone 4b).
    expect(v('(fold s = { xs: [{ x: 0 }] } for i in range(1, 1000) do { xs: [{ x: s.xs[0].x + i }] }).xs[0].x')).toEqual(num(500500));
    expect(v('len(scan s = [{ x: 0 }] for i in range(1, 1000) do [{ x: s[0].x + i }])')).toEqual(num(1000));
    // Like a record state, a record in the state is strict: an error in any of its fields is the loop's error.
    expect(v('len(fold s = [{ x: 0, y: 0 }] for i in [1, 0] do [{ x: i, y: 1 / i }])')).toMatchObject({ kind: 'error', message: 'the state of fold, field [0].y: division by zero' });
    // An unchanged state is reused, not walked again.
    expect(v('len(fold s = for i in range(1, 10000) do { x: i, y: i } for j in range(1, 150) do s)')).toEqual(num(10000));
  });

  it('checks each step against the state, at the step', () => {
    expect(errorsAt('v = len(fold s = [1] for x in [1] do [[x]])')).toEqual([{ message: 'each step of fold gives the next state, an array of numbers like the initial value; this is an array of arrays of numbers', line: 1, column: 38 }]);
    expect(errorsAt('v = len(fold s = [[1]] for x in [1] do x)')).toEqual([{ message: 'each step of fold gives the next state, an array of arrays of numbers like the initial value; this is a number', line: 1, column: 40 }]);
    // A state that would go inside itself has no single type.
    expect(errorsAt('v = len(fold y = [] for i in [1, 2] do [y])')).toEqual([{ message: expect.stringMatching(/^each step of fold gives the state a new type, an array of arrays of .*; give the initial value its full type$/), line: 1, column: 40 }]);
    expect(errorsAt('fn f(xs) fold y = [] for i in xs do [y]')).toHaveLength(1);
  });

  it('checks [] in a state again with the type a step gives it', () => {
    // The step gives [] its type; the body is checked again with that type.
    expect(v('(fold s = [] for i in [1, 2] do [i, i])[1]')).toEqual(num(2));
    expect(v('(fold s = [[]] for i in [1, 2] do [[i]])[0][0]')).toEqual(num(2));
    expect(errorsAt('v = len(fold s = [[]] for i in [1, 2] do if i == 1 then [[i]] else [s])')).toHaveLength(1);
    // Also a [] field of a record state (milestone 4b): a state that would hold itself is an error.
    expect(errorsAt('v = len((fold s = { a: [] } for i in [1, 2] do { a: [s] }).a)')).toEqual([{ message: expect.stringMatching(/^each step of fold gives the state a new type, a record \{ a \}/), line: 1, column: 48 }]);
  });
});

describe('arrays of arrays: functions', () => {
  it('takes and returns them', () => {
    const fns = 'fn sums(m) for r in m do sum(r)\nfn column(m, j) for r in m do r[j]\nfn wrap(x) [x]';
    const s = createSession(program(`${TABLE}\n${fns}\na = sums(rates)\nc = sum(column(rates, 1))\nw = wrap([1, 2])[0][1]\nn = len(wrap(wrap(3)))`));
    expect(s.program.diagnostics).toEqual([]);
    expect(s.get('a')).toEqual({ kind: 'array', items: RATES.map(r => r.reduce((x, y) => x + y, 0)) });
    expect(s.get('c')).toEqual(num(RATES.reduce((x, r) => x + r[1]!, 0)));
    expect(s.get('w')).toEqual(num(2));
    expect(s.get('n')).toEqual(num(1));
    // An argument that becomes an array element may be an array (the former sig.elements constraint).
    expect(v('g([1, 2]) + g(3)', 'fn g(a) len([a, a])')).toEqual(num(4));
  });

  it('reports a wrong element type at the argument', () => {
    expect(errorsAt('fn f(m) sum(m)\nv = f([[1]])')).toEqual([{ message: 'argument 1 of f is an array of arrays, but an array of numbers is needed', line: 2, column: 7 }]);
    expect(errorsAt('fn f(m) m[0][0] + 1\nv = f([1])')).toHaveLength(1);
  });
});

describe('arrays of arrays: == and in', () => {
  it('compares by length, then element by element', () => {
    expect(v('[[1, 2], [3]] == [[1, 2], [3]]')).toEqual(num(1));
    expect(v('[[1, 2], [3]] != [[1, 2], [3]]')).toEqual(num(0));
    expect(v('[[1, 2], [3]] == [[1, 2], [4]]')).toEqual(num(0));
    expect(v('[[1], []] == [[1], []]')).toEqual(num(1));
    expect(v('b.m == [[1]]', 'b = { m: [[1]] }')).toEqual(num(1));
    expect(v('x == y', 'input k = 2 in 1..3\nx = for i in range(1, k) do range(1, i)\ny = [[1], [1, 2]]')).toEqual(num(1));
  });

  it('reads no element when the lengths differ, also with a field error inside', () => {
    const text = 'input d = 0 in 0..2\nv = [{ bal: 1 / d }] == [{ bal: 1 }, { bal: 2 }]';
    expect(warningsAt(text)).toEqual([{ message: 'always 0: the left side has 1 element, the right side has 2', line: 2, column: 5 }]);
    expect(createSession(program(text)).get('v')).toEqual(num(0));
    // Lengths known only at run time.
    const prelude = 'input k = 2 in 1..3\ninput d = 0 in 0..2\nxs = for i in range(1, k) do [i]\nys = for i in range(1, k) do { bal: i }';
    expect(v('xs == [[1], [2], [3]]', prelude)).toEqual(num(0));
    expect(v('ys == [{ bal: 1 / d }]', prelude)).toEqual(num(0));
    // Arrays are strict: an operand that fails while it is made is the result.
    expect(v('xs == [[1 / d]]', prelude)).toMatchObject({ kind: 'error', message: 'division by zero' });
  });

  it('gives the first error in order when the lengths are equal', () => {
    expect(v('[1, 1 / d] == [2, 3]', 'input d = 0 in 0..2')).toMatchObject({ kind: 'error', message: 'division by zero' });
    expect(v('[[1], [1 / d]] == [[2], [3]]', 'input d = 0 in 0..2')).toMatchObject({ kind: 'error', message: 'division by zero' });
  });

  it('warns when the lengths alone decide, and still evaluates an operand that can fail', () => {
    const text = 'input d = 1 in 0..2\nv = [1 / d] == [1, 2]';
    expect(warningsAt(text)).toEqual([{ message: 'always 0: the left side has 1 element, the right side has 2', line: 2, column: 5 }]);
    const s = createSession(program(text));
    expect(s.get('v')).toEqual(num(0));
    s.set('d', 0);
    expect(s.get('v')).toMatchObject({ kind: 'error', message: 'division by zero' });
    expect(warningsAt('v = [[1], [2]] == [[1]]')).toEqual([{ message: 'always 0: the left side has 2 elements, the right side has 1', line: 1, column: 5 }]);
    // Constant values fold without a warning.
    expect(warningsAt('v = [[1, 2]] == [[1, 2]]')).toEqual([]);
  });

  it('finds an array in an array of arrays', () => {
    expect(v('[1, 2] in [[1], [1, 2]]')).toEqual(num(1));
    expect(v('[2] in [[1], [1, 2]]')).toEqual(num(0));
    expect(v('[] in [[1], []]')).toEqual(num(1));
    expect(v('[1] in []')).toEqual(num(0));
    expect(v('[3] not in m', 'm = [[1], [2]]')).toEqual(num(1));
    expect(v('row in m', 'm = [[1, 2], [3]]\ninput k = 2 in 1..3\nrow = range(1, k)')).toEqual(num(1));
    // A partly ragged array: no warning, those elements are simply not equal.
    expect(warningsAt('v = [1, 2] in [[1], [1, 2]]')).toEqual([]);
  });

  it('warns when no element can have the length', () => {
    expect(warningsAt('v = [1, 2] in [[1], [2], [3]]')).toEqual([{ message: 'always 0: the left side has 2 elements, every element of the array has 1', line: 1, column: 5 }]);
    expect(warningsAt('v = [1, 2] in [[1], [3, 4, 5]]')).toEqual([{ message: 'always 0: the left side has 2 elements, no element of the array has 2', line: 1, column: 5 }]);
    expect(warningsAt('v = [1, 2] not in [[1], [2]]')).toEqual([{ message: 'always 1: the left side has 2 elements, every element of the array has 1', line: 1, column: 5 }]);
    expect(createSession(program('v = [1, 2] in [[1], [2], [3]]')).get('v')).toEqual(num(0));
  });

  it('warns about each in of a nested one with its own not', () => {
    const always = (value: number, column: number) => ({ message: `always ${value}: the left side has 1 element, every element of the array has 2`, line: 1, column });
    expect(warningsAt('v = not ([not ([1] in [[1, 2]])] in [[1, 2]])')).toEqual([always(1, 11), always(1, 5)]);
    expect(warningsAt('v = not ([[1] in [[1, 2]]] in [[1, 2]])')).toEqual([always(0, 11), always(1, 5)]);
    expect(warningsAt('v = [[1] not in [[1, 2]]] not in [[1, 2]]')).toEqual([always(1, 6), always(1, 5)]);
  });

  it('refuses values of different types, positioned', () => {
    expect(errorsAt('v = [1] == [[1]]')).toEqual([{ message: 'arrays of different element types can\'t be compared: an array and an array of arrays of numbers', line: 1, column: 5 }]);
    expect(errorsAt('v = 1 in [[1]]')).toEqual([{ message: '"in" compares a number with an array of arrays; the types can never be equal', line: 1, column: 5 }]);
    expect(errorsAt('v = [1] in [[{ a: 1 }]]')).toHaveLength(1);
    expect(errorsAt('v = [[1]] in [[1]]')).toHaveLength(1);
  });
});

describe('arrays of arrays: errors, positioned', () => {
  it('reports reductions of rows with a hint', () => {
    expect(errorsAt('m = [[1]]\nv = sum(m)')).toEqual([{ message: 'sum needs an array of numbers; "m" is an array of arrays of numbers: reduce each element first, such as sum(for row in m do sum(row))', line: 2, column: 9 }]);
    expect(errorsAt('m = [[1]]\nv = max(m)')).toEqual([{ message: 'max needs an array of numbers; "m" is an array of arrays of numbers: reduce each element first, such as max(for row in m do max(row))', line: 2, column: 9 }]);
    expect(errorsAt('m = [[1]]\nv = mean(m)')).toEqual([{ message: 'mean needs an array of numbers; "m" is an array of arrays of numbers: reduce each element first, such as mean(for row in m do mean(row))', line: 2, column: 10 }]);
    expect(errorsAt('m = [[[1]]]\nv = sum(m)')).toEqual([{ message: 'sum needs an array of numbers; "m" is an array of arrays of arrays of numbers: reduce each element first, such as sum(for row in m do len(row))', line: 2, column: 9 }]);
    expect(errorsAt('m = [[1]]\nv = m + 1')).toEqual([{ message: '"m" is an array of arrays of numbers; use len(m), or reduce each element, such as sum(for row in m do sum(row))', line: 2, column: 5 }]);
    expect(errorsAt('m = [[1]]\nv = m[0] + 1')).toEqual([{ message: 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it', line: 2, column: 5 }]);
    expect(errorsAt('m = [[1]]\nv = m.a')).toEqual([{ message: '"m" is an array of arrays of numbers, not a record, so it has no field "a"', line: 2, column: 5 }]);
  });

  it('reports elements of different types at the element', () => {
    expect(errorsAt('v = len([[1], 2])')).toEqual([{ message: 'every element of an array has the same type: element 1 is an array of numbers, element 2 is a number', line: 1, column: 15 }]);
    expect(errorsAt('v = len([[1], [{ a: 1 }]])')).toEqual([{ message: 'every element of an array has the same type: element 1 is an array of numbers, element 2 is an array of records { a }', line: 1, column: 15 }]);
    expect(errorsAt('v = len(if c then [[1]] else [[{ a: 1 }]])\nc = 1')).toHaveLength(1);
    expect(errorsAt('input c = 0 in 0..1\nv = len(if c then [[1]] else [[{ a: 1 }]])')).toEqual([{ message: 'the branches of if give arrays of different element types: arrays of numbers and arrays of records { a }', line: 2, column: 30 }]);
    expect(errorsAt('r = { a: [[1]] } with { a: [1] }')).toEqual([{ message: 'with can\'t change the type of "a": it is an array of arrays of numbers, and the new value is an array of numbers', line: 1, column: 25 }]);
  });

  it('keeps types to MAX_TYPE_DEPTH levels', () => {
    expect(errorsAt(`v = len(${'['.repeat(65)}1${']'.repeat(65)})`)).toEqual([{ message: 'arrays nest at most 64 deep; this one nests 65', line: 1, column: 9 }]);
    expect(errorsAt(`v = len(${'['.repeat(64)}1${']'.repeat(64)})`)).toEqual([]);
  });

  it('refuses an array of arrays as table rows, with a hint', () => {
    const s = createSession(program('m = [[1], [2]]'));
    expect(s.compileRows({ rows: 'm', cells: [] }).problems.map(p => [p.part, p.diagnostic.message])).toEqual([['rows', 'rows needs an array of numbers or of records; this is an array of arrays: give each row a number or a record, such as for row in … do { total: sum(row) }']]);
    const ok = s.compileRows({ rows: 'for row in m do { total: sum(row) }', cells: ['row.total'] });
    expect(ok.problems).toEqual([]);
    expect(ok.evaluate(10).cells).toEqual([[num(1)], [num(2)]]);
  });
});

describe('arrays of arrays: limits', () => {
  it('charges a step for every node made, so a big for stops at the step limit', () => {
    const s = createSession(program('t = for i in range(1, 10000) do range(1, 10000)\nv = len(t)'));
    expect(s.get('v')).toMatchObject({ kind: 'error', message: expect.stringMatching(/too many steps/) });
    expect(s.get('t')).toMatchObject({ kind: 'error', message: expect.stringMatching(/too many steps/) });
  });

  it('counts every node of a host result, empty arrays included', () => {
    const big = createSession(program('c = range(1, 400)\nb = for i in range(1, 400) do c'));
    expect(big.get('b')).toMatchObject({ kind: 'error', message: `the array is too large to show: more than ${MAX_HOST_ITEMS} numbers, records and fields` });
    const empty = createSession(program('c = []\nb = for i in range(1, 400) do c\na = for i in range(1, 400) do b'));
    expect(empty.get('a')).toMatchObject({ kind: 'error', message: expect.stringMatching(/too large to show/) });
    // Shared parts cost nothing to make: reading them stays cheap.
    expect(empty.get('b')).toMatchObject({ kind: 'array', element: 'array' });
    expect(empty.get('n')).toBeUndefined();
    const lens = createSession(program('c = range(1, 0)\nb = for i in range(1, 400) do c\na = for i in range(1, 400) do b\nn = len(a) + len(a[0])'));
    expect(lens.get('n')).toEqual(num(800));
  });

  it('stops comparing shared structures at the step limit', () => {
    const text = 'b = for i in range(1, 1000) do range(1, 1000)\nv = b == b';
    expect(createSession(program(text)).get('v')).toMatchObject({ kind: 'error', message: expect.stringMatching(/too many steps/) });
  });

  it('keeps the frozen host result unchangeable', () => {
    const r = createSession(program('m = [[1, 2], [3]]')).get('m') as unknown as { items: number[][] };
    expect(Object.isFrozen(r.items) && Object.isFrozen(r.items[0])).toBe(true);
  });
});
