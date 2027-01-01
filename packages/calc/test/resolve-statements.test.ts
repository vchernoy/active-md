import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/document-parser.js';
import { checkDefinitionSize, createDocumentTypes } from '../src/document-types.js';
import { resolveStatements } from '../src/resolve-statements.js';
import type { Statement } from '../src/statement.js';
import { DEFAULT_LIMITS, type Diagnostic, type Expr } from '../src/types.js';

const read = (text: string) => parseDocument([{ id: 'c', text }], DEFAULT_LIMITS, undefined).statements;
const resolve = (text: string) => resolveStatements(read(text), new Map());
const shape = (s: Statement): string => `${s.kind} ${s.name}`;
const last = (text: string): Statement => resolve(text).statements.at(-1)!;
const errors = (text: string): string[] => {
  const s = last(text);
  return s.kind === 'broken' ? [s.error, ...(s.more ?? [])].map(d => d.message) : [];
};
const num = (value: number): Expr => ({ kind: 'num', value, span: { block: 'c', start: 0, end: 1, line: 1, column: 1 } });

describe('resolving records', () => {
  it('makes one statement per field, and arrays of their own', () => {
    const { statements, diagnostics, untyped } = resolve('r = { a: 1, b: { c: 2, s: "x" }, xs: [1, 2] }\nq = r.b\ntotal = q.c + r.a\nys = r.xs\ns = r.b.s');
    expect(statements.map(shape)).toEqual(['record r', 'value r.a', 'value r.b.c', 'value r.b.s', 'array r.xs', 'record q', 'value q.c', 'value q.s', 'value total', 'array ys', 'value s']);
    expect(statements[0]).toMatchObject({ nested: [['r.b', expect.any(Map)]] });
    expect(statements[3]).toMatchObject({ record: 'r', string: true });
    expect(statements[4]).toMatchObject({ record: 'r', type: 'array' });
    expect(statements.at(-1)).toMatchObject({ string: true });
    expect([diagnostics, untyped.size]).toEqual([[], 0]);
  });

  it('breaks a statement with all its problems, and its readers stay quiet', () => {
    const { statements, untyped } = resolve('r = { a: 1 }\nx = r.b + r.c\ny = x.z\nz = y + 1');
    expect(statements.slice(2).map(shape)).toEqual(['broken x', 'value y', 'value z']);
    expect(statements[2]).toMatchObject({ error: { message: expect.stringContaining('"b"') }, more: [{ message: expect.stringContaining('"c"') }] });
    expect([...untyped]).toEqual(['y']);
  });

  it('gives a function its signature, or none', () => {
    expect(last('fn f(r) r.a + 1')).toMatchObject({ kind: 'function', signature: expect.anything() });
    expect(last('fn f(r) { a: r.a }.b')).toMatchObject({ kind: 'broken', function: true });
    expect(errors('fn f(r) { a: r.a }.b\nx = f({ c: 1 })')).toEqual([]);
  });

  it('takes an assertion as a number and reports its problems at once', () => {
    const { statements, diagnostics } = resolve('r = { a: 1 }\nassert r.a\nassert r');
    expect(statements.slice(2).map(s => s.kind === 'assert' && s.failed === true)).toEqual([false, true]);
    expect(diagnostics).toHaveLength(1);
  });

  it('resolves only the first statement of a name, except for the checks of its pattern', () => {
    expect(last('r = { a: 1 }\nr = { a: 2 }.b')).toMatchObject({ kind: 'value' });
    expect(last('r = { a: 1 }\nx = 1\n{ a: x, b: _ } = r')).toMatchObject({ kind: 'broken', name: 'x', error: { message: expect.stringContaining('"b"') } });
  });

  it('puts the problems of a pattern in the order they are written', () => {
    const text = 'r = { a: 1 }\n{ c: _, b } = r';
    const s = last(text);
    expect(s.kind === 'broken' && [s.error, ...(s.more ?? [])].map(d => text.slice(d.span.start, d.span.end))).toEqual(['c', 'b']);
  });

  it('checks that a binding has the type of its default', () => {
    const module = 'module m { input n = 1\n input xs = [1]\n t = n + sum(xs)\n export { t } }\n';
    expect(errors(`${module}module a = m with { n: "x" }`)).toEqual([expect.stringMatching(/^binding "a::n" must match its default: /)]);
    expect(errors(`${module}module a = m with { xs: [2, 3] }`)).toEqual([]);
  });
});

