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
