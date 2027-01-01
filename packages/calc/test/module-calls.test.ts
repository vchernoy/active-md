import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';

const loan = `module loan {
  input amount = 10
  input rate = 2
  interest = amount * rate
  total = amount + interest
  export {total, interest}
}`;
const model = (text: string) => parse([{ id: 'library', text: loan }, { id: 'document', text }]);
const num = (value: number) => ({ kind: 'value', value });

it('applies named overrides per call and returns just the exported fields', () => {
  const p = model(`
    amount = 77
    rate = 8
    base = loan()
    first = loan({amount: 3})
    second = loan({rate: 0})
    full = loan({rate: rate, amount: 5}).total
    again = loan().total`);
  expect(p.diagnostics).toEqual([]);
  const session = createSession(p);
  expect(session.get('base')).toEqual({ kind: 'record', fields: ['total', 'interest'] });
  expect(session.get('base.total')).toEqual(num(30));
  expect(session.get('first.total')).toEqual(num(9));
  expect(session.get('second.total')).toEqual(num(10));
  expect(session.get('full')).toEqual(num(45));
  expect(session.get('again')).toEqual(num(30));
  expect(session.allInputValues().size).toBe(0);
});

it('recomputes only from caller state and never persists module parameters', () => {
  const p = model(`
    input amount = 4
    a = loan({amount: amount})
    b = loan({rate: amount})
    c = loan()`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const binding = s.compile('loan({amount: amount + 1}).interest');
  const values = () => [s.get('a.total'), s.get('b.total'), s.get('c.total'), binding.evaluate()];
  expect(values()).toEqual([12, 50, 30, 10].map(num));
  expect(s.set('amount', 7)).toBeUndefined();
  expect(values()).toEqual([21, 80, 30, 16].map(num));
  expect([...s.allInputValues()]).toEqual([['amount', 7]]);
  expect(s.set('loan.rate', 9)).toBeDefined();
  s.reset();
  expect(values()).toEqual([12, 50, 30, 10].map(num));
});

it('isolates same-named inputs across modules and evaluates overrides in caller scope', () => {
  const p = model(`module fees {
    input amount = 5
    total = amount * 2
    export {total}
  }
  fn quote(amount) loan({amount: amount}).total + fees().total
  result = quote(3)`);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('result')).toEqual(num(19));
});

it.each([
  'loan.total', 'loan().amount', 'loan(3).total', 'loan({extra: 4}).total',
  'loan({amount: 1, amount: 2}).total', 'loan({rate: "two"}).total',
  'loan({rate: [2]}).total', 'loan({rate: 3}, {amount: 5}).total',
])('rejects %s at the caller and recovers on the next statement', expression => {
  const p = model(`before = 1\nbad = ${expression}\nafter = 42`);
  const error = p.diagnostics.find(d => d.severity === 'error');
  expect(error?.span).toMatchObject({ block: 'document', line: 2 });
  expect(error?.span?.column).toBeGreaterThanOrEqual(7);
  expect(createSession(p).get('after')).toEqual(num(42));
});

it('rejects a module value that captures an unrelated document input', () => {
  const p = parse([{ id: 'model', text: `input reader = 5
module calc {
  input base = 2
  total = base * reader
  export {total}
}` }]);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span)
    .toMatchObject({ block: 'model', line: 4, column: 18 });
});

it('keeps errors in one scenario separate from valid calls', () => {
  const p = parse([{ id: 'lib', text: `module ratio {
    input n = 2
    value = 10 / n
    export {value}
  }` }, { id: 'article', text: 'bad = ratio({n: 0}).value\nok = ratio().value' }]);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('bad')).toMatchObject({ kind: 'error', message: expect.stringContaining('division by zero'), span: { block: 'lib', line: 3 } });
  expect(s.get('ok')).toEqual(num(5));
});

it('composes explicitly imported calculators and exports selected inputs as numeric values', () => {
  const p = model(`module quote {
    import loan
    input discount = -1
    cost = loan({amount: 5}).total + discount
    export {discount, cost}
  }
  current = quote()
  free = quote({discount: -15}).cost`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('current.discount')).toEqual(num(-1));
  expect(s.get('current.cost')).toEqual(num(14));
  expect(s.get('free')).toEqual(num(0));
  expect(model('module hidden { x = loan().total; export {x} }').diagnostics.some(d => d.severity === 'error')).toBe(true);
});

it.each(['2 in 1..5', '2 in [1, 2]', '[]', '[1, 2 + 3]', '{rate: rate}'])('rejects unsupported module defaults and domains (%s)', initial => {
  const p = model(`module invalid {
  input x = ${initial}
  export {x}
}`);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'document', line: 2 });
});

it('counts input and value declarations against the shared definition budget', () => {
  const p = parse([{ id: 'library', text: loan }], { ...DEFAULT_LIMITS, maxDefinitions: 3 });
  expect(p.diagnostics[0]?.message).toMatch(/too many definitions/);
});

it('says how many arguments a helper takes, "1 argument" for one (#858)', () => {
  const p = parse([{ id: 'page', text: `module order {
  input price = 10
  total = price
  fn zero() price
  fn one(x) price * x
  fn two(x, y) price * x + y
  export {total, zero, one, two}
}
module cheap = order with {price: 2}
a = cheap.zero(1)
b = cheap.one()
c = cheap.one(1, 2)
d = cheap.two(1)` }]);
  expect(p.diagnostics.map(d => [d.message, d.span.line])).toEqual([
    ['cheap.zero takes 0 arguments, got 1', 10], ['cheap.one takes 1 argument, got 0', 11],
    ['cheap.one takes 1 argument, got 2', 12], ['cheap.two takes 2 arguments, got 1', 13],
  ]);
});