describe('resolving an input', () => {
  it.each([
    ['input x = 1 in 0..2', { range: { min: { value: 0 }, max: { value: 2 } } }],
    ['ds = [1, 2]\ninput x = 1 in ds', { domain: { kind: 'arrayRef' } }],
    ['input x = "a" in ["a", "b"]', { text: true }],
    ['input x = [1, 2] in 0..5', { cell: {}, range: {} }],
    ['input x = []', { cell: {} }],
    ['input x = { a: 1, b: "t", c: [1] }', { template: { type: expect.any(Map) } }],
    ['input x = ["a"] in ["a", "b"]', { template: { type: 'strings' } }],
    ['input x = [[1], []]', { template: { type: { of: 'array' } } }],
  ])('%s', (text, expected) => { expect(last(text)).toMatchObject({ kind: 'input', ...expected }); });

  it.each([
    ['input x = 1 in "a"', 'a domain is a list of numbers, such as in [10, 15, 20], or a range in a..b; this is a string'],
    ['input x = 1 in []', 'a domain needs at least one value'],
    ['input x = 1 in ["a"]', 'a domain is a list of numbers; this is an array of strings'],
    ['input x = "a" in [1]', 'a string domain needs a list of strings'],
    ['input x = "a" in 0..1', 'a string input needs a string constraint or a list of strings'],
    ['input x = { a: 1 } in 0..1', 'a numeric range cannot constrain a record input'],
    ['input x = { a: 1 } in [{ b: 1 }]', 'a domain cannot constrain a record input unless it lists records of the same shape'],
    ['input x = [{ a: 1 }] in [{ a: 1 }]', 'a domain cannot constrain a structured array input'],
    ['ds = [1]\ninput x = ds', 'an array input\'s default is written as a list of constants, such as [10, 20] or []'],
  ])('%s: %s', (text, message) => { expect(errors(text)).toContain(message); });

  it('says nothing about a list that reads a name with an error', () => {
    for (const list of ['[nosuch]', 'bad', '[bad]']) expect([list, last(`bad = { a: 1 }.b\ninput x = "a" in ${list}`).kind]).toEqual([list, 'input']);
  });
});

describe('the types of a document', () => {
  it('keep a name\'s type, an array\'s length and cell, and a function\'s signature', () => {
    const types = createDocumentTypes(new Map());
    const cell = {};
    types.define('n', 'number');
    types.defineArray('xs', 'array', cell, 3);
    types.defineArray('ys', 'strings', {});
    types.defineFunction('bad', null);
    expect(['n', 'xs', 'bad', 'nosuch'].map(types.typeOf)).toEqual(['number', 'array', 'unknown', undefined]);
    expect([types.cellOf('xs') === cell, types.cellOf('n'), types.lengthOf('xs'), types.lengthOf('ys')]).toEqual([true, undefined, 3, undefined]);
    expect([types.signatureOf('bad'), types.signatureOf('n')]).toEqual([null, undefined]);
    expect([types.literalType(5), types.literalType({ key: 'xs' }), types.literalType({ key: 'nosuch' }), types.literalType({ key: 'xs', declared: 'strings' })]).toEqual(['number', 'array', 'unknown', 'strings']);
  });

  it('bound the size of a definition', () => {
    let e = num(1);
    for (let i = 0; i < 20; i++) e = { kind: 'bin', op: '+', left: e, right: e, span: e.span };
    const problems: Diagnostic[] = [];
    checkDefinitionSize({ name: 'x', nameSpan: e.span }, [num(1)], problems);
    expect(problems).toEqual([]);
    checkDefinitionSize({ name: 'x', nameSpan: e.span }, [e], problems);
    expect(problems.map(d => d.message)).toEqual([expect.stringMatching(/^"x" is too large once its record fields are resolved/)]);
  });
});
