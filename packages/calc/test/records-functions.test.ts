/*
 * Calc records, phase 2 (#316, docs/CALC-RECORDS.md): records as function arguments and results.
 * Types are inferred from function bodies; each call is checked against the callee's signature.
 * The describe blocks follow the acceptance tests of #316. Spans are asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';
import { showSignature } from '../src/infer.js';

const program = (text: string, limits = DEFAULT_LIMITS) => parse([{ id: 'r', text }], limits);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const value = (p: Program, name: string) => evaluate(p).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
const signature = (p: Program, fn: string) => {
  const sig = p.functions?.get(fn)?.signature;
  return sig && showSignature(sig);
};
function at(text: string, needle: string, nth = 0): number {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  return i;
}
function onlyError(text: string): Diagnostic {
  const errs = errors(program(text).diagnostics);
  expect(errs).toHaveLength(1);
  return errs[0]!;
}

describe('1. requirements', () => {
  it('passes two differently shaped records with the required fields, including a nested read', () => {
    const p = program([
      'fn score(r) { r.balance * 2 + r.meta.k }',
      'a = { balance: 10, meta: { k: 1 }, name: 7 }',
      'b = { meta: { k: 5, extra: 0 }, balance: 3 }',
      'x = score(a)',
      'y = score(b)',
      'z = score({ balance: 1, meta: { k: 0 } })',
    ].join('\n'));
    expect(p.diagnostics).toEqual([]);
    expect(signature(p, 'score')).toBe('(T2 with { balance: number, meta: T1 with { k: number } }) -> number');
    expect([value(p, 'x'), value(p, 'y'), value(p, 'z')]).toEqual([num(21), num(11), num(2)]);
  });

  it('rejects a call missing a required field, at the argument', () => {
    const text = 'fn bal(r) { r.balance * 2 }\nc = { bal: 1 }\nz = bal(c)';
    expect(onlyError(text)).toMatchObject({ name: 'z', message: 'argument 1 of bal has no field "balance"', span: { start: at(text, 'c)'), line: 3, column: 9 } });
    const literal = 'fn bal(r) { r.balance * 2 }\nz = 1 + bal({ balanse: 1 })';
    expect(onlyError(literal)).toMatchObject({ message: 'argument 1 of bal has no field "balance"', span: { start: at(literal, '{ balanse'), end: at(literal, '})') + 1 } });
  });

  it('rejects a field of the wrong type, and a record where a number is needed', () => {
    const text = 'fn bal(r) { r.balance * 2 }\nc = { balance: { q: 1 } }\nz = bal(c)';
    expect(onlyError(text)).toMatchObject({ message: 'argument 1 of bal has a field "balance" that is a record { q }, but a number is needed', span: { start: at(text, 'c)') } });
    const nested = 'fn k(r) { r.meta.k }\nz = k({ meta: 5 })';
    expect(onlyError(nested)).toMatchObject({ message: 'argument 1 of k has a field "meta" that is a number, but a record with "k" is needed', span: { start: at(nested, '{ meta') } });
    const plain = 'fn twice(x) { x * 2 }\nz = twice({ a: 1 })';
    expect(onlyError(plain)).toMatchObject({ message: 'argument 1 of twice is a record { a }, but a number is needed', span: { start: at(plain, '{ a') } });
  });

  it('carries an earlier callee\'s requirements through a wrapper', () => {
    const text = 'fn inner(r) { r.acct.balance }\nfn outer(r) { inner(r) + 1 }\nok = outer({ acct: { balance: 5 } })\nbad = outer({ acct: { owner: 1 } })';
    const p = program(text);
    expect(signature(p, 'outer')).toBe('(T2 with { acct: T1 with { balance: number } }) -> number');
    expect(errors(p.diagnostics)).toEqual([expect.objectContaining({ name: 'bad', message: 'argument 1 of outer has a field "acct" that has no field "balance"', span: expect.objectContaining({ start: at(text, '{ acct: { owner') }) })]);
    expect(value(p, 'ok')).toEqual(num(6));
  });

  it('checks a call inside a body against the callee, at the argument', () => {
    const text = 'fn bal(r) { r.balance }\nfn bad(x) { bal({ other: x }) }';
    expect(onlyError(text)).toMatchObject({ name: 'bad', message: 'argument 1 of bal has no field "balance"', span: { start: at(text, '{ other') } });
  });

  it('rejects an impossible body even if it is never called', () => {
    const text = 'fn bad(x) { x.a + x * 2 }';
    expect(onlyError(text)).toMatchObject({ name: 'bad', message: '"x" is used as a record with "a", but a number is needed', span: { start: at(text, 'x * 2'), end: at(text, 'x * 2') + 1 } });
    const field = 'fn bad(x) { y = x + 1; y.a }';
    expect(onlyError(field)).toMatchObject({ message: '"y" is a number, not a record, so it has no field "a"', span: { start: at(field, 'y.a') } });
    const literal = 'fn bad(x) { { a: x }.b }';
    expect(onlyError(literal)).toMatchObject({ message: 'the record has no field "b"; did you mean "a"? It has a', span: { start: at(literal, 'b }') } });
    const compare = 'fn bad(x) { x.a == x }';
    expect(onlyError(compare)).toMatchObject({ message: 'the two sides of == must have the same type: the right side would have to contain itself', span: { start: at(compare, 'x }') } });
    // A function with an error is reported once, at the function; its calls depend on the error.
    const p = program(`${text}\nz = bad({ a: 1 })`);
    expect(errors(p.diagnostics)).toHaveLength(1);
    expect(value(p, 'z')).toMatchObject({ kind: 'error', message: expect.stringMatching(/depends on an error in bad/) });
  });

  it('rejects a field that would have to contain its own record (#320 review)', () => {
    const text = 'fn same(x, y) { if(1, x, y.a) }\nfn impossible(r) { same(r, r) }';
    expect(onlyError(text)).toMatchObject({ name: 'impossible', message: 'argument 2 of same would need a field "a" that contains the record itself', span: { start: at(text, 'r)', 1) } });
    const flipped = 'fn same(x, y) { if(1, x.a, y) }\nfn impossible(r) { same(r, r) }';
    expect(onlyError(flipped).message).toMatch(/^argument 2 of same would have to contain itself$/);
    expect(onlyError('fn f(r) { if(1, r, r.a) }').message).toMatch(/contain/);
  });

  it('keeps the phase-1 checks of the names in a body', () => {
    expect(onlyError('fn f(r) { { a: r.x, b: nope } }').message).toMatch(/unknown name "nope"/);
    expect(onlyError('fn f(r) { { a: r.x, b: nope(1) }.a }').message).toMatch(/unknown function "nope"/);
    const early = 'fn f(r) { u = t.a; t = { a: r }; u }';
    expect(onlyError(early)).toMatchObject({ message: expect.stringMatching(/"t" is used before its definition in this block/), span: { start: at(early, 't.a') } });
    expect(onlyError('fn f(r) { r = { a: 1 }; r.a }').message).toMatch(/already a parameter of f/);
  });
});

describe('2. results', () => {
  it('passes a returned record directly to another function', () => {
    const p = program('fn bump(r) { { balance: r.balance + 1, meta: r.meta } }\nfn total(r) { r.balance + r.meta.k }\nt = total(bump({ balance: 1, meta: { k: 10 }, extra: 5 }))');
    expect(p.diagnostics).toEqual([]);
    expect(signature(p, 'bump')).toBe('(T2 with { balance: number, meta: T1 }) -> { balance: number, meta: T1 }');
    expect(value(p, 't')).toEqual(num(12));
  });

  it('infers a generic result shape per call', () => {
    const p = program('fn wrap(x) { { value: x } }\na = wrap(1)\nb = wrap({ balance: 1 })\nc = a.value + b.value.balance');
    expect(signature(p, 'wrap')).toBe('(T1) -> { value: T1 }');
    expect(p.records?.get('a')).toEqual(new Map([['value', 'number']]));
    expect(p.records?.get('b')).toEqual(new Map([['value', new Map([['balance', 'number']])]]));
    expect(value(p, 'c')).toEqual(num(2));
    const text = 'fn wrap(x) { { value: x } }\nd = wrap(1).value.balance';
    expect(onlyError(text)).toMatchObject({ message: expect.stringMatching(/is a number, not a record, so it has no field "balance"/), span: { start: at(text, 'wrap(1)') } });
  });

  it('flattens a record result into document fields', () => {
    const p = program('fn pair(x, y) { { lo: min(x, y), hi: max(x, y) } }\nr = pair(5, 2)');
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'r.lo'), value(p, 'r.hi')]).toEqual([num(2), num(5)]);
  });

  it('an if with results of the same shape checks, of different shapes fails', () => {
    const same = program('fn pick(c, a, b) { if(c, a, b) }\nx = pick(1, { balance: 1 }, { balance: 2 }).balance');
    expect(same.diagnostics).toEqual([]);
    expect(value(same, 'x')).toEqual(num(1));
    // Only `.balance` is read, and each call checks on its own: still an error.
    const text = 'fn pick(c, a, b) { if(c, a, b) }\nx = pick(1, { balance: 1 }, { balance: 2, other: 3 }).balance';
    expect(onlyError(text)).toMatchObject({ message: 'argument 3 of pick has a field "other" that a record { balance } doesn\'t have', span: { start: at(text, '{ balance: 2') } });
    const body = 'fn pick(c) { if(c, { balance: 1 }, { balance: 2, other: 3 }).balance }';
    expect(onlyError(body)).toMatchObject({ name: 'pick', message: expect.stringMatching(/^the branches of if must have the same type/), span: { start: at(body, '{ balance: 2') } });
    // Even when the condition folds to a constant.
    expect(onlyError('fn pick(x) { if(1, { a: x }, { b: x }).a }').message).toMatch(/branches of if must have the same type/);
    expect(onlyError('fn pick(x) { if(x, x, { b: x }) }').message).toMatch(/branches of if must have the same type/);
  });

  it('a field read on a parameter and a result in the same body', () => {
    const p = program('fn g(r) { { s = r.a; t = { u: s, v: r.b * 2 }; t.u + t.v } }\nv = g({ a: 4, b: 1 })');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'v')).toEqual(num(6));
  });

  it('a body that reads a document record', () => {
    const p = program('input r = 1 in 0..5\nacct = { balance: 100, rate: r }\nfn grow(k) { acct.balance * (1 + acct.rate / 100) * k }\nx = grow(2)');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'x')).toEqual(num(202));
    expect(p.definitions.find(d => d.name === 'x')!.deps).toEqual(new Set(['acct.rate']));
  });
});

describe('3. evaluation and hosts', () => {
  it('leaves unused arguments and fields unevaluated', () => {
    const p = program('fn first(s) { s.a }\nf = first({ a: 1, b: 1/0 })\nfn k(x, y) { x }\ng = k(1, { a: 1/0 })\nfn make(x) { { ok: x, bad: 1/0 } }\nh = make(3).ok');
    expect(errors(p.diagnostics)).toEqual([]);
    expect([value(p, 'f'), value(p, 'g'), value(p, 'h')]).toEqual([num(1), num(1), num(3)]);
  });

  it('evaluates a field at most once', () => {
    // A hundred reads of one field cost its expression (about 300 steps) once.
    const reads = Array.from({ length: 100 }, () => 'r.a').join(' + ');
    const heavy = Array.from({ length: 150 }, () => 'k').join(' + ');
    const p = program(`input k = 1 in 0..5\nfn f(r) { ${reads} }\nx = f({ a: ${heavy} })`);
    expect(p.diagnostics).toEqual([]);
    expect(evaluate(p, new Map(), { ...DEFAULT_LIMITS, maxSteps: 2000 }).get('x')).toEqual(num(15000));
  });

  it('keeps a projection constant next to a live sibling field', () => {
    const p = program('input r = 1 in 0..5\nfn pair(x, y) { { c: x * 2, live: y } }\nq = pair(5, r).c\np = pair(5, r)');
    expect(p.diagnostics).toEqual([]);
    const def = (n: string) => p.definitions.find(d => d.name === n)!;
    expect(def('q')).toMatchObject({ expr: { kind: 'num', value: 10 }, deps: new Set() });
    expect(def('p.c').deps).toEqual(new Set());
    expect(def('p.live').deps).toEqual(new Set(['r']));
    expect(createSession(p).compile('pair(1, r).c').constant).toBe(2);
  });

  it('recomputes a value live through a function call', () => {
    const p = program('input r = 1 in 0..5\nfn step(s) { { balance: s.balance * (1 + s.rate), rate: s.rate } }\ns0 = { balance: 100, rate: r / 100 }\ns1 = step(s0)\ns2 = step(s1)');
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    const c = s.compile('step(s2).balance');
    expect(c.diagnostics).toEqual([]);
    expect(c.deps).toEqual(new Set(['s2.balance', 's2.rate']));
    expect(s.get('s2.balance')).toEqual(num(102.01));
    const changed: string[][] = [];
    s.subscribe(names => changed.push([...names].sort()));
    s.set('r', 2);
    expect(s.get('s2.balance')).toEqual(num(104.04));
    expect(changed).toEqual([['r', 's0.rate', 's1.balance', 's1.rate', 's2.balance', 's2.rate']]);
    expect((c.evaluate() as { value: number }).value).toBeCloseTo(106.1208, 10);
  });

  it('a constant bound may use a constant projection; an input-derived one stays rejected', () => {
    const text = 'input r = 1 in 0..5\nfn pair(x, y) { { c: x * 2, live: y } }\ninput n = 1 in 0..pair(10, r).c\ninput m = 1 in 0..pair(r, 10).c';
    const p = program(text);
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 20 });
    expect(errors(p.diagnostics)).toEqual([expect.objectContaining({ name: 'm', message: expect.stringMatching(/depends on input "r"/), span: expect.objectContaining({ start: at(text, 'pair(r') }) })]);
  });

  it('a whole record in a numeric binding is a positioned error', () => {
    const p = program('fn wrap(x) { { value: x } }\na = { q: 3 }');
    const r = parseExpression(p, '1 + wrap(a)');
    expect(r.diagnostics).toEqual([expect.objectContaining({ message: 'this is a record { value }; use one of its fields, such as .value', span: expect.objectContaining({ start: 4, end: 11 }) })]);
    expect(parseExpression(p, 'wrap(a).value.q').diagnostics).toEqual([]);
    expect(createSession(p).compile('wrap(a).value.q * 2').constant).toBe(6);
    const text = 'fn wrap(x) { { value: x } }\nb = wrap(2) * 3';
    expect(onlyError(text)).toMatchObject({ name: 'b', message: expect.stringMatching(/this is a record \{ value \}/), span: { start: at(text, 'wrap(2)') } });
  });

  it('an error in a field read after the call returned names the function (#320 review)', () => {
    const p = program('input rate = 0 in 0..20\nfn make(x) { { v: 1/x } }\nfn forward(x) { make(x) }\nfn twice(x) { r = make(x); r.v * 2 }\na = forward(rate).v\nb = make(rate).v\nc = twice(rate)');
    expect(p.diagnostics).toEqual([]);
    const r = evaluate(p);
    // `forward` calls `make` on line 3, as for any nested call.
    for (const [name, line] of [['a', 3], ['b', 6], ['c', 4]] as const)
      expect(r.get(name)).toMatchObject({ kind: 'error', message: expect.stringMatching(new RegExp(`^division by zero \\(in make, called on line ${line}\\)$`)) });
    const s = createSession(p);
    // In a binding the call is where the error is shown, so a direct call names only the function.
    for (const [text, message] of [['forward(rate).v', 'division by zero (in make, called on line 3)'], ['forward(rate).v + 1', 'division by zero (in make, called on line 3)'], ['make(rate).v', 'division by zero (in make)']])
      expect(s.compile(text!).evaluate()).toMatchObject({ kind: 'error', message });
    // Still lazy: an unread failing field is never evaluated.
    expect(createSession(program('fn make(x) { { v: 1/x, w: 2 } }\nfn forward(x) { make(x) }')).compile('forward(0).w').constant).toBe(2);
  });

  it('projects nested fields through copies of functions correctly', () => {
    const p = program('fn d0(r) { { a: r, b: r } }\nfn d1(r) { d0(d0(r)) }\nfn pair(x, y) { { l: x, r: y } }\nfn swap(p) { pair(p.r, p.l) }\nx = d1(7).a.b\ny = swap(swap(pair(1, 2))).r - swap(pair(1, 2)).r * 10');
    expect(p.diagnostics).toEqual([]);
    expect([value(p, 'x'), value(p, 'y')]).toEqual([num(7), num(-8)]);
  });

  it('keeps a field constant through a function that passes its record through (#320 review)', () => {
    const text = 'input rate = 5 in 0..20\nfn pass(r) { r }\nfn deeper(r) { pass(pass(r)) }\ninput n = 1 in 0..pass({ max: 100, other: rate }).max\ninput m = 1 in 0..deeper({ max: 50, other: rate }).max';
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 100 });
    expect(p.inputs.find(i => i.name === 'm')?.range).toEqual({ min: 0, max: 50 });
    const live = 'input rate = 5 in 0..20\nfn pass(r) { r }\ninput n = 1 in 0..pass({ max: 100, other: rate }).other';
    expect(onlyError(live)).toMatchObject({ name: 'n', message: expect.stringMatching(/depends on input "rate"/) });
    const s = createSession(p);
    expect(s.compile('pass({ max: 100, other: rate }).max').constant).toBe(100);
    expect(s.compile('pass({ max: 100, other: rate }).other').deps).toEqual(new Set(['rate']));
  });

  it('a name with an error in a function body never makes evaluation throw (#320 review)', () => {
    const cases = [
      ['bad = { q: 1 } + 1\nfn f() { { a: bad } }\nx = f().a.q + 1', 'bad'],
      ['bad = if(1, { a: 1 }, { b: 1 })\nfn f() { { a: bad } }\nx = f().a.q + 1', 'bad'],
      ['fn g() { { a: 1 } with { b: 1 } }\nfn f() { { a: g(), b: 2 } }\nx = f().a.q + 1', 'g'],
    ] as const;
    for (const [text, broken] of cases) {
      const p = program(text);
      // Only the original error is reported; the reader of the call gets "depends on" at run time.
      expect(errors(p.diagnostics).map(d => d.name)).toEqual([broken]);
      expect(() => evaluate(p)).not.toThrow();
      expect(value(p, 'x')).toMatchObject({ kind: 'error', message: expect.stringMatching(new RegExp(`depends on an error in ${broken}`)) });
    }
    // The fields that don't depend on the error keep their types and values.
    const p = program('bad = { q: 1 } + 1\nfn f() { { a: bad, b: 2 } }\nx = f().b\ny = f()\nw = y.b\nfn need(r) { r.a.q + r.b }\nz = need(y)');
    expect(errors(p.diagnostics).map(d => d.name)).toEqual(['bad']);
    expect([value(p, 'x'), value(p, 'w')]).toEqual([num(2), num(2)]);
    expect(value(p, 'y.a')).toMatchObject({ kind: 'error', message: expect.stringMatching(/depends on an error in bad/) });
    expect(value(p, 'z')).toMatchObject({ kind: 'error' });
  });

  it('reads a field of a large document record in a body by its name (#320 review)', () => {
    const row = (i: number) => `g${i}: { ${Array.from({ length: 60 }, (_, j) => `f${j}: ${i + j}`).join(', ')} }`;
    const reads = Array.from({ length: 60 }, (_, i) => `big.g${i % 30}.f${i}`).join(' + ');
    const p = program(`big = { ${Array.from({ length: 30 }, (_, i) => row(i)).join(', ')} }\nfn sum() { ${reads} }\nx = sum()`);
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'x')).toEqual(num(Array.from({ length: 60 }, (_, i) => (i % 30) + i).reduce((a, b) => a + b, 0)));
  });

  it('keeps a field constant through a field reader and through a local in the body (#320 review follow-up)', () => {
    const head = 'input rate = 5 in 0..20\nfn getMax(r) { r.max }\nfn localPass(r) { tmp = r; tmp }\nfn mk(r) { t = { a: r.x, b: rate }; t }\nfn chain(r) { u = r; v = u; v }\n';
    const p = program(`${head}input a = 1 in 0..getMax({ max: 100, other: rate })\ninput b = 1 in 0..localPass({ max: 50, other: rate }).max\ninput c = 1 in 0..mk({ x: 7 }).a\ninput d = 1 in 0..chain({ max: 9, other: rate }).max`);
    expect(p.diagnostics).toEqual([]);
    expect(['a', 'b', 'c', 'd'].map(n => p.inputs.find(i => i.name === n)?.range?.max)).toEqual([100, 50, 7, 9]);
    for (const live of ['localPass({ max: 50, other: rate }).other', 'mk({ x: 7 }).b', 'getMax({ max: rate, other: 1 })'])
      expect(onlyError(`${head}input n = 1 in 0..${live}`).message).toMatch(/depends on input "rate"/);
  });

  it('a 530A year step: balance, basis and tax pass together with the same results', () => {
    const numeric = program([
      'input rate = 7 in 0..20',
      'input deposit = 1000 in 0..5000',
      'fn grow(b) { b * (1 + rate / 100) + deposit }',
      'fn taxed(t, b, basis) { t + max(b - basis, 0) * 0.15 }',
      'b1 = grow(0)\nbasis1 = deposit\nt1 = taxed(0, b1, basis1)',
      'b2 = grow(b1)\nbasis2 = basis1 + deposit\nt2 = taxed(t1, b2, basis2)',
      'b3 = grow(b2)\nbasis3 = basis2 + deposit\nt3 = taxed(t2, b3, basis3)',
    ].join('\n'));
    const records = program([
      'input rate = 7 in 0..20',
      'input deposit = 1000 in 0..5000',
      'fn year(s) { b = s.balance * (1 + rate / 100) + deposit; basis = s.basis + deposit; { balance: b, basis: basis, tax: s.tax + max(b - basis, 0) * 0.15 } }',
      'y0 = { balance: 0, basis: 0, tax: 0 }',
      'y1 = year(y0)\ny2 = year(y1)\ny3 = year(y2)',
    ].join('\n'));
    expect(numeric.diagnostics).toEqual([]);
    expect(records.diagnostics).toEqual([]);
    for (const [deposit, rate] of [[1000, 7], [2500, 12], [0, 3]] as const) {
      const a = createSession(numeric), b = createSession(records);
      for (const s of [a, b]) { s.set('deposit', deposit); s.set('rate', rate); }
      for (const [n, r] of [['b', 'balance'], ['basis', 'basis'], ['t', 'tax']] as const)
        for (const year of [1, 2, 3]) expect(b.get(`y${year}.${r}`)).toEqual(a.get(`${n}${year}`));
    }
  });
});

describe('4. limits', () => {
  it('a long chain of wrappers still checks every call', () => {
    const fns = ['fn w0(r) { r.a }', ...Array.from({ length: 60 }, (_, i) => `fn w${i + 1}(r) { w${i}(r) + 1 }`)];
    // More calls than the simplifier specialises (64): every one is still type-checked.
    const calls = Array.from({ length: 70 }, (_, i) => `x${i} = w60({ a: ${i} })`);
    const text = [...fns, ...calls, 'bad = w60({ b: 1 })'].join('\n');
    const p = program(text);
    expect(errors(p.diagnostics)).toEqual([expect.objectContaining({ name: 'bad', message: 'argument 1 of w60 has no field "a"', span: expect.objectContaining({ start: at(text, '{ b: 1 }') }) })]);
    expect(value(p, 'x69')).toEqual(num(129));
  });

  it('writes out a doubling signature in bounded time (#320 review)', () => {
    const fns = ['fn d0(r) { { a: r, b: r } }', ...Array.from({ length: 6 }, (_, i) => `fn d${i + 1}(r) { d${i}(d${i}(r)) }`)];
    const shown = showSignature(program(fns.join('\n')).functions!.get('d6')!.signature!);
    expect(shown.length).toBeLessThan(10_000);
    expect(shown).toMatch(/^\(T1\) -> \{ a: \{ a: /);
    expect(shown).toContain('…');
  });

  it('a type that doubles at every call is bounded', () => {
    // d(i+1) nests its records twice as deep as d(i): d6 returns 64 levels, 2^64 numeric fields.
    const fns = ['fn d0(r) { { a: r, b: r } }', ...Array.from({ length: 6 }, (_, i) => `fn d${i + 1}(r) { d${i}(d${i}(r)) }`)];
    const ok = program([...fns, 'x = d6(7).a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b.a.b'].join('\n'));
    expect(ok.diagnostics).toEqual([]);
    expect(value(ok, 'x')).toEqual(num(7));
    const big = [...fns, 'big = d6(1)'].join('\n');
    const local = [...fns, 'z = { t = d6(1); t.a.a.a }'].join('\n');
    expect(onlyError(local)).toMatchObject({ name: 'z', message: expect.stringMatching(/^"t" would be a record with/), span: { start: at(local, 'd6(1)') } });
    expect(onlyError(big)).toMatchObject({ name: 'big', message: expect.stringMatching(/^"big" would be a record with \d+ numeric fields in all, nested ones included \(limit 2000\); read only the fields you need$/), span: { start: at(big, 'd6(1)') } });
    // Two such results in a document-level if are compared once per pair of subshapes (#320 review).
    const branches = program([...fns, 'fn e6(r) { d6(r) }', 'input c = 1 in 0..1', `x = if(c, d6(1), e6(2))${'.a'.repeat(64)}`].join('\n'));
    expect(branches.diagnostics).toEqual([]);
    expect(value(branches, 'x')).toEqual(num(1));
    // d7 would nest 128 levels: an error at d7, and everything that calls it depends on that error.
    const deeper = [...fns, 'fn d7(r) { d6(d6(r)) }', 'fn d8(r) { d7(d7(r)) }', 'y = d8(1).a'].join('\n');
    const p = program(deeper);
    expect(errors(p.diagnostics)[0]).toMatchObject({ name: 'd7', message: 'the types in d7 are too large (records nested more than 64 levels deep or more than 2000 parts)', span: { start: at(deeper, 'd7') } });
    expect(value(p, 'y')).toMatchObject({ kind: 'error' });
    // A deep document record passed to a function.
    const nested = `fn f(r) { r.a }\nx = f(${'{ a: '.repeat(70)}1${' }'.repeat(70)})`;
    expect(onlyError(nested)).toMatchObject({ name: 'x', message: 'the types in this call to f are too large (records nested more than 64 levels deep or more than 2000 parts)', span: { start: at(nested, 'f(', 1) } });
  });

  it('a deep chain of calls in one expression is bounded by the nesting limit', () => {
    const text = `fn step(s) { { v: s.v + 1 } }\nx = ${'step('.repeat(300)}{ v: 0 }${')'.repeat(300)}.v`;
    expect(errors(program(text).diagnostics)).toEqual([expect.objectContaining({ name: 'x', message: 'expression is nested too deeply', span: expect.objectContaining({ line: 2 }) })]);
    expect(onlyError(text).span.start).toBeGreaterThan(at(text, 'x ='));
  });

  it('running out of evaluation budget is a positioned error, never a skipped check', () => {
    const text = 'fn heavy(r) { r.a + r.b }\ns = { a: 1, b: 2 }\nx = heavy(s)\nbad = heavy({ a: 1 })';
    const tight = program(text, { ...DEFAULT_LIMITS, maxSteps: 3 });
    expect(errors(tight.diagnostics)).toEqual([expect.objectContaining({ name: 'bad', message: 'argument 1 of heavy has no field "b"' })]);
    const r = evaluate(tight, new Map(), { ...DEFAULT_LIMITS, maxSteps: 3 }).get('x');
    // A step-limit error belongs to the definition that ran out (hosts show it where `x` is used),
    // as for every other calculation; it has no span of its own.
    expect(r).toEqual({ kind: 'error', message: 'the calculation took too many steps (limit 3)' });
  });
});
