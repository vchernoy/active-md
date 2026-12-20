import { expect, it } from 'vitest';
import { createSession, DEFAULT_LIMITS, parse } from '../src/index.js';

const portfolio = `module portfolio {
  input ticker = "VOO"
  input lots = [{ticker: "VOO", units: 3}, {ticker: "SPY", units: 5}]
  input settings = {prices: [[10, 20], [30]], tags: ["one", "two"]}
  fn count(symbol) sum(for lot in lots if lot.ticker == symbol then lot.units)
  units = count(ticker)
  total = units * settings.prices[0][1]
  export {ticker, lots, settings, count, units, total}
}`;
const library = { id: 'library', text: portfolio };
const program = (text: string) => parse([library, { id: 'page', text }]);
const number = (value: number) => ({ kind: 'value', value });

it('uses exact literal types, including records of arrays and arrays of records', () => {
  const p = program(`base = portfolio()
    second = portfolio({ticker: "SPY"})
    compact = portfolio({lots: [{units: 2, ticker: "VOO"}, {units: 4, ticker: "VOO"}]})
    empty = portfolio({lots: []})
    labels = base.settings.tags`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('base.ticker')).toEqual({ kind: 'string', value: 'VOO' });
  expect(s.get('base.total')).toEqual(number(60));
  expect(s.get('second.total')).toEqual(number(100));
  expect(s.get('compact.total')).toEqual(number(120));
  expect(s.get('empty.units')).toEqual(number(0));
  expect(s.get('labels')).toEqual({ kind: 'array', element: 'string', items: ['one', 'two'] });
  expect(s.allInputValues().size).toBe(0);
});

it('keeps typed bindings reactive through aliases, captures and overrides', () => {
  const p = program(`input symbol = "SPY"
    input holdings = [{ticker: "SPY", units: 2}]
    module plan = portfolio with {ticker: symbol, lots: holdings}
    module bound = plan with {settings: {tags: ["test"], prices: [[0, 7]]}}
    frozen = plan({lots: [{ticker:"SPY", units:9}]}).units
    counted = plan.count("SPY")
    price = bound.total`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const display = s.compileDisplay('bound.ticker');
  expect(display.evaluate()).toEqual({ kind: 'string', value: 'SPY' });
  expect(s.get('price')).toEqual(number(14));
  expect(s.set('holdings', [{ ticker: 'SPY', units: 5 }])).toBeUndefined();
  expect(s.get('frozen')).toEqual(number(9));
  expect(s.get('price')).toEqual(number(35));
  expect(s.get('counted')).toEqual(number(5));
  s.set('symbol', 'VOO');
  expect(s.get('price')).toEqual(number(0));
  expect(display.evaluate()).toEqual({ kind: 'string', value: 'VOO' });
  expect([...s.allInputValues().keys()].sort()).toEqual(['holdings', 'symbol']);
  s.reset();
  expect(s.get('price')).toEqual(number(14));
});

it('allows an imported calculator to read its own defaults inside another module', () => {
  const p = program(`module quote {
    import portfolio
    input lots = "SPY"
    price = portfolio({ticker: lots}).total
    export {price}
  }
  v = quote().price`);
  expect(p.diagnostics).toEqual([]);
  expect(createSession(p).get('v')).toEqual(number(100));
});

it.each([
  'v = portfolio({ticker: 2})',
  'v = portfolio({lots: ["SPY"]})',
  'v = portfolio({lots: [{ticker: "SPY", units: "5"}]})',
  'v = portfolio({settings: {prices: [[1]], tags:["one"], extra: 1}})',
  'module bad = portfolio with {ticker: 1}',
  'module bad = portfolio with {lots: [{units: 3}]}',
  'module bad = portfolio with {settings: {prices: [1], tags:["one"]}}',
  'module bad = portfolio with {ticker: "SPY"}; module again = bad with {ticker: 1}',
])('rejects invalid types before evaluation (%s)', text => {
  const p = program(text);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'page', line: 1 });
});

it.each(['[1, "two"]', '{tags: []}', '[[1], []]', '[{a: 1}, {b: 2}]', '[unknown]'])(
  'rejects ambiguous, heterogeneous or nonliteral defaults (%s)', initial => {
    const p = program(`module invalid {
      input x = ${initial}
      export {x}
    }`);
    expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'page', line: 2 });
  },
);

it('shares a typed default across calls and counts its declaration against the budget', () => {
  const text = 'module m {input a=["A"]; export {a}}; y=m().a[0]; z=m().a[0]';
  const limited = parse([{ id: 's', text }], { ...DEFAULT_LIMITS, maxDefinitions: 3 });
  expect(limited.diagnostics.some(d => d.message.includes('too many definitions'))).toBe(true);
  const p = parse([{ id: 's', text }], { ...DEFAULT_LIMITS, maxDefinitions: 4 });
  expect(p.diagnostics).toEqual([]);
  expect(p.arrays?.size).toBe(1);
  expect(createSession(p).get('z')).toEqual({ kind: 'string', value: 'A' });
});

it('reports invalid default members with both the module and the input name', () => {
  const p = program('module quote { input lots = [1, "SPY"]; export {lots} }');
  const error = p.diagnostics.find(d => d.severity === 'error');
  expect(error?.name).toBe('quote::default::lots');
  expect(error?.span).toMatchObject({ block: 'page', line: 1 });
});

it('checks each default array length at analysis, including nested arrays', () => {
  const oversized = Array(10_001).fill('0').join(',');
  const p = program(`module quote { input settings = {lots:[${oversized}]}; export {settings} }`);
  const error = p.diagnostics.find(d => d.severity === 'error');
  expect(error?.message).toContain('10000');
  expect(error?.span).toMatchObject({ block: 'page', line: 1, column: 39 });
});
