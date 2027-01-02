import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, type RowsSpec } from '../src/index.js';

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

describe('a function that reads a part of a value with an error (#949)', () => {
  it.each([
    ['a field', 'fn f(p) b.d with new { c: p }'],
    ['an element', 'fn f(p) b[1] with new { c: p }'],
    ['a field of an element', 'fn f(p) b[1].d[0] with new { c: p }'],
    ['a field of a field with an error', 'k = { c: b }', 'fn f(p) k.c.d with new { c: p }'],
    ['a local', 'fn f(p) { t = b.d; t with new { c: p } }'],
    ['a name of a pattern', 'fn f(p) { { x } = b.d; x with new { c: p } }'],
    ['the elements in a loop', 'fn f(p) for x in b do x with new { c: p }'],
    ['the state of a loop', 'fn f(p) fold s = b.d for x in [1] do s with new { c: p }'],
    ['a part chosen by if', 'fn f(p) (if p > 1 then b.d else b[0]) with new { c: p }'],
    ['an element of an array of parts', 'fn f(p) [b.d, b[0]][1] with new { c: p }'],
    ['an element of an array that leaves some out', 'fn f(p) (for x in [1, 2] do if x > p then b.d)[0] with new { c: p }'],
    ['with and with new before it', 'fn f(p) b.d with { a: 1 } with new { c: p } with new { d: p }'],
    ['a call of a function that gives such a value', 'fn g(_) b', 'fn f(p) g(1) with new { c: p }'],
    ['a call of a function that gives a part of it', 'fn g(_) b.d', 'fn f(p) g(1).e with new { c: p }'],
    ['a field of a call', 'fn g(_) { a: b, d: [b.d] }', 'fn f(p) { x: g(1).a with new { c: p }, y: g(1).d[0] with new { c: p } }'],
    ['what a function takes of a field', 'fn g(r) r.d', 'fn f(p) g(b) with new { c: p }'],
    ['what a function takes of an element', 'fn g(r) r[0].d', 'fn f(p) g(b.e) with new { c: p }'],
    ['the right side', 'fn g(_) b', 'fn f(p) [{ a: p } with b.d, { a: p } with b[0], { a: p } with g(1), { a: p } with new b.d]'],
    ['a parameter that is compared with the value', 'fn f(p) { t = b.d == p; p with new { c: t } }'],
    ['a part of such a parameter', 'fn f(p) { t = b.d == p; p.d with new { c: t } }'],
    ['a parameter that is compared with an array of parts', 'fn f(p) { t = [b.d] == [p]; p with new { c: t } }'],
    ['a parameter beside the value', 'fn f(p) (if n > 1 then b.d else p) with new { c: 1 }'],
    ['a field that with sets to the value', 'fn f(p) { r = p with { c: b.d }; r.c with new { a: 1 } }'],
    ['a parameter that with puts in the value', 'fn f(p) { r = b.d with { c: p }; p with new { a: r.c.d } }'],
    ['a parameter through a call', 'fn g(x, y) if x == y then x else y', 'fn f(p) g(b.d, p) with new { c: 1 }'],
    ['what is passed to a function whose parameter is compared with the value', 'fn g(p) { u = p == b.d; if u then p else p }', 'fn f(p) { u = g(p); p with new { c: u } }'],
  ])('has only the error of that value: %s', (_what, ...lines) => {
    expect(messages(...lines)).toEqual([]);
  });

  it.each([
    ['a parameter', 'fn f(p) p with new { c: b.d }', '"p"'],
    ['a part of one', 'fn f(p) p.d with new { c: b.d }', '"p.d"'],
    ['the right side', 'fn f(p) b.d with new p', '"p"'],
    ['the right side of with', 'fn f(p) b.d with p', '"p"'],
    ['an element of []', 'fn f(p) [[][0] with new { c: p }, b.d]', 'this value'],
  ])('still says that all the fields are needed where they depend on the call: %s', (_what, ...lines) => {
    const named = lines.pop()!;
    expect(messages(...lines)).toEqual([expect.stringMatching(/: with (new )?needs all the fields of /)]);
    expect(messages(...lines)[0]).toContain(`needs all the fields of ${named} to be known here`);
  });

  it('still has the other errors, and those that the second message hid', () => {
    expect(messages('fn f(p) (b.d with { c: "s" }).c + p')).toEqual([expect.stringContaining('3: a number is needed here; this is a string')]);
    expect(messages('fn f(p) { t = b.d; u = t.a + p; t with { a: join("s", text(u, "plain")) } }')).toEqual([expect.stringContaining('3: with can\'t change the type of "a"')]);
    expect(messages('fn f(p) (if p > 1 then b.d else { a: 1 }) with new { a: p }')).toEqual(['3: the record already has "a"; use with to replace it']);
    expect(messages('fn f(p) b.d with new { c: p + q }')).toEqual(['3: unknown name "q"']);
    expect(messages('fn f(p) q.d with new { c: p }')).toEqual(['3: unknown name "q"']);
    expect(messages('fn g(_) q', 'fn f(p) g(1) with new { c: p }')).toEqual(['3: unknown name "q"']);
  });

  it('gives that error where it is called, and the values that do not need it', () => {
    const session = createSession(document('fn f(p) b.d with new { c: p }', 'v = f(1)', 'fn g(p) (if p.a > 5 then p else b.d) with { a: 2 }', 'u = g({ a: 9 }).a', 'fn h(p) { a: p } with b.d', 't = h(1)'));
    expect(session.get('v')).toMatchObject({ kind: 'error', message: 'depends on an error in b (in f, called on line 4)' });
    expect(session.get('t')).toMatchObject({ kind: 'error', message: 'depends on an error in b (in h, called on line 8)' });
    expect(session.get('u')).toEqual({ kind: 'value', value: 2 });
  });

  it('does not make the steps of a loop grow without end', () => {
    expect(messages('z = none', 'fn g(m) fold x = b.d for y in [1, 2] do { a: m, c: x with new { a: 1 } }', 'v = g(z)', 'u = if z then 1 else 2')).toEqual([expect.stringContaining('6: "z" can be missing')]);
  });
});

