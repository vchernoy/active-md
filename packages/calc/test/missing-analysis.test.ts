import { describe, expect, it } from 'vitest';
import type { Expr } from '../src/index.js';
import { MissingAnalysis } from '../src/missing-analysis.js';
import { MISSING, PRESENT, UNSURE } from '../src/missing-values.js';
import { brief } from './missing-parts.js';
import { at, none, num, ref } from './resolving.js';

const call = (fn: string, ...args: Expr[]): Expr => ({ kind: 'call', fn, args, span: at(0) });
const record = (fields: Record<string, Expr>, start = 0): Expr => ({ kind: 'record', fields: Object.entries(fields).map(([name, expr]) => ({ name, nameSpan: at(start), expr })), span: at(start) });
const field = (of: Expr, name: string): Expr => ({ kind: 'field', of, name, nameSpan: at(0), span: at(0) });
/** An expression that takes more than `steps` steps. */
const long = (steps: number, start = 0): Expr => ({ kind: 'array', items: Array<Expr>(steps).fill(num(1)), span: at(start) });
const messages = (found: readonly { message: string }[]): string[] => found.map(d => d.message);

describe('definitions of a document', () => {
  it('are known to the next ones, with the cause', () => {
    const a = new MissingAnalysis();
    expect(a.define('x', none())).toEqual([]);
    expect(a.define('n', num(1))).toEqual([]);
    a.define('y', { kind: 'neg', arg: ref('x'), span: at(0) });
    a.define('z', ref('y'));
    expect([...a.names]).toEqual([['x', MISSING], ['y', MISSING], ['z', MISSING]]);
    expect(messages(a.require(ref('z'), 'a range needs numbers'))[0]).toMatch(/^"z" can be missing because "x" can be missing, and a range needs numbers; /);
    expect(a.require(ref('n'), 'a range needs numbers')).toEqual([]);
  });

  it('that must be present are refused, and not remembered as missing', () => {
    const a = new MissingAnalysis();
    expect(messages(a.define('k::p', none(), 'the input "p" of k needs a value'))).toEqual(['none is a missing number, and the input "p" of k needs a value']);
    expect(a.names.size).toBe(0);
  });

  it('give up once, at the definition that needs too many steps, and everything after it is unsure', () => {
    const a = new MissingAnalysis();
    a.define('x', none());
    expect(a.define('slow', long(500_000, 7))).toEqual([{ severity: 'error', span: at(7), message: "calc can't tell where a number can be missing: the check needs more than 500000 steps; use fewer nested loops, and fewer function arguments that can be missing" }]);
    expect(a.define('n', num(1))).toEqual([]);
    expect(a.define('k::p', none(), 'it needs a value')).toEqual([]);
    expect(a.require(none(), 'it needs a value')).toEqual([]);
    expect([...a.names]).toEqual([['x', MISSING], ['slow', UNSURE], ['n', UNSURE]]);
    // A host's expression still has steps of its own.
    expect(messages(a.expression(ref('n'), { need: 'a value is needed here' }).diagnostics)).toEqual([`calc can't tell whether "n" can be missing, and a value is needed here`]);
    expect(a.expression(call('isNone', ref('n')))).toEqual({ value: PRESENT, diagnostics: [] });
    const merged = (base: Expr, rec: Expr) => a.expression({ kind: 'with', base, rec, add: false, opSpan: at(0), span: at(0) }).value;
    expect([merged(ref('n'), record({ a: num(1) })), merged(record({ a: num(1) }), ref('n'))]).toEqual([UNSURE, UNSURE]);
  });
});

describe('what a host asks', () => {
  const document = () => { const a = new MissingAnalysis(); a.define('x', none()); return a; };

  it('about an expression has steps of its own each time', () => {
    const a = document(), slow = { value: UNSURE, diagnostics: [{ severity: 'error', span: at(3), message: "calc can't tell whether a number here can be missing: the check needs more than 100000 steps" }] };
    for (let i = 0; i < 8; i++) expect(a.expression(long(100_000, 3))).toEqual(slow);
    for (let i = 0; i < 8; i++) expect(a.expression(long(90_000))).toEqual({ value: PRESENT, diagnostics: [] });
    // Nor does it use up those of the document.
    expect(a.define('y', long(400_000))).toEqual([]);
  });

  it('about an expression can have a name in scope', () => {
    const a = document(), scope = { name: 'x', value: PRESENT };
    expect([a.expression(ref('x')).value, a.expression(ref('x'), { scope }).value]).toEqual([MISSING, PRESENT]);
    expect(messages(a.expression(ref('x'), { need: 'a value is needed here' }).diagnostics)).toHaveLength(1);
    expect(a.expression(ref('x'), { need: 'a value is needed here', scope }).diagnostics).toEqual([]);
  });

  it('about rows: a state after any number of steps, or an element of an array', () => {
    const a = document(), first = record({ a: num(1), b: num(1) }), start = a.expression(first).value;
    const steady = a.steady(start, record({ a: field(ref('row'), 'b'), b: none() }), 'row');
    expect([brief(steady.value), steady.diagnostics]).toEqual(['{ a: ?, b: ? }', []]);
    const rows = a.rows(a.expression(record({ a: none() })).value, { kind: 'array', items: [record({ b: ref('x') })], span: at(0) });
    expect([brief(rows.value), rows.diagnostics]).toEqual(['{ a: ?, b: ? }', []]);
    expect(a.rows(PRESENT, ref('numbers')).value).toBe(PRESENT);
    expect([a.steady(PRESENT, long(100_000), 'row').value, a.rows(PRESENT, long(100_000)).value]).toEqual([UNSURE, UNSURE]);
  });

  it('about a field that an action writes', () => {
    const a = document(), written = record({ a: ref('x'), b: num(1) }), { value } = a.expression(written);
    const need = 'the input "a" needs a value';
    expect(a.field(value, 'b', num(1), need)).toBeUndefined();
    expect(a.field(value, 'a', ref('x'), need)).toMatch(/^"x" can be missing, and the input "a" needs a value; /);
    expect(a.field(value, 'a', undefined, need)).toMatch(/^this number can be missing, and the input "a" needs a value; /);
    // With too few steps to look for the cause, the message says only what is refused.
    expect(a.field(value, 'a', call('max', long(100_000), ref('x')), need)).toBe('the field "a" can be missing, and the input "a" needs a value');
  });
});

it('an error that is a bug is thrown', () => {
  expect(() => new MissingAnalysis().define('x', { kind: 'call', fn: 'f', args: undefined as never, span: at(0) })).toThrow(TypeError);
});
