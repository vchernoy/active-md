/*
 * Calc records, phase 1 (#298, docs/CALC-RECORDS.md): literals, field access, records in
 * definitions, block locals and `if` branches. Diagnostics are matched on key words; spans are
 * asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse, parseExpression, type Diagnostic, type Program } from '../src/index.js';
import { tokenize } from '../src/lexer.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const warnings = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'warning');
const value = (p: Program, name: string) => evaluate(p).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
/** Offset of the `nth` (0-based) occurrence of `needle` in `text`. */
function at(text: string, needle: string, nth = 0): number {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  return i;
}
/** The one error of `text`, with its offset and message. */
function onlyError(text: string): Diagnostic {
  const errs = errors(program(text).diagnostics);
  expect(errs).toHaveLength(1);
  return errs[0]!;
}

describe('lexing a field access', () => {
  const ops = (text: string) => tokenize('t', text).filter(t => t.t !== 'eof').map(t => (t.t === 'op' || t.t === 'name' ? t.value : t.t === 'num' ? t.value : t.t));
  it.each([
    ['p.x', ['p', '.', 'x']],
    ['f(1).x', ['f', '(', 1, ')', '.', 'x']],
    ['{ a: 1 }.a', ['{', 'a', ':', 1, '}', '.', 'a']],
    ['1.5', [1.5]],
    ['.5', [0.5]],
    ['1..10', [1, '..', 10]],
    ['a..b', ['a', '..', 'b']],
  ] as const)('%s', (text, expected) => {
    expect(ops(text)).toEqual(expected);
  });

  it('rejects a digit after "." on a name', () => {
    const bad = tokenize('t', 'p.5').find(t => t.t === 'bad');
    expect(bad).toMatchObject({ message: 'expected a field name after "."', span: { start: 1, end: 2 } });
  });
});

describe('literals and access', () => {
  it('defines a record and reads its fields', () => {
    const p = program('student = { age: 25, income: 100000 }\nage = student.age');
    expect(p.diagnostics).toEqual([]);
    expect(p.records?.get('student')).toEqual(new Map([['age', 'number'], ['income', 'number']]));
    expect(p.names.get('student')?.kind).toBe('record');
    expect(value(p, 'age')).toEqual(num(25));
    // Each numeric field is its own definition, named with a dot.
    expect(value(p, 'student.income')).toEqual(num(100000));
    expect(evaluate(p).has('student')).toBe(false);
  });

  it('nests records and chains access', () => {
    const p = program('q = { name: 1, state: { balance: 5, rate: 2 } }\nb = q.state.balance * q.state.rate');
    expect(p.diagnostics).toEqual([]);
    expect(p.records?.get('q.state')).toEqual(new Map([['balance', 'number'], ['rate', 'number']]));
    expect(value(p, 'b')).toEqual(num(10));
  });

  it('reads a field of a literal, a block result and an if', () => {
    const p = program('input c = 1 in 0..1\na = { x: 1, y: 2 }.y\nb = { t = 3; { x: t, y: t * 2 } }.y\nm = { x: 1, y: 2 }\nn = { x: 10, y: 20 }\nbest = if(c, m, n)\nd = best.y + if(c, m, n).x');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'a')).toEqual(num(2));
    expect(value(p, 'b')).toEqual(num(6));
    expect(value(p, 'd')).toEqual(num(3));
    const s = createSession(p);
    s.set('c', 0);
    expect(s.get('d')).toEqual(num(30));
  });

  it('copies a record by name', () => {
    const p = program('a = { x: 1, y: { z: 2 } }\nb = a\nc = b.y.z');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'c')).toEqual(num(2));
  });

  it('accepts a trailing comma and fields on several lines', () => {
    const p = program('a = { x: 1, }\nc = {\n  y: 2,\n  z: 3\n}.z\nd = a.x');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'c')).toEqual(num(3));
    expect(value(p, 'd')).toEqual(num(1));
  });

  it('lets a field value span lines, while a nested block keeps its statement lines (#300 review)', () => {
    const p = program('r = { a: 1 +\n  2, b: max(3,\n 4), c: {\n  t = 5\n  t * 2\n}, d: {\n  e: 6 *\n  7 } }\nv = r.a + r.b + r.c + r.d.e');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'v')).toEqual(num(3 + 4 + 10 + 42));
    // An expression in a block still ends at its newline: this block has two statements, not 5 + t.
    expect(onlyError('r = { a: {\n  t = 5\n  t\n  + 1 } }').message).toMatch(/result must be its last statement/);
  });

  it('keeps field names apart from document names, built-ins and inputs', () => {
    const p = program('input rate = 5 in 0..20\nr = { rate: rate, sqrt: 2, pi: 3 }\nv = r.rate + r.sqrt + r.pi');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'v')).toEqual(num(10));
  });

  it('uses records as block locals, inside functions too', () => {
    const p = program('t = { s = { p: 2, q: 3 }; s.p * s.q }\nfn g(k) { s = { a: k, b: k * 2 }; s.b }\nv = g(4)');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 't')).toEqual(num(6));
    expect(value(p, 'v')).toEqual(num(8));
  });

  it('lets a numeric local shadow a document record', () => {
    const p = program('s = { a: 1 }\nt = { s = 5; s * 2 }');
    expect(errors(p.diagnostics)).toEqual([]);
    expect(value(p, 't')).toEqual(num(10));
  });
});

