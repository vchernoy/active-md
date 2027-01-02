import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, evaluateExpr, parse } from '../src/index.js';
import { Budget } from '../src/budget.js';
import { isStackOverflow } from '../src/evaluation-error.js';

/**
 * Long chains of definitions, each built from the one before. A document array reads the array
 * before it through a reference that carries that array's whole expression, so the simplifier's
 * passes saw a tree one level deeper per array and overflowed the stack on long chains.
 */

const errors = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'calc', text }], limits).diagnostics.filter(d => d.severity === 'error');
const session = (text: string, limits = DEFAULT_LIMITS) => createSession(parse([{ id: 'calc', text }], limits), limits);
/** `a0 = [1, 2, 3]`, then `n` arrays each made from the one before by `next`, then `uses`. */
const arrays = (n: number, next: (previous: string) => string, uses: string[]) => [
  'a0 = [1, 2, 3]',
  ...Array.from({ length: n }, (_, i) => `a${i + 1} = ${next(`a${i}`)}`),
  ...uses,
].join('\n');
const comprehension = (p: string) => `for x in ${p} do x + 1`;
const big = { ...DEFAULT_LIMITS, maxSourceLength: 1 << 20, maxDefinitions: 10_000 };
const tooDeep = { kind: 'error', message: expect.stringMatching(/nest(ed|s) too deeply/) };

