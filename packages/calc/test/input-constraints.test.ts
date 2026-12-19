import { expect, it } from 'vitest';
import { checkInputValue, createSession, DEFAULT_LIMITS, parse } from '../src/index.js';
import { MAX_ARRAY_INPUT_LENGTH } from '../src/types.js';

const program = (text: string, maxDepth = DEFAULT_LIMITS.maxDepth) =>
  parse([{ id: 'constraints', text }], { ...DEFAULT_LIMITS, maxDepth });

it.each([
  ['[0]', 0, 0],
  ['[..0]', 0, 0],
  ['[2]', 2, 2],
  ['[0..3]', 0, 3],
  ['[..3]', 0, 3],
  ['[1..]', 1, MAX_ARRAY_INPUT_LENGTH],
  ['[2..4]', 2, 4],
  ['', 0, MAX_ARRAY_INPUT_LENGTH],
] as const)('validates inclusive array%s length separately from numeric element bounds', (size, min, max) => {
  const p = program(`input rates = [${Array(min).fill(100)}] in array${size} of 100..200`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.set('rates', Array(max).fill(200))).toBeUndefined();
  if (min) expect(s.set('rates', Array(min - 1).fill(150))).toContain('length');
  expect(s.set('rates', Array(max + 1).fill(150))).toBeTruthy();
  if (max) expect(s.set('rates', Array(max).fill(201))).toContain('rates[0]');
  expect(s.allInputValues().get('rates')).toEqual(Array(max).fill(200));
});

it('checks open ranges, nested cardinalities and negative endpoints on every write path', () => {
  const p = program(`input marker = 3
input points = [] in array[0..10] of {
  x: ..100, y: -1.5..,
  props: array[..2] of -3..-1,
}
input coords = {x: 0, y: 2} in {x: number, y: 0..4}`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  const valid = [{x: -200, y: -1.5, props: [-1, -3]}];
  expect(s.set('points', valid)).toBeUndefined();
  expect(checkInputValue(p, 'points', [{x: 101, y: 99, props: []}])).toContain('points[0].x');
  expect(s.set('points', [{x: 0, y: -1.6, props: []}])).toContain('points[0].y');
  expect(s.set('points', [{x: 0, y: 1, props: [-3, -2, -1]}])).toContain('points[0].props');
  expect(s.set('coords', {x: 9, y: 5})).toContain('coords.y');
  expect(s.apply('{marker: 4, points: [{x: 100, y: 2, props: [-2, 0]}]}')).toContain('points[0].props[1]');
  expect(s.allInputValues().get('marker')).toBe(3);
  expect(s.allInputValues().get('points')).toEqual(valid);
});

it.each([
  ['input nums = [100, 211] in array[2] of 100..200', '211', /nums\[1\]/],
  ['input nums = [] in array[2] of number', '[]', /length/],
  ['input pts = [{x: 9}] in array of {x: ..5}', '9', /pts\[0\]\.x/],
  ['input p = {x: [1, 3]} in {x: array of 0..2}', '3', /p\.x\[1\]/],
  ['input pts = [] in array[-1] of number', '-', /whole number/],
  ['input pts = [] in array[0..2.5] of number', '2.5', /whole number/],
  ['input pts = [] in array[3..1] of number', '3', /empty/],
  ['input pts = [] in array[257] of number', '257', /whole number/],
  ['input pts = [] in array of 2..1', '2', /empty/],
  ['input pts = [] in array of {x: number, x: 0..1}', 'x: 0', /duplicate/],
  ['input pts = [] in array of {if: number}', 'if', /reserved/],
  ['input pts = [] in array of string', 'string', /expected/],
] as const)('points at the offending constraint or default in %s', (source, token, message) => {
  const p = program(source + '\nafter = 3');
  const d = p.diagnostics.find(d => d.severity === 'error');
  expect(d?.message).toMatch(message);
  expect(d?.span).toMatchObject({block: 'constraints', start: source.indexOf(token), line: 1});
  expect(createSession(p).get('after')).toEqual({kind: 'value', value: 3});
});

it('limits recursive schema depth even if the default has no elements', () => {
  expect(program('input xs = [] in array of array of number', 2).diagnostics[0]?.message).toMatch(/too deeply/);
  expect(program('input xs = [] in ' + 'array of '.repeat(3000) + 'number').diagnostics[0]?.message).toMatch(/too deeply/);
});

it('leaves ordinary identifiers and numeric range expressions available', () => {
  const p = program(`number = 1
array = [2]
of = 10
input a = 5 in number..of
input b = 5 in array[0]..of
input c = 5 in { x = 1; x }..of
input d = 5 in {x: 2}.x..of
input more = 5 in number
  * 3..of`);
  expect(p.diagnostics).toEqual([]);
  expect(p.inputs.map(i => i.range?.min)).toEqual([1, 2, 1, 2, 3]);
});

it('preserves finite domains named number and array even before an of definition', () => {
  const p = program(`number = [1, 2]
array = [3, 4]
input a = 1 in number
input b = 4 in array
of = 10
input c = [] in array[0..10] of number`);
  expect(p.diagnostics).toEqual([]);
  expect(p.inputs.map(i => i.domain)).toEqual([[1, 2], [3, 4]]);
  expect(p.arrayInputs?.[0]?.constraint).toMatchObject({ kind: 'array', size: { min: 0, max: 10 } });
});
