import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, evaluate, parse } from '../src/index.js';

const library = {
  id: 'investment', text: `module investment {
    input rate = 2
    input years = 3
    total = rate * years
    export {total}
  }`,
};
const model = (text: string) => parse([library, { id: 'article', text }]);
const num = (value: number) => ({ kind: 'value', value });

it('applies call overrides before instance bindings and defaults, without mutating either', () => {
  const p = model(`input rate = 4
    module scenario = investment with {rate: rate + 1}
    module other = investment with {years: 5}
    base = investment().total
    first = scenario().total
    second = scenario({years: 5}).total
    third = scenario({rate: 0, years: 20}).total
    fourth = other().total
    again = scenario().total`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const binding = s.compile('scenario({years: 2}).total');
  const values = () => [...['base', 'first', 'second', 'third', 'fourth', 'again'].map(k => s.get(k)), binding.evaluate()];
  expect(values()).toEqual([6, 15, 25, 0, 10, 15, 10].map(num));
  expect(s.set('rate', 6)).toBeUndefined();
  expect(values()).toEqual([6, 21, 35, 0, 10, 21, 14].map(num));
  expect([...s.allInputValues()]).toEqual([['rate', 6]]);
  s.reset();
  expect(values()).toEqual([6, 15, 25, 0, 10, 15, 10].map(num));
});

it('exposes fully bound output fields across fences and keeps direct reads in sync with calls', () => {
  const p = parse([library, { id: 'bindings', text: `input years = 2
    module fixed = investment with {years: years, rate: 5}` },
  { id: 'reader', text: `direct = fixed.total
    called = fixed().total
    override = fixed({years: 1}).total` }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const field = s.compile('fixed.total');
  const values = () => [s.get('direct'), s.get('called'), s.get('override'), field.evaluate()];
  expect(values()).toEqual([10, 10, 5, 10].map(num));
  s.set('years', 9);
  expect(values()).toEqual([45, 45, 5, 45].map(num));
  expect(s.set('fixed.rate', 7)).toBeDefined();
});

it('resolves bound expressions in document scope and overrides in lexical caller scope', () => {
  const p = model(`input amount = 4
    module scenario = investment with {rate: amount + 1}
    fn quote(amount) scenario({years: amount}).total
    f = quote(7)
    b = { amount = 8; scenario({years: amount}).total }
    c = sum(for amount in [1, 2] do scenario({years: amount}).total)`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const values = () => ['f', 'b', 'c'].map(k => s.get(k));
  expect(values()).toEqual([35, 40, 15].map(num));
  s.set('amount', 9);
  expect(values()).toEqual([70, 80, 30].map(num));
});

it.each([
  'module bad = unknown with {rate: 1}',
  'module bad = investment with {unknown: 1}',
  'module bad = investment with {rate: 1, rate: 2}',
  'module bad = investment with {rate: "three"}',
  'module bad = investment with {rate: [2]}',
  'module bad = investment with {years: missingName}',
  'module bad = investment with {rate: later}; later = 5',
  'module bad = investment with {rate: bad().total}',
  'module investment = investment with {rate: 1}',
  'bad = 1; module bad = investment with {rate: 1}',
  'module bad = investment with {rate: 1}; module bad = investment with {years: 1}',
  'module bad = investment with {rate: 1}; result = bad.total',
  'module bad = investment with {rate: 1, years: 4}; result = bad.rate',
  'module bad = investment with {rate: 1}; result = bad({principal: 1}).total',
])('reports an invalid binding or access in the declaring block and recovers (%s)', statement => {
  const p = model(`ok = 1\n${statement}\nafter = investment().total`);
  const error = p.diagnostics.find(d => d.severity === 'error');
  expect(error?.span).toMatchObject({ block: 'article', line: 2 });
  expect(createSession(p).get('after')).toEqual(num(6));
});

it('shares definition and evaluation budgets across instances', () => {
  const blocks = [library, { id: 'article', text: `input n = 4
    module a = investment with {rate: n}
    module b = investment with {rate: n + 1}
    result = a().total + b().total` }];
  const p = parse(blocks);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('result')).toEqual(num(27));
  const limited = parse(blocks, { ...DEFAULT_LIMITS, maxDefinitions: 6 });
  expect(limited.diagnostics.some(d => d.message.includes('too many definitions'))).toBe(true);
  const tight = { ...DEFAULT_LIMITS, maxSteps: 1 };
  expect(evaluate(parse(blocks, tight), new Map(), tight).get('result')?.kind).toBe('error');
});

it('resolves the written qualifier even when a local hides the underlying module', () => {
  const p = model(`module fixed = investment with {rate: 5}
    fn f(investment) fixed().total + investment
    x = f(2)
    y = {investment = {n: 3}; fixed().total + investment.n}
    z = sum(for investment in [1, 2] do fixed().total + investment)`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(['x', 'y', 'z'].map(k => s.get(k))).toEqual([17, 18, 33].map(num));
  expect(model('module fixed = investment with {rate: 5}; fn f(fixed) fixed().total').diagnostics.some(d => d.severity === 'error')).toBe(true);
});

it('can bind the remaining inputs in another instance', () => {
  const p = model('module a = investment with {rate: 5}; module b = a with {years: 4}; v=b.total');
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('v')).toEqual(num(20));
});
