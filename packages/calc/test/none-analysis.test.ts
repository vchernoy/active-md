/* Where a number can be missing (#547): the analysis in src/missing.ts, its messages, positions and bounds. */
import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error')
  .map(d => `${d.span.line}:${d.span.column} [${text.slice(d.span.start, d.span.end)}] ${d.message}`);
const optional = (text: string) => [...program(text).optional ?? []];
/** The end of a message about a name. */
const use = (name: string) => `; use ${name} ?? 0, or test isNone(${name}) first`;
/** `x` can be missing, `n` can't. */
const X = 'input n = 1 in 0..9\nx = if n then n else none\n';
/** The one error of line 3, without its line number. */
function decision(line: string): string {
  const found = errors(X + line);
  expect(found, line).toHaveLength(1);
  return found[0]!.replace(/^3:/, '');
}

describe('decisions on a number that can be missing', () => {
  it('are errors at that number', () => {
    expect(decision('y = if x then 1 else 2')).toBe(`8 [x] "x" can be missing, and a condition needs a number${use('x')}`);
    expect(decision('y = if(n, 1, x, 2, 3)')).toBe(`14 [x] "x" can be missing, and a condition needs a number${use('x')}`);
    expect(decision('y = not x')).toBe(`9 [x] "x" can be missing, and "not" needs a number${use('x')}`);
    expect(decision('y = n and x')).toBe(`11 [x] "x" can be missing, and "and" needs a number${use('x')}`);
    expect(decision('y = x or n')).toBe(`5 [x] "x" can be missing, and "or" needs a number${use('x')}`);
    for (const op of ['==', '!=', '<', '<=', '>', '>='])
      expect(decision(`y = x ${op} 3`)).toBe(`5 [x] "x" can be missing, and "${op}" can't compare a missing number${use('x')}`);
    expect(decision('y = x in [1, 2]')).toBe(`5 [x] "x" can be missing, and "in" can't compare a missing number${use('x')}`);
    expect(decision('y = 1 in [1, x]')).toBe(`10 [[1, x]] an element can be missing because "x" can be missing, and "in" can't compare a missing number; give it a value with ??, or name it and test isNone(name) first`);
    expect(decision('y = [1, 2][x]')).toBe(`12 [x] "x" can be missing, and an index needs a number${use('x')}`);
    expect(decision('y = range(1, x)')).toBe(`14 [x] "x" can be missing, and range needs numbers${use('x')}`);
    expect(decision('y = for i in [1, 2] if x do i')).toBe(`24 [x] "x" can be missing, and a condition needs a number${use('x')}`);
    expect(decision('assert x > 1')).toBe(`8 [x] "x" can be missing, and ">" can't compare a missing number${use('x')}`);
    expect(decision('assert x')).toBe(`8 [x] "x" can be missing, and an assertion needs a number${use('x')}`);
  });

  it('point to isNone for a comparison with none itself', () => {
    expect(decision('y = x == none')).toBe(`5 [x == none] none can't be compared; use isNone(x) to test whether x is missing`);
    expect(decision('y = none != x')).toBe(`5 [none != x] none can't be compared; use not isNone(x) to test whether x is missing`);
    expect(decision('y = n > none')).toBe(`5 [n > none] none can't be compared; use isNone(n) to test whether n is missing`);
    expect(decision('y = (x + 1) == none')).toBe(`6 [x + 1) == none] none can't be compared; use isNone(…) to test whether a number is missing`);
    expect(decision('y = if none then 1 else 2')).toBe('8 [none] none is a missing number, and a condition needs a number');
    expect(decision('y = "a" == none')).toBe(`12 [none] none stands for a missing number, so it can't take the place of a string`);
  });

  it('suggest a filter for a reduction of an array that can hold one', () => {
    for (const fn of ['sum', 'mean', 'min', 'max']) {
      expect(errors(`${X}xs = [1, x]\ny = ${fn}(xs)`)).toEqual([`4:${6 + fn.length} [xs] an element of "xs" can be missing, and ${fn} needs numbers; leave the missing ones out first, such as ${fn}(for x in xs if not isNone(x) then x)`]);
      // The suggestion works as written.
      expect(errors(`${X}xs = [1, x]\ny = ${fn}(for x in xs if not isNone(x) then x)\nz = ${fn}(for x in xs do x ?? 0)`)).toEqual([]);
    }
    expect(decision('y = sum([1, x])')).toBe('9 [[1, x]] an element of this array can be missing, and sum needs numbers; leave the missing ones out first, such as sum(for x in … if not isNone(x) then x)');
    expect(errors(`${X}y = len([1, x])`)).toEqual([]);
  });

  it('refuse equality and membership of records and arrays that can hold one', () => {
    expect(errors(`${X}r = { a: 1, b: { c: x } }\ny = r == { a: 1, b: { c: 2 } }`)).toEqual([`4:5 [r] "r.b.c" can be missing, and "==" can't compare a missing number${use('r.b.c')}`]);
    expect(errors(`${X}xs = [1, x]\ny = xs != [1, 2]`)).toEqual([`4:5 [xs] "xs[…]" can be missing, and "!=" can't compare a missing number; give it a value with ??, or name it and test isNone(name) first`]);
    expect(errors(`${X}rows = [{ a: x }]\ny = { a: 1 } in rows`)).toEqual([`4:17 [rows] "rows[…].a" can be missing, and "in" can't compare a missing number; give it a value with ??, or name it and test isNone(name) first`]);
    // Replacing the field that can be missing makes the record comparable.
    expect(errors(`${X}r = { a: 1, b: x }\ny = (r with { b: 2 }) == { a: 1, b: 2 }`)).toEqual([]);
  });

  it('name the cause, through other names and through arithmetic', () => {
    expect(errors(`${X}total = x + 1\nshare = total / 2\ny = share > 1`)).toEqual([`5:5 [share] "share" can be missing because "x" can be missing, and ">" can't compare a missing number${use('share')}`]);
    expect(decision('y = round(n * x) > 1')).toBe(`5 [round(n * x)] this number can be missing because "x" can be missing, and ">" can't compare a missing number; give it a value with ??, or name it and test isNone(name) first`);
    expect(errors(`${X}fn f(q) { a: q, b: 1 }\ny = f(x).a > 1`)).toEqual([`4:5 [f(x).a] the field "a" can be missing, and ">" can't compare a missing number; give it a value with ??, or name it and test isNone(name) first`]);
  });

  it('say it once for a record or destructuring that repeats the expression', () => {
    expect(errors(`${X}{ a, b } = { a: x > 1, b: 2 }`)).toHaveLength(1);
    expect(errors(`${X}r = if x > 1 then { a: 1, b: 2 } else { a: 3, b: 4 }`)).toHaveLength(1);
  });

  it('keep the definition: its value is an error only while the number is missing', () => {
    const s = createSession(program(`${X}y = x > 0`));
    expect(s.get('y')).toEqual({ kind: 'value', value: 1 });
    s.set('n', 0);
    expect(s.get('y')).toMatchObject({ kind: 'error', message: 'this number is missing' });
    expect(createSession(program(`${X}y = [x, 1] == [1, 1]`)).set('n', 0)).toBeUndefined();
  });
});

