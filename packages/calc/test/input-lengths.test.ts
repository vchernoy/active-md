import { expect, it } from 'vitest';
import { createSession, parse } from '../src/index.js';

const program = (text: string) => parse([{ id: 'bounds', text }]);

it('uses declared sizes through nested structured inputs and preserves them across edits', () => {
  const p = program(`input lines = [] in array[..10] of array[2] of {x: ..100, y: ..100}
input info = {weights: [1]} in {weights: array[1..4] of 0..}
input varying = [[1,2]]
widths = for line in lines do len(line)`);
  expect(p.diagnostics).toEqual([]);
  const s = createSession(p);
  expect(s.lengthOf('lines')).toEqual({ min: 0, max: 10, element: { min: 2, max: 2 } });
  expect(s.lengthOf('widths')).toEqual({ min: 0, max: 10 });
  expect(s.lengthOf('info.weights')).toEqual({ min: 1, max: 4 });
  expect(s.lengthOf('varying')).toMatchObject({ min: 0, max: 256 });
  expect(s.set('lines', [[{x: 0, y: 4}, {x: -5, y: 2}]])).toBeUndefined();
  expect(s.get('widths')).toMatchObject({ items: [2] });
  expect(s.set('lines', [[]])).toBeTruthy();
  expect(s.get('widths')).toMatchObject({ items: [2] });
});

it('diagnoses impossible indexes using declared lengths and leaves unchecked sizes live', () => {
  const p = program('input xs = [1, 2] in array[2] of number\nx = xs[2]');
  expect(p.diagnostics).toContainEqual(expect.objectContaining({
    severity: 'error', message: expect.stringContaining('always outside'), span: expect.objectContaining({ block: 'bounds', line: 2 }),
  }));
  const s = createSession(program('input ys = [1,2] in array[..4] of number\nn = len(ys)'));
  expect(s.set('ys', [])).toBeUndefined();
  expect(s.get('n')).toEqual({ kind: 'value', value: 0 });
});
