/*
 * Arrays of records with numeric fields (#507, docs/CALC-NESTED.md milestone 1): construction,
 * indexing and field access, `for` traversal, inference, equality, membership, reductions with a
 * column hint, and host results.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, MAX_HOST_ITEMS, parse, type Program } from '../src/index.js';

const program = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'b', text }], limits);
const num = (value: number) => ({ kind: 'value', value });
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
const warnings = (p: Program) => p.diagnostics.filter(d => d.severity === 'warning').map(d => d.message);
/** `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return createSession(p).get('v');
}
/** The only error of `text`, with its position. */
function onlyError(text: string) {
  const found = errors(program(text));
  expect(found, text).toHaveLength(1);
  return { message: found[0]!.message, line: found[0]!.span.line, column: found[0]!.span.column };
}

const ROWS = 'rows = [{ age: 18, bal: 100 }, { age: 19, bal: 110 }, { age: 20, bal: 121 }]';

describe('record arrays: making and reading them', () => {
  it('reads elements and their fields by index', () => {
    expect([v('rows[0].age', ROWS), v('rows[2].bal', ROWS), v('len(rows)', ROWS)]).toEqual([num(18), num(121), num(3)]);
    // An index and a field chain read any element, also through a block local.
    expect(v('{ last = rows[len(rows) - 1]; last.bal - last.age }', ROWS)).toEqual(num(101));
    // An element can be a document record, read by field as any record.
    const p = program(`${ROWS}\nfirst = rows[0]\nv = first.bal`);
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('v')).toEqual(num(100));
    expect(v('[{ a: { b: 1 } }, { a: { b: 2 } }][1].a.b')).toEqual(num(2));
    // A block keeps the element shape of the array it gives.
    expect(v('rows[0].a', 'rows = { xs = [{ a: 1 }]; xs }')).toEqual(num(1));
    expect(v('{ xs = [{ a: 1 }]; xs }[0].a')).toEqual(num(1));
  });

  it('makes one with for, whose body gives a record', () => {
    const windows = 'starts = [2000, 2001, 2002]\nwindows = for s in starts do { start: s, drip: (s - 1999) * 2 }';
    expect([v('windows[1].drip', windows), v('sum(for w in windows do w.drip)', windows), v('len(for w in windows if w.drip > 2 then w)', windows)])
      .toEqual([num(4), num(12), num(2)]);
    // A body that leaves elements out (#396) gives records too.
    expect(v('len(for x in [1, 2, 3] do if x > 1 then { x: x })')).toEqual(num(2));
    expect(v('(for x in [1, 2, 3] do if x > 1 then { x: x })[0].x')).toEqual(num(2));
  });

  it('keeps record fields lazy inside an array', () => {
    const p = program('input d = 0 in 0..1\nrows = [{ a: 1, b: 1 / d }]\nx = rows[0].a\ny = rows[0].b');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('x')).toEqual(num(1));
    expect(s.get('y')).toMatchObject({ kind: 'error', message: 'division by zero' });
    s.set('d', 1);
    expect(s.get('y')).toEqual(num(1));
  });

  it('folds an element field that reads only constants', () => {
    const p = program(`${ROWS}\nv = rows[1].bal`);
    expect(p.definitions.find(d => d.name === 'v')).toMatchObject({ kind: 'value', expr: { kind: 'num', value: 110 } });
  });

  it('chooses arrays of the same shape with if, [] fitting any', () => {
    const p = program('input c = 1 in 0..1\nrows = if c then [{ a: 1 }, { a: 2 }] else []\nn = len(rows)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('n')).toEqual(num(2));
    s.set('c', 0);
    expect(s.get('n')).toEqual(num(0));
  });

  it('is an error at the index when out of range, as for numbers', () => {
    expect(v('rows[3].age', ROWS)).toEqual({ kind: 'error', message: 'index 3 is outside the array: it has 3 elements, indexes 0 to 2', span: expect.objectContaining({ line: 2, column: 10 }) });
  });

  it('reads them in bindings and in table cells', () => {
    const p = program(`${ROWS}\ninput i = 0 in 0..2`);
    const s = createSession(p);
    const c = s.compile('rows[i].bal');
    expect(c.diagnostics).toEqual([]);
    expect(c.evaluate()).toEqual(num(100));
    s.set('i', 2);
    expect(c.evaluate()).toEqual(num(121));
    expect(s.compile('rows').diagnostics[0]?.message).toBe('"rows" is an array of records { age, bal }; use len(rows), or a column, such as sum(for r in rows do r.age)');
    const table = s.compileRows({ from: '0', next: 'row + 1', until: 'row >= len(rows) - 1', cells: ['rows[row].age', 'rows[row].bal'] });
    expect(table.problems).toEqual([]);
    expect(table.evaluate(10).cells.map(r => r.map(x => (x.kind === 'value' ? x.value : x.message)))).toEqual([[18, 100], [19, 110], [20, 121]]);
  });
});

