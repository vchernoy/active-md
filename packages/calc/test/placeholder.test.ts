/*
 * `_` is a placeholder (#818): it stands where the rules need a name and binds nothing: "a value is
 * here, I don't use it". Allowed for parameters, loop elements and the value of a record pattern's
 * field; reading or defining it is an error. Spans are asserted exactly.
 */
import { describe, expect, it } from 'vitest';
import { createSession, parse, type Diagnostic } from '../src/index.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(d => d.severity === 'error');
const get = (text: string, name = 'd') => createSession(program(text)).get(name);
const num = (v: number) => ({ kind: 'value', value: v });
function span(text: string, needle: string, nth = 0) {
  let i = -1;
  for (let k = 0; k <= nth; k++) {
    i = text.indexOf(needle, i + 1);
    if (i < 0) throw new Error(`test bug: "${needle}" #${nth} not in ${JSON.stringify(text)}`);
  }
  const lineStart = text.lastIndexOf('\n', i - 1) + 1;
  return { block: 'r', start: i, end: i + needle.length, line: text.slice(0, i).split('\n').length, column: i - lineStart + 1 };
}
const onlyError = (text: string, message: string, needle: string, nth = 0) =>
  expect(errors(program(text).diagnostics), text).toEqual([expect.objectContaining({ message, span: span(text, needle, nth) })]);

describe('_ as a parameter', () => {
  it('takes an argument it never reads, with no warning, and may repeat', () => {
    const text = 'fn f(_, k) k * 2\nfn g(_, _, z) z\nd = f(1 / 0, 3) + g(1, 2, 4)';
    expect(program(text).diagnostics).toEqual([]);
    // The argument is lazy: never evaluated, so its division by zero never happens.
    expect(get(text)).toEqual(num(10));
  });

  it('still counts toward the arity', () => {
    const text = 'fn f(_) 1\nd = f()';
    expect(errors(program(text).diagnostics).map(d => d.message)).toEqual(['f takes 1 argument, got 0']);
  });
});

describe('_ as a loop element', () => {
  it('stays "_" in the messages about the loop (#858)', () => {
    const cases: [string, string, string, number?][] = [
      ['d = for _ of [1] do 1', 'expected "in" after "for _": for _ in array do expression', 'of'],
      ['d = for _ in [1] 1', 'expected "do": for _ in array do expression, or for _ in array { … }', '1', 1],
      ['d = for _ in { [1] } { 2 }', 'expected "do": "{" right after "}" needs it, for _ in array do { … }', '{', 1],
      ['d = fold s = 1 for _ of [1] do s', 'expected "in" after "for _": fold s = initial for _ in array do step', 'of'],
      ['d = scan { a } = { a: 1 } for _ in [1] { a: 1 }', 'expected "do" before the step: scan { … } = initial for _ in array do step', '{', 2],
    ];
    for (const [text, message, needle, nth] of cases) onlyError(text, message, needle, nth);
  });

  it('repeats for each element of the source', () => {
    expect(get('d = for _ in range(1, 3) do 100')).toEqual({ kind: 'array', items: [100, 100, 100] });
    expect(get('d = fold s = 1000 for _ in range(1, 3) do s * 2')).toEqual(num(8000));
    expect(get('d = scan s = 1 for _ in [7, 8] do s + 1')).toEqual({ kind: 'array', items: [2, 3] });
    expect(program('d = sum(for _ in range(1, 4) do 1)').diagnostics).toEqual([]);
  });

  it('is not the state of fold or scan', () => {
    onlyError('d = fold _ = 0 for x in [1] do 1', 'the state is read by each step, so it needs a name: fold s = initial for x in array do step', '_');
  });
});

describe('a fold or scan state pattern needs a readable name (#843)', () => {
  it('rejects a state pattern of placeholders only, like fold _', () => {
    const usage = 'fold s = initial for x in array do step';
    onlyError('d = fold { t: _ } = { t: 1 } for _ in range(1, 3) do { t: 1 }', `the state is read by each step, so it needs a name: ${usage}`, '{ t: _ }');
    onlyError('d = scan { t: _ } = { t: 1 } for _ in range(1, 3) do { t: 1 }', 'the state is read by each step, so it needs a name: scan s = initial for x in array do step', '{ t: _ }');
    onlyError('d = fold { a: _, b: _ } = { a: 1, b: 2 } for _ in [1] do { a: 1, b: 2 }', `the state is read by each step, so it needs a name: ${usage}`, '{ a: _, b: _ }');
    onlyError('d = fold { p: { t: _ } } = { p: { t: 1 } } for _ in [1] do { p: { t: 1 } }', `the state is read by each step, so it needs a name: ${usage}`, '{ p: { t: _ } }');
  });

  it('accepts a state pattern that binds one name, with placeholders for the rest', () => {
    const text = 'd = fold { s, t: _ } = { s: 1, t: 5 } for x in [1, 2] do { s: s + x, t: 5 }\nr = d.s';
    expect(program(text).diagnostics).toEqual([]);
    expect(get(text, 'r')).toEqual(num(4));
  });
});