describe('long chains of arrays', () => {
  it('evaluates a moderate chain of comprehensions as before', () => {
    const s = session(arrays(200, comprehension, ['s = sum(a200)', 'first = a200[0]', 'n = len(a200)']));
    expect(s.get('s')).toEqual({ kind: 'value', value: 201 + 202 + 203 });
    expect(s.get('first')).toEqual({ kind: 'value', value: 201 });
    expect(s.get('n')).toEqual({ kind: 'value', value: 3 });
    expect(s.compile('a200[2] * 2').evaluate()).toEqual({ kind: 'value', value: 406 });
  });

  it('reports a chain of 1,500 comprehensions as too deep instead of overflowing the stack', () => {
    const text = arrays(1500, comprehension, ['first = a1500[0]', 'pair = a1500[1] + a1500[2]', 's = sum(a1500)', 'ok = 2']);
    expect(text.length).toBeLessThan(DEFAULT_LIMITS.maxSourceLength);
    const s = session(text);
    expect(s.get('first')).toMatchObject(tooDeep);
    expect(s.get('pair')).toMatchObject(tooDeep);
    expect(s.get('s')).toMatchObject(tooDeep);
    expect(s.get('ok')).toEqual({ kind: 'value', value: 2 });
    expect(s.compile('a1500[0] + 1').evaluate().kind).toBe('error');
  });

  it('reports a chain of 5,000 comprehensions as too deep instead of overflowing the stack', () => {
    const text = arrays(5000, comprehension, ['first = a5000[0]', 'n = len(a5000)', 'fn g(i) a5000[i]', 'ok = 2']);
    // `len` and the function are checked at parse time, `first` when it is evaluated.
    expect(errors(text, big).map(d => d.message)).toEqual([
      'the calculation nests too deeply with the functions it calls (10004 levels, limit 1000)',
      'g nests too deeply with the functions it calls (10005 levels, limit 1000)',
    ]);
    const s = session(text, big);
    expect(s.get('first')).toMatchObject(tooDeep);
    expect(s.get('n')).toMatchObject(tooDeep);
    expect(s.get('ok')).toEqual({ kind: 'value', value: 2 });
  });

  it('simplifies an array read twice by the next one once, not once per path', () => {
    // Each array reads the one before twice, so the expression tree doubles at every level; the
    // simplifier's cost and reference passes used to walk every path (2^n work).
    const text = arrays(100, p => `[${p}[0] + 1, ${p}[1], 2]`, ['first = a100[0]', 's = sum(a100)']);
    const started = Date.now();
    const s = session(text);
    expect(s.get('first')).toEqual({ kind: 'value', value: 101 });
    expect(s.get('s')).toEqual({ kind: 'value', value: 105 });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('long chains of arrays in branches', () => {
  const scans = (n: number, uses: string[]) => arrays(n, p => `scan s = 0 for x in ${p} do s + x`, uses);

  it('never simplifies an array only a discarded branch reads', () => {
    // Evaluating a650[0] overflows the stack in the evaluator; simplifying the array in the branch
    // that is never taken used to fold it, and parse threw.
    const text = scans(650, ['b = [a650[0]]', 'c = if 1 then [1] else b', 'result = c[0]']);
    expect(errors(text)).toEqual([]);
    expect(session(text).get('result')).toEqual({ kind: 'value', value: 1 });
  });

  it('leaves unfolded an expression whose evaluation overflows the stack, instead of throwing', () => {
    const text = scans(1500, ['t = 1 + 2']);
    expect(() => parse([{ id: 'calc', text: `${text}\nfirst = a1500[0]` }])).not.toThrow();
    expect(session(text).get('t')).toEqual({ kind: 'value', value: 3 });
  });

  it('simplifies a chain of arrays one branch reads, deeper than the arrays nested at once', () => {
    const text = arrays(300, comprehension, ['c = if 1 then a300 else [0]', 'result = c[0] + c[2]']);
    expect(session(text).get('result')).toEqual({ kind: 'value', value: 301 + 303 });
  });
});

describe('long chains of numbers', () => {
  const numbers = (n: number) => ['input v0 = 1 in 0..10', ...Array.from({ length: n }, (_, i) => `v${i + 1} = v${i} + 1`)].join('\n');

  it('evaluates a chain of 1,999 definitions, the most the default limits allow', () => {
    const s = session(numbers(1999));
    expect(s.get('v1999')).toEqual({ kind: 'value', value: 2000 });
    s.set('v0', 3);
    expect(s.get('v1999')).toEqual({ kind: 'value', value: 2002 });
    expect(s.compile('v1999 * 2').evaluate()).toEqual({ kind: 'value', value: 4004 });
  });

  it('evaluates a chain of 5,000 definitions under raised limits', () => {
    const text = numbers(5000);
    expect(errors(text, big)).toEqual([]);
    const s = session(text, big);
    expect(s.get('v5000')).toEqual({ kind: 'value', value: 5001 });
    s.set('v0', 0);
    expect(s.get('v5000')).toEqual({ kind: 'value', value: 5000 });
  });
});

/**
 * Chains whose arrays read an input, so nothing is folded and each is evaluated when the session is
 * made, when the input changes and for every binding. The evaluator's frames were large enough
 * that a chain overflowed the JS stack before the nesting limit (a `scan` chain at 479 arrays),
 * and only `apply` caught that. Length analysis overflowed on its own, while the program was
 * prepared, on 630 record arrays: each element's fields are read through the array before.
 */
describe('long chains of arrays that read an input', () => {
  /** `rows`: whether a generator takes the array as its rows (arrays of numbers or records). */
  type Kind = { first: string; next: (previous: string, i: number) => string; read: (last: string) => string; before?: string[]; rows?: false };
  const kinds: Record<string, Kind> = {
    scan: { first: '[1, 2, 3]', next: p => `scan s = 0 for x in ${p} do s + x + k`, read: a => `${a}[0]` },
    for: { first: '[1, 2, 3]', next: p => `for x in ${p} do x + k`, read: a => `${a}[0]` },
    fold: { first: '[1, 2, 3]', next: p => `[fold s = 0 for x in ${p} do s + x + k, 1]`, read: a => `${a}[0]` },
    records: { first: '[{ v: 1 }, { v: 2 }]', next: p => `for x in ${p} do { v: x.v + k }`, read: a => `${a}[0].v` },
    'scan of records': { first: '[{ v: 1 }, { v: 2 }]', next: p => `scan s = { v: 0 } for x in ${p} do { v: s.v + x.v + k }`, read: a => `${a}[0].v` },
    'arrays of arrays': { first: '[[1, 2], [3]]', next: p => `for row in ${p} do for x in row do x + k`, read: a => `${a}[0][0]`, rows: false },
    strings: { first: '["a", "b"]', next: p => `for x in ${p} do if k > 5 then "z" else x`, read: a => `len(${a})`, rows: false },
    'function calls': { before: ['fn step(xs) for x in xs do x + k'], first: '[1, 2, 3]', next: p => `step(${p})`, read: a => `${a}[0]` },
    mixed: {
      before: ['fn step(xs) for x in xs do x + k'], first: '[1, 2, 3]', read: a => `${a}[0]`,
      next: (p, i) => [`scan s = 0 for x in ${p} do s + x + k`, `for x in ${p} do x + k`, `[fold s = 0 for x in ${p} do s + x + k, ${p}[1], 3]`, `step(${p})`][i % 4]!,
    },
  };
  const document = (kind: Kind, n: number, uses: string[] = []) => [
    'input k = 1 in 0..10',
    ...(kind.before ?? []),
    `a0 = ${kind.first}`,
    ...Array.from({ length: n }, (_, i) => `a${i + 1} = ${kind.next(`a${i}`, i)}`),
    `r = ${kind.read(`a${n}`)}`,
    ...uses,
  ].join('\n');
  // The limit is 5,000,000 levels: the JS stack runs out long before it.
  const raised = { ...big, maxDepth: 1_000_000, maxDefinitions: 100_000 };
  const cases = Object.keys(kinds).flatMap(name => [
    [name, 700, DEFAULT_LIMITS], [name, 1500, big], [name, 5000, raised],
    ...(['scan', 'records', 'mixed'].includes(name) ? [[name, 5000, big] as const] : []),
  ] as const);

  it.each(cases)('%s: a chain of %i is too deep on every path, and never a stack overflow', (name, n, limits) => {
    const kind = kinds[name]!;
    const last = `a${n}`;
    const text = document(kind, n, ['ok = k + 1']);
    if (limits === DEFAULT_LIMITS) expect(text.length).toBeLessThan(DEFAULT_LIMITS.maxSourceLength);
    const program = parse([{ id: 'calc', text }], limits);
    const s = createSession(program, limits);
    const changes: string[][] = [];
    s.subscribe(changed => changes.push([...changed].sort()));
    const check = () => {
      expect(s.get('r')).toMatchObject(tooDeep);
      expect(s.get(last)).toMatchObject(tooDeep);
      expect(s.compile(kind.read(last)).evaluate()).toMatchObject(tooDeep);
      expect(s.compile(`${kind.read(last)} + ok`).evaluate()).toMatchObject(tooDeep);
      if (kind.rows !== false) expect(s.compileRows({ rows: last, cells: ['1'] }).evaluate(5)).toMatchObject({ count: 0, end: { kind: 'error', part: 'rows', row: 0, message: tooDeep.message } });
      expect(s.apply(`{ k: ${kind.read(last)} }`)).toMatch(/nest(ed|s) too deeply/);
      expect(s.inputValues().get('k')).toBe(k);
      expect(() => s.lengthOf(last)).not.toThrow();
    };
    let k = 1;
    check();
    expect(s.get('ok')).toEqual({ kind: 'value', value: 2 });
    // The run-time path: an input changes, and every definition that reads it is evaluated again.
    expect(s.set('k', k = 2)).toBeUndefined();
    // The arrays nobody read are reported without being evaluated (#413); the last one was read,
    // and its error stays the same, so it isn't.
    expect(changes).toHaveLength(1);
    expect(changes[0]).toEqual(expect.arrayContaining(['k', 'ok', 'a1']));
    expect(changes[0]).not.toContain(last);
    check();
    expect(s.get('ok')).toEqual({ kind: 'value', value: 3 });
    const all = evaluate(program, new Map([['k', 5]]), limits);
    expect(all.get('r')).toMatchObject(tooDeep);
    expect(all.get('ok')).toEqual({ kind: 'value', value: 6 });
  });

  it('says which limit, also when the stack runs out before it', () => {
    const scan = kinds.scan!;
    const within = createSession(parse([{ id: 'calc', text: document(scan, 700) }]));
    expect(within.get('r')).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 1000)' });
    // 10,000 arrays nest 20,000 levels: more than a stack of 4 MB holds, and far below this limit.
    const s = createSession(parse([{ id: 'calc', text: document(scan, 10_000, ['after = { b = k + 1; c = b * 2; c + k }']) }], raised), raised);
    expect(s.get('r')).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 5000000)' });
    // The same pass goes on: the definitions after it are evaluated at their own nesting.
    expect(s.get('after')).toEqual({ kind: 'value', value: 5 });
    expect(s.set('k', 3)).toBeUndefined();
    expect(s.get('r')).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 5000000)' });
    expect(s.get('after')).toEqual({ kind: 'value', value: 11 });
  }, 20_000);

  it.each(Object.keys(kinds))('%s: evaluates a chain within the limit, on the first pass and after the input changes', name => {
    const kind = kinds[name]!;
    // The deepest of these chains nests 904 of the 1,000 levels.
    const n = name === 'function calls' || name === 'mixed' ? 150 : name === 'fold' ? 300 : 450;
    const s = createSession(parse([{ id: 'calc', text: document(kind, n) }]));
    const first = s.get('r'), array = s.get(`a${n}`);
    expect(first).toMatchObject({ kind: 'value' });
    expect(array).toMatchObject({ kind: 'array' });
    expect(s.set('k', 2)).toBeUndefined();
    expect(s.get('r')).toMatchObject({ kind: 'value' });
    if (name !== 'strings') expect(s.get('r')).not.toEqual(first);
    expect(s.compile(kind.read(`a${n}`)).evaluate()).toEqual(s.get('r'));
    if (kind.rows !== false) expect(s.compileRows({ rows: `a${n}`, cells: ['1'] }).evaluate(5)).toMatchObject({ end: { kind: 'done' } });
    s.reset();
    expect(s.get('r')).toEqual(first);
    expect(s.get(`a${n}`)).toEqual(array);
  });

  it('gives the values of a chain of 450 scans', () => {
    const s = createSession(parse([{ id: 'calc', text: document(kinds.scan!, 450) }]));
    // Each scan adds k to the first element.
    expect(s.get('r')).toEqual({ kind: 'value', value: 451 });
    s.set('k', 3);
    expect(s.get('r')).toEqual({ kind: 'value', value: 1351 });
  });
});

describe('the stack overflow guard', () => {
  it('tells a stack overflow from any other RangeError', () => {
    const overflow = (() => { const f = (): number => f() + 1; try { f(); } catch (e) { return e; } return undefined; })();
    expect(isStackOverflow(overflow)).toBe(true);
    // SpiderMonkey throws an InternalError.
    expect(isStackOverflow(Object.assign(new Error('too much recursion'), { name: 'InternalError' }))).toBe(true);
    expect(isStackOverflow(new RangeError('Invalid array length'))).toBe(false);
    expect(isStackOverflow(new Error('Maximum call stack size exceeded'))).toBe(false);
    expect(isStackOverflow('Maximum call stack size exceeded')).toBe(false);
  });

  it('lets any other exception through', () => {
    const program = parse([{ id: 'calc', text: 'input k = 1 in 0..10\ny = k + 1' }]);
    const y = program.definitions.find(d => d.name === 'y')!;
    if (y.kind !== 'value') throw new Error('y is a value');
    const failing = (error: Error) => () => evaluateExpr(y.expr, () => { throw error; });
    expect(failing(new RangeError('Invalid array length'))).toThrow(new RangeError('Invalid array length'));
    expect(failing(new TypeError('not a function'))).toThrow(TypeError);
    // An overflow is the nesting limit's error, with the limit of the budget in use.
    const overflow = Object.assign(new RangeError('Maximum call stack size exceeded'));
    expect(evaluateExpr(y.expr, () => { throw overflow; }, new Budget(100, 40))).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 40)' });
  });

  it('returns the budget to the nesting where evaluation began', () => {
    const budget = new Budget(100, 40);
    budget.enter();
    const depth = budget.nesting();
    budget.enter(); budget.enter();
    expect(budget.overflowed(depth).result).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 40)' });
    expect(budget.nesting()).toBe(1);
    expect(budget.room()).toBe(39);
  });
});