describe('with on a value whose fields the types do not know, but that has a value after all (#964)', () => {
  /** Rows of an empty list: `v[0].pos` has no error to report, and no type. */
  const EMPTY = 'rows = []\nv = for r in rows do { pos: r.pos }';
  const BROKEN = 'b = w';
  /** The errors of a document but the one of `b`, and the values of `u` in its evaluation without and with the simplifier. */
  function results(lines: string[]): { errors: string[]; values: unknown[] } {
    const program = parse([{ id: 'c', text: lines.join('\n') }]);
    return {
      errors: program.diagnostics.filter(d => d.severity === 'error' && d.message !== 'unknown name "w"').map(d => d.message),
      values: [program.source!, program].map(p => { const r = evaluate(p).get('u')!; return r.kind === 'value' ? r.value : r.kind === 'error' ? r.message : r.kind; }),
    };
  }

  it.each([
    ['one chosen by if', 3, EMPTY, 'fn f(p) { q = (if len(v) == 0 then p else v[0].pos) with { a: 2 }; q.a + 1 }', 'u = f({ a: 9 })'],
    ['a part of it with a new field', 3, EMPTY, 'fn f(p) ((if len(v) == 0 then p else v[0].pos.at with new { c: 1 }) with { a: 2 }).a + 1', 'u = f({ a: 9 })'],
    ['one with a new field', 10, EMPTY, 'fn f(p) (if len(v) == 0 then p else v[0].pos) with new { c: 1 }', 'u = f({ a: 9 }).a + f({ a: 9 }).c'],
    ['one with a new field, read in another function', 1, EMPTY, 'fn f(p) (if len(v) == 0 then p else v[0].pos.at with new { d: 1 }) with new { c: 1 }', 'fn g(p) f({ a: p }).c', 'u = g(4)'],
    ['the right side', 27, EMPTY, 'fn f(p) { x: 1, y: 7 } with (if len(v) == 0 then p else v[0].pos)', 'u = f({ x: 2 }).x * 10 + f({ x: 2 }).y'],
    ['the state of a fold, whose type is known only after the body', 5, EMPTY,
      'fn f(p) (fold s = { xs: [], n: 0 } for y in [1, 2] do { old = if len(v) == 0 then s.xs else [v[0].pos]; d = for z in old do z with { a: p }; { xs: [{ a: y }], n: s.n + sum(for z in d do z.a) } }).n', 'u = f(5)'],
    ['the state of a fold with a new field', 5, EMPTY,
      'fn f(p) (fold s = { xs: [], n: 0 } for y in [1, 2] do { old = if len(v) == 0 then s.xs else [v[0].pos.at]; d = for z in old do z with new { c: p }; { xs: [{ a: y }], n: s.n + sum(for z in d do z.c) } }).n', 'u = f(5)'],
    ['what a function gives, in the document', 531, EMPTY, 'fn f(p) (if len(v) == 0 then p else v[0].pos) with new { c: 1 }', 'u = (f({ a: 9 }) with { a: 5 }).a * 100 + (f({ a: 9 }) with new { d: 3 }).d * 10 + (f({ a: 9 }) with { a: 5 }).c'],
    ['a parameter compared with a broken value', 3, BROKEN, 'fn f(p) { t = p == b; r = p with { a: 2 }; r.a + 1 }', 'u = f({ a: 9 })'],
    ['a broken value compared with a parameter', 3, BROKEN, 'fn f(p) { t = b == p; r = p with { a: 2 }; r.a + 1 }', 'u = f({ a: 9 })'],
    ['a parameter beside a broken value', 3, BROKEN, 'fn f(p) { q = if p.a > 5 then p else b; r = p with { a: 2 }; r.a + 1 }', 'u = f({ a: 9 })'],
    ['a parameter compared with a broken value, with a new field', 3, BROKEN, 'fn f(p) { t = p == b; r = p with new { c: 2 }; r.c + 1 }', 'u = f({ a: 9 })'],
    ['a parameter beside a part of a broken value with a new field', 3, BROKEN, 'fn f(p) { r = b.d with new { c: 1 }; q = (if 1 then p else r) with { a: 2 }; q.a + 1 }', 'u = f({ a: 9 })'],
    ['a parameter or a broken value, with a new field', 1, BROKEN, 'fn f(p) (if 1 then p else b) with new { c: 1 }', 'u = f({ a: 4 }).c'],
    ['the same, read in another function', 1, BROKEN, 'fn f(p) (if p.a > 1 then p else b) with new { c: 1 }', 'fn g(p) f({ a: p }).c', 'u = g(4)'],
  ] as [string, number, ...string[]][])('gives the value, and no error: %s', (_what, value, ...lines) => {
    expect(results(lines)).toEqual({ errors: [], values: [value, value] });
  });

  it('gives the values of a module input whose default has an error', () => {
    const program = parse([{ id: 'c', text: [
      'module m {', 'input x = [1, { a: 1 }]', 's = (x.d with new { c: 1 }) == { a: 5, c: 1 }', 't = (x.d with { a: 7 }).a', 'u = ({ a: 1, z: 2 } with x.d) == { a: 5, z: 2 }', 'export { s, t, u }', '}',
      'v = m({ x: { d: { a: 5 } } })',
    ].join('\n') }]);
    expect(program.diagnostics.map(d => d.message)).toEqual([expect.stringContaining('every element of an array has the same type')]);
    expect(['v.s', 'v.t', 'v.u'].map(name => createSession(program).get(name))).toEqual([1, 7, 1].map(value => ({ kind: 'value', value })));
  });

  it('checks the fields there, as the types did not', () => {
    const f = 'fn f(p) (if len(v) == 0 then p else v[0].pos) with new { c: 1 }';
    for (const [line, message] of [
      ['u = f({ a: 9, c: 2 }).c', 'the record already has "c"; use with to replace it (in f, called on line 4)'],
      ['u = (f({ a: 9 }) with new { a: 2 }).c', 'the record already has "a"; use with to replace it'],
      ['u = (f({ a: 9 }) with { z: 2 }).a', 'the record has no field "z". Use with new to add a field'],
      ['u = ({ z: 2 } with f({ a: 9 })).z', 'the record has no field "a". Use with new to add a field'],
      ['u = f({ a: 9 }).z', 'the record has no field "z"'],
    ] as const) expect(results([EMPTY, f, line]), line).toEqual({ errors: [], values: [message, message] });
  });

  it('gives the error of an unknown side, and evaluates no field before it is read', () => {
    const value = (...lines: string[]) => results([BROKEN, 'k = { a: [1] }', ...lines]).values;
    const index = expect.stringContaining('index 5 is outside the array');
    expect(value('u = (b with { a: k.a[5] }).a')).toEqual(['depends on an error in b', 'depends on an error in b']);
    expect(value('u = ({ a: k.a[5] } with b).a')).toEqual(['depends on an error in b', 'depends on an error in b']);
    expect(value('fn f(p) { a: k.a[p] } with b.d', 'u = f(5).a')).toEqual(Array(2).fill('depends on an error in b (in f, called on line 4)'));
    // The base comes first, for `with` and `with new`.
    for (const op of ['with', 'with new']) {
      expect(value('c = x', `u = (b ${op} c).a`), op).toEqual(['depends on an error in b', 'depends on an error in b']);
      expect(value('c = x', `fn f(p) (b.d ${op} c.d).a + p`, 'u = f(1)'), op).toEqual(Array(2).fill('depends on an error in b (in f, called on line 5)'));
    }
    // The types know the fields of this right side, so it isn't evaluated for the others.
    const g = 'fn g(p) (if 1 then p else b) with (if 1 then [{ c: 1 }][5] else { c: 2 })';
    expect(value(g, 'fn h(p) (if 1 then p else b) with { c: 3 }', 'u = h(g({ a: 9, c: 1 })).c')).toEqual([3, 3]);
    expect(value('fn h(p) (if 1 then p else b) with { c: 3 }', 'u = h({ a: 9, c: 1 } with (if 1 then [{ c: 1 }][5] else { c: 2 })).c')).toEqual([3, 3]);
    expect(value(g, 'u = g({ a: 9, c: 1 }).a')).toEqual([9, 9]);
    expect(value(g, 'u = g({ a: 9, c: 1 }).c')).toEqual([index, index]);
    expect(value('fn f(p) (if 1 then p else b) with new { c: k.a[5] }', 'u = f({ a: 9 }).a')).toEqual([9, 9]);
    expect(value('fn f(p) (if 1 then p else b) with new { c: 1 }', 'u = (f({ a: 9 }) with (if 1 then [{ a: 1 }][5] else { a: 2 })).c')).toEqual([1, 1]);
  });

  it('reports what is missing in the new fields, and follows none of the unknown value', () => {
    const errors = (...lines: string[]) => results([EMPTY, 'z = none', ...lines]).errors;
    const needs = expect.stringContaining('"z" can be missing, and a condition needs a number');
    expect(errors('fn f(p) (if len(v) == 0 then p else v[0].pos) with new { c: if z then 1 else 2 }', 'u = f({ a: 1 }).c')).toEqual([needs]);
    expect(errors('u = (v[0].pos with new { c: if z then 1 else 2 }).c')).toContainEqual(needs);
    // Each step puts the state one level deeper, in a field that the next one keeps.
    for (const [start, step] of [['b', 'x with new { e: 1 }'], ['b', 'x with { e: 1 }'], ['b.d', 'x with new { e: 1 }'], ['{ a: 1, c: b }', 'x.c with new { c: x }']])
      expect(messages('z = none', `fn g(m) fold x = ${start} for y in [1, 2] do { a: m, c: ${step} }`, 'v = g(z)', 'u = if z then 1 else 2'), `${start}, ${step}`).toEqual(['6: "z" can be missing, and a condition needs a number; use z ?? 0, or test isNone(z) first']);
  });
});
