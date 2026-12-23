import { describe, expect, it } from 'vitest';
import { createSession, parse, parseExpression, suggestion } from '../src/index.js';

const errors = (text: string) => parse([{ id: 'c', text }]).diagnostics.filter(d => d.severity === 'error').map(d => d.message);
const names = (...list: string[]) => new Set(list);

describe('the closest known name (#613)', () => {
  it.each([
    ['totl', 'total'], ['Total', 'total'], ['totalls', 'total'], ['rate_', 'rate'], ['X', 'x'], ['yeras', 'years'],
  ])('%s suggests %s', (typed, meant) => {
    expect(suggestion(typed, names('x', 'rate', 'total', 'years'))).toBe(`; did you mean "${meant}"?`);
  });

  it.each(['z', 'xy', 'ab', 'income', 'a'.repeat(33)])('%s suggests nothing', typed => {
    expect(suggestion(typed, names('x', 'rate', 'total', 'years'))).toBe('');
  });

  it('prefers the closest, then the first', () => {
    expect(suggestion('ratez', names('rated2', 'rates', 'rate'))).toBe('; did you mean "rates"?');
  });

  it('stops after 50 distinct names, and repeats what it said before', () => {
    const known = names('total');
    expect(suggestion('totl', known)).not.toBe('');
    for (let i = 0; i < 49; i++) suggestion(`missing${i}`, known);
    expect(suggestion('totla', known)).toBe('');
    expect(suggestion('totl', known)).not.toBe('');
  });
});

describe('safety', () => {
  it('stays cheap for long, nearly equal names', () => {
    const long = (i: number) => 'a'.repeat(27) + String(i).padStart(5, 'z');
    const source = Array.from({ length: 1300 }, (_, i) => `${long(i)} = 1`).join('\n') + '\n' + Array.from({ length: 100 }, (_, i) => `y${i} = ${long(9000 + i)}`).join('\n');
    const start = performance.now();
    expect(errors(source)).toHaveLength(100);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('never suggests a private name of a module binding', () => {
    const program = parse([{ id: 'c', text: 'module mortgage {\n  input principal = 1\n  fn monthly(x) x + principal\n  total = principal * 2\n  export {total, monthly}\n}\ninput amount = 5\nmodule loan = mortgage with {principal: amount}' }]);
    expect(program.diagnostics).toEqual([]);
    for (const typed of ['loan_principal', 'loan_total', 'mortgage_monthly(2)', 'loan_monthly(2)']) expect(parseExpression(program, typed).diagnostics.map(d => d.message).join()).not.toMatch(/::/);
  });

  it('sees names defined after the first typo', () => {
    const program = parse([{ id: 'c', text: 'a = totl\ntotal = 3' }]);
    expect(program.diagnostics.map(d => d.message)).toEqual(['unknown name "totl"']);
    expect(parseExpression(program, 'totl').diagnostics.map(d => d.message)).toEqual(['unknown name "totl"; did you mean "total"?']);
  });
});

describe('where the hint shows', () => {
  it('in formulas and expressions, for values', () => {
    expect(errors('total = 2\ny = totl + 1')).toEqual(['unknown name "totl"; did you mean "total"?']);
    expect(errors('total = 2\nassert totl == 2')).toEqual(['unknown name "totl"; did you mean "total"?']);
    const program = parse([{ id: 'c', text: 'total = 2\nfn totel(x) x' }]);
    expect(parseExpression(program, 'totl').diagnostics.map(d => d.message)).toEqual(['unknown name "totl"; did you mean "total"?']);
  });

  it('for calls: a function of the document, or a built-in', () => {
    expect(errors('payment = 3\nfn paymentFor(x) x\ny = paymentFro(1)')).toEqual(['unknown function "paymentFro"; did you mean "paymentFor"?']);
    expect(errors('y = sqrtt(4)')).toEqual(['unknown function "sqrtt"; did you mean "sqrt"?']);
    expect(errors('y = menn([1, 2])')).toEqual(['unknown function "menn"; did you mean "mean"?']);
    // A value is not a function, so it is not suggested for a call, and the other way round.
    expect(errors('total = 3\ny = totl(1)')).toEqual(['unknown function "totl"']);
    expect(errors('fn total(x) x\ny = totl + 1')).toEqual(['unknown name "totl"']);
  });

  it('keeps the more specific messages', () => {
    expect(errors('y = totl\ntotl = 1')[0]).toMatch(/is used before it is defined/);
    expect(errors('totel = 1\ny = { totl = 2; totl } + totl')[0]).toMatch(/is local to the block/);
  });

  it('for the target of an action', () => {
    const s = createSession(parse([{ id: 'c', text: 'input years = 3\ntotal = years' }]));
    expect(s.checkApply('{yeras: 4}')).toBe('"yeras" is not an input; did you mean "years"?');
    // A name that exists but is not an input keeps the plain message.
    expect(s.checkApply('{total: 4}')).toBe('"total" is not an input');
  });

  it('says how to write a range', () => {
    expect(errors('input q = 1 in 0 to 5')).toEqual(['unexpected "to" after the input definition; write a range with two dots, such as in 0..5']);
  });
});