describe('inputs always have a value', () => {
  it('in defaults, ranges and domains', () => {
    expect(errors('input a = none')).toEqual(['1:11 [none] none is a missing number, and an input always has a value']);
    expect(errors('x = if 1 then 5 else none\ninput a = x')).toEqual([`2:11 [x] "x" can be missing, and an input always has a value${use('x')}`]);
    expect(errors('x = none\ninput a = [1, x]')).toEqual([`2:15 [x] "x" can be missing, and an input always has a value${use('x')}`]);
    expect(errors('x = none\ninput a = { p: 1, q: x }')).toEqual([`2:22 [x] "x" can be missing, and an input always has a value${use('x')}`]);
    expect(errors('x = none\ninput a = 1 in 0..x')).toEqual([`2:19 [x] "x" can be missing, and a range needs numbers${use('x')}`]);
    expect(errors('x = none\ninput a = 1 in [1, x]')[0]).toContain('2:16 [[1, x]] an element can be missing because "x" can be missing, and a domain lists numbers');
    // A missing number that is handled is a constant like any other.
    expect(errors('x = none\ninput a = x ?? 5 in 0..(x ?? 9)\ninput b = 2 in [x ?? 2, 3]\nassert isNone(x)')).toEqual([]);
  });

  it('in the defaults, bindings and calls of a module', () => {
    expect(errors('module m {\n  input p = none\n  q = p\n  export { q }\n}')).toEqual([`2:13 [none] an input always has a value, so a module default can't be none`]);
    const m = 'module m {\n  input p = 1\n  q = p * 2\n  export { q }\n}\nx = none\n';
    // The result stays missing, so what reads it is still told, once each.
    const program = parse([{ id: 'b', text: `${m}y = m({ p: x }).q` }]);
    expect(program.diagnostics).toHaveLength(1);
    expect(program.optional?.has('y')).toBe(true);
    expect(errors(`${m}module k = m with { p: x }`)).toEqual([`7:24 [x] "x" can be missing, and the input "p" of k needs a value${use('x')}`]);
    expect(errors(`${m}y = m({ p: x }).q`)).toEqual([`7:12 [x] "x" can be missing, and the input "p" of m needs a value${use('x')}`]);
    expect(errors(`${m}o = { p: x }\ny = m(o).q`)).toEqual(['8:7 [o] the field "p" can be missing, and the input "p" of m needs a value; give it a value with ??, or name it and test isNone(name) first']);
    expect(errors(`${m}y = m({ p: x ?? 3 }).q`)).toEqual([]);
  });

  it('while a module can give a missing number', () => {
    const text = 'module m {\n  input p = 1\n  q = if p > 1 then none else p\n  fn f(z) z > p\n  export { q, f }\n}\ninput a = 1\nmodule k = m with { p: a }\ny = k().q';
    expect(errors(text)).toEqual([]);
    expect(optional(text)).toEqual(['k.q', 'y']);
    expect(errors(`${text}\nz = y > 1\nw = k.f(y)`)).toEqual([
      `10:5 [y] "y" can be missing, and ">" can't compare a missing number${use('y')}`,
      `11:5 [k.f(y)] in k.f(…): "z" can be missing, and ">" can't compare a missing number${use('z')}`,
    ]);
  });
});

