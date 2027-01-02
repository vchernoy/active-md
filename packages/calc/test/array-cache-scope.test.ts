import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, createSession, evaluateExpr, parse, parseExpression, withinPage, type Expr, type Limits, type Program, type Result } from '../src/index.js';
import { Budget } from '../src/budget.js';
import { DocumentArrayStore, MAX_STORED_ARRAY_ELEMENTS } from '../src/document-array-store.js';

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

it('shares plain computed document arrays across separate evaluations and clears on invalidation (#481)', () => {
  const program = parse([{ id: 'cache', text: source + 'first = xs[0]\nlast = xs[1]' }]);
  expect(program.diagnostics).toEqual([]);
  const store = new DocumentArrayStore();
  let filing = 1;
  let reads = 0;
  const lookup = (name: string): Result | undefined => {
    if (name !== 'filing') return undefined;
    return { kind: 'value', get value() { reads++; return filing; } };
  };

  expect(evaluateExpr(expression(program, 'first'), lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: 10 });
  expect(evaluateExpr(expression(program, 'last'), lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: 20 });
  expect(reads).toBe(1);

  store.clear();
  filing = 2;
  expect(evaluateExpr(expression(program, 'last'), lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: 40 });
  expect(evaluateExpr(expression(program, 'first'), lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: 30 });
  expect(reads).toBe(2);
});

