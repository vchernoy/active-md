import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';
import { checkLengths } from '../src/lengths.js';

/** The part of the length analysis (CALC-NESTED "Lengths") that rows= needs: CompiledRows.rowsLength(). */

const lengthOf = (source: string, rows: string) => {
  const program = parse([{ id: 'calc', text: source }]);
  expect(program.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return createSession(program).compileRows({ rows, cells: ['1'] }).rowsLength();
};
const DOC = `input n = 5 in 1..200
input m = 2 in 0..3
input flag = 0 in 0..1
input picks = [1] in 1..9
off = 2 > 3
k = n * 2 + 1
fn f(x) [x, x]
years = range(1, n)
grown = scan s = 0 for y in years do s + y
three = [1, 2, 3]
`;

describe('rowsLength', () => {
  it('knows literals, constant ranges and arrays named for them', () => {
    expect(lengthOf(DOC, '[1, 2, 3]')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, 'three')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, '[]')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'range(5, 4)')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'range(-2, 2)')).toEqual({ min: 5, max: 5 });
  });

  it('bounds ranges by the inputs they read, exactly for related ends', () => {
    expect(lengthOf(DOC, 'years')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'range(n, n + 4)')).toEqual({ min: 5, max: 5 });
    expect(lengthOf(DOC, 'range(1, k)')).toEqual({ min: 3, max: 401 });
    expect(lengthOf(DOC, 'range(m, 2)')).toEqual({ min: 0, max: 3 });
    expect(lengthOf(DOC, 'range(1, min(n, 10))')).toEqual({ min: 1, max: 10 });
    expect(lengthOf(DOC, 'range(1, -m)')).toEqual({ min: 0, max: 0 });
    // Past the most an array can hold, range is an error; the length stops at that limit.
    expect(lengthOf(DOC, 'range(1, n * 1000)')).toEqual({ min: 1000, max: 10_000 });
  });

  it('follows for, scan, filters and left-out elements', () => {
    expect(lengthOf(DOC, 'for y in years do y * 2')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'grown')).toEqual({ min: 1, max: 200 });
    expect(lengthOf(DOC, 'for y in years if y > 3 do y')).toEqual({ min: 0, max: 200 });
    expect(lengthOf(DOC, 'for y in three do if y > 1 then y')).toEqual({ min: 0, max: 3 });
  });

  it('picks the branch of a constant condition and joins the branches of a live one', () => {
    expect(lengthOf(DOC, 'if off then three else []')).toEqual({ min: 0, max: 0 });
    expect(lengthOf(DOC, 'if not off then three else []')).toEqual({ min: 3, max: 3 });
    expect(lengthOf(DOC, 'if flag then three else [1]')).toEqual({ min: 1, max: 3 });
    expect(lengthOf(DOC, '{ xs = [1, 2]; three }')).toEqual({ min: 3, max: 3 });
  });

  it('gives array inputs no bound: their members are the options of a checkbox group, which calc does not see', () => {
    expect(lengthOf(DOC, 'picks')).toBeUndefined();
    expect(lengthOf(DOC, 'for x in picks do x')).toBeUndefined();
  });

  it('gives no bound where it cannot follow the value', () => {
    expect(lengthOf('input q = 3\nxs = range(1, q)', 'xs')).toBeUndefined();
    expect(lengthOf(DOC, 'range(1, n / 2)')).toBeUndefined();
  });

  it('is undefined without rows, and for rows with a problem', () => {
    const session = createSession(parse([{ id: 'calc', text: DOC }]));
    expect(session.compileRows({ from: '0', next: 'row + 1', cells: ['row'] }).rowsLength()).toBeUndefined();
    expect(session.compileRows({ rows: 'n', cells: ['row'] }).rowsLength()).toBeUndefined();
  });
});

/** The general length analysis (CALC-NESTED "Lengths"): Session.lengthOf, folding len, and the index checks. */
const program = (source: string) => parse([{ id: 'calc', text: source }]);
const messages = (source: string) => program(source).diagnostics.map(d => [d.severity, d.message]);
const length = (source: string, name: string) => createSession(program(source)).lengthOf(name);