describe('a test of isNone', () => {
  it.each([
    ['the else branch', 'y = if isNone(x) then 0 else x > 1'],
    ['the then branch of not', 'y = if not isNone(x) then x > 1 else 0'],
    ['double negation', 'y = if not not isNone(x) then 0 else x > 1'],
    ['and, in the branch and to its right', 'y = if not isNone(x) and x > 1 then x > 2 else 0'],
    ['or, in the else branch and to its right', 'y = if isNone(x) or x > 1 then 0 else x > 2'],
    ['a later branch', 'y = if(n > 5, 1, isNone(x), 2, x > 1, 3, 4)'],
    ['an else-if chain', 'y = if n > 5 then 1 else if isNone(x) then 2 else if x > 1 then 3 else x + 1 > 2'],
    ['a call-form if', 'y = if(isNone(x), 0, x > 1)'],
    ['a local', 'y = { t = x + 1; if isNone(t) then 0 else t > 1 }'],
    ['a parameter', 'fn f(p) if isNone(p) then 0 else p > 1\ny = f(x)'],
    ['a loop element', 'y = for v in [x, 1] if not isNone(v) then v > 1'],
    ['the older filter', 'y = for v in [x, 1] if not isNone(v) do v > 1'],
    ['a fold state', 'y = fold s = x for v in [1, 2] do if isNone(s) then v else if s > v then s else v'],
    ['a field of a record', 'r = { a: { b: x }, c: 1 }\ny = if isNone(r.a.b) then 0 else r.a.b > 1'],
    ['a field of a local record', 'y = { r = { b: x }; if isNone(r.b) then 0 else r.b > 1 }'],
    ['a field of a loop element', 'y = for r in [{ b: x }] if not isNone(r.b) then r.b > 1'],
    ['a field of a parameter', 'fn f(r) if isNone(r.a.b) then 0 else r.a.b > 1\ny = f({ a: { b: x } })'],
    ['a field of an open parameter compared whole', 'fn f(r) if isNone(r.b) then 0 else r == r\ny = f({ b: x })'],
  ])('makes the number present in %s', (_name, line) => { expect(errors(X + line)).toEqual([]); });

  it.each([
    ['the wrong branch', 'y = if isNone(x) then x > 1 else 0', '3:23 [x]'],
    ['after or', 'y = if not isNone(x) or n then x > 1 else 0', '3:32 [x]'],
    ['after a failed and', 'y = if isNone(x) and n then 0 else x > 1', '3:36 [x]'],
    ['another name', 'z = x\ny = if isNone(x) then 0 else z > 1', '4:30 [z]'],
    ['a name that hides the tested one', 'y = if isNone(x) then 0 else { x = none; x > 1 }', '3:42 [x]'],
    ['another field', 'r = { a: x, b: x }\ny = if isNone(r.a) then 0 else r.b > 1', '4:32 [r.b]'],
    ['a value computed before the test', 'y = { t = x + 1; if isNone(x) then 0 else t > 1 }', '3:43 [t]'],
    ['the document of another function', "isNone2 = 1\nfn f(p) p > x\ny = if isNone(x) then 0 else f(1)", '4:13 [x]'],
  ])('does not in %s', (_name, line, at) => { expect(errors(X + line)).toHaveLength(1); expect(errors(X + line)[0]).toContain(at); });

  it('of a document function named isNone says nothing', () => {
    expect(errors(`${X}fn isNone(x) 0\ny = if isNone(x) then 0 else x > 1`)).toHaveLength(1);
  });
});

