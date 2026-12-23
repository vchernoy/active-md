import { describe, expect, it, vi } from 'vitest';
import { canonicalStructuredInputs, checkInputValue, createSession, evaluate, lengthOf, MAX_CONSTRAINT_VALUES, MAX_DOMAIN_VALUES, parse } from '../src/index.js';

/** Lists of allowed values inside a record or array constraint (#578): `in {ticker: ["VTI", "BND"], shares: 0..}`. */

const program = (text: string) => parse([{ id: 'lists', text }]);
const diagnostics = (text: string) => program(text).diagnostics.map(d => ({ severity: d.severity, message: d.message, line: d.span.line, column: d.span.column }));
const session = (text: string) => {
  const p = program(text);
  expect(p.diagnostics).toEqual([]);
  return createSession(p);
};
const error = (message: string, line: number, column: number) => ({ severity: 'error', message, line, column });

const portfolio = `tickers = ["VTI", "BND"]
input rows = [] in array[..30] of {ticker: tickers, shares: 0.., account: {kind: [1, 2]}, tags: array[..2] of ["core", "tax"]}
input p = {ticker: "VTI", shares: 10} in {ticker: ["VTI", "BND"], shares: 0..}
input edits = 0`;
const row = (ticker: string, kind = 1, tags: string[] = []) => ({ ticker, shares: 1, account: { kind }, tags });

