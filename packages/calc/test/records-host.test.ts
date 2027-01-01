/*
 * Calc records, phase 5 (#333, R8 in docs/CALC-RECORDS.md): what a host sees for a record-valued
 * name. `session.get(name)` gives `{ kind: 'record', fields }`, without values; `Result` itself,
 * bindings and `evaluate()` are unchanged.
 */
import { describe, expect, it } from 'vitest';
import { Budget } from '../src/budget.js';
import { evaluateExpr } from '../src/evaluate-expression.js';
import { createSession, evaluate, parse, parseExpression, type NameResult, type RecordResult } from '../src/index.js';

const program = (text: string) => parse([{ id: 'r', text }]);
const record = (...fields: string[]): RecordResult => ({ kind: 'record', fields });

describe('session.get for a record name', () => {
  it('lists the fields of top-level, nested, derived and function-result records, in written order', () => {
    const s = createSession(program([
      'student = { income: 100, age: 25 }',
      'q = { state: { balance: 5, n: 1 }, k: 2 }',
      'taxed = student with new { tax: 20 }',
      'fn wrap(x) { { value: x, twice: { a: x, b: x } } }',
      'w = wrap(3)',
    ].join('\n')));
    expect(s.get('student')).toEqual(record('income', 'age'));
    expect(s.get('q')).toEqual(record('state', 'k'));
    expect(s.get('q.state')).toEqual(record('balance', 'n'));
    expect(s.get('taxed')).toEqual(record('income', 'age', 'tax'));
    expect(s.get('w')).toEqual(record('value', 'twice'));
    expect(s.get('w.twice')).toEqual(record('a', 'b'));
    // Fields are still read by their dotted names.
    expect([s.get('student.age'), s.get('q.state.balance'), s.get('w.twice.b')]).toEqual([25, 5, 3].map(value => ({ kind: 'value', value })));
  });

  it('evaluates no field, even one that fails', () => {
    const s = createSession(program('p = { ok: 1, bad: 1/0 }'));
    expect(s.get('p')).toEqual(record('ok', 'bad'));
    expect(s.get('p.bad')).toMatchObject({ kind: 'error', message: 'division by zero' });
    expect(s.get('p.ok')).toEqual({ kind: 'value', value: 1 });
  });

  it('keeps a record definition\'s error, and unknown names stay unknown', () => {
    const s = createSession(program('bad = { a: 1 } + 1\nfine = { a: 1 }'));
    expect(s.get('bad')).toMatchObject({ kind: 'error', message: expect.stringMatching(/is a record/) });
    expect(s.get('fine')).toEqual(record('a'));
    expect(s.get('missing')).toBeUndefined();
    expect(s.get('fine.missing')).toBeUndefined();
    // A record named like a built-in constant is the record.
    expect(createSession(program('pi = { v: 3 }')).get('pi')).toEqual(record('v'));
  });

  it('is stable across set and never in a change set', () => {
    const s = createSession(program('input r = 1 in 0..5\nrec = { live: r * 2, fixed: 7 }'));
    const before = s.get('rec');
    const changed: string[][] = [];
    s.subscribe(c => changed.push([...c].sort()));
    s.set('r', 3);
    s.reset();
    expect(s.get('rec')).toBe(before);
    expect(changed).toEqual([['r', 'rec.live'], ['r', 'rec.live']]);
    // Shared by every get, so frozen as a whole (#335 review).
    expect(Object.isFrozen(s.get('rec'))).toBe(true);
    expect(Object.isFrozen((s.get('rec') as RecordResult).fields)).toBe(true);
    expect(() => { (s.get('rec') as { kind: string }).kind = 'value'; }).toThrow(TypeError);
    // The type says so too, so a typed host can't write to it (#337).
    const entry = s.get('rec') as RecordResult;
    // @ts-expect-error fields is read-only
    expect(() => { entry.fields = []; }).toThrow(TypeError);
    // @ts-expect-error kind is read-only
    expect(() => { entry.kind = 'record'; }).toThrow(TypeError);
    expect(s.get('rec')).toEqual(record('live', 'fixed'));
  });
});

describe('what stays a number', () => {
  it('a binding of a whole record is still a positioned error, and evaluate() has only fields', () => {
    const p = program('student = { age: 25, income: 1 }');
    const s = createSession(p);
    const c = s.compile('student');
    expect(c.diagnostics).toEqual([expect.objectContaining({ message: '"student" is a record { age, income }; use a field, such as student.age', span: expect.objectContaining({ start: 0 }) })]);
    expect(c.evaluate()).toMatchObject({ kind: 'error' });
    expect([...evaluate(p).keys()].sort()).toEqual(['student.age', 'student.income']);
  });

  it('session.get works as a lookup for evaluateExpr; a record name read whole is an error, not a crash', () => {
    const p = program('student = { age: 25, income: 1 }');
    const s = createSession(p);
    const lookup = (n: string): NameResult | undefined => s.get(n);
    expect(evaluateExpr({ kind: 'ref', name: 'student.age', span: { block: 'x', start: 0, end: 1, line: 1, column: 1 } }, lookup, new Budget(100))).toEqual({ kind: 'value', value: 25 });
    expect(evaluateExpr({ kind: 'ref', name: 'student', span: { block: 'x', start: 0, end: 7, line: 1, column: 1 } }, lookup, new Budget(100)))
      .toEqual({ kind: 'error', message: '"student" is a record { age, income }; use one of its fields', span: expect.objectContaining({ start: 0, end: 7 }) });
    expect(parseExpression(p, 'student.age + 1').diagnostics).toEqual([]);
  });
});
