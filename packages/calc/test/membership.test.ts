/*
 * Membership (#423, docs/CALC-ARRAYS.md "Membership"): `e in xs` is 1 when some element x of the
 * array xs has x == e, otherwise 0; `e not in xs` is its negation. It is defined by `==`: the same
 * comparison at run time and the same typing, except that a pair whose types can never be equal is
 * always an error at the `in`.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const num = (value: number) => ({ kind: 'value', value });
const get = (p: Program, name: string) => createSession(p).get(name);
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** Evaluate `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = ''): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics, text).toEqual([]);
  return get(p, 'v');
}
/** The only error of `text`, with its position. */
function onlyError(text: string) {
  const found = errors(program(text));
  expect(found, text).toHaveLength(1);
  const { message, span } = found[0]!;
  return { message, line: span.line, column: span.column, text: text.split('\n')[span.line - 1]!.slice(span.column - 1, span.column - 1 + span.end - span.start) };
}

describe('membership: values', () => {
  const prices = 'prices = [12, 30, 7.5]';
  it('is 1 when an element equals the left side and 0 otherwise', () => {
    expect([v('30 in prices', prices), v('7.5 in prices', prices), v('31 in prices', prices), v('6 * 5 in prices', prices)])
      .toEqual([num(1), num(1), num(0), num(1)]);
  });

  it('negates with "not in" and with a leading not', () => {
    expect([v('30 not in prices', prices), v('31 not in prices', prices), v('not 30 in prices', prices), v('not (31 in prices)', prices)])
      .toEqual([num(0), num(1), num(0), num(1)]);
  });

  it('is 0 for an empty array, and compares -0 and 0 as == does', () => {
    expect([v('1 in []'), v('0 not in []'), v('-0 in [0]'), v('0 in [-0]'), v('(0 == -0) == (-0 in [0])')]).toEqual([num(0), num(1), num(1), num(1), num(1)]);
  });

  it('takes any array on the right: literals, range, for, locals, indexing and if', () => {
    expect([
      v('5 in range(1, 10)'),
      v('4 in for x in [1, 2] do x * 2'),
      v('{ ys = [3, 4]; 4 in ys }'),
      v('2 in (if 0 then [1] else [2])'),
      v('prices[0] in prices', prices),
    ]).toEqual([num(1), num(1), num(1), num(1), num(1)]);
  });

  it('works inside for filters and bodies, and in functions', () => {
    expect(v('sum(for x in range(1, 6) if x in [2, 4] then x)')).toEqual(num(6));
    expect(v('for x in [1, 2, 3] do x in [2, 3]')).toEqual({ kind: 'array', items: [0, 1, 1] });
    const p = program('fn has(x, ys) { x in ys }\nfn lacks(x, ys) x not in ys\na = has(2, [1, 2])\nb = lacks(2, [1, 2])\nc = has(3, range(1, 2))');
    expect(p.diagnostics).toEqual([]);
    expect(['a', 'b', 'c'].map(n => get(p, n))).toEqual([num(1), num(0), num(0)]);
  });

  it('reads array inputs and recomputes when they change', () => {
    const s = createSession(program('input extras = [10] in 0..100\ninsured = 10 in extras\nboth = 10 in extras and 20 in extras'));
    expect([s.get('insured'), s.get('both')]).toEqual([num(1), num(0)]);
    s.set('extras', [10, 20]);
    expect(s.get('both')).toEqual(num(1));
    s.set('extras', []);
    expect([s.get('insured'), s.get('both')]).toEqual([num(0), num(0)]);
  });

  it('works in compiled host expressions', () => {
    const s = createSession(program('input extras = [10] in 0..100'));
    const c = s.compile('10 in extras');
    expect(c.diagnostics).toEqual([]);
    expect(c.evaluate()).toEqual(num(1));
    s.set('extras', [5]);
    expect(c.evaluate()).toEqual(num(0));
  });
});