describe('lengthOf', () => {
  it('knows the length of every array name', () => {
    const doc = `input n = 5 in 1..200
input picks = [1] in 1..9
fn pair(x) [x, x]
fn grid(k) [[1, 2], range(1, k)]
three = [1, 2, 3]
twice = pair(n)
g = grid(4)
row = g[1]
b = { rates: [1, 2, 3], n: 2 }
kept = for x in three if x > 1 then x
local = { a = n; range(1, a) }
rows = [{ a: [1, 2] }, { a: [3] }]
firsts = for r in rows do r.a
x = 1`;
    expect(length(doc, 'three')).toEqual({ min: 3, max: 3 });
    expect(length(doc, 'twice')).toEqual({ min: 2, max: 2 });
    expect(length(doc, 'g')).toEqual({ min: 2, max: 2, element: { min: 2, max: 4 } });
    expect(length(doc, 'row')).toEqual({ min: 2, max: 4 });
    expect(length(doc, 'b.rates')).toEqual({ min: 3, max: 3 });
    expect(length(doc, 'kept')).toEqual({ min: 0, max: 3 });
    expect(length(doc, 'local')).toEqual({ min: 1, max: 200 });
    expect(length(doc, 'firsts')).toEqual({ min: 2, max: 2, element: { min: 1, max: 2 } });
    // An array input holds the options a checkbox group offers, which calc doesn't see: up to MAX_ARRAY_INPUT_LENGTH.
    expect(length(doc, 'picks')).toEqual({ min: 0, max: 256 });
    expect(length(doc, 'x')).toBeUndefined();
    expect(length(doc, 'missing')).toBeUndefined();
  });

  it('follows function results in rows= too', () => {
    expect(lengthOf(DOC, 'f(1)')).toEqual({ min: 2, max: 2 });
    expect(lengthOf(DOC, '{ a = n; range(1, a) }')).toEqual({ min: 1, max: 200 });
  });
});

describe('len of a known length', () => {
  it('preserves rounding when deciding which array length a reader gets', () => {
    const p = program('input x = 0.1 in 0..1\nxs = if (x + 0.2) - x == 0.2 then [x] else [x, x]\nn = len(xs)\nz = xs[1]');
    expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const s = createSession(p);
    expect(s.lengthOf('xs')).toEqual({ min: 1, max: 2 });
    expect(s.get('n')).toEqual({ kind: 'value', value: 2 });
    expect(s.get('z')).toEqual({ kind: 'value', value: 0.1 });
    s.set('x', 0);
    expect(s.get('n')).toEqual({ kind: 'value', value: 1 });
    expect(s.get('z')).toMatchObject({ kind: 'error' });
  });

  it('retains errors from accessing a record even if its fields have fixed lengths', () => {
    const p = program(`input i = 0 in 0..1
rows = [{a:1, xs:[1,2]}]
n = len(rows[i].xs)
m = len([rows[i]])
k = len([if 1 / i then {a:1} else {a:2}])`);
    const s = createSession(p);
    expect(s.get('n')).toEqual({ kind: 'value', value: 2 });
    expect(s.get('k')).toMatchObject({ kind: 'error' });
    s.set('i', 1);
    for (const name of ['n', 'm']) expect(s.get(name)).toMatchObject({ kind: 'error' });
    expect(s.get('k')).toEqual({ kind: 'value', value: 1 });
  });

  it('folds to a constant even when the elements read inputs', () => {
    const p = program('input a = 1 in 0..9\nxs = [a, a + 1, 3]\nn = len(xs)\nr = range(0, len(xs))\nm = len(r)\nys = [{ v: 1 / a }]\nk = len(ys)');
    expect(p.diagnostics).toEqual([]);
    const value = (name: string) => { const d = p.definitions.find(x => x.name === name); return d?.kind === 'value' && d.expr.kind === 'num' ? d.expr.value : undefined; };
    expect(value('n')).toBe(3);
    expect(value('m')).toBe(4);
    // A record's fields are lazy, so making the array can't fail.
    expect(value('k')).toBe(1);
    expect(createSession(p).lengthOf('r')).toEqual({ min: 4, max: 4 });
    expect(createSession(p).compile('len(xs) * 2').constant).toBe(6);
  });

  it('does not fold when making the array can fail, so evaluation is unchanged', () => {
    const p = program('input d = 1 in 0..2\nxs = [1 / d]\nn = len(xs)');
    expect(p.definitions.find(x => x.name === 'n')!.kind === 'value' && (p.definitions.find(x => x.name === 'n') as { expr: { kind: string } }).expr.kind).toBe('call');
    const s = createSession(p);
    expect(s.get('n')).toEqual({ kind: 'value', value: 1 });
    s.set('d', 0);
    expect(s.get('n')).toMatchObject({ kind: 'error' });
  });
});