describe('_ as the value of a record pattern field', () => {
  it('requires the field without binding or evaluating it', () => {
    const top = 'p = { x: 1, y: 2 }\n{ x, y: _ } = p\nd = x';
    expect(program(top).diagnostics).toEqual([]);
    expect(get(top)).toEqual(num(1));
    // Never evaluated, so the division by zero never happens.
    expect(get('p = { x: 1, y: 1 / 0 }\nd = { { x, y: _ } = p; x }\nk = { x: 2, y: 1 / 0 }\n{ x: kx, y: _ } = k\nm = kx')).toEqual(num(1));
    expect(get('p = { x: 1, y: 1 / 0 }\n{ x: px, y: _ } = p\nd = px')).toEqual(num(1));
    expect(get('pts = [{ x: 1, y: 10 }, { x: -2, y: 20 }]\nd = for { x, y: _ } in pts do x')).toEqual({ kind: 'array', items: [1, -2] });
    expect(get('fn dist({ x, y: _ }) x * 2\nd = dist({ x: 1, y: 5 })')).toEqual(num(2));
    // A field named "_" is still a field.
    expect(get('p = { _: 1, y: 2 }\n{ _: _, y } = p\nd = y')).toEqual(num(2));
  });

  it('reports a missing field at the field, or at the argument', () => {
    onlyError('p = { x: 1 }\n{ x, y: _ } = p', '"p" has no field "y"; did you mean "x"? It has x', 'y');
    onlyError('p = { x: 1, y: 2 }\n{ x, y: _, z: _ } = p', '"p" has no field "z"; did you mean "x"? It has x, y', 'z');
    onlyError('fn dist({ x, y: _ }) x * 2\nd = dist({ x: 1 })', 'argument 1 of dist has no field "y"', '{ x: 1 }');
    onlyError('pts = [{ x: 1 }]\nd = for { x, y: _ } in pts do x', 'the record has no field "y"; did you mean "x"? It has x', 'y');
  });

  it('adds no dependencies, names or warnings', () => {
    const p = program('input n = 1 in 0..5\np = { x: 2, y: n }\n{ x, y: _ } = p\nd = x');
    expect(p.diagnostics).toEqual([]);
    expect(p.definitions.find(d => d.name === 'x')!.deps.size).toBe(0);
    expect([...p.names.keys()].some(name => name.includes('#') || name === '_')).toBe(false);
    expect(program('fn f({ x, y: _ }) x\nd = f({ x: 1, y: 2 })').diagnostics).toEqual([]);
  });

  it('needs a field name, and a statement pattern needs a real name', () => {
    onlyError('p = { x: 1, y: 2 }\n{ x, _ } = p', 'write the field\'s name before "_": { x, y: _ }', '_');
    onlyError('pts = [{ x: 1, y: 2 }]\nd = for { x, _ } in pts do x', 'write the field\'s name before "_": { x, y: _ }', '_');
    onlyError('p = { x: 1, y: 2 }\n{ y: _ } = p', 'the pattern defines no names', '{ y: _ }');
    onlyError('p = { x: 1, y: 2 }\nd = { { y: _ } = p; 1 }', 'the pattern defines no names', '{ y: _ }');
  });
});

describe('_ is not a name', () => {
  it('has no value', () => {
    onlyError('d = _ + 1', '"_" is a placeholder and has no value', '_');
    onlyError('d = for _ in [1, 2] do _', '"_" is a placeholder and has no value', '_', 1);
    onlyError('fn f(_) _\nd = f(1)', '"_" is a placeholder and has no value', '_', 1);
  });

  it('can\'t be defined', () => {
    const message = '"_" is a placeholder; give the value a name';
    for (const text of ['_ = 1', 'input _ = 1 in 0..5', 'fn _(a) a', 'd = { _ = 1; 2 }', 'p = { x: 1 }\n{ x: _x, x: y } = p\nk = { _ = 1; 2 }']) {
      const found = errors(program(text).diagnostics);
      expect(found.map(d => d.message), text).toEqual([message]);
    }
    // A definition of "_" doesn't define it: a later read still says it has no value.
    expect(errors(program('_ = 1\nd = _').diagnostics).map(d => d.message)).toEqual([message, '"_" is a placeholder and has no value']);
  });

  it('leaves field names alone', () => {
    expect(get('r = { _: 1 }\nd = r._')).toEqual(num(1));
    expect(get('r = { _: 1, b: 2 }\nd = (r with { _: 5 })._')).toEqual(num(5));
  });
});

describe('hidden binder names stay out of the host API (#842)', () => {
  const text = 'fn dist({ x, y }, _, k) x * k + y\nfn pick(_, _, z) z\nd = dist({ x: 1, y: 2 }, 0, 10)\nw = pick(1, 2, 3)';

  it('lists the authored arity in params: names, "_" and "{ … }"', () => {
    const p = program(text);
    expect(p.diagnostics).toEqual([]);
    expect(p.functions?.get('dist')?.params).toEqual(['{ … }', '_', 'k']);
    expect(p.functions?.get('pick')?.params).toEqual(['_', '_', 'z']);
    expect(p.functions?.get('dist')?.paramSpans).toHaveLength(3);
  });

  it('keeps the lowered names internal, and evaluation still works', () => {
    const p = program(text);
    expect(p.functions?.get('dist')?.binders.map(b => b.startsWith('#'))).toEqual([true, true, false]);
    const s = createSession(p);
    expect(s.get('d')).toEqual(num(12));
    expect(s.get('w')).toEqual(num(3));
  });

  it('shows no "#" name in functions, names, diagnostics or values', () => {
    const p = program(`${text}\nfn bad({ a }, _) 1`);
    const shown = [...(p.functions?.values() ?? [])].flatMap(f => f.params);
    expect(shown.filter(n => n.includes('#'))).toEqual([]);
    expect([...p.names.keys()].filter(n => n.includes('#'))).toEqual([]);
    expect(JSON.stringify(p.diagnostics)).not.toContain('#');
    const s = createSession(p);
    expect(JSON.stringify([s.get('d'), s.get('w')])).not.toContain('#');
  });
});