describe('record arrays: errors at the author, with positions', () => {
  it('needs the same type for every element', () => {
    expect(onlyError('rows = [{ a: 1 }, { a: 2, b: 3 }]')).toEqual({ message: 'every element of an array has the same type: element 1 is a record { a }, element 2 is a record { a, b }; only one has "b"', line: 1, column: 19 });
    expect(onlyError('rows = [{ a: 1 }, 2]')).toEqual({ message: 'every element of an array has the same type: element 1 is a record { a }, element 2 is a number', line: 1, column: 19 });
    expect(onlyError('rows = [1, { a: 2 }]')).toEqual({ message: 'every element of an array has the same type: element 1 is a number, element 2 is a record { a }', line: 1, column: 12 });
    expect(onlyError('input c = 1 in 0..1\nrows = if c then [{ a: 1 }] else [{ b: 1 }]')).toEqual({ message: 'the branches of if give arrays of different element types: records { a } and { b }; only one has "a"', line: 2, column: 34 });
    expect(onlyError('input c = 1 in 0..1\nrows = if c then [{ a: 1 }] else [1]')).toMatchObject({ message: 'the branches of if give arrays of different element types: records { a } and numbers' });
  });

  it('suggests a column for sum, mean, min and max', () => {
    for (const fn of ['sum', 'mean', 'min', 'max'])
      expect(onlyError(`${ROWS}\nv = ${fn}(rows)`)).toEqual({ message: `${fn} needs an array of numbers; "rows" is an array of records { age, bal }: use a column, such as ${fn}(for r in rows do r.age)`, line: 2, column: 6 + fn.length });
  });

  it('says how to read an array of records where a record or a number is needed', () => {
    expect(onlyError(`${ROWS}\nv = rows.bal`)).toEqual({ message: '"rows" is an array of records, not a record; read one element, rows[i].bal, or a column, for r in rows do r.bal', line: 2, column: 5 });
    expect(onlyError(`${ROWS}\nv = rows + 1`)).toEqual({ message: '"rows" is an array of records { age, bal }; use len(rows), or a column, such as sum(for r in rows do r.age)', line: 2, column: 5 });
    expect(onlyError(`${ROWS}\nv = rows[0] + 1`)).toMatchObject({ message: '"rows[…]" is a record { age, bal }; use a field, such as rows[…].age', line: 2, column: 5 });
    expect(onlyError('r = { a: 1 }\nv = r[0]')).toEqual({ message: '"r" is a record, not an array; read it by field, such as .a', line: 2, column: 5 });
    expect(onlyError(`${ROWS}\nv = rows[0].x`)).toEqual({ message: '"rows[…]" has no field "x"; It has age, bal', line: 2, column: 13 });
  });

  it('leaves record state and record sources of fold and scan, and arrays of arrays, to later milestones', () => {
    expect(onlyError(`${ROWS}\nv = fold t = 0 for r in rows do t + r.bal`)).toEqual({ message: 'fold over an array of records isn\'t supported yet; loop over a column, such as for r in rows do r.age', line: 2, column: 25 });
    expect(onlyError('v = len([[1], [2]])')).toEqual({ message: 'an array can\'t hold arrays yet', line: 1, column: 10 });
    expect(onlyError('r = { a: [1] }')).toMatchObject({ message: expect.stringContaining('a record field can\'t hold an array yet') });
  });
});