describe('evaluation', () => {
  it('never evaluates a field that is not read', () => {
    const p = program('a = { x: 1/0, y: 2 }\nb = a.y\nc = { x: 1/0, y: 3 }.y');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'b')).toEqual(num(2));
    expect(value(p, 'c')).toEqual(num(3));
    expect(value(p, 'a.x')).toMatchObject({ kind: 'error', message: expect.stringMatching(/division by zero/) });
  });

  it('folds constants per field: a constant field is a valid range end next to a live one', () => {
    const p = program('input r = 1 in 0..5\nlimits = { max: 100, step: r }\ninput n = 5 in 0..limits.max');
    expect(p.diagnostics).toEqual([]);
    expect(p.inputs.find(i => i.name === 'n')?.range).toEqual({ min: 0, max: 100 });
  });

  it('rejects a live field as a range end, naming the input behind it', () => {
    const text = 'input r = 1 in 0..5\nlimits = { max: 100, step: r }\ninput n = 5 in 0..limits.step';
    const e = onlyError(text);
    expect(e.message).toMatch(/depends on.*"r"/);
    expect(e.span).toMatchObject({ start: at(text, 'limits.step'), line: 3 });
  });

  it('recomputes a field when its input changes, and only what depends on it', () => {
    const p = program('input r = 1 in 0..5\nrec = { a: r * 2, b: 7 }\nx = rec.a\ny = rec.b');
    const s = createSession(p);
    const changed: string[][] = [];
    s.subscribe(c => changed.push([...c].sort()));
    s.set('r', 3);
    expect(s.get('x')).toEqual(num(6));
    expect(changed).toEqual([['r', 'rec.a', 'x']]);
  });

  it('keeps the record\'s source dependencies on every field, and each field\'s own after simplification (#300 review)', () => {
    const p = program('input rate = 5 in 0..20\nlimits = { max: 100, step: rate }');
    const source = (name: string) => (p.source ?? p).definitions.find(d => d.name === name)?.deps;
    expect(source('limits.max')).toEqual(new Set(['rate']));
    expect(p.definitions.find(d => d.name === 'limits.max')?.deps).toEqual(new Set());
    expect(createSession(p).compile('limits.max').constant).toBe(100);
  });

  it('compiles bindings that read fields', () => {
    const p = program('input r = 1 in 0..5\nrec = { a: r * 2 }');
    const s = createSession(p);
    const c = s.compile('rec.a + { k: 1 }.k');
    expect(c.diagnostics).toEqual([]);
    expect(c.deps).toEqual(new Set(['rec.a']));
    s.set('r', 2);
    expect(c.evaluate()).toEqual(num(5));
    expect(s.compile('{ lim: 10 }.lim').constant).toBe(10);
  });
});

