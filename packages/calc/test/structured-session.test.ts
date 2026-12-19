import { expect, it, vi } from 'vitest';
import { canonicalStructuredInputs, checkInputValue, createSession, evaluate, inputMembers, parse, structuredInputsRead, type InputValue } from '../src/index.js';

function program(text: string) {
  const p = parse([{ id: 'test', text }]);
  expect(p.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return p;
}

it('keeps the type of an empty portfolio through a complete edit cycle', () => {
  const p = program(`input lots = [] in array[..3] of {id: 1..3, qty: 0..}
input cash = 0
total = cash + sum(for lot in lots do lot.qty)
fn append(xs, x) for i in range(0, len(xs)) do if i == len(xs) then x else xs[i]`);
  const s = createSession(p);
  expect(s.get('lots')).toEqual({ kind: 'array', element: 'record', items: [] });
  expect(s.checkApply('{lots:[1]}')).toContain('array of records');
  expect(s.checkApply('{lots:[{id:1}]}')).toContain('array of records');
  const notify = vi.fn();
  s.subscribe(notify);
  const buy = '{lots:append(lots,{id:2, qty:10}), cash: cash + 1}';
  expect(s.apply(buy)).toBeUndefined();
  expect(s.apply(buy)).toBeUndefined();
  expect(s.get('total')).toEqual({ kind: 'value', value: 22 });
  expect(s.apply('{lots: event.value, cash: len(lots)}', { name: 'lots', value: [{ qty: 5, id: 3 }] })).toBeUndefined();
  expect(s.get('total')).toEqual({ kind: 'value', value: 7 });
  expect(s.apply('{cash:0, lots:[{id:4,qty:1}]}')).toContain('lots[0].id');
  expect(s.apply('{cash:0, lots:[{id:1,qty:-1}]}')).toContain('lots[0].qty');
  expect(s.get('total')).toEqual({ kind: 'value', value: 7 });
  expect(notify).toHaveBeenCalledTimes(3);
  expect(s.apply('{lots:[]}')).toBeUndefined();
  expect(s.apply(buy)).toBeUndefined();
  expect(s.get('total')).toEqual({ kind: 'value', value: 13 });
  expect(evaluate(p, s.allInputValues()).get('total')).toEqual(s.get('total'));
});

it('updates only affected readers and keeps dotted array fields read-only', () => {
  const p = program(`input portfolio = {inner:{lots:[{id:1, prices:[1,2]}]}, matrix:[[1],[2,3]]}
cost = sum(portfolio.inner.lots[0].prices)
more = cost + sum(portfolio.matrix[1])`);
  const s = createSession(p);
  expect(s.get('more')).toEqual({ kind: 'value', value: 8 });
  expect(structuredInputsRead(p, ['cost'])).toEqual(['portfolio']);
  expect([...s.allInputValues().keys()]).toEqual(['portfolio']);
  expect(s.set('portfolio.matrix', [[3]])).toContain('not an input');
  expect(s.checkApply('{cash: event.value}', 'portfolio.matrix')).toContain('not an input');
  const notify = vi.fn();
  s.subscribe(notify);
  const data = { matrix: [[1],[2,3]], inner: {lots:[{prices:[4,5], id:1}]} };
  expect(s.set('portfolio', data)).toBeUndefined();
  expect(s.set('portfolio', data)).toBeUndefined();
  data.inner.lots[0]!.prices[0] = 100;
  expect(s.get('cost')).toEqual({ kind: 'value', value: 9 });
  expect(notify).toHaveBeenCalledExactlyOnceWith(new Set(['portfolio', 'portfolio.inner.lots', 'cost', 'more']));
  expect(s.get('portfolio.matrix')).toMatchObject({ element: 'array', items:[[1], [2,3]] });
  expect(s.get('portfolio.inner.lots')).toMatchObject({ element: 'record', items: [{id:1, prices:[4,5]}] });
  expect(evaluate(p, s.allInputValues()).get('more')).toEqual(s.get('more'));
  expect(s.apply('{portfolio: portfolio with {matrix: [[0],[4]]}}')).toBeUndefined();
  expect(s.get('more')).toEqual({ kind: 'value', value: 13 });
  s.reset();
  expect(s.get('more')).toEqual({ kind: 'value', value: 8 });
});

it('deeply copies nested inputs and rejects malformed and hostile host overrides', () => {
  const p = program('input grids = [[{values:[2]}]]\nn = sum(grids[0][0].values)');
  const s = createSession(p);
  const v = [[{values:[3,1,3]}]];
  expect(s.set('grids', v)).toBeUndefined();
  const current = s.allInputValues().get('grids') as typeof v;
  for (const item of [current, current[0], current[0]![0], current[0]![0]!.values]) expect(Object.isFrozen(item)).toBe(true);
  const getter = vi.fn();
  const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('bad descriptor'); } });
  for (const value of [[1], [[{values:[NaN]}]], [[{values:1}]], [[{values:[], extra:1}]],
    [[hostile]], [[Object.defineProperty({}, 'values', {get:getter})]]] as InputValue[]) {
    expect(checkInputValue(p, 'grids', value)).toBeTruthy();
    expect(s.set('grids', value)).toBeTruthy();
    expect(evaluate(p, new Map([['grids', value]])).get('n')).toEqual({ kind:'value', value:2 });
  }
  expect(getter).not.toHaveBeenCalled();
  expect(s.get('n')).toEqual({ kind:'value', value:7 });
});

it('charges all nested members toward one limit and accepts an atomic move at capacity', () => {
  const p = program('input source = [[1]]\ninput dest = {items:[[2]]}');
  const s = createSession(p);
  const full = Array.from({length: 8}, () => Array.from({length:249}, () => 1));
  expect(inputMembers(full)).toBe(2000);
  expect(s.set('source', full)).toContain('2000');
  const snapshot = new Map<string, InputValue>([['source', full], ['dest', {items: []}]]);
  expect(canonicalStructuredInputs(p, snapshot).size).toBe(2);
  expect(s.apply('{source:event.value, dest:{items:[]}}', {name:'source', value:full})).toBeUndefined();
  expect(s.apply('{dest:{items:source}, source:[]}')).toBeUndefined();
  expect(s.set('source', [[1]])).toContain('2000');
  expect(s.allInputValues().get('dest')).toEqual({ items: full });
  s.reset();
  expect(s.set('source', [[1]])).toBeUndefined();
});