describe('record arrays: in functions', () => {
  it('infers element types, so a function takes any records with the fields it reads', () => {
    const fns = 'fn total(rows) sum(for r in rows do r.bal)\nfn first(xs) xs[0]';
    expect(v('total(rows)', `${ROWS}\n${fns}`)).toEqual(num(331));
    expect(v('total([{ bal: 1, x: 2 }])', fns)).toEqual(num(1));
    expect(v('first(rows).age + first([5, 6])', `${ROWS}\n${fns}`)).toEqual(num(23));
    expect(v('len(make(3)) + make(3)[2].sq', 'fn make(n) for i in range(1, n) do { i: i, sq: i * i }')).toEqual(num(12));
    // [] fits a parameter that holds records.
    expect(v('total([])', fns)).toEqual(num(0));
    expect(onlyError(`${fns}\nfn inc(x) x + 1\nv = inc([])`)).toMatchObject({ message: 'argument 1 of inc is an array, but a number is needed' });
    // A function's result can be a document array of records.
    const p = program('fn make(n) for i in range(1, n) do { i: i }\nrows = make(2)\nv = rows[1].i');
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('v')).toEqual(num(2));
  });

  it('checks each call against the element type', () => {
    expect(onlyError('fn total(rows) sum(for r in rows do r.bal)\nv = total([{ x: 1 }])')).toEqual({ message: 'argument 1 of total is an array of records { x }, but an array of records with "bal" is needed', line: 2, column: 11 });
    expect(onlyError('fn total(rows) sum(for r in rows do r.bal)\nv = total([1, 2])')).toMatchObject({ message: 'argument 1 of total is an array of numbers, but an array of records with "bal" is needed' });
    expect(onlyError('fn s(xs) sum(xs)\nv = s([{ a: 1 }])')).toMatchObject({ message: 'argument 1 of s is an array of records { a }, but an array of numbers is needed' });
    expect(onlyError('fn s(xs) xs[0].a + sum(xs)')).toMatchObject({ message: 'the elements of "xs" must be numbers here: an element is used as a record with "a", but a number is needed' });
    expect(onlyError(`${ROWS}\nfn f(k) rows.bal + k`)).toMatchObject({ message: '"rows" is an array of records, not a record; read one element, rows[i].bal, or a column, for r in rows do r.bal', line: 2, column: 9 });
    expect(onlyError('fn f(xs) len(xs) + xs.a')).toMatchObject({ message: '"xs" is an array, not a record, so it has no field "a"' });
    expect(onlyError('fn f(x) [{ a: x }, { b: x }]')).toMatchObject({ message: expect.stringContaining('every element of an array has the same type: element 2') });
  });
});

describe('record arrays: constraints that flow through calls', () => {
  it('checks min and max of a parameter against the array it gets', () => {
    expect(onlyError('rows = [{ a: 1, b: 2 }]\nfn f(xs) max(xs) + len(xs)\nm = f(rows)')).toEqual({ message: 'argument 1 of f is an array of records { a, b }, but an array of numbers is needed', line: 3, column: 7 });
    const minOf = 'fn f(xs) min(xs)';
    expect(onlyError(`rows = [{ a: 1, b: 2 }]\n${minOf}\nm = f(rows)`)).toEqual({ message: 'f takes min or max of this array, which holds records { a, b }; pass a column, such as for r in … do r.a', line: 3, column: 7 });
    expect([v('f([3, 1])', minOf), v('f(4)', minOf)]).toEqual([num(1), num(4)]);
    // A wrapper that also reads fields of the same elements.
    expect(onlyError(`${minOf}\nfn total(xs) f(xs) + sum(for r in xs do r.a)`)).toMatchObject({ message: 'f takes min or max of this array, so its elements must be numbers: an element is used as a record with "a", but a number is needed', line: 2, column: 16 });
    // Through another function, too.
    expect(onlyError(`rows = [{ a: 1 }]\n${minOf}\nfn g(ys) f(ys)\nm = g(rows)`)).toMatchObject({ message: expect.stringContaining('g takes min or max of this array'), line: 4, column: 7 });
  });

  it('keeps arrays of arrays out, also through a function', () => {
    expect(onlyError('fn g(a) len([a, a])\nz = g([1, 2])')).toEqual({ message: 'g would put this array inside an array; an array can\'t hold arrays yet', line: 2, column: 7 });
    expect(v('g(3)', 'fn g(a) len([a, a])')).toEqual(num(2));
    expect(onlyError('fn eq(a, b) [a] == [b]\nz = eq([1], [1, 2])')).toMatchObject({ message: expect.stringContaining('an array can\'t hold arrays yet') });
    expect(onlyError('fn has(a, b) a in [b]\nz = has([1], [1])')).toMatchObject({ message: expect.stringContaining('an array can\'t hold arrays yet') });
    expect(onlyError('fn g(a) len([a, a])\nfn h(b) g(b)\nz = h([1])')).toMatchObject({ message: 'h would put this array inside an array; an array can\'t hold arrays yet', line: 3, column: 7 });
  });

  it('lets [] fit records in for and in a generic result', () => {
    expect(v('len(for r in [] do r.a)')).toEqual(num(0));
    const p = program('fn f(xs) for r in xs if r.bal > 0 then r\nw = f([])[0].bal');
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('w')).toMatchObject({ kind: 'error', message: 'index 0 is outside the array: it is empty' });
    // The result stays an array name.
    const q = program('fn positives(xs) for r in xs if r.a > 0 then r\nrows = positives([])\nn = len(rows)');
    expect(q.diagnostics).toEqual([]);
    const s = createSession(q);
    expect([s.get('rows'), s.get('n')]).toEqual([{ kind: 'array', element: 'record', items: [] }, num(0)]);
  });

  it('does not warn about lengths of a document array that a local shadows', () => {
    const p = program('xs = [1, 2]\nz = { xs = [7]; xs == [7] }');
    expect(p.diagnostics).toEqual([]);
    expect(createSession(p).get('z')).toEqual(num(1));
  });
});

