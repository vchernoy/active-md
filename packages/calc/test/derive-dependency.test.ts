import { describe, expect, it } from 'vitest';
import { createSession, evaluate, parse } from '../src/index.js';
const program = (text: string) => parse([{ id: 'r', text }]);
const prefix = 'bad = { q: 1 } + 1\n';
describe('derive dependency errors (#331)', () => {
  for (const op of ['with', 'with new']) {
    it(`propagates an errored base through ${op}`, () => {
      const text = prefix + `x = bad ${op} { q: 2 }`;
      const p = program(text);
      expect(p.diagnostics.filter(d => d.severity === 'error')).toHaveLength(1);
      expect(evaluate(p).get('x')).toMatchObject({ kind: 'error', message: 'depends on an error in bad', span: { block: 'r', start: text.lastIndexOf('bad'), end: text.lastIndexOf('bad') + 3 } });
      expect(createSession(p).compile(`bad ${op} { q: 2 }`).evaluate()).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
    });
    it(`propagates an errored patch through ${op}`, () => {
      const p = program(prefix + `x = { q: 2 } ${op} bad`);
      expect(evaluate(p).get('x')).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
      expect(createSession(p).compile(`{ q: 2 } ${op} bad`).evaluate()).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
    });
  }
  it('propagates either errored side through a function', () => {
    const p = program(prefix + 'fn f(s) { bad with { q: s } }\nfn g(s) { { q: s } with bad }\nx = f(1)\ny = g(1)');
    for (const name of ['x', 'y']) expect(evaluate(p).get(name)).toMatchObject({ kind: 'error', message: expect.stringMatching(/^depends on an error in bad/) });
  });
  it('still checks the other side for source errors', () => {
    const p = program(prefix + 'x = bad with { q: missing }\ny = { q: missing } with bad');
    expect(p.diagnostics.filter(d => /unknown name "missing"/.test(d.message))).toHaveLength(2);
  });
  it('keeps valid discarded fields lazy', () => {
    const p = program('x = ({ q: 1/0 } with { q: 2 }).q');
    expect(p.diagnostics).toEqual([]);
    expect(evaluate(p).get('x')).toEqual({ kind: 'value', value: 2 });
  });
});

describe('no cascade from a value that depends on an error (#331)', () => {
  const errors = (p: ReturnType<typeof program>) => p.diagnostics.filter(d => d.severity === 'error').map(d => `${d.name}: ${d.message}`);
  for (const [label, line] of [
    ['a derive', 'x = bad with { q: 2 }'],
    ['an if with a record branch', 'x = if(1, bad, { q: 1 })'],
    ['a block', 'x = { t = 1; bad }'],
    ['a function result', 'fn f() { bad }\nx = f()'],
    ['the name itself', 'x = bad'],
  ] as const) {
    it(`a reader of ${label} gets the original error, not a type error`, () => {
      const p = program(prefix + line + '\ny = x.q\nz = x.q.r + 1');
      expect(errors(p)).toEqual(['bad: this is a record { q }; use one of its fields, such as .q']);
      const r = evaluate(p);
      expect(r.get('x')).toMatchObject({ kind: 'error', message: expect.stringMatching(/^depends on an error in bad/) });
      for (const name of ['y', 'z']) expect(r.get(name)).toMatchObject({ kind: 'error', message: 'depends on an error in x' });
      expect(p.untyped?.has('x')).toBe(true);
    });
  }

  it('a binding reads such a value without a type error', () => {
    const p = program(prefix + 'x = bad with { q: 2 }');
    const c = createSession(p).compile('x.q + 1');
    expect(c.diagnostics).toEqual([]);
    expect(c.evaluate()).toMatchObject({ kind: 'error', message: 'depends on an error in x' });
  });

  it('an if with an errored branch is not a branch mismatch, and stays lazy', () => {
    const p = program(prefix + 'a = (if(1, bad, { q: 1 }) with { q: 3 }).q\nfn g(s) { s.q }\nb = g(if(1, bad, { q: 1 }))\nc = if(1, { q: 1 }, bad).q\nd = if(0, { q: 1 }, bad).q');
    expect(errors(p)).toEqual(['bad: this is a record { q }; use one of its fields, such as .q']);
    const r = evaluate(p);
    for (const name of ['a', 'b', 'd']) expect(r.get(name)).toMatchObject({ kind: 'error', message: 'depends on an error in bad' });
    // The branch with the error is never chosen, so it is never evaluated, as for numbers.
    expect(r.get('c')).toEqual({ kind: 'value', value: 1 });
  });

  it('values without an error keep their types and their type errors', () => {
    const p = program('x = 1\ny = x.q\nr = { q: 1 }\nz = if(1, r, 2)');
    expect(errors(p)).toEqual(['y: "x" is a number, not a record, so it has no field "q"', 'z: the branches of if must all be records with the same fields, or all numbers']);
    expect(p.untyped).toBeUndefined();
  });
});