describe('functions', () => {
  it('report what an argument causes at the call, naming the function', () => {
    expect(errors(`${X}fn big(v) v > 10\na = big(3)\ny = big(x)`)).toEqual([`5:5 [big(x)] in big(…): "v" can be missing, and ">" can't compare a missing number${use('v')}`]);
    expect(errors(`${X}fn big(v) v > 10\nfn huge(v) big(v * 2)\ny = 1 + huge(x)`)).toEqual([`5:9 [huge(x)] in huge(…), through big(…): "v" can be missing, and ">" can't compare a missing number${use('v')}`]);
    expect(errors(`${X}fn total(xs) sum(xs)\ny = total([x])`)[0]).toContain('4:5 [total([x])] in total(…): an element of "xs" can be missing, and sum needs numbers');
  });

  it('report their own problems in the body, once, called or not', () => {
    const own = `3:9 [x] "x" can be missing, and ">" can't compare a missing number${use('x')}`;
    expect(errors(`${X}fn f(v) x > v`)).toEqual([own]);
    expect(errors(`${X}fn f(v) x > v\ny = f(1) + f(n)`)).toEqual([own]);
    expect(errors(`${X}fn f(v) x > v\nfn g(v) f(v)\ny = g(1)`)).toEqual([own]);
  });

  it('are followed for each combination of arguments', () => {
    const text = `${X}fn pick(a, b) if isNone(a) then b else a
fn both(a, b) { p: a, q: b }
r = both(x, 1)
a = pick(x, 1)
b = pick(1, 2)
c = pick(x, x)
d = both(1, x).p`;
    expect(errors(text)).toEqual([]);
    // `a` is present because `pick(x, 1)` tests its first argument; no condition is ever decided.
    expect(optional(text)).toEqual(['x', 'r.p', 'c']);
  });

  it('take and return arrays and records that hold a missing number', () => {
    const text = `${X}fn clean(xs) for v in xs if not isNone(v) then v
fn pass(r) r
fn fix(r) r with { a: r.a ?? 0 }
ok = mean(clean([x, 1]))
s = pass({ a: x, b: 1 })
t = fix(s)
u = t.a > s.b`;
    expect(errors(text)).toEqual([]);
    expect(optional(text)).toEqual(['x', 's.a']);
  });
});

describe('loops', () => {
  it('find a state that becomes missing after some steps', () => {
    // b is missing after the first step, a only after the second.
    const text = 'r = fold s = { a: 1, b: 1, c: 1 } for i in [1, 2, 3] do { a: s.b, b: s.c, c: none }\ny = r.a > 1';
    expect(errors(text)).toEqual([`2:5 [r.a] "r.a" can be missing, and ">" can't compare a missing number${use('r.a')}`]);
    expect(errors('y = fold s = 1 for i in [1, 2] do if s > 1 then none else s')).toHaveLength(1);
    expect(errors('y = fold s = 1 for i in [1, 2] do if (s ?? 0) > 1 then none else s')).toEqual([]);
  });

  it('tell a fold, which can give its initial value, from a scan', () => {
    expect(optional('a = fold s = none for i in [1, 2] do (s ?? 0) + i\nb = scan s = none for i in [1, 2] do (s ?? 0) + i')).toEqual(['a']);
  });

  it('follow nested arrays', () => {
    expect(optional(`${X}m = [[1, x], [2]]\nrow = m[0]\nflat = for r in m do sum(for v in r if not isNone(v) then v)`)).toEqual(['x', 'm', 'row']);
  });
});

