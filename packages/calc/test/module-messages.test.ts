import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, prepareModules, type Program } from '../src/index.js';

/** Messages about the members of modules name them as their author did, never by the program's private keys (#869). */

/** What messages must not hold: `@0:x`, `@x`, `$x`, `m::x`, `#param0`, `#skip:…`, `#pattern0` and the marks of assertions. */
const INTERNAL = /[@#]\w*:|@\w|#\w|\$\w|::|\0/;

const blocks = (...texts: string[]) => texts.map((text, i) => ({ id: `b${i}`, text }));
const problems = (p: Program): string[] => p.diagnostics.map(d => d.message);
/** The error of each name that has one. */
const failures = (p: Program): Record<string, string> =>
  Object.fromEntries([...evaluate(p)].flatMap(([name, r]) => (r.kind === 'error' ? [[name, r.message]] : [])));
/** A module `m` with these lines in front of its exports, and the messages of the document that reads it. */
const within = (lines: string, doc = '', exported = 'a') => problems(parse(blocks(`module m {\n${lines}\nexport { ${exported} } }`, doc)));

const RATES = `module rates {
  base = 0
  fn inverse(x) 1 / x
  fn cost(x) inverse(x) + 1
  worst = inverse(base)
  export { cost, worst }
}`;
const ORDER = `module order {
  input price = 10
  input qty = 2
  gross = price * qty
  low = if qty > 1 then none else 1
  fn per(x) x / qty
  fn fee(x) per(x) + gross
  fn worth(x) low + x
  total = fee(price)
  export { total, fee, per, worth }
}`;

describe('run time', () => {
  it('names a private function and a private value of a module', () => {
    const p = parse(blocks(RATES, 'x = 1\ny = rates.cost(0)\nz = rates.worst'));
    expect(problems(p)).toEqual([]);
    expect(failures(p)).toEqual({
      '@0:worst': 'division by zero (in inverse, called on line 5)',
      'rates.worst': 'depends on an error in worst',
      y: 'division by zero (in inverse, called on line 4)',
      z: 'depends on an error in rates.worst',
    });
  });

  it('names a function that another module imports, and its private one', () => {
    const fees = 'module fees {\n  import rates\n  fn fee(x) rates.cost(x)\n  fn root(x) 1 / x\n  top = rates.worst + 1\n  export { fee, root, top }\n}';
    const outer = 'module all {\n  import fees\n  fn sum2(x) fees.root(x) + 1\n  top = fees.top\n  export { sum2, top }\n}';
    const errors = failures(parse(blocks(RATES, fees, outer, 'a = fees.fee(0)\nb = all.sum2(0)\nc = all.top')));
    expect([errors.a, errors.b, errors.c]).toEqual([
      'division by zero (in inverse, called on line 4)', 'division by zero (in fees.root, called on line 3)', 'depends on an error in all.top']);
    expect([errors['fees.top'], errors['all.top']]).toEqual(['depends on an error in top', 'depends on an error in top']);
  });

  it('names a function of a module from the host', () => {
    const prepared = prepareModules([
      { name: 'rates', kind: 'calc', source: 'fn inverse(x) 1 / x\nfn cost(x) inverse(x) + 1\nworst = inverse(0)\nexport { cost, worst }' },
      { name: 'fees', kind: 'calc', source: 'import rates\nfn fee(x) rates.cost(x)\nexport { fee }' },
    ]);
    if (!prepared.ok) throw new Error('expected prepared blocks');
    const named = ['rates', 'fees'].map((module, i) => ({ ...prepared.blocks[i]!, line: 1, module }));
    const errors = failures(parse([...named, { id: 'page', text: 'y = rates.cost(0)\nz = fees.fee(0)\nw = rates.worst + 1', line: 9 }]));
    expect([errors.y, errors.z, errors.w]).toEqual([
      'division by zero (in inverse, called in module rates)', 'division by zero (in inverse, called in module rates)', 'depends on an error in rates.worst']);
  });

  it('names a helper of a calculator as the caller writes it', () => {
    const p = parse(blocks(ORDER, 'module free = order with { price: 1, qty: 0 }\na = free.per(1)\nb = free.fee(1)\nc = order({ qty: 0 }).total'));
    expect(problems(p)).toEqual([]);
    expect(failures(p)).toEqual({
      a: 'division by zero (in free.per, called on line 2)', b: 'division by zero (in per, called on line 7)',
      c: 'division by zero (in per, called on line 7)', 'free.total': 'division by zero (in per, called on line 7)',
    });
  });

  it('names the input of an instance whose value is an error, with the instance', () => {
    const errors = failures(parse(blocks(ORDER, 'd = 1 / 0\nmodule free = order with { price: 1, qty: d }\na = free.per(1)\nb = free.total')));
    expect([errors['free::qty'], errors['free.total'], errors.a]).toEqual(['depends on an error in d', 'depends on an error in free.qty', 'depends on an error in free.qty']);
  });

  it('names the place in an array of a module', () => {
    const s = createSession(parse(blocks('module m {\n  n = 1 / 0\n  rows = [{ b: n }]\n  export { rows }\n}')));
    expect(['@0:rows', 'm.rows'].map(name => s.get(name))).toMatchObject([
      { kind: 'error', message: 'm.rows[0].b: depends on an error in m.n' }, { kind: 'error', message: 'm.rows[0].b: depends on an error in m.n' }]);
  });
});

describe('a healthy name of the document', () => {
  /** A module whose private names are all broken, and a document with the same names. */
  const BROKEN = 'module m {\n  n = 1 / 0\n  w = "s" + 1\n  xs = [n]\n  ys = [w]\n  fn bad(x) x + "s"\n  fn f(x) x + n\n  fn g(x) bad(x)\n  export { xs, ys, f, g }\n}';
  const HEALTHY = 'n = 3\nw = 1\nfn bad(x) x';

  it('is not blamed for the input of an instance', () => {
    const p = parse(blocks(ORDER, 'bad = 1 / 0\nqty = 3\nmodule cheap = order with { price: 1, qty: bad }\ny = cheap.per(qty)\ninput z = cheap.per(1)\nassert cheap.per(1) > 0\nw = order({ qty: bad }).total'));
    expect(problems(p)).toEqual([
      'the default depends on "cheap.qty", which is not a proven constant; input metadata must be a constant',
      'assert needs a constant expression; this one depends on "cheap.qty", which is not a proven constant',
    ]);
    const { y, w, qty } = failures(p);
    expect([y, w, qty]).toEqual(['depends on an error in cheap.qty', 'depends on an error in bad', undefined]);
  });

  it('is not blamed for a field of a record input', () => {
    const module = 'module m {\n  input r = { b: 1, c: 1 }\n  input p = 1\n  fn f(x) x / r.b + p\n  v = f(1)\n  export { f, v }\n}';
    const errors = failures(parse(blocks(module, 'r = { b: 3 }\np = 2\nbad = 1 / 0\nmodule i = m with { r: { b: bad, c: 1 }, p: 2 }\na = i.f(1)\nb = i.v\nc = m({ p: bad }).v')));
    expect([errors.a, errors.b, errors.c]).toEqual(['depends on an error in i.r.b', 'depends on an error in i.v', 'depends on an error in bad']);
  });

  it('is not blamed for a private value or function of a library', () => {
    const p = parse(blocks(BROKEN, `${HEALTHY}\na = m.xs[0]\nb = m.f(1)\nc = m.ys[0]\nd = m.g(1)\nfn twice(x) m.xs[0] * x\ne1 = twice(n)`));
    const { a, b, c, d, e1, n, w } = failures(p);
    expect([a, b, c, d, e1, n, w]).toEqual([
      'depends on an error in m.n', 'depends on an error in m.n (in m.f, called on line 5)', 'depends on an error in m.w',
      'depends on an error in m.bad (in m.g, called on line 7)', 'depends on an error in m.n', undefined, undefined]);
  });

  it('is not blamed for a broken array that a module exports', () => {
    const s = createSession(parse(blocks('module m {\n  xs = [1, "s"]\n  export { xs }\n}', 'xs = [1]\na = m.xs[0]\nys = m.xs')));
    expect(['a', 'ys'].map(name => s.get(name))).toMatchObject(Array(2).fill({ kind: 'error', message: 'depends on an error in m.xs' }));
  });

  it('is not blamed where a constant is needed', () => {
    expect(within('n = 1 / 0\nxs = [n]\nfn f(x) x + n', 'n = 3\ninput z = m.xs[0]\ninput j = 1 in 0..m.f(1)\ninput k = 1 in m.xs\nassert m.f(1) > 0', 'xs, f')).toEqual([
      'the default depends on "m.n", which is not a proven constant; input metadata must be a constant',
      'the range end depends on "m.n", which is not a proven constant; input metadata must be a constant',
      'the domain depends on "m.n", which is not a proven constant; input metadata must be a constant',
      'assert needs a constant expression; this one depends on "m.n", which is not a proven constant',
    ]);
  });

  it('is not blamed for a broken helper of a calculator', () => {
    const module = 'module m {\n  input p = 1\n  fn bad(x) x + "s"\n  fn f(x) bad(x) + p\n  v = f(1)\n  export { bad, f, v }\n}';
    const { a, b } = failures(parse(blocks(module, 'fn bad(x) x\nmodule i = m with { p: 2 }\na = i.f(1)\nb = i.bad(1)')));
    expect([a, b]).toEqual(['depends on an error in m.bad (in i.f, called on line 3)', 'depends on an error in i.bad']);
  });

  it('is not blamed for a number that can be missing', () => {
    const MODULE = 'q = none\nr = q + 1';
    expect(within(MODULE, 'q = 1\na = m.r > 1\nb = m.r + 1\nc = b > 1', 'r')).toEqual([
      expect.stringMatching(/^"m\.r" can be missing because "m\.q" can be missing, /), expect.stringMatching(/^"b" can be missing because "m\.q" can be missing, /)]);
    // In the module itself, `q` can only be its own.
    expect(within(`${MODULE}\ns = r > 1`, '', 'r, s')).toEqual([expect.stringMatching(/^"r" can be missing because "q" can be missing, /)]);
    expect(within(`${MODULE}\ns = r + q > 1`, '', 'r, s')).toEqual([expect.stringMatching(/^this number can be missing because "r" can be missing, /)]);
  });

  it('is not taken for a value of another module', () => {
    const errors = failures(parse(blocks('module one {\n  n = 1 / 0\n  xs = [n]\n  export { xs }\n}', 'module two {\n  import one\n  n = 2\n  ys = [one.xs[0], n]\n  export { ys }\n}',
      'n = 3\na = two.ys[0]\nmodule three {\n  n = 1 / 0\n  zs = [n]\n  export { zs }\n}\nb = three.zs[0]')));
    expect([errors.a, errors.b]).toEqual(['depends on an error in one.n', 'depends on an error in three.n']);
  });
});

describe('parse time', () => {
  it.each([
    ['r = { b: 1 }\na = r + 1', '"r" is a record { b }; use a field, such as r.b'],
    ['r = { b: 1 }\na = r.c', '"r" has no field "c"; did you mean "b"? It has b'],
    ['xs = [1]\na = xs + 1', '"xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it'],
    ['q = 1\na = q.b', '"q" is a number, not a record, so it has no field "b"'],
    ['q = 1\na = join(q, "s")', 'join takes strings, and "q" is a number; use text(q, "plain")'],
    ['fn f(x) x\na = f(1, 2)', 'f takes 1 argument, got 2'],
    ['fn f(x) x\na = f', '"f" is a function; call it as f(…)'],
    ['fn f(x) x.b\na = f(1)', 'argument 1 of f is a number, but a record with "b" is needed'],
    ['fn f(x, y) x\na = f(1, 2)', 'the parameter "y" is not used by f'],
    ['fn f({ b, c }) b\na = f({ b: 1, c: 2 })', 'the parameter "c" is not used by f'],
    ['fn g(x) x.b\nfn f(y) g(y + 1)\na = f(1)', 'argument 1 of g is a number, but a record with "b" is needed'],
    ['fn g(x) max(x)\nfn f(y) g("s") + y\na = f(1)', 'g takes min or max of this value, so a string is invalid'],
    [`fn f0(x) { b: x, c: x }\n${Array.from({ length: 7 }, (_, i) => `fn f${i + 1}(x) f${i}(f${i}(x))`).join('\n')}\na = 1`, 'the types in f7 are too large (records nested more than 64 levels deep or more than 2000 parts)'],
    ['fn f(x) { u = 1; x }\na = f(1)', `the local "u" is not used by the block's result`],
    ['q = 1\na = q(2)', '"q" is not a function'],
    ['xs = [1, 2]\na = xs[2]', 'xs[2] is always outside xs: the index is 2, and xs has 2 elements (indexes 0 to 1)'],
    ['fn f(x) for i in range(0, x) do i\na = f(2)[3]', 'f(2)[3] is always outside f(2): the index is 3, and f(2) has 3 elements (indexes 0 to 2)'],
    ['a = []', '"a" is always an empty array; [] is useful as a branch, such as if c then xs else []'],
  ])('a library with %j', (lines, message) => {
    expect(within(lines)).toEqual([message]);
  });

  it.each([
    ['r = { b: p }\nfn f(x) r + x\na = f(1)', '"r" is a record { b }, but a number is needed'],
    ['r = { b: p }\nfn f(x) r.c + x\na = f(1)', '"r" has no field "c"; did you mean "b"? It has b'],
    ['xs = [p]\nfn f(x) xs + x\na = f(1)', '"xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it'],
    ['fn f(x, y) x + p\na = f(1, 2)', 'the parameter "y" is not used by f'],
  ])('a calculator with %j', (lines, message) => {
    expect(within(`input p = 1\n${lines}`)[0]).toBe(message);
  });

  it('names the input of a binding with another type', () => {
    expect(within('input p = 1\ninput r = { b: 1 }\na = p + r.b', 'module i = m with { p: "s", r: { c: 1 } }')).toEqual([
      'binding "p" must match its default: "value" is a number in one and a string in the other',
      'binding "r" must match its default: in "value", only one has "b"',
    ]);
  });

  it('names a parameter of a helper that is called like a built-in', () => {
    expect(within('input p = 1\nv = p\nfn f(sum) sum.b + sum + v\na = f({ b: 1 })')[0]).toBe('"sum" is used as a record with "b", but a number is needed');
    expect(within('input p = 1\nv = p\nfn f(sum) v\na = f(1)')).toEqual(['the parameter "sum" is not used by f']);
  });

  it('says where a number can be missing', () => {
    expect(within('q = none\na = q > 1')).toEqual(['"q" can be missing, and ">" can\'t compare a missing number; use q ?? 0, or test isNone(q) first']);
    expect(within('xs = [none, 1]\na = sum(xs)')).toEqual([expect.stringMatching(/^an element of "xs" can be missing/)]);
  });

  it('names a parameter, a local or a loop name that is called like one in the document', () => {
    const called = (name: string) => [`"${name}" is a local name here, not a function`];
    for (const input of ['', 'input p = 1\n']) {
      // `sum` is a built-in, and `g` a function of the module.
      expect(within(`${input}fn f(sum) sum(1)\na = f(1)`)).toEqual(called('sum'));
      expect(within(`${input}fn g(x) x\nfn f(g) g(1)\na = f(1)`)).toEqual(called('g'));
      expect(within(`${input}a = { k = 1; k(2) }`)).toEqual(called('k'));
      expect(within(`${input}a = { k = { v: 1 }; k(2) }`)).toEqual(called('k'));
      // A value `v` of the calculator, which a helper reads too.
      expect(within(`${input}v = 1\nfn h(x) v + x\nfn f(v) v(1)\na = f(1)`)).toEqual(called('v'));
      expect(within(`${input}a = sum(for k in [1] do k(2))`)).toEqual(called('k'));
      expect(within(`${input}fn f(k) nope(k)\na = f(1)`)).toEqual(['unknown function "nope" in module "m"']);
    }
  });

  it('names a function whose index is outside as the call in the document writes it', () => {
    const module = 'module m {\n  input p = 1\n  xs = [1, 2]\n  fn at(i) xs[i] * p\n  fn far(i) at(i + 5)\n  fn upto(n) for i in range(1, n) do i * p\n  fn two(_) [1, 2]\n  a = xs[p + 6]\n  export { at, far, upto, two, xs, a }\n}';
    const outside = (doc: string) => problems(parse(blocks(module, `module i = m with { p: -5 }\n${doc}`))).map(message => message.split(' is always outside ')[0]);
    expect(outside('b = i.at(5)')).toEqual(['in i.at(…): xs[i]']);
    // `far` of the module calls its own `at`.
    expect(outside('b = i.far(1)')).toEqual(['in at(…): xs[i]']);
    expect(outside('b = i.upto(2)[7]')).toEqual(['i.upto(2)[7]']);
    expect(outside('b = m({ p: 2 }).a')).toEqual(['in m(…): xs[p + 6]']);
    // One problem that is reached in two ways, and arguments that are not read.
    expect(outside('fn g(x) i.at(x) + i.far(x - 5)\nb = g(7)')).toEqual(['in i.at(…): xs[i]']);
    expect(outside('b = i.two(9)[7]')).toEqual(['this index']);
    expect(outside('b = m({ p: 2 }).xs[7]')).toEqual(['this index']);
    // The simplifier puts a constant argument into a copy of the function, which then reads only the input.
    expect(outside('input q = 1\nfn row(n) [n, q]\nb = row(2)[7]')).toEqual(['row(2)[7]']);
    expect(outside('input q = 1\nfn f(z) [z, q]\nfn g(z) [q, z]\nfn h(x) f(x)[7 + x * 0] + g(x)[7 + x * 0]\nb = h(3)')).toEqual(['in h(…): f(3)[7]', 'in h(…): g(3)[7]']);
  });

  it('does not call a value unused that a helper with an error reads', () => {
    const unused = `the local "r" is not used by the block's result`;
    const error = expect.stringContaining('a number is needed here');
    expect(within('input p = 1\nr = p * 2\nfn f(x) x + r + "s"\na = f(1)')).toEqual([error]);
    expect(within('input p = 1\nr = p * 2\nfn f(x) x + "s"\na = f(1)')).toEqual([error, unused]);
    expect(within('input p = 1\nr = p * 2\nfn f(x) { r = x; r + "s" }\na = f(1)')).toEqual([error, unused]);
  });

  it('gives the cause when an assertion fails or is not constant', () => {
    expect(problems(parse(blocks(RATES, 'assert rates.cost(0) > 1')))).toEqual(['assertion failed: division by zero (in inverse, called on line 4)']);
    expect(within('q = 1 / 0\na = q', 'assert m.a > 1')).toEqual([expect.stringContaining('"m.a"')]);
  });

  it('names what the metadata of an input depends on, without the value of a pattern', () => {
    expect(problems(parse(blocks('input n = 1 in 0..3\ninput j = 1 in 0..{ { u } = { u: n }; u }')))).toEqual([
      'the range end depends on input "n"; input metadata must be a constant']);
    expect(problems(parse(blocks('input n = 1 in 0..3\ninput j = 1 in 0..{ u = n; u }')))).toEqual([
      'the range end depends on input "n" through "u"; input metadata must be a constant']);
  });

  it('reports the problems of a host module with the same names', () => {
    const { diagnostics } = prepareModules([{ name: 'rates', kind: 'calc', source: 'r = { b: 1 }\na = r + 1\nfn f(x, y) x\nexport { a, f }' }]);
    expect(diagnostics.map(d => d.message)).toEqual(['"r" is a record { b }; use a field, such as r.b', 'the parameter "y" is not used by rates.f']);
  });
});

describe('what stays', () => {
  it('keeps the keys by which hosts read a program', () => {
    const p = parse(blocks(RATES, ORDER, 'module free = order with { price: 1 }\na = free.fee(1) + rates.cost(1)'));
    expect([...p.functions!.keys()]).toEqual(['@0:inverse', 'rates.cost', 'order::per', 'order::fee', 'order::worth', 'order']);
    expect([...p.functions!.values()].map(f => f.name)).toEqual([...p.functions!.keys()]);
    expect([...p.names.keys()]).toEqual(expect.arrayContaining(['@0:base', '@0:worst', 'rates.worst', 'free::price', 'a']));
    expect(createSession(p).get('@0:base')).toEqual({ kind: 'value', value: 0 });
  });

  it('lists the parameters of a module and its helpers as written', () => {
    const p = parse(blocks('module m {\n  input p = 1\n  input r = { b: 1 }\n  v = p + r.b\n  fn f({ a }, _, sum) a + v + sum\n  export { f, v }\n}'));
    expect([...p.functions!].map(([key, f]) => [key, f.params])).toEqual([['m::f', expect.arrayContaining(['{ … }', '_', 'sum'])], ['m', ['p', 'r']]]);
    for (const f of p.functions!.values()) expect(f.params.join()).not.toMatch(INTERNAL);
  });

  it("leaves an author's own text alone", () => {
    const text = '@0:x @x $x m::x #param0 #skip:b:1';
    const p = parse(blocks(`module m {\n  s = "${text}"\n  export { s }\n}`, `assert 1 > 2, "${text}"\nt = m.s`));
    expect(problems(p)).toEqual([expect.stringContaining(`assertion failed: ${text}`)]);
    expect(createSession(p).get('t')).toMatchObject({ value: text });
  });
});

describe('modules with random mistakes', () => {
  const DOC = `input n = 0 in 0..3
y = rates.cost(n) + rates.worst
module free = order with { price: n, qty: n }
a = free.fee(1) + free.per(n) + free.total
b = free.worth(n) ?? 1
c = order({ qty: n }).total
d = parts.shares(n)[n] + parts.top.a
assert rates.cost(0) > 1
assert free.fee(1) > 1`;
  const PARTS = `module parts {
  import rates
  input k = 2
  input r = { a: 1, b: 2 }
  rows = [{ a: k, b: 1 }, { a: r.a, b: 0 }]
  fn mix({ a, b }, _) rates.cost(a / b)
  fn shares(sum) for { a, b } in rows do { q = a / b; q + sum + mix(r, 1) }
  top = rows[k]
  steps = scan s = 0 for _ in rows do s + k
  export { shares, top, mix }
}`;
  const WORDS = ['none', '0', '"s"', '[1, 2]', '[]', '{ a: 1 }', 'nope', 'rates', 'inverse', 'inverse(0)', 'base', 'gross', 'per', 'mix', 'rows', 'r', 'k', 'sum', 'max', 'len', 'isNone', 'order', 'x', 'a', '>', '/', '+', 'with', '.', ',', '(', ')', '{', '}', 'if', 'then', 'else', 'for', 'in', 'do', 'fn'];

  /** A generator of numbers that gives the same ones each time. */
  function random(seed: number): (below: number) => number {
    let state = seed * 7919 + 1;
    return below => { state = (state * 48271) % 2147483647; return state % below; };
  }

  /** The modules with one to three of their tokens replaced, dropped or swapped. */
  function mistaken(seed: number): string[] {
    const next = random(seed), texts = [RATES, ORDER, PARTS];
    for (let edits = 1 + next(3); edits > 0; edits--) {
      const at = next(texts.length), tokens = texts[at]!.match(/"[^"\n]*"|\w+|\s+|\S/g)!;
      const solid = tokens.flatMap((t, i) => (t.trim() ? [i] : [])), pick = () => solid[next(solid.length)]!;
      const one = pick(), two = pick();
      if (next(5) === 0) tokens[one] = '';
      else if (next(3) === 0) [tokens[one], tokens[two]] = [tokens[two]!, tokens[one]!];
      else tokens[one] = WORDS[next(WORDS.length)]!;
      texts[at] = tokens.join('');
    }
    return texts;
  }

  it('never shows an internal name', () => {
    const kinds = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      const texts = mistaken(seed), p = parse(blocks(...texts, DOC)), session = createSession(p), seen = problems(p);
      for (const n of [0, 2]) {
        session.set('n', n);
        for (const name of p.names.keys()) { const r = session.get(name); if (r?.kind === 'error') seen.push(r.message); }
      }
      for (const message of seen) {
        if (INTERNAL.test(message)) expect.fail(`${message}\n${texts.join('\n')}`);
        kinds.add(message.replace(/"[^"]*"|\d+/g, '…'));
      }
    }
    // The mistakes are of many kinds, so that the check above means something.
    expect(kinds.size).toBeGreaterThan(70);
  });
});