describe('record arrays: equality and membership', () => {
  it('compares arrays of the same element type by length, then element by element', () => {
    expect([v('rows == [{ age: 18, bal: 100 }, { age: 19, bal: 110 }, { age: 20, bal: 121 }]', ROWS), v('rows != rows', ROWS), v('[1, 2] == [1, 2]'), v('[1, 2] == [2, 1]')])
      .toEqual([num(1), num(0), num(1), num(0)]);
    expect(v('{ age: 19, bal: 110 } in rows', ROWS)).toEqual(num(1));
    expect(v('{ age: 19, bal: 111 } not in rows', ROWS)).toEqual(num(1));
    // [] takes the left side's type.
    expect([v('{ a: 1 } in []'), v('{ a: 1 } not in []')]).toEqual([num(0), num(1)]);
    expect(v('has([{ a: 1 }, { a: 2 }])', 'fn has(rows) { a: 2 } in rows')).toEqual(num(1));
    expect(v('same(rows, rows)', `${ROWS}\nfn same(a, b) a == b`)).toEqual(num(1));
  });

  it('refuses different element types', () => {
    expect(onlyError('v = [{ a: 1 }] == [{ b: 1 }]')).toEqual({ message: 'arrays of records with different fields can\'t be compared: { a } and { b }; only one has "a"', line: 1, column: 5 });
    expect(onlyError('v = [{ a: 1 }] == [1]')).toMatchObject({ message: 'arrays of different element types can\'t be compared: an array of records { a } and an array' });
    expect(onlyError('v = [1] == 1')).toMatchObject({ message: 'an array can\'t be compared with a number' });
    expect(onlyError(`${ROWS}\nv = { age: 1 } in rows`)).toMatchObject({ message: expect.stringContaining('"in" compares a record { age } with an array of records { age, bal }') });
    expect(onlyError('v = [1] in [1, 2]')).toMatchObject({ message: '"in" compares an array with an array of numbers; the types can never be equal' });
    expect(onlyError('fn eq(a) a == [{ x: 1 }]\nv = eq([{ y: 1 }])')).toMatchObject({ message: expect.stringContaining('argument 1 of eq') });
  });

  it('reads no element when lengths differ, and every element when they are equal', () => {
    // A field error inside: lengths differ, so the result is 0 and no field is read.
    const p = program('input d = 0 in 0..1\nv = [{ bal: 1 / d }] == [{ bal: 1 }, { bal: 2 }]\nw = [{ bal: 1 }, { bal: 1 / d }] == [{ bal: 2 }, { bal: 3 }]');
    const s = createSession(p);
    expect(s.get('v')).toEqual(num(0));
    // Equal lengths: an early difference, then an error: the error is the result.
    expect(s.get('w')).toMatchObject({ kind: 'error', message: 'division by zero' });
    s.set('d', 1);
    expect(s.get('w')).toEqual(num(0));
  });

  it('warns when lengths alone decide, but keeps a strict operand\'s error', () => {
    const p = program('a = [1, 2]\nb = [1, 2, 3]\nv = a == b\nw = a != b');
    expect(warnings(p)).toEqual(['always 0: a has 2 elements, b has 3', 'always 1: a has 2 elements, b has 3']);
    const s = createSession(p);
    expect([s.get('v'), s.get('w')]).toEqual([num(0), num(1)]);
    const q = program('input d = 1 in 0..1\nv = [1 / d] == [1, 2]');
    expect(warnings(q)).toEqual(['always 0: the left side has 1 element, the right side has 2']);
    const t = createSession(q);
    expect(t.get('v')).toEqual(num(0));
    t.set('d', 0);
    expect(t.get('v')).toMatchObject({ kind: 'error', message: 'division by zero' });
    // Lengths not known from the text: no warning.
    expect(warnings(program('input n = 2 in 1..5\nv = range(1, n) == [1, 2]'))).toEqual([]);
  });

  it('charges a step per element compared', () => {
    // The range makes 600 elements (600 steps), and comparing it with itself reads 600 pairs.
    const limits = { ...DEFAULT_LIMITS, maxSteps: 1000 };
    expect(createSession(program('xs = range(1, 600)\nv = xs == xs'), limits).get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
    expect(createSession(program('xs = range(1, 600)\nv = xs[599]'), limits).get('v')).toEqual(num(600));
  });
});

describe('record arrays: host results', () => {
  it('gives every record as a frozen plain object, fields in written order', () => {
    const r = createSession(program(`${ROWS}\nnested = [{ a: { b: 1 }, c: 2 }]\nnums = [1, 2]`));
    const rows = r.get('rows');
    expect(rows).toEqual({ kind: 'array', element: 'record', items: [{ age: 18, bal: 100 }, { age: 19, bal: 110 }, { age: 20, bal: 121 }] });
    expect(Object.isFrozen(rows)).toBe(true);
    if (rows?.kind !== 'array' || !rows.element) throw new Error('expected an array of records');
    expect(Object.isFrozen(rows.items)).toBe(true);
    expect(Object.isFrozen(rows.items[0])).toBe(true);
    expect(Object.keys(rows.items[0]!)).toEqual(['age', 'bal']);
    expect(r.get('nested')).toEqual({ kind: 'array', element: 'record', items: [{ a: { b: 1 }, c: 2 }] });
    // Arrays of numbers are unchanged.
    expect(r.get('nums')).toEqual({ kind: 'array', items: [1, 2] });
    // An empty array of records keeps the record form.
    const s = createSession(program('input c = 1 in 0..1\nrows = if c then [{ a: 1 }] else []'));
    expect(s.get('rows')).toEqual({ kind: 'array', element: 'record', items: [{ a: 1 }] });
    s.set('c', 0);
    expect(s.get('rows')).toEqual({ kind: 'array', element: 'record', items: [] });
  });

  it('keeps a field named like an Object member as an own field', () => {
    const rows = createSession(program('rows = [{ toString: 1, constructor: 2 }]')).get('rows');
    if (rows?.kind !== 'array' || !rows.element) throw new Error('expected an array of records');
    expect(Object.keys(rows.items[0]!)).toEqual(['toString', 'constructor']);
    expect(rows.items[0]!['toString']).toBe(1);
  });

  it('is a field\'s error, naming where it is', () => {
    expect(createSession(program('input d = 0 in 0..1\nrows = [{ a: 1 }, { a: 1 / d }]')).get('rows'))
      .toMatchObject({ kind: 'error', message: 'rows[1].a: division by zero', span: { line: 2, column: 24 } });
  });

  it(`stops past ${MAX_HOST_ITEMS} nodes, counting every record and field`, () => {
    // A record of 10 numeric fields writes 21 nodes (the record, each field and its number):
    // 5,000 records and the array are 105,001 nodes; 4,000 are 84,001.
    const fields = Array.from({ length: 10 }, (_, i) => `f${i}: i`).join(', ');
    const s = createSession(program(`rows = for i in range(1, 5000) do { ${fields} }\nn = len(rows)`));
    expect(s.get('n')).toEqual(num(5000));
    expect(s.get('rows')).toMatchObject({ kind: 'error', message: `the array is too large to show: more than ${MAX_HOST_ITEMS} numbers, records and fields` });
    const t = createSession(program(`rows = for i in range(1, 4000) do { ${fields} }`));
    expect(t.get('rows')).toMatchObject({ kind: 'array', element: 'record' });
  });

  it('charges each node to the step budget', () => {
    const limits = { ...DEFAULT_LIMITS, maxSteps: 2000 };
    const s = createSession(program('rows = for i in range(1, 300) do { a: i, b: i, c: i }\nn = len(rows)', limits), limits);
    // Making the records fits; writing their 2,101 nodes for the host doesn't.
    expect(s.get('n')).toEqual(num(300));
    expect(s.get('rows')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });
});
