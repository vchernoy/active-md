/*
 * Calc records, phase 3 (#323, docs/CALC-RECORDS.md "Derive"): `base with rec` replaces fields,
 * `base with new rec` adds them. The describe blocks follow the acceptance tests of #323. Spans are
 * asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';
import { showSignature } from '../src/infer.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const value = (p: Program, name: string) => evaluate(p).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
const values = (p: Program, ...names: string[]) => names.map(n => value(p, n));
const deps = (p: Program, name: string) => p.definitions.find(d => d.name === name)?.deps;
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

describe('syntax', () => {
  it('parses with and with new, left to right, below arithmetic and above comparisons', () => {
    const p = program('p = { a: 1, b: 2 }\nq = p with { a: 5 } with new { c: 3 } with { c: 4 }\nr = p with { a: 1 + 2 }\nx = (p with { a: 7 }).a');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'q.a', 'q.b', 'q.c', 'r.a', 'x')).toEqual([num(5), num(2), num(4), num(3), num(7)]);
    // `y with z == w` is `(y with z) == w`: a comparison of records (#327).
    const cmp = program('p = { a: 1 }\nx = p with { a: 2 } == p\ny = p with { a: 1 } == p');
    expect(cmp.diagnostics).toEqual([]);
    expect(values(cmp, 'x', 'y')).toEqual([num(0), num(1)]);
    expect(onlyError('p = { a: 1 }\nx = 1 < p with { a: 2 }').message).toMatch(/is a record/);
  });

  it('reserves with and new', () => {
    expect(onlyError('with = 3')).toMatchObject({ message: '"with" is a reserved word', span: { start: 0 } });
    expect(onlyError('new = 3').message).toBe('"new" is a reserved word');
    expect(onlyError('fn f(new) { new }').message).toBe('"new" is a reserved word');
    expect(onlyError('x = { with: 1 }').message).toBe('"with" is a reserved word');
  });

  it('reports a with missing its right side', () => {
    expect(errors(program('p = { a: 1 }\nq = p with').diagnostics)).toHaveLength(1);
    expect(errors(program('p = { a: 1 }\nq = p with new').diagnostics)).toHaveLength(1);
  });
});

describe('1. document level', () => {
  it('replaces and adds fields; the base is unchanged', () => {
    const p = program('student = { age: 25, income: 100 }\nolder = student with { age: student.age + 1 }\ntaxed = student with new { tax: 20 }');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'student.age', 'older.age', 'older.income', 'taxed.age', 'taxed.tax')).toEqual([num(25), num(26), num(100), num(25), num(20)]);
    expect(p.records?.get('taxed')).toEqual(new Map([['age', 'number'], ['income', 'number'], ['tax', 'number']]));
  });

  it('composes nested replacements', () => {
    const p = program('q = { state: { balance: 5, n: 1 }, k: 2 }\nr = q with { state: q.state with { balance: 0 } }');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'r.state.balance', 'r.state.n', 'r.k')).toEqual([num(0), num(1), num(2)]);
  });

  it('takes a right side that is a record name, an if or a call result', () => {
    const p = program('fn patch(x) { { a: x } }\np = { a: 1, b: 2 }\nz = { a: 9 }\nc = 1\nx = p with z\ny = p with if(c, z, { a: 8 })\nw = p with patch(4)');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'x.a', 'x.b', 'y.a', 'w.a', 'w.b')).toEqual([num(9), num(2), num(9), num(4), num(2)]);
  });

  it('reports a missing field, an existing field, a type change and a number, at the field', () => {
    const missing = 'student = { age: 25, income: 100 }\nx = student with { incme: 5 }';
    expect(onlyError(missing)).toMatchObject({ name: 'x', message: '"student" has no field "incme"; did you mean "income"? Use with new to add a field', span: { start: at(missing, 'incme'), end: at(missing, 'incme') + 5 } });
    const existing = 'student = { age: 25 }\nx = student with new { age: 5 }';
    expect(onlyError(existing)).toMatchObject({ message: '"student" already has "age"; use with to replace it', span: { start: at(existing, 'age', 1) } });
    const type = 'student = { age: 25 }\nx = student with { age: { y: 1 } }';
    expect(onlyError(type)).toMatchObject({ message: 'with can\'t change the type of "age": it is a number, and the new value is a record { y }', span: { start: at(type, 'age', 1) } });
    const nested = 'q = { s: { a: 1 } }\nx = q with { s: { b: 1 } }';
    expect(onlyError(nested).message).toMatch(/^with can't change the type of "s": the records \{ a \} and \{ b \} differ/);
    const number = 'rate = 3\nx = rate with { a: 1 }';
    expect(onlyError(number)).toMatchObject({ message: '"rate" is a number, not a record; with needs a record on each side', span: { start: at(number, 'rate', 1) } });
    expect(onlyError('p = { a: 1 }\nx = p with new 2').message).toBe('this value is a number, not a record; with new needs a record on each side');
    const name = 'p = { a: 1 }\nz = { b: 2 }\nx = p with z';
    expect(onlyError(name)).toMatchObject({ message: expect.stringMatching(/has no field "b"/), span: { start: at(name, 'z', 1) } });
  });

  it('still checks the names in a replaced field', () => {
    expect(onlyError('x = ({ a: zz, b: 2 } with { a: 1 }).b').message).toMatch(/unknown name "zz"/);
    expect(onlyError('x = { a: nope(), b: 2 } with { a: 1 }').message).toMatch(/unknown function "nope"/);
  });

  it('keeps a replaced field\'s error on the field that replaced it, not on its siblings (#324 review)', () => {
    for (const [text, broken, fine] of [
      ['q = { a: 1, b: zzz } with { b: 2 }\nw = q.a', 'q.b', 'q.a'],
      ['q = { a: 1, b: { x: zzz } } with { b: { x: 2 } }\nw = q.a', 'q.b.x', 'q.a'],
      ['q = { a: zzz, b: 1 } with { a: 5 }\nw = q.b', 'q.a', 'q.b'],
      // Reported once, though the replacing record has two numeric fields.
      ['q = { a: 1, b: { x: zzz, y: 1 } } with { b: { x: 2, y: 3 } }\nw = q.a', 'q.b.x', 'q.a'],
      ['q = { a: 1, b: { x: { m: zzz, n: 1 }, y: 1 } } with { b: { x: { m: 2, n: 3 }, y: 3 } }\nw = q.a', 'q.b.x.m', 'q.a'],
    ] as const) {
      const p = program(text);
      expect(errors(p.diagnostics)).toEqual([expect.objectContaining({ name: broken, message: 'unknown name "zzz"', span: expect.objectContaining({ start: at(text, 'zzz') }) })]);
      expect(value(p, fine)).toEqual(num(1));
      expect(value(p, 'w')).toEqual(num(1));
    }
  });

  it('still checks a base of any form whose fields are all replaced (#324 review)', () => {
    const later = 'x = ({ t = later; { a: t } } with { a: 3 }).a\nlater = 2';
    expect(onlyError(later)).toMatchObject({ message: expect.stringMatching(/"later" is used before it is defined/), span: { start: at(later, 'later') } });
    expect(onlyError('x = ({ t = 1; t = 2; { a: t } } with { a: 3 }).a').message).toMatch(/already defined in this block/);
    expect(onlyError('c = 1\nx = (if(c, { a: zz }, { a: 2 }) with { a: 3 }).a').message).toMatch(/unknown name "zz"/);
    expect(onlyError('fn f(x) { { a: x } }\nx = (f(nope) with { a: 3 }).a').message).toMatch(/unknown name "nope"/);
    // Checked, never evaluated.
    const p = program('x = ({ t = 1/0; { a: t } } with { a: 3 }).a');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'x')).toEqual(num(3));
  });

  it('still checks the replaced fields of an if base when only some are replaced (#324 review)', () => {
    const text = 'x = (if(1, { a: later, b: 2 }, { a: 4, b: 2 }) with { a: 3 }).b\nlater = 9';
    expect(onlyError(text)).toMatchObject({ name: 'x', message: '"later" is used before it is defined (line 2)', span: { start: at(text, 'later') } });
    expect(onlyError('c = 1\nx = ({ t = 1; if(c, { a: t, b: zz }, { a: 4, b: 2 }) } with { b: 3 }).a').message).toMatch(/unknown name "zz"/);
    // Checked once, never evaluated; untouched fields keep their values.
    const p = program('c = 1\nq = if(c, { a: 1/0, b: 2 }, { a: 4, b: 5 }) with { a: 3 }\nw = q.b');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'q.a', 'q.b', 'w')).toEqual([num(3), num(2), num(2)]);
  });

  it('checks a kept field in the scope it was written in (#324 review)', () => {
    for (const [text, want] of [
      ['x = ({ t = 1; { a: t, b: 2 } } with { a: 3 }).b', 2],
      ['c = 1\nx = ({ t = 1; if(c, { u = t; { a: u, b: 2 } }, { a: t, b: 3 }) } with { a: 3 }).b', 2],
      ['x = { t = 5; ({ s = t; { a: s, b: s } } with { a: 3 }).b }', 5],
    ] as const) {
      const p = program(text);
      expect(errors(p.diagnostics)).toEqual([]);
      expect(value(p, 'x')).toEqual(num(want));
    }
    // A local's own error is reported once; a name used before its definition is still reported.
    expect(onlyError('x = ({ t = zz; { a: t, b: 2 } } with { a: 3 }).b').message).toBe('unknown name "zz"');
    expect(onlyError('x = ({ t = 1; { a: later, b: t } } with { a: 3 }).b\nlater = 1').message).toMatch(/"later" is used before it is defined/);
  });

  it('keeps constants per field', () => {
    const p = program('input rate = 5 in 0..20\nlimits = { max: 100, live: 1 }\nl2 = limits with { live: rate }\ninput n = 1 in 0..l2.max\nx = (limits with { live: rate }).max');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 100 });
    expect(deps(p, 'l2.max')).toEqual(new Set());
    expect(deps(p, 'l2.live')).toEqual(new Set(['rate']));
    expect(p.definitions.find(d => d.name === 'x')).toMatchObject({ expr: { kind: 'num', value: 100 }, deps: new Set() });
  });

  it('a block local and an if branch can be derived', () => {
    const p = program('p = { a: 1, b: 2 }\nx = { t = p with { a: 10 }; t.a + t.b }\ny = if(x > 5, p with { b: 0 }, p).b');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'x', 'y')).toEqual([num(12), num(0)]);
  });
});

describe('2. functions', () => {
  it('passes the extra fields of an argument through', () => {
    const p = program('fn older(s) { s with { age: s.age + 1 } }\na = older({ age: 25, income: 1 })\nb = older({ age: 40, name: 1, city: 2 })\nc = older(older(a)).age');
    expect(p.diagnostics).toEqual([]);
    expect(showSignature(p.functions!.get('older')!.signature!)).toBe('(T1 with { age: number }) -> T1 with { age: number }');
    expect(p.records?.get('a')).toEqual(new Map([['age', 'number'], ['income', 'number']]));
    expect(p.records?.get('b')).toEqual(new Map([['age', 'number'], ['name', 'number'], ['city', 'number']]));
    expect(values(p, 'a.age', 'a.income', 'b.age', 'b.city', 'c')).toEqual([num(26), num(1), num(41), num(2), num(28)]);
  });

  it('a 530A year step with with gives the same results as writing every field', () => {
    const step = (body: string) => program(`input rate = 7 in 0..20\nfn year(s) { b = s.balance * (1 + rate / 100); ${body} }\ny0 = { balance: 1000, basis: 1000, tax: 0, owner: 3 }\ny1 = year(y0)\ny2 = year(y1)`);
    const full = step('{ balance: b, basis: s.basis, tax: s.tax + (b - s.balance) * 0.15, owner: s.owner }');
    const derived = step('s with { balance: b, tax: s.tax + (b - s.balance) * 0.15 }');
    expect(derived.diagnostics).toEqual([]);
    for (const name of ['y2.balance', 'y2.basis', 'y2.tax', 'y2.owner']) expect(value(derived, name)).toEqual(value(full, name));
  });

  it('reports a missing field or a type change at the use or at the argument', () => {
    const body = 'fn f(s) { t = s.age + 1; s with { age: { q: t } } }';
    expect(onlyError(body)).toMatchObject({ name: 'f', message: 'with can\'t change the type of "age": the new value is a record { q }, but a number is needed', span: { start: at(body, 'age', 1) } });
    const literal = 'fn f(x) { { a: x } with { b: 1 } }';
    expect(onlyError(literal)).toMatchObject({ message: 'the record has no field "b"; did you mean "a"? Use with new to add a field', span: { start: at(literal, 'b:') } });
    const call = 'fn older(s) { s with { age: s.age + 1 } }\nx = older({ name: 1 })';
    expect(onlyError(call)).toMatchObject({ name: 'x', message: 'argument 1 of older has no field "age"', span: { start: at(call, '{ name') } });
    const kind = 'fn older(s) { s with { age: s.age + 1 } }\nx = older({ age: { y: 1 } })';
    expect(onlyError(kind).message).toMatch(/^argument 1 of older has a field "age" that is a record \{ y \}, but a number is needed$/);
  });

  it('with new on a known shape works; on an open parameter it is an error', () => {
    const p = program('fn tag(x) { { v: x } with new { tag: 1 } }\na = tag(5)\nb = tag({ q: 2 }).v.q');
    expect(p.diagnostics).toEqual([]);
    expect(values(p, 'a.v', 'a.tag', 'b')).toEqual([num(5), num(1), num(2)]);
    const open = 'fn tax(s) { s with new { tax: 1 } }';
    expect(onlyError(open)).toMatchObject({ name: 'tax', message: expect.stringMatching(/^with new needs all the fields of "s" to be known here/), span: { start: at(open, 's with') } });
    const right = 'fn f(a, b) { a with b }';
    expect(onlyError(right)).toMatchObject({ message: 'with needs all the fields of "b" to be known here', span: { start: at(right, 'b }') } });
    expect(onlyError('fn f(x) { x + 1 with { a: 1 } }').message).toMatch(/^this value is a number, not a record; with needs a record on each side$/);
  });

  it('rejects a field that would contain its own record (#324 review)', () => {
    const text = 'fn impossible(r) { r with { x: r } }';
    expect(onlyError(text)).toMatchObject({ name: 'impossible', message: '"x" can\'t be set to a value that contains the record itself', span: { start: at(text, 'x:') } });
    expect(onlyError('fn impossible(r) { r with { x: { y: r } } }').message).toMatch(/contains the record itself/);
  });

  it('a name with an error on either side reports nothing more', () => {
    const p = program('bad = { q: 1 } + 1\nfn f(s) { s with bad }\nfn g() { bad with { a: 1 } }');
    expect(errors(p.diagnostics).map(d => d.name)).toEqual(['bad']);
  });
});

describe('a side with an error (#331)', () => {
  const bad = 'bad = { q: 1 } + 1\n';
  const dependsOn = (text: string, name: string, needle: string, nth = 0) =>
    ({ kind: 'error', message: `depends on an error in ${name}`, span: expect.objectContaining({ start: at(text, needle, nth), end: at(text, needle, nth) + needle.length }) });

  it('reports the error of the name, as reading it does, for any base form and either side', () => {
    const text = `${bad}x = bad with { q: 2 }\ny = { q: 1 } with bad\nb = if(1, bad, bad) with { q: 2 }\nk = { a = 1; bad } with { q: 2 }\nw = bad with new { r: 2 }\nplain = bad`;
    const p = program(text);
    // The error is reported once, at bad; nothing more on the names that read it.
    expect(errors(p.diagnostics).map(d => d.name)).toEqual(['bad']);
    expect(values(p, 'x', 'y', 'b', 'w', 'plain')).toEqual([dependsOn(text, 'bad', 'bad', 1), dependsOn(text, 'bad', 'bad', 2), dependsOn(text, 'bad', 'bad', 3), dependsOn(text, 'bad', 'bad', 6), dependsOn(text, 'bad', 'bad', 7)]);
    expect(value(p, 'k')).toEqual(dependsOn(text, 'bad', 'bad', 5));
    expect(deps(p, 'x')).toEqual(new Set(['bad']));
  });

  it('makes a read of the derived record depend on that error, not call it a number', () => {
    const text = `${bad}x = bad with { q: 2 }\nz = x.q\nplain = bad\nv = plain.q\nf = (bad with { q: 2 }).q\ng = { a = bad with { q: 2 }; a.q }`;
    const p = program(text);
    expect(errors(p.diagnostics).map(d => d.name)).toEqual(['bad']);
    expect(values(p, 'z', 'v')).toEqual([dependsOn(text, 'x', 'x', 1), dependsOn(text, 'plain', 'plain', 1)]);
    // A side with an error makes the whole derived record an error, even a field the other side supplies.
    expect(values(p, 'f', 'g')).toEqual([dependsOn(text, 'bad', 'bad', 3), dependsOn(text, 'bad', 'bad', 4)]);
  });

  it('reports it from a function, naming the call', () => {
    const text = `${bad}fn f(s) { bad with { q: s } }\ny = f(1)\nfn g(s) { (bad with { q: s }).q }\nz = g(1)\nw = y.q`;
    const p = program(text);
    expect(errors(p.diagnostics).map(d => d.name)).toEqual(['bad']);
    expect(value(p, 'y')).toEqual({ kind: 'error', message: 'depends on an error in bad (in f, called on line 3)', span: expect.objectContaining({ start: at(text, 'bad', 1) }) });
    expect(value(p, 'z')).toEqual({ kind: 'error', message: 'depends on an error in bad (in g, called on line 5)', span: expect.objectContaining({ start: at(text, 'bad', 2) }) });
    expect(value(p, 'w')).toEqual(dependsOn(text, 'y', 'y', 1));
  });

  it('still checks the names on the other side', () => {
    const text = `${bad}y = { q: nope } with bad\nfn g() { { q: nope2 } with bad }`;
    expect(errors(program(text).diagnostics)).toEqual([
      expect.objectContaining({ name: 'bad' }),
      expect.objectContaining({ name: 'y', message: 'unknown name "nope"', span: expect.objectContaining({ start: at(text, 'nope') }) }),
      expect.objectContaining({ name: 'g', message: 'unknown name "nope2"', span: expect.objectContaining({ start: at(text, 'nope2') }) }),
    ]);
  });

  it('reports it in a binding', () => {
    const p = program(bad);
    expect(parseExpression(p, 'bad with { q: 2 }').diagnostics).toEqual([]);
    expect(createSession(p).compile('bad with { q: 2 }').evaluate()).toEqual({ kind: 'error', message: 'depends on an error in bad', span: expect.objectContaining({ start: 0, end: 3 }) });
    expect(createSession(p).compile('({ q: 1 } with bad).q').evaluate()).toMatchObject({ kind: 'error', message: 'depends on an error in bad', span: { start: 15, end: 18 } });
  });
});

describe('3. evaluation', () => {
  it('evaluates a shared field at most once and an unread field never', () => {
    const heavy = Array.from({ length: 150 }, () => 'k').join(' + ');
    const reads = Array.from({ length: 50 }, (_, i) => `t${i % 2}.b`).join(' + ');
    const p = program(`input k = 1 in 0..5\nfn f(s) { t0 = s with { a: 2 }; t1 = t0 with { a: 3 }; ${reads} }\nx = f({ a: 1, b: ${heavy} })\ny = ({ a: 1, b: 1/0 } with { a: 2 }).a\nfn g(s) { (s with { a: 2 }).a }\nz = g({ a: 1, b: 1/0 })`);
    expect(p.diagnostics).toEqual([]);
    expect(evaluate(p, new Map(), { ...DEFAULT_LIMITS, maxSteps: 2000 }).get('x')).toEqual(num(7500));
    expect(values(p, 'y', 'z')).toEqual([num(2), num(2)]);
  });

  it('evaluates each side only when a field it supplies is read, with and without preparation (#324 review)', () => {
    // The base supplies no field that is read, so its condition is never evaluated: the same
    // answer as the document level, where a derived record is resolved field by field.
    const text = 'input n = 1 in 0..5\nfn f(s) { (if(1 / 0, s, s) with { a: 3 }).a }\nx = f({ a: n })\nfn g(s) { (s with if(1 / 0, { a: 1 }, { a: 2 })).b }\ny = g({ a: n, b: 4 })\nz = (if(1 / 0, { a: 1 }, { a: 2 }) with { a: 3 }).a';
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    for (const prog of [p, p.source!]) expect(['x', 'y', 'z'].map(n => evaluate(prog).get(n))).toEqual([num(3), num(4), num(3)]);
    // A side that supplies a read field is evaluated, and its error names the function.
    const read = program('input n = 1 in 0..5\nfn f(s) { (if(1 / 0, s, s) with { a: 3 }).b }\nx = f({ a: n, b: 2 })');
    for (const prog of [read, read.source!]) expect(evaluate(prog).get('x')).toMatchObject({ kind: 'error', message: 'division by zero (in f, called on line 3)' });
  });

  it('keeps a field constant through with in a function, next to a live sibling', () => {
    const p = program('input r = 1 in 0..5\nfn older(s) { s with { age: s.age + 1 } }\nx = older({ age: 25, income: r }).age\ny = older({ age: r, income: 7 }).income\nfn f(v) { v.a + 1 }\nz = f({ a: 1, b: r })');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'x')).toMatchObject({ expr: { kind: 'num', value: 26 }, deps: new Set() });
    expect(p.definitions.find(d => d.name === 'y')).toMatchObject({ expr: { kind: 'num', value: 7 }, deps: new Set() });
    expect(p.definitions.find(d => d.name === 'z')).toMatchObject({ expr: { kind: 'num', value: 2 }, deps: new Set() });
    const s = createSession(p);
    expect(s.compile('older({ age: r, income: 3 }).age').deps).toEqual(new Set(['r']));
    s.set('r', 4);
    expect(s.compile('older({ age: r, income: 3 }).age').evaluate()).toEqual(num(5));
  });

  it('folds a field the base supplies past a right side that is not a literal (#324 review)', () => {
    const p = program('input rate = 5 in 0..20\nfn patch(p) { { a: p } }\nfn f(p) { ({ a: 3, b: 100 } with if(p, { a: 30 }, { a: 40 })).b }\nfn g(p) { ({ a: 3, b: 100 } with patch(p)).b }\ninput n = 1 in 0..f(rate)\ninput m = 1 in 0..g(rate)\nx = f(rate)');
    expect(p.diagnostics).toEqual([]);
    expect(['n', 'm'].map(n => p.inputs.find(i => i.name === n)?.range?.max)).toEqual([100, 100]);
    expect(value(p, 'x')).toEqual(num(100));
    // A field the right side supplies still depends on what it reads.
    expect(onlyError('input rate = 5 in 0..20\nfn patch(p) { { a: p } }\nfn h(p) { ({ a: 3, b: 100 } with patch(p)).a }\ninput m = 1 in 0..h(rate)').message).toMatch(/depends on input "rate"/);
    const s = createSession(p);
    expect(s.compile('f(rate)').deps).toEqual(new Set());
    expect(s.compile('patch(rate).a').deps).toEqual(new Set(['rate']));
  });

  it('recomputes a derived field live', () => {
    const p = program('input r = 1 in 0..5\np = { a: r, b: 2 }\nq = p with { b: p.a * 10 }');
    const s = createSession(p);
    s.set('r', 3);
    expect([s.get('q.a'), s.get('q.b')]).toEqual([num(3), num(30)]);
  });
});

describe('4. bindings', () => {
  it('reads a field of a derived record, and a whole derived record is a positioned error', () => {
    const p = program('fn older(s) { s with { age: s.age + 1 } }\nstudent = { age: 25, income: 1 }');
    expect(parseExpression(p, '(student with { age: 30 }).age').diagnostics).toEqual([]);
    expect(createSession(p).compile('older(student).age + (student with new { tax: 2 }).tax').constant).toBe(28);
    const whole = parseExpression(p, 'student with { age: 30 }');
    expect(whole.diagnostics).toEqual([expect.objectContaining({ message: 'this is a record { age, income }; use one of its fields, such as .age', span: expect.objectContaining({ start: 0 }) })]);
    expect(parseExpression(p, '(student with { agee: 30 }).age').diagnostics[0]?.message).toMatch(/did you mean "age"\? Use with new/);
  });
});

describe('size limit for a non-literal base (post-merge review of #324)', () => {
  // d(n) returns { v, t } where t has 2^17 numeric leaves: accepted on its own (phase 2 keeps a
  // function result lazy), and only reading it whole is bounded.
  const deep = (levels: number) => {
    const defs = ['a0 = {v: n}'];
    for (let i = 1; i <= levels; i++) defs.push(`a${i} = {x: a${i - 1}, y: a${i - 1}}`);
    return `fn d(n) { ${defs.join('; ')}; {v: n, t: a${levels}} }`;
  };
  const limit = /numeric fields in all, nested ones included \(limit 2000\)/;

  it.each([
    ['a call base', 'y = (d(1) with {v: 2}).v'],
    ['an if base', 'y = (if(1, d(1), d(2)) with {v: 2}).v'],
    ['a block base', 'y = ({ q = 1; d(q) } with {v: 2}).v'],
    ['a call on the right', 'y = (d(1) with d(2)).v'],
  ])('reports the limit instead of throwing for %s', (_name, line) => {
    const text = `${deep(17)}\n${line}`;
    let p!: Program;
    expect(() => { p = program(text); }).not.toThrow();
    expect(errors(p.diagnostics).map(d => d.message)).toEqual([expect.stringMatching(limit)]);
    expect(() => evaluate(p)).not.toThrow();
  });

  it('bounds a binding expression too', () => {
    const p = program(deep(17));
    expect(parseExpression(p, '(d(1) with {v: 2}).v').diagnostics.map(d => d.message)).toEqual([expect.stringMatching(limit)]);
    expect(() => createSession(p).compile('(d(1) with {v: 2}).v')).not.toThrow();
  });

  it('stays fast for a much deeper base', () => {
    const started = Date.now();
    expect(errors(program(`${deep(40)}\ny = (d(1) with {v: 2}).v`).diagnostics).map(d => d.message)).toEqual([expect.stringMatching(limit)]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('still allows a with on a small call result', () => {
    expect(value(program(`${deep(3)}\ny = (d(1) with {v: 2}).v`), 'y')).toEqual(num(2));
  });
});