describe('length analysis of long chains', () => {
  const lines = (n: number, each: (i: number) => string) => Array.from({ length: n }, (_, i) => each(i));
  /** Record arrays, each made from the one before: the field of the last is read through every one of them. */
  const records = (n: number, uses: string[]) => ['input k = 1 in 0..10', 'xs = [1, 2, 3]', 'a0 = [{ v: 0 }, { v: 1 }]', ...lines(n, i => `a${i + 1} = for x in a${i} do { v: x.v + k + 1 }`), ...uses].join('\n');
  /** Block locals, each made from the one before. */
  const locals = (n: number) => ['input k = 1 in 0..10', 'xs = [1, 2, 3]', `r = { v0 = k; ${lines(n, i => `v${i + 1} = v${i} + 1`).join('; ')}; xs[v${n}] }`].join('\n');
  const problems = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'calc', text }], limits).diagnostics.map(d => `${d.severity}: ${d.message}`);
  const outside = (index: string, from: number, to: number) => `error: ${index} is always outside xs: the index is ${from} to ${to}, and xs has 3 elements (indexes 0 to 2)`;

  it('follows a field through a short chain of record arrays', () => {
    expect(problems(records(1, ['r = xs[a1[0].v]']))).toEqual([]);
    expect(problems(records(5, ['r = xs[a5[0].v]']))).toEqual([outside('xs[a5[0].v]', 5, 56)]);
    expect(problems(records(100, ['r = xs[a100[0].v]']))).toEqual([outside('xs[a100[0].v]', 100, 1101)]);
  });

  it.each([[700, DEFAULT_LIMITS], [1500, big], [5000, big]] as const)('follows a field through %i record arrays without nesting', (n, limits) => {
    // Preparing this document threw a RangeError from 630 arrays on: the fields were read one inside another.
    const text = records(n, [`r = xs[a${n}[0].v]`, `rows = for x in a${n} do x.v + k`, `far = a${n}[5].v`]);
    if (limits === DEFAULT_LIMITS) expect(text.length).toBeLessThan(DEFAULT_LIMITS.maxSourceLength);
    const program = parse([{ id: 'calc', text }], limits);
    expect(program.diagnostics.map(d => `${d.severity}: ${d.message}`)).toEqual([
      outside(`xs[a${n}[0].v]`, n, 11 * n + 1),
      `error: a${n}[5] is always outside a${n}: the index is 5, and a${n} has 2 elements (indexes 0 to 1)`,
    ]);
    expect(program.diagnostics[0]).toMatchObject({ name: 'r', span: { line: n + 4 } });
    const s = createSession(program, limits);
    expect(() => s.lengthOf(`a${n}`)).not.toThrow();
    expect(() => s.lengthOf('rows')).not.toThrow();
    expect(() => s.compileRows({ rows: `for x in a${n} do { w: xs[x.v] }`, cells: ['row.w'] }).rowsLength()).not.toThrow();
    // A name near the start is analysed as in any document.
    expect(s.lengthOf('a50')).toEqual({ min: 2, max: 2 });
    expect(s.get(`a${n}`)).toMatchObject(tooDeep);
  });

  it('reads several arrays of a long chain in one expression', () => {
    const text = records(3000, ['r = xs[a3000[1].v] + xs[a2999[0].v] + xs[a1[1].v]']);
    expect(problems(text, big)).toEqual([outside('xs[a3000[1].v]', 3000, 33001), outside('xs[a2999[0].v]', 2999, 32990)]);
  });

  it('follows a chain of block locals as far as before', () => {
    expect(problems(locals(2))).toEqual(['warning: xs[v2] can be outside xs: the index is 2 to 12, and xs has 3 elements (indexes 0 to 2)']);
    expect(problems(locals(150))).toEqual([outside('xs[v150]', 150, 160)]);
  });

  it.each([700, 1500, 3000])('follows a chain of %i block locals without nesting', n => {
    // Block locals are analysed where they are read, one inside another: reading the last one overflowed the stack from 630 on.
    const text = locals(n);
    expect(problems(text, big)).toEqual([outside(`xs[v${n}]`, n, n + 10)]);
    expect(createSession(parse([{ id: 'calc', text }], big), big).get('r')).toMatchObject(tooDeep);
  });

  it('knows the lengths of arrays made by functions, through a chain of names not analysed yet', () => {
    // A session analyses a name when it is asked for, and the names it reads inside it: 99 arrays, several expressions each.
    const text = ['input k = 1 in 0..10', 'fn f(ys, d) for x in ys do x + k + d', 'fn g(ys, d) { t = f(ys, d); if k > 3 then t else f(t, 0) }',
      'a0 = [1, 2, 3]', ...lines(99, i => `a${i + 1} = g(a${i}, 1)`)].join('\n');
    const s = session(text);
    expect(s.lengthOf('a99')).toEqual({ min: 3, max: 3 });
    expect(s.lengthOf('a50')).toEqual({ min: 3, max: 3 });
    expect(s.compileRows({ rows: 'a99', cells: ['row'] }).rowsLength()).toEqual({ min: 3, max: 3 });
  });

  it.each([
    ['for x in P do { v: x.v + k }', '[{ v: 1 }, { v: 2 }, { v: 3 }]', 450],
    ['for x in P do x + k', '[1, 2, 3]', 250],
    ['[P[0] + k, 2, 3]', '[1, 2, 3]', 150],
  ])('folds the length of the last array of a chain of `%s`', (next, first, n) => {
    // The simplifier reads the whole chain for one `len`, each array inside the one that reads it.
    const text = ['input k = 1 in 0..10', `a0 = ${first}`, ...lines(n, i => `a${i + 1} = ${next.replaceAll('P', `a${i}`)}`), `n = len(a${n})`].join('\n');
    const program = parse([{ id: 'calc', text }]);
    expect(program.diagnostics).toEqual([]);
    expect(program.definitions.find(d => d.name === 'n')).toMatchObject({ expr: { kind: 'num', value: 3 } });
  });

  it('does not overflow on a long chain of alternatives between records', () => {
    // The union of two records reads each field from both, one union inside another.
    const text = ['input k = 1 in 0..10', 'xs = [1, 2, 3]', 'a0 = [{ v: 0 }]', ...lines(5000, i => `a${i + 1} = if k > ${i % 9} then a${i} else [{ v: ${i % 3} }]`), 'r = xs[a5000[0].v]'].join('\n');
    expect(() => parse([{ id: 'calc', text }], big)).not.toThrow();
  });

  it('reads each choice between records once, so that checks after them have steps left (#902)', () => {
    const text = ['input k = 1 in 0..3', 'xs = [1, 2, 3]', 'a0 = [{ v: 1 }]', ...lines(21, i => `a${i + 1} = if k then a${i} else a${i}`), 'r = a21[0].v + 1', 'bad = xs[5]'].join('\n');
    expect(problems(text)).toEqual([expect.stringContaining('error: xs[5] is always outside xs')]);
  });
});

