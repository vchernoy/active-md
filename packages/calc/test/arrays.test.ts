/*
 * Arrays, phase 1 (#376, docs/CALC-ARRAYS.md "Phase 1"): arrays of numbers from literals,
 * range(a, b) and for … in … do; sum, len, mean, min and max read them. Arrays live in document
 * definitions, block locals and if branches; a number is needed everywhere else.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse, parseExpression, type Program } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const num = (value: number) => ({ kind: 'value', value });
const get = (p: Program, name: string) => createSession(p).get(name);
const errors = (p: Program) => p.diagnostics.filter(d => d.severity === 'error');
/** Evaluate `v = <text>` after `prelude`, expecting no diagnostics. */
function v(text: string, prelude = '', messages: readonly string[] = []): unknown {
  const p = program(`${prelude}${prelude ? '\n' : ''}v = ${text}`);
  expect(p.diagnostics.map(d => d.message), text).toEqual(messages);
  return get(p, 'v');
}
/** The error of `text` and its position. */
function onlyError(text: string) {
  const found = errors(program(text));
  expect(found, text).toHaveLength(1);
  return { message: found[0]!.message, line: found[0]!.span!.line, column: found[0]!.span!.column };
}

describe('arrays: making and reading them', () => {
  it('reads a literal with sum, len, mean, min and max', () => {
    const prices = 'prices = [12, 30, 7.5]';
    expect([v('sum(prices)', prices), v('len(prices)', prices), v('mean(prices)', prices), v('min(prices)', prices), v('max(prices)', prices)])
      .toEqual([num(49.5), num(3), num(16.5), num(7.5), num(30)]);
    expect(v('sum([1, 2, 3,])')).toEqual(num(6));
    expect(v('sum([\n  1,\n  2\n])')).toEqual(num(3));
    // min and max still take numbers.
    expect([v('max(1, 5, 3)'), v('min(4)')]).toEqual([num(5), num(4)]);
  });

  it('makes whole numbers with range(a, b), inclusive and possibly empty', () => {
    expect([v('sum(range(1, 4))'), v('len(range(3, 3))'), v('len(range(5, 1))'), v('sum(range(-2, 2))')]).toEqual([num(10), num(1), num(0), num(0)]);
  });

  it('maps and filters with for … in … do', () => {
    const prices = 'prices = [12, 30, 7.5]';
    expect(v('sum(for p in prices do p * 2)', prices)).toEqual(num(99));
    expect(v('len(for p in prices if p > 10 then p)', prices)).toEqual(num(2));
    expect(v('sum(for i in range(1, 4) if i % 2 == 1 then i ^ 2)')).toEqual(num(1 + 9));
    // The body extends to the end of the expression, and if, then and do can start lines.
    expect(v('sum(for x in [1, 2, 3]\n  if x > 1\n  then x * 10 + 1)')).toEqual(num(21 + 31));
    expect(v('sum(for x in [1, 2, 3]\n  do x * 10 + 1)')).toEqual(num(11 + 21 + 31));
    // A for over a for, and the name shadows an outer one.
    expect(v('sum(for y in (for x in [1, 2] do x * 3) do y + x)', 'x = 100')).toEqual(num(3 + 6 + 200));
  });

  it('names arrays in definitions and blocks, and reads them in if branches', () => {
    const p = program('xs = [1, 2, 3]\nsq = for x in xs do x * x\ntotal = sum(sq)\nn = len(xs)\nt = { ys = for x in xs if x > 1 then x; sum(ys) * 2 }\nu = sum(if n > 2 then xs else [0])');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect([s.get('total'), s.get('n'), s.get('t'), s.get('u')]).toEqual([num(14), num(3), num(10), num(6)]);
    // An array name is not a definition: it has no result of its own.
    expect(p.definitions.map(d => d.name)).toEqual(['total', 'n', 't', 'u']);
    expect(p.names.get('xs')).toMatchObject({ kind: 'array' });
    expect(s.get('xs')).toEqual({ kind: 'array', items: [1, 2, 3] });
  });

  it('follows inputs, lengths included', () => {
    const p = program('input rate = 5 in 0..20\ninput n = 3 in 0..24\nmonths = range(1, n)\ngrowth = for m in months do 1000 * (1 + rate / 100) ^ (m / 12)\nlast = max(growth)\ncount = len(growth)');
    expect(p.diagnostics.map(d => [d.severity, d.message])).toEqual([['warning', 'growth can be empty; max needs at least one element (guard it: if len(growth) == 0 then none else max(growth))']]);
    // Arrays are strict, so the count depends on what the elements read too.
    expect([...p.definitions.find(d => d.name === 'count')!.deps].sort()).toEqual(['n', 'rate']);
    const s = createSession(p);
    expect(s.get('count')).toEqual(num(3));
    s.set('n', 12);
    expect([s.get('count'), s.get('last')]).toEqual([num(12), num(1050)]);
    s.set('n', 0);
    expect(s.get('count')).toEqual(num(0));
    expect(s.get('last')).toMatchObject({ kind: 'error', message: 'max of an empty array' });
  });

  it('works in bindings and in constant input metadata', () => {
    const p = program('xs = [4, 5]\ninput k = 1 in 0..len([1, 2, 3])');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs[0]?.range).toEqual({ min: 0, max: 3 });
    const binding = parseExpression(p, 'sum(xs) + len(range(1, 3))');
    expect(binding.diagnostics).toEqual([]);
    expect(createSession(p).compile('sum(xs) + len(range(1, 3))').evaluate()).toEqual(num(12));
    expect(parseExpression(p, 'xs').diagnostics.map(d => d.message)).toEqual(['"xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it']);
  });

  it('keeps sum, len, mean and range usable as names, and lets a function of that name win', () => {
    expect(v('sum * 2', 'range = 5\nsum = range + 1\nlen = 1\nmean = 2')).toEqual(num(12));
    expect(v('sum(3)', 'fn sum(x) x * 10')).toEqual(num(30));
    expect(v('len(2, 3)', 'fn len(a, b) a + b')).toEqual(num(5));
  });
});