describe('membership: precedence and parsing', () => {
  it('binds like ==: below arithmetic, above and, or and not', () => {
    expect([
      v('1 + 1 in [2]'),
      v('10 in [10] and 20 in [20]'),
      v('0 in [1] or 1 in [1]'),
      v('if 2 in [1, 2] then 5 else 6'),
      v('not 2 in [1]'),
    ]).toEqual([num(1), num(1), num(1), num(5), num(1)]);
  });

  it('is non-associative, like the other comparisons', () => {
    for (const text of ['v = 1 in [1] in [1]', 'v = 1 == 1 in [1]', 'v = 1 in [1] == 1', 'v = 1 not in [1] in [1]'])
      expect(onlyError(text).message, text).toBe('comparisons cannot be chained; use and');
    expect(v('(1 in [1]) in [1]')).toEqual(num(1));
    expect(v('(1 in [1]) == 1')).toEqual(num(1));
  });

  it.each([
    ['v = 1 not\n  in [1]\nafter = 2', 1, 7],
    ['v = 1\n  not\n  in [1]\nafter = 2', 2, 3],
    ['v = { 1 not\n  in [1] }\nafter = 2', 1, 9],
    ['fn f(x) x not\n  in [1]\nafter = 2', 1, 11],
    ['v = 1 not // comment\n  in [1]\nafter = 2', 1, 7],
  ])('reports one positioned split-operator error and preserves later statements: %s', (source, line, column) => {
    const p = program(source);
    expect(errors(p).map(d => ({ message: d.message, line: d.span.line, column: d.span.column }))).toEqual([
      { message: 'write "not in" on one line', line, column },
    ]);
    expect(get(p, 'after')).toEqual(num(2));
  });

  it('keeps a multiline prefix not and a newline before the complete not-in operator valid', () => {
    const p = program('v = not\n  0\na = 1\n  not in [2]\nb = (1 not\n  in [2])');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 'v'), get(p, 'a'), get(p, 'b')]).toEqual([num(1), num(1), num(1)]);
  });

  it('continues onto the next line, as other operators do', () => {
    expect(v('2\n  in [2]')).toEqual(num(1));
    expect(v('(2\n  not in [2])')).toEqual(num(0));
    // A line starting with `not in` continues the statement above, as one starting with `in` does.
    expect(v('2\n  not in [2]')).toEqual(num(0));
    expect(v('3\n  not in [2]')).toEqual(num(1));
    expect(v('2\n  in [2]')).toEqual(num(1));
  });
});

describe('membership: existing uses of "in" are unchanged', () => {
  it('reads input ranges', () => {
    const p = program('input x = 5 in 0..10\ninput y = 2 + 3 in 0..10\ninput extras = [10] in 0..100\ninput picked = []\ninput z = 1\n  in 0..2');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.name, i.default, i.range])).toEqual([['x', 5, { min: 0, max: 10 }], ['y', 5, { min: 0, max: 10 }], ['z', 1, { min: 0, max: 2 }]]);
    expect(p.arrayInputs!.map(i => [i.name, i.default, i.range])).toEqual([['extras', [10], { min: 0, max: 100 }], ['picked', [], undefined]]);
  });

  it('reads an input range after a default that uses membership in brackets', () => {
    const p = program('input x = (2 in [1, 2]) in 0..1\ninput y = max(0, 2 in [2]) in 0..1');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.default, i.range])).toEqual([[1, { min: 0, max: 1 }], [1, { min: 0, max: 1 }]]);
  });

  it.each([
    ['1 in [1]', 1], ['2 not in [1]', 1], ['1 in []', 0], ['1\n  in [1]', 1],
  ])('reads membership in an input if condition: %s', (condition, expected) => {
    const p = program(`input x = if ${condition} then 1 else 0 in 0..1\ninput outside = 2 in 0..3`);
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.map(i => [i.default, i.range])).toEqual([[expected, { min: 0, max: 1 }], [2, { min: 0, max: 3 }]]);
  });

  it('reads membership in an else-if input condition and preserves its final range', () => {
    const p = program('input x = if 0 then 0 else if 2 in [2] then 1 else 0 in 0..1');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs[0]).toMatchObject({ default: 1, range: { min: 0, max: 1 } });
  });

  it('keeps a positioned type error for membership in an input if condition', () => {
    expect(onlyError('input x = if 1 in 2 then 1 else 0 in 0..1')).toMatchObject({ message: expect.stringContaining('in needs an array on the right'), line: 1, column: 19, text: '2' });
  });

  it('reads `in [ … ]` after an input as a finite domain (#566), not a range', () => {
    expect(onlyError('input x = 5 in [1, 2]').message).toBe('the default 5 is not in the domain [1, 2]');
    expect(onlyError('input x = 5 in 1').message).toContain('a domain is a list of numbers');
  });

  it('reads for … in … with filters and bodies', () => {
    expect(v('sum(for x in [1, 2, 3] do x * 2)')).toEqual(num(12));
    expect(v('sum(for x in [1, 2, 3] if x > 1 then x)')).toEqual(num(5));
    expect(get(program('v = sum(for x in [1, 2, 3] if x > 1 do x)'), 'v')).toEqual(num(5));
    expect(v('sum(for x in range(1, 3) { y = x * 10; y })')).toEqual(num(60));
    expect(v('sum(for x\n  in [1, 2] do x)')).toEqual(num(3));
    expect(v('sum(for x in for y in [1, 2] do y * 3 do x)')).toEqual(num(9));
    expect(onlyError('v = for x of [1] do x').message).toBe('expected "in" after "for x": for x in array do expression');
  });

  it('keeps "in" reserved and "not" a prefix', () => {
    expect(onlyError('in = 1').message).toContain('"in" is a reserved word');
    expect(v('not 0')).toEqual(num(1));
    expect(errors(program('v = 1 not 2')).length).toBe(1);
  });
});