/**
 * Arrays whose own expressions nest deeply. The simplifier put off an array only past 32 arrays in
 * progress, however deep each one was: 32 arrays of 60 nested operations already overflowed the
 * stack while the program was prepared (a document of 10 KB).
 */
describe('chains of arrays with deeply nested expressions', () => {
  /** `n` arrays; the first element of each adds `k` to the one before `terms` times, one addition inside another. */
  const wide = (terms: number, n: number) => ['input k = 1 in 0..10', 'xs = [1, 2, 3]', 'a0 = [1, 2]',
    ...Array.from({ length: n }, (_, i) => `a${i + 1} = [a${i}[0]${' + k'.repeat(terms)}, 2]`), `r = a${n}[0]`, `q = xs[a${n}[1]]`].join('\n');

  it.each([[3, 99], [20, 40], [60, 12], [190, 4]])('evaluates %i operations in each of %i arrays', (terms, n) => {
    const text = wide(terms, n);
    expect(errors(text)).toEqual([]);
    const s = session(text);
    expect(s.get('r')).toEqual({ kind: 'value', value: 1 + terms * n });
    expect(s.get('q')).toEqual({ kind: 'value', value: 3 });
    s.set('k', 2);
    expect(s.get('r')).toEqual({ kind: 'value', value: 1 + 2 * terms * n });
    expect(s.lengthOf(`a${n}`)).toEqual({ min: 2, max: 2 });
  });

  it.each([[60, 40], [100, 60], [190, 100], [190, 600]])('prepares %i operations in each of %i arrays, too deep to evaluate', (terms, n) => {
    const text = wide(terms, n);
    const limits = text.length < DEFAULT_LIMITS.maxSourceLength ? DEFAULT_LIMITS : big;
    const program = parse([{ id: 'calc', text }], limits);
    expect(program.diagnostics).toEqual([]);
    const s = createSession(program, limits);
    expect(s.get('r')).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 1000)' });
    expect(s.get('a3')).toEqual({ kind: 'array', items: [1 + 3 * terms, 2] });
    expect(s.lengthOf(`a${n}`)).toEqual({ min: 2, max: 2 });
    expect(() => { s.set('k', 2); }).not.toThrow();
    expect(s.get('a2')).toEqual({ kind: 'array', items: [1 + 4 * terms, 2] });
    expect(evaluate(program, new Map([['k', 3]]), limits).get('r')).toEqual({ kind: 'error', message: 'the calculation is nested too deeply (limit 1000)' });
  });
});