describe('the answer does not depend on simplification', () => {
  it('for a condition that is always true or false, or a value never read', () => {
    expect(optional('x = if 1 then 5 else none\ny = if 0 then none else 5\nz = 0 * none')).toEqual(['x', 'y', 'z']);
    expect(errors('x = if 1 then 5 else none\ny = x > 1')).toHaveLength(1);
    const s = createSession(program('x = if 1 then 5 else none'));
    expect(s.get('x')).toEqual({ kind: 'value', value: 5 });
    expect(s.compile('x').diagnostics).toHaveLength(1);
  });

  it('and is the same for a program a host has copied', () => {
    const p = program(`${X}r = { a: x }\nxs = for v in [1, x] do v\nfn f(q) q > 1`);
    const copy = { ...p };
    for (const e of ['x', 'r.a', 'xs[0]', 'f(x)', 'f(n)', 'x ?? 1'])
      expect(createSession(copy).compile(e).diagnostics, e).toEqual(createSession(p).compile(e).diagnostics);
  });

  it('is empty without none, and absent when the text has none', () => {
    expect(program('x = 1 ?? 2').optional).toBeUndefined();
    expect(optional('// none here\nx = 1')).toEqual([]);
  });
});

describe('hostile documents', () => {
  const names = (k: number) => Array.from({ length: k }, (_, i) => `p${i}`);
  const quick = (text: string) => { const start = performance.now(); const p = program(text); createSession(p); expect(performance.now() - start).toBeLessThan(2000); return p; };

  it('stop at a limit, with one error, when calls multiply', () => {
    const ps = names(12);
    let text = `x = none\nfn f0(${ps}) ${ps.join(' + ')}\n`;
    for (let i = 1; i < 40; i++) {
      const calls = Array.from({ length: 6 }, (_, j) => `f${i - 1}(${ps.map((_v, m) => (m === (j * 5 + i) % 12 ? '1' : ps[(m + j) % 12]))})`);
      text += `fn f${i}(${ps}) ${calls.join(' + ')}\n`;
    }
    const p = quick(`${text}y = f39(${ps.map((_, i) => (i % 2 ? 'x' : '1'))})\nz = y > 1\nw = x > 1`);
    expect(p.diagnostics.map(d => d.message)).toEqual(["calc can't tell where a number can be missing: the check needs more than 500000 steps; use fewer nested loops, and fewer function arguments that can be missing"]);
    // What the analysis has not reached is never taken for present.
    const s = createSession(p);
    for (const e of ['y', 'z', 'w + 1']) expect(s.compile(e).diagnostics[0]?.message, e).toContain("calc can't tell whether");
    expect(s.compile('y ?? 1').diagnostics).toEqual([]);
  });

  it('stay quick for long chains, deep nesting and rotating states', () => {
    let chain = 'x = none\na0 = x\n';
    for (let i = 1; i < 1900; i++) chain += `a${i} = a${i - 1} + 1\n`;
    expect(quick(`${chain}b = a1899 > 1`).diagnostics.map(d => d.message)).toEqual([`"a1899" can be missing because "x" can be missing, and ">" can't compare a missing number${use('a1899')}`]);
    expect(quick(`x = none\ny = ${'('.repeat(190)}x${' ?? 1)'.repeat(190)}`).diagnostics).toEqual([]);
    expect(quick(`x = none\ny = ${'x ?? '.repeat(150)}1`).diagnostics).toEqual([]);
    expect(quick(`x = none\ny = ${'x ?? '.repeat(9000)}1`).diagnostics.map(d => d.message)).toEqual(['expression is nested too deeply']);
    const fields = names(30);
    const rotate = (d: number): string => (d ? `fold s${d} = s${d + 1} for e${d} in [1, 2] do ${rotate(d - 1)}` : `{ ${fields.map((f, i) => `${f}: s1.${fields[(i + 1) % 30]}`)} }`);
    const p = quick(`r = fold s9 = { ${fields.map((f, i) => `${f}: ${i ? 1 : 'none'}`)} } for e9 in [1, 2] do ${rotate(8)}`);
    expect(p.optional?.size).toBe(30);
    let calls = 'x = none\nfn g0(a) a + 1\n';
    for (let i = 1; i < 240; i++) calls += `fn g${i}(a) g${i - 1}(a) + 1\n`;
    expect(quick(`${calls}y = g239(x)`).optional).toEqual(new Set(['x', 'y']));
  });
});
