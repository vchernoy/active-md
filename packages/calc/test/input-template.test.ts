import { expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'defaults', text }]);

it('infers structured inputs, resolving constants and refining an empty field from a sibling', () => {
  const p = program(`base = 3
input lots = [{fund: 1, fees: []}, {fees: [{rate: base / 2}], fund: 1}]
input model = {data: {series: [[base, 1], [], [base]]}, flags: []}
fee = lots[1].fees[0].rate
sample = model.data.series[0][0]`);
  expect(p.diagnostics).toEqual([]);
  expect(p.rowShapes?.get('lots')?.get('fees')).toEqual({ rows: new Map([['rate', 'number']]) });
  expect(p.nestedArrays?.get('model.data.series')).toBe('array');
  expect(p.recordInputs?.[0]?.shape.get('flags')).toBe('array');
  expect(p.arrayInputs?.map(a => a.name)).toEqual(['lots']);
  const s = createSession(p);
  expect(s.get('fee')).toEqual({ kind: 'value', value: 1.5 });
  expect(s.get('sample')).toEqual({ kind: 'value', value: 3 });
});

it('takes the shape of a typed empty default from the constraint alone', () => {
  const p = program(`input model = {lots: []} in {lots: array[..10] of {p: {x: number}, history: array of number}}
input segments = [] in array of array[2] of {x: number, y: number}
values = for lot in model.lots do lot.p.x + sum(lot.history)
coords = for segment in segments do segment[0].x`);
  expect(p.diagnostics).toEqual([]);
  expect(p.rowShapes?.get('model.lots')?.get('history')).toBe('array');
  expect(p.nestedArrays?.get('segments')).toEqual({ rows: new Map([['x','number'], ['y','number']]) });
  expect(createSession(p).get('coords')).toEqual({ kind: 'array', items: [] });
});

it('retains constant conditional record fields', () => {
  const p = program('input rec = {point: if 1 then {x: 3} else {x: 5}}');
  expect(p.diagnostics).toEqual([]);
  expect(p.recordInputs?.[0]?.default).toEqual({point: {x: 3}});
});

it.each([
  ['input arr = [[1]] in array of number', '[[1]]', /does not match/],
  ['input arr = [{x: 2}] in array of {y: number}', '[{x', /does not match/],
  ['input rec = {x: 1} in {x: number, y: number}', '{x: 1}', /does not match/],
  ['input rec = {x: []} in {x: number}', '{x: []}', /does not match/],
  ['input rec = 3 in array of number', '3', /matching array/],
  ['input arr = [{x: 1}, {x: []}]', '{x: []}', /same type/],
  ['input arr = [[3 / 0]]', '3 / 0', /division by zero/],
  ['input n = 1\ninput arr = [{x: [n + 1]}]', 'n + 1', /depends on input/],
  ['input rec = {series: range(0, 10)}', 'range(', /literal/],
  ['input arr = [[1]] in 0..5', '0..', /range cannot/],
  ['input arr = [{x: [later]}]\nlater = 3', 'later', /used before/],
] as const)('checks structured default metadata at its source in %s', (source, token, problem) => {
  const p = program(source);
  expect(p.diagnostics[0]).toMatchObject({severity: 'error', span: {start: source.indexOf(token)}, message: expect.stringMatching(problem)});
  expect(p.recordInputs).toBeUndefined();
  expect(p.arrayInputs).toBeUndefined();
});

it('rejects structured selection bindings without passing them to a numeric normalizer', () => {
  const p = parse([{id: 'a', text: 'input picks = [{x: 3}]'}], undefined,
    new Map([['picks', () => { throw new Error('called'); }]]));
  expect(p.diagnostics[0]?.message).toContain('selection controls require');
});
