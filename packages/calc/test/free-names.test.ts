import { describe, expect, it } from 'vitest';
import { fieldsRead, live, namesRead, neededLocals, references } from '../src/free-names.js';
import type { Expr } from '../src/index.js';
import { written } from './expression-helpers.js';

const head = 'input k = 1 in 0..9\ninput m = 1 in 0..9\nxs = [k, 2]\nfn f(a) a + m\nfn g(a) a + 1\n';
const expr = (text: string): Expr => written(`${head}y = ${text}`).of('y');

describe('the names an expression reads', () => {
  it.each<[string, string[]]>([
    ['1 + sum([2, 3])', []],
    ['k + pi', ['k', 'pi']],
    ['g(k)', ['k']],
    // A call reads what its function reads, whatever the caller binds.
    ['{ m = 1; f(m) }', ['m']],
    // An array reads what its own expression reads.
    ['{ k = 1; len(xs) + k }', ['k']],
    ['{ t = k; u = t; u + m }', ['k', 'm']],
    ['sum(for k in [1, 2] if k > m do k)', ['m']],
    ['sum(for k in [k] do k)', ['k']],
    ['fold s = m for k in [1] do s + k', ['m']],
    ['{ a: k, b: 1 }.b', ['k']],
  ])('%s', (text, names) => {
    const e = expr(text);
    expect([...references(e)].sort()).toEqual(names);
    expect(live(e)).toBe(names.length > 0);
    expect([...namesRead(e)].sort()).toEqual(names);
    expect(namesRead(e)).toBe(namesRead(e));
  });

  it('bound names are left out', () => {
    const e = expr('k + m');
    expect([...references(e, new Set(), new Set(['k']))]).toEqual(['m']);
    expect(live(e, new Set(['k', 'm']))).toBe(false);
  });
});

describe('the locals a block needs', () => {
  it('follows locals through locals, and leaves the unused ones out', () => {
    const e = expr('{ a = k; b = a + 1; c = k * 2; d = b; d + 1 }');
    if (e.kind !== 'block') throw new Error(e.kind);
    expect([...neededLocals(e)].sort()).toEqual(['a', 'b', 'd']);
  });
});

describe('the fields read from a name', () => {
  const body = (text: string): Expr => written(`fn f(r) ${text}\ny = 1`).program.functions!.get('f')!.body;
  it.each<[string, string[] | undefined]>([
    ['r.a + r.b.c', ['a', 'b']],
    ['1', []],
    // Passed on, returned or hidden: any field may be read.
    ['r.a + { t = r; t.b }', undefined],
    ['r', undefined],
    ['r.a + { r = { a: 1 }; r.a }', undefined],
  ])('%s', (text, fields) => {
    const read = fieldsRead(body(text), 'r');
    expect(read && [...read]).toEqual(fields);
  });
});
