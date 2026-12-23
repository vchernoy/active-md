/* A call to a document function with an error never runs the built-in of the same name (#675). */
import { describe, expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'b', text }]);
const errors = (text: string) => program(text).diagnostics.filter(d => d.severity === 'error').map(d => [d.message, d.span.line, d.span.column]);
/** Each array built-in's name with a call it would take. */
const CALLS = [
  ['sum', 'sum([1, 2])', 'a'], ['len', 'len([1, 2])', 'a'], ['mean', 'mean([1, 2])', 'a'], ['range', 'range(1, 3)', 'a, b'],
  ['isNone', 'isNone(1)', 'a'], ['text', 'text(1, "plain")', 'a, b'], ['join', 'join("a", "b")', 'a, b'],
] as const;

describe.each([
  ['the body has a wrong type', 'a + "s"', 'a number is needed here; this is a string (to join text, write join("a", "b"); for a number, text(x, "plain"))'],
  ['the body does not parse', 'a.', 'expected a field name after "."'],
])('a function with an error: %s', (_, body, message) => {
  it.each([...CALLS, ['other', 'other([1, 2])', 'a'] as const])('%s', (name, call, params) => {
    const text = `fn ${name}(${params}) ${body}\nx = ${call}\nfn g(v) ${call}\ny = g(1)\nz = x + 1`;
    // Only the function's own error is reported.
    expect(errors(text).map(e => e[0])).toEqual([message]);
    const s = createSession(program(text));
    expect(s.get('x')).toEqual({ kind: 'error', message: `depends on an error in ${name}`, span: expect.objectContaining({ line: 2, column: 5 }) });
    expect(s.get('y')).toMatchObject({ kind: 'error', message: `depends on an error in ${name} (in g, called on line 4)` });
    expect(s.get('z')).toMatchObject({ kind: 'error', message: 'depends on an error in x' });
    // In an expression of the page, and in a table's rows.
    const view = s.compileDisplay(call);
    expect(view.diagnostics).toEqual([]);
    expect(view.evaluate()).toEqual({ kind: 'error', message: `depends on an error in ${name}`, span: expect.objectContaining({ column: 1 }) });
    const rows = s.compileRows({ rows: '[1, 2]', cells: [`${call} == ${call}`] });
    expect(rows.evaluate(2).cells[0]?.[0]).toMatchObject({ kind: 'error', message: `depends on an error in ${name}` });
  });
});

describe('a function whose body reads an unknown name', () => {
  it.each([
    ['fn text(x, y) x + zz\na = text(1, "plain")', 'text'], ['fn isNone(x) x + zz\na = isNone(1)', 'isNone'],
    ['fn join(x) x + zz\na = join()', 'join'], ['fn sum(x) x + zz\na = sum(1)', 'sum'], ['fn range(x) x + zz\na = range(1)', 'range'],
  ])('%s', (text, name) => {
    expect(errors(text).map(e => e[0])).toEqual(['unknown name "zz"']);
    expect(createSession(program(text)).get('a')).toEqual({ kind: 'error', message: `depends on an error in ${name}`, span: expect.objectContaining({ line: 2, column: 5 }) });
  });

  it('has the same messages with an array built-in\'s name as with any other', () => {
    const text = (f: string) => `fn ${f}(x) x + zz
a = ${f}(1)
b = ${f}("s")
c = ${f}()
d = ${f}([1, 2]) + 1
xs = [${f}(1), 2]
r = {n: ${f}(2), t: 1}
s = sqrt(r.n)
input i = 1 in 0..${f}(2)
input j = 1 in [1, ${f}(2)]
assert ${f}(1) == 2`;
    const all = (f: string) => {
      const p = program(text(f)), s = createSession(p);
      return JSON.stringify([p.diagnostics, [...p.names.keys()].filter(n => n !== f).map(n => [n, s.get(n)])]).replaceAll(f, '…');
    };
    for (const name of ['len', 'sum']) expect(all(name)).toBe(all('foo'));
  });
});

describe('a call where the built-in would take something else (#675)', () => {
  it('leaves the type of a parameter open in another function', () => {
    // Read as the built-in, `sum(x)` would make `x` an array and `text(x, "plain")` a string.
    expect(errors('fn sum(x) x + zz\nfn g(x) sum(x)\na = g(1)')).toEqual([['unknown name "zz"', 1, 15]]);
    expect(errors('fn text(x, y) x.\nfn g(x) text(x, "plain") + 1\na = g("s")')).toEqual([['expected a field name after "."', 1, 16]]);
  });
});

describe('a function above a module that calls it', () => {
  // A module can't call the document's functions. One that doesn't parse is still the one named, never the built-in.
  it.each(['x', 'x + zz', 'x.'])('is unknown in the module: %s', body => {
    const text = (fn: string, call: string) => `fn ${fn}(x) ${body}\nmodule m {\n  v = ${call}\n  export { v }\n}\na = m.v`;
    expect(errors(text('text', 'text(1, "int")'))).toContainEqual(['unknown function "text" in module "m"', 3, 7]);
    // As a function with any other name.
    expect(errors(text('text', 'text(1)')).map(e => e[0])).toEqual(errors(text('foo', 'foo(1)')).map(e => `${e[0]}`.replace('foo', 'text')));
    expect(createSession(program(text('text', 'text(1, "int")'))).get('a')).toMatchObject({ kind: 'error' });
  });
});

describe('what stays', () => {
  it('runs the built-in above the document\'s own function, and where a value has the name', () => {
    // A document that is valid today keeps its values, as `sum = 5` and `sum([1])` do.
    const s = createSession(program('xs = [1, 2]\na = sum(xs)\nfn sum(x) x * 10\nb = sum(4)\nlen = 5\nc = len(xs)\nfn mean(x) mean(x) + 1\nd = mean(xs)'));
    expect(s.program.diagnostics).toEqual([]);
    expect(['a', 'b', 'c', 'd'].map(n => s.get(n))).toEqual([3, 40, 2, 2.5].map(value => ({ kind: 'value', value })));
  });

  it('runs the built-in where a value of that name has an error', () => {
    expect(createSession(program('sum = zz\na = sum([1, 2])')).get('a')).toEqual({ kind: 'value', value: 3 });
  });

  it('says that min and max can\'t be redefined, and keeps them', () => {
    const text = 'fn min(a) a\nx = min([3, 2])';
    expect(errors(text)).toEqual([['"min" is a built-in function and can\'t be redefined', 1, 4]]);
    expect(createSession(program(text)).get('x')).toEqual({ kind: 'value', value: 2 });
  });
});