describe('index checks', () => {
  it('is an error when the index is outside every possible length', () => {
    expect(messages('flag = 1\nxs = if flag then [1] else [1, 2]\ny = xs[1]')).toEqual([['error', 'xs[1] is always outside xs: the index is 1, and xs has 1 element (indexes 0 to 0)']]);
    expect(messages('b = { rates: [1, 2, 3], n: 2 }\nz = b.rates[5]')).toEqual([['error', 'b.rates[5] is always outside b.rates: the index is 5, and b.rates has 3 elements (indexes 0 to 2)']]);
    expect(messages('input k = 4 in 3..6\nxs = [1, 2, 3]\nz = xs[k]')).toEqual([['error', 'xs[k] is always outside xs: the index is 3 to 6, and xs has 3 elements (indexes 0 to 2)']]);
    expect(messages('xs = [1, 2]\nz = xs[0.5]')).toEqual([['error', 'xs[0.5] never reads an element: an index must be a whole number']]);
  });

  it('reports a problem a call causes at the call, naming the function', () => {
    const p = program('fn at(a, i) a[i]\nv = at([1, 2], 5)\nw = at([1, 2, 3], 1)');
    expect(p.diagnostics.map(d => [d.severity, d.message, d.span.line])).toEqual([['error', 'in at(…): a[i] is always outside a: the index is 5, and a has 2 elements (indexes 0 to 1)', 2]]);
  });

  it('warns when the index can be outside for some inputs, and leaves evaluation as it was', () => {
    const p = program('input flag = 0 in 0..1\nxs = if flag then [1] else [1, 2]\ny = xs[1]');
    expect(p.diagnostics.map(d => [d.severity, d.message])).toEqual([['warning', 'xs[1] can be outside xs: the index is 1, and xs has 1 to 2 elements']]);
    const s = createSession(p);
    expect(s.get('y')).toEqual({ kind: 'value', value: 2 });
    s.set('flag', 1);
    expect(s.get('y')).toMatchObject({ kind: 'error', message: 'index 1 is outside the array: it has 1 element, indexes 0 to 0' });
    expect(messages('input i = 0 in 0..10\nxs = [1, 2, 3]\nz = xs[i]')).toEqual([['warning', 'xs[i] can be outside xs: the index is 0 to 10, and xs has 3 elements (indexes 0 to 2)']]);
    expect(messages('input n = 3 in 0..10\nxs = range(1, n)\nq = xs[0]')).toEqual([['warning', 'xs[0] can be outside xs: the index is 0, and xs has 0 to 10 elements']]);
  });

  it('says nothing when the index and the length depend on the same input', () => {
    expect(messages('input n = 3 in 1..10\nxs = range(1, n)\nw = xs[n - 1]\nk = sum(for i in range(0, len(xs) - 1) do xs[i])')).toEqual([]);
  });

  it('narrows lengths by len(xs) tests, and is silent on indexes under other guards', () => {
    const doc = 'input n = 2 in 1..3\ninput i = 0 in 0..10\nxs = range(1, n)\n';
    expect(messages(`${doc}y = if len(xs) > 2 then xs[2] else 0`)).toEqual([]);
    // A branch the test rules out is never analysed: no error for xs[5] here.
    expect(messages(`${doc}y = if len(xs) > 5 then xs[5] else 0`)).toEqual([]);
    expect(messages(`${doc}y = if len(xs) <= 1 then 0 else xs[1]`)).toEqual([]);
    expect(messages(`${doc}y = if len(xs) >= 2 and xs[1] > 0 then 1 else 0`)).toEqual([]);
    expect(messages(`${doc}y = len(xs) < 2 or xs[1] > 0`)).toEqual([]);
    expect(messages(`${doc}y = for k in range(0, 4) if k < len(xs) then xs[k]`)).toEqual([]);
    expect(messages(`${doc}y = if i < len(xs) then xs[i] else 0`)).toEqual([]);
    expect(messages(`${doc}fn at(a, k) if k < len(a) then a[k] else 0\ny = at(xs, i)`)).toEqual([]);
    // Ruled out entirely: the guarded index is always outside. The page still works for the other inputs, so it's a warning.
    expect(messages(`${doc}y = if len(xs) < 2 then xs[3] else 0`)).toEqual([['warning', 'xs[3] is always outside xs: the index is 3, and xs has 1 element (indexes 0 to 0)']]);
  });

  it('never gives an error for an index that may never run (#663)', () => {
    const doc = 'input flag = 0 in 0..1\ninput n = 2 in 0..5\ndata = range(2, 1)\nxs = [1, 2]\n';
    // `flag and 0` is 0, so the branch never runs and nothing is said.
    expect(messages(`${doc}d = if flag == 1 and len(data) > 0 then data[0] else 0`)).toEqual([]);
    expect(messages(`${doc}d = if len(data) == 0 or flag == 1 then 0 else data[0]`)).toEqual([]);
    expect(messages(`${doc}d = if flag == 1 or len(data) == 0 then 0 else data[0]`)).toEqual([]);
    // Not decided: a warning, for a condition, `??` or a loop that may have no elements.
    for (const d of ['if n >= 1 and n <= len(data) then data[n] else 0', 'if flag then xs[5] else 0', 'flag and xs[5] > 0', 'n ?? xs[5]', 'sum(for i in range(1, n) do xs[5])', 'fold s = 0 for i in range(1, n) do s + xs[5]'])
      expect(messages(`${doc}d = ${d}`).map(([severity, message]) => [severity, message!.includes('is always outside')]), d).toEqual([['warning', true]]);
    // The left side is always there, or the filter never holds.
    expect(messages(`${doc}d = min(n, 0) ?? xs[9]`).map(([severity]) => severity)).toEqual(['warning']);
    expect(messages(`${doc}input one = 1 in 1..1\nd = sum(for y in xs if one > 1 then xs[one + 3])`)).toEqual([]);
    // Reached for every input: still an error.
    for (const d of ['xs[5]', 'sum(for i in [1, 2] do xs[5])', 'if 1 then xs[5] else 0', '{ i = 5; xs[i] }'])
      expect(messages(`${doc}d = ${d}`).map(([severity]) => severity), d).toEqual(['error']);
  });

  it('gives an error for a problem in a function once a call always reaches it (#663)', () => {
    const doc = 'input flag = 0 in 0..1\ndata = range(2, 1)\nxs = [1, 2]\nfn first(z) data[0] + z\n';
    const severities = (text: string) => messages(doc + text).map(([severity]) => severity);
    expect(severities('d = if len(data) > 0 then first(1) else 0')).toEqual(['warning']);
    expect(severities('d = if flag then first(1) else 0')).toEqual(['warning']);
    expect(severities('d = first(1)')).toEqual(['error']);
    expect(severities('d = (if flag then first(1) else 0) + first(2)')).toEqual(['error']);
    expect(messages('input flag = 0 in 0..1\nxs = [1, 2]\nfn g(i) xs[i]\nfn h(z, j) (if z then g(j) else 0) + g(j)\nd = h(flag, 5)').map(([severity]) => severity)).toEqual(['error']);
    expect(severities('d = (1 and xs[5]) + first(1)')).toEqual(['error', 'error']);
  });

  it('names what the author wrote in a module, and keeps parentheses (#664)', () => {
    expect(messages('module lib {\n  base = [1, 2]\n  r = base[5]\n  export { r }\n}'))
      .toEqual([['error', 'base[5] is always outside base: the index is 5, and base has 2 elements (indexes 0 to 1)']]);
    expect(messages('module lib {\n  input k = 3\n  fn mk(a) range(1, a)\n  r = mk(k)[9]\n  export { r }\n}\nv = lib({ k: 2 }).r').map(([, message]) => message).join('\n')).not.toMatch(/[@$]|::/);
    expect(messages('input n = 1 in 1..2\nxs = [1, 2]\nv = xs[2 * (n + 4) - (n - 1)]').map(([, message]) => message)).toEqual([expect.stringContaining('xs[2 * (n + 4) - (n - 1)] is always outside xs')]);
  });

  it('counts everything it copies or reads against its budget (#662)', () => {
    const fns = Array.from({ length: 5 }, (_, i) => `fn f${i + 1}(z) ${Array(8).fill(`f${i}(z)`).join(' + ')}`);
    const doc = (before: string[], body: string) => program([...before, 'input b0 = 1 in 0..9', 'q0 = [1, 2, 3]', 'q1 = q0[b0]', `fn f0(z) ${body}`, ...fns, 'out = f5(b0)'].join('\n'));
    const list = (n: number, item: (i: number) => string, separator = ', ') => Array.from({ length: n }, (_, i) => item(i)).join(separator);
    const sums = [...Array.from({ length: 1000 }, (_, i) => `input a${i} = 1 in 0..9`), ...Array.from({ length: 50 }, (_, c) => `s${c} = ${c ? `s${c - 1} + ` : ''}${list(20, j => `a${c * 20 + j}`, ' + ')}`)];
    const docs = {
      'large dependency sets': doc(sums, 's49 + s49 + z'),
      'many block locals': doc([], `{ ${list(100, i => `l${i} = z + ${i}`, '; ')}; if z > 100 then max(${list(100, i => `l${i}`)}) else z }`),
      'a long condition': doc(['input m = 1 in 0..5'], `(if z > 100 then max(${list(3000, () => 'm*2')}) else z) and 1`),
      'many arguments': doc([], `max(z, ${list(9000, () => '1')})`),
      'many parameters': doc([`fn g(${list(900, i => `p${i}`)}) p0`], `g(${list(900, () => 'z')})`),
      'records with many fields': doc([`r = { ${list(60, i => `f${i}: ${i}`)} }`, `rr = [${list(100, () => 'r')}]`], 'rr[z].f1'),
    };
    for (const [name, p] of Object.entries(docs)) {
      const start = performance.now();
      checkLengths(p);
      // Each took 2 to 12 seconds when only the visits counted; the bound leaves room for a slow machine.
      expect(performance.now() - start, name).toBeLessThan(1500);
    }
  }, 30_000);

  it('gives array inputs no warnings: their members are the options of a checkbox group', () => {
    expect(messages('input picks = [1] in 1..9\nv = picks[0]\nw = picks[300]')).toEqual([]);
  });
});