describe('values', () => {
  it('names a rejected value by its path on every way to set it, and changes nothing', () => {
    const s = session(portfolio);
    const notify = vi.fn();
    s.subscribe(notify);
    const before = s.allInputValues();
    expect(s.set('p', { ticker: 'VTX', shares: 1 })).toBe('"p.ticker" is outside its string domain');
    expect(s.set('rows', [row('VTI'), row('BND'), row('bnd')])).toBe('"rows[2].ticker" is outside its string domain');
    expect(s.set('rows', [row('VTI', 3)])).toBe('"rows[0].account.kind" takes one of [1, 2]');
    expect(s.set('rows', [row('VTI', 1, ['core', 'other'])])).toBe('"rows[0].tags[1]" is outside its string domain');
    // The list replaces neither the shape nor the other limits.
    expect(s.set('p', { ticker: 1, shares: 1 } as never)).toBe('"p.ticker" needs valid bounded text');
    expect(s.set('p', { ticker: 'VTI', shares: -1 })).toBe('"p.shares" is outside 0..');
    expect(s.set('rows', [row('VTI', 1, ['core', 'tax', 'core'])])).toContain('has length 3');
    // An action is rejected as a whole, whether the bad field is a constant or read from an input.
    expect(s.apply('{edits: 1, p: {ticker: "QQQ", shares: 1}}')).toBe('p: "p.ticker" is outside its string domain');
    expect(s.apply('{edits: edits + 1, p: {ticker: if edits then "VTI" else "QQQ", shares: 1}}')).toBe('p: "p.ticker" is outside its string domain');
    expect(s.apply(undefined, { name: 'p', value: { ticker: 'QQQ', shares: 1 } })).toBe('"p.ticker" is outside its string domain');
    s.batch(() => { expect(s.set('p', { ticker: 'QQQ', shares: 1 })).toContain('p.ticker'); });
    expect(notify).not.toHaveBeenCalled();
    expect(s.allInputValues()).toEqual(before);

    expect(s.apply('{edits: 1, p: {ticker: "BND", shares: 1}, rows: [{ticker: "BND", shares: 0, account: {kind: 2}, tags: ["tax"]}]}')).toBeUndefined();
    expect(s.get('p.ticker')).toEqual({ kind: 'string', value: 'BND' });
    s.reset();
    expect(s.allInputValues()).toEqual(before);
  });

  it('rejects a constant field of an action before it runs (#563)', () => {
    const s = session(portfolio);
    expect(s.checkApply('{p: {ticker: "QQQ", shares: 1}}')).toBe('p: "p.ticker" is outside its string domain');
    expect(s.checkApply('{p: p with {ticker: "QQQ"}}')).toBeUndefined(); // reads an input: checked when it runs
    expect(s.apply('{p: p with {ticker: "QQQ"}}')).toContain('p.ticker');
    expect(s.checkApply('{rows: [{ticker: "BND", shares: 1, account: {kind: 5}, tags: []}]}')).toBe('rows: "rows[0].account.kind" takes one of [1, 2]');
    expect(s.checkApply('{p: {ticker: "BND", shares: 1}}')).toBeUndefined();
  });

  it('keeps the default for a restored or overridden value outside a list', () => {
    const p = program(portfolio + '\nheld = p.ticker\nn = len(rows)');
    const bad = new Map<string, never>([['p', { ticker: 'QQQ', shares: 1 }], ['rows', [row('VTI')]]] as never);
    expect([...canonicalStructuredInputs(p, bad).keys()]).toEqual(['rows']);
    const results = evaluate(p, bad);
    expect(results.get('held')).toEqual({ kind: 'string', value: 'VTI' });
    expect(results.get('n')).toEqual({ kind: 'value', value: 1 });
    expect(checkInputValue(p, 'p', { ticker: 'QQQ', shares: 1 })).toBe('"p.ticker" is outside its string domain');
  });

  it('compares values as a domain of the whole input does', () => {
    const s = session('input p = {n: -0, t: "\\u00e9"} in {n: [0, 0.1 + 0.2], t: ["\\u00e9", "A ", ""]}');
    expect(s.set('p', { n: 0.3, t: '' })).toBe('"p.n" takes one of [0, 0.30000000000000004]');
    expect(s.set('p', { n: -0, t: '' })).toBeUndefined();
    for (const t of ['e\u0301', 'A', 'a ']) expect(s.set('p', { n: 0, t })).toContain('p.t');
    expect(s.set('p', { n: 0.1 + 0.2, t: 'A ' })).toBeUndefined();
  });

  it('agrees with a plain membership test over seeded values', () => {
    const s = session('input xs = [] in array[..6] of {a: [1, 3, 5], b: {c: ["x", "y"]}}');
    let seed = 578;
    const draw = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed * n / 2 ** 32); };
    let current: unknown = [];
    let accepted = 0;
    for (let i = 0; i < 300; i++) {
      const value = Array.from({ length: draw(4) }, () => ({ a: 1 + draw(5), b: { c: 'xyz'[draw(3)]! } }));
      const bad = value.findIndex(v => ![1, 3, 5].includes(v.a) || !['x', 'y'].includes(v.b.c));
      const problem = s.set('xs', value);
      if (bad < 0) { expect(problem).toBeUndefined(); current = value; accepted++; }
      else expect(problem).toContain(`"xs[${bad}].${[1, 3, 5].includes(value[bad]!.a) ? 'b.c' : 'a'}"`);
      expect(s.allInputValues().get('xs')).toEqual(current);
    }
    expect(accepted).toBeGreaterThan(20);
    expect(accepted).toBeLessThan(280);
  });

  it('checks 256 rows against a list of 256 long, similar values quickly', () => {
    const names = Array.from({ length: 256 }, (_, i) => 'x'.repeat(200) + i);
    const s = session(`input rows = [] in array of {t: ${JSON.stringify(names)}}`);
    const start = performance.now();
    for (let i = 0; i < 100; i++) expect(s.set('rows', names.map((_, k) => ({ t: names[(k + i) % 256]! })))).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('declarations', () => {
  it.each([
    ['input p = {t: "X"} in {t: ["A", "B"]}', error('"p.t" is outside its string domain', 1, 15)],
    ['input p = {q: {n: 12}} in {q: {n: [10, 15]}}', error('"p.q.n" takes one of [10, 15]', 1, 19)],
    ['input xs = [10, 12] in array of [10, 15]', error('"xs[1]" takes one of [10, 15]', 1, 17)],
    ['input xs = ["A", "C"] in array[2] of ["A", "B"]', error('"xs[1]" is outside its string domain', 1, 18)],
    ['input xs = [[1], [2, 3]] in array of array of [1, 2]', error('"xs[1][1]" takes one of [1, 2]', 1, 22)],
    ['input xs = [{t: "A"}, {t: "C"}] in array of {t: ["A"]}', error('"xs[1].t" is outside its string domain', 1, 27)],
  ])('checks the default at its leaf: %s', (text, expected) => {
    expect(diagnostics(text)).toEqual([expected]);
  });

  it.each([
    // A list has the rules of a domain of the whole input (#566, #596, #603).
    ['input p = {t: 1} in {t: []}', error('a domain needs at least one value', 1, 25)],
    ['input p = {t: "A"} in {t: ["A", "B", "A"]}', error('duplicate domain value at position 3', 1, 38)],
    ['input p = {n: 0} in {n: [0, 1, -0]}', error('the domain lists 0 more than once; each value is listed once', 1, 32)],
    ['input p = {t: "A"} in {t: [1, "A"]}', error('every element of an array has the same type: element 1 is a number, element 2 is a string', 1, 31)],
    ['input p = {n: 1} in {n: [none, 1]}', error('an element can be missing, and a domain lists numbers; give it a value with ??, or name it and test isNone(name) first', 1, 25)],
    ['input i = 1\ninput p = {n: 1} in {n: [i, 1]}', error('the domain depends on input "i"; input metadata must be a constant', 2, 25)],
    ['input p = {n: 1} in {n: [1, 1 / 0]}', error('division by zero', 1, 29)],
    // What a list can hold, and the shape it gives its field.
    ['input p = {r: {a: 1}} in {r: [{a: 1}]}', error('a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is an array of records', 1, 30)],
    ['n = 1\ninput p = {n: 1} in {n: n}', error('a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is a number', 2, 25)],
    ['input p = {n: 1} in {n: none}', error('a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is none, a missing number', 1, 25)],
    ['input p = {n: 1} in {n: not 1}', error('a domain inside a constraint lists numbers or strings, such as ["A", "B"]; this is a number', 1, 25)],
    ['input p = {t: "A"} in {t: [1, 2]}', error('the default for "p" does not match its constraint: "t" is a string in one and a number in the other', 1, 11)],
    ['input p = {t: ["A"]} in {t: ["A", "B"]}', error('the default for "p" does not match its constraint: "t" is an array in one and a string in the other', 1, 11)],
    // Names: a list defined above, and nothing else.
    ['input p = {t: "A"} in {t: strng}', error('expected number, string, a range, a list of values, a record or an array constraint; "strng" is not a list defined above', 1, 27)],
    ['input p = {t: "A"} in {t: later}\nlater = ["A"]', error('expected number, string, a range, a list of values, a record or an array constraint; "later" is not a list defined above', 1, 27)],
    ['input p = {t: "A"} in {t: "A"}', error('expected number, string, a range, a list of values, a record or an array constraint', 1, 27)],
    ['input p = {n: 1} in {n: list(3)}', error('unknown function "list"', 1, 25)],
    ['lo = 0\ninput p = {n: 1} in {n: lo..5}', error('a range inside a record or array constraint has literal bounds, such as 0..10', 2, 25)],
    ['input p = {t: "A"} in {t: ["A"] n: 1}', error('expected "," in input constraint', 1, 33)],
    ['module m {\n  input p = {n: 1} in {n: foo}\n  export p\n}', error('expected number, string, a record or an array constraint', 2, 27)],
    ['module m {\n  input p = {t: "A"} in {t: ["A"]}\n  export p\n}', error('module inputs support shapes only, without sizes, ranges or lists of values', 2, 29)],
  ])('reports %s', (text, expected) => {
    expect(diagnostics(text)).toEqual([expected]);
  });

  // A list that reads a name with an error, or one not defined above: that name is reported, and nothing else.
  const later = (line: number, column: number) => error(`"later" is used before it is defined (line ${line})`, 1, column);
  it.each([
    ['input p = {ticker: "VTI"} in {ticker: [VTI, BND]}\nz = p.ticker == "VTI"', [error('unknown name "VTI"', 1, 40), error('unknown name "BND"', 1, 45)]],
    ['input p = {t: "BRK-B"} in {t: [BRK-B]}', [error('unknown name "BRK"', 1, 32), error('unknown name "B"', 1, 36)]],
    ['input p = {t: "A"} in {t: ["A", BND]}', [error('unknown name "BND"', 1, 33)]],
    ['input p = {t: "A"} in {t: [later]}\nlater = "A"\nz = p.t == "A"', [later(2, 28)]],
    ['input p = {t: "A"} in {t: for x in later do x}\nlater = ["A"]', [later(2, 36)]],
    ['fn f(x) x\ninput p = {t: "A"} in {t: [f(zz)]}', [error('unknown name "zz"', 2, 30)]],
    ['input p = {t: "A"} in {t: [label("A")]}', [error('unknown function "label"', 1, 28)]],
    ['input p = {t: "A", n: 1} in {t: [zz], n: 2..}', [error('unknown name "zz"', 1, 34)]],
    ['input rows = [] in array of {t: [VTI], n: 0..}\nn = sum(for r in rows if r.t == "VTI" then r.n)\nts = for r in rows do r.t\nheld = "VTI" in ts\ntotal = fold s = 0 for r in rows do s + r.n\nfirst = rows[0].t == "VTI"', [error('unknown name "VTI"', 1, 34)]],
    // The same for a list for the whole input (#671).
    ['input t = "VTI" in [VTI, BND]\nz = t == "VTI"', [error('unknown name "VTI"', 1, 21), error('unknown name "BND"', 1, 26)]],
    ['input t = "VTI" in later\nlater = ["VTI"]', [later(2, 20)]],
    ['input ts = ["VTI"] in [VTI]\nz = "VTI" in ts', [error('unknown name "VTI"', 1, 24)]],
    ['input ts = [] in [VTI]\nz = "VTI" in ts', [error('unknown name "VTI"', 1, 19)]],
    ['input r = {a: 1} in [VTI]\nz = r.a', [error('unknown name "VTI"', 1, 22)]],
  ])('reports only the unknown name: %s', (text, expected) => {
    expect(diagnostics(text)).toEqual(expected);
  });

  it('still reports a list of the other type, and a wrong name for a type', () => {
    expect(diagnostics('input t = "A" in [1, 2]')).toEqual([error('a string domain needs a list of strings', 1, 18)]);
    expect(diagnostics('input p = {t: "A"} in {t: [pi]}')).toEqual([error('the default for "p" does not match its constraint: "t" is a string in one and a number in the other', 1, 11)]);
  });

  it('treats a list with an error as defined above', () => {
    const depends = (column: number) => error('the domain depends on "xs", which is not a proven constant; input metadata must be a constant', 2, column);
    const syntax = expect.objectContaining({ message: expect.stringContaining('in the array'), line: 1 });
    expect(diagnostics('xs = ["A" "B"]\ninput p = {t: "A", n: 1} in {t: xs, n: 0..}\nz = p.n')).toEqual([syntax, depends(33)]);
    expect(diagnostics('{xs, n} = {xs: ["A" "B"], n: 1}\ninput p = {t: "A"} in {t: xs}')).toEqual([syntax, depends(27)]);
    expect(diagnostics('xs = zz\ninput p = {t: "A"} in {t: [xs]}\nz = p.t == "A"')).toEqual([error('unknown name "zz"', 1, 6), depends(27)]);
  });

  it('adds no errors in the loops over an array input with an error (#671)', () => {
    const readers = '\nz = for x in p do x.u\nheld = "a" in z\nsame = z[0] == "a"\nk = {all: for x in p do x.u}\nn = fold s = 0 for x in p do s + len(x.u)';
    expect(diagnostics('xs = zz\ninput p = [] in array of {t: xs, u: string}' + readers)).toEqual([
      error('unknown name "zz"', 1, 6), error('the domain depends on "xs", which is not a proven constant; input metadata must be a constant', 2, 30)]);
    expect(diagnostics('input p = [] in array of {u: string[9..1]}' + readers)).toEqual([error('the length range 9..1 is empty', 1, 37)]);
    expect(diagnostics('input p = [] in array of {u: strng}' + readers)).toEqual([error('expected number, string, a range, a list of values, a record or an array constraint; "strng" is not a list defined above', 1, 30)]);
  });

  it('warns about look-alike values and keeps both', () => {
    const p = program('input p = {t: "\\u00e9"} in {t: ["\\u00e9", "e\\u0301"]}');
    expect(p.diagnostics).toMatchObject([{ severity: 'warning', name: 'p', span: { line: 1, column: 43 }, message: expect.stringMatching(/^domain values 1 and 2 are the same text after Unicode normalization/) }]);
    expect(createSession(p).set('p', { t: 'e\u0301' })).toBeUndefined();
  });

  it('adds no errors in the readers of an input whose list has an error', () => {
    expect(program('bad = ["A", 1]\ninput p = [{t: "A"}] in array[..3] of {t: bad}\nn = len(p)\nts = for r in p do r.t == "A"').diagnostics.map(d => [d.span.line, d.message])).toEqual([
      [1, expect.stringMatching(/same type/)], [2, expect.stringMatching(/^the domain depends on "bad"/)]]);
  });

  it('accepts the constant expressions a domain accepts, across lines', () => {
    const s = session(`funds = [{ticker: "VTI"}, {ticker: "BND"}]
r = {steps: [5, 10]}
input p = {t: "BND", n: 9, m: 10, k: 2} in {
  t: for f in funds do f.ticker,
  n: for i in range(1, 3) do i * 3,
  m: r.steps
  , k: [
    1,
    1 + 1
  ]
}
after = p.m`);
    expect(s.get('after')).toEqual({ kind: 'value', value: 10 });
    expect(s.set('p', { t: 'VTI', n: 3, m: 5, k: 1 })).toBeUndefined();
    expect(s.set('p', { t: 'VTI', n: 4, m: 5, k: 1 })).toBe('"p.n" takes one of [3, 6, 9]');
  });

  it('keeps string and number as types inside a constraint, whatever is defined', () => {
    const s = session('string = ["A"]\nnumber = [1]\ninput p = {t: "B", n: 2} in {t: string, n: number}');
    expect(s.set('p', { t: 'C', n: 3 })).toBeUndefined();
  });

  it('gives a list to the input and not to the type', () => {
    const s = session(`input a = {t: "A", n: 1} in {t: ["A", "B"], n: [1, 2]}
input b = {t: "zz", n: 9} in {t: string, n: number}
fn label(x) if x.n > 1 then x.t else "small"
la = label(a)
lb = label(b)
same = a == b`);
    expect(s.get('la')).toEqual({ kind: 'string', value: 'small' });
    expect(s.get('lb')).toEqual({ kind: 'string', value: 'zz' });
    expect(s.apply('{b: a}')).toBeUndefined();
    expect(s.apply('{b: {t: "zz", n: 9}}')).toBeUndefined();
    expect(s.apply('{a: b}')).toContain('a.t');
  });

  it('gives the analyses the smallest and largest listed number, as a range', () => {
    const p = program('input p = {n: 2} in {n: [1, 2, 4]}\nxs = range(1, p.n)\nys = [10, 20, 30]\ny = ys[p.n]');
    expect(lengthOf(p, 'xs')).toEqual({ min: 1, max: 4 });
    // 4 is outside ys, and the list allows it.
    expect(p.diagnostics).toMatchObject([{ severity: 'warning', span: { line: 4 }, message: expect.stringContaining('outside') }]);
    // 3 isn't in the list, but the analyses see only its ends: nothing is decided about it.
    const s = session('input p = {n: 2} in {n: [1, 2, 4]}\nthree = p.n == 3\nfour = p.n == 4');
    expect(s.get('three')).toEqual({ kind: 'value', value: 0 });
    expect(s.compile('three').constant).toBeUndefined();
    expect(s.set('p', { n: 4 })).toBeUndefined();
    expect(s.get('four')).toEqual({ kind: 'value', value: 1 });
  });
});

describe('limits', () => {
  it(`takes up to ${MAX_DOMAIN_VALUES} values in one list`, () => {
    const list = (n: number) => `xs = range(1, ${n})\ninput p = {n: 1} in {n: xs}`;
    expect(diagnostics(list(MAX_DOMAIN_VALUES))).toEqual([]);
    expect(diagnostics(list(MAX_DOMAIN_VALUES + 1))).toEqual([error('a domain can list at most 256 values; this one has 257', 2, 25)]);
    const text = (n: number) => `input p = {t: "0"} in {t: ${JSON.stringify(Array.from({ length: n }, (_, i) => String(i)))}}`;
    expect(diagnostics(text(MAX_DOMAIN_VALUES))).toEqual([]);
    expect(diagnostics(text(MAX_DOMAIN_VALUES + 1))).toEqual([error('a domain needs 1..256 values', 1, 27)]);
  });

  it(`takes up to ${MAX_CONSTRAINT_VALUES} values in the lists of one input, a named list at each use`, () => {
    const fields = Array.from({ length: MAX_CONSTRAINT_VALUES / MAX_DOMAIN_VALUES }, (_, i) => `f${i}`);
    const source = (extra: string) => `xs = range(1, 256)\ninput p = {${fields.map(f => `${f}: 1`).join(', ')}, last: 1} in {${fields.map(f => `${f}: xs`).join(', ')}, last: ${extra}}\ninput q = {n: 1} in {n: xs}`;
    expect(diagnostics(source('number'))).toEqual([]);
    expect(diagnostics(source('[1]'))).toEqual([{ ...error('the lists in the constraint of "p" can hold at most 1024 values together', 2, 0), column: source('[1]').split('\n')[1]!.indexOf('[1]') + 1 }]);
  });

  it('checks a document full of long named lists in bounded time', () => {
    const inputs = Array.from({ length: 1300 }, (_, i) => `input p${i}=[]in array of{a:xs,b:xs,c:xs,d:xs}`).join('\n');
    const start = performance.now();
    const p = program(`xs = [${Array.from({ length: 256 }, (_, i) => `"${i}"`).join(', ')}]\n${inputs}`);
    expect(performance.now() - start).toBeLessThan(5000);
    // The lists share the step budget of the document's input metadata, so they can't add up without end.
    expect(p.diagnostics[0]?.message).toMatch(/steps|proven within calc limits/);
  });
});
