import { describe, expect, it } from 'vitest';
import { createOperands, named } from '../src/infer-operands.js';
import { ARR, NUM, STR, TypeStore, type Term } from '../src/infer-types.js';
import type { Expr, Span } from '../src/types.js';

const span: Span = { block: 'b', start: 3, end: 5, line: 1, column: 4 };
const xs: Expr = { kind: 'ref', name: 'xs', span };
const sum: Expr = { kind: 'bin', op: '+', left: xs, right: xs, span };
const rows: Term = { k: 'arr', of: { k: 'rec', fields: new Map([['price', NUM], ['n', NUM]]) } };

function operands() {
  const store = new TypeStore();
  const problems: { span: Span; message: string }[] = [];
  const checks = createOperands(store, (at, message) => { problems.push({ span: at, message }); });
  /** The messages of one check; each is at the operand. */
  const messages = (run: () => unknown): string[] => {
    problems.length = 0;
    run();
    expect(problems.every(p => p.span === span)).toBe(true);
    return problems.map(p => p.message);
  };
  return { store, checks, messages };
}

describe('what an operator needs', () => {
  it('names an expression that has a name', () => {
    expect([named(xs), named(sum)]).toEqual(['"xs"', 'this value']);
  });

  it('a number: fixes an open type, and says how to get a number from an array', () => {
    const { store, checks, messages } = operands();
    const open = store.fresh();
    expect(messages(() => expect(checks.number({ t: open, e: xs }, xs)).toBe(xs))).toEqual([]);
    expect(store.prune(open)).toBe(NUM);
    expect(messages(() => checks.number({ t: STR, e: xs }, xs))).toEqual(['"xs" is a string, but a number is needed']);
    expect(messages(() => checks.number({ t: ARR, e: xs }, xs))).toEqual(['"xs" is an array; use sum(xs), len(xs), mean(xs), min(xs) or max(xs) to get a number from it']);
    expect(messages(() => checks.number({ t: ARR, e: sum }, sum))).toEqual(['this is an array; use sum(…), len(…), mean(…), min(…) or max(…) to get a number from it']);
  });

  it('an array: gives the type of its elements, open after an error', () => {
    const { store, checks, messages } = operands();
    expect(checks.array({ t: ARR, e: xs }, xs, 'for needs an array')).toEqual({ e: xs, of: NUM });
    const open = store.fresh();
    expect(messages(() => checks.array({ t: open, e: xs }, xs, 'for needs an array'))).toEqual([]);
    expect(store.prune(open).k).toBe('arr');
    for (const [t, what] of [[NUM, 'a number'], [STR, 'a string'], [(rows as Extract<Term, { k: 'arr' }>).of, 'a record']] as const) {
      expect(messages(() => expect(store.isLoose(checks.array({ t, e: xs }, xs, 'for needs an array').of)).toBe(true))).toEqual([`for needs an array; "xs" is ${what}`]);
    }
  });

  it('an array: refuses a value whose fields are read', () => {
    const { store, checks, messages } = operands();
    const record = store.fresh();
    store.needsOf(record).set('a', NUM);
    expect(messages(() => checks.array({ t: record, e: xs }, xs, 'for needs an array'))).toEqual(['"xs" is used as a record with "a", but an array is needed']);
  });

  it('an array of numbers: suggests a column of records', () => {
    const { checks, messages } = operands();
    const of = (t: Term) => (t as Extract<Term, { k: 'arr' }>).of;
    expect(messages(() => expect(checks.numbers({ e: xs, of: NUM }, xs, 'sum')).toBe(xs))).toEqual([]);
    expect(messages(() => checks.numbers({ e: xs, of: of(rows) }, xs, 'sum'))).toEqual(['sum needs an array of numbers; "xs" is an array of records { price, n }: use a column, such as sum(for r in xs do r.price)']);
    expect(messages(() => checks.numbers({ e: sum, of: of(rows) }, sum, 'max'))).toEqual(['max needs an array of numbers; this is an array of records { price, n }: use a column, such as max(for r in … do r.price)']);
    expect(messages(() => checks.numbers({ e: xs, of: STR }, xs, 'sum'))).toEqual(['the elements of "xs" must be numbers here: an element is a string, but a number is needed']);
  });
});
