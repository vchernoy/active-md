import { describe, expect, it } from 'vitest';
import { createSession, parse, type RowsSpec } from '../src/index.js';

/** A document whose `b` has an error, and the messages after the one of `b`. `c` is a condition that isn't known. */
const document = (...lines: string[]) => parse([{ id: 'c', text: ['input n = 2', 'b = w', ...lines].join('\n') }]);
function messages(...lines: string[]): string[] {
  const all = document(...lines).diagnostics.map(d => `${d.span.line}: ${d.message}`);
  expect(all).toContain('2: unknown name "w"');
  return all.filter(message => message !== '2: unknown name "w"');
}

describe('a value whose type is partly unknown, because it reads a name with an error (#931)', () => {
  it.each([
    ['a fold', 'v = fold x = { c: b } for y in [1, 2] do { c: { a: 1 } }'],
    ['a fold that nests its state', 'v = fold x = { c: b } for y in [1, 2] do { c: { a: 1, d: x } }'],
    ['a scan', 'v = scan x = { c: "s" } for y in [1, 2] do { c: b }'],
    ['a field deep inside', 'v = fold x = { c: { d: [{ e: b }] } } for y in [1] do { c: { d: [{ e: "s" }] } }'],
    ['an array', 'v = [{ c: b }, { c: "s" }]'],
    ['an array of arrays', 'v = [[{ c: b }], [{ c: "s" }], [{ c: b }], [{ c: "t" }]]'],
    ['if with records', 'v = if n > 1 then { c: b } else { c: "s" }'],
    ['if with arrays', 'v = if n > 1 then [{ c: b }] else if n > 2 then [] else [{ c: "s" }]'],
    ['with', 'v = { c: b, d: 1 } with { c: "s" }'],
    ['with, when the new value is broken', 'v = { c: "s", d: 1 } with { c: b }'],
    ['with, for a record in a field', 'v = { c: { e: b }, d: 1 } with { c: { e: "s" } }'],
    ['a comparison of records', 'v = { c: b } == { c: "s" }'],
    ['a comparison of arrays', 'v = [{ c: b }] == [{ c: "s" }]'],
    ['in', 'v = { c: "s" } in [{ c: b }]'],
    ['what reads it', 'v = [{ c: b }, { c: "s" }]', 'u = v[0].c', 't = { d: v[1] } with { d: { c: "t" } }', 'f = v'],
  ])('fits any other: %s', (_what, ...lines) => {
    expect(messages(...lines)).toEqual([]);
  });

  it.each([
    ['a fold', 'v = fold x = [b] for y in [1, 2] do ["s"]'],
    ['an array', 'v = [[b], ["s"], [b, b]]'],
    ['if', 'v = if n > 1 then { c: [b] } else { c: [[1]] }'],
    ['an element', 'v = [{ c: "s" }, [b][0]]'],
    ['an array that a loop makes', 'v = [for x in [1] do b, ["s"]]'],
    ['what reads such an array', 'v = for x in [1, 2] do b', 'u = v[0].q + sum(v) + len(v)', 't = [v, [{ a: 1 }]]'],
  ])('so does an array of such values: %s', (_what, ...lines) => {
    expect(messages(...lines)).toEqual([]);
  });

  it('still has the problems that do not depend on what is unknown', () => {
    expect(messages('v = [{ c: b, d: 1 }, { c: "s", d: "s" }]')).toEqual([expect.stringContaining('"d" is a number in one and a string in the other')]);
    expect(messages('v = if n > 1 then { c: b } else { d: 1 }')).toEqual([expect.stringContaining('only one has "c"')]);
    expect(messages('v = { c: b, d: 1 } with { c: "s", d: "s" }')).toEqual([expect.stringContaining('with can\'t change the type of "d"')]);
    expect(messages('v = { c: b } with { c: "s", e: 1 }')).toEqual([expect.stringContaining('has no field "e"')]);
    expect(messages('v = fold x = { c: b, d: 1 } for y in [1] do { c: "s", d: "s" }')).toEqual([expect.stringContaining('"d" is a number in one and a string in the other')]);
    expect(messages('v = { c: b, d: 1 } == { c: "s", d: "s" }')).toHaveLength(1);
    expect(messages('v = [[b], 2]')).toEqual(['3: every element of an array has the same type: element 1 is an array, element 2 is a number']);
  });

  it('is no constant, which the default and the allowed values of an input need', () => {
    for (const line of ['input r = { t: b } in { t: ["A"] }', 'input r = [b] in array of ["A"]', 'input r = [{ t: b }] in array of { t: ["A"] }', 'input r = [{ t: b }, { t: "A" }]']) expect(messages(line), line).toEqual(['3: a string default must be constant']);
    for (const line of ['input r = { t: "A" } in [{ t: b }, { t: "A" }]', 'input s = "A" in [b]', 'input a = 1 in [b]']) expect(messages(line), line).toEqual([expect.stringContaining('the domain depends on "b", which is not a proven constant')]);
  });

  it('is checked inside: a wrong name next to it has its message', () => {
    for (const line of [
      'v = [{ c: b }, { c: [1] }, { c: [q] }]', 'v = if n > 1 then { c: b } else { c: [q] }', 'v = { c: b } with { c: [q] }', 'v = { c: [q] } with { c: b }',
      'v = fold x = { c: b } for y in [1] do { c: [q] }', 'v = { c: b } == { c: [q] }',
    ]) expect(messages(line).filter(message => message === '3: unknown name "q"'), line).toHaveLength(1);
  });

  it('takes the type that another part knows, which everything after it is compared with', () => {
    expect(messages('v = [{ c: b }, { c: 1 }, { c: "s" }]')).toEqual([expect.stringContaining('"c" is a number in one and a string in the other')]);
    expect(messages('v = if n > 1 then { c: b } else if n > 2 then { c: "s" } else { c: 1 }')).toEqual([expect.stringContaining('"c" is a string in one and a number in the other')]);
    expect(messages('v = { c: b } with { c: "s" }', 'u = v with { c: 1 }')).toEqual([expect.stringContaining('4: with can\'t change the type of "c": it is a string')]);
    expect(messages('v = fold x = { c: b } for y in [1, 2] do { c: "s" }', 'u = v.c + 1')).toEqual([expect.stringContaining('4: a number is needed here; this is a string')]);
    expect(messages('v = if n > 1 then { c: b } else { c: { a: 1 } }', 'u = v.c.a + v.c.z')).toEqual([expect.stringContaining('4: "v.c" has no field "z"')]);
  });

  it('stays unknown where nothing else knows it', () => {
    for (const made of ['{ c: b, d: 1 } with { d: 2 }', '{ c: 1, d: 1 } with { c: b }', '{ d: 1 } with new { c: b }', 'if n > 1 then { c: b, d: 1 } else { c: b, d: 2 }', '[{ c: b, d: 1 }, { c: b, d: 1 }][0]'])
      expect(messages(`v = ${made}`, 'u = [v, { c: "s", d: 1 }]', 't = [v, { c: [1], d: 1 }]', 's = v.c.e.f'), made).toEqual([]);
    // Each step puts the state one level deeper, so no type is the right one.
    expect(messages('z = none', 'v = fold x = { c: b } for y in [1, 2] do { c: { a: z, d: x } }', 'u = v.c.e', 't = if z then 1 else 2')).toEqual([expect.stringContaining('6: "z" can be missing')]);
  });

  it('leaves the other fields and the elements of [] as they were', () => {
    expect(messages('v = { xs: [{ a: 1 }], c: b } with { xs: [] }', 'u = v with { xs: ["s"] }')).toEqual([expect.stringContaining('4: with can\'t change the type of "xs"')]);
    expect(messages('v = { xs: [], c: b } with { xs: [{ a: 1 }] }', 'u = v with { xs: ["s"] }')).toEqual([expect.stringContaining('4: with can\'t change the type of "xs"')]);
  });

  it('gives an error where it is unknown, and the values that are known', () => {
    const session = createSession(document('k = { c: b, d: 1 }', 'v = if n > 1 then k else { c: { a: "s" }, d: 2 }', 'u = if n < 1 then k else { c: { a: "s" }, d: 2 }', 'w = k with { c: "s" }',
      'a = [{ c: b }, { c: "s" }]', 'f = fold x = { c: b, d: 1 } for y in [1, 2] do { c: "s", d: x.d + 1 }', 'e = k == { c: "s", d: 1 }'));
    const broken = (message = 'depends on an error in k.c') => ({ kind: 'error', message });
    for (const [name, result] of Object.entries({
      'v.c.a': broken(), 'v.d': { value: 1 }, 'u.c.a': { value: 's' }, 'u.d': { value: 2 }, 'w.c': { value: 's' }, 'w.d': { value: 1 },
      'f.c': broken('the state of fold, field c: depends on an error in b'), e: broken(),
    })) expect(session.get(name), name).toMatchObject(result);
    expect(session.compileDisplay('a[1].c').evaluate()).toEqual({ kind: 'string', value: 's' });
    expect(session.compileDisplay('a[0].c').evaluate()).toMatchObject(broken('depends on an error in b'));
  });

  it('has no parts where it is unknown, whatever the value next to it knows of them', () => {
    const lines = ['k = { c: { d: { e: 1, f: "s" } } }', 'v = if n > 5 then k with { c: { d: b } } else k', 'u = if n < 5 then k with { c: { d: b } } else k', 'm = k with { c: { d: b } }',
      'a = (if n > 5 then m else k).c.d.e', 'same = v == k', 'g = v.c.d.e + 1', 'h = m.c.d.e'];
    expect(messages(...lines)).toEqual([]);
    expect(messages(...lines, 'q = v.c.d.q')).toEqual([expect.stringContaining('11: "v.c.d" has no field "q"')]);
    const session = createSession(document(...lines));
    for (const [name, result] of Object.entries({ 'v.c.d.e': { value: 1 }, 'v.c.d.f': { value: 's' }, a: { value: 1 }, same: { value: 1 }, g: { value: 2 } })) expect(session.get(name), name).toMatchObject(result);
    for (const name of ['u.c.d.e', 'u.c.d.f', 'm.c.d', 'h']) expect(session.get(name), name).toMatchObject({ kind: 'error', message: expect.stringContaining('depends on an error in') });
  });

  it('is read on its own, so large branches are not copied for each of their fields', () => {
    const fields = (made: (i: number) => string, count: number) => `{ ${Array.from({ length: count }, (_, i) => `f${i}: ${made(i)}`).join(', ')} }`;
    const large = fields(i => fields(j => (i + j ? 'n + 1' : 'b'), 10), 20);
    expect(messages(`v = if n > 1 then ${large} else ${large}`)).toEqual([]);
  });

  it('is no value of another type for an action', () => {
    const session = createSession(document('input s = "a"', 'input m = 1'));
    expect(session.checkApply('{ s: "t", m: "u" }', 'm')).toBe('"m" takes a number');
    expect(session.checkApply('{ s: b }', 's')).toBe(session.checkApply('{ m: b }', 'm'));
    expect(session.checkApply('{ s: b }', 's') ?? '').not.toContain('takes');
  });

  it('is the same for generated rows', () => {
    const session = createSession(document('k = { c: b }', 's = [{ c: "s" }]'));
    const problems = (spec: RowsSpec) => session.compileRows(spec).problems.map(({ part, diagnostic }) => `${part}: ${diagnostic.message}`);
    expect(problems({ from: 'k', next: '{ c: "s" }', cells: ['1'] })).toEqual([]);
    expect(problems({ from: '{ c: "s" }', next: '{ c: b }', cells: ['1'] })).toEqual([]);
    expect(problems({ from: 'k', next: '{ c: { d: none, e: row } }', cells: ['1'] })).toEqual([]);
    expect(problems({ from: 'k', rows: 's', cells: ['1'] })).toEqual([]);
    expect(problems({ from: 'k', next: '{ d: 1 }', cells: ['1'] })).toHaveLength(1);
    expect(problems({ from: '{ c: 1 }', next: '{ c: "s" }', cells: ['1'] })).toHaveLength(1);
  });

  it('does not make the steps of a loop in a function grow without end', () => {
    for (const loop of [
      'fold x = b for y in [1, 2] do { a: n, c: x with { a: 1 } }',
      'fold x = b for y in [1, 2] do { a: n, c: if y > 1 then x with { a: 1 } else { a: 1, c: 5 } }',
    ]) {
      const lines = ['z = none', `fn g(n) ${loop}`, 'v = g(z)', 'u = if z then 1 else 2'];
      expect(messages(...lines), loop).toEqual(['6: "z" can be missing, and a condition needs a number; use z ?? 0, or test isNone(z) first']);
    }
    // The state is unknown only from a comparison on, in a function that the loop calls, or until another comparison.
    for (const [step, p] of [
      ['{ a: if x == b then n else 1, c: x with { a: 1 } }', '{ a: 1, c: 2 }'],
      ['{ a: if x == b then x with { a: x } else n, c: n }', 'b'],
      ['{ a: n, c: x with { a: 1 }, e: x == b, f: x == { a: 1, c: 5, e: 0, f: 0 } }', 'b'],
      ['{ a: n, c: h(x), e: x == { a: 1, c: 5, e: 0 } }', 'b'],
    ]) {
      const all = messages('z = none', 'fn h(r) { k = r == b; r with { a: k } }', `fn g(n, p) fold x = p for y in [1, 2] do ${step}`, `v = g(z, ${p})`, 'u = if z then 1 else 2', 't = h(b)');
      expect(all.join('\n'), step).not.toContain('needs more than');
      expect(all, step).toContainEqual(expect.stringContaining('7: "z" can be missing'));
    }
  });
});

describe('a value whose fields are unknown without any error, because its array is empty (#964)', () => {
  const rows = 'rows = []\nv = for r in rows do { pos: r.pos }\n';
  const needsFields = expect.stringContaining('with new needs all the fields of this value to be known here');
  const errors = (text: string) => parse([{ id: 'main', text }]).diagnostics.filter(d => d.severity !== 'warning').map(d => d.message);

  it('`with new` on a part of it is an error and no wrong number', () => {
    const text = rows + 'fn f(p) ((if len(v) == 0 then p else v[0].pos.at with new { c: 1 }) with { a: 2 }).a + 1\nu = f({ a: 9 })';
    expect(errors(text)).toEqual([needsFields]);
    expect(createSession(parse([{ id: 'main', text }])).compile('u').evaluate().kind).toBe('error');
  });

  it('a call that reads such a result inside another function is an error, and parsing does not fail', () => {
    expect(errors(rows + 'fn f(p) (if len(v) == 0 then p else v[0].pos.at with new { d: 1 }) with new { c: 1 }\nfn g(p) f({ a: p }).c\nu = g(4)')).toEqual([needsFields]);
  });
});
