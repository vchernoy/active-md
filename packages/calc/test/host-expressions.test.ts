import { describe, expect, it } from 'vitest';
import { parseExpression, parseRowExpression } from '../src/host-expressions.js';
import { parse } from '../src/parser.js';
import { DEFAULT_LIMITS } from '../src/types.js';

const program = parse([{ id: 'c', text: `input a = 1
input xs = [1, 2]
r = { p: a, q: "t" }
ys = for x in xs do x * a
rows = [{ v: 1 }, { v: 2 }]
zs = [[1], [2]]
ws = ["u", "v"]
n = if a > 1 then 1 else none
k = 5
fn f(x) x + sum(ys)
bad = nosuch` }]);

describe('a binding', () => {
  const read = (text: string, { constants, display, missing, maxDepth = DEFAULT_LIMITS.maxDepth }: { constants?: Record<string, number>; display?: boolean; missing?: boolean; maxDepth?: number } = {}) =>
    parseExpression(program, text, 'e', { ...DEFAULT_LIMITS, maxDepth }, constants && new Map(Object.entries(constants)), display, missing);
  const errors = (text: string, options?: Parameters<typeof read>[1]) => read(text, options).diagnostics.map(d => d.message);

  it('reads over lines, and depends on what it reads', () => {
    expect(read('a +\n\n r.p')).toMatchObject({ expr: { kind: 'bin' }, diagnostics: [] });
    expect([...read('k * 2 + a').deps]).toEqual(['a']);
    expect([...read('k * 2 + a').sourceDeps]).toEqual(['k', 'a']);
    expect(read('{ t = a\n u = t; u }').diagnostics).toEqual([]);
  });

  it('is a number, or a string or a missing number where the host shows one', () => {
    expect(read('r.q', { display: true })).toMatchObject({ string: true, diagnostics: [] });
    expect(errors('r.q')).toHaveLength(1);
    expect(errors('r')).toHaveLength(1);
    expect(errors('n')).toEqual([expect.stringContaining('a value is needed here')]);
    expect(read('n', { missing: true })).toMatchObject({ missing: true, diagnostics: [] });
    expect(read('a', { missing: true })).not.toHaveProperty('missing');
  });

  it('puts the host\'s constants in the place of names, but not of locals', () => {
    expect(read('a + { k = 3; k }', { constants: { a: 7, k: 100 } }).expr).toMatchObject({ kind: 'num', value: 10 });
    expect(read('xs', { constants: { xs: 4 } }).expr).toMatchObject({ value: 4 });
    expect([...read('a + k', { constants: { a: 7 } }).sourceDeps]).toEqual(['k']);
    expect(errors('a', { constants: { a: Infinity } })).toEqual(['scoped constant must be finite']);
  });

  it('tells what is wrong, without an expression', () => {
    expect(errors('a b')).toEqual(['unexpected text after the expression']);
    expect(errors('(a')).toEqual(['expected ")"']);
    expect(errors('f')).toEqual(['"f" is a function; call it as f(…)']);
    expect(errors('f(1, 2) + zzz')).toEqual([expect.stringMatching(/^unknown name "zzz"/), 'f takes 1 argument, got 2']);
    expect(errors('((((a))))', { maxDepth: 3 })).toEqual(['expression is nested too deeply']);
    expect(read('a b')).not.toHaveProperty('expr');
  });
});

describe('a part of a row generator', () => {
  const errors = (...args: [string, Parameters<typeof parseRowExpression>[2]?]) => parseRowExpression(program, ...args).diagnostics.map(d => d.message);

  it('gives the type of the rows', () => {
    const type = (text: string) => parseRowExpression(program, text, { array: true }).type;
    expect(type('xs')).toBe('number');
    expect(type('rows')).toEqual(new Map([['v', 'number']]));
    expect(type('[]')).toBe('unknown');
    expect(type('bad')).toBe('unknown');
  });

  it('needs an array of numbers or records', () => {
    expect(errors('ws', { array: true })).toEqual(['rows needs numbers or records; wrap each string in a record']);
    expect(errors('zs', { array: true })).toEqual([expect.stringMatching(/^rows needs an array of numbers or of records; this is an array of arrays/)]);
    expect(errors('r', { array: true })).toEqual(['rows needs an array of rows, such as a scan result; this is a record']);
    expect(errors('a', { array: true })).toEqual([expect.stringContaining('this is a number')]);
  });

  it('may be a record or a string where the host asks', () => {
    expect(parseRowExpression(program, '{ a: a }', { record: true })).toMatchObject({ type: new Map([['a', 'number']]), diagnostics: [] });
    expect(errors('{ a: a }')).toHaveLength(1);
    expect(parseRowExpression(program, 'r.q', { display: true })).toMatchObject({ string: true, type: 'number' });
  });

  it('reads the bound row, which no document name hides', () => {
    const scope = { name: 'k', type: new Map([['v', 'number' as const]]) };
    const { expr, deps, diagnostics } = parseRowExpression(program, 'k.v + a', { scope });
    expect([expr?.kind, [...deps], diagnostics]).toEqual(['bin', ['a'], []]);
    expect(errors('k.v', { scope: { ...scope, conflict: 'not here' } })).toEqual(['not here']);
    expect(errors('row + zzz', { unbound: { name: 'row', message: 'no row' } })).toEqual(['no row', expect.stringContaining('"zzz"')]);
  });

  it('depends on what its arrays read, through functions too', () => {
    const deps = (text: string) => [...parseRowExpression(program, text).deps];
    expect(deps('ys[0]')).toEqual(expect.arrayContaining(['ys', 'xs', 'a']));
    expect(deps('f(1)')).toEqual(expect.arrayContaining(['ys', 'xs', 'a']));
  });
});