it('gives identical results and errors near the step limit with store on/off and cells in either order (#481)', () => {
  const program = parse([{
    id: 'limit',
    text: [
      'input n = 10 in 1..20',
      'big = for i in range(0, n) do i * 2',
      'light = big[0]',
      'heavy = big[0] + sum(for i in range(0, 10) do i)',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'n' ? { kind: 'value', value: 10 } : undefined);

  for (const maxSteps of [40, 80, 120, 200, 500]) {
    const run = (order: readonly string[], withStore: boolean) => {
      const store = withStore ? new DocumentArrayStore() : undefined;
      return order.map(name => evaluateExpr(
        expression(program, name),
        lookup,
        new Budget(maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store),
      ));
    };
    for (const order of [['light', 'heavy'], ['heavy', 'light']] as const) {
      expect(run(order, true)).toEqual(run(order, false));
    }
  }
});

it('gives identical page-limit results with store on/off (#481)', () => {
  const program = parse([{
    id: 'page-limit',
    text: [
      'input n = 8 in 5..20',
      'big = for i in range(0, n) do i + 1',
      'a = big[0]',
      'b = big[1]',
      'c = big[2]',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'n' ? { kind: 'value', value: 8 } : undefined);

  const run = (withStore: boolean) => withinPage({ ...DEFAULT_LIMITS, maxSteps: 200, maxPageSteps: 120 }, () => {
    const store = withStore ? new DocumentArrayStore() : undefined;
    return ['a', 'b', 'c'].map(name => evaluateExpr(
      expression(program, name),
      lookup,
      new Budget(200, DEFAULT_LIMITS.maxDepth * 5, false, false, store),
    ));
  });

  expect(run(true)).toEqual(run(false));
});

it('keeps exact step charges for nested document arrays in either evaluation order (#481)', () => {
  const program = parse([{
    id: 'nested-deps',
    text: [
      'input k = 2 in 1..5',
      'inner = for i in range(0, 6) do i + k',
      'outer = for i in range(0, 6) do inner[i] * 2',
      'bothOuterFirst = outer[0] + inner[0]',
      'bothInnerFirst = inner[0] + outer[0]',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 2 } : undefined);

  const measure = (exprName: string, withStore: boolean, store?: DocumentArrayStore) => {
    const budget = new Budget(500, DEFAULT_LIMITS.maxDepth * 5, false, false, withStore ? store : undefined);
    const result = evaluateExpr(expression(program, exprName), lookup, budget);
    return { result, remaining: budget.own() };
  };

  for (const name of ['bothOuterFirst', 'bothInnerFirst'] as const) {
    const store = new DocumentArrayStore();
    const uncached = measure(name, false);
    const first = measure(name, true, store);
    const second = measure(name, true, store);
    expect(first).toEqual(uncached);
    expect(second).toEqual(uncached);
  }
});

it('preserves nesting limit errors when a cached array is later read deeper (#481)', () => {
  const program = parse([{
    id: 'depth',
    text: [
      'input x = 1 in 0..5',
      'arr = [x, x + 1, x + 2]',
      'shallow = arr[0]',
      'fn d0() arr[0]',
      'fn d1() d0()',
      'fn d2() d1()',
      'fn d3() d2()',
      'fn d4() d3()',
      'fn d5() d4()',
      'fn d6() d5()',
      'fn d7() d6()',
      'fn d8() d7()',
      'deep = d8()',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'x' ? { kind: 'value', value: 1 } : undefined);

  const store = new DocumentArrayStore();
  const shallow = evaluateExpr(expression(program, 'shallow'), lookup, new Budget(500, 10, false, false, store));
  const deepCached = evaluateExpr(expression(program, 'deep'), lookup, new Budget(500, 10, false, false, store));
  const deepFresh = evaluateExpr(expression(program, 'deep'), lookup, new Budget(500, 10));
  expect(shallow).toEqual({ kind: 'value', value: 1 });
  expect(deepCached).toEqual(deepFresh);
  expect(deepCached.kind).toBe('error');
});

it('gives an expression the same value whatever was evaluated before it, near the nesting limit (#894)', () => {
  const chain = Array.from({ length: 490 }, (_, i) => `a${i + 1} = for x in a${i} do x`);
  const text = ['input k = 1', 'a0 = [k]', ...chain, 'c = for x in a490 do x'].join('\n');
  const deep = `c[0] + ${'(1 + '.repeat(20)}a490[0]${')'.repeat(20)}`;
  for (const before of [[], ['c[0]']]) {
    const session = createSession(parse([{ id: 'main', text }]));
    expect(before.map(source => session.compile(source).evaluate())).toEqual(before.map(() => ({ kind: 'value', value: 1 })));
    expect(session.compile(deep).evaluate()).toEqual({ kind: 'value', value: 22 });
  }
});

// A nested loop over an input: the definitions could cost more than the step limit, so a session runs the program as written.
const asWritten = '\ninput xs = [1, 2, 3] in 0..10\ntotal = sum(for i in xs do sum(for j in xs do i * j))';

it('shares one stored array between separate expressions when the program runs as written (#965)', () => {
  const program = parse([{ id: 'main', text: 'input k = 1\nbig = for i in range(0, 20) do i + k' + asWritten }]);
  expect(program.diagnostics).toEqual([]);
  const running = createSession(program).program;
  expect(running).toBe(program.source);
  const store = new DocumentArrayStore();
  let reads = 0;
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', get value() { reads++; return 1; } } : undefined);
  for (let i = 0; i < 5; i++) {
    const { expr } = parseExpression(running, `big[${i}]`);
    expect(evaluateExpr(expr!, lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: i + 1 });
  }
  // `k` is read once for each element: only the first expression evaluates the array.
  expect(reads).toBe(21);
});

it.each([['simplified', ''], ['as written', asWritten]])('charges an array once when it is read directly and through a function (%s, #965)', (_, more) => {
  const program = parse([{ id: 'main', text: 'input k = 1 in 0..3\nt = for i in range(0, 9999) do i * k\nfn f(x) { p: [x, t[0]], n: x }\nr = f(k)' + more }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  expect(session.program === program).toBe(!more);
  const { expr } = parseExpression(session.program, 'r.p[0] + t[1]');
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 1 } : undefined);
  const store = new DocumentArrayStore();
  const left = [undefined, store, store].map(s => {
    const budget = new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, s);
    expect(evaluateExpr(expr!, lookup, budget)).toEqual({ kind: 'value', value: 2 });
    return budget.own();
  });
  expect(left).toEqual([left[0], left[0], left[0]]);

  const cells = Array.from({ length: 150 }, (_, i) => session.compile(`r.p[0] + t[${i}]`));
  const page = withinPage(DEFAULT_LIMITS, () => cells.map(c => c.evaluate()));
  expect(page).toEqual(cells.map((_, i) => ({ kind: 'value', value: 1 + i })));
});

it.each([['simplified', ''], ['as written', asWritten]])('shares the arrays of a fold between separate expressions (%s, #965)', (_, more) => {
  const program = parse([{ id: 'main', text: 'input k = 1\ng = fold s = { p: [k], q: [k + 1] } for i in range(1, 30) do { p: for x in s.q do x + 1, q: for x in s.p do x + k }' + more }]);
  expect(program.diagnostics).toEqual([]);
  const running = createSession(program).program, store = new DocumentArrayStore();
  let reads = 0;
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', get value() { reads++; return 1; } } : undefined);
  const after = Array.from({ length: 5 }, (_, i) => {
    const { expr } = parseExpression(running, `g.p[0] + ${i}`);
    expect(evaluateExpr(expr!, lookup, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store))).toEqual({ kind: 'value', value: 31 + i });
    return reads;
  });
  // Only the first expression runs the fold.
  expect(after).toEqual(after.map(() => after[0]));
});

describe('near a limit, an expression gives the same in a new session and in a used one (#925)', () => {
  /** What `expression` gives after each list of other expressions, in sessions of their own. */
  const after = (text: string, limits: Limits, expression: string, used: readonly (readonly string[])[]): (number | string)[] => used.map(before => {
    const session = createSession(parse([{ id: 'main', text }], limits), limits);
    for (const other of before) expect(session.compile(other).evaluate().kind).toBe('value');
    const result = session.compile(expression).evaluate();
    return result.kind === 'value' ? result.value : result.message;
  });
  const fold = 'input k = 1\ng = fold s = { p: [k], q: [k] } for i in range(0, 90) do { p: s.q, q: [k, sum(for j in range(0, 12) do j)] }';

  it('where one fold gives two of its arrays: it is paid for once', () => {
    const used = [[], ['g.p[0]'], ['g.q[0]'], ['g.p[0]', 'g.q[0]'], ['g.p[0] + g.q[0]']];
    expect(after(fold, { ...DEFAULT_LIMITS, maxSteps: 6500 }, 'g.p[0] + g.q[0]', used)).toEqual(used.map(() => 2));
  });

  it('where an array was read after another of its fold: it still costs the fold', () => {
    const tooMany = 'the calculation took too many steps (limit 6350)', more = 'g.q[0] + sum(for i in range(0, 50) do i)';
    expect(after(fold, { ...DEFAULT_LIMITS, maxSteps: 6350 }, more, [[], ['g.p[0] + g.q[0]']])).toEqual([tooMany, tooMany]);
  });

  it('where an array as written takes fewer steps than the simplified one: a folded constant is charged the most it could take', () => {
    const text = 'input k = 1\na = for x in [k, 2, 3] do x + sum(for i in range(0, 3) do i)';
    const long = 'a[0] + sum(for i in range(0, 900) do sum(for j in [k, 2, 3] do j))';
    expect(after(text, { ...DEFAULT_LIMITS, maxSteps: 130_000 }, long, [[], ['a[0]']])).toEqual([5413, 5413]);
  });

  it('where an array as written nests deeper than the simplified one', () => {
    const text = 'input k = 1\nfn id(x) x\nfn w(x) id(x + 1)\na0 = [k]\na1 = for x in a0 do x + w(w(1))';
    const limits = { ...DEFAULT_LIMITS, maxDepth: 5 }, tooDeep = 'the calculation is nested too deeply (limit 25)';
    expect(after(text, limits, 'id(id(a1[0]))', [[], ['a1[0]']])).toEqual([4, 4]);
    expect(after(text, limits, 'id(id(id(a1[0])))', [[], ['a1[0]']])).toEqual([tooDeep, tooDeep]);
  });
});

describe('an expression takes the same steps and nesting whatever the store has (#925)', () => {
  const fold = 'g = fold s = { p: [k], q: [2, 3] } for i in [1, 2] do { p: for x in s.q do x + i, q: s.p }';
  const documents: Record<string, [text: string, arrays: string[]]> = {
    'arrays over arrays': ['a = [k, 2]\nb = for x in a do x + sum(for y in a do sum([x, y]))\nc = [a[0] + b[1], b[0]]\nd = [sum([sum([b[0]])]), c[0], a[1]]', ['a', 'b', 'c', 'd']],
    'arrays of a fold': [fold + '\nb = for x in g.p do x + sum([sum([g.q[0]])])', ['g.p', 'g.q', 'b']],
    'a fold over the arrays of another': [fold + '\nh = fold s = { p: g.q, q: g.p } for i in g.p do { p: s.q, q: [i, s.p[0]] }', ['g.p', 'h.p', 'h.q']],
    'a fold that starts with the record of another': [fold + '\nh = fold s = g for i in [1, 2] do { p: s.q, q: [i, s.p[0]] }\nb = for x in h.p do x + h.q[0]', ['g.q', 'h.p', 'h.q', 'b']],
    'scans': ['s = scan t = k for i in range(1, 3) do t + i\nu = scan t = 0 for x in s do t + x + s[0]', ['s', 'u']],
    'arrays of records': ['rs = for i in [1, 2] do { a: i + k, b: sum(for j in [1, 2, 3] do i * j) }\nb = for r in rs do r.b\nc = for r in rs do r.a + r.b\nd = [c[0], b[1]]', ['b', 'c', 'd']],
    'a fold that keeps records': ['g = fold s = { p: [k], rows: [{ a: k }] } for i in [1, 2] do { p: for r in s.rows do r.a, rows: [{ a: i + sum(s.p) }] }\nb = for r in g.rows do r.a + g.p[0]', ['g.p', 'b']],
    'arrays read by functions': ['fn id(x) x\na = [k, id(id(1))]\nfn f(x) { p: [x, a[0]], q: id(id(id(a[1]))) + x }\nr = f(k)\nb = for x in a do f(x).q', ['a', 'r.p', 'b']],
  };
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 1 } : undefined);

  it.each(Object.entries(documents))('%s', (_, [text, arrays]) => {
    const program = parse([{ id: 'main', text: 'input k = 1\n' + text }]);
    expect(program.diagnostics).toEqual([]);
    const reads = [...arrays.map(a => `${a}[0]`), ...arrays.flatMap(a => arrays.map(b => `${a}[0] + ${b}[0]`))];
    // Each one simplified and as written: a session can evaluate either.
    const expressions = reads.map(read => parseExpression(program, read).expr!).flatMap(({ source: written, sourceCost: _c, sourceDepth: _d, guards: _g, ...simplified }) => [simplified as Expr, written!]);
    const run = (expr: Expr, nesting: number, store?: DocumentArrayStore) => {
      const budget = new Budget(1000, nesting, false, false, store);
      const result = evaluateExpr(expr, lookup, budget), { used, work } = budget.mark();
      return { result, used, work };
    };
    const different: unknown[] = [];
    let failures = 0;
    for (const expr of expressions) for (let nesting = 1, done = false; !done; nesting++) {
      const expected = run(expr, nesting);
      done = expected.result.kind === 'value';
      if (!done) failures++;
      for (const before of expressions) {
        const store = new DocumentArrayStore();
        run(before, 100, store);
        for (const got of [run(expr, nesting, store), run(expr, nesting, store)])
          if (JSON.stringify(got) !== JSON.stringify(expected)) different.push({ before, expr, nesting, got, expected });
      }
    }
    expect(different).toEqual([]);
    expect(failures).toBeGreaterThan(expressions.length);
  });
});

/** What an expression leaves of a pass's steps, and how often it reads `k`. Every other name is 2. */
function measured(expr: Expr, store?: DocumentArrayStore): { reads: number; left: number } {
  let reads = 0;
  const lookup = (name: string): Result => (name === 'k' ? { kind: 'value', get value() { reads++; return 1; } } : { kind: 'value', value: 2 });
  const budget = new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
  expect(evaluateExpr(expr, lookup, budget).kind).toBe('value');
  return { reads, left: budget.own() };
}

it('runs a fold again for another of its arrays without charging for it, and keeps that array (#925)', () => {
  const program = parse([{ id: 'main', text: 'input k = 1\ng = fold s = { p: [k], q: [k] } for i in range(1, 30) do { p: s.q, q: [s.p[0] + k] }' }]);
  const run = (text: string, store?: DocumentArrayStore) => measured(parseExpression(program, text).expr!, store);
  const both = run('g.p[0] + g.q[0]'), one = run('g.q[0]'), store = new DocumentArrayStore();
  // The second one takes `g.p` from the store, and needs the fold's other array.
  expect(['g.p[0]', 'g.p[0] + g.q[0]', 'g.p[0] + g.q[0]', 'g.q[0]'].map(text => run(text, store))).toEqual([one, both, { ...both, reads: 0 }, { ...one, reads: 0 }]);
  expect([one.reads, both.reads]).toEqual([32, 32]);
  // The two arrays of one element; the fold's state takes no room.
  expect(store.remaining()).toBe(MAX_STORED_ARRAY_ELEMENTS - 2);
});

it('keeps the arrays of a fold as far as there is room for them alone (#925)', () => {
  const program = parse([{ id: 'main', text: 'input k = 1\nys = range(1, 50)\ng = fold s = { p: ys, q: ys } for i in [1, 2] do { p: for x in s.q do x + k, q: for x in s.p do x }' }]);
  const both = parseExpression(program, 'g.p[0] + g.q[0]').expr!, expected = measured(both);
  // `ys` takes 50 elements too. Without room for `g.q`, each pass runs the fold for it again, and takes the same steps.
  for (const [room, left, reads] of [[150, 0, 0], [149, 49, 100]] as const) {
    const store = new DocumentArrayStore(room);
    expect([measured(both, store), measured(both, store), store.remaining()]).toEqual([expected, { ...expected, reads }, left]);
  }
});

it('evaluates an array once for the expressions as written and the simplified ones, unless simplifying changed it (#925)', () => {
  const program = parse([{ id: 'main', text: 'input k = 1\nrate = 2\na = for i in range(0, 20) do i + k\nb = for x in a do x + k\nc = for x in b do x * rate + k' }]);
  const reads = (text: string) => {
    const expr = parseExpression(program, text).expr!, store = new DocumentArrayStore();
    return [expr.source!, { ...expr, source: undefined }, expr.source!].map(form => measured(form as Expr, store).reads);
  };
  // A constant in the place of `rate`: what `c` takes has to be measured for each, but `a` and `b` are evaluated once.
  expect([reads('b[1]'), reads('c[1]')]).toEqual([[42, 0, 0], [63, 21, 0]]);
});

it('respects the element cap and avoids caching arrays of lazy records (#481)', () => {
  const plain = parse([{
    id: 'cap',
    text: 'input k = 1 in 1..5\nxs = [k, k + 1, k + 2, k + 3]\nv = xs[2]',
  }]);
  expect(plain.diagnostics).toEqual([]);
  let reads = 0;
  const lookupPlain = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', get value() { reads++; return 1; } } : undefined);
  const tinyStore = new DocumentArrayStore(3);
  expect(evaluateExpr(expression(plain, 'v'), lookupPlain, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, tinyStore))).toEqual({ kind: 'value', value: 3 });
  expect(evaluateExpr(expression(plain, 'v'), lookupPlain, new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, tinyStore))).toEqual({ kind: 'value', value: 3 });
  expect(tinyStore.has('xs')).toBe(false);
  // k is read 4 times per uncached build of xs; two evaluations = 8 reads.
  expect(reads).toBe(8);

  const records = parse([{
    id: 'recs',
    text: 'input k = 1 in 1..5\nrs = for i in [1, 2] do { a: i + k, b: sum(for j in range(0, 10) do j + i) }\nv = rs[0].b',
  }]);
  expect(records.diagnostics).toEqual([]);
  const recStore = new DocumentArrayStore();
  const lookupRec = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 1 } : undefined);
  const b1 = new Budget(500, DEFAULT_LIMITS.maxDepth * 5, false, false, recStore);
  const b2 = new Budget(500, DEFAULT_LIMITS.maxDepth * 5, false, false, recStore);
  const r1 = evaluateExpr(expression(records, 'v'), lookupRec, b1);
  const r2 = evaluateExpr(expression(records, 'v'), lookupRec, b2);
  expect(recStore.has('rs')).toBe(false);
  expect(r2).toEqual(r1);
  expect(b2.own()).toBe(b1.own());
});

it('serves 200 separate session cells reading a large computed array and refreshes on set and inside batch (#481)', () => {
  const program = parse([{
    id: 'session-cells',
    text: [
      'input k = 1 in 1..10',
      'input base = [0] in 0..100',
      'big = for i in range(0, 2000) do i + k + base[0]',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  const cells = Array.from({ length: 200 }, (_, i) => session.compile(`big[${i * 5}]`));
  expect(cells.every(c => !c.diagnostics.length)).toBe(true);

  const check = (offset: number) => {
    for (let i = 0; i < cells.length; i++) {
      expect(cells[i]!.evaluate()).toEqual({ kind: 'value', value: i * 5 + offset });
    }
  };
  check(1);
  expect(session.set('k', 4)).toBeUndefined();
  check(4);
  session.batch(() => {
    // Scalar results remain at the prior settled value until batch exits; array inputs are live,
    // so disabling the store while held prevents stale array-input reads.
    expect(session.set('k', 7)).toBeUndefined();
    expect(session.set('base', [10])).toBeUndefined();
    expect(cells[0]!.evaluate()).toEqual({ kind: 'value', value: 14 });
    expect(cells[10]!.evaluate()).toEqual({ kind: 'value', value: 64 });
  });
  check(17);
});

it('handles deeply shared nested array DAGs in linear time without exponential traversal (#481)', () => {
  const dag5 = parse([{
    id: 'dag5',
    text: [
      'input k = 1 in 1..2',
      'e0 = {',
      '  a = for i in range(0, 49) do i + k',
      '  b = for i in range(0, 49) do a',
      '  c = for i in range(0, 49) do b',
      '  d = for i in range(0, 49) do c',
      '  for i in range(0, 49) do d',
      '}',
    ].join('\n'),
  }]);
  expect(dag5.diagnostics).toEqual([]);
  const s5 = createSession(dag5);
  const t0 = performance.now();
  expect(s5.compile('e0[0][0][0][0][0]').evaluate()).toEqual({ kind: 'value', value: 1 });
  expect(s5.compile('e0[1][2][3][4][5]').evaluate()).toEqual({ kind: 'value', value: 6 });
  expect(performance.now() - t0).toBeLessThan(1000);

  const doubling = parse([{
    id: 'dag-double',
    text: [
      'input k = 1 in 1..2',
      'a0 = [k, k + 1]',
      ...Array.from({ length: 40 }, (_, i) => `a${i + 1} = [a${i}, a${i}]`),
    ].join('\n'),
  }]);
  expect(doubling.diagnostics).toEqual([]);
  const sDouble = createSession(doubling);
  const idx = '[0]'.repeat(41);
  const t1 = performance.now();
  expect(sDouble.compile(`a40${idx}`).evaluate()).toEqual({ kind: 'value', value: 1 });
  expect(sDouble.compile(`a40${idx}`).evaluate()).toEqual({ kind: 'value', value: 1 });
  expect(performance.now() - t1).toBeLessThan(1000);
});

it('invalidates the session array store on reset(), apply(), and setMany() (#481)', () => {
  const program = parse([{
    id: 'invalidations',
    text: 'input k = 1 in 1..10\nbig = for i in range(0, 20) do i + k',
  }]);
  expect(program.diagnostics).toEqual([]);
  const session = createSession(program);
  const c0 = session.compile('big[0]');
  const c5 = session.compile('big[5]');

  expect(c0.evaluate()).toEqual({ kind: 'value', value: 1 });
  expect(session.set('k', 3)).toBeUndefined();
  expect(c0.evaluate()).toEqual({ kind: 'value', value: 3 });

  session.reset();
  expect(c0.evaluate()).toEqual({ kind: 'value', value: 1 });

  expect(session.apply('{ k: 6 }')).toBeUndefined();
  expect(c5.evaluate()).toEqual({ kind: 'value', value: 11 });

  expect(session.setMany(new Map([['k', 9]]))).toBeUndefined();
  expect(c0.evaluate()).toEqual({ kind: 'value', value: 9 });
  expect(c5.evaluate()).toEqual({ kind: 'value', value: 14 });
});

it('does not cache a plain array that depends on an uncached record array (#481)', () => {
  const program = parse([{
    id: 'plain-over-rec',
    text: [
      'input k = 1 in 1..5',
      'recs = for i in [1, 2] do { a: i + k, b: sum(for j in range(0, 10) do j + i) }',
      'outer = for r in recs do r.b',
      'v = outer[0]',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const store = new DocumentArrayStore();
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 1 } : undefined);
  const b1 = new Budget(500, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
  const b2 = new Budget(500, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
  const r1 = evaluateExpr(expression(program, 'v'), lookup, b1);
  const r2 = evaluateExpr(expression(program, 'v'), lookup, b2);
  expect(store.has('recs')).toBe(false);
  expect(store.has('outer')).toBe(false);
  expect(r2).toEqual(r1);
  expect(b2.own()).toBe(b1.own());
});

it('matches uncached step and page limits when outer reads an inner array already in documentArrays or includedArrays (#481)', () => {
  const program = parse([{
    id: 'prewarmed',
    text: [
      'input k = 2 in 1..5',
      'inner = for i in range(0, 6) do i + k',
      'outer = for i in range(0, 6) do inner[i] * 2',
      'innerOnly = inner[0]',
      'outerOnly = outer[0]',
      'innerThenOuter = inner[0] + outer[0]',
      'outerThenInner = outer[0] + inner[0]',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 2 } : undefined);

  const run = (names: readonly string[], maxSteps: number, maxPageSteps: number, withStore: boolean) =>
    withinPage({ ...DEFAULT_LIMITS, maxSteps, maxPageSteps }, () => {
      const store = withStore ? new DocumentArrayStore() : undefined;
      return names.map(name => {
        const b = new Budget(maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
        return { result: evaluateExpr(expression(program, name), lookup, b), own: b.own(), pageSpent: b.pageSpent() };
      });
    });

  for (const seq of [
    ['outerOnly', 'innerOnly', 'innerThenOuter'],
    ['innerOnly', 'outerOnly', 'outerThenInner'],
    ['outerOnly', 'outerThenInner', 'innerThenOuter'],
  ] as const) {
    for (const maxSteps of [40, 80, 120, 300]) {
      for (const maxPageSteps of [60, 120, 240, 600]) {
        expect(run(seq, maxSteps, maxPageSteps, true)).toEqual(run(seq, maxSteps, maxPageSteps, false));
      }
    }
  }
});

it('caps cached string bytes in DocumentArrayStore while keeping results identical (#481)', () => {
  const program = parse([{
    id: 'str-bytes',
    text: [
      'input k = 1 in 1..2',
      'small = if k == 1 then ["ab", "cd"] else ["ef", "gh"]',
      'big = if k == 1 then ["abcdefghij", "klmnopqrst"] else ["uvwxyz0123", "456789abcd"]',
      'rSmall = if small[0] == "ab" then 1 else 0',
      'rBig = if big[0] == "abcdefghij" then 1 else 0',
    ].join('\n'),
  }]);
  expect(program.diagnostics).toEqual([]);
  const lookup = (name: string): Result | undefined => (name === 'k' ? { kind: 'value', value: 1 } : undefined);
  // 4 UTF-16 code units = 8 bytes for small; 20 code units = 40 bytes for big.
  const store = new DocumentArrayStore(50_000, 16);

  const b1 = new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
  expect(evaluateExpr(expression(program, 'rSmall'), lookup, b1)).toEqual({ kind: 'value', value: 1 });
  expect(store.has('small')).toBe(true);
  expect(store.remainingBytes()).toBe(8);

  const b2 = new Budget(DEFAULT_LIMITS.maxSteps, DEFAULT_LIMITS.maxDepth * 5, false, false, store);
  expect(evaluateExpr(expression(program, 'rBig'), lookup, b2)).toEqual({ kind: 'value', value: 1 });
  expect(store.has('big')).toBe(false);
  expect(store.remainingBytes()).toBe(8);

  store.clear();
  expect(store.remainingBytes()).toBe(16);
});

