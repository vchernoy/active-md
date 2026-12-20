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

const emptyPortfolio = `module book {
  input lots = [] in array of { ticker: string, units: number }
  fn count(symbol) sum(for lot in lots if lot.ticker == symbol then lot.units)
  total = count("A")
  export {lots, count, total}
}`;
const book = (text: string) => parse([{ id: 'lib', text: emptyPortfolio }, { id: 'test', text }]);

it('infers shapes from declarations for empty defaults, overrides and captured bindings', () => {
  const p = book(`input rows = [] in array[..10] of {units: number, ticker: string}
    module mine = book with {lots: rows}
    original = book().total
    fixed = book({lots: [{units: 3, ticker: "A"}]}).total
    reset = mine({lots: []}).total
    total = mine.count("A")`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('original')).toEqual(number(0));
  expect(s.get('fixed')).toEqual(number(3));
  expect(s.get('total')).toEqual(number(0));
  expect(s.set('rows', [{ticker: 'A', units: 9}])).toBeUndefined();
  expect(s.get('total')).toEqual(number(9));
  expect(s.get('reset')).toEqual(number(0));
  expect([...s.allInputValues().keys()]).toEqual(['rows']);
});

it('accepts an empty nested default with a complete shape and a computed override', () => {
  const p = book(`module nested {
    input plan = {prices: [[]], names: []} in {names: array of string, prices: array of array of number}
    labels = plan.names
    total = sum(for row in plan.prices do sum(row))
    export {labels, total}
  }
  base = nested()
  args = {plan: {prices: [[2, 4]], names: ["A"]}}
  other = nested(args)
  names = base.labels`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('base.total')).toEqual(number(0));
  expect(s.get('other.total')).toEqual(number(6));
  expect(s.get('names')).toEqual({kind: 'array', element: 'string', items: []});
});

it.each([
  'module invalid = book with {lots: [1]}',
  'v = book({lots: [{units: "3", ticker: "A"}]})',
  'v = book({lots: [{units: 2}]})',
  'args = {lots: ["A"]}; v = book(args)',
])('rejects incompatible values for typed empty defaults (%s)', text => {
  expect(book(text).diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'test', line: 1 });
});

it.each([
  '[] in array[0..10] of number',
  '[] in array of {units: 0..}',
  '[] in array of string[2]',
  '[{units: "3"}] in array of {units: number}',
  '[{units: 3}] in array of {shares: number}',
  '[{units: 3}] in array of {units: number, ticker: string}',
  '[] in string',
  '1 in array of number',
])('checks declared module shapes at the input line (%s)', initial => {
  const p = book(`module invalid {
    input x = ${initial}
    export {x}
  }`);
  expect(p.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({ block: 'test', line: 2 });
});

it('accepts scalar module shapes and preserves document domains named number', () => {
  const p = book(`module line {
    input amount = -1 in number
    input tag = "A" in string
    export {amount, tag}
  }
  number = [1, 2]
  input choice = 1 in number
  initial = line().amount
  other = line({amount: choice}).amount`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.get('initial')).toEqual(number(-1));
  expect(s.get('other')).toEqual(number(1));
  expect(s.set('choice', 3)).toBeDefined();
  const bad = book('module invalid {input x = "A" in number; export {x}}');
  expect(bad.diagnostics.find(d => d.severity === 'error')?.span).toMatchObject({block: 'test', line: 1});
});