describe('len folding never changes a result', () => {
  it('keeps the index check of a record read through its field (review P1)', () => {
    const p = program('input d = 1 in 0..2\nrows = [{ a: [d] }]\nn = len(rows[2].a)');
    expect(p.diagnostics.map(d => d.message)).toEqual(['rows[2] is always outside rows: the index is 2, and rows has 1 element (indexes 0 to 0)']);
    expect(createSession(p).get('n')).toMatchObject({ kind: 'error', message: 'index 2 is outside the array: it has 1 element, indexes 0 to 0' });
  });

  it('does not decide a condition by cancelling floating-point arithmetic (review P1)', () => {
    const s = createSession(program('input a = 0.2 in 0..1\nxs = if a + 0.1 - a == 0.1 then [a] else [a, a]\nn = len(xs)'));
    expect(s.get('n')).toEqual({ kind: 'value', value: 2 });
    // range ends related through an input are not cancelled for folding either; rows= still sees 5.
    const r = createSession(program('input n = 5 in 1..200\nxs = range(n, n + 4)\nk = len(xs)'));
    expect(r.lengthOf('xs')).toEqual({ min: 5, max: 5 });
    r.set('n', 2.5);
    expect(r.get('k')).toMatchObject({ kind: 'error', message: 'range needs whole numbers, got 2.5 and 6.5' });
  });

  it('agrees with an unfolded count on random programs and inputs', () => {
    let seed = 12345;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const pick = <T,>(xs: readonly T[]): T => xs[rand(xs.length)]!;
    const numberExpr = (depth: number): string => depth <= 0 ? pick(['a', 'd', '1', '0.1', '2'])
      : pick([() => 'a + 0.1 - a', () => '1 / d', () => `${numberExpr(depth - 1)} * 2`, () => `len(${arrayExpr(depth - 1)})`, () => numberExpr(0), () => `${numberExpr(depth - 1)} + ${numberExpr(depth - 1)}`])();
    const arrayExpr = (depth: number): string => depth <= 0 ? pick(['[a, 1]', '[d]', 'range(0, a)', 'range(1, 3)', '[]', 'pair(d)'])
      : pick([
        () => `[${numberExpr(depth - 1)}, ${numberExpr(depth - 1)}]`,
        () => `for x in ${arrayExpr(depth - 1)} do x + ${numberExpr(depth - 1)}`,
        () => `for x in ${arrayExpr(depth - 1)} if x > ${numberExpr(depth - 1)} then x`,
        () => `if ${numberExpr(depth - 1)} > 1 then ${arrayExpr(depth - 1)} else ${arrayExpr(depth - 1)}`,
        () => `if a + 0.1 - a == 0.1 then [a] else [a, a]`,
        () => `[{ v: ${arrayExpr(depth - 1)} }, { v: ${arrayExpr(depth - 1)} }][${pick(['0', '1', '2', 'a'])}].v`,
        () => `{ t = ${arrayExpr(depth - 1)}; t }`,
        () => `pair(${numberExpr(depth - 1)})`,
        () => `range(0, len(${arrayExpr(depth - 1)}))`,
      ])();
    let checked = 0;
    for (let n = 0; n < 300; n++) {
      const xs = arrayExpr(2 + rand(2));
      const p = program(`input a = 1 in 0..3\ninput d = 1 in 0..2\nfn pair(x) [x, x + 1]\nxs = ${xs}\nn = len(xs)\nm = sum(for z in xs do 1)`);
      if (p.diagnostics.some(d => d.severity === 'error' && !/outside|whole number/.test(d.message))) continue;
      const s = createSession(p);
      for (const [a, d] of [[1, 1], [0, 0], [3, 2], [0.5, 0.2], [2.5, 1], [0.2, 0]] as const) {
        s.set('a', a);
        s.set('d', d);
        const folded = s.get('n'), counted = s.get('m');
        expect(folded?.kind, `${xs} at a=${a}, d=${d}`).toBe(counted?.kind);
        if (folded?.kind === 'value' && counted?.kind === 'value') expect(folded.value, `${xs} at a=${a}, d=${d}`).toBe(counted.value);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(600);
  });
});

describe('open items', () => {
  it('warns about xs[len(xs) - 1] when xs can be empty', () => {
    expect(messages('input n = 3 in 0..5\nxs = range(1, n)\nv = xs[len(xs) - 1]')).toEqual([['warning', 'xs[len(xs) - 1] can be outside xs: xs has 0 to 5 elements, so the index is -1 when xs is empty']]);
    expect(messages('input n = 3 in 0..5\nxs = range(1, n)\nv = if len(xs) > 0 then xs[len(xs) - 1] else 0')).toEqual([]);
    expect(messages('input n = 3 in 1..5\nxs = range(1, n)\nv = xs[len(xs) - 1]')).toEqual([]);
  });
});

describe('mean, min and max of an array that can be empty (#547)', () => {
  const DOC = 'input n = 3 in 0..5\ninput k = 0 in 0..2\ninput flag = 0 in 0..1\nxs = range(1, n)\n';
  const canBe = (name: string, fn = 'mean') => `${name} can be empty; ${fn} needs at least one element (guard it: if len(${name}) == 0 then none else ${fn}(${name}))`;
  const UNNAMED = 'the array can be empty; mean needs at least one element (name it and test its len first)';
  const found = (source: string) => program(DOC + source).diagnostics.map(d => [d.severity, d.message]);
  const warned = (message: string) => [['warning', message]];

  it('warns at the call, and leaves evaluation as it was', () => {
    const p = program(`${DOC}m = 1 + mean(xs)`);
    expect(p.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', name: 'm', message: canBe('xs') })]);
    const { line, column, start, end } = p.diagnostics[0]!.span!;
    expect([line, column, (`${DOC}m = 1 + mean(xs)`).slice(start, end)]).toEqual([5, 9, 'mean(xs)']);
    const s = createSession(p);
    expect(s.get('m')).toEqual({ kind: 'value', value: 3 });
    s.set('n', 0);
    // The run-time error is at the same place.
    expect(s.get('m')).toMatchObject({ kind: 'error', message: 'mean of an empty array', span: { start, end } });
  });

  it('warns for each of the three, once for each place', () => {
    expect(messages('input a = 1 in 0..5\nstarts = range(a, 3)\nm = mean(starts) + min(starts) + max(starts)'))
      .toEqual(['mean', 'min', 'max'].map(fn => ['warning', canBe('starts', fn)]));
    expect(found('m = mean(xs)\nk2 = m + 1\nk3 = m + k2')).toEqual(warned(canBe('xs')));
    expect(found('r = { avg: mean(xs), n: 2 }\ny = r.avg')).toEqual(warned(canBe('xs')));
  });

  it('names the array, or says how to when it has no name', () => {
    expect(found('m = mean(range(1, n))')).toEqual(warned(UNNAMED));
    expect(found('m = mean(for x in xs do x * 2)')).toEqual(warned(UNNAMED));
    expect(found('m = { ys = xs; mean(ys) }')).toEqual(warned(canBe('ys')));
    // The fix it shows works.
    expect(found('m = if len(xs) == 0 then none else mean(xs)')).toEqual([]);
  });

  it('is a warning too when the array is always empty, since the rest of the page works', () => {
    expect(found('m = mean(range(2, 1))')).toEqual(warned('the array is always empty; mean needs at least one element'));
    expect(found('ys = range(5, 4)\nm = max(ys)')).toEqual(warned('ys is always empty; max needs at least one element'));
  });

  it.each([
    'data = range(2, 1)\nm = if flag == 1 and len(data) > 0 then mean(data) else 0',
    'ys = range(2, 1)\nm = if len(xs) == 0 or len(ys) == 0 then 0 else mean(xs) - mean(ys)',
    'fn both(a, b) { ok = len(a) > 0 and len(b) > 0; if ok then mean(a) - mean(b) else 0 }\nm = both(xs, range(2, 1))',
    'm = if flag == 1 and n > 5 then mean(range(6, n)) else 0',
    'fn f(a, j) if j >= 1 and j <= len(a) then mean(a) else 0\nm = f(range(2, 1), n)',
    'm = for i in range(1, 12) if i > 12 then mean(range(13, i))',
    'm = n ?? mean(range(2, 1))',
  ])('says nothing for a program that never fails: %s', source => {
    const p = program(DOC + source);
    expect(p.diagnostics).toEqual([]);
    const s = createSession(p);
    for (const flag of [0, 1]) for (let n = 0; n <= 5; n++) {
      s.set('flag', flag);
      s.set('n', n);
      expect(s.get('m')?.kind).not.toBe('error');
    }
  });

  it.each([
    'm = for x in xs do x / max(xs)',
    'm = sum(for x in xs do (x - mean(xs)) ^ 2)',
    'm = fold s = 0 for x in xs do s + x - mean(xs)',
    'm = scan s = 0 for x in xs do s + x - mean(xs)',
    'm = for i in range(0, len(xs) - 1) do xs[i] - mean(xs)',
    'fn dev(a) for x in a do x - mean(a)\nm = dev(xs)',
  ])('says nothing in the body of a loop, which does not run for an empty array: %s', source => {
    expect(found(source)).toEqual([]);
  });

  it.each([
    'groups = [[1], range(2, 1)]\na = mean(groups[0])\nfn f(q) mean(groups[q])\nm = a + f(0)',
    'from = [1, 10, 12]\nto = [5, 20, 30]\nyears = range(from[k], to[k])\nm = mean(years)',
    'months = [0, 12, 24, 36]\nm = mean(range(1, months[k + 1]))',
    'plans = [{ from: 1, to: 5 }, { from: 10, to: 20 }, { from: 3, to: 4 }]\np = plans[k]\nm = mean(range(p.from, p.to)) + mean(range(plans[k].from, plans[k].to))',
    'groups = [[1, 2], [3], range(2, 1)]\nys = if flag then groups[0] else groups[1]\nm = mean(ys) + mean(range(1, len(groups[flag])))',
  ])('says nothing for a length read from an element, since which one is not followed: %s', source => {
    expect(found(source)).toEqual([]);
  });

  it('says nothing in a function that is only called under a guard or in a loop', () => {
    expect(found('fn dev(x) x - mean(xs)\nm = for x in xs do dev(x)')).toEqual([]);
    expect(found('fn avg(q) q * mean(xs)\nm = if len(xs) > 0 then avg(1) else 0')).toEqual([]);
  });

  it('keeps the index problems when functions only take a mean', () => {
    const fns = Array.from({ length: 18 }, (_, i) => `fn f${i + 1}(z) f${i}(z) + f${i}(z)`).join('\n');
    expect(found(`qs = [1, 2]\nw = qs[n]\nv = qs[9]\nfn f0(z) z + max(xs)\n${fns}`).map(([severity]) => severity)).toEqual(['warning', 'error']);
  });

  it('shows a fix only for an array with a name, and no internal name', () => {
    expect(found('fn mk(j) range(1, j)\nm = mean(mk(2 * (n - 1)))').map(([, message]) => message)).toEqual([expect.stringContaining('(name it and test its len first)')]);
    const module = (r: string) => messages(`module lib {\n  base = range(3, 1)\n  fn rev(a) for x in a do -x\n  r = ${r}\n  export { r }\n}`);
    expect(module('min(base)')).toEqual(warned('base is always empty; min needs at least one element'));
    expect(module('min(rev(base))')).toEqual(warned('rev(base) is always empty; min needs at least one element'));
  });

  it('says nothing when the array has an element for every input', () => {
    expect(messages('input n = 3 in 1..5\nxs = range(1, n)\nm = mean(xs) + min(xs) + max(xs)')).toEqual([]);
    expect(found('ys = [n, k]\nm = mean(ys) + max(range(0, n)) + min(range(1, max(1, n)))')).toEqual([]);
  });

  it('says nothing for sum and len, two numbers, or a document function of the name', () => {
    expect(found('m = sum(xs) + len(xs) + sum(range(2, 1))')).toEqual([]);
    expect(found('m = min(n, k) + max(n, 0) + max(n)')).toEqual([]);
    expect(found('fn mean(q) sum(q)\nm = mean(xs)')).toEqual([]);
  });

  it.each([
    ['len == 0', 'm = if len(xs) == 0 then 0 else mean(xs)'],
    ['len > 0', 'm = if len(xs) > 0 then mean(xs) else 0'],
    ['0 < len', 'm = if 0 < len(xs) then mean(xs) else 0'],
    ['the input that decides the length', 'm = if n > 0 then max(xs) else 0'],
    ['a named test', 'none0 = len(xs) == 0\nm = if not none0 then min(xs) else 0'],
    ['and', 'm = len(xs) > 0 and mean(xs) > 2'],
    ['or', 'm = len(xs) == 0 or mean(xs) > 2'],
    ['a comparison with []', 'm = if xs != [] then mean(xs) else 0'],
    ['a sum by name, which the analysis cannot follow', 'total = sum(xs)\nm = if total > 0 then max(xs) else 0'],
    ['a count read from a table', 'sizes = [0, 3, 5]\nc = sizes[k]\nys = range(1, c)\nm = if c > 0 then mean(ys) else 0'],
    ['a count read from a table of records', 'rows = [{ c: 0 }, { c: 3 }, { c: 5 }]\nr = { a = rows[k]; c = a.c; ys = range(1, c); if c > 0 then mean(ys) else 0 }'],
    ['a loop element', 'm = for s in [0, 3] do { ys = range(1, s); if s > 0 then mean(ys) else 0 }'],
    ['a for filter', 'm = for s in range(0, 3) if s > 0 then mean(range(1, s))'],
    ['a guard in a function', 'fn avg(a) if len(a) == 0 then none else mean(a)\nm = avg(xs)\nz = avg([])'],
    ['a guard around a call', 'fn avg(a) mean(a)\nm = if len(xs) > 0 then avg(xs) else 0'],
    ['a count passed with the array', 'fn top(a, total) if total > 0 then max(a) else 0\nm = top([], sum([]))'],
  ])('says nothing under a guard: %s', (_name, source) => {
    expect(found(source)).toEqual([]);
  });

  it('says nothing under any condition, which can be a guard in a way that is not followed', () => {
    expect(found('m = if flag then mean(xs) else 0')).toEqual([]);
  });

  it('is not guarded by ??, since the mean is an error and not missing', () => {
    expect(found('m = mean(xs) ?? 0')).toEqual(warned(canBe('xs')));
  });

  it('says nothing where a length is not reached for certain, as for an index', () => {
    expect(found('m = mean(for x in xs if x > 1 then x)')).toEqual([]);
    expect(messages('input picks = [1] in 1..9\nm = mean(picks)')).toEqual([]);
    expect(messages('input ys = [1] in array[..5] of 1..9\nm = mean(ys)')).toEqual([]);
    expect(messages('input q = 3\nm = mean(range(1, q))')).toEqual([]);
  });

  it('reports a problem a call causes at the outermost call, naming the function, and one in the body once', () => {
    const p = program(`${DOC}fn avg(a) mean(a)\nfn more(b) avg(b) + 1\nm = more(xs)\nok = more([1, 2])`);
    expect(p.diagnostics.map(d => [d.message, d.span.line, d.span.column])).toEqual([[`in avg(…): ${canBe('a')}`, 7, 5]]);
    const q = program(`${DOC}fn times(q) q * mean(xs)\nm = times(1)\nk2 = times(2)`);
    expect(q.diagnostics.map(d => [d.message, d.span.line, d.span.column])).toEqual([[`in times(…): ${canBe('xs')}`, 6, 5], [`in times(…): ${canBe('xs')}`, 7, 6]]);
  });

  it('keeps an assertion on its own error', () => {
    expect(messages('assert mean([]) > 0')).toEqual([['error', 'assertion failed: mean of an empty array']]);
  });

  it('stays within the analysis budget', () => {
    // 2^18 calls of the innermost function: past the budget nothing more is known, and nothing is said.
    const fns = Array.from({ length: 18 }, (_, i) => `fn f${i + 1}(a) f${i}(a) + f${i}(a)`).join('\n');
    expect(found(`fn f0(a) mean(a)\n${fns}\nm = f18(xs)`).length).toBeLessThanOrEqual(1);
  });
});