describe('arrays: a named array means what it meant where it was defined', () => {
  it('reads document names, whatever locals or loop names the reader has', () => {
    const p = program('x = 100\nxs = [x, 1]\nv = { x = 1; sum(xs) + x }\nw = sum(for x in [1, 2] do sum(xs))');
    expect(errors(p)).toEqual([]);
    expect(get(p, 'v')).toEqual(num(102));
    expect(get(p, 'w')).toEqual(num(202));
    // In a binding too, and a local array of the same name still wins inside its block.
    expect(createSession(p).compile('{ x = 5; sum(xs) * x }').evaluate()).toEqual(num(505));
    expect(v('{ xs = [2]; sum(xs) }', 'xs = [1]')).toEqual(num(2));
  });

  it('keeps the functions visible at its definition', () => {
    const p = program('xs = range(1, 3)\nfn range(a, b) a + b\nv = sum(xs)\nw = range(1, 3)');
    expect(errors(p)).toEqual([]);
    expect(get(p, 'v')).toEqual(num(6));
    expect(get(p, 'w')).toEqual(num(4));
  });

  it('passes its error to its readers', () => {
    const p = program('xs = [nope]\nnope = 5\nv = sum(xs)\nw = len(for x in xs do x)');
    expect(errors(p).map(d => d.message)).toEqual(['"nope" is used before it is defined (line 2)']);
    expect(get(p, 'v')).toMatchObject({ kind: 'error', message: 'depends on an error in xs' });
    expect(get(p, 'w')).toMatchObject({ kind: 'error', message: 'depends on an error in xs' });
    expect(createSession(p).compile('sum(xs)').evaluate()).toMatchObject({ kind: 'error' });
  });

  it('follows the inputs it reads, through every reader', () => {
    const p = program('input n = 3 in 1..10\ninput k = 2 in 1..10\nxs = for i in range(1, n) do i * k\nv = { n = 100; sum(xs) + n }\nw = len(xs)');
    expect(errors(p)).toEqual([]);
    const s = createSession(p);
    expect([s.get('v'), s.get('w')]).toEqual([num(112), num(3)]);
    s.set('n', 4);
    expect([s.get('v'), s.get('w')]).toEqual([num(120), num(4)]);
    s.set('k', 1);
    expect([s.get('v'), s.get('w')]).toEqual([num(110), num(4)]);
  });

  it('is evaluated once per reader, however often the reader reads it', () => {
    const big = 'input n = 9000 in 1..9000\nxs = range(1, n)\n';
    const once = createSession(program(`${big}v = sum(xs)`), { ...DEFAULT_LIMITS, maxSteps: 40_000 });
    expect(once.get('v')).toEqual(num(9000 * 9001 / 2));
    const thrice = createSession(program(`${big}v = sum(xs) + len(xs) + max(xs)`), { ...DEFAULT_LIMITS, maxSteps: 40_000 });
    expect(thrice.get('v')).toEqual(num(9000 * 9001 / 2 + 9000 + 9000));
  });
});