describe('membership: typing follows ==', () => {
  it('needs an array on the right, at the right side', () => {
    expect(onlyError('v = 1 in 2')).toMatchObject({ message: expect.stringContaining('in needs an array on the right'), text: '2' });
    expect(onlyError('r = { a: 1 }\nv = 1 in r')).toMatchObject({ message: expect.stringContaining('in needs an array on the right'), line: 2 });
    expect(onlyError('fn f(r) r.a + (1 in r)')).toMatchObject({ message: '"r" is used as a record with "a", but an array is needed', text: 'r' });
    expect(onlyError('fn f(n) (n + 1) + (1 in n)')).toMatchObject({ message: 'in needs an array on the right, such as [1, 2, 3]; "n" is a number', text: 'n' });
  });

  it('refuses a record against an array of numbers, at the in', () => {
    expect(onlyError('prices = [1]\nv = { a: 1 } in prices')).toEqual({ message: '"in" compares a record { a } with an array of numbers; the types can never be equal', line: 2, column: 5, text: '{ a: 1 } in prices' });
    expect(onlyError('r = { a: 1 }\nv = r in [1]')).toMatchObject({ message: '"in" compares a record { a } with an array of numbers; the types can never be equal', text: 'r in [1]' });
    expect(onlyError('r = { a: 1 }\nv = r not in [1]')).toMatchObject({ message: expect.stringContaining('"in" compares a record { a }'), text: 'r not in [1]' });
  });

  it('refuses an array against an array of numbers, at the in', () => {
    expect(onlyError('xs = [1]\nv = xs in [[1]]'.replace('[[1]]', '[1]'))).toMatchObject({ message: '"in" compares an array with an array of numbers; the types can never be equal', text: 'xs in [1]' });
    expect(onlyError('v = [1, 2] in [1]')).toMatchObject({ message: expect.stringContaining('"in" compares an array') });
  });

  it('refuses the same pairs inside functions, where the types are inferred', () => {
    expect(onlyError('fn f(r) r.a + ({ b: r } in [1])')).toMatchObject({ message: '"in" compares a record { b } with an array of numbers; the types can never be equal', text: '{ b: r } in [1]' });
    expect(onlyError('fn f(r) r.a + (r in [1])')).toMatchObject({ message: '"in" compares a record with "a" with an array of numbers; the types can never be equal', text: 'r in [1]' });
    expect(onlyError('fn f(xs) len(xs) + (xs in [1])')).toMatchObject({ message: '"in" compares an array with an array of numbers; the types can never be equal', text: 'xs in [1]' });
    // A parameter whose type is open takes the element type, as one side of == takes the other's.
    expect(onlyError('fn has(x, ys) x in ys\nv = has({ a: 1 }, [1])')).toMatchObject({ message: 'argument 2 of has is an array of numbers, but an array of records { a } is needed' });
  });

  it.each([
    ['fn f(x) { z: x, a: 2 } not in [1]', 'a record { z, a }', 9, '{ z: x, a: 2 } not in [1]'],
    ['fn f(r) r.z + r.a + (r not in [1])', 'a record with "z", "a"', 22, 'r not in [1]'],
  ])('describes known record fields in function membership errors: %s', (source, record, column, text) => {
    expect(onlyError(source)).toEqual({
      message: `"in" compares ${record} with an array of numbers; the types can never be equal`,
      line: 1, column, text,
    });
  });

  it.each([
    ['1 in [1] + 1', 10, '[1]', 'this is an array'],
    ['1 in -[1]', 11, '[1]', 'this is an array'],
    ['1 not in [1] + 1', 14, '[1]', 'this is an array'],
    ['1 in len(1)', 14, '1', 'len needs an array'],
  ])('keeps only the original right-operand error for %s', (expression, column, text, message) => {
    expect(onlyError('v = ' + expression)).toMatchObject({ message: expect.stringContaining(message), line: 1, column, text });
  });

  it('preserves independent operand errors while avoiding a cascading membership error', () => {
    const found = errors(program('v = ([1] + 1) in -[2]'));
    expect(found).toHaveLength(2);
    expect(found.every(d => d.message.includes('this is an array'))).toBe(true);
    expect(new Set(found.map(d => d.span.column)).size).toBe(2);
    const independent = errors(program('v = ([1] + 1) in 2'));
    expect(independent).toHaveLength(2);
    expect(independent.some(d => d.message.includes('in needs an array on the right'))).toBe(true);
  });

  it('keeps an invalid compiled membership binding invalid after reporting its operand error', () => {
    const s = createSession(program('input n = 1'));
    const binding = s.compile('1 in ([n] + 1)');
    expect(binding.diagnostics).toHaveLength(1);
    expect(binding.diagnostics[0]!.message).toContain('this is an array');
    expect(binding.evaluate()).toMatchObject({ kind: 'error' });
  });

  it('carries errors as == does', () => {
    expect(onlyError('v = nope in [1]').message).toBe('unknown name "nope"');
    const p = program('bad = 1 / 0\nv = bad in [1]\nw = 1 in [bad]');
    expect(get(p, 'v')).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
    expect(get(p, 'w')).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
    expect(get(program('n = 0\nv = 1 in [1, 1 / n]'), 'v')).toMatchObject({ kind: 'error', message: 'division by zero' });
  });
});