describe('diagnostics', () => {
  it('a record where a number is needed names a field', () => {
    const text = 'a = { x: 1, y: 2 }\nb = a + 1';
    const e = onlyError(text);
    expect(e.message).toBe('"a" is a record { x, y }; use a field, such as a.x');
    expect(e.span).toMatchObject({ start: at(text, 'a +'), end: at(text, 'a +') + 1, line: 2, column: 5 });
  });

  it.each([
    ['b = { x: 1 } * 2', /this is a record \{ x \}/],
    ['b = sqrt({ x: 1 })', /record/],
    ['b = if({ x: 1 }, 1, 2)', /record/],
    ['b = -{ x: 1 }', /record/],
  ])('rejects a record as a number: %s', (text, message) => {
    const e = onlyError(text);
    expect(e.message).toMatch(message);
    expect(e.span.start).toBe(at(text, '{'));
  });

  it('an unknown field names the shape and a close match, at the field name', () => {
    const text = 'a = { age: 1, income: 2 }\nb = a.agee';
    const e = onlyError(text);
    expect(e.message).toBe('"a" has no field "agee"; did you mean "age"? It has age, income');
    expect(e.span).toMatchObject({ start: at(text, 'agee'), end: at(text, 'agee') + 4, line: 2 });
  });

  it('an unknown field with no close match lists the fields', () => {
    expect(onlyError('b = { x: 1 }.something').message).toBe('the record has no field "something"; It has x');
  });

  it('a field read on a number', () => {
    const text = 'n = 5\nb = n.x';
    const e = onlyError(text);
    expect(e.message).toMatch(/"n" is a number, not a record/);
    expect(e.span).toMatchObject({ start: at(text, 'n.x'), line: 2 });
  });

  it('a duplicate field, at the second one', () => {
    const text = 'a = { x: 1, x: 2 }';
    const e = onlyError(text);
    expect(e.message).toMatch(/already in this record/);
    expect(e.span.start).toBe(at(text, 'x', 1));
  });

  it('a reserved word as a field name', () => {
    const text = 'a = { if: 1 }';
    expect(onlyError(text)).toMatchObject({ message: expect.stringMatching(/reserved/), span: { start: at(text, 'if') } });
  });

  it('more than 64 fields', () => {
    const fields = Array.from({ length: 65 }, (_, i) => `f${i}: ${i}`).join(', ');
    const text = `a = { ${fields} }`;
    expect(onlyError(text)).toMatchObject({ message: expect.stringMatching(/at most 64 fields/), span: { start: at(text, 'f64') } });
    expect(errors(program(`a = { ${fields.slice(0, fields.lastIndexOf(','))} }`).diagnostics)).toEqual([]);
  });

  it('fields separated by ";" or missing a separator', () => {
    expect(onlyError('a = { x: 1; y: 2 }').message).toMatch(/separated by ","/);
    expect(onlyError('a = { x: 1 y: 2 }').message).toMatch(/expected "," or "}"/);
    expect(onlyError('a = { x: 1,').message).toMatch(/missing "}"/);
  });

  it('if branches with different fields, at the differing branch', () => {
    const text = 'input c = 1 in 0..1\na = if(c, { x: 1 }, { y: 2 })';
    const e = onlyError(text);
    expect(e.message).toMatch(/different fields: \{ x \} and \{ y \}/);
    expect(e.span.start).toBe(at(text, '{ y'));
  });

  it('if branches mixing a record and a number', () => {
    expect(onlyError('input c = 1 in 0..1\na = if(c, { x: 1 }, 2)').message).toMatch(/all be records with the same fields, or all numbers/);
  });

  it('a record defined in terms of itself', () => {
    const text = 'a = { x: a.x }';
    expect(onlyError(text)).toMatchObject({ message: '"a" can\'t refer to itself', span: { start: at(text, 'a.x') } });
  });

  it('a record local used before its definition, and repeated', () => {
    const text = 't = { u = s.p; s = { p: 2 }; u }';
    expect(onlyError(text)).toMatchObject({ message: expect.stringMatching(/used before its definition/), span: { start: at(text, 's.p') } });
    const twice = 't = { s = 1; s = { p: 2 }; s.p }';
    expect(onlyError(twice)).toMatchObject({ message: expect.stringMatching(/already defined/), span: { start: at(twice, 's', 1) } });
  });

  it('a record local named like a parameter', () => {
    const text = 'fn f(s) { s = { p: 2 }; s.p }';
    expect(errors(program(text).diagnostics).map(d => d.message)).toContain('"s" is already a parameter of f');
  });

  it('warns once about an unused record local', () => {
    const text = 't = { s = { p: 2, q: 3 }; 7 }';
    const w = warnings(program(text).diagnostics);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ message: 'the local "s" is not used by the block\'s result', span: { start: at(text, 's') } });
    expect(warnings(program('t = { s = { p: 2, q: 3 }; s.p }').diagnostics)).toEqual([]);
  });

  it('does not support records through functions, with or == yet', () => {
    expect(onlyError('fn f(x) { { r: x } }').message).toMatch(/functions can't return records yet/);
    const text = 'a = { x: 1 }\nfn f(x) { x }\nb = f(a)';
    expect(onlyError(text)).toMatchObject({ message: 'records can\'t be passed to a function yet', span: { start: at(text, 'a)') } });
    expect(onlyError('a = { x: 1 }\nb = a == a').message).toMatch(/can't be compared yet/);
  });

  it('checks the fields a literal access does not read, without evaluating them (#300 review)', () => {
    const later = 'x = { bad: later, good: 2 }.good\nlater = 1';
    expect(onlyError(later)).toMatchObject({ message: expect.stringMatching(/used before it is defined/), span: { start: at(later, 'later') } });
    expect(onlyError('x = { bad: nope(), good: 2 }.good').message).toMatch(/unknown function "nope"/);
    expect(onlyError('x = { bad: sqrt(), good: 2 }.good').message).toMatch(/sqrt takes 1 argument/);
    expect(onlyError('x = { a: { p: zz }, b: 1 }.b').message).toMatch(/unknown name "zz"/);
    expect(onlyError('x = if(1, { a: zz, b: 1 }, { a: 2, b: 3 }).b').message).toMatch(/unknown name "zz"/);
    // Still lazy and still constant: unread fields are checked, never evaluated, and add no dependency.
    const p = program('input r = 1 in 0..5\nx = { t = 1; { a: t, b: 2, c: 1/0 }.b }\ninput n = 1 in 0..{ max: 100, step: r }.max');
    expect(p.diagnostics).toEqual([]);
    expect(value(p, 'x')).toEqual(num(2));
    expect(p.definitions.find(d => d.name === 'x')?.deps).toEqual(new Set());
    expect(createSession(p).compile('{ a: r, b: 2 }.b').constant).toBe(2);
  });

  it('a field read on a built-in constant, unless a document record shadows it (#300 review)', () => {
    expect(onlyError('x = pi.missing').message).toMatch(/"pi" is a number, not a record/);
    expect(onlyError('x = { a: pi }.a.missing').message).toMatch(/is a number, not a record/);
    const p = program('x = 1');
    expect(parseExpression(p, 'pi.missing').diagnostics[0]?.message).toMatch(/"pi" is a number, not a record/);
    const shadowed = program('pi = { v: 3 }\nx = pi.v');
    expect(errors(shadowed.diagnostics)).toEqual([]);
    expect(value(shadowed, 'x')).toEqual(num(3));
  });

  it('a call to a record local that hides a function (#300 review)', () => {
    const text = 'fn f(x) { x + 1 }\ny = { f = { a: 3 }; f(2) }';
    expect(onlyError(text)).toMatchObject({ message: '"f" is a record here, not a function', span: { start: at(text, 'f(2)') } });
    const before = 'fn f(x) { x + 1 }\ny = { u = f(2); f = { a: 3 }; u }';
    expect(onlyError(before)).toMatchObject({ message: '"f" is a record here, not a function', span: { start: at(before, 'f(2)') } });
  });

  it('reports a name used before a record defines it', () => {
    const text = 'b = a.x\na = { x: 1 }';
    expect(onlyError(text).message).toMatch(/used before it is defined/);
  });

  it('a repeated record name is reported once, as already defined', () => {
    const p = program('a = { x: 1 }\na = { x: 2 }\nb = a.x');
    expect(errors(p.diagnostics).map(d => d.message)).toEqual([expect.stringMatching(/already defined/)]);
    expect(value(p, 'b')).toEqual(num(1));
  });

  it('a binding that is a whole record', () => {
    const p = program('s = { age: 25, income: 1 }');
    const r = parseExpression(p, 's');
    expect(r.diagnostics.map(d => d.message)).toEqual(['"s" is a record { age, income }; use a field, such as s.age']);
    expect(parseExpression(p, 's.agee').diagnostics[0]?.message).toMatch(/did you mean "age"/);
  });

  it('limits the numeric fields of a record, nested ones included', () => {
    const wide = (inner: string) => `{ ${Array.from({ length: 64 }, (_, i) => `f${i}: ${inner}`).join(', ')} }`;
    // 64 × 64 × 64 fields from three short lines: refused at the record that passes the limit, quickly.
    const text = `a = ${wide('1')}\nb = ${wide('a')}\nc = ${wide('b')}\nd = c.f1.f2.f3`;
    const started = performance.now();
    const p = program(text);
    expect(performance.now() - started).toBeLessThan(2000);
    // Reported once, at b; reading through it adds no further errors.
    expect(errors(p.diagnostics).map(d => [d.message, d.span.line])).toEqual([[expect.stringMatching(/4096 numeric fields in all.*limit 2000/), 2]]);
    expect(evaluate(p).get('d')).toMatchObject({ kind: 'error' });
  });

  it('keeps an expression that projects through a large block bounded', () => {
    // 64 fields, each read through a block whose local is itself large: resolution stays within its node limit.
    const fields = Array.from({ length: 64 }, (_, i) => `f${i}: t + ${i}`).join(', ');
    const big = `max(${Array.from({ length: 2000 }, () => '1').join(', ')})`;
    const p = program(`r = { t = ${big}; { ${fields} } }`);
    expect(errors(p.diagnostics).map(d => d.message)).toEqual([expect.stringMatching(/too large once its record fields are resolved/)]);
  });
});