describe('arrays: the empty literal [] (#388)', () => {
  it('is an empty array wherever an array fits', () => {
    const p = program('input n = 0 in 0..10\nxs = if n > 0 then range(1, n) else []\nv = sum(xs) + len(xs)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('v')).toEqual(num(0));
    s.set('n', 4);
    expect(s.get('v')).toEqual(num(14));
    expect(v('sum(for x in [] do x * 2)')).toEqual(num(0));
    expect(v('{ ys = []; len(ys) }')).toEqual(num(0));
    expect(v('len(if 1 then [] else [1, 2]) + len(if 0 then [] else for x in [1, 2] if x > 1 then x)')).toEqual(num(1));
    expect(v('sum([]) + 1')).toEqual(num(1));
    expect(createSession(program('x = 1')).compile('len([]) + sum([])').evaluate()).toEqual(num(0));
  });

  it('gives errors for mean, min and max of it, as for any empty array', () => {
    for (const fn of ['mean', 'min', 'max']) expect(v(`${fn}([])`, '', [`the array is always empty; ${fn} needs at least one element`])).toMatchObject({ kind: 'error', message: `${fn} of an empty array`, span: { line: 1, column: 5 } });
  });

  it('warns when a name is only ever empty', () => {
    const p = program('xs = []\nv = len(xs)');
    expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', message: '"xs" is always an empty array; [] is useful as a branch, such as if c then xs else []', span: expect.objectContaining({ line: 1, column: 1 }) })]);
    expect(get(p, 'v')).toEqual(num(0));
    // Not when it is one of several branches.
    expect(program('xs = if 1 then [] else [1]').diagnostics).toEqual([]);
  });

  it('keeps the errors for malformed or nested literals', () => {
    expect(onlyError('v = len([,])')).toEqual({ message: 'unexpected ","', line: 1, column: 10 });
    expect(onlyError('v = len([')).toMatchObject({ line: 1 });
    // Arrays of arrays are supported since CALC-NESTED milestone 4c (nested-arrays.test.ts).
    expect(v('len([[]])')).toEqual(num(1));
    expect(onlyError('xs = []\nv = xs + 1')).toMatchObject({ message: expect.stringMatching(/^"xs" is an array; use sum\(xs\)/), line: 2, column: 5 });
  });
});

describe('arrays: for bodies (#396)', () => {
  const arr = 'arr = [-5, 50, 150, 3]';
  it('reads do, or starts the body at "{", "if" or "for"', () => {
    expect(v('sum(for x in arr do x * 2)', arr)).toEqual(num(396));
    expect(v('sum(for x in arr { x * 2 })', arr)).toEqual(num(396));
    expect(v('sum(for x in arr do { x * 2 })', arr)).toEqual(num(396));
    expect(v('sum(for x in arr if x > 0 then x else 0)', arr)).toEqual(num(203));
    expect(v('sum(for x in range(1, 4) do sum(for y in range(1, x) do y))')).toEqual(num(20));
    // A source that ends in "}" needs "do" before a "{" body.
    expect(v('sum(for x in { ys = [1, 2]; ys } do { x })')).toEqual(num(3));
    // The body can start on the next line.
    expect(v('sum(for x in arr\n  { x * 3 })', arr)).toEqual(num(594));
    expect(v('len(for x in arr\n  if x > 0\n  then x)', arr)).toEqual(num(3));
  });

  it('leaves an element out when the body ends in an if without else', () => {
    expect(v('len(for x in arr if x > 0 then x)', arr)).toEqual(num(3));
    expect(v('sum(for x in arr do if x > 0 then x)', arr)).toEqual(num(203));
    // The condition can read the body's locals.
    expect(v('sum(for x in arr { y = x * 2; if y > 10 then y })', arr)).toEqual(num(400));
    // A chain without a final else leaves out what no branch takes.
    expect(v('sum(for x in arr\n  if x > 100 then x\n  else if x < 0 then -x)', arr)).toEqual(num(155));
    expect(v('sum(for x in arr if x > 0 then x else { d = -x; if d > 3 then d })', arr)).toEqual(num(208));
    // A constant condition folds; the array is empty or whole.
    expect(v('len(for x in arr if 1 > 2 then x)', arr)).toEqual(num(0));
    expect(v('len(for x in arr if 2 > 1 then x)', arr)).toEqual(num(4));
  });

  it('follows inputs through the condition', () => {
    const p = program('input lo = 0 in -10..200\narr = [-5, 50, 150, 3]\nv = len(for x in arr if x > lo then x)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('v')).toEqual(num(3));
    s.set('lo', 100);
    expect(s.get('v')).toEqual(num(1));
  });

  it('allows a missing else only at the end of a for body', () => {
    const here = 'if needs else here; an element can be skipped only by the result of the for body';
    expect(onlyError('arr = [1]\nv = sum(for x in arr do (if x > 0 then x) + 1)')).toEqual({ message: here, line: 2, column: 26 });
    expect(onlyError('arr = [1]\nv = sum(for x in arr { a = if x > 0 then x; a })')).toMatchObject({ message: here, line: 2, column: 28 });
    expect(onlyError('arr = [1]\nv = sum(for x in arr do max(if x > 0 then x, 1))')).toMatchObject({ message: here, line: 2, column: 29 });
    expect(onlyError('arr = [1]\nv = sum(for x in arr if x > 0 then (if x < 100 then x) else 0)')).toMatchObject({ message: here, line: 2, column: 37 });
    expect(onlyError('arr = [1]\nv = sum(for x in (if 1 then arr) do x)')).toMatchObject({ line: 2 });
    expect(onlyError('v = if 1 > 0 then 1')).toMatchObject({ message: 'expected "else": an if needs both branches, if condition then a else b', line: 1, column: 20 });
  });

  it('needs do before any other body, and after a source that ends in "}"', () => {
    expect(onlyError('arr = [1]\nv = sum(for x in arr -x)')).toMatchObject({ message: 'expected "do": for x in array do expression, or for x in array { … }', line: 2, column: 24 });
    expect(onlyError('v = sum(for x in { ys = [1]; ys } { x })')).toEqual({ message: 'expected "do": "{" right after "}" needs it, for x in array do { … }', line: 1, column: 35 });
  });

  it('reads a call-form if as an ordinary body (#397 review)', () => {
    expect(v('sum(for x in [1, 2] if(x > 1, x, 0))')).toEqual(num(2));
    expect(v('sum(for x in [1, 2] do if(x > 1, x, 0))')).toEqual(num(2));
  });

  it('parses and prepares nested loops in time linear in their depth (#397 review)', () => {
    // Each level's source or condition holds the level below. Read twice per level, or measured
    // three times per level for its cost, 25 levels would take hours.
    const nest = (level: (i: number, inner: string) => string) => {
      let src = '[1]';
      for (let i = 0; i < 25; i++) src = level(i, src);
      return `v = len(${src})`;
    };
    for (const level of [
      (i: number, inner: string) => `for y${i} in [1] if len(${inner}) > 0 then y${i}`,
      (i: number, inner: string) => `for y${i} in [1] do if len(${inner}) > 0 then y${i}`,
      (i: number, inner: string) => `for y${i} in [1] if len(${inner}) > 0 do y${i}`,
      (i: number, inner: string) => `for y${i} in [1] do len(${inner}) + y${i}`,
    ]) {
      const started = performance.now();
      const p = program(nest(level));
      expect(performance.now() - started).toBeLessThan(2000);
      expect(errors(p)).toEqual([]);
      expect(get(p, 'v')).toEqual(num(1));
    }
  });

  it('names an element without a name in that warning as it is written', () => {
    expect(program('xs = [1, 2]\nv = len(for _ in xs if 1 do 2)').diagnostics.map(d => d.message)).toEqual(['write "then" here: for _ in … if condition then value; "if … do" is the older form']);
  });

  it('keeps the 0.23.0 filter "if c do e", with a warning that suggests then', () => {
    const p = program('arr = [-5, 50, 150, 3]\nv = len(for x in arr if x > 0 do x)');
    expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', message: 'write "then" here: for x in … if condition then value; "if … do" is the older form', span: expect.objectContaining({ line: 2, column: 31 }) })]);
    expect(get(p, 'v')).toEqual(num(3));
    // An array name defined with it gets the warning too.
    expect(program('xs = for x in [1, 2] if x > 1 do x').diagnostics).toMatchObject([{ severity: 'warning', name: 'xs' }]);
    expect(onlyError('arr = [1]\nv = sum(for x in arr if x > 0 do x else 0)')).toEqual({ message: '"else" doesn\'t follow "if … do"; write if condition then a else b', line: 2, column: 36 });
  });
});

describe('arrays: indexing from 0 (#406)', () => {
  const prices = 'prices = [12, 30, 7.5]';
  it('reads an element of any array', () => {
    expect(v('prices[0] + prices[len(prices) - 1]', prices)).toEqual(num(19.5));
    expect(v('[1, 2, 3][1] + range(1, 5)[4] + (for x in [1, 2] do x * 10)[1]')).toEqual(num(27));
    expect(v('{ first = prices[0]; first * 2 }', prices)).toEqual(num(24));
    expect(createSession(program(prices)).compile('prices[2] * 2').evaluate()).toEqual(num(15));
  });

  it('follows an input index, and reports one out of range or not whole where it is', () => {
    const p = program(`input k = 1 in 0..5\n${prices}\nv = prices[k]`);
    // The length analysis (CALC-NESTED "Checks") warns before anything runs.
    expect(p.diagnostics.map(d => [d.severity, d.message])).toEqual([['warning', 'prices[k] can be outside prices: the index is 0 to 5, and prices has 3 elements (indexes 0 to 2)']]);
    const s = createSession(p);
    expect(s.get('v')).toEqual(num(30));
    s.set('k', 3);
    expect(s.get('v')).toEqual({ kind: 'error', message: 'index 3 is outside the array: it has 3 elements, indexes 0 to 2', span: expect.objectContaining({ line: 3, column: 12 }) });
    expect(program('v = [1, 2][1.5]').diagnostics.map(d => d.message)).toEqual(['the index 1.5 never reads an element: an index must be a whole number']);
    expect(v('[1, 2][1.5]', '', ['the index 1.5 never reads an element: an index must be a whole number'])).toMatchObject({ kind: 'error', message: 'an index must be a whole number, got 1.5', span: { line: 1, column: 12 } });
    expect(v('[1][-1]', '', ['this index is always outside the array: the index is -1, and the array has 1 element (indexes 0 to 0)'])).toMatchObject({ kind: 'error', message: 'index -1 is outside the array: it has 1 element, indexes 0 to 0' });
    expect(v('(for x in [1] if x > 5 then x)[0]')).toMatchObject({ kind: 'error', message: 'index 0 is outside the array: it is empty' });
  });

  it('indexes only arrays, on the same line', () => {
    expect(onlyError('x = 3\nv = x[0]')).toEqual({ message: '"x" is a number, not an array, so it can\'t be indexed', line: 2, column: 5 });
    expect(onlyError('r = { a: 1 }\nv = r[0]')).toEqual({ message: '"r" is a record, not an array; read it by field, such as .a', line: 2, column: 5 });
    expect(onlyError('v = [1, 2][]')).toEqual({ message: 'expected an index between "[" and "]", such as xs[0]', line: 1, column: 11 });
    expect(onlyError('v = [1, 2][0')).toMatchObject({ message: 'missing "]" for the index opened on line 1' });
    // On the next line, "[" starts an array literal: a block's result stays an array.
    expect(v('sum({ ys = [5]\n[sum(ys), 2] })')).toEqual(num(7));
  });
});

describe('arrays: in functions (#406)', () => {
  it('passes, returns and builds arrays', () => {
    const p = program('fn total(xs) sum(xs)\nfn big(xs, limit) for x in xs if x > limit then x\nfn scaled(xs, k) for x in xs do x * k\nprices = [12, 30, 7.5]\nt = total(big(prices, 10))\ns = scaled(prices, 2)\nu = sum(s) + s[1]');
    expect(p.diagnostics).toEqual([]);
    expect([get(p, 't'), get(p, 'u')]).toEqual([num(42), num(159)]);
    expect(p.names.get('s')).toMatchObject({ kind: 'array' });
    expect(v('first(range(5, 9))', 'fn first(xs) xs[0]')).toEqual(num(5));
    expect(v('len(mk(4))', 'fn mk(n) range(1, n)')).toEqual(num(4));
    expect(v('m([4, 9, 1])', 'fn m(xs) min(xs) + max(xs)')).toEqual(num(10));
    // min and max of one value still take a number in a body, and a generic one takes either (#409 review).
    expect(v('f(4)', 'fn f(x) min(x)')).toEqual(num(4));
    expect(v('f([4, 9, 1]) + f(3)', 'fn f(x) max(x)')).toEqual(num(12));
    expect(v('g()', 'fn g() max(4)')).toEqual(num(4));
    expect(v('h(5)', 'fn h(x) min(x) + x')).toEqual(num(10));
    expect(onlyError('fn k(r) min(r.a) + max(r)')).toMatchObject({ message: expect.stringContaining('is a record; max takes a number or an array') });
    expect(v('len(upTo(0)) + len(upTo(3))', 'fn upTo(n) if n > 0 then range(1, n) else []')).toEqual(num(3));
    expect(v('sum(pick(1, [1, 2], [3]))', 'fn pick(c, a, b) if c then a else b')).toEqual(num(3));
    expect(v('len(id([1, 2, 3]))', 'fn id(x) x')).toEqual(num(3));
  });

  it('reads document arrays in document scope, and follows inputs through a call', () => {
    expect(v('withDoc(2)', 'prices = [1, 2, 3]\nfn withDoc(k) sum(prices) * k')).toEqual(num(12));
    const p = program('input n = 3 in 1..10\nfn upTo(m) range(1, m)\nxs = upTo(n)\nv = sum(xs)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect(s.get('v')).toEqual(num(6));
    s.set('n', 4);
    expect(s.get('v')).toEqual(num(10));
    expect(s.get('xs')).toEqual({ kind: 'array', items: [1, 2, 3, 4] });
  });

  it('reports arrays and numbers in each other\'s place, at the call or in the body', () => {
    expect(onlyError('fn total(xs) sum(xs)\nv = total(5)')).toEqual({ message: 'argument 1 of total is a number, but an array is needed', line: 2, column: 11 });
    expect(onlyError('fn inc(x) x + 1\nv = inc([1])')).toMatchObject({ message: 'argument 1 of inc is an array, but a number is needed', line: 2, column: 9 });
    expect(onlyError('fn f(xs) xs.a\nv = f([1])')).toMatchObject({ message: 'argument 1 of f is an array, but a record with "a" is needed' });
    expect(onlyError('fn pick(c, a, b) if c then a else b\nv = pick(1, [1, 2], 3)')).toMatchObject({ message: 'argument 3 of pick is a number, but an array is needed', line: 2, column: 21 });
    expect(onlyError('fn bad(x) [1, 2] + x')).toMatchObject({ message: 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it', line: 1, column: 11 });
    expect(program('fn nest(x) [[x]]').diagnostics).toEqual([]);
    expect(onlyError('fn f(xs) xs[0] + len(xs.a)')).toMatchObject({ message: '"xs" is an array, not a record, so it has no field "a"' });
    expect(onlyError('fn f(x) len(x) + x')).toMatchObject({ message: expect.stringContaining('"x"') });
    expect(program('fn eq(xs) xs == [1]').diagnostics).toEqual([]);
  });

  it('lets a function named like an array function replace it, in bodies too', () => {
    expect(v('sum(4)', 'fn sum(a) a * 2')).toEqual(num(8));
    expect(v('twice(3)', 'fn sum(a) a * 2\nfn twice(x) sum(x)')).toEqual(num(6));
  });
});

describe('arrays: host results (#406)', () => {
  it('gives an array name its elements, frozen, and errors as errors', () => {
    const p = program('input n = 3 in 0..20000\nxs = range(1, n)\nfn sq(a) for x in a do x * x\nys = sq(xs)\nbad = [nope]\nnope = 1\nbig = range(1, n * 10)');
    const s = createSession(p);
    expect(s.get('ys')).toEqual({ kind: 'array', items: [1, 4, 9] });
    expect(Object.isFrozen(s.get('xs'))).toBe(true);
    expect(Object.isFrozen((s.get('xs') as { items: readonly number[] }).items)).toBe(true);
    expect(s.get('bad')).toMatchObject({ kind: 'error', message: '"nope" is used before it is defined (line 6)' });
    s.set('n', 2000);
    expect(s.get('big')).toMatchObject({ kind: 'error', message: 'range(1, 20000) would have 20000 elements (limit 10000)' });
    expect(s.get('missing_name')).toBeUndefined();
  });
});

describe('arrays: limits and errors at evaluation', () => {
  it('bounds a range and reports what is wrong with its ends', () => {
    expect(get(program('v = len(range(1, 20000))'), 'v')).toMatchObject({ kind: 'error', message: 'range(1, 20000) would have 20000 elements (limit 10000)' });
    expect(get(program('v = len(range(1, 10000))'), 'v')).toEqual(num(10000));
    expect(get(program('v = sum(range(1, 2.5))'), 'v')).toMatchObject({ kind: 'error', message: 'range needs whole numbers, got 1 and 2.5' });
  });

  it('gives 0 for sum and len of an empty array, and an error for mean, min and max', () => {
    const empty = 'for x in [1] if x > 5 then x';
    expect([v(`sum(${empty})`), v(`len(${empty})`)]).toEqual([num(0), num(0)]);
    for (const fn of ['mean', 'min', 'max']) expect(get(program(`v = ${fn}(${empty})`), 'v')).toMatchObject({ kind: 'error', message: `${fn} of an empty array` });
  });

  it('makes an error in any element the error of the array', () => {
    const p = program('input d = 0 in 0..2\nv = len([1, 2 / d])');
    expect(get(p, 'v')).toMatchObject({ kind: 'error', message: 'division by zero' });
    const s = createSession(p);
    s.set('d', 1);
    expect(s.get('v')).toEqual(num(2));
  });

  it('charges steps per element, within the host budget', () => {
    const text = 'input n = 10 in 0..10000\nv = sum(for i in range(1, n) do i)';
    const tight = createSession(program(text), { ...evaluateLimits(), maxSteps: 200 });
    expect(tight.get('v')).toEqual(num(55));
    tight.set('n', 10000);
    expect(tight.get('v')).toMatchObject({ kind: 'error', message: expect.stringContaining('too many steps') });
  });
});

describe('arrays: errors at the author, with positions', () => {
  it('reports an array where a number is needed', () => {
    expect(onlyError('xs = [1, 2]\nv = xs + 1')).toEqual({ message: '"xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it', line: 2, column: 5 });
    // An array without a name is "this", never a made-up name such as "range(…)".
    expect(onlyError('v = max(range(1, 3), 4)')).toEqual({ message: 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it', line: 1, column: 9 });
    expect(onlyError('v = { ys = [1]; ys * 2 }')).toMatchObject({ message: expect.stringMatching(/^"ys" is an array; use sum\(ys\)/) });
    expect(onlyError('v = 1 + [1, 2]')).toMatchObject({ message: 'this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it', line: 1, column: 9 });
    // A definition whose value is an array is an array name, not an error.
    expect(program('v = [1, 2]').diagnostics).toEqual([]);
    expect(onlyError('xs = [1, 2]\nv = if xs then 1 else 2')).toMatchObject({ line: 2, column: 8 });
    expect(program('xs = [1, 2]\nv = xs == xs').diagnostics).toEqual([]);
  });

  it('reports a number where an array is needed', () => {
    expect(onlyError('v = sum(5)')).toEqual({ message: 'sum needs an array, such as [1, 2, 3], range(1, 10) or for x in … do …; this is a number', line: 1, column: 9 });
    expect(onlyError('v = len(for x in 5 do x)')).toEqual({ message: 'for needs an array after "in", such as [1, 2, 3] or range(1, 10); this is a number', line: 1, column: 18 });
  });

  it('reports what phase 1 leaves out', () => {
    // Arrays of arrays are supported since CALC-NESTED milestone 4c; their elements have one type.
    expect(onlyError('v = len([[1], 2])')).toEqual({ message: 'every element of an array has the same type: element 1 is an array of numbers, element 2 is a number', line: 1, column: 15 });
    expect(onlyError('v = sum([{ a: 1 }])')).toEqual({ message: 'sum needs an array of numbers; this is an array of records { a }: use a column, such as sum(for r in … do r.a)', line: 1, column: 9 });
    expect(onlyError('v = sum(for x in [1] do [x])')).toEqual({ message: 'sum needs an array of numbers; this is an array of arrays of numbers: reduce each element first, such as sum(for row in … do sum(row))', line: 1, column: 9 });
    expect(onlyError('xs = [1, 2]\nv = xs.a')).toEqual({ message: '"xs" is an array, not a record, so it has no field "a"', line: 2, column: 5 });
    expect(onlyError('xs = [1, 2]\nv = sum(xs with { a: 1 })')).toMatchObject({ message: 'with works on records; this is an array', line: 2, column: 9 });
    expect(onlyError('v = sum(if 1 then [1] else 2)')).toMatchObject({ message: 'the branches of if must all be arrays, all numbers, or all records with the same fields' });
  });

  it('lets records hold arrays, also through a function (CALC-NESTED milestone 4b; more in record-fields-arrays.test.ts)', () => {
    const p = parse([{ id: 'b', text: 'fn rec(xs) { a: xs }\nv = len(rec([1, 2]).a)\nfn f(x) { a: [x] }\nw = f(3).a[0]' }]);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    expect([s.get('v'), s.get('w')]).toEqual([{ kind: 'value', value: 2 }, { kind: 'value', value: 3 }]);
    expect(program('fn g(x) { a: [[x]] }\nv = g(2).a[0][0]').diagnostics).toEqual([]);
  });

  it('reports malformed syntax', () => {
    const cases: [string, string, number][] = [
      ['v = sum([1, 2', 'missing "]" for the array opened on line 1', 14],
      ['v = sum([1 2])', 'expected "," or "]" in the array', 12],
      ['v = sum(for 1 in [1] do 2)', 'expected a name or a pattern { … } after "for": for x in array do expression', 13],
      ['v = sum(for x of [1] do 2)', 'expected "in" after "for x": for x in array do expression', 15],
      ['v = sum(for x in [1] x)', 'expected "do": for x in array do expression, or for x in array { … }', 22],
      ['v = sum(for x in [1] if x x)', 'expected "then" after the condition: if condition then a else b', 27],
      ['v = sum([1], 2)', 'sum takes 1 argument, got 2', 5],
      ['v = sum(range(1))', 'range takes 2 arguments, got 1', 9],
    ];
    for (const [text, message, column] of cases) expect(onlyError(text), text).toEqual({ message, line: 1, column });
  });

  it('reports the name of a function in an array, which is no value (#858)', () => {
    const message = '"f" is a function; call it as f(…)';
    const cases: [string, number][] = [
      ['xs = [1, f]', 10], ['xs = [[f]]', 8], ['xs = [1, f + 1]', 10], ['xs = range(1, f)', 15], ['xs = [1, sum([f])]', 15],
      ['xs = for x in [1] do f', 22], ['xs = scan s = 0 for x in [1] do f + s + x', 33], ['rows = [{ a: 1, b: f }]', 20],
      ['r = { xs: [1, f] }', 15], ['xs = if 1 then [1] else [f]', 26],
    ];
    for (const [text, column] of cases) expect(onlyError(`fn f(x) x\n${text}`), text).toEqual({ message, line: 2, column });
    // Its readers say that the array has an error, and a local of that name is a value.
    const s = createSession(program('fn f(x) x\nxs = [1, f]\nn = len(xs)'));
    expect(s.get('n')).toMatchObject({ kind: 'error', message: 'depends on an error in xs' });
    expect(program('fn f(x) x\nxs = for f in [1, 2] do f\nys = { f = 3; [f] }\nzs = [f(1)]').diagnostics).toEqual([]);
  });

  it('reports it also where the array gave a result without it, as for a value (#858)', () => {
    const at = (text: string) => program(text).diagnostics.map(d => [d.message, d.span.line]);
    // `e` is a constant too: the array took 2.718….
    expect(at('fn e(x) x\nxs = [1, e]')).toEqual([['"e" shadows the built-in constant', 1], ['"e" is a function; call it as e(…)', 2]]);
    for (const unread of ['xs = if 1 > 0 then [1] else [f]\nn = sum(xs)', 'rows = [{ a: 1, b: f }]\nn = rows[0].a', 'v = if 1 > 0 then 1 else f']) {
      expect(at(`fn f(x) x\n${unread}`), unread).toEqual([['"f" is a function; call it as f(…)', 2]]);
    }
  });

  it('reports the function of a module in an array of it, and in one bound to it (#858)', () => {
    const at = (text: string) => program(text).diagnostics.map(d => [d.message, d.span.line]);
    expect(at('module m {\n  fn p(x) x\n  xs = [1, p]\n  export { xs }\n}\nn = m.xs[0]')).toEqual([['"p" is a function; call it as p(…)', 3]]);
    expect(at('fn f(x) x\nmodule order {\n  input xs = [1, 2]\n  total = sum(xs)\n  export { total }\n}\nmodule cheap = order with { xs: [1, f] }\nn = cheap.total'))
      .toEqual([['"f" is a function; call it as f(…)', 7]]);
  });

  it('checks names inside arrays and the order of definitions', () => {
    expect(onlyError('xs = [1, nope]')).toMatchObject({ message: 'unknown name "nope"', line: 1, column: 10 });
    expect(onlyError('v = sum(xs)\nxs = [1]')).toMatchObject({ message: '"xs" is used before it is defined (line 2)', line: 1, column: 9 });
    expect(onlyError('xs = [1]\nxs = [2]')).toMatchObject({ message: '"xs" is already defined on line 1; each name is defined once', line: 2, column: 1 });
    expect(onlyError('v = sum(for x in [1] do x + y)')).toMatchObject({ message: 'unknown name "y"' });
    // The name of a for is not visible after it.
    expect(onlyError('v = sum(for x in [1] do x) + x')).toMatchObject({ message: 'unknown name "x"; "x" is local to the for on line 1', line: 1, column: 30 });
    expect(onlyError('ys = for x in [1] do x\nv = x')).toEqual({ message: 'unknown name "x"; "x" is local to the for on line 1', line: 2, column: 5 });
    expect(onlyError('v = { b = 1; b } + b')).toMatchObject({ message: 'unknown name "b"; "b" is local to the block on line 1' });
  });
});

function evaluateLimits() {
  return { maxSourceLength: 100_000, maxDefinitions: 1000, maxSteps: 1_000_000, maxDepth: 200 };
}
// `evaluate` stays importable for hosts that evaluate whole programs.
void evaluate;