describe('== and in type like generic functions (DESIGN §4.4)', () => {
  // == is fn <T> equal(a: T, b: T); in is fn <T> contains(e: T, xs: [T]). T is inferred.
  it('rejects == and != between different types before anything runs', () => {
    for (const [text, message] of [
      ['v = 1 == {x: 1}', "a record { x } can't be compared with a number"],
      ['v = {x: 1} != 1', "a record { x } can't be compared with a number"],
      ['v = {x: 1} == {y: 1}', 'records with different fields can\'t be compared: { x } and { y }; only one has "x"'],
      ['r = {x: 1}\nv = if r == 1 then 5 else 6', '"r" { x } can\'t be compared with a number'],
    ] as [string, string][]) {
      expect(onlyError(text).message, text).toBe(message);
    }
  });

  it('checks a user function built on == at each call, per call', () => {
    const same = 'fn same(p, q) p == q';
    expect(v('same(1, 1) + same({x: 1}, {x: 2})', same)).toEqual(num(1));
    expect(onlyError(`${same}\nv = same(1, {x: 1})`)).toMatchObject({ message: 'argument 2 of same is a record { x }, but a number is needed', text: '{x: 1}' });
    expect(onlyError(`${same}\nv = same({x: 1}, {y: 1})`)).toMatchObject({ message: 'argument 2 of same has no field "x"', text: '{y: 1}' });
  });

  it('checks a user function built on in against the element type at the call', () => {
    expect(onlyError('fn has(e, xs) e in xs\nv = has({x: 1}, [1])')).toMatchObject({ message: 'argument 2 of has is an array of numbers, but an array of records { x } is needed', text: '[1]' });
  });
});

describe('membership: steps', () => {
  const limits = (maxSteps: number) => ({ ...DEFAULT_LIMITS, maxSteps });
  it('charges a step per element compared and stops at the first match', () => {
    const text = 'input n = 3000 in 1..5000\nxs = range(1, n)\nfirst = 1 in xs\nlast = n in xs';
    const roomy = createSession(program(text), limits(10_000));
    expect([roomy.get('first'), roomy.get('last')]).toEqual([num(1), num(1)]);
    // Making the array costs about n steps; finding the last element costs about n more.
    const tight = createSession(program(text), limits(4_500));
    expect(tight.get('first')).toEqual(num(1));
    expect(tight.get('last')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });
});

describe('membership: errors in the array', () => {
  it('builds the whole array first, so an error after a match is still the result', () => {
    const p = program('v = 1 in [1, [1, 2][5]]');
    expect(p.diagnostics.map(d => d.message)).toEqual(['this index is always outside the array: the index is 5, and the array has 2 elements (indexes 0 to 1)']);
    expect(get(p, 'v')).toMatchObject({ kind: 'error' });
  });
});

it.each([
  ['(r in [1]) + r.a', 10],
  ['r.a + (r in [1])', 16],
  ['(r not in [1]) + r.a', 10],
  ['r.a + (r not in [1])', 16],
])('reports record membership at its own expression regardless of inference order: %s', (body, column) => {
  const p = program('fn g(r) ' + body);
  expect(errors(p).map(d => ({ message: d.message, line: d.span.line, column: d.span.column }))).toEqual([
    { message: '"in" compares a record with "a" with an array of numbers; the types can never be equal', line: 1, column },
  ]);
});
